// Loans: the payment schedule, interest, what each payment covered, payoff and
// equity. docs/ARCHITECTURE.md describes the model.

import { addDays, daysBetween, todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";

//
// A car loan, mortgage, student or personal loan: a fixed monthly payment
// against a balance that charges interest. It's kept with the installment
// plans (installment_debts.json, kind "loan"), so its payment is reserved from
// the pay period it falls in, matched and rolled forward exactly as a plan's
// is. What differs is the balance: part of every payment is interest.
//
// The balance starts from an anchor — what was owed on a date, typed or
// reported by the lender through SimpleFIN — and each payment applied after
// that date pays escrow (a mortgage's taxes and insurance, which never touch
// the balance), then the interest accrued since the last payment, then
// principal. Car, student and personal loans accrue interest daily (simple
// interest), so a first payment 40 days after the loan is funded carries 40
// days of it; a mortgage charges a month's interest at each due date.
//
// A loan that hasn't started just has its first payment date as its next due
// date: nothing is reserved until the pay period that date falls in.
const LOAN_TYPES = {
  car: { label: "Car loan", category: "Car Loan", method: "daily", extra: true },
  mortgage: { label: "Mortgage", category: "Mortgage", method: "monthly", extra: false },
  student: { label: "Student loan", category: "Student Loan", method: "daily", extra: true },
  personal: { label: "Personal loan", category: "Loan Payment", method: "daily", extra: true }
};

function isLoan(debt) {
  return !!debt && debt.kind === "loan";
}

function loanType(debt) {
  return debt && LOAN_TYPES[debt.loan_type] ? debt.loan_type : "personal";
}

function loanMethod(debt) {
  return debt && (debt.interest_method === "daily" || debt.interest_method === "monthly")
    ? debt.interest_method
    : LOAN_TYPES[loanType(debt)].method;
}

// Whether spare cash may go toward it, in the payoff ladder by APR. Off for a
// mortgage unless you turn it on: its rate is usually the lowest you have.
function loanTakesExtra(debt) {
  return typeof debt.extra_payments === "boolean" ? debt.extra_payments : LOAN_TYPES[loanType(debt)].extra;
}

function loanEscrow(debt) {
  return Math.max(0, round2(Number(debt.escrow) || 0));
}

// The part of the monthly payment that pays interest and principal.
function loanPrincipalAndInterest(debt) {
  return Math.max(0, round2((Number(debt.installment_amount) || 0) - loanEscrow(debt)));
}

function loanInterest(balance, apr, method, fromStr, toStr) {
  const r = (Number(apr) || 0) / 100;
  if (!(r > 0) || !(balance > 0)) return 0;
  if (method === "monthly") return round2((balance * r) / 12);
  const days = fromStr && toStr ? Math.max(0, daysBetween(fromStr, toStr)) : 0;
  return round2((balance * r * days) / 365);
}

// A month on, keeping the day it started on where the month has it (Jan 31 →
// Feb 28 → Mar 31, not Mar 28).
function addLoanMonths(dateStr, n, day = null) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const want = day || d;
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(ny, nm + 1, 0).getDate();
  return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(want, last)).padStart(2, "0")}`;
}

// How early a payment can come and still be for the installment after it:
// 20 days. Earlier than that it's for the month it falls in.
const LOAN_EARLY_DAYS = 20;

const LOAN_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// The monthly due dates, from the first payment, keeping its day.
function loanFirstDue(debt) {
  const d = debt && (debt.first_payment_date || debt.next_due_date);
  return d && LOAN_DAY_RE.test(d) ? d : null;
}

// Every run of due dates the loan has had: the ones it had before its due
// date was moved (up to the one that was moved), then the ones it has now.
function loanDueSeries(debt) {
  const out = (debt && Array.isArray(debt.due_history) ? debt.due_history : [])
    .filter((h) => h && LOAN_DAY_RE.test(h.first || "") && LOAN_DAY_RE.test(h.until || ""))
    .map((h) => ({ first: h.first, until: h.until }));
  const first = loanFirstDue(debt);
  if (first) out.push({ first, until: null });
  return out;
}

// Due dates d with fromStr < d <= toStr.
function loanDueDatesBetween(debt, fromStr, toStr) {
  if (!fromStr || !toStr || toStr <= fromStr) return [];
  const out = [];
  loanDueSeries(debt).forEach(({ first, until }) => {
    const day = Number(first.slice(8, 10));
    // Start a month short of fromStr rather than counting up from the first.
    const skip = (Number(fromStr.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(fromStr.slice(5, 7)) - Number(first.slice(5, 7)) - 1;
    for (let k = Math.max(0, skip || 0); k < 1200; k++) {
      const due = addLoanMonths(first, k, day);
      if (due > toStr || (until && due >= until)) break;
      if (due > fromStr) out.push(due);
    }
  });
  return out.sort();
}

const byLoanDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

// Which monthly installments the applied payments have covered. Each payment
// counts for the installment whose window it falls in — from LOAN_EARLY_DAYS
// before its due date up to that point before the next one (the first
// installment takes anything earlier, back to the day the loan was funded).
// Finishing a month left part-paid comes first (a payment split in two); then
// its own month; then earlier ones still unpaid, most recent first; then, for
// anything left, the months ahead. Payments marked extra toward principal
// don't pay installments at all. Payments before `coverage_from` (set when the
// due dates were moved) already paid the months before the move.
function loanSchedule(debt, { todayStr = todayLocal(), until = null } = {}) {
  const first = loanFirstDue(debt);
  const P = round2(Number(debt.installment_amount) || 0);
  const paidFor = new Map();
  if (!first || !(P > 0)) return { installments: [], nextDue: debt.next_due_date || null, extra: 0, paidFor };
  const day = Number(first.slice(8, 10));
  const payments = (debt.applied_payments || [])
    .map((p, i) => p && { i, extra: !!p.extra, amount: Math.abs(Number(p.amount) || 0), date: p.date || p.applied_on || null })
    .filter((p) => p && !p.extra && (!debt.coverage_from || !p.date || p.date > debt.coverage_from))
    .map((p) => Object.assign(p, { date: p.date || todayStr }))
    .sort(byLoanDate);
  const total = payments.reduce((sum, p) => sum + p.amount, 0);
  const horizon = [until || todayStr, todayStr, payments.length ? payments[payments.length - 1].date : todayStr].sort().pop();
  // Enough installments to take every payment, and a month past the horizon.
  const enough = Math.max(payments.length, Math.ceil(total / P) + 1);
  const dues = [];
  for (let k = 0; k < 1200; k++) {
    const due = addLoanMonths(first, k, day);
    dues.push(due);
    if (k >= enough && due > addLoanMonths(horizon, 1)) break;
  }
  const opens = dues.map((due, k) => (k === 0 ? "0000-00-00" : addDays(due, -LOAN_EARLY_DAYS)));
  const covered = dues.map(() => 0);
  let extra = 0;
  payments.forEach((p) => {
    let w = 0;
    while (w + 1 < dues.length && opens[w + 1] <= p.date) w++;
    const order = [];
    const split = w > 0 && covered[w - 1] > 0.004 && P - covered[w - 1] > 0.004;
    if (split) order.push(w - 1);
    order.push(w);
    for (let j = w - 1; j >= 0; j--) if (!(split && j === w - 1)) order.push(j);
    for (let j = w + 1; j < dues.length; j++) order.push(j);
    let left = p.amount;
    for (const j of order) {
      if (left <= 0.004) break;
      const need = P - covered[j];
      if (need > 0.004) {
        const c = Math.min(need, left);
        covered[j] += c;
        left -= c;
        if (!paidFor.has(p.i)) paidFor.set(p.i, dues[j]);
      }
    }
    extra += Math.max(0, left);
  });
  const installments = dues.map((due, k) => ({ due, covered: round2(covered[k]), remaining: round2(Math.max(0, P - covered[k])) }));
  const next = installments.find((i) => i.remaining > 0.004);
  const marked = (debt.applied_payments || []).filter((p) => p && p.extra).reduce((sum, p) => sum + Math.abs(Number(p.amount) || 0), 0);
  // paidFor: each payment (by its place in applied_payments) → the due date
  // of the installment it went to first.
  return { installments, nextDue: next ? next.due : null, extra: round2(extra + marked), paidFor };
}

// When each payment (by its place in applied_payments) counts for interest.
// A daily-interest loan charges interest up to the day a payment arrives. A
// mortgage charges a month's at each due date, so a payment made ahead of the
// installment it pays counts on that due date — paying a few days early
// doesn't turn the month's interest into principal.
function loanPaymentDates(debt, todayStr = todayLocal()) {
  const out = new Map();
  const sched = loanMethod(debt) === "monthly" ? loanSchedule(debt, { todayStr }) : null;
  (debt.applied_payments || []).forEach((p, i) => {
    if (!p) return;
    const date = p.date || p.applied_on || todayStr;
    const due = sched && !p.extra ? sched.paidFor.get(i) : null;
    out.set(i, due && due > date ? due : date);
  });
  return out;
}

// Where interest starts for the payments after the anchor. The balance (typed
// or the lender's) is what was left after the last payment, and interest has
// run since that payment — not since the day the balance was read. So: the
// last regular payment on or before the anchor (extra toward principal
// leaves the interest owed); failing that, the latest due date on or before
// it; failing that, the day the loan was funded.
function loanAccrualStart(debt, anchorDate, when = null) {
  const on = when || loanPaymentDates(debt, anchorDate);
  const before = (debt.applied_payments || [])
    .map((p, i) => {
      const d = p && !p.extra && (p.date || p.applied_on);
      return d && d <= anchorDate ? on.get(i) : null;
    })
    .filter(Boolean)
    .sort();
  if (before.length) return before[before.length - 1];
  const dues = loanDueDatesBetween(debt, "0000-00-00", anchorDate);
  if (dues.length) return dues[dues.length - 1];
  return debt.loan_date && debt.loan_date <= anchorDate ? debt.loan_date : anchorDate;
}

// Adds the interest and escrow that build up between two dates to `acc`.
// Daily loans: interest on the balance for every day. A mortgage: a month's
// interest, and a month's escrow, at each due date passed — however many
// payments fall between them.
function loanAccrue(debt, acc, toStr) {
  if (!toStr || toStr <= acc.from) return;
  const r = (Number(debt.apr) || 0) / 100;
  // Without due dates to count, the months that have passed.
  const dues = loanFirstDue(debt) ? loanDueDatesBetween(debt, acc.from, toStr).length : Math.round(daysBetween(acc.from, toStr) / 30.4375);
  if (loanMethod(debt) === "monthly") acc.interest += ((acc.balance * r) / 12) * dues;
  else acc.interest += (acc.balance * r * daysBetween(acc.from, toStr)) / 365;
  acc.escrow += loanEscrow(debt) * dues;
  acc.from = toStr;
}

// A payment against what's built up: escrow, then interest, then principal.
// What it doesn't cover stays owed — interest a short payment misses isn't
// forgiven.
function loanPay(acc, amount) {
  let left = amount;
  const e = Math.min(left, acc.escrow);
  acc.escrow -= e;
  left -= e;
  const i = Math.min(left, acc.interest);
  acc.interest -= i;
  left -= i;
  const pr = Math.min(acc.balance, Math.max(0, left));
  acc.balance -= pr;
  return { escrow: e, interest: i, principal: pr };
}

// Where the balance stands after the payments applied since its anchor.
// Payments dated on or before the anchor are already in it (a balance read
// that day includes them) and only count toward the month they paid.
function loanState(debt, todayStr = todayLocal()) {
  const anchor = debt.balance_anchor || {};
  const since = anchor.date || debt.loan_date || todayStr;
  const on = loanPaymentDates(debt, todayStr);
  const acc = { balance: Math.max(0, Number(anchor.amount) || 0), interest: 0, escrow: 0, from: loanAccrualStart(debt, since, on) };
  const payments = (debt.applied_payments || [])
    // An undated payment (applied while it was a pending hold) is dated by
    // when it was applied, not "today" — which would move it every day and
    // past every re-anchor.
    .map((p, i) => p && { i, amount: Math.abs(Number(p.amount) || 0), date: p.date || p.applied_on || null, extra: !!p.extra })
    .filter((p) => p && (!p.date || p.date > since))
    .map((p) => Object.assign(p, { date: p.date || todayStr, on: on.get(p.i) || p.date || todayStr }))
    .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : byLoanDate(a, b)));
  let interestPaid = 0;
  let principalPaid = 0;
  let last = null;
  payments.forEach((p) => {
    loanAccrue(debt, acc, p.on);
    // Extra toward principal is just that: the interest building up is left
    // for the next regular payment.
    const paid = p.extra ? { interest: 0, principal: Math.min(acc.balance, p.amount) } : loanPay(acc, p.amount);
    if (p.extra) acc.balance -= paid.principal;
    interestPaid += paid.interest;
    principalPaid += paid.principal;
    if (!last || p.date > last) last = p.date;
  });
  return {
    balance: round2(acc.balance),
    since,
    lastPaymentDate: last,
    accruesFrom: acc.from,
    // Built up and not yet paid: a short payment's shortfall, or a mortgage
    // month passed without one.
    owedInterest: round2(acc.interest),
    owedEscrow: round2(acc.escrow),
    interestPaid: round2(interestPaid),
    principalPaid: round2(principalPaid),
    paymentsCounted: payments.length,
    started: (debt.applied_payments || []).length > 0
  };
}

// What the loan asks of a pay period [startStr, endStr): each installment
// due in it, and the most recent earlier one still unpaid (a missed payment is
// still owed; older ones are almost always a payment that wasn't applied, and
// reserving every one of them would swallow the budget). Never more than what
// it would take to pay the loan off.
function loanPeriodDues(debt, startStr, endStr, todayStr = todayLocal()) {
  const sched = loanSchedule(debt, { todayStr, until: endStr });
  const st = loanState(debt, todayStr);
  const r = (Number(debt.apr) || 0) / 100;
  let left = round2(st.balance + st.owedInterest + st.owedEscrow + (st.balance * r) / 12 + loanEscrow(debt));
  if (!(st.balance > 0.005) && !(st.owedInterest > 0.005) && !(st.owedEscrow > 0.005)) return [];
  const inPer = sched.installments.filter((i) => i.due >= startStr && i.due < endStr);
  const overdue = sched.installments.filter((i) => i.due < startStr && i.remaining > 0.004 && (!debt.loan_date || i.due > debt.loan_date)).pop();
  const P = round2(Number(debt.installment_amount) || 0);
  return (overdue ? [overdue] : []).concat(inPer).map((i) => {
    const due = round2(Math.min(P, i.covered + Math.max(0, left)));
    const remaining = round2(Math.max(0, due - i.covered));
    left = round2(left - remaining);
    return { due: i.due, amount: due, paid: i.covered, remaining, settled: i.covered > 0 && remaining <= 0.005, overdue: i === overdue };
  });
}

// The rest of the loan at its payment (plus `extra` a month): how many
// payments, the last one's date, and the interest still to come. `never` when
// the payment doesn't cover the interest, so the balance would never fall.
function loanPayoff(debt, { todayStr = todayLocal(), extra = 0 } = {}) {
  const st = loanState(debt, todayStr);
  const acc = { balance: st.balance, interest: st.owedInterest, escrow: st.owedEscrow, from: st.accruesFrom };
  const pay = round2((Number(debt.installment_amount) || 0) + Math.max(0, Number(extra) || 0));
  if (!(acc.balance > 0.005) && !(acc.interest > 0.005)) return { payments: 0, payoffDate: null, interest: 0, done: true, never: false };
  // Judged on a full month, so a first payment that falls short only because
  // it covers a long first stretch isn't mistaken for one that never will.
  const monthly = (acc.balance * ((Number(debt.apr) || 0) / 100)) / 12 + loanEscrow(debt);
  if (!(pay > monthly + 0.004)) return { payments: 0, payoffDate: null, interest: 0, done: false, never: true };
  const sched = loanSchedule(debt, { todayStr });
  const first = loanFirstDue(debt) || addLoanMonths(todayStr, 1);
  const day = Number(first.slice(8, 10));
  let due = sched.nextDue || debt.next_due_date || addLoanMonths(todayStr, 1, day);
  if (due < acc.from) due = acc.from;
  // A month already part-paid needs only the rest.
  const part = sched.installments.find((i) => i.due === due && i.covered > 0.004);
  let amount = part ? round2(part.remaining + Math.max(0, Number(extra) || 0)) : pay;
  let payments = 0;
  let interest = acc.interest;
  while ((acc.balance > 0.005 || acc.interest > 0.005) && payments < 1200) {
    const before = acc.interest;
    loanAccrue(debt, acc, due);
    interest += acc.interest - before;
    loanPay(acc, amount);
    amount = pay;
    payments++;
    if (acc.balance > 0.005 || acc.interest > 0.005) due = addLoanMonths(due, 1, day);
  }
  return { payments, payoffDate: due, interest: round2(interest), done: false, never: payments >= 1200 };
}

// Whether payments being applied to a loan look like extra toward principal:
// the installment for the window they fall in is already paid, and they don't
// add up to about one installment (a regular payment made early would).
function loanExtraSuggested(debt, picked, todayStr = todayLocal()) {
  if (!isLoan(debt) || !(picked || []).length) return false;
  const P = Number(debt.installment_amount) || 0;
  const sum = picked.reduce((s, c) => s + Math.abs(Number(c.amount) || 0), 0);
  if (P > 0 && Math.abs(sum - P) <= P * 0.1) return false;
  const date = picked.map((c) => c.date || todayStr).sort()[0];
  const sched = loanSchedule(debt, { todayStr });
  const opens = sched.installments.map((i, k) => (k === 0 ? "0000-00-00" : addDays(i.due, -LOAN_EARLY_DAYS)));
  let w = 0;
  while (w + 1 < opens.length && opens[w + 1] <= date) w++;
  // This month's installment, or last month's while this one isn't due yet,
  // already paid: this money is on top of it.
  const own = sched.installments[w];
  const prev = w > 0 ? sched.installments[w - 1] : null;
  return !!(own && own.remaining <= 0.004) || (!!prev && prev.remaining <= 0.004 && !!own && own.due > date);
}

// What paying `extra` more a month would save: months sooner, interest less.
function loanExtraSavings(debt, extra, todayStr = todayLocal()) {
  const base = loanPayoff(debt, { todayStr });
  const faster = loanPayoff(debt, { todayStr, extra });
  if (base.done || base.never || faster.never) return null;
  return { months: base.payments - faster.payments, interest: round2(base.interest - faster.interest), payoffDate: faster.payoffDate };
}

// Worth less owed, when you've given what it's worth.
function loanEquity(debt, todayStr = todayLocal()) {
  const value = Number(debt.estimated_value);
  if (!(value > 0)) return null;
  return round2(value - loanState(debt, todayStr).balance);
}

// Payments Apply Payment offers a loan: from a few days before this month's
// billing cycle began, not from the balance anchor as for a plan. A loan that
// syncs re-anchors every sync, and a payment made just before one would
// otherwise never be offered — its month would stay due and be reserved again.
function loanMatchFrom(debt) {
  const due = debt.next_due_date;
  if (!due || !LOAN_DAY_RE.test(due)) return debt.loan_date || null;
  const from = addDays(addLoanMonths(due, -1), -5);
  return debt.loan_date && debt.loan_date > from ? debt.loan_date : from;
}

// "Asset Sale", as a transfer: what selling something brings in isn't income
// (it's mostly your own equity coming back) and mustn't be read as pay.
function assetSaleCategory(categoryMeta) {
  const byName = new Map((categoryMeta || []).filter((c) => c && c.name).map((c) => [c.name, c]));
  for (const name of ["Asset Sale", "Asset Sale Proceeds", "Sale Proceeds"]) {
    const c = byName.get(name);
    if (!c) return { name, create: true };
    if (c.is_transfer) return { name, create: false };
  }
  return { name: "Asset Sale (transfer)", create: true };
}

export {
  addLoanMonths, assetSaleCategory, isLoan, LOAN_EARLY_DAYS, LOAN_TYPES, loanAccrualStart,
  loanDueDatesBetween, loanEquity, loanEscrow, loanExtraSavings, loanExtraSuggested, loanFirstDue,
  loanInterest, loanMatchFrom, loanMethod, loanPayoff, loanPeriodDues, loanPrincipalAndInterest,
  loanSchedule, loanState, loanTakesExtra, loanType
};
