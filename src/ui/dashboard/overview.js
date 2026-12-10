// The Overview tab: the period's headline number, what's due, alerts, the
// recommendation, and where the money went.

import { Notice } from "obsidian";
import { balanceSourceText } from "../../budget/balance-source.js";
import {
  clearFixedPayment, fixedExpenseDueInRange, isRollingExpense, recordFixedPayment
} from "../../budget/fixed-expenses.js";
import { FILES } from "../../core/constants.js";
import { daysBetween, formatShortDate, todayLocal } from "../../core/dates.js";
import { round2 } from "../../core/money.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import { debtKey } from "../../debts/common.js";
import { categoryIncomeTotals, categorySpendTotals } from "../../insights/spending.js";
import { fundPlacement } from "../../savings/capped-funds.js";
import { cappedFunds } from "../../savings/goal-kinds.js";
import { savingsStatus } from "../../savings/savings-strategy.js";
import { setCategoryTransfer } from "../../transactions/categories.js";
import { applyCategorization, displayMerchant } from "../../transactions/categorization.js";
import { filterTransactionsByRange, findTxIndex } from "../../transactions/transaction-list.js";
import { buildPieSlices } from "../charts/pie.js";
import { escapeHtml, setSvgContent } from "../charts/svg.js";
import { MarkPaidModal } from "../modals/bills.js";
import { OverrideModal } from "../modals/categories.js";
import { MatchPaymentsModal } from "../modals/payments.js";

class OverviewTab {
  async renderOverview(container, ctx) {
    const { allTx, rules, existingLabels, categoryMetaList } = ctx;
    // Dragging a capped fund marks this element, which is what reveals the
    // places it can be dropped.
    this.overviewEl = container;
    this.fundDrag = null;

    const sav = savingsStatus(this.plugin.settings);
    if (sav) {
      // The banner only earns its space when it carries something the strategy
      // switch below it doesn't: a deadline countdown, or a malformed date to
      // fix. Open-ended, it just repeated "Savings Focus is on" directly above
      // a control that says so and can change it.
      if (!sav.openEnded) this.renderSavingsBanner(container, sav, ctx);
      await this.renderPinnedGoal(container, ctx, sav);
    }

    if (!this.lastResult) {
      const empty = container.createDiv({ cls: "budget-card budget-empty" });
      const expired = this.plugin.expiredPeriod;
      if (expired && expired.nextPaydayStr) {
        empty.createEl("p", {
          text: `Your last pay period ended ${expired.nextPaydayStr}. Set a pay schedule in Settings and periods will roll over on their own.`
        });
      } else {
        empty.createEl("p", { text: "Run \u2018Enter Paycheck\u2019 to generate a budget for this pay period." });
      }
      return;
    }

    const r = this.lastResult;
    this.renderPeriodHero(container, r, ctx);
    this.renderAlerts(container, r, ctx);

    const grid = container.createDiv({ cls: "budget-grid" });
    this.renderObligationsCard(grid, r, ctx);
    this.renderSubsCard(grid, r);
    this.renderFundCards(grid, r, ctx);
    this.renderRecommendationsCard(grid, r);

    this.renderGoalsCard(container, ctx);

    // Both charts read the same window, so it is resolved once here rather than
    // each chart deriving it and risking them disagreeing.
    const periodBounds = this.lastResult
      ? { todayStr: this.lastResult.todayStr, nextPaydayStr: this.lastResult.nextPaydayStr }
      : null;
    const effectiveRange = this.pieRange || (periodBounds ? "period" : "30d");
    const scope = {
      periodBounds,
      effectiveRange,
      scopedTx: filterTransactionsByRange(ctx.allTx, effectiveRange, periodBounds)
    };
    this.renderCashFlowChart(container, ctx, scope);
  }

