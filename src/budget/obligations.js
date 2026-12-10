// What's owed before the next payday, and what's still unmatched.

import { fixedExpenseDueInRange } from "./fixed-expenses.js";
import { round2 } from "../core/money.js";
import { debtKey, debtLabel } from "../debts/common.js";

// Everything this paycheck is responsible for, gathered from whichever tracker
// owns it. This is a VIEW, not a store: the debt tracker still owns schedules
// and balances, the subscription tracker still owns recurrence, the fixed
// expense tracker still owns ordinary bills. Nothing is copied into
// fixed_expenses.json, so there is still exactly one authoritative record of
// each obligation and no second copy to drift.
function buildPeriodObligations({
  periodFixed = [],
  periodFixedPaid = [],
  dueInstallments = [],
  dueRevolvingMins = [],
  upcomingSubs = [],
  todayStr = null,
  nextPaydayStr = null
}) {
  const out = [];

  const pushFixed = (f, settled) =>
    out.push({
      source: "fixed_expense",
      ref: f.id || f.name,
      label: f.name,
      amount: round2(f.amount || 0),
      paid: settled ? round2(f.amount || 0) : 0,
      remaining: settled ? 0 : round2(f.amount || 0),
      dueDate: (todayStr && nextPaydayStr && fixedExpenseDueInRange(f, todayStr, nextPaydayStr)) || null,
      settled: !!settled
    });
  periodFixed.forEach((f) => pushFixed(f, false));
  periodFixedPaid.forEach((f) => pushFixed(f, true));

  const pushDebt = (d, dueDate) =>
    out.push({
      source: "debt",
      ref: debtKey(d),
      label: debtLabel(d),
      amount: round2(d._due || 0),
      paid: round2(d._paidThisPeriod || 0),
      remaining: round2(d._remaining || 0),
      dueDate: dueDate || null,
      settled: !!d._settled
    });
  dueInstallments.forEach((d) => pushDebt(d, d.next_due_date));
  dueRevolvingMins.forEach((d) => pushDebt(d, d.due_date));

  upcomingSubs.forEach((s) =>
    out.push({
      source: "subscription",
      ref: s.key,
      label: s.key,
      amount: round2(s.amount || 0),
      paid: 0,
      remaining: round2(s.amount || 0),
      dueDate: s.dueDate || null,
      settled: false
    })
  );

  return out.sort((a, b) => {
    const da = a.dueDate || "9999-12-31";
    const db = b.dueDate || "9999-12-31";
    return da < db ? -1 : da > db ? 1 : 0;
  });
}

// Obligations still reserved while a transaction that looks like it settled them
// sits unowned. This is the gap that quietly double-counts: the reserve stays in
// committed because no link exists, and the same money also draws down the
// allowance because nothing claimed the transaction.
//
// It deliberately REPORTS rather than auto-applies. Matching on amount alone is
// how a $50 dinner once stood in for a $50 insurance bill; the user confirms
// which transaction it was, and the existing Apply Payment / Mark Paid flows
// record it. Each obligation offers at most one candidate and each transaction
// is offered once, so a repeated amount can't produce a cascade of false pairs.
function findUnreconciledObligations({ periodObligations = [], unsettled = [] }) {
  const open = periodObligations.filter((o) => !o.settled && o.remaining > 0.005);
  if (!open.length || !unsettled.length) return { pairs: [], total: 0, needsMatching: [], openByClass: {} };

  // Matching exists to RELEASE A RESERVE. If nothing of this transaction's kind
  // is still being held back this period, linking it moves no money and there is
  // nothing to ask about — the allowance already excluded it on class alone.
  // Prompting anyway is what made the review bar feel like noise.
  const openByClass = {};
  open.forEach((o) => {
    openByClass[o.source] = round2((openByClass[o.source] || 0) + o.remaining);
  });
  const needsMatching = unsettled.filter((t) => (openByClass[t.class] || 0) > 0.005);

  // Candidates are transactions already known to be the RIGHT KIND of money but
  // not yet tied to an instance. Pairing within a class is what makes this safe:
  // a restaurant bill is discretionary-class and can never be offered for a
  // fixed-expense obligation, which is exactly how a $50 dinner once stood in
  // for a $50 insurance bill.
  const available = needsMatching.slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  const taken = new Set();
  const pairs = [];

  open.forEach((o) => {
    const hit = available.find(
      (t) => !taken.has(t.id) && t.class === o.source && Math.abs(t.amount - o.remaining) < 0.005
    );
    if (!hit) return;
    taken.add(hit.id);
    pairs.push({ obligation: o, candidate: hit });
  });

  return {
    pairs,
    total: round2(pairs.reduce((s, p) => s + p.candidate.amount, 0)),
    needsMatching,
    openByClass
  };
}

export { buildPeriodObligations, findUnreconciledObligations };
