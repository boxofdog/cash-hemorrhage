// Debts: cards, plans and loans; adding, editing, closing and deleting.

import { Notice } from "obsidian";
import { FILES } from "../core/constants.js";
import { addDays, daysBetween, todayLocal } from "../core/dates.js";
import { genId } from "../core/ids.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { debtKey, debtLabel } from "../debts/common.js";
import { reanchorCardBalance } from "../debts/credit-cards.js";
import { logDebtSnapshot, removeDebtHistoryPoint } from "../debts/history.js";
import {
  assetSaleCategory, isLoan, LOAN_EARLY_DAYS, LOAN_TYPES, loanFirstDue, loanSchedule, loanState,
  loanType
} from "../debts/loans.js";
import { simplefinAccountLabel } from "../integrations/simplefin/accounts.js";
import {
  NON_DISCRETIONARY_PATTERN, setCategoryScheduled, setCategoryTransfer
} from "../transactions/categories.js";
import { applyCategorization } from "../transactions/categorization.js";
import { isHiddenTransfer } from "../transactions/transfers.js";
import { ConfirmModal } from "../ui/modals/confirm.js";
import { AddRevolvingDebtModal, BNPLModal } from "../ui/modals/debts.js";
import { closedLoanSummary, CloseLoanModal, LoanModal } from "../ui/modals/loans.js";

class DebtCommands {
  async promptAddCreditCardTerms() {
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const creditCardAccounts = accounts.filter((a) => a.type === "credit_card");
    new AddRevolvingDebtModal(this.app, creditCardAccounts, async (debt) => {
      const today = todayLocal();
      const typedBalance = Number.isFinite(debt.current_balance) ? round2(debt.current_balance) : null;
      // The balance typed here is a point-in-time anchor, not a stored field.
      delete debt.current_balance;
      if (!debt.payment_category) debt.payment_category = "Credit Card Payment";

      const debts = await readJSON(this.app, FILES.revolvingDebts, []);
      const idx = debts.findIndex((d) => d.account_id === debt.account_id);
      if (idx >= 0) {
        // Editing terms must not wipe the payment ledger or re-anchor at $0.
        // Only a balance actually typed re-anchors; everything else merges.
        const prev = debts[idx];
        debts[idx] = Object.assign({}, prev, debt, {
          id: prev.id || genId("cc"),
          applied_payments: prev.applied_payments || [],
          balance_anchor:
            typedBalance != null ? { amount: typedBalance, date: today } : prev.balance_anchor || { amount: 0, date: today }
        });
        if (typedBalance != null) await reanchorCardBalance(this.app, debt.account_id, typedBalance);
      } else {
        debt.id = genId("cc");
        debt.balance_anchor = { amount: typedBalance != null ? typedBalance : 0, date: today };
        debt.applied_payments = [];
        debts.push(debt);
      }
      await writeJSON(this.app, FILES.revolvingDebts, debts);
      new Notice(`Saved credit card terms for: ${debt.account_id}`);
      await this.snapshotDebt();
      await this.refreshAfterDataChange();
    }).open();
  }

  async promptAddBNPL() {
    new BNPLModal(this.app, async (plan, balance) => {
      const today = todayLocal();
      plan.id = genId("bnpl");
      plan.balance_anchor = { amount: balance, date: today };
      plan.applied_payments = [];
      plan.payment_category = "BNPL";
      const plans = await readJSON(this.app, FILES.installmentDebts, []);
      plans.push(plan);
      await writeJSON(this.app, FILES.installmentDebts, plans);
      new Notice(`Added BNPL plan: ${plan.provider}`);
      await this.snapshotDebt();
      await this.refreshAfterDataChange();
    }).open();
  }

  // ---------- loans ----------