  // The period bar and the three headline figures. Everything here reads from
  // the allocation result; nothing is computed.
  renderPeriodHero(container, r, ctx) {

    const todayStr = todayLocal();
    const daysLeft = daysBetween(todayStr, r.nextPaydayStr);
    if (r.autoRolled) {
      const banner = container.createDiv({ cls: "budget-warning-soft" });
      banner.createSpan({
        text: "New pay period started automatically from your schedule. Numbers use your last known checking balance \u2014 confirm it to be accurate. "
      });
      const confirmBtn = banner.createEl("button", { text: "Enter this paycheck", cls: "budget-btn mod-cta" });
      confirmBtn.onclick = () => this.plugin.promptEnterPaycheck();
    }

    const periodBar = container.createDiv({ cls: "budget-period-bar" });
    periodBar.createSpan({ text: `Pay period ${r.todayStr} \u2192 ${r.nextPaydayStr}` });
    periodBar.createSpan({
      text: daysLeft <= 0 ? "next payday is today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} to next payday`,
      cls: "budget-period-days"
    });

    const hero = container.createDiv({ cls: "budget-hero" });

    // The free-cash block used to lead here, and it showed the same figure as
    // "Recommended savings" further down whenever Savings Mode was on — the
    // allocator sweeps everything available into goals, so "to stash" and the
    // savings recommendation are the same dollars counted twice. What is left is
    // the pair of numbers you actually check before spending: what's still
    // spendable, and what's reachable including credit.
    //
    // Spendable is a live figure: the allowance minus what has already gone out
    // of it this period, not the untouched original.
    // The figures share a row of their own, so the hero can stack: numbers,
    // then what they were derived from, then the ways to check them.
    // A fund dragged into the hero is a taller tile than the figures beside it
    // (a bar, its status and two buttons under the number). The figures grow to
    // match, rather than leaving a gap under them.
    const funds = cappedFunds(ctx && ctx.savingsGoals);
    const heroFunds = funds.filter((f) => fundPlacement(f) === "hero");
    const figures = hero.createDiv({ cls: "budget-hero-figures" + (heroFunds.length ? " budget-hero-figures-tall" : "") });
    const spendBlock = figures.createDiv({ cls: "budget-hero-block" });
    spendBlock.createEl("div", { text: "Spendable till payday", cls: "budget-hero-label" });
    const remainingBuffer = r.bufferRemaining != null ? r.bufferRemaining : r.effectiveBuffer || 0;
    // Safe to be unconditionally positive: bufferRemaining is clamped at zero
    // upstream (`Math.max(0, allocated - spent)`), and an overrun is reported by
    // the subtitle below rather than by this figure going negative.
    spendBlock.createEl("div", {
      text: `$${remainingBuffer.toFixed(2)}`,
      cls: "budget-hero-number budget-positive"
    });
    if ((r.bufferOverrun || 0) > 0.005) {
      spendBlock.createEl("div", {
        text: `$${r.bufferOverrun.toFixed(2)} over your $${(r.allocatedBuffer || 0).toFixed(2)} allowance`,
        cls: "budget-hero-sub budget-negative"
      });
    } else if ((r.bufferSpent || 0) > 0.005) {
      spendBlock.createEl("div", {
        text: `of $${(r.allocatedBuffer || 0).toFixed(2)} allowance`,
        cls: "budget-hero-sub"
      });
    }

    // Only worth a slot once it's actually non-zero — i.e. every goal funded.
    if (r.freeCash > 0.005) {
      const leftBlock = figures.createDiv({ cls: "budget-hero-block budget-hero-secondary" });
      leftBlock.createEl("div", {
        text: r.savingsMode ? "Surplus beyond goals" : "Surplus",
        cls: "budget-hero-label"
      });
      leftBlock.createEl("div", { text: `$${r.freeCash.toFixed(2)}`, cls: "budget-hero-number-sm" });
    }

    const flexBlock = figures.createDiv({ cls: "budget-hero-block budget-hero-secondary" });
    flexBlock.createEl("div", { text: "Total flexibility (incl. credit)", cls: "budget-hero-label" });
    flexBlock.createEl("div", { text: `$${r.totalFlexibility.toFixed(2)}`, cls: "budget-hero-number" });

    heroFunds.forEach((f) => this.renderFundHero(figures, f, ctx, r));
    if (funds.length) this.fundDropSlot(figures, "hero", "Drop here to show it in the hero");

    // Where the headline number came from. It sat inside the free-cash block
    // and went with it, but it explains the whole hero rather than one figure,
    // so it belongs under all of them.
    const basis = hero.createDiv({ cls: "budget-hero-basis" });
    // Must invert every term freeCash subtracts, or the reconstructed
    // cash-on-hand understates what's actually in the account.
    const cashOnHand = round2(
      r.freeCash +
        (r.committed || 0) +
        (r.recommendedExtraPayoff || 0) +
        (r.recommendedSavings || 0) +
        (r.effectiveBuffer || 0)
    );
    const deductions = [];
    if (r.committed) deductions.push(`$${r.committed.toFixed(2)} committed`);
    if (r.effectiveBuffer) deductions.push(`$${r.effectiveBuffer.toFixed(2)} held for daily spend`);
    // Capped funds are part of recommendedSavings, but "to goals" would
    // misdescribe them, so they're named apart.
    const fundAsks = (r.savingsBreakdown || []).filter((b) => b && b.fund);
    const toFunds = round2(fundAsks.reduce((s, b) => s + b.amount, 0));
    const toGoals = round2((r.recommendedSavings || 0) - toFunds);
    if (toGoals > 0.005) deductions.push(`$${toGoals.toFixed(2)} to goals`);
    if (toFunds > 0.005) {
      deductions.push(`$${toFunds.toFixed(2)} to ${fundAsks.length === 1 ? fundAsks[0].target : "capped funds"}`);
    }
    if (r.recommendedExtraPayoff) deductions.push(`$${r.recommendedExtraPayoff.toFixed(2)} to debt`);
    basis.createSpan({
      text: `from $${cashOnHand.toFixed(2)} on hand` + (deductions.length ? ` − ${deductions.join(" − ")}` : "")
    });
    // Which balance "on hand" is, and where it came from, so a figure that
    // hasn't moved can be told apart from one that was never updated.
    const cs = r.cashSource;
    if (cs && (cs.account || cs.source || cs.at)) {
      const from = balanceSourceText(cs.source, cs.at);
      basis.createSpan({
        text:
          `${cs.account || "Checking"} $${(cs.balance || 0).toFixed(2)}` +
          (from ? ` ${from}` : " (not updated since this period began)") +
          (cs.paycheckPending ? ` + $${cs.paycheckPending.toFixed(2)} paycheck not in yet` : ""),
        cls: "budget-hero-source"
      });
    }
    const fixBtn = basis.createEl("button", { text: "Update balance", cls: "budget-basis-btn" });
    fixBtn.onclick = () => this.plugin.promptQuickBalance();

    // The three ways to check the spending allowance, moved here from the
    // obligations card. They explain the Spendable number above them, so they
    // sit with it rather than under a list of bills.
    this.renderBufferDetail(hero, r);

    if (r.deficit) {
      // Must match result.deficit's definition: obligations vs cash on hand.
      // freeCash also nets off the discretionary buffer, recommended payoff
      // and recommended savings, which overstated the shortfall.
      const gap =
        r.obligationShortfall != null
          ? r.obligationShortfall
          : Math.max(0, round2((r.committed || 0) - (r.cashOnHand || 0)));
      // Names all five things `committed` adds up, not the three it used to.
      // Earmarked savings and projected necessities are often the larger half,
      // so a user comparing the figure against their bills couldn't make it
      // reconcile and had no way to tell which part was missing.
      container.createDiv({ cls: "budget-warning" }).setText(
        `Short by about $${gap.toFixed(2)}: fixed costs, minimum payments, subscriptions, earmarked savings ` +
          "and projected necessities exceed your cash on hand."
      );
    }

    // A sweep offered at a period boundary and left undecided lives on here,
  }

