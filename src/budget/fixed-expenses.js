// Fixed bills: when each is due and which payment paid it.

import { FILES } from "../core/constants.js";
import { addDays, getDueDateInRange } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { findCandidateTransactions } from "../transactions/candidates.js";
import { completeOwnership } from "../transactions/ownership.js";

// Outgoing transactions that could be the real payment behind a fixed expense.
// Mirrors the debt-payment candidate list: a window around the due date, with
// the closest amounts first, and anything another bucket has already claimed
// filtered out. The user picks; nothing is inferred from the amount alone.
function fixedExpenseCandidates(expense, transactions, fixedExpenses, goals, installmentDebts, revolvingDebts, dueDateStr, ownership = null, context = {}) {
  if (!expense || !dueDateStr) return [];
  const index =
    ownership ||
    completeOwnership(Object.assign({ fixedExpenses, goals, installmentDebts, revolvingDebts }, context));
  return findCandidateTransactions({
    transactions,
    ownership: index,
    near: dueDateStr,
    windowDays: 12,
    targetAmount: expense.amount || 0,
    forClass: "fixed_expense",
    rank: "amount",
    limit: 40
  });
}

// Resolves when a fixed expense is next due within a pay period, for either
// shape: a fixed day of the month, or a rolling interval carrying its own date.
// Rolling items that are already overdue are included rather than silently
// dropped — money still owed shouldn't vanish from the budget.
function fixedExpenseDueInRange(expense, todayStr, nextPaydayStr) {
  if (expense.interval_days && expense.next_due_date) {
    return expense.next_due_date < nextPaydayStr ? expense.next_due_date : null;
  }
  if (expense.due_day_of_month) {
    return getDueDateInRange(expense.due_day_of_month, todayStr, nextPaydayStr);
  }
  return null;
}

function isRollingExpense(expense) {
  return !!(expense && expense.interval_days && expense.next_due_date);
}

// Records a fixed expense as paid for a cycle, linking the real transaction when
// the user picked one. Mirrors applied_payments on debts: one record per
// payment, keyed by transaction id, so a re-import can't create a second link.
function recordFixedPayment(expense, paidForDate, tx) {
  expense.last_paid_date = paidForDate;
  // Learn where this bill's charges land, once, from the first payment linked to
  // it. Linking is the user stating "this transaction is that bill", which also
  // answers "what category does that bill arrive in" — so the next charge is
  // recognised without being linked at all.
  if (!expense.payment_category && tx && tx.resolved_category && tx.resolved_category !== "Uncategorized") {
    expense.payment_category = tx.resolved_category;
    // Flagged so the editor can explain why a field the user never filled in
    // suddenly has a value, rather than leaving them to wonder.
    expense.payment_category_learned = true;
  }
  if (!Array.isArray(expense.linked_payments)) expense.linked_payments = [];
  if (tx && tx.id && !expense.linked_payments.some((p) => p && p.tx_id === tx.id)) {
    expense.linked_payments.push({
      tx_id: tx.id,
      amount: round2(Math.abs(tx.amount || 0)),
      date: tx.date || paidForDate,
      paid_for: paidForDate
    });
  }
  if (isRollingExpense(expense)) expense.next_due_date = addDays(paidForDate, expense.interval_days);
  return expense;
}

// Undo drops only the link made for that cycle, so a rolling expense keeps the
// history of every other cycle it has been through.
function clearFixedPayment(expense, paidForDate) {
  if (Array.isArray(expense.linked_payments) && paidForDate) {
    expense.linked_payments = expense.linked_payments.filter((p) => p && p.paid_for !== paidForDate);
  }
  return expense;
}

// Backfills the linked_payments ledger on fixed expenses. Deliberately does NOT
// try to guess which transaction paid an expense that was already marked paid —
// that guess is exactly the amount-matching this ledger replaced. Those show a
// "Link payment" button on the dashboard instead.
async function ensureFixedExpenseLinks(app) {
  const items = await readJSON(app, FILES.fixedExpenses, []);
  let changed = false;
  items.forEach((e) => {
    if (!Array.isArray(e.linked_payments)) {
      e.linked_payments = [];
      changed = true;
    }
  });
  if (changed) await writeJSON(app, FILES.fixedExpenses, items);
  return items;
}

export {
  clearFixedPayment, ensureFixedExpenseLinks, fixedExpenseCandidates, fixedExpenseDueInRange,
  isRollingExpense, recordFixedPayment
};
