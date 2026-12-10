// Buy-now-pay-later plans: installments left, and moving the due date when one
// is covered.

import { addDays, toLocalISO } from "../core/dates.js";
import { debtBalance } from "./common.js";
import { addLoanMonths, isLoan, loanPayoff, loanSchedule } from "./loans.js";

// Advances next_due_date / due_date once the current installment is fully
// covered by payments applied since the cycle began. Returns the new date, or
// null if the installment isn't covered yet.
function advanceDueDateIfCovered(debt, kind) {
  if (isLoan(debt)) {
    // A loan's next due date is its first installment not yet paid. Its due
    // dates run from the first payment, so that's pinned before anything moves.
    if (!debt.first_payment_date && debt.next_due_date) debt.first_payment_date = debt.next_due_date;
    const next = loanSchedule(debt).nextDue;
    if (!next || next === debt.next_due_date) return null;
    debt.next_due_date = next;
    return next;
  }
  const isCC = kind === "cc";
  const dueDate = isCC ? debt.due_date : debt.next_due_date;
  const owed = isCC ? debt.min_payment_due || 0 : debt.installment_amount || 0;
  if (!dueDate || owed <= 0) return null;

  const freq = isCC ? "monthly" : debt.frequency || "monthly";
  const stepBack = (dateStr) => {
    if (freq === "weekly") return addDays(dateStr, -7);
    if (freq === "biweekly") return addDays(dateStr, -14);
    // A month back from the 31st is the previous month's last day, not the 3rd.
    return addLoanMonths(dateStr, -1);
  };
  const stepForward = (dateStr) => {
    if (freq === "weekly") return addDays(dateStr, 7);
    if (freq === "biweekly") return addDays(dateStr, 14);
    const d = new Date(`${dateStr}T00:00:00`);
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return toLocalISO(d);
  };

  const from = stepBack(dueDate);
  const paid = (debt.applied_payments || [])
    .filter((p) => !p.date || p.date > from)
    .reduce((s, p) => s + Math.abs(p.amount || 0), 0);

  if (paid + 0.005 < owed) return null;

  const next = stepForward(dueDate);
  if (isCC) debt.due_date = next;
  else {
    debt.next_due_date = next;
    if (typeof debt.remaining_installments === "number" && debt.remaining_installments > 0) {
      debt.remaining_installments -= 1;
    }
  }
  return next;
}

function remainingInstallments(debt) {
  if (isLoan(debt)) {
    const p = loanPayoff(debt);
    return p.never ? Infinity : p.payments;
  }
  if (!debt.installment_amount || debt.installment_amount <= 0) return 0;
  return Math.ceil(debtBalance(debt) / debt.installment_amount);
}

export { advanceDueDateIfCovered, remainingInstallments };