  // Which of the two things a surplus can do. This was a toggle buried in
  // settings called "Savings Mode", which made it read as an option on the
  // budget rather than the choice the whole allocation turns on — the payoff
  // ladder, the savings pacing and half the copy on this page all change with
  // it. A switch above the numbers says that plainly, and shows which one is
  // running without anyone having to go looking for it.
  renderStrategySwitch(container) {
    const stratWrap = container.createDiv({ cls: "budget-strategy-wrap" });
    const group = stratWrap.createDiv({ cls: "budget-segmented budget-segmented-lg" });

    const choose = (label, wantSavings) => {
      const on = !!this.plugin.settings.savingsMode === wantSavings;
      const b = group.createEl("button", {
        text: label,
        cls: `budget-segment${on ? " budget-segment-on" : ""}`
      });
      b.setAttr(
        "title",
        wantSavings
          ? "Pause extra debt payoff and route the surplus into savings goals"
          : "Send the surplus to debt principal beyond the minimums"
      );
      b.onclick = async () => {
        if (on) return;
        this.plugin.settings.savingsMode = wantSavings;
        await writeJSON(this.app, FILES.settings, this.plugin.settings);
        new Notice(
          wantSavings
            ? "Savings Focus \u2014 extra payoff paused, surplus routed to your goals."
            : "Debt Reduction \u2014 surplus goes to principal beyond the minimums."
        );
        // Recalculates rather than just repainting: the strategy changes what
        // the allocator does, so every number on this page has to move with it.
        await this.plugin.refreshAfterDataChange();
      };
      return b;
    };
    choose("Debt Reduction", false);
    choose("Savings Focus", true);
  }

  // The three ways to check the Spendable figure: where every dollar this
  // period went, what has drawn the allowance down, and how the allowance was
  // arrived at. All three used to hang off the obligations card, which put an
  // explanation of the spending allowance under a list of bills. They explain
  // the hero number, so they live with it.
  renderBufferDetail(hero, r) {
    const box = hero.createDiv({ cls: "budget-hero-detail" });

    const spentSoFar = r.bufferSpent || 0;
    const alloc = r.bufferAllocation || null;
    const bc = (alloc && alloc.mode === "auto" && alloc.detail && alloc.detail.length ? alloc : r.bufferCalc) || {
      daysLeft: 0,
      detail: []
    };

    // Every outgoing dollar this period, and the one bucket that absorbed it.
    // The reconciliation answer in full: if a transaction isn't here, no bucket
    // claimed it; if it's here twice, something is wrong.
    const own = r.ownershipSummary;
    if (own && own.count) {
      const OWNER_LABELS = {
        debt: "Debt payments",
        fixed_expense: "Fixed bills",
        subscription: "Subscriptions",
        card_payment: "Card payments",
        variable_necessity: "Variable necessities",
        necessary_expense: "Necessary expenses",
        discretionary: "Spending allowance",
        income: "Money in"
      };
      const ownBox = this.collapsible(
        box,
        "ownership-breakdown",
        "Where this period's money went",
        `$${own.total.toFixed(2)} across ${own.count} transaction${own.count === 1 ? "" : "s"}`,
        false
      );
      own.byType.forEach((b) => {
        const isCard = b.type === "card_payment";
        const row = ownBox.createDiv({ cls: "budget-fixed-row" + (isCard ? " budget-owner-card" : "") });
        const col = row.createDiv({ cls: "budget-fixed-name budget-buffer-text" });
        col.createDiv({ text: OWNER_LABELS[b.type] || b.type });
        col.createDiv({
          text:
            `${b.count} transaction${b.count === 1 ? "" : "s"}` +
            (b.explicit ? ` · ${b.explicit} linked` : b.type === "discretionary" ? "" : " · matched by category"),
          cls: "budget-buffer-sub"
        });
        if (isCard) col.createDiv({ text: "Pays off spending already counted on the card", cls: "budget-buffer-sub budget-owner-card-note" });
        row.createSpan({ text: `$${b.amount.toFixed(2)}`, cls: "budget-amount" });
      });
    }

    // Where the spending actually went, so the number is checkable rather than
    // something the user has to take on faith.
    const spendDetail = (r.bufferSpending && r.bufferSpending.byCategory) || [];
    if (spendDetail.length) {
      const spentBox = this.collapsible(
        box,
        "buffer-spent",
        "What's used it",
        `$${spentSoFar.toFixed(2)} across ${spendDetail.length} categor${spendDetail.length === 1 ? "y" : "ies"}`,
        false
      );
      spentBox.createEl("p", {
        text: "Known bills and debt payments are accounted for separately — this is just your own spending.",
        cls: "budget-muted budget-apply-scope"
      });

      spendDetail.forEach((d) => {
        const row = spentBox.createDiv({ cls: "budget-fixed-row" });
        const col = row.createDiv({ cls: "budget-fixed-name budget-buffer-text" });
        col.createDiv({ text: d.category });
        if (d.refunded > 0.005) {
          col.createDiv({
            text: `$${d.gross.toFixed(2)} spent less $${d.refunded.toFixed(2)} refunded`,
            cls: "budget-buffer-sub"
          });
        }
        row.createSpan({ text: `$${d.net.toFixed(2)}`, cls: "budget-amount" });
      });
    }

    if (r.bufferMode === "auto" && bc.detail && bc.detail.length) {
      const breakdown = this.collapsible(
        box,
        "buffer-detail",
        "What that's made of",
        `${bc.detail.length} categor${bc.detail.length === 1 ? "y" : "ies"}`,
        false
      );
      bc.detail.forEach((d) => {
        const row = breakdown.createDiv({ cls: "budget-fixed-row" });
        const col = row.createDiv({ cls: "budget-fixed-name budget-buffer-text" });
        col.createDiv({ text: d.name });
        col.createDiv({
          text:
            d.basis === "over target"
              ? `over its $${d.target.toFixed(2)} target — assuming $${d.daily.toFixed(2)}/day continues`
              : d.basis === "on target"
                ? `on target — $${d.daily.toFixed(2)}/day`
                : `no target — last month's pace, $${d.daily.toFixed(2)}/day`,
          cls: "budget-buffer-sub"
        });
        row.createSpan({ text: `$${d.hold.toFixed(2)}`, cls: "budget-amount" });
      });
      breakdown.createEl("p", {
        text: "Plus 15% for the unforeseen. Only discretionary categories count — rent, insurance and transfers are already obligations.",
        cls: "budget-muted"
      });
    }
  }