  // SimpleFIN accounts a loan can take its balance from: every account in the
  // last sync that isn't already an account here or another loan's.
  async loanSimplefinChoices(loan = null) {
    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const plans = await readJSON(this.app, FILES.installmentDebts, []);
    const taken = new Set(
      accounts.map((a) => a.simplefin_id).filter(Boolean).concat(plans.filter((d) => isLoan(d) && d.simplefin_id && (!loan || d.id !== loan.id)).map((d) => d.simplefin_id))
    );
    return (cache.accounts || [])
      .filter((sf) => sf && sf.id && !taken.has(sf.id))
      .map((sf) => ({ id: sf.id, label: simplefinAccountLabel(sf) }));
  }

  async promptLoan(existing = null, prefill = null) {
    const sfChoices = await this.loanSimplefinChoices(existing);
    new LoanModal(this.app, { existing, prefill, sfChoices }, async (data) => {
      const saved = await this.saveLoan(existing, data);
      if (saved) {
        new Notice(`${existing ? "Updated" : "Added"} ${saved.provider}.`);
        await this.snapshotDebt();
        await this.refreshAfterDataChange();
      }
    }).open();
  }

  // Adds a loan or updates one. A balance you change becomes its new anchor,
  // as of the date given; its payments are kept, because they're what says this
  // month is paid.
  async saveLoan(existing, data) {
    const plans = await readJSON(this.app, FILES.installmentDebts, []);
    const idx = existing ? plans.findIndex((d) => debtKey(d) === debtKey(existing)) : -1;
    if (existing && idx < 0) return null;
    const loan = idx >= 0 ? plans[idx] : { id: genId("loan"), kind: "loan", frequency: "monthly", applied_payments: [] };
    // The due dates run monthly from the first payment. Before it's made,
    // changing it just moves them; after, a changed next payment date starts
    // them again from there, and the payments before it are left to the months
    // they already paid.
    const started = (loan.applied_payments || []).length > 0;
    const prevDue = started ? loanSchedule(loan).nextDue || loan.next_due_date : null;
    if (!started) {
      loan.first_payment_date = data.due;
      delete loan.coverage_from;
      delete loan.due_history;
    } else if (data.due !== prevDue) {
      // The dates it ran on until now stay for the interest charged at them;
      // payments count toward the new ones from the new first one's window.
      const oldFirst = loanFirstDue(loan);
      if (oldFirst && prevDue && prevDue > oldFirst) loan.due_history = (loan.due_history || []).concat([{ first: oldFirst, until: prevDue }]);
      loan.first_payment_date = data.due;
      loan.coverage_from = addDays(data.due, -LOAN_EARLY_DAYS);
    }
    if (!loan.first_payment_date) loan.first_payment_date = data.due;
    Object.assign(loan, {
      loan_type: data.loan_type,
      provider: data.name,
      apr: data.apr,
      installment_amount: data.payment,
      next_due_date: data.due,
      payment_category: data.category,
      frequency: "monthly"
    });
    if (data.loan_type === "mortgage" && data.escrow > 0) loan.escrow = data.escrow;
    else delete loan.escrow;
    if (data.value > 0) loan.estimated_value = data.value;
    else delete loan.estimated_value;
    if (data.simplefin_id) loan.simplefin_id = data.simplefin_id;
    else delete loan.simplefin_id;
    if (typeof data.extra === "boolean") loan.extra_payments = data.extra;
    if (!existing || data.balanceChanged) {
      loan.balance_anchor = { amount: data.balance, date: data.asOf, at: new Date().toISOString(), source: "manual" };
      if (!existing) loan.loan_date = data.asOf;
    }
    if (idx >= 0) plans[idx] = loan;
    else plans.push(loan);
    await writeJSON(this.app, FILES.installmentDebts, plans);
    return loan;
  }

