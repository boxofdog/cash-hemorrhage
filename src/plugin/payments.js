// Payments: matching, marking bills paid, and applying, editing or moving a
// payment on a debt.

import { Notice } from "obsidian";
import { recordFixedPayment } from "../budget/fixed-expenses.js";
import { FILES } from "../core/constants.js";
import { todayLocal } from "../core/dates.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { debtKey, debtLabel } from "../debts/common.js";
import { isRevolvingDebt } from "../debts/credit-cards.js";
import {
  applyPickedPayments, editAppliedPayment, moveAppliedPayment, undoAppliedPayment
} from "../debts/payments.js";
import { candidatePayments } from "../transactions/candidates.js";
import { completeOwnership } from "../transactions/ownership.js";
import { MarkPaidModal } from "../ui/modals/bills.js";
import { ApplyPaymentModal, PickObligationModal } from "../ui/modals/payments.js";

class PaymentCommands {
  // Takes a payment that needs matching straight to the modal that can record
  // it, with the transaction already in the list rather than leaving the user to
  // find it again.
  //
  // `obligation` is the Overview's suggestion and is usually ABSENT: it only
  // exists when one open obligation happens to match the amount to the cent. The
  // ordinary case is six BNPL plans that all take payments in the same category,
  // where the category cannot possibly decide which one was paid.
  //
  // So the rule is: go straight through when there is exactly one thing this
  // could be, and otherwise ASK. What it must never do is give up. An earlier
  // version bounced the user to the Debts tab with a notice whenever the answer
  // was ambiguous, which is the normal case, and is why the whole match window
  // looked non-functional.
  async startMatchFlow(tx, obligation, periodObligations = []) {
    const kind = (obligation && obligation.source) || (tx && tx.class) || null;
    const category = (tx && (tx.resolved_category || tx.category)) || "";
    const amountOf = Math.abs(Number(tx && tx.amount) || 0);

    if (kind === "subscription") {
      new Notice(
        "Subscriptions settle themselves once the charge posts — there's nothing to match.",
        7000
      );
      return;
    }

    // ---- a bill ----------------------------------------------------------
    if (kind === "fixed_expense") {
      const expenses = await readJSON(this.app, FILES.fixedExpenses, []);
      const dueDateOf = (e) => {
        const hit = (periodObligations || []).find(
          (o) => o && o.source === "fixed_expense" && o.ref === (e.id || e.name)
        );
        return (
          (hit && hit.dueDate) || (obligation && obligation.dueDate) || (tx && tx.date) || todayLocal()
        );
      };

      let expense = obligation ? expenses.find((e) => (e.id || e.name) === obligation.ref) : null;
      if (!expense) {
        const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const byCategory = expenses.filter(
          (e) => e && (e.payment_category === category || (category && norm(e.name) === norm(category)))
        );
        const options = byCategory.length ? byCategory : expenses;
        if (options.length === 1) expense = options[0];
        else if (options.length > 1) {
          new PickObligationModal(
            this.app,
            {
              tx,
              rules: await readJSON(this.app, FILES.rules, []),
              title: "Which bill did this pay?",
              options: options
                .map((e) => ({
                  source: "fixed_expense",
                  ref: e.id || e.name,
                  label: e.name,
                  sublabel: `due ${dueDateOf(e)}`,
                  amount: e.amount != null ? e.amount : null,
                  _expense: e
                }))
                .sort((a, b) => {
                  const da = a.amount == null ? Infinity : Math.abs(Math.abs(a.amount) - amountOf);
                  const db = b.amount == null ? Infinity : Math.abs(Math.abs(b.amount) - amountOf);
                  return da - db;
                })
            },
            async (opt) => {
              await this.openMarkPaidFor(opt._expense, dueDateOf(opt._expense), tx);
            }
          ).open();
          return;
        }
      }

      if (expense) {
        await this.openMarkPaidFor(expense, dueDateOf(expense), tx);
        return;
      }
      new Notice(
        "There's no bill set up for this yet — add it under Fixed expenses and it'll match from then on.",
        9000
      );
      return;
    }

    // ---- a debt ----------------------------------------------------------
    const revolving = await readJSON(this.app, FILES.revolvingDebts, []);
    const installment = await readJSON(this.app, FILES.installmentDebts, []);
    const allDebts = revolving.concat(installment);

    let debt = obligation ? allDebts.find((d) => debtKey(d) === obligation.ref) : null;
    if (!debt) {
      const byCategory = allDebts.filter(
        (d) => d && d.payment_category && d.payment_category === category
      );
      const options = byCategory.length ? byCategory : allDebts;
      if (options.length === 1) debt = options[0];
      else if (options.length > 1) {
        const dueOf = (d) => d.next_due_date || d.due_date || "";
        const owedOf = (d) => {
          const v = isRevolvingDebt(d) ? d.minimum_payment : d.installment_amount;
          return v != null ? v : null;
        };
        new PickObligationModal(
          this.app,
          {
            tx,
            rules: await readJSON(this.app, FILES.rules, []),
            title: "Which debt did this pay?",
            options: options
              .map((d) => ({
                source: "debt",
                ref: debtKey(d),
                label: debtLabel(d),
                sublabel: dueOf(d) ? `next due ${dueOf(d)}` : "",
                amount: owedOf(d),
                _debt: d
              }))
              .sort((a, b) => {
                const da = a.amount == null ? Infinity : Math.abs(Math.abs(a.amount) - amountOf);
                const db = b.amount == null ? Infinity : Math.abs(Math.abs(b.amount) - amountOf);
                if (Math.abs(da - db) > 0.005) return da - db;
                return (a.sublabel || "") < (b.sublabel || "") ? -1 : 1;
              })
          },
          async (opt) => {
            await this.openApplyPaymentFor(opt._debt, tx);
          }
        ).open();
        return;
      }
    }

    if (!debt) {
      new Notice("There are no debts set up to apply this to yet.", 7000);
      return;
    }
    await this.openApplyPaymentFor(debt, tx);
  }