  // Anything that needs saying before the numbers: an auto-rolled period, an
  // undecided sweep, a real deficit, an unreconciled obligation, an overrun.
  renderAlerts(container, r, ctx) {
    const { rules } = ctx;
    // so closing the modal doesn't strand the money until the next payday.
    const sweepSlot = container.createDiv();
    this.plugin.pendingSweep().then((rec) => {
      if (!rec || !sweepSlot.isConnected) return;
      const row = sweepSlot.createDiv({ cls: "budget-warning-soft budget-sweep-pending" });
      row.createSpan({
        text:
          `You finished ${rec.period_start} → ${rec.period_end} with $${rec.remaining.toFixed(2)} of your ` +
          `spending allowance unused.`
      });
      const reviewBtn = row.createEl("button", { text: "Move it to savings", cls: "budget-btn" });
      reviewBtn.onclick = () => this.plugin.openSweepModal(rec);
    });

    // Payments the budget already knows are bills or debt — it just doesn't know
    // WHICH one yet. This is ordinary bookkeeping, not a financial problem: the
    // spendable number is already correct, because these were never counted as
    // spending. Matching them only releases the reserve still held for the
    // obligation they paid. So it gets one quiet line, not a card.
    // Gated on there still being an open obligation of that kind: if nothing is
    // being held back, matching releases nothing and the line shouldn't appear.
    const needsMatching = (r.unreconciled && r.unreconciled.needsMatching) || [];
    if (needsMatching.length) {
      const row = container.createDiv({ cls: "budget-warning-soft budget-review-row" });
      const text = row.createDiv({ cls: "budget-review-text" });
      text.createDiv({
        text: `${needsMatching.length} payment${needsMatching.length === 1 ? "" : "s"} still need${needsMatching.length === 1 ? "s" : ""} matching`
      });
      text.createDiv({
        text:
          "These aren't counted as spending. Matching them tells the budget which bill or debt they already paid, " +
          "so it stops holding money back for it.",
        cls: "budget-review-sub"
      });
      const review = row.createEl("button", { text: "Review", cls: "budget-btn budget-review-btn mod-cta" });
      review.onclick = () => {
        new MatchPaymentsModal(this.app, this.plugin, {
          payments: needsMatching,
          pairs: (r.unreconciled && r.unreconciled.pairs) || [],
          obligations: r.periodObligations || [],
          rules: ctx.rules
        }).open();
      };
    }

    // Overspending the allowance is not a deficit — obligations are still
    // covered — but the money came out of what goals or debt were going to get,
    // so it shouldn't pass silently.
    if ((r.bufferOverrun || 0) > 0.005) {
      container.createDiv({ cls: "budget-warning-soft" }).setText(
        `You're $${r.bufferOverrun.toFixed(2)} past this period's $${(r.allocatedBuffer || 0).toFixed(2)} spending allowance. ` +
          `That came out of money earmarked for goals or debt, not out of thin air.`
      );
    }

  }