  async promptCloseLoan(loan) {
    const transactions = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const byId = new Map(transactions.filter((t) => t && t.id).map((t) => [t.id, t]));
    // The money a sale moved: within a month of it, the right direction,
    // closest in amount first.
    const candidates = (sign, amount, date) =>
      transactions
        .filter(
          (t) =>
            t && t.date && !t.pending && Math.sign(t.amount) === sign && !isHiddenTransfer(t, byId) &&
            t.resolved_category !== "Paycheck" && Math.abs(daysBetween(date, t.date)) <= 30
        )
        .sort((a, b) => Math.abs(Math.abs(a.amount) - amount) - Math.abs(Math.abs(b.amount) - amount))
        .slice(0, 5);
    new CloseLoanModal(
      this.app,
      loan,
      { candidates, rules },
      async (info) => {
        const rec = await this.closeLoan(loan, info);
        if (!rec) return;
        new Notice(`Closed ${debtLabel(loan)}. ${closedLoanSummary(rec)}.`, 9000);
        await this.snapshotDebt();
        await this.refreshAfterDataChange();
        // The next loan starts where this one ended.
        if (info.reason === "refinanced") {
          await this.promptLoan(null, {
            loan_type: loan.loan_type,
            provider: loan.provider,
            balance_anchor: { amount: info.payoff, date: info.date }
          });
        } else if (info.reason === "traded") {
          await this.promptLoan(null, { loan_type: loan.loan_type, balance_anchor: { date: info.date } });
        }
      },
      () => this.confirmDeleteLoan(loan)
    ).open();
  }

  // Moves a loan to the closed list, with how it ended, and files the money a
  // sale moved: proceeds as an Asset Sale (not income), a shortfall you
  // covered as a payment on the loan.
  async closeLoan(loan, info) {
    const plans = await readJSON(this.app, FILES.installmentDebts, []);
    const idx = plans.findIndex((d) => debtKey(d) === debtKey(loan));
    if (idx < 0) return null;
    const live = plans[idx];
    const rec = Object.assign({}, live, {
      closed: {
        reason: info.reason,
        date: info.date,
        price: info.price,
        payoff: info.payoff,
        fees: info.fees || 0,
        result: info.result,
        balance: loanState(live).balance,
        paid: round2((live.applied_payments || []).reduce((s, p) => s + Math.abs(Number(p.amount) || 0), 0)),
        tx_id: info.txId || null
      }
    });
    if (info.txId) {
      const ledger = await readJSON(this.app, FILES.transactions, []);
      const t = ledger.find((x) => x && x.id === info.txId);
      if (t) {
        let cat = live.payment_category || LOAN_TYPES[loanType(live)].category;
        if (t.amount > 0) {
          const meta = await readJSON(this.app, FILES.categories, []);
          const c = assetSaleCategory(meta);
          if (c.create) await setCategoryTransfer(this.app, c.name, true);
          cat = c.name;
        }
        if (!("transfer_prev_label" in t)) t.transfer_prev_label = t.override_label || null;
        t.override_label = cat;
        t.resolved_category = cat;
        await writeJSON(this.app, FILES.transactions, ledger);
      }
    }
    // Its payments stay a bill, not spending, once it's no longer tracked: a
    // category named like one (Car Loan, Mortgage) already is; another is
    // marked so.
    const payCat = live.payment_category;
    if (payCat && !NON_DISCRETIONARY_PATTERN.test(payCat)) await setCategoryScheduled(this.app, payCat, true);
    const closed = await readJSON(this.app, FILES.closedLoans, []);
    closed.push(rec);
    await writeJSON(this.app, FILES.closedLoans, closed);
    plans.splice(idx, 1);
    await writeJSON(this.app, FILES.installmentDebts, plans);
    return rec;
  }

  // Back from the closed list, as it was.
  async reopenLoan(id) {
    const closed = await readJSON(this.app, FILES.closedLoans, []);
    const idx = closed.findIndex((d) => d && d.id === id);
    if (idx < 0) return null;
    const rec = Object.assign({}, closed[idx]);
    // The money the close filed goes back to how it was labelled.
    const txId = rec.closed && rec.closed.tx_id;
    if (txId) {
      const ledger = await readJSON(this.app, FILES.transactions, []);
      const t = ledger.find((x) => x && x.id === txId);
      if (t && "transfer_prev_label" in t) {
        if (t.transfer_prev_label) t.override_label = t.transfer_prev_label;
        else delete t.override_label;
        delete t.transfer_prev_label;
        applyCategorization(ledger, await readJSON(this.app, FILES.rules, []));
        await writeJSON(this.app, FILES.transactions, ledger);
      }
    }
    delete rec.closed;
    const plans = await readJSON(this.app, FILES.installmentDebts, []);
    plans.push(rec);
    await writeJSON(this.app, FILES.installmentDebts, plans);
    closed.splice(idx, 1);
    await writeJSON(this.app, FILES.closedLoans, closed);
    return rec;
  }

