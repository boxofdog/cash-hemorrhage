// The Debts tab: cards, plans and loans, their applied payments, and the chart.

import { Notice, Menu } from "obsidian";
import { FILES } from "../../core/constants.js";
import { daysBetween, formatChartDate, formatShortDate, todayLocal } from "../../core/dates.js";
import { round2 } from "../../core/money.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import { debtBalance, debtKey, debtLabel, totalDebt } from "../../debts/common.js";
import { cardBalanceState, reanchorCardBalance } from "../../debts/credit-cards.js";
import { DEBT_TYPE_LABELS, debtChartSeries } from "../../debts/history.js";
import { remainingInstallments } from "../../debts/installment-debts.js";
import {
  isLoan, LOAN_TYPES, loanEquity, loanExtraSavings, loanPayoff, loanSchedule, loanState, loanType
} from "../../debts/loans.js";
import { applyPickedPayments, sameDebtKind } from "../../debts/payments.js";
import { projectPayoff } from "../../debts/payoff.js";
import { candidatePayments } from "../../transactions/candidates.js";
import { displayMerchant } from "../../transactions/categorization.js";
import { buildDebtChart, enableChartHover } from "../charts/line-charts.js";
import { setSvgContent } from "../charts/svg.js";
import { ConfirmModal } from "../modals/confirm.js";
import { EditBalanceModal } from "../modals/debts.js";
import { closedLoanSummary } from "../modals/loans.js";
import { ApplyPaymentModal, EditAppliedPaymentModal } from "../modals/payments.js";

class DebtsTab {
  // A loan's own lines under its terms: when it's paid off and what interest
  // is left, what an extra $50 a month would do, what it's worth against what's
  // owed, and where the balance comes from.
  renderLoanDetail(textCol, nameLine, loan) {
    const today = todayLocal();
    const st = loanState(loan, today);
    if (!st.started && loan.next_due_date && loan.next_due_date > today) {
      nameLine.createSpan({ text: `starts ${formatChartDate(loan.next_due_date)}`, cls: "budget-badge budget-badge-manual" });
    }
    const p = loanPayoff(loan, { todayStr: today });
    const month = (d) => {
      const [y, m] = String(d).split("-");
      return `${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(m) - 1]} ${y}`;
    };
    if (p.never) {
      textCol.createDiv({ text: "The payment doesn't cover the interest, so this never gets paid off. Check the payment and APR.", cls: "budget-debt-meta budget-debt-stale" });
    } else if (!p.done) {
      textCol.createDiv({
        text: `${p.payments} payment${p.payments === 1 ? "" : "s"} left \u00b7 paid off ${month(p.payoffDate)} \u00b7 $${p.interest.toFixed(2)} interest to go`,
        cls: "budget-debt-meta"
      });
      const faster = loanExtraSavings(loan, 50, today);
      if (faster && faster.months > 0) {
        textCol.createDiv({
          text: `$50 more a month: paid off ${faster.months} month${faster.months === 1 ? "" : "s"} sooner, $${faster.interest.toFixed(2)} less interest`,
          cls: "budget-debt-meta budget-loan-extra"
        });
      }
    }
    // What it's worth and where the balance comes from share one quiet line.
    const equity = loanEquity(loan, today);
    const worth =
      equity != null
        ? `Worth ~$${Number(loan.estimated_value).toFixed(2)} \u00b7 ${equity >= 0 ? `$${equity.toFixed(2)} equity` : `$${Math.abs(equity).toFixed(2)} underwater`}`
        : "";
    const a = loan.balance_anchor || {};
    const since = st.paymentsCounted ? `, less ${st.paymentsCounted} payment${st.paymentsCounted === 1 ? "" : "s"} since` : "";
    const source =
      a.source === "simplefin"
        ? `Balance from SimpleFIN on ${formatShortDate(a.date)}${since}`
        : loan.simplefin_id
          ? "Linked to SimpleFIN \u2014 the lender's balance comes in at the next sync"
          : st.paymentsCounted
            ? `Balance from $${(Number(a.amount) || 0).toFixed(2)} on ${formatShortDate(a.date || loan.loan_date || today)}${since}`
            : `Balance as entered ${formatShortDate(a.date || loan.loan_date || today)}`;
    textCol.createDiv({
      text: [worth, source].filter(Boolean).join(" \u00b7 "),
      cls: `budget-debt-meta budget-debt-seam${equity != null && equity < 0 ? " budget-debt-stale" : ""}`
    });
  }