  // What this paycheck answers for, and what is left of the spending allowance.
  renderObligationsCard(grid, r, ctx) {
    const { rules } = ctx;
    const fixedCard = grid.createDiv({ cls: "budget-card" });
    fixedCard.createEl("h4", { text: "Due this pay period" });
    fixedCard.createEl("p", {
      text: "Bills, debt payments and subscriptions the budget already knows you owe.",
      cls: "budget-muted budget-card-sub"
    });
    const paidList = r.periodFixedPaid || [];
    if (r.periodFixed.length === 0 && paidList.length === 0) {
      fixedCard.createEl("p", { text: "None due before your next paycheck.", cls: "budget-muted" });
    } else {
      r.periodFixed.forEach((f) => {
        const row = fixedCard.createDiv({ cls: "budget-fixed-row" });
        row.createSpan({ text: f.name, cls: "budget-fixed-name" });
        row.createSpan({ text: `$${f.amount.toFixed(2)}`, cls: "budget-amount" });
        const payBtn = row.createEl("button", { text: "Mark Paid", cls: "budget-btn" });
        payBtn.onclick = async () => {
          const dueInstance = fixedExpenseDueInRange(f, r.todayStr, r.nextPaydayStr);
          if (!dueInstance) return;
          // Goes through the same modal as the settings flow, so the real
          // transaction gets linked here too. Without the link the payment
          // would be charged again against the spending allowance.
          const rules = await readJSON(this.app, FILES.rules, []);
          new MarkPaidModal(
            this.app,
            f,
            dueInstance,
            async (paidForDate, tx) => {
              const all = await readJSON(this.app, FILES.fixedExpenses, []);
              const idx = all.findIndex((e) => (f.id ? e.id === f.id : e.name === f.name));
              if (idx >= 0) {
                recordFixedPayment(all[idx], paidForDate, tx);
                await writeJSON(this.app, FILES.fixedExpenses, all);
                new Notice(
                  isRollingExpense(all[idx])
                    ? `"${f.name}" paid \u2014 next due ${all[idx].next_due_date}`
                    : `Marked "${f.name}" paid for ${paidForDate}`
                );
                await this.plugin.recalculate();
              }
            },
            this.plugin,
            rules
          ).open();
        };
      });

      paidList.forEach((f) => {
        const row = fixedCard.createDiv({ cls: "budget-fixed-row budget-fixed-paid" });
        const paidLabel = row.createDiv({ cls: "budget-fixed-name" });
        paidLabel.createDiv({ text: `${f.name} \u2014 paid` });
        // An expense marked paid with no linked transaction is the one case
        // that still double-counts: it's out of committed, but its real
        // payment is indistinguishable from ordinary spending, so it also
        // eats the allowance. Say so rather than guessing which one it was.
        const linkedForCycle = (f.linked_payments || []).some(
          (p) => p && f.last_paid_date && p.paid_for === f.last_paid_date
        );
        if (!linkedForCycle) {
          paidLabel.createDiv({ text: "no transaction linked", cls: "budget-buffer-sub" });
        }
        row.createSpan({ text: `$${f.amount.toFixed(2)}`, cls: "budget-amount" });

        if (!linkedForCycle) {
          const linkBtn = row.createEl("button", { text: "Link payment", cls: "budget-btn" });
          linkBtn.onclick = async () => {
            const rules = await readJSON(this.app, FILES.rules, []);
            new MarkPaidModal(
              this.app,
              f,
              f.last_paid_date,
              async (paidForDate, tx) => {
                if (!tx) return;
                const all = await readJSON(this.app, FILES.fixedExpenses, []);
                const idx = all.findIndex((e) => (f.id ? e.id === f.id : e.name === f.name));
                if (idx < 0) return;
                // Linking after the fact must not advance a rolling due date
                // a second time, so the link is recorded directly.
                if (!Array.isArray(all[idx].linked_payments)) all[idx].linked_payments = [];
                if (!all[idx].linked_payments.some((p) => p && p.tx_id === tx.id)) {
                  all[idx].linked_payments.push({
                    tx_id: tx.id,
                    amount: round2(Math.abs(tx.amount || 0)),
                    date: tx.date || paidForDate,
                    paid_for: f.last_paid_date
                  });
                }
                await writeJSON(this.app, FILES.fixedExpenses, all);
                new Notice(`Linked ${displayMerchant(tx.merchant_raw, rules)} to "${f.name}".`);
                await this.plugin.recalculate();
              },
              this.plugin,
              rules
            ).open();
          };
        }

        const undoBtn = row.createEl("button", { text: "Undo", cls: "budget-btn" });
        undoBtn.onclick = async () => {
          const all = await readJSON(this.app, FILES.fixedExpenses, []);
          const idx = all.findIndex((e) => (f.id ? e.id === f.id : e.name === f.name));
          if (idx >= 0) {
            const paidFor = all[idx].last_paid_date;
            if (isRollingExpense(all[idx]) && paidFor) {
              all[idx].next_due_date = paidFor; // roll back
            }
            clearFixedPayment(all[idx], paidFor);
            all[idx].last_paid_date = null;
            await writeJSON(this.app, FILES.fixedExpenses, all);
            new Notice(`Marked "${f.name}" as unpaid again`);
            await this.plugin.recalculate();
          }
        };
      });
    }

    // Minimum payments, showing what's already been paid this period so a
    // settled one reads as settled rather than silently disappearing.
    const mins = (r.dueInstallments || []).concat(r.dueRevolvingMins || []);
    mins.forEach((d) => {
      const li = fixedCard.createDiv({
        cls: `budget-fixed-row${d._settled ? " budget-fixed-paid" : ""}`
      });
      const label = d.provider || d.account_id || "Minimum payment";
      const heading = d._settled
        ? `${label} — paid`
        : d._paidThisPeriod > 0
          ? `${label} — $${d._paidThisPeriod.toFixed(2)} paid`
          : `${label} minimum`;
      // Which payments it counted, when it counted any: "Nov 6 · $23.24". If one
      // isn't the one you meant, it's on the debt's row under Debts.
      const counted = (d._payments || []).filter((p) => p.amount > 0);
      if (!counted.length) {
        li.createSpan({
          text: heading,
          // With Apply beside it, a long debt name wraps instead of being cut off.
          cls: d._settled ? "budget-fixed-name" : "budget-fixed-name budget-buffer-text"
        });
      } else {
        const nameCell = li.createSpan({ cls: "budget-fixed-name budget-buffer-text" });
        nameCell.createSpan({ text: heading });
        nameCell.createSpan({
          text: counted.map((p) => `${p.date ? formatShortDate(p.date) : "no date"} \u00b7 $${p.amount.toFixed(2)}`).join(", "),
          cls: "budget-buffer-sub"
        });
      }
      li.createSpan({
        text: d._settled ? `$${d._due.toFixed(2)}` : `$${d._remaining.toFixed(2)}`,
        cls: "budget-amount"
      });
      // Already paid, but not recorded here? Say which payment it was.
      if (!d._settled) {
        const apply = li.createEl("button", { text: "Apply", cls: "budget-btn" });
        apply.setAttr("title", "Pick the payment you already made");
        apply.onclick = () => this.plugin.openApplyPaymentForKey(debtKey(d));
      }
    });

    // Sinking funds: what's held back so far for each, and what each paycheck
    // carries. Paid, once the payment has come out of your account.
    (r.sinkingRows || []).forEach((s) => {
      const li = fixedCard.createDiv({ cls: "budget-fixed-row" });
      const name = li.createSpan({ cls: "budget-fixed-name budget-buffer-text" });
      name.createSpan({ text: s.name });
      name.createSpan({
        text:
          `$${s.perCheck.toFixed(2)} a check · ` +
          (s.overdue ? `was due ${formatShortDate(s.due)}` : `due ${formatShortDate(s.due)}`) +
          (s.saved > 0 ? ` · $${s.saved.toFixed(2)} in savings` : ""),
        cls: "budget-buffer-sub"
      });
      li.createSpan({ text: `$${s.hold.toFixed(2)}`, cls: "budget-amount" });
      const paid = li.createEl("button", { text: "Paid", cls: "budget-btn" });
      paid.setAttr("title", "Pick the payment that covered this due date");
      paid.onclick = () => this.plugin.markSinkingPaid(s.id);
    });

    if (r.earmarked > 0) {
      const li = fixedCard.createDiv({ cls: "budget-fixed-row" });
      li.createSpan({ text: "Earmarked for savings goals", cls: "budget-fixed-name" });
      li.createSpan({ text: `$${r.earmarked.toFixed(2)}`, cls: "budget-amount" });
    }

    // The buffer row and the three drill-downs that explained it moved to the
    // hero, beside the Spendable figure they describe; the standalone
    // necessities card is now nested under subscriptions. What is left here is
    // exactly what the card claims to be: things due this pay period.

    if (r.minimumsPaid > 0) {
      fixedCard.createEl("p", {
        text: `$${r.minimumsPaid.toFixed(2)} total paid in minimums this period.`,
        cls: "budget-muted"
      });
    }

  }

