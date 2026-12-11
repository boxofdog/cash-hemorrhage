// Paychecks you entered and deposits that look like pay.

import { currentPeriodStart, nextPaydayFrom, paydaysBetween, resetPaySchedule } from "./pay-schedule.js";
import { addDays, daysBetween, isISODateString, todayLocal, toLocalISO } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { PER_MONTH } from "../export/coverage.js";

// An entered paycheck and a deposit this close are the same paycheck: it's
// entered on payday, and the money lands a day or so either side.
const PAYCHECK_MATCH_DAYS = 3;

// How many of the latest paychecks the income estimate averages.
const PAYCHECK_AVERAGE_COUNT = 6;

// Records what was entered in Enter Paycheck. Entering a period's paycheck again
// replaces its line instead of adding another for the same day.
function recordPaycheckEntry(history, entry) {
  const kept = (history || []).filter((p) => !(p && entry && p.date === entry.date));
  kept.push(entry);
  return kept;
}

// The paychecks on record, newest first, one line each. What you entered and the
// deposits filed as Paycheck are one paycheck when they're within
// PAYCHECK_MATCH_DAYS of each other; the amount you entered stands, and the
// deposit's is kept beside it. `duplicates` counts entries for a day that
// already had one.
function mergedPaychecks(entered, transactions, category = "Paycheck") {
  const byDate = new Map();
  let entries = 0;
  (entered || []).forEach((p) => {
    if (!p || !isISODateString(p.date) || !(Number(p.amount) > 0)) return;
    entries++;
    byDate.set(p.date, round2(Number(p.amount)));
  });
  const deposits = (transactions || [])
    .filter((t) => t && t.amount > 0 && isISODateString(t.date) && (t.resolved_category || "") === category)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  // Matched nearest first, so a deposit goes to the entry it's closest to.
  const pairs = [];
  [...byDate.keys()].sort().forEach((date) => {
    deposits.forEach((t, i) => {
      const gap = Math.abs(daysBetween(date, t.date));
      if (gap <= PAYCHECK_MATCH_DAYS) pairs.push({ date, i, gap });
    });
  });
  pairs.sort((a, b) => a.gap - b.gap || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || a.i - b.i);
  const taken = new Set();
  const matched = new Map();
  pairs.forEach((pr) => {
    if (matched.has(pr.date) || taken.has(pr.i)) return;
    matched.set(pr.date, pr.i);
    taken.add(pr.i);
  });
  // A paycheck split across accounts arrives as several deposits. Other deposits
  // just as near an entry, as long as together they don't come to more than what
  // was entered, are the rest of that paycheck, not paychecks of their own.
  const depositTotal = new Map();
  [...byDate.keys()].sort().forEach((date) => {
    if (!matched.has(date)) return;
    let total = deposits[matched.get(date)].amount;
    pairs
      .filter((pr) => pr.date === date && !taken.has(pr.i))
      .forEach((pr) => {
        const amount = deposits[pr.i].amount;
        if (total + amount <= byDate.get(date) + 0.005) {
          total += amount;
          taken.add(pr.i);
        }
      });
    depositTotal.set(date, round2(total));
  });
  const rows = [...byDate.keys()].sort().map((date) =>
    matched.has(date)
      ? { date, amount: byDate.get(date), source: "both", deposit: depositTotal.get(date), depositDate: deposits[matched.get(date)].date }
      : { date, amount: byDate.get(date), source: "entered" }
  );
  deposits.forEach((t, i) => {
    if (!taken.has(i)) rows.push({ date: t.date, amount: round2(t.amount), source: "deposit" });
  });
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { rows, duplicates: entries - byDate.size };
}

// The months in the next year with more paychecks than usual: three for
// every-other-week pay, five for weekly.
function extraPaycheckMonths(schedule, todayStr = todayLocal()) {
  if (!schedule || !PER_MONTH[schedule.cadence]) return [];
  const usual = Math.floor(PER_MONTH[schedule.cadence]);
  const [y, mo] = todayStr.split("-").map(Number);
  const from = `${todayStr.slice(0, 7)}-01`;
  const to = toLocalISO(new Date(y, mo + 11, 0));
  const counts = new Map();
  (paydaysBetween(schedule, addDays(from, -1), to) || []).forEach((d) => counts.set(d.slice(0, 7), (counts.get(d.slice(0, 7)) || 0) + 1));
  return [...counts.entries()]
    .filter(([, n]) => n > usual)
    .map(([key]) => key)
    .sort();
}