  // The payments applied to a debt, in a list under its row. Each can be
  // corrected, moved to another debt of the same kind, or taken back.
  renderAppliedPayments(row, debt, kind, ctx) {
    const { allTx, rules } = ctx;
    const list = row.createDiv({ cls: "budget-debt-applied-list" });
    const byId = new Map((allTx || []).filter((t) => t && t.id).map((t) => [t.id, t]));
    const key = debtKey(debt);
    const others = (ctx.allDebts || []).filter((d) => d && debtKey(d) !== key && sameDebtKind(d, debt));
    (debt.applied_payments || [])
      .map((p, i) => ({ p, i }))
      .sort((a, b) => ((b.p.date || "") < (a.p.date || "") ? -1 : (b.p.date || "") > (a.p.date || "") ? 1 : b.i - a.i))
      .forEach(({ p, i }) => {
        const line = list.createDiv({ cls: "budget-apply-row budget-applied-row" });
        const tx = p.tx_id ? byId.get(p.tx_id) : null;
        const label = line.createDiv({ cls: "budget-apply-label" });
        label.createDiv({ text: tx ? displayMerchant(tx.merchant_raw, rules) : p.tx_id ? "(transaction deleted)" : "Typed in" });
        const meta = label.createDiv({ cls: "budget-apply-meta" });
        meta.createSpan({ text: p.date ? formatShortDate(p.date) : "no date" });
        if (p.extra) meta.createSpan({ text: "extra toward principal", cls: "budget-badge budget-badge-empty" });
        line.createSpan({ text: `$${Math.abs(Number(p.amount) || 0).toFixed(2)}`, cls: "budget-amount" });
        const btns = line.createDiv({ cls: "budget-applied-btns" });
        btns.createEl("button", { text: "Edit", cls: "budget-btn" }).onclick = () => {
          new EditAppliedPaymentModal(this.app, p, kind === "loan", (changes) => this.plugin.editPayment(key, kind, i, changes)).open();
        };
        if (others.length) {
          const move = btns.createEl("button", { text: "Move to\u2026", cls: "budget-btn" });
          move.setAttr("title", "Put this payment on another debt");
          move.onclick = (evt) => {
            const menu = new Menu();
            others.forEach((d) =>
              menu.addItem((item) => {
                item.setTitle(debtLabel(d));
                item.onClick(() => this.plugin.movePayment(key, kind, i, debtKey(d)));
              })
            );
            const rect = typeof move.getBoundingClientRect === "function" ? move.getBoundingClientRect() : null;
            if (rect) menu.showAtPosition({ x: rect.left, y: rect.bottom });
            else menu.showAtMouseEvent(evt);
          };
        }
        const undo = btns.createEl("button", { text: "Unapply", cls: "budget-btn" });
        undo.setAttr("title", "Take this payment back off the debt");
        undo.onclick = () => this.plugin.unapplyPayment(key, kind, i);
      });
  }