  // Kept subscriptions billing before payday.
  renderSubsCard(grid, r) {
    const subsDue = r.upcomingSubs || [];
    const subsCard = grid.createDiv({ cls: "budget-card" });
    const subsHead = subsCard.createDiv({ cls: "budget-sub-head" });
    subsHead.createEl("h4", { text: "Upcoming subscriptions due" });
    if (subsDue.length) {
      subsHead.createSpan({ text: `$${r.periodSubsTotal.toFixed(2)}`, cls: "budget-sub-total" });
      const list = subsCard.createEl("ul", { cls: "budget-list" });
      subsDue.forEach((s) => {
        const li = list.createEl("li");
        const nameCol = li.createDiv({ cls: "budget-sub-text-col" });
        nameCol.createDiv({ text: s.key });
        nameCol.createDiv({ text: `renews ${s.dueDate} \u00b7 ${s.cadenceLabel}`, cls: "budget-sub-meta" });
        li.createSpan({ text: `$${s.amount.toFixed(2)}`, cls: "budget-amount" });
      });
    } else {
      subsCard.createEl("p", {
        text: "None billing before your next paycheck. Only subscriptions marked \u201cKeep\u201d are counted here.",
        cls: "budget-muted"
      });
    }

    // Projected necessities used to own a whole card. It is the same kind of
    // thing as a subscription — money the budget expects to go out before
    // payday that nobody sent a bill for — so it shares this one, below a rule.
    const vn = r.variableNecessities;
    if (vn && vn.detail && vn.detail.length) {
      const nHead = subsCard.createDiv({ cls: "budget-sub-head budget-nested-head" });
      nHead.createEl("h4", { text: "Projected necessities" });
      nHead.createSpan({
        text: `$${(r.variableNecessitiesTotal || 0).toFixed(2)}`,
        cls: "budget-sub-total"
      });

      vn.detail.forEach((d) => {
        const row = subsCard.createDiv({ cls: "budget-fixed-row budget-necessity-row" });
        const col = row.createDiv({ cls: "budget-fixed-name budget-buffer-text" });
        col.createDiv({ text: d.category });
        if (!d.sufficientHistory) {
          col.createDiv({ text: "Not enough history to estimate", cls: "budget-buffer-sub" });
          row.createSpan({ text: "—", cls: "budget-amount budget-muted" });
          return;
        }
        // The explanatory paragraph under this list is gone; each row already
        // says it is a forecast from purchase history, which is the part that
        // mattered.
        col.createDiv({
          text:
            `~${d.projectedCount} ${d.projectedCount === 1 ? "purchase" : "purchases"} before payday · ` +
            `~$${d.medianAmount.toFixed(2)} each · typical gap ${d.medianGap} day${d.medianGap === 1 ? "" : "s"}`,
          cls: "budget-buffer-sub"
        });
        row.createSpan({ text: `$${d.reserveAmount.toFixed(2)}`, cls: "budget-amount" });
      });
    }
  }

  // Where surplus is recommended to go — debt on one side, goals on the other.
  //
  // These were two separate cards in a two-column grid, which meant two narrow
  // boxes answering halves of one question, and Savings Mode made it worse: the
  // savings card only appeared when the mode was on, so the payoff card sat
  // beside a hole. One full-width card with two columns says what is actually
  // true — these are the two places a surplus can go, and the mode decides which
  // one gets it.
  renderRecommendationsCard(grid, r) {
    // No card heading: the two column headers already say what this is, and a
    // title above them was a third label for the same thing.
    const card = grid.createDiv({ cls: "budget-card budget-card-wide" });
    const split = card.createDiv({ cls: "budget-split" });

    // ---- Debt payoff ----
    const payoff = split.createDiv();
    payoff.createEl("h5", { text: "Recommended payoff" });
    if (r.savingsMode) {
      payoff.createEl("p", {
        text:
          "Paused while Savings Focus is on \u2014 switch to Debt Reduction at the top of the " +
          "dashboard to see payoff targets.",
        cls: "budget-muted"
      });
    } else if (!r.payoffBreakdown || r.payoffBreakdown.length === 0) {
      payoff.createEl("p", { text: "Nothing recommended beyond minimums this period.", cls: "budget-muted" });
    } else {
      const list = payoff.createEl("ul", { cls: "budget-list" });
      r.payoffBreakdown.forEach((p) => {
        const li = list.createEl("li");
        li.createSpan({ text: p.target });
        li.createSpan({ text: `$${p.amount.toFixed(2)}`, cls: "budget-amount" });
        li.createEl("div", { text: p.reason, cls: "budget-muted budget-reason" });
      });
    }

    // ---- Savings ----
    const savings = split.createDiv();
    savings.createEl("h5", { text: "Recommended savings" });
    const listSavings = (entries) => {
      const list = savings.createEl("ul", { cls: "budget-list" });
      entries.forEach((b) => {
        const li = list.createEl("li");
        li.createSpan({ text: b.target });
        li.createSpan({ text: `$${b.amount.toFixed(2)}`, cls: "budget-amount budget-positive" });
        li.createEl("div", { text: b.reason, cls: "budget-muted budget-reason" });
      });
    };
    if (!r.savingsMode) {
      // In Debt Reduction the only savings are capped funds, which refill
      // ahead of extra principal. Said so, because otherwise money going to a
      // fund while the switch says "Debt Reduction" looks like a mistake.
      const fundAsks = (r.savingsBreakdown || []).filter((b) => b && b.fund);
      if (fundAsks.length) {
        listSavings(fundAsks);
        savings.createEl("p", {
          text:
            "Capped funds refill before extra principal; the rest of the surplus goes to debt. Switch to " +
            "Savings Focus at the top of the dashboard to route it to your goals instead.",
          cls: "budget-muted"
        });
        return;
      }
      // Previously this column simply did not exist when the mode was off,
      // which read as "savings isn't a thing" rather than "it's switched off".
      savings.createEl("p", {
        text:
          "Debt Reduction is on, so surplus goes to principal. Switch to Savings Focus at the top " +
          "of the dashboard to route it to your goals instead.",
        cls: "budget-muted"
      });
    } else {
      const sb = r.savingsBreakdown || [];
      if (!sb.length) {
        savings.createEl("p", {
          text:
            (r.availableForDebt || 0) <= 0
              ? "Nothing left to allocate after obligations and your safety buffer."
              : "No goals with anything left to fund. Create one and it'll be allocated here.",
          cls: "budget-muted"
        });
      } else {
        listSavings(sb);
        savings.createEl("p", {
          text: `$${r.recommendedSavings.toFixed(2)} allocated to goals${sb.some((b) => b && b.fund) ? " and capped funds" : ""}.`,
          cls: "budget-muted"
        });
      }
    }
  }

