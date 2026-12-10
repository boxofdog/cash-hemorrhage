// Sinking funds: money set aside each period for a bill that comes later.

import { paydaysBetween } from "../budget/pay-schedule.js";
import { addDays, daysBetween, dueDayInMonth, todayLocal, toLocalISO } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { sinkingFunds } from "./goal-kinds.js";

//
// A bill set aside a little each paycheck. Rent due on the 1st with three
// paychecks before it: a third of it comes off what's spendable at each, so the
// whole of it is held by the day it's due. What's held is the running total,
// not just this check's share, since last check's money is still in the account.
// Money you've actually moved to a savings account the fund follows counts as
// held there, so it stops being held back from spendable here.

// The due date in a month; a day the month hasn't got is its last day.
function sinkingDueIn(day, year, monthIndex) {
  return toLocalISO(new Date(year, monthIndex, dueDayInMonth(day, year, monthIndex)));
}

// The first due date after a date.
function sinkingDueAfter(day, dateStr) {
  const [y, mo] = String(dateStr).split("-").map(Number);
  for (let i = 0; i < 4; i++) {
    const due = sinkingDueIn(day, y, mo - 1 + i);
    if (due > dateStr) return due;
  }
  return null;
}

// The last due date before a date.
function sinkingDueBefore(day, dateStr) {
  const [y, mo] = String(dateStr).split("-").map(Number);
  for (let i = 0; i < 4; i++) {
    const due = sinkingDueIn(day, y, mo - 1 - i);
    if (due < dateStr) return due;
  }
  return null;
}

// Where a fund stands: the due date it's building toward, how many paychecks
// fund it, what each one carries, what should be set aside by now, and how much
// of that is still to be held back from spendable. `schedule` is the pay
// schedule; without one it goes by the length of a pay period.
function sinkingHold(fund, { schedule = null, todayStr = todayLocal(), periodDays = 14 } = {}) {
  const day = Number(fund && fund.due_day_of_month);
  const amount = round2(Number(fund && fund.target_amount) || 0);
  if (!(day >= 1 && day <= 31) || !(amount > 0)) return null;
  const through = fund.paid_through || sinkingDueBefore(day, addDays(todayStr, 1));
  const due = sinkingDueAfter(day, through);
  const prevDue = due ? sinkingDueBefore(day, due) : null;
  if (!due || !prevDue) return null;

  // The paychecks that fund this due date: from the previous due date up to the
  // day before this one. One that lands on the previous due date starts the
  // next cycle; one that lands on the due date comes too late for it.
  const paydays = schedule ? paydaysBetween(schedule, addDays(prevDue, -1), addDays(due, -1)) : null;
  let total;
  let received;
  // A schedule that gives no paychecks in the window (a cadence this version
  // doesn't know) is as good as none: go by the pay period's length instead.
  if (paydays && paydays.length) {
    total = paydays.length;
    received = paydays.filter((p) => p <= todayStr).length;
  } else {
    const len = Math.max(1, Number(periodDays) || 14);
    total = Math.max(1, Math.round(daysBetween(prevDue, due) / len));
    received = Math.max(0, Math.floor(daysBetween(prevDue, todayStr) / len) + 1);
  }
  const overdue = todayStr >= due;
  if (received > total) received = total;

  // Only money in the savings account the fund follows counts as saved. With no
  // account followed there is none, whatever an account it used to follow left.
  const saved = fund.account_id ? round2(Math.min(amount, Math.max(0, Number(fund.saved_amount) || 0))) : 0;
  const target = round2((amount * received) / total);
  return {
    id: fund.id,
    name: fund.name,
    amount,
    due,
    prevDue,
    total,
    received,
    perCheck: round2(amount / total),
    target,
    saved,
    hold: round2(Math.max(0, target - saved)),
    overdue
  };
}

// Every fund's standing, and what they hold back together.
function sinkingHolds(goals, opts = {}) {
  const rows = sinkingFunds(goals).map((f) => sinkingHold(f, opts)).filter(Boolean);
  return { rows, total: round2(rows.reduce((s, r) => s + r.hold, 0)) };
}

// How much of its amount a fund has set aside, in savings or held back here.
function sinkingSetAside(row) {
  return round2(Math.max(row.target, row.saved));
}

// The same shape goalProgress gives, for the goal row's bar and figures.
function sinkingProgress(row) {
  const saved = sinkingSetAside(row);
  return {
    saved,
    target: row.amount,
    remaining: round2(Math.max(0, row.amount - saved)),
    pct: row.amount > 0 ? Math.min(100, (saved / row.amount) * 100) : 0,
    complete: false
  };
}

// A payment recorded for a due date, linking the transaction when one was
// picked, and the fund starts on the next due date. Like a bill's.
// `learnCategory` false keeps the payment's own category from becoming the
// fund's: money out of the savings account it follows is filed as a transfer.
function recordSinkingPayment(fund, dueDate, tx, { learnCategory = true } = {}) {
  const before = fund.paid_through || null;
  fund.paid_through = dueDate;
  if (learnCategory && !fund.payment_category && tx && tx.resolved_category && tx.resolved_category !== "Uncategorized") {
    fund.payment_category = tx.resolved_category;
  }
  if (!Array.isArray(fund.linked_payments)) fund.linked_payments = [];
  fund.linked_payments.push({
    tx_id: tx && tx.id ? tx.id : null,
    amount: tx ? round2(Math.abs(tx.amount || 0)) : null,
    date: tx && tx.date ? tx.date : dueDate,
    paid_for: dueDate,
    // Where it stood before, so taking the payment back puts it there even when
    // the date it was paid for wasn't a due date.
    paid_through_before: before
  });
  return fund;
}

// Takes the last payment back, which puts the fund back on that due date.
function undoSinkingPayment(fund) {
  const list = Array.isArray(fund.linked_payments) ? fund.linked_payments : [];
  if (!list.length) return null;
  let last = 0;
  list.forEach((p, i) => {
    if (p && (!list[last] || String(p.paid_for || "") >= String(list[last].paid_for || ""))) last = i;
  });
  const gone = list[last];
  fund.linked_payments = list.filter((_, i) => i !== last);
  const day = Number(fund.due_day_of_month);
  if (gone && gone.paid_through_before) fund.paid_through = gone.paid_through_before;
  else if (gone && gone.paid_for && day >= 1) fund.paid_through = sinkingDueBefore(day, gone.paid_for);
  return gone;
}

export {
  recordSinkingPayment, sinkingDueAfter, sinkingDueBefore, sinkingDueIn, sinkingHold, sinkingHolds,
  sinkingProgress, sinkingSetAside, undoSinkingPayment
};