// Finds the most recent income transaction categorized as a paycheck, so the
// paycheck modal can pre-fill the amount instead of making you look it up.
function findLatestPaycheck(transactions, categoryName = "Paycheck") {
  const candidates = transactions.filter(
    (t) => t.amount > 0 && (t.resolved_category || "") === categoryName
  );
  if (candidates.length === 0) return null;
  return candidates.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
}

// Deposits that could be the paycheck being entered, newest first: money into a
// checking account, not already filed as something other than a paycheck, and
// dated in this pay period — from three days before it began, since direct
// deposit often lands early. With no pay schedule to go on, the last two weeks.
// Last period's paycheck falls outside either way.
function paycheckDepositCandidates(transactions, accounts, { schedule = null, todayStr = todayLocal(), limit = 3 } = {}) {
  const checking = new Set((accounts || []).filter((a) => a.type === "checking").map((a) => a.id));
  const start = schedule ? currentPeriodStart(schedule, todayStr) : null;
  const from = start ? addDays(start, -3) : addDays(todayStr, -14);
  return (transactions || [])
    .filter((t) => t && t.amount > 0 && t.date && t.date >= from)
    .filter((t) => !checking.size || checking.has(t.account_id))
    .filter((t) => {
      const cat = t.resolved_category || "Uncategorized";
      return cat === "Uncategorized" || cat === "Paycheck";
    })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.amount - a.amount))
    .slice(0, limit);
}

// A paycheck that came while the period it should end was still running, on a
// day that isn't a payday: paid early. Returns the two ways to go on, each with
// its schedule and next two paydays, or null for a regular paycheck or this
// period's paycheck entered again.
function irregularPaycheck({ schedule, running, deposit = null, todayStr = todayLocal() }) {
  if (!schedule || !running) return null;
  const start = running.periodStartStr || running.todayStr;
  const end = running.nextPaydayStr;
  if (!start || !end || todayStr >= end) return null;
  // The day it came: its deposit's, or else today. A period with no paycheck
  // entered yet (one that rolled on by itself) is waiting for this one, so
  // today alone doesn't make it early.
  const waiting = running.autoRolled || !running.enteredOn;
  const payDate = deposit && isISODateString(deposit.date) && deposit.date <= todayStr ? deposit.date : waiting ? null : todayStr;
  if (!payDate) return null;
  if (currentPeriodStart(schedule, payDate) === payDate) return null;
  // Nearer the period's start than its end (or before it), it's that period's
  // paycheck. It can't be past the end: it's no later than today.
  if (daysBetween(start, payDate) <= daysBetween(payDate, end)) return null;
  const upcoming = nextPaydayFrom(schedule, payDate);
  // Twice a month, a reset can be impossible: paid on the other payday's
  // day of the month. Then keeping is the only way to go on.
  const reset = resetPaySchedule(schedule, payDate);
  const resetNext = reset && nextPaydayFrom(reset, payDate);
  if (!upcoming) return null;
  // Kept, the payday it beat is recorded as paid that day, so every date the
  // schedule gives (the period, the paychecks before a goal, the deposits to
  // pick from) agrees. A schedule found from your paychecks is saved as it
  // was found: found again after this paycheck, it would count from it.
  const moved = {};
  const since = addDays(payDate, -400);
  Object.entries(Object.assign({}, schedule.moved, { [upcoming]: payDate })).forEach(([from, to]) => {
    if (from >= since) moved[from] = to;
  });
  const kept = Object.assign({}, schedule, { moved });
  delete kept.inferred;
  const keepNext = nextPaydayFrom(kept, payDate);
  if (currentPeriodStart(kept, payDate) !== payDate || !keepNext) return null;
  return {
    payDate,
    upcoming,
    reset: resetNext ? { schedule: reset, paydays: [resetNext, nextPaydayFrom(reset, resetNext)] } : null,
    keep: { schedule: kept, paydays: [keepNext, nextPaydayFrom(kept, keepNext)] }
  };
}

export {
  extraPaycheckMonths, findLatestPaycheck, irregularPaycheck, mergedPaychecks, PAYCHECK_AVERAGE_COUNT,
  PAYCHECK_MATCH_DAYS, paycheckDepositCandidates, recordPaycheckEntry
};