  // One card, two views. Spending and income were two full-height cards
  // stacked down the page showing the same shape of thing about the same
  // window, so the second was always below the fold and the range select on
  // the first silently governed both. A toggle makes that relationship
  // explicit and halves the scrolling.
  //
  // The two branches are the previous methods' bodies unchanged: same totals,
  // same slices, same drill-downs, same Move and mark-as-transfer actions.
  renderCashFlowChart(container, ctx, scope) {
    const { allTx, rules, categoryMetaList } = ctx;
    const { periodBounds, effectiveRange, scopedTx } = scope;
    const showing = this.activePieTab === "income" ? "income" : "spending";

    const pieCard = container.createDiv({ cls: "budget-card budget-pie-card" });
    const pieHeader = pieCard.createDiv({ cls: "budget-pie-header" });

    // Switching view clears the open drill-down: it belongs to the other
    // dataset, and leaving it set reopens a category that isn't on screen.
    const toggle = pieHeader.createDiv({ cls: "budget-segmented" });
    const tabBtn = (label, key) => {
      const b = toggle.createEl("button", {
        text: label,
        cls: `budget-segment${showing === key ? " budget-segment-on" : ""}`
      });
      b.onclick = () => {
        if (this.activePieTab === key) return;
        this.activePieTab = key;
        this.expandedSpendCategory = null;
        this.expandedIncomeCategory = null;
        this.render();
      };
      return b;
    };
    tabBtn("Spending", "spending");
    tabBtn("Income", "income");

    // One range select for both views, which is what it always governed.
    const rangeSelect = pieHeader.createEl("select", { cls: "budget-range-select" });
    const rangeOptions = [
      { value: "period", label: "This pay period", disabled: !periodBounds },
      { value: "30d", label: "Last 30 days" },
      { value: "all", label: "All time (everything imported)" }
    ];
    rangeOptions.forEach((o) => {
      const opt = rangeSelect.createEl("option", { text: o.label, value: o.value });
      if (o.disabled) opt.disabled = true;
    });
    rangeSelect.value = effectiveRange;
    rangeSelect.onchange = (e) => {
      this.pieRange = e.target.value;
      this.expandedSpendCategory = null;
      this.expandedIncomeCategory = null;
      this.render();
    };

    if (showing === "spending") {
      if (!periodBounds) {
      pieCard.createEl("p", {
        text: "Run 'Enter Paycheck' to unlock \u2018This pay period\u2019 scoping.",
        cls: "budget-muted"
      });
      }

      const { totals, transferTotal } = categorySpendTotals(scopedTx, categoryMetaList);
      const { slices, total } = buildPieSlices(totals);

      if (slices.length === 0) {
      pieCard.createEl("p", { text: "No spend in this range yet.", cls: "budget-muted" });
      if (transferTotal > 0) {
        pieCard.createEl("p", { text: `(There is $${transferTotal.toFixed(2)} in transfer-only spend for this range, excluded from the chart.)`, cls: "budget-muted" });
      }
      } else {
      const pieWrap = pieCard.createDiv({ cls: "budget-pie-wrap" });
      const svgParts = slices
        .map((s) => `<path d="${s.path}" fill="${s.color}"><title>${escapeHtml(s.category)}: $${s.amount.toFixed(2)}</title></path>`)
        .join("");
      const chartDiv = pieWrap.createDiv({ cls: "budget-pie-chart" });
      setSvgContent(chartDiv, `<svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid meet">${svgParts}</svg>`);

      const legend = pieWrap.createDiv({ cls: "budget-pie-legend" });
      slices.forEach((s) => {
        const row = legend.createDiv({ cls: "budget-legend-row budget-legend-clickable" });
        row.createSpan({ cls: "budget-legend-swatch" }).style.backgroundColor = s.color;
        row.createSpan({ text: s.category, cls: "budget-legend-label" });
        row.createSpan({ text: `$${s.amount.toFixed(2)} (${s.pct.toFixed(0)}%)`, cls: "budget-legend-amount" });
        row.onclick = () => {
          this.expandedSpendCategory = this.expandedSpendCategory === s.category ? null : s.category;
          this.render();
        };
      });
      pieCard.createEl("p", { text: `Total spend in range: $${total.toFixed(2)} \u2014 click a category to see its transactions`, cls: "budget-muted" });
      if (transferTotal > 0) {
        pieCard.createEl("p", {
          text: `Transfers excluded from this chart: $${transferTotal.toFixed(2)} (run 'Manage Transfer Categories' to change which ones count)`,
          cls: "budget-muted"
        });
      }

      if (this.expandedSpendCategory) {
        const catTx = scopedTx.filter((t) => t.amount < 0 && (t.resolved_category || "Uncategorized") === this.expandedSpendCategory);
        const drill = pieCard.createDiv({ cls: "budget-drilldown" });
        const drillHead = drill.createDiv({ cls: "budget-drill-head" });
        drillHead.createEl("h5", { text: `${this.expandedSpendCategory} (${catTx.length} transactions)` });

        if (this.expandedSpendCategory !== "Uncategorized") {
          const transferBtn = drillHead.createEl("button", {
            text: "Not spending \u2014 mark as transfer",
            cls: "budget-btn"
          });
          transferBtn.setAttr(
            "title",
            "Money moved between your own accounts (e.g. paying your credit card from checking). Excluded from spending totals."
          );
          transferBtn.onclick = async () => {
            await setCategoryTransfer(this.app, this.expandedSpendCategory, true);
            new Notice(`\u201c${this.expandedSpendCategory}\u201d is now treated as a transfer and excluded from spending.`);
            this.expandedSpendCategory = null;
            this.render();
          };
        }
        const drillLabels = [...new Set(rules.map((r) => r.home_label).concat(slices.map((s) => s.category)))].sort();
        catTx
          .sort((a, b) => (a.date < b.date ? 1 : -1))
          .forEach((t) => {
            const row = drill.createDiv({ cls: "budget-tx-row" });
            row.createSpan({
              text: `${t.date}  ${displayMerchant(t.merchant_raw, rules)}  $${Math.abs(t.amount).toFixed(2)}`,
              cls: "budget-tx-text"
            }).setAttr("title", t.merchant_raw);
            const moveBtn = row.createEl("button", { text: "Move", cls: "budget-btn" });
            moveBtn.onclick = () => {
              new OverrideModal(this.app, t, drillLabels, async (newLabel) => {
                const all = await readJSON(this.app, FILES.transactions, []);
                const idx = findTxIndex(all, t);
                if (idx < 0) {
                  new Notice("Couldn't locate that transaction in transactions.json \u2014 try re-importing.", 8000);
                  return;
                }
                all[idx].override_label = newLabel;
                const currentRules = await readJSON(this.app, FILES.rules, []);
                applyCategorization(all, currentRules);
                await writeJSON(this.app, FILES.transactions, all);
                new Notice(`Moved to ${newLabel}`);
                this.render();
              }, rules).open();
            };
          });
      }
      }
    } else {
      // ---- Income by category (mirrors the spending chart) ----
      const { totals: incomeTotals, transferTotal: incomeTransferTotal } = categoryIncomeTotals(scopedTx, categoryMetaList);
      const { slices: incomeSlices, total: incomeTotal } = buildPieSlices(incomeTotals);

      if (incomeSlices.length === 0) {
      pieCard.createEl("p", { text: "No categorized income in this range yet.", cls: "budget-muted" });
      if (incomeTransferTotal > 0) {
        pieCard.createEl("p", {
          text: `(There is $${incomeTransferTotal.toFixed(2)} in transfer-only income for this range, excluded from the chart.)`,
          cls: "budget-muted"
        });
      }
      } else {
      const incomeWrap = pieCard.createDiv({ cls: "budget-pie-wrap" });
      const incomeSvg = incomeSlices
        .map((s) => `<path d="${s.path}" fill="${s.color}"><title>${escapeHtml(s.category)}: $${s.amount.toFixed(2)}</title></path>`)
        .join("");
      setSvgContent(
        incomeWrap.createDiv({ cls: "budget-pie-chart" }),
        `<svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid meet">${incomeSvg}</svg>`
      );

      const incomeLegend = incomeWrap.createDiv({ cls: "budget-pie-legend" });
      incomeSlices.forEach((s) => {
        const row = incomeLegend.createDiv({ cls: "budget-legend-row budget-legend-clickable" });
        row.createSpan({ cls: "budget-legend-swatch" }).style.backgroundColor = s.color;
        row.createSpan({ text: s.category, cls: "budget-legend-label" });
        row.createSpan({ text: `$${s.amount.toFixed(2)} (${s.pct.toFixed(0)}%)`, cls: "budget-legend-amount" });
        row.onclick = () => {
          this.expandedIncomeCategory = this.expandedIncomeCategory === s.category ? null : s.category;
          this.render();
        };
      });

      pieCard.createEl("p", {
        text: `Total income in range: $${incomeTotal.toFixed(2)} \u2014 click a category to see its deposits`,
        cls: "budget-muted"
      });
      if (incomeTransferTotal > 0) {
        pieCard.createEl("p", {
          text: `Transfers excluded from this chart: $${incomeTransferTotal.toFixed(2)}`,
          cls: "budget-muted"
        });
      }

      if (this.expandedIncomeCategory) {
        const incomeTx = scopedTx.filter(
          (t) => t.amount > 0 && (t.resolved_category || "Uncategorized") === this.expandedIncomeCategory
        );
        const drill = pieCard.createDiv({ cls: "budget-drilldown" });
        const drillHead = drill.createDiv({ cls: "budget-drill-head" });
        drillHead.createEl("h5", {
          text: `${this.expandedIncomeCategory} (${incomeTx.length} deposit${incomeTx.length === 1 ? "" : "s"})`
        });

        if (this.expandedIncomeCategory !== "Uncategorized") {
          const xferBtn = drillHead.createEl("button", {
            text: "Not income \u2014 mark as transfer",
            cls: "budget-btn"
          });
          xferBtn.setAttr(
            "title",
            "Money moved in from your own accounts rather than earned. Excluded from income and spending totals."
          );
          xferBtn.onclick = async () => {
            await setCategoryTransfer(this.app, this.expandedIncomeCategory, true);
            new Notice(`\u201c${this.expandedIncomeCategory}\u201d is now treated as a transfer and excluded from income.`);
            this.expandedIncomeCategory = null;
            this.render();
          };
        }

        const incomeLabels = [
          ...new Set(rules.map((r) => r.home_label).concat(incomeSlices.map((s) => s.category)))
        ].sort();

        incomeTx
          .sort((a, b) => (a.date < b.date ? 1 : -1))
          .forEach((t) => {
            const row = drill.createDiv({ cls: "budget-tx-row" });
            row
              .createSpan({
                text: `${t.date}  ${displayMerchant(t.merchant_raw, rules)}  +$${t.amount.toFixed(2)}`,
                cls: "budget-tx-text budget-positive"
              })
              .setAttr("title", t.merchant_raw);
            const moveBtn = row.createEl("button", { text: "Move", cls: "budget-btn" });
            moveBtn.onclick = () => {
              new OverrideModal(
                this.app,
                t,
                incomeLabels,
                async (newLabel) => {
                  const all = await readJSON(this.app, FILES.transactions, []);
                  const idx = findTxIndex(all, t);
                  if (idx >= 0) {
                    all[idx].override_label = newLabel;
                    const currentRules = await readJSON(this.app, FILES.rules, []);
                    applyCategorization(all, currentRules);
                    await writeJSON(this.app, FILES.transactions, all);
                    new Notice(`Moved to ${newLabel}`);
                    this.render();
                  }
                },
                rules
              ).open();
            };
          });
      }
      }
    }
  }
}

export { OverviewTab };