  // One day's point on the debt chart.
  confirmRemoveDebtPoint(point) {
    new ConfirmModal(this.app, {
      title: "Remove this point?",
      body: [`${point.date} \u00b7 $${round2(point.total_debt).toFixed(2)}`, "The chart redraws without it."],
      confirmText: "Remove",
      onConfirm: async () => {
        const history = await readJSON(this.app, FILES.debtHistory, []);
        const r = removeDebtHistoryPoint(history, point.date);
        if (r.removed) await writeJSON(this.app, FILES.debtHistory, r.history);
        new Notice("Point removed.");
        await this.refreshAfterDataChange();
      }
    }).open();
  }

  // A closed-loan record, taken out for good. Its transactions stay put.
  confirmDeleteClosedLoan(rec) {
    new ConfirmModal(this.app, {
      title: `Delete \u201c${debtLabel(rec)}\u201d?`,
      body: ["Takes this record out of Closed loans for good. Its transactions stay put."],
      onConfirm: async () => {
        const closed = await readJSON(this.app, FILES.closedLoans, []);
        await writeJSON(this.app, FILES.closedLoans, closed.filter((d) => !(d && d.id === rec.id)));
        new Notice(`Deleted ${debtLabel(rec)}.`);
        await this.refreshAfterDataChange();
      }
    }).open();
  }

  confirmDeleteLoan(loan) {
    new ConfirmModal(this.app, {
      title: `Delete “${debtLabel(loan)}”?`,
      body: [
        "For a loan added by mistake. It's removed with its payment history, and isn't kept in Closed loans.",
        "Transactions stay put. To record a loan that ended, close it instead."
      ],
      onConfirm: async () => {
        const plans = await readJSON(this.app, FILES.installmentDebts, []);
        await writeJSON(this.app, FILES.installmentDebts, plans.filter((d) => debtKey(d) !== debtKey(loan)));
        new Notice(`Deleted ${debtLabel(loan)}.`);
        await this.snapshotDebt();
        await this.refreshAfterDataChange();
      }
    }).open();
  }

  async promptEditBNPL(existing) {
    new BNPLModal(
      this.app,
      async (plan, balance, balanceChanged) => {
        const plans = await readJSON(this.app, FILES.installmentDebts, []);
        const idx = plans.findIndex((p) => debtKey(p) === debtKey(existing));
        if (idx < 0) return;
        const prev = plans[idx];
        const merged = Object.assign({}, prev, plan);
        merged.payment_category = prev.payment_category || "BNPL";
        if (!plan.deferred_interest_risk) delete merged.deferred_interest_risk;
        if (balanceChanged) {
          // New baseline: the applied-payment ledger is already reflected in
          // the number the user just typed, so start it over.
          merged.balance_anchor = { amount: balance, date: todayLocal() };
          merged.applied_payments = [];
        }
        plans[idx] = merged;
        await writeJSON(this.app, FILES.installmentDebts, plans);
        new Notice(`Updated ${merged.provider}.`);
        await this.snapshotDebt();
        await this.refreshAfterDataChange();
      },
      existing
    ).open();
  }

  async snapshotDebt() {
    const revolving = await readJSON(this.app, FILES.revolvingDebts, []);
    const installment = await readJSON(this.app, FILES.installmentDebts, []);
    const transactions = await readJSON(this.app, FILES.transactions, []);
    return logDebtSnapshot(this.app, revolving, installment, transactions);
  }
}

export { DebtCommands };
