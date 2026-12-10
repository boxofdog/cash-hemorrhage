// Savings goals on the Overview: the goals card, the pinned goal, the Savings
// Mode banner, and transfers waiting for a goal.

import { Notice } from "obsidian";
import { accountLabel, cashAccount } from "../../budget/balance-source.js";
import { paydaysBetween, resolvePaySchedule } from "../../budget/pay-schedule.js";
import { FILES } from "../../core/constants.js";
import { daysBetween, formatShortDate, todayLocal } from "../../core/dates.js";
import { genId } from "../../core/ids.js";
import { round2 } from "../../core/money.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import { goalTransferQueue, goalTransfersAddedText } from "../../savings/account-linking.js";
import { fundPlacement } from "../../savings/capped-funds.js";
import {
  checkingCover, checkingGoalsHeld, checkingShortfall, goalPlacementChoices, tidyGoalPlacement
} from "../../savings/checking-goals.js";
import {
  contributionCandidates, deleteContribution, linkContribution, unlinkContribution
} from "../../savings/contributions.js";
import {
  assignableGoals, cappedFunds, isCheckingGoal, isSinkingFund, regularGoals, sinkingFunds
} from "../../savings/goal-kinds.js";
import { addGoalFunds, earmarkedSavings, goalPace, goalProgress } from "../../savings/goals.js";
import {
  deferredRisksDuring, findPriorityGoal, setPinnedGoal
} from "../../savings/savings-strategy.js";
import { sinkingHold, sinkingProgress } from "../../savings/sinking-funds.js";
import { displayMerchant } from "../../transactions/categorization.js";
import { bindInboxToggle } from "../components/inbox.js";
import { ConfirmModal } from "../modals/confirm.js";
import { AddFundsModal, LinkContributionModal, SavingsGoalModal } from "../modals/goals.js";
import { isMobileApp } from "../platform.js";

