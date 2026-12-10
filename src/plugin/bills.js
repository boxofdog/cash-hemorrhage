// Fixed bills: adding one and marking it paid.

import { Notice } from "obsidian";
import {
  fixedExpenseCandidates, isRollingExpense, recordFixedPayment
} from "../budget/fixed-expenses.js";
import { FILES } from "../core/constants.js";
import { addDays, nextDueDateOnOrAfter, todayLocal } from "../core/dates.js";
import { genId } from "../core/ids.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { isSinkingFund } from "../savings/goal-kinds.js";
import {
  AddFixedExpenseModal, FixedExpensePickerModal, MarkPaidModal
} from "../ui/modals/bills.js";

class BillCommands {
  async promptAddFixedExpense() {
    const categoryNames = (await readJSON(this.app, FILES.categories, []))
      .map((c) => c && c.name)
      .filter(Boolean);
    new AddFixedExpenseModal(this.app, async (expense) => {
      expense.id = genId("fixed");
      expense.last_paid_date = null;
      const expenses = await readJSON(this.app, FILES.fixedExpenses, []);
      expenses.push(expense);
      await writeJSON(this.app, FILES.fixedExpenses, expenses);
      new Notice(`Added fixed expense: ${expense.name}`);
      await this.refreshAfterDataChange();
    }, null, categoryNames).open();
  }

  async promptMarkFixedPaid() {
    const expenses = await readJSON(this.app, FILES.fixedExpenses, []);
    if (expenses.length === 0) {
      new Notice("No fixed expenses yet \u2014 add one first.");
      return;
    }
    new FixedExpensePickerModal(this.app, expenses, async (expense) => {
      const todayStr = todayLocal();
      const defaultDue = isRollingExpense(expense)
        ? expense.next_due_date
        : nextDueDateOnOrAfter(expense.due_day_of_month, todayStr);
      const rules = await readJSON(this.app, FILES.rules, []);
      new MarkPaidModal(
        this.app,
        expense,
        defaultDue,
        async (paidForDate, tx) => {
          const all = await readJSON(this.app, FILES.fixedExpenses, []);
          const idx = all.findIndex((e) => e.id === expense.id);
          if (idx >= 0) {
            recordFixedPayment(all[idx], paidForDate, tx);
            await writeJSON(this.app, FILES.fixedExpenses, all);
            new Notice(
              isRollingExpense(all[idx])
                ? `"${expense.name}" paid \u2014 next due ${all[idx].next_due_date}`
                : `Marked "${expense.name}" as paid through ${paidForDate}`
            );
            await this.refreshAfterDataChange();
          }
        },
        this,
        rules
      ).open();
    }).open();
  }

  // Shared by both Mark Paid entry points, so the two can't drift apart.
  async fixedPaymentCandidates(expense, dueDateStr) {
    const transactions = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const list = fixedExpenseCandidates(
      expense,
      transactions,
      await readJSON(this.app, FILES.fixedExpenses, []),
      goals,
      await readJSON(this.app, FILES.installmentDebts, []),
      await readJSON(this.app, FILES.revolvingDebts, []),
      dueDateStr,
      null,
      {
        categoryMeta: await readJSON(this.app, FILES.categories, []),
        rules,
        subscriptionKeys: await this.keptSubscriptionKeys(transactions, rules)
      }
    );
    // A sinking fund paid straight out of the savings account it follows: that
    // withdrawal was already filed against the fund as money out of it, which
    // keeps it out of the list above, but it's the payment.
    const fund = expense && expense.fundId ? goals.find((g) => g && g.id === expense.fundId && isSinkingFund(g)) : null;
    if (!fund || !fund.account_id || !dueDateStr) return list;
    const mine = new Set((fund.contributions || []).filter((c) => c && c.linked_tx_id && Number(c.amount) < 0).map((c) => c.linked_tx_id));
    const paid = new Set((fund.linked_payments || []).map((p) => p && p.tx_id).filter(Boolean));
    const have = new Set(list.map((t) => t.id));
    const from = addDays(dueDateStr, -12);
    const to = addDays(dueDateStr, 12);
    const own = transactions.filter((t) => t && mine.has(t.id) && !paid.has(t.id) && !have.has(t.id) && t.amount < 0 && t.date && t.date >= from && t.date <= to);
    return own.concat(list);
  }
}

export { BillCommands };