  async renderDebts(container, ctx) {
    const { allTx, revolvingDebts, installmentDebts, allDebts, categoryMetaList } = ctx;
    const accounts = ctx.accounts || [];
    // The render's single index. Without fixed expenses, goals and subscription
    // keys in it, this tab's Apply Payment list would still offer a transaction
    // already linked to a bill or a contribution — the exact cross-class leak
    // the ownership index exists to close.
    const ownership = ctx.ownership;
    // ---- Current debts + progress ----
    const debtCard = container.createDiv({ cls: "budget-card budget-debt-card" });
    const debtHead = debtCard.createDiv({ cls: "budget-debt-head" });
    debtHead.createEl("h4", { text: "Current debts" });
    const grandTotal = totalDebt(revolvingDebts, installmentDebts, allTx);
    debtHead.createSpan({ text: `$${grandTotal.toFixed(2)} total`, cls: "budget-debt-total" });
    const addLoan = debtHead.createEl("button", { text: "Add loan", cls: "budget-btn budget-debt-add" });
    addLoan.setAttr("title", "A car loan, mortgage, student or personal loan");
    addLoan.onclick = () => this.plugin.promptLoan();

    if (allDebts.length === 0) {
      debtCard.createEl("p", {
        text: "No debts tracked yet \u2014 add a loan here, or card terms and BNPL plans in Settings \u2192 Debts & plans.",
        cls: "budget-muted"
      });
    } else {
      const renderDebtRow = (debt, kind) => {
        // A card's balance is the anchor plus what has posted to it since. Both
        // halves get shown below, because the card and checking statements
        // import on different cadences and a single number hides which one is
        // behind.
        const cardState = kind === "cc" ? cardBalanceState(debt, allTx) : null;
        const bal = cardState ? cardState.balance : debtBalance(debt);
        const row = debtCard.createDiv({ cls: "budget-debt-row" });

        const textCol = row.createDiv({ cls: "budget-debt-text-col" });
        const nameLine = textCol.createDiv({ cls: "budget-debt-name" });
        nameLine.createSpan({ text: debtLabel(debt) });
        nameLine.createSpan({ text: kind === "cc" ? "credit card" : kind === "loan" ? LOAN_TYPES[loanType(debt)].label.toLowerCase() : "BNPL", cls: "budget-badge budget-badge-transfer" });
        const loanDetail = kind === "loan";
        if (debt.deferred_interest_risk && debt.deferred_interest_risk.applies) {
          nameLine.createSpan({
            text: `0% until ${debt.deferred_interest_risk.payoff_deadline}`,
            cls: "budget-badge budget-badge-warn"
          });
        }

        const bits = [];
        if ((kind === "cc" || kind === "loan") && debt.apr) bits.push(`${debt.apr}% APR`);
        if (kind === "loan") {
          const started = (debt.applied_payments || []).length > 0;
          const next = loanSchedule(debt).nextDue || debt.next_due_date;
          bits.push(`$${(debt.installment_amount || 0).toFixed(2)}/mo`);
          // Before the first payment, the "starts" badge says when. After, a due
          // date already past is a payment not applied yet.
          const soon = !started && next && next > todayLocal();
          if (next && !soon) bits.push(!started || next < todayLocal() ? `${formatChartDate(next)} payment not applied` : `next ${formatChartDate(next)}`);
        }
        if (kind === "bnpl") {
          const left = remainingInstallments(debt);
          bits.push(`${left} \u00d7 $${(debt.installment_amount || 0).toFixed(2)} left`);
          if (debt.next_due_date) bits.push(`next ${formatShortDate(debt.next_due_date)}`);
        }
        textCol.createDiv({ text: bits.join(" \u00b7 "), cls: "budget-debt-meta" });
        if (loanDetail) this.renderLoanDetail(textCol, nameLine, debt);

        // What's been applied to it, one tap away: each payment can be corrected,
        // moved to another debt, or taken back.
        const applied = (debt.applied_payments || []).length;
        const appliedKey = `applied-${debtKey(debt)}`;
        const appliedOpen = applied > 0 && !!this.sectionOpen[appliedKey];
        if (applied) {
          const toggle = textCol.createEl("button", { text: `${applied} payment${applied === 1 ? "" : "s"} applied`, cls: "budget-debt-applied-toggle" });
          toggle.setAttr("aria-expanded", appliedOpen ? "true" : "false");
          toggle.createSpan({ cls: `budget-debt-applied-chevron${appliedOpen ? " is-open" : ""}`, attr: { "aria-hidden": "true" } });
          toggle.onclick = () => {
            this.sectionOpen[appliedKey] = !appliedOpen;
            this.render();
          };
        }

        if (cardState) {
          // One quiet line: where the balance started, what has posted since,
          // and how recent the import is. The anchor and the ledger can be days
          // apart, and saying so beats a figure that silently stops at the last
          // import.
          const parts = [`from $${cardState.anchor.toFixed(2)}${cardState.since ? ` on ${formatShortDate(cardState.since)}` : ""}`];
          if (cardState.derived) {
            if (cardState.chargeCount) {
              parts.push(`+$${cardState.charges.toFixed(2)} in ${cardState.chargeCount} charge${cardState.chargeCount === 1 ? "" : "s"}`);
            }
            if (cardState.paymentCount) {
              parts.push(`\u2212$${cardState.payments.toFixed(2)} in ${cardState.paymentCount} payment${cardState.paymentCount === 1 ? "" : "s"}`);
            }
          } else {
            parts.push("nothing posted since");
          }
          const acct = accounts.find((a) => a.id === debt.account_id);
          const through = acct && acct.last_imported_through;
          let behind = 0;
          if (through) {
            behind = daysBetween(through, todayLocal());
            parts.push(
              behind > 0
                ? `imported through ${formatShortDate(through)} (${behind} day${behind === 1 ? "" : "s"} behind)`
                : `imported through ${formatShortDate(through)}`
            );
          }
          textCol.createDiv({
            text: parts.join(" \u00b7 "),
            cls: `budget-debt-meta budget-debt-seam${behind > 3 ? " budget-debt-stale" : ""}`
          });
        }

        const amtCol = row.createDiv({ cls: "budget-debt-amt-col" });
        amtCol.createSpan({ text: `$${bal.toFixed(2)}`, cls: "budget-amount" });

        const pending = candidatePayments(debt, allTx, allDebts, categoryMetaList, ownership);
        const btnCol = row.createDiv({ cls: "budget-debt-btn-col" });

        const applyBtn = btnCol.createEl("button", {
          text: pending.length ? `Apply payment (${pending.length})` : "Apply payment",
          cls: pending.length ? "budget-btn mod-cta" : "budget-btn"
        });
        applyBtn.onclick = () => {
          new ApplyPaymentModal(this.app, debt, pending, async (picked, opts = {}) => {
            const file = kind === "cc" ? FILES.revolvingDebts : FILES.installmentDebts;
            const list = await readJSON(this.app, file, []);
            const idx = list.findIndex((d) => debtKey(d) === debtKey(debt));
            if (idx < 0) return;
            // Once an installment is covered, the due date rolls forward. Without
            // this the Overview has to infer "is it still due?" from payment
            // dates, which disagrees with the Debts tab the moment a payment was
            // made outside the current pay period — e.g. prepaying before import.
            const advanced = applyPickedPayments(list[idx], picked, opts, kind);

            await writeJSON(this.app, file, list);
            const sum = picked.reduce((s, p) => s + Math.abs(p.amount), 0);
            new Notice(
              `Applied $${sum.toFixed(2)} to ${debtLabel(debt)}.` +
                (advanced ? ` Installment covered — next due ${advanced}.` : ""),
              9000
            );
            await this.plugin.snapshotDebt();
            await this.plugin.refreshAfterDataChange();
          }, ctx.rules, categoryMetaList, async () => {
            // The debt row captured its candidate list when it rendered. Refresh
            // after a review decision so reopening Apply Payment cannot reuse a
            // stale list that still contains the transaction we just dismissed.
            await this.plugin.refreshAfterDataChange();
          }, allTx, ownership).open();
        };

        // Everything that changes the debt itself sits behind one Edit menu, so
        // a row shows its balance and the one thing you do most: apply a payment.
        const deleteDebt = () => {
          new ConfirmModal(this.app, {
            title: `Delete “${debtLabel(debt)}”?`,
            body: [
              `Removes the debt, its $${bal.toFixed(2)} balance and its applied-payment history.`,
              "Transactions stay put — only the debt record goes. Use this when something is paid off or was added by mistake."
            ],
            onConfirm: async () => {
              const file = kind === "cc" ? FILES.revolvingDebts : FILES.installmentDebts;
              const list = await readJSON(this.app, file, []);
              await writeJSON(this.app, file, list.filter((d) => debtKey(d) !== debtKey(debt)));
              new Notice(`Deleted ${debtLabel(debt)}.`);
              await this.plugin.snapshotDebt();
              await this.plugin.refreshAfterDataChange();
            }
          }).open();
        };

        const editBalance = () => {
          new EditBalanceModal(this.app, debt, async (newBalance) => {
            const file = kind === "cc" ? FILES.revolvingDebts : FILES.installmentDebts;
            const list = await readJSON(this.app, file, []);
            const idx = list.findIndex((d) => debtKey(d) === debtKey(debt));
            if (idx < 0) return;
            const today = todayLocal();
            list[idx].balance_anchor = { amount: newBalance, date: today };
            if (kind === "cc") {
              // Keep the payment ledger: for a card it credits the cycle
              // minimum rather than the balance, and clearing it would make an
              // already-paid minimum look due again.
            } else {
              list[idx].applied_payments = [];
              if (list[idx].installment_amount > 0) {
                list[idx].remaining_installments = Math.ceil(newBalance / list[idx].installment_amount);
              }
            }
            await writeJSON(this.app, file, list);
            if (kind === "cc") await reanchorCardBalance(this.app, list[idx].account_id, newBalance);
            new Notice(`${debtLabel(debt)} balance set to $${newBalance.toFixed(2)}.`);
            await this.plugin.snapshotDebt();
            await this.plugin.refreshAfterDataChange();
          }, allTx).open();
        };

        // Payments applied to this debt, each of which can be taken back.
        const appliedEntry = (debt.applied_payments || []).length
          ? [{ title: "Applied payments\u2026", run: () => { this.sectionOpen[appliedKey] = true; this.render(); } }]
          : [];
        const entries =
          kind === "loan"
            ? [
                { title: "Edit loan", run: () => this.plugin.promptLoan(debt) },
                ...appliedEntry,
                { title: "Close loan\u2026", run: () => this.plugin.promptCloseLoan(debt), hint: "Sold, traded in, refinanced or paid off" },
                { separator: true },
                { title: "Delete\u2026", run: () => this.plugin.confirmDeleteLoan(debt), warn: true }
              ]
            : [
                ...(kind === "bnpl" ? [{ title: "Edit plan", run: () => this.plugin.promptEditBNPL(debt) }] : []),
                { title: kind === "bnpl" ? "Set balance" : "Edit balance", run: editBalance },
                ...appliedEntry,
                { separator: true },
                { title: "Delete\u2026", run: deleteDebt, warn: true }
              ];
        const editMenuBtn = btnCol.createEl("button", { text: "Edit", cls: "budget-btn budget-btn-menu" });
        editMenuBtn.setAttr("aria-haspopup", "menu");
        editMenuBtn.setAttr("title", entries.filter((e) => e.title).map((e) => e.title.replace("\u2026", "")).join(" · "));
        editMenuBtn.onclick = (evt) => {
          const menu = new Menu();
          entries.forEach((e) => {
            if (e.separator) {
              menu.addSeparator();
              return;
            }
            menu.addItem((item) => {
              item.setTitle(e.title);
              if (e.warn && typeof item.setWarning === "function") item.setWarning(true);
              item.onClick(e.run);
            });
          });
          const rect = typeof editMenuBtn.getBoundingClientRect === "function" ? editMenuBtn.getBoundingClientRect() : null;
          if (rect) menu.showAtPosition({ x: rect.left, y: rect.bottom });
          else menu.showAtMouseEvent(evt);
        };

        if (appliedOpen) this.renderAppliedPayments(row, debt, kind, ctx);
      };

      revolvingDebts.forEach((d) => renderDebtRow(d, "cc"));
      installmentDebts.forEach((d) => renderDebtRow(d, isLoan(d) ? "loan" : "bnpl"));
    }

    // Loans that have ended, with how, and a way back for one closed by mistake.
    const closedLoans = await readJSON(this.app, FILES.closedLoans, []);
    if (closedLoans.length) {
      const box = this.collapsible(debtCard, "closed-loans", "Closed loans", String(closedLoans.length), false);
      closedLoans
        .slice()
        .sort((a, b) => ((a.closed && a.closed.date) < (b.closed && b.closed.date) ? 1 : -1))
        .forEach((rec) => {
          const row = box.createDiv({ cls: "budget-debt-row budget-loan-closed" });
          const text = row.createDiv({ cls: "budget-debt-text-col" });
          text.createDiv({ text: debtLabel(rec), cls: "budget-debt-name" });
          text.createDiv({ text: closedLoanSummary(rec), cls: "budget-debt-meta" });
          const btns = row.createDiv({ cls: "budget-debt-btn-col" });
          const btn = btns.createEl("button", { text: "Reopen", cls: "budget-btn" });
          btn.setAttr("title", "Closed by mistake? Put it back as it was");
          btn.onclick = async () => {
            const back = await this.plugin.reopenLoan(rec.id);
            if (back) new Notice(`${debtLabel(back)} is open again.`);
            await this.plugin.snapshotDebt();
            await this.plugin.refreshAfterDataChange();
          };
          const gone = btns.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
          gone.setAttr("title", "Take this record out for good");
          gone.onclick = () => this.plugin.confirmDeleteClosedLoan(rec);
        });
    }

    // ---- Total debt progress ----
    const history = await readJSON(this.app, FILES.debtHistory, []);
    if (history.length > 0) {
      const progressCard = container.createDiv({ cls: "budget-card budget-progress-card" });
      // Which kinds of debt you have. With two or more, each can be charted on
      // its own, scaled to its own numbers.
      const present = [
        revolvingDebts.length ? "card" : null,
        installmentDebts.some((d) => !isLoan(d)) ? "plan" : null,
        installmentDebts.some(isLoan) ? "loan" : null
      ].filter(Boolean);
      const type = present.length >= 2 && present.includes(this.debtChartType) ? this.debtChartType : "all";
      progressCard.createEl("h4", { text: type === "all" ? "Total debt progress" : `${DEBT_TYPE_LABELS[type]} progress` });

      const controls = progressCard.createDiv({ cls: "budget-debt-chart-controls" });
      if (present.length >= 2) {
        const kinds = controls.createDiv({ cls: "budget-segmented" });
        [["all", "All debts"]].concat(present.map((k) => [k, DEBT_TYPE_LABELS[k]])).forEach(([key, label]) => {
          const b = kinds.createEl("button", { text: label, cls: `budget-segment${type === key ? " budget-segment-on" : ""}` });
          b.onclick = () => {
            if (type === key) return;
            this.debtChartType = key;
            this.render();
          };
        });
      }

      // The line out to debt-free is the whole portfolio's pace, so it's only
      // drawn for the total.
      const projection = type === "all" ? projectPayoff(grandTotal, this.lastResult) : null;
      // Two views of the same history. The payoff view runs the line out to
      // debt-free, which squeezes the weeks you have actually lived into a
      // sliver; progress shows just those, scaled to fit.
      const view = projection && this.debtChartView === "payoff" ? "payoff" : "progress";
      if (projection) {
        const toggle = controls.createDiv({ cls: "budget-segmented budget-debt-chart-toggle" });
        [["progress", "Progress"], ["payoff", "Payoff"]].forEach(([key, label]) => {
          const b = toggle.createEl("button", { text: label, cls: `budget-segment${view === key ? " budget-segment-on" : ""}` });
          b.setAttr("title", key === "progress" ? "Where your balance has gone so far" : "The line out to debt-free");
          b.onclick = () => {
            if (view === key) return;
            this.debtChartView = key;
            this.render();
          };
        });
      }
      const series = debtChartSeries(history, type);
      const svg = !series.length ? null : view === "payoff" ? buildDebtChart(series, projection) : buildDebtChart(series, null, { zoom: true });
      if (svg) {
        const chartWrap = progressCard.createDiv({ cls: "budget-chart-wrap budget-debt-chart-wrap" });
        setSvgContent(chartWrap, svg);
        enableChartHover(chartWrap);
      }

      if (!series.length) {
        progressCard.createEl("p", {
          text: "Nothing saved for this yet \u2014 it fills in as balances change.",
          cls: "budget-muted"
        });
      } else if (series.length === 1) {
        progressCard.createEl("p", {
          text: "Only one data point so far \u2014 the line fills in as balances change over time.",
          cls: "budget-muted"
        });
      } else if (view === "progress") {
        const first = series[0];
        const last = series[series.length - 1];
        const change = round2(first.total_debt - last.total_debt);
        progressCard.createEl("p", {
          text:
            (change > 0.005
              ? `Down $${change.toFixed(2)} since ${formatShortDate(first.date)}, from $${first.total_debt.toFixed(2)} to $${last.total_debt.toFixed(2)}.`
              : change < -0.005
                ? `Up $${Math.abs(change).toFixed(2)} since ${formatShortDate(first.date)}, from $${first.total_debt.toFixed(2)} to $${last.total_debt.toFixed(2)}.`
                : `No change since ${formatShortDate(first.date)}.`) +
            // Points saved before the balance was kept by kind can't be split.
            (type !== "all" && first.date > history[0].date ? " Kept by kind from then." : ""),
          cls: "budget-muted"
        });
      }
      if (projection) {
        const months = Math.round(projection.daysToZero / 30.4);
        progressCard.createEl("p", {
          text:
            `At this period's pace ($${projection.perPeriod.toFixed(2)} per period), debt-free around ${projection.zeroDate} \u2014 roughly ${months} month${months === 1 ? "" : "s"}.` +
            (view === "payoff" ? " Dotted line shows that projection." : ""),
          cls: "budget-muted"
        });
      } else if (type === "all" && grandTotal > 0) {
        progressCard.createEl("p", {
          text: "Run \u2018Enter Paycheck\u2019 to see a projected payoff date based on your current paydown rate.",
          cls: "budget-muted"
        });
      }

      // Every saved point, so a bad one can go. Today's comes back whenever the
      // numbers are recalculated, so it isn't offered.
      const todayStr = todayLocal();
      const pointsBox = this.collapsible(progressCard, "debt-points", "Saved points", String(history.length), false);
      const scroll = pointsBox.createDiv({ cls: "budget-debt-points" });
      history
        .slice()
        .reverse()
        .forEach((h) => {
          const r1 = scroll.createDiv({ cls: "budget-fixed-row" });
          r1.createSpan({ text: h.date === todayStr ? `${h.date} \u00b7 today` : h.date, cls: "budget-fixed-name" });
          r1.createSpan({ text: `$${round2(h.total_debt).toFixed(2)}`, cls: "budget-amount" });
          if (h.date !== todayStr) {
            const gone = r1.createEl("button", { text: "Remove", cls: "budget-btn budget-btn-danger" });
            gone.onclick = () => this.plugin.confirmRemoveDebtPoint(h);
          }
        });
    }

  }
}

export { DebtsTab };