class GoalCards {
  // Transfers in an account several goals share, waiting for you to say which
  // goal each was for. Same badge-and-panel as the label inbox; one button per
  // goal (the one a logged contribution points to marked as the likely one),
  // and "Not for a goal" for interest, a stray deposit, or money that was
  // there before.
  renderGoalTransferInbox(container, ask, ctx) {
    const { rules } = ctx;
    const goalsById = new Map(assignableGoals(ctx.savingsGoals).map((g) => [g.id, g]));
    const n = ask.length;
    if (!this.goalInboxId) this.goalInboxId = `budget-goal-inbox-${Math.random().toString(36).slice(2, 8)}`;
    const inbox = container.createDiv({ cls: "budget-inbox budget-goal-inbox" });
    const badge = inbox.createEl("button", { cls: "budget-inbox-badge", attr: { type: "button", "aria-controls": this.goalInboxId } });
    badge.createSpan({ text: "!", cls: "budget-inbox-dot", attr: { "aria-hidden": "true" } });
    badge.createSpan({
      text: n === 1 ? "1 savings transfer needs a goal" : `${n} savings transfers need a goal`,
      cls: "budget-inbox-text"
    });
    const action = badge.createSpan({ cls: "budget-inbox-action" });
    badge.createSpan({ cls: "budget-inbox-chevron", attr: { "aria-hidden": "true" } });
    const panel = inbox.createDiv({
      cls: "budget-inbox-panel",
      attr: { id: this.goalInboxId, role: "region", "aria-label": "Savings transfers that need a goal" }
    });
    const list = panel.createDiv({ cls: "budget-inbox-panel-inner" }).createDiv({ cls: "budget-card budget-inbox-list" });
    // Newest first, like the label inbox.
    const queue = ask.slice().sort((a, b) => (a.tx.date < b.tx.date ? 1 : a.tx.date > b.tx.date ? -1 : 0));
    const shown = queue.slice(0, isMobileApp() ? 10 : 20);
    const account = (id) => (ctx.accounts || []).find((a) => a && a.id === id);
    shown.forEach(({ tx, goalIds, suggested }) => {
      const row = list.createDiv({ cls: "budget-recent-row budget-inbox-row budget-goal-inbox-row" });
      const main = row.createDiv({ cls: "budget-recent-main" });
      main.createSpan({ text: displayMerchant(tx.merchant_raw, rules), cls: "budget-recent-name" }).setAttr("title", tx.merchant_raw || "");
      main.createSpan({ text: `${tx.date} \u00b7 ${accountLabel(account(tx.account_id)) || tx.account_id}`, cls: "budget-recent-date" });
      const meta = row.createDiv({ cls: "budget-recent-meta" });
      const into = tx.amount > 0;
      meta.createSpan({
        text: into ? `+$${tx.amount.toFixed(2)}` : `-$${Math.abs(tx.amount).toFixed(2)}`,
        cls: into ? "budget-positive budget-tx-amount" : "budget-negative budget-tx-amount"
      });
      const btns = row.createDiv({ cls: "budget-goal-btns budget-goal-inbox-btns" });
      const answer = async (goalId, label) => {
        const done = await this.plugin.answerGoalTransfer(tx.id, goalId);
        if (!done) {
          new Notice("That transfer or goal has changed since this opened. Take another look.");
        } else if (done.skipped) {
          new Notice("Left out of your goals.");
        } else {
          new Notice(
            `$${Math.abs(tx.amount).toFixed(2)} ${into ? "added to" : "taken off"} ${label}` +
              (done.matched ? ", matched to the contribution you logged." : ".")
          );
        }
        await this.plugin.refreshAfterDataChange();
      };
      goalIds.forEach((id) => {
        const g = goalsById.get(id);
        if (!g) return;
        const likely = (suggested || []).includes(id);
        const b = btns.createEl("button", { text: g.name, cls: `budget-btn${likely ? " mod-cta" : ""}` });
        b.setAttr("title", likely ? `You logged a contribution of this amount to ${g.name}` : `${into ? "Add this to" : "Take this off"} ${g.name}`);
        b.onclick = () => answer(id, g.name);
      });
      const skip = btns.createEl("button", { text: "Not for a goal", cls: "budget-btn" });
      skip.setAttr("title", "Interest, a stray deposit, or money that was already there — don't count it toward any goal");
      skip.onclick = () => answer(null, "");
    });
    if (n > shown.length) {
      list.createEl("p", { text: `${n - shown.length} more after these.`, cls: "budget-muted budget-inbox-more" });
    }
    bindInboxToggle({ inbox, badge, action }, { open: !!this.goalInboxOpen, onChange: (open) => (this.goalInboxOpen = open) });
  }