  // Mark Paid, opened on one specific bill with the transaction already chosen.
  async openMarkPaidFor(expense, dueDateStr, tx) {
    if (!expense) return;
    const ref = expense.id || expense.name;
    const rules = await readJSON(this.app, FILES.rules, []);
    new MarkPaidModal(
      this.app,
      expense,
      dueDateStr || (tx && tx.date) || todayLocal(),
      async (paidForDate, picked) => {
        const all = await readJSON(this.app, FILES.fixedExpenses, []);
        const idx = all.findIndex((e) => (e.id || e.name) === ref);
        if (idx < 0) return;
        recordFixedPayment(all[idx], paidForDate, picked || tx);
        await writeJSON(this.app, FILES.fixedExpenses, all);
        new Notice(`"${expense.name}" marked paid.`);
        await this.recalculate();
      },
      this,
      rules
    ).open();
  }

  // Apply Payment for the debt with this key, read fresh from the files.
  // An applied payment can be changed after the fact: taken back, corrected, or
  // moved to another debt of the same kind. Cards are in one file, plans and
  // loans in another, so a move stays inside a single read and write.
  async changeAppliedPayment(kind, change) {
    const file = kind === "cc" ? FILES.revolvingDebts : FILES.installmentDebts;
    const list = await readJSON(this.app, file, []);
    const result = change(list);
    if (!result || !result.ok) return result || { ok: false };
    await writeJSON(this.app, file, list);
    await this.snapshotDebt();
    await this.refreshAfterDataChange();
    return result;
  }

  async unapplyPayment(key, kind, index) {
    const r = await this.changeAppliedPayment(kind, (list) => {
      const at = list.findIndex((d) => debtKey(d) === key);
      return at < 0 ? { ok: false, why: "missing" } : undoAppliedPayment(list[at], index, kind);
    });
    if (r.ok) new Notice(`Took the $${Math.abs(Number(r.entry.amount) || 0).toFixed(2)} payment off.` + (r.restoredDue ? ` Next due ${r.restoredDue}.` : ""), 7000);
    return r;
  }

