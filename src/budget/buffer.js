// The discretionary buffer: its size, and what's been spent from it this period.

import { daysBetween, todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { transactionsInMonth } from "../insights/spending.js";
import { getPriorMonthCategorySpend } from "../insights/targets.js";
import { isDiscretionaryCategory } from "../transactions/categories.js";
import {
  buildOwnershipIndex, MATCHABLE_OWNER_TYPES, RESERVED_OWNER_TYPES
} from "../transactions/ownership.js";

// Works out how much cash to hold back for ordinary spending across the rest of
// the pay period, instead of a flat number that's wrong in both directions.
//
// Per discretionary category it picks a daily burn rate:
//   over target      -> assume the habit continues: max(last month, this month)
//   on/under target  -> the target itself
//   no target        -> last month's actual
// then scales by days remaining and adds 15% for the unforeseen.
//
// Returns an object rather than a bare number: the dashboard needs daysLeft and
// the per-category breakdown to explain where the figure came from.
function calculateDynamicBuffer(transactions, categoryMeta, todayStr, nextPaydayStr) {
  const daysLeft = daysBetween(todayStr, nextPaydayStr);
  if (daysLeft <= 0) return { total: 0, daysLeft: 0, detail: [] };

  const monthKey = todayStr.slice(0, 7);
  const thisMonth = transactionsInMonth(transactions, monthKey);

  const names = new Set();
  (categoryMeta || []).forEach((c) => c.name && names.add(c.name));
  (transactions || []).forEach((t) => {
    if (t.resolved_category) names.add(t.resolved_category);
  });

  let totalHoldback = 0;
  const detail = [];

  names.forEach((name) => {
    if (!isDiscretionaryCategory(name, categoryMeta)) return;

    const meta = (categoryMeta || []).find((c) => c.name === name);
    const target = meta && meta.monthly_target > 0 ? meta.monthly_target : null;

    const currentActual = round2(
      thisMonth
        .filter((t) => t.amount < 0 && (t.resolved_category || "") === name)
        .reduce((s, t) => s + Math.abs(t.amount), 0)
    );
    const lastMonthActual = getPriorMonthCategorySpend(transactions, name, monthKey, categoryMeta);

    let daily;
    let basis;
    if (target != null) {
      if (currentActual > target) {
        // The target is already blown, so budgeting to it would under-reserve.
        daily = Math.max(lastMonthActual, currentActual) / 30.4;
        basis = "over target";
      } else {
        daily = target / 30.4;
        basis = "on target";
      }
    } else {
      daily = lastMonthActual / 30.4;
      basis = "no target";
    }

    const hold = daily * daysLeft;
    if (hold > 0) {
      detail.push({
        name,
        basis,
        target,
        currentActual,
        lastMonthActual,
        daily: round2(daily),
        hold: round2(hold)
      });
    }
    totalHoldback += hold;
  });

  detail.sort((a, b) => b.hold - a.hold);
  return { total: round2(totalHoldback * 1.15), daysLeft, detail };
}

// The buffer is an allowance for the pay period, not a wall of money that stays
// reserved no matter what happens. Once ordinary spending actually occurs it has
// left the account, so continuing to hold the full original figure would charge
// the same dollars twice — once as a lower bank balance, once as a reservation.
//
// The governing rule is: every outgoing transaction settles the bucket that
// funded it. The engine already settles most buckets by itself:
//
//   fixed expense marked paid   -> drops out of periodFixed
//   subscription already billed -> dropped by upcomingSubscriptions
//   debt payment applied        -> netted by paidForCycle
//   variable necessity bought   -> pushes its own projection forward
//   savings transfer linked     -> stops being earmarked
//
// So the only job here is to decide what is LEFT — ordinary living spending —
// and let that consume the allowance. Anything a committed bucket has already
// settled must be excluded, or the same transaction is counted twice.
//
// Everything is derived from the transaction list on every run. Nothing is
// incremented or stored, so edits, refunds, recategorizations and deletions
// simply produce a different answer next time rather than corrupting a counter.
function classifyBufferSpending({
  transactions = [],
  periodStartStr,
  nextPaydayStr,
  categoryMeta = [],
  fixedExpenses = [],
  installmentDebts = [],
  revolvingDebts = [],
  subscriptionKeys = [],
  rules = [],
  goals = [],
  ownership = null,
  // Accounts whose ordinary spending isn't this period's (capped funds). Their
  // bill and debt payments are still sorted and matched below.
  outsideAllowance = null
}) {
  const empty = { spent: 0, byCategory: [], settled: {}, considered: 0, unowned: [], unsettled: [] };
  const outside = outsideAllowance instanceof Set ? outsideAllowance : new Set(outsideAllowance || []);
  if (!periodStartStr || !nextPaydayStr) return empty;

  // The classifier no longer works out what a transaction means. It asks.
  // Rebuilding exclusion logic here is exactly how the buffer and the committed
  // math came to disagree about the same dollars.
  const index =
    ownership ||
    buildOwnershipIndex({
      fixedExpenses,
      installmentDebts,
      revolvingDebts,
      goals,
      categoryMeta,
      subscriptionKeys,
      rules
    });

  // Same window the rest of the period math uses: inclusive of payday, exclusive
  // of the next one, so a transaction belongs to exactly one period.
  const inWindow = (t) => t && t.date && t.date >= periodStartStr && t.date < nextPaydayStr;

  const settled = {};
  const debits = new Map();
  const credits = new Map();
  const unowned = [];
  // Class says another bucket funds it, but no link says which obligation it
  // discharged. These are what the reconciliation check pairs against open
  // obligations — a far stronger signal than trawling ordinary spending for a
  // matching amount.
  const unsettled = [];
  let considered = 0;

  const period = (transactions || [])
    .filter(inWindow)
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  period.forEach((t) => {
    if (!(t.amount < 0)) return;
    const amount = round2(Math.abs(t.amount));
    if (amount <= 0) return;
    considered++;

    const owner = index.ownerOf(t);
    // The allowance asks about CLASS, not settlement. A debt payment is debt
    // money whether or not the app yet knows which plan it paid, so it must not
    // be charged as ordinary living spending just because it is unlinked.
    if (owner && RESERVED_OWNER_TYPES.has(owner.class)) {
      settled[owner.class] = round2((settled[owner.class] || 0) + amount);
      // Only classes that own a named obligation can be matched to one. A gas
      // fill or an account transfer is reserved money with nothing to point at,
      // so listing it asks the user to do something impossible.
      if (!owner.settles && MATCHABLE_OWNER_TYPES.has(owner.class)) {
        unsettled.push({
          id: t.id, date: t.date, amount,
          category: t.resolved_category || "Uncategorized",
          merchant_raw: t.merchant_raw,
          class: owner.class,
          basis: owner.basis
        });
      }
      return;
    }
    if (outside.has(t.account_id)) return;

    const category = t.resolved_category || "Uncategorized";
    unowned.push({ id: t.id, date: t.date, amount, category, merchant_raw: t.merchant_raw });
    debits.set(category, round2((debits.get(category) || 0) + amount));
  });

  // Refunds and reversals give the allowance back. They are netted per category
  // and can never push a category below zero.
  //
  // Ownership is not consulted for inflows: money coming in isn't "funded by" a
  // bucket. The rule is narrower instead — an unlabeled DEBIT is ordinary
  // spending, but an unlabeled CREDIT is almost never a refund. It's a payroll
  // deposit, a reimbursement, or money moved in. Guessing wrong on a credit
  // hands back allowance that was never recovered, which is the worse failure.
  period.forEach((t) => {
    if (!(t.amount > 0)) return;
    if (outside.has(t.account_id)) return;
    const owner = index.ownerOf(t);
    if (owner && owner.explicit) return;
    const category = t.resolved_category || "Uncategorized";
    if (category === "Uncategorized") return;
    if (!debits.has(category)) return;
    credits.set(category, round2((credits.get(category) || 0) + round2(t.amount)));
  });

  const byCategory = [];
  let spent = 0;
  debits.forEach((gross, category) => {
    const refunded = credits.get(category) || 0;
    const net = round2(Math.max(0, gross - refunded));
    if (net > 0) byCategory.push({ category, gross, refunded, net });
    spent = round2(spent + net);
  });
  byCategory.sort((a, b) => b.net - a.net);

  return { spent: round2(spent), byCategory, settled, considered, unowned, unsettled };
}

// The spending allowance for a pay period, captured once at its start.
//
// Auto mode's figure is derived partly from the CURRENT month's actual spend, so
// re-deriving it mid-period returns a different number than the one the user was
// shown — and the period stops reconciling. Persisting it keeps the allowance
// stable, which is what makes "you spent $227 of your $350" a true statement.
function captureBufferAllocation({
  transactions = [],
  categoryMeta = [],
  periodStartStr,
  nextPaydayStr,
  bufferMode = "auto",
  manualBuffer = 100
}) {
  const mode = bufferMode === "manual" ? "manual" : "auto";
  if (mode === "manual") {
    const amount = round2(manualBuffer || 0);
    return {
      amount,
      mode,
      manualBuffer: amount,
      capturedAt: todayLocal(),
      capturedFor: periodStartStr || null,
      detail: [],
      daysLeft: daysBetween(periodStartStr, nextPaydayStr)
    };
  }
  const calc = calculateDynamicBuffer(transactions, categoryMeta, periodStartStr, nextPaydayStr);
  return {
    amount: calc.total,
    mode,
    capturedAt: todayLocal(),
    capturedFor: periodStartStr || null,
    detail: calc.detail,
    daysLeft: calc.daysLeft
  };
}

// Whether the stored snapshot has to be retaken. Only a deliberate change counts
// — switching buffer mode, editing the manual amount, or starting a new period.
// Passive recalculation never retakes it, because that is exactly the retroactive
// rewriting of history this snapshot exists to prevent.
function bufferAllocationStale(snapshot, bufferMode, manualBuffer, periodStartStr) {
  if (!snapshot || typeof snapshot.amount !== "number" || !isFinite(snapshot.amount)) return true;
  const mode = bufferMode === "manual" ? "manual" : "auto";
  if (snapshot.mode !== mode) return true;
  if (mode === "manual" && round2(snapshot.manualBuffer ?? snapshot.amount) !== round2(manualBuffer || 0)) {
    return true;
  }
  if (periodStartStr && snapshot.capturedFor && snapshot.capturedFor !== periodStartStr) return true;
  return false;
}

export {
  bufferAllocationStale, calculateDynamicBuffer, captureBufferAllocation, classifyBufferSpending
};