  renderGoalsCard(container, ctx) {
    const { allTx, rules } = ctx;
    const txById = new Map((allTx || []).filter((t) => t && t.id).map((t) => [t.id, t]));
    // ---- Savings goals ----
    // Capped funds share the goals file but not this list, unless one has been
    // put here; they render after the goals, which is also the order surplus
    // reaches them.
    const goals = regularGoals(ctx.savingsGoals);
    const sinking = sinkingFunds(ctx.savingsGoals);
    const allFunds = cappedFunds(ctx.savingsGoals);
    const fundsHere = allFunds.filter((f) => fundPlacement(f) === "goals");
    const goalsCard = container.createDiv({ cls: "budget-card budget-goals-card" });
    const goalsHead = goalsCard.createDiv({ cls: "budget-sub-head" });
    goalsHead.createEl("h4", { text: "Savings goals" });
    const headBtns = goalsHead.createDiv({ cls: "budget-goals-head-btns" });
    const addGoalBtn = headBtns.createEl("button", { text: "New goal", cls: "budget-btn" });
    addGoalBtn.onclick = () => {
    new SavingsGoalModal(this.app, async (goal) => {
      goal.id = genId("goal");
      goal.contributions = [];
      tidyGoalPlacement(goal);
      const list = await readJSON(this.app, FILES.savingsGoals, []);
      list.push(goal);
      await writeJSON(this.app, FILES.savingsGoals, list);
      const added = goal.account_id ? await this.plugin.assignGoalTransfersNow() : 0;
      new Notice(`Created goal: ${goal.name}.` + goalTransfersAddedText(added));
      await this.plugin.refreshAfterDataChange();
    }, null, goalPlacementChoices(ctx.accounts, ctx.savingsGoals)).open();
    };
    const addFundBtn = headBtns.createEl("button", { text: "New capped fund", cls: "budget-btn" });
    addFundBtn.setAttr("title", "A fund that follows a savings account's balance, up to a ceiling");
    addFundBtn.onclick = () => this.plugin.promptCappedFund();
    const addSinkBtn = headBtns.createEl("button", { text: "New sinking fund", cls: "budget-btn" });
    addSinkBtn.setAttr("title", "A bill like rent, set aside a little each paycheck");
    addSinkBtn.onclick = () => this.plugin.promptSinkingFund();

    if (allFunds.length) this.fundDropSlot(goalsCard, "goals", "Drop here to show it in Savings goals");

    const transferQueue = goalTransferQueue(allTx, ctx.savingsGoals);
    if (transferQueue.ask.length) this.renderGoalTransferInbox(goalsCard, transferQueue.ask, ctx);

    if (goals.length === 0 && !fundsHere.length && !sinking.length) {
    goalsCard.createEl("p", {
      text: "No goals yet. Sinking funds are useful for irregular costs \u2014 vet bills, car repairs, annual renewals.",
      cls: "budget-muted"
    });
    } else {
    const periodDays = this.lastResult ? Math.max(daysBetween(this.lastResult.todayStr, this.lastResult.nextPaydayStr), 1) : 14;
    const payScheduleNow = resolvePaySchedule(this.plugin.settings, allTx);
    // What each goal kept in checking has that checking doesn't.
    const cover = checkingCover(ctx.savingsGoals, ctx.accounts);
    const cashName = (cashAccount(ctx.accounts) && accountLabel(cashAccount(ctx.accounts))) || "Checking";
    goals.concat(sinking).forEach((g) => {
      // A sinking fund shows what's set aside for it, not a goal's saved amount.
      const sinkRow = isSinkingFund(g) ? sinkingHold(g, { schedule: payScheduleNow, todayStr: todayLocal(), periodDays }) : null;
      const p = sinkRow ? sinkingProgress(sinkRow) : goalProgress(g);
      const row = goalsCard.createDiv({ cls: "budget-goal-row" });

      const top = row.createDiv({ cls: "budget-goal-top" });
      const nameEl = top.createDiv({ cls: "budget-goal-name" });
      nameEl.createSpan({ text: g.name });
      if (p.complete) nameEl.createSpan({ text: "funded", cls: "budget-badge budget-badge-keep" });
      top.createSpan({
        text: `$${p.saved.toFixed(2)} / $${p.target.toFixed(2)}`,
        cls: "budget-amount"
      });

      // Dashed and red when what's set aside in checking isn't all there.
      const uncovered = isCheckingGoal(g) ? cover.get(g.id) || 0 : 0;
      const unbacked = uncovered > 0;
      const track = row.createDiv({ cls: `budget-progress-track${unbacked ? " budget-progress-short" : ""}` });
      if (unbacked) track.setAttr("title", `$${uncovered.toFixed(2)} of this isn't in ${cashName}`);
      const fill = track.createDiv({ cls: `budget-progress-fill${p.complete ? " budget-progress-done" : ""}` });
      fill.style.width = `${p.pct.toFixed(1)}%`;

      // One quiet line under the bar: what's left, the pace it asks, and which
      // account it follows. Notes that only matter sometimes live in the
      // tooltip instead of taking a line of their own.
      const meta = row.createDiv({ cls: "budget-goal-meta" });
      const pace = goalPace(g, todayLocal(), periodDays, resolvePaySchedule(this.plugin.settings, allTx));
      const bits = [];
      let note = "";
      const due = g.target_date ? formatShortDate(g.target_date) : "";
      if (sinkRow) {
        bits.push(`$${sinkRow.perCheck.toFixed(2)} a check`, sinkRow.overdue ? `was due ${formatShortDate(sinkRow.due)}` : `due ${formatShortDate(sinkRow.due)}`);
      } else if (p.complete) {
        bits.push("Goal reached.");
      } else if (pace && g.target_date) {
        bits.push(`$${p.remaining.toFixed(2)} to go`);
        if (pace.days <= 0) {
          bits.push(`target date ${due} has passed`);
        } else if (pace.paychecks === 0) {
          bits.push(`no paycheck before ${due}, so it all comes from this one`);
        } else if (pace.exact) {
          bits.push(`${pace.paychecks} paycheck${pace.paychecks === 1 ? "" : "s"} of $${pace.perPeriod.toFixed(2)}`, `by ${due}`);
          if (pace.inferred) note = "Pay schedule inferred from your paycheck history.";
        } else {
          bits.push(`about $${pace.perPeriod.toFixed(2)} a paycheck`, `by ${due} (${pace.days} days)`);
          note = "Set a pay schedule in Settings for an exact count.";
        }
      } else {
        bits.push(`$${p.remaining.toFixed(2)} to go`);
      }
      const goalAccount = g.account_id ? (ctx.accounts || []).find((a) => a && a.id === g.account_id) : null;
      if (isCheckingGoal(g)) bits.push(`set aside in ${cashName}`);
      if (g.account_id) {
        bits.push(
          `follows ${goalAccount ? accountLabel(goalAccount) : `${g.account_id} (no longer in your accounts)`}` +
            (g.track_from && !sinkRow ? ` since ${formatShortDate(g.track_from)}` : "")
        );
      }
      const metaSpan = meta.createSpan({ text: bits.join(" \u00b7 ") });
      if (note) metaSpan.setAttr("title", note);

      const btns = row.createDiv({ cls: "budget-goal-btns" });

      if (sinkRow) {
        const paidBtn = btns.createEl("button", { text: "Paid", cls: "budget-btn" });
        paidBtn.setAttr("title", "Pick the payment that covered this due date");
        paidBtn.onclick = () => this.plugin.markSinkingPaid(g.id);
        if ((g.linked_payments || []).length) {
          const undoPaid = btns.createEl("button", { text: "Undo last paid", cls: "budget-btn" });
          undoPaid.onclick = () => this.plugin.undoSinkingPaid(g.id);
        }
      }

      if (!sinkRow) {
      // Pinning is one goal at a time, so this toggles rather than accumulates.
      const pinBtn = btns.createEl("button", {
        text: g.pinned ? "Unpin" : "Pin to dashboard",
        cls: `budget-btn${g.pinned ? " budget-btn-necessity" : ""}`
      });
      pinBtn.setAttr(
        "title",
        g.pinned
          ? "Stop showing this goal at the top of the Overview"
          : "Show this goal at the top of the Overview, replacing whatever is pinned now"
      );
      pinBtn.onclick = async () => {
        await setPinnedGoal(this.app, g.pinned ? null : g.id);
        new Notice(g.pinned ? `Unpinned ${g.name}.` : `Pinned ${g.name} to the dashboard.`);
        await this.plugin.refreshAfterDataChange();
      };

      const fundBtn = btns.createEl("button", { text: "Add Funds", cls: "budget-btn mod-cta" });
      fundBtn.onclick = () => {
        new AddFundsModal(this.app, g, this.lastResult ? this.lastResult.freeCash : null, async (amount, note) => {
          const updated = await addGoalFunds(this.app, g.id, amount, note);
          if (updated) {
            new Notice(
              `$${Math.abs(amount).toFixed(2)} ${amount < 0 ? "removed from" : "added to"} ${updated.name}.` +
                (amount > 0 ? (isCheckingGoal(updated) ? " Set aside in checking." : " Held back from free cash until matched to a transfer.") : "")
            );
            await this.plugin.refreshAfterDataChange();
          }
        }).open();
      };
      }
      const editBtn = btns.createEl("button", { text: "Edit", cls: "budget-btn" });
      editBtn.onclick = () => {
        if (sinkRow) {
          this.plugin.promptSinkingFund(g);
          return;
        }
        new SavingsGoalModal(
          this.app,
          async (patch) => {
            const list = await readJSON(this.app, FILES.savingsGoals, []);
            const i = list.findIndex((x) => x.id === g.id);
            if (i >= 0) {
              list[i] = tidyGoalPlacement(Object.assign({}, list[i], patch));
              await writeJSON(this.app, FILES.savingsGoals, list);
              const added = list[i].account_id ? await this.plugin.assignGoalTransfersNow() : 0;
              new Notice(`Updated ${patch.name}.` + goalTransfersAddedText(added));
              await this.plugin.refreshAfterDataChange();
            }
          },
          g,
          goalPlacementChoices(ctx.accounts, ctx.savingsGoals, g)
        ).open();
      };

      const delGoal = btns.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
      delGoal.onclick = () => {
        if (sinkRow) {
          this.plugin.confirmDeleteSinkingFund(g);
          return;
        }
        const pr = goalProgress(g);
        const unlinked = isCheckingGoal(g) ? 0 : (g.contributions || []).filter((c) => !c.linked_tx_id && c.amount > 0).length;
        new ConfirmModal(this.app, {
          title: `Delete “${g.name}”?`,
          body: [
            `$${pr.saved.toFixed(2)} of contribution history will be removed along with the goal.`,
            isCheckingGoal(g) && pr.saved > 0 ? `The $${pr.saved.toFixed(2)} set aside in checking becomes spendable again.` : null,
            unlinked
              ? `${unlinked} unmatched contribution${unlinked === 1 ? "" : "s"} are currently held back from free cash — deleting returns that money to spendable.`
              : null,
            g.account_id ? "Its transfers won't be offered to the other goals on the account." : null,
            "This doesn't move any real money; it only stops tracking the goal."
          ],
          onConfirm: async () => {
            const list = await readJSON(this.app, FILES.savingsGoals, []);
            // Its account's transfers stay out of the queue rather than landing
            // on whichever goal is left on the account at the next sync.
            await this.plugin.releaseGoalTransfers((g.contributions || []).map((c) => c && c.linked_tx_id), { skip: true });
            await writeJSON(this.app, FILES.savingsGoals, list.filter((x) => x.id !== g.id));
            new Notice(`Deleted ${g.name}.`);
            await this.plugin.refreshAfterDataChange();
          }
        }).open();
      };

      // ---- Contributions ledger ----
      const contribs = (g.contributions || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
      if (contribs.length) {
        const inChecking = isCheckingGoal(g);
        const heldBack = inChecking ? 0 : round2(
          contribs.filter((c) => !c.linked_tx_id && c.amount > 0).reduce((s, c) => s + c.amount, 0)
        );
        const body = this.collapsible(
          row,
          `goal-contribs-${g.id}`,
          "Contributions",
          heldBack > 0 ? `${contribs.length} \u00b7 $${heldBack.toFixed(2)} held back from free cash` : String(contribs.length),
          false
        );

        contribs.forEach((c) => {
          const cr = body.createDiv({ cls: "budget-contrib-row" });
          const left = cr.createDiv({ cls: "budget-contrib-main" });
          left.createSpan({
            text: `${c.amount < 0 ? "-" : "+"}$${Math.abs(c.amount).toFixed(2)}`,
            cls: `budget-amount ${c.amount < 0 ? "budget-negative" : "budget-positive"}`
          });
          const meta = left.createDiv({ cls: "budget-contrib-meta" });
          meta.createSpan({ text: c.date });
          if (c.note) meta.createSpan({ text: c.note });
          const linkedTx = c.linked_tx_id ? txById.get(c.linked_tx_id) : null;
          const fromAccount = !!(linkedTx && g.account_id && linkedTx.account_id === g.account_id);
          if (c.linked_tx_id && fromAccount) {
            meta.createSpan({
              text: c.amount < 0 ? "taken out of savings" : "transfer to savings",
              cls: "budget-badge budget-badge-keep"
            });
          } else if (c.linked_tx_id) {
            meta.createSpan({ text: "matched to transaction", cls: "budget-badge budget-badge-keep" });
          } else if (c.amount > 0) {
            meta.createSpan({ text: inChecking ? "set aside" : "held back from free cash", cls: "budget-badge budget-badge-manual" });
          }

          const acts = cr.createDiv({ cls: "budget-contrib-btns" });
          if (c.linked_tx_id && fromAccount && c.source === "account") {
            // Added from the account, so undoing it takes it off the goal and
            // puts the transfer back in the queue to be assigned again.
            const unassign = acts.createEl("button", { text: "Unassign", cls: "budget-btn" });
            unassign.setAttr("title", "Take this transfer off the goal; it goes back to the transfers waiting for a goal");
            unassign.onclick = async () => {
              await deleteContribution(this.app, g.id, c.id);
              await this.plugin.releaseGoalTransfers([c.linked_tx_id]);
              new Notice("Unassigned \u2014 it's back with the transfers waiting for a goal.");
              await this.plugin.refreshAfterDataChange();
            };
          } else if (c.linked_tx_id) {
            const unlink = acts.createEl("button", { text: "Unmatch", cls: "budget-btn" });
            unlink.onclick = async () => {
              await unlinkContribution(this.app, g.id, c.id);
              if (fromAccount) await this.plugin.releaseGoalTransfers([c.linked_tx_id]);
              new Notice("Unmatched \u2014 this amount is held back from free cash again.");
              await this.plugin.refreshAfterDataChange();
            };
          } else if (c.amount > 0 && !inChecking) {
            const link = acts.createEl("button", { text: "Match transaction", cls: "budget-btn" });
            link.onclick = () => {
              const cands = contributionCandidates(c, allTx, goals, ctx.ownership);
              new LinkContributionModal(
                this.app,
                g,
                c,
                cands,
                async (tx) => {
                  await linkContribution(this.app, g.id, c.id, tx);
                  new Notice(`Matched to ${displayMerchant(tx.merchant_raw, rules)} on ${tx.date}.`);
                  await this.plugin.refreshAfterDataChange();
                },
                rules
              ).open();
            };
          }
          if (c.source === "account" && fromAccount) return;
          const del = acts.createEl("button", { text: "Remove", cls: "budget-btn budget-btn-danger" });
          del.onclick = async () => {
            await deleteContribution(this.app, g.id, c.id);
            if (fromAccount) await this.plugin.releaseGoalTransfers([c.linked_tx_id]);
            new Notice("Contribution removed.");
            await this.plugin.refreshAfterDataChange();
          };
        });
      }
    });

    const inCheckingHeld = checkingGoalsHeld(goals);
    const totalHeld = round2(earmarkedSavings(goals) - inCheckingHeld);
    if (totalHeld > 0) {
      goalsCard.createEl("p", {
        text: `$${totalHeld.toFixed(2)} is held back from free cash for goals. Match a contribution to its transfer transaction once it shows up in an import and it stops being held back \u2014 your balance will already account for it.`,
        cls: "budget-muted budget-apply-scope"
      });
    }
    if (inCheckingHeld > 0) {
      const shortNow = checkingShortfall(ctx.savingsGoals, ctx.accounts);
      const where = (cashAccount(ctx.accounts) && accountLabel(cashAccount(ctx.accounts))) || "checking";
      goalsCard.createEl("p", {
        text: `$${inCheckingHeld.toFixed(2)} is set aside in ${where}.` + (shortNow > 0 ? ` It's $${shortNow.toFixed(2)} short.` : ""),
        cls: `budget-muted budget-apply-scope${shortNow > 0 ? " budget-short-note" : ""}`
      });
    }

    // After the goals and their note, which is about goals, not funds.
    fundsHere.forEach((f) => this.renderFundGoalRow(goalsCard, f, ctx, this.lastResult));
    }

  }

  renderSavingsBanner(container, sav, ctx) {
    const modeLabel = "Savings Focus";
    const banner = container.createDiv({
      cls: `budget-reloc-banner${sav.past ? " budget-reloc-past" : sav.imminent ? " budget-reloc-imminent" : ""}`
    });

    if (sav.invalid) {
      banner.createDiv({ text: modeLabel, cls: "budget-reloc-title" });
      banner.createDiv({
        text: "The saved deadline isn\u2019t a valid date \u2014 pick it again in Settings.",
        cls: "budget-reloc-sub"
      });
      return;
    }

    const left = banner.createDiv({ cls: "budget-reloc-left" });
    left.createDiv({ text: `\u{1F6A8} ${modeLabel}`, cls: "budget-reloc-title" });
    left.createDiv({
      text: sav.past
        ? `Deadline ${sav.deadline} has passed — turn this off in settings when you're done.`
        : "Extra debt payoff is paused. Minimums are still covered; the surplus is routed into your goals.",
      cls: "budget-reloc-sub"
    });

    if (sav.openEnded) return; // no deadline set — no countdown to show

    const right = banner.createDiv({ cls: "budget-reloc-count" });
    right.createDiv({
      text: sav.past ? `${Math.abs(sav.days)}` : `${sav.days}`,
      cls: "budget-reloc-days"
    });
    right.createDiv({
      text: sav.past
        ? `day${Math.abs(sav.days) === 1 ? "" : "s"} ago`
        : `day${sav.days === 1 ? "" : "s"} to deadline${sav.weeks >= 2 ? ` · ~${sav.weeks} weeks` : ""}`,
      cls: "budget-reloc-days-label"
    });

    // Pausing payoff is cheap for interest-bearing debt and expensive for a
    // deferred-interest plan that lapses mid-move.
    const risks = deferredRisksDuring(
      ctx.installmentDebts,
      todayLocal(),
      sav.deadline
    );
    risks.forEach((r) => {
      const warn = container.createDiv({ cls: "budget-warning" });
      warn.setText(
        `${r.provider} is 0% only until ${r.payoffDeadline}. Miss that and ${r.apr}% applies retroactively to the original $${(r.principal || 0).toFixed(2)} — $${r.balance.toFixed(2)} is still owed. This one is worth clearing even while hoarding cash.`
      );
    });
  }

  async renderPinnedGoal(container, ctx, sav) {
    const goal = findPriorityGoal(ctx.savingsGoals || []);

    if (!goal) {
      const hint = container.createDiv({ cls: "budget-card budget-reloc-hint" });
      // Capped funds can't be pinned — they have a placement of their own.
      const goals = regularGoals(ctx.savingsGoals);
      if (goals.length) {
        // Goals exist, none is pinned. Say what to press rather than describing
        // a naming convention the user can't see.
        hint.createEl("p", {
          text: "No goal pinned. Press “Pin to dashboard” on any savings goal below to track it here.",
          cls: "budget-muted"
        });
        return;
      }
      hint.createEl("p", {
        text: "No savings goals yet. Create one and you can pin it here to keep it in front of you.",
        cls: "budget-muted"
      });
      const btn = hint.createEl("button", { text: "Create a savings goal", cls: "budget-btn mod-cta" });
      btn.onclick = () => {
        new SavingsGoalModal(this.app, async (g) => {
          g.id = genId("goal");
          g.contributions = [];
          // The first goal created from here is the one this card is for, so it
          // arrives pinned rather than needing a second press.
          g.pinned = true;
          const list = await readJSON(this.app, FILES.savingsGoals, []);
          list.forEach((x) => delete x.pinned);
          list.push(g);
          await writeJSON(this.app, FILES.savingsGoals, list);
          new Notice(`Created ${g.name} and pinned it here.`);
          this.render();
        }, { name: "", target_amount: "", saved_amount: "0", target_date: sav.deadline || "" }).open();
      };
      return;
    }

    const p = goalProgress(goal);
    const card = container.createDiv({ cls: "budget-card budget-pinned-goal" });

    const head = card.createDiv({ cls: "budget-goal-top" });
    const name = head.createDiv({ cls: "budget-goal-name" });
    name.createSpan({ text: goal.name });
    name.createSpan({ text: "pinned", cls: "budget-badge budget-badge-pinned" });
    head.createSpan({ text: `$${p.saved.toFixed(2)} / $${p.target.toFixed(2)}`, cls: "budget-amount" });

    const pinnedShort = isCheckingGoal(goal) && (checkingCover(ctx.savingsGoals, ctx.accounts).get(goal.id) || 0) > 0;
    const track = card.createDiv({ cls: `budget-progress-track budget-pinned-track${pinnedShort ? " budget-progress-short" : ""}` });
    const fill = track.createDiv({
      cls: `budget-progress-fill budget-pinned-fill${p.complete ? " budget-pinned-done" : ""}`
    });
    fill.style.width = `${p.pct.toFixed(1)}%`;

    const meta = card.createDiv({ cls: "budget-goal-meta" });
    if (p.complete) {
      meta.createSpan({ text: "Funded. Anything further is cushion." , cls: "budget-positive" });
    } else {
      const pace = goalPace(
        goal,
        todayLocal(),
        this.lastResult ? Math.max(daysBetween(this.lastResult.todayStr, this.lastResult.nextPaydayStr), 1) : 14,
        resolvePaySchedule(this.plugin.settings, ctx.allTx)
      );
      const bits = [`$${p.remaining.toFixed(2)} to go`];
      if (sav.deadline && !sav.past) {
        const paydays = paydaysBetween(
          resolvePaySchedule(this.plugin.settings, ctx.allTx),
          todayLocal(),
          sav.deadline
        );
        if (paydays && paydays.length) {
          bits.push(
            `${paydays.length} paycheck${paydays.length === 1 ? "" : "s"} before ${sav.deadline}`,
            `$${(p.remaining / paydays.length).toFixed(2)} each`
          );
        } else if (pace && pace.perPeriod) {
          bits.push(`about $${pace.perPeriod.toFixed(2)} per paycheck`);
        }
      }
      meta.createSpan({ text: bits.join(" \u00b7 ") });
    }

    const btns = card.createDiv({ cls: "budget-goal-btns" });
    // Unpin from the card itself, so undoing it doesn't mean hunting for the
    // goal further down the page.
    const unpin = btns.createEl("button", { text: "Unpin", cls: "budget-btn" });
    unpin.setAttr("title", "Stop showing this goal at the top of the Overview");
    unpin.onclick = async () => {
      await setPinnedGoal(this.app, null);
      new Notice(`Unpinned ${goal.name}.`);
      await this.plugin.refreshAfterDataChange();
    };
    const fund = btns.createEl("button", { text: "Add Funds", cls: "budget-btn mod-cta" });
    fund.onclick = () => {
      new AddFundsModal(this.app, goal, this.lastResult ? this.lastResult.freeCash : null, async (amount, note) => {
        const updated = await addGoalFunds(this.app, goal.id, amount, note);
        if (updated) {
          new Notice(`$${Math.abs(amount).toFixed(2)} into ${updated.name}.`);
          await this.plugin.refreshAfterDataChange();
        }
      }).open();
    };
    const edit = btns.createEl("button", { text: "Edit", cls: "budget-btn" });
    edit.onclick = () => {
      new SavingsGoalModal(
        this.app,
        async (patch) => {
          const list = await readJSON(this.app, FILES.savingsGoals, []);
          const i = list.findIndex((x) => x.id === goal.id);
          if (i >= 0) {
            list[i] = tidyGoalPlacement(Object.assign({}, list[i], patch));
            await writeJSON(this.app, FILES.savingsGoals, list);
            this.render();
          }
        },
        goal
      ).open();
    };
  }
}

export { GoalCards };