  async movePayment(key, kind, index, toKey) {
    let toName = "";
    const r = await this.changeAppliedPayment(kind, (list) => {
      const from = list.find((d) => debtKey(d) === key);
      const to = list.find((d) => debtKey(d) === toKey);
      if (!from || !to) return { ok: false, why: "missing" };
      toName = debtLabel(to);
      return moveAppliedPayment(from, index, to, kind);
    });
    if (r.ok) new Notice(`Moved $${Math.abs(Number(r.entry.amount) || 0).toFixed(2)} to ${toName}.` + (r.advanced ? ` Next due ${r.advanced}.` : ""), 7000);
    else if (r.why === "already") new Notice(`${toName} already has that payment.`);
    else if (r.why === "kind") new Notice("A payment can only move to a debt of the same kind.");
    return r;
  }

  async editPayment(key, kind, index, changes) {
    const r = await this.changeAppliedPayment(kind, (list) => {
      const at = list.findIndex((d) => debtKey(d) === key);
      return at < 0 ? { ok: false, why: "missing" } : editAppliedPayment(list[at], index, changes, kind);
    });
    if (r.ok) new Notice(`Payment updated.` + (r.advanced ? ` Next due ${r.advanced}.` : ""), 7000);
    return r;
  }

  async openApplyPaymentForKey(key) {
    const revolving = await readJSON(this.app, FILES.revolvingDebts, []);
    const installment = await readJSON(this.app, FILES.installmentDebts, []);
    const debt = revolving.concat(installment).find((d) => d && debtKey(d) === key);
    if (debt) await this.openApplyPaymentFor(debt, null);
  }

  // Apply Payment, opened on one specific debt, with the transaction the user
  // came here to match guaranteed to be in the list even when it falls outside
  // the window the list normally uses.
  async openApplyPaymentFor(debt, tx) {
    if (!debt) return;
    const isCard = isRevolvingDebt(debt);
    const kind = isCard ? "cc" : "bnpl";
    const transactions = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const categoryMeta = await readJSON(this.app, FILES.categories, []);
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const fixedExpenses = await readJSON(this.app, FILES.fixedExpenses, []);
    const revolving = await readJSON(this.app, FILES.revolvingDebts, []);
    const installment = await readJSON(this.app, FILES.installmentDebts, []);
    const allDebts = revolving.concat(installment);

    // Built through completeOwnership so this list can't be weaker than the one
    // the Debts tab shows. Without rules and subscription keys, a kept
    // subscription charge isn't recognised as subscription money here, reads as
    // ordinary spending, and ordinary spending is the one class every obligation
    // accepts — so it turns up as a candidate for paying down a debt.
    const ownership = completeOwnership({
      fixedExpenses,
      installmentDebts: installment,
      revolvingDebts: revolving,
      goals,
      categoryMeta,
      rules,
      subscriptionKeys: await this.keptSubscriptionKeys(transactions, rules)
    });

    const candidates = candidatePayments(debt, transactions, allDebts, categoryMeta, ownership);
    if (tx && tx.id && !candidates.some((c) => c.id === tx.id)) {
      const full = transactions.find((t) => t && t.id === tx.id);
      if (full) candidates.unshift(full);
    }

    new ApplyPaymentModal(
      this.app,
      debt,
      candidates,
      async (picked, opts = {}) => {
        const file = isCard ? FILES.revolvingDebts : FILES.installmentDebts;
        const list = await readJSON(this.app, file, []);
        const idx = list.findIndex((d) => debtKey(d) === debtKey(debt));
        if (idx < 0) return;
        const advanced = applyPickedPayments(list[idx], picked, opts, kind);
        await writeJSON(this.app, file, list);
        const sum = picked.reduce((acc, p) => acc + Math.abs(p.amount), 0);
        new Notice(
          `Applied $${sum.toFixed(2)} to ${debtLabel(debt)}.` +
            (advanced ? ` Installment covered — next due ${advanced}.` : ""),
          9000
        );
        await this.snapshotDebt();
        await this.refreshAfterDataChange();
      },
      rules,
      categoryMeta,
      async () => {
        await this.refreshAfterDataChange();
      },
      transactions,
      ownership
    ).open();
  }
}

export { PaymentCommands };
