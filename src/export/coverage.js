// How much of each month the transaction file actually covers, so an export
// can say when a month is partial.

import { daysBetween, formatShortDate, isISODateString, todayLocal } from "../core/dates.js";

//
// Everything the dashboard knows, in one place, for pasting into a note or
// handing to someone: cash, credit, goals, debts, bills, subscriptions, the
// irregular necessities, investments and the monthly cash flow they add up to.
// Each figure comes from the same function the dashboard uses for it, so the
// export never disagrees with the screen.

// The spending a necessity's monthly rate is measured over.
const NECESSITY_WINDOW_DAYS = 90;

// How many of each pay or payment cadence land in a month: 52 weeks and 26
// biweekly paychecks a year, spread over 12 months.
const PER_MONTH = { weekly: 52 / 12, biweekly: 26 / 12, semimonthly: 2, monthly: 1 };

// A balance older than this is called out as stale.
const STALE_BALANCE_DAYS = 7;

// The first and last dated rows of the ledger, for saying which months are only
// part of a month.
function ledgerCoverage(transactions, todayStr = todayLocal()) {
  let first = null;
  let last = null;
  (transactions || []).forEach((t) => {
    if (!t || !isISODateString(t.date)) return;
    if (!first || t.date < first) first = t.date;
    if (!last || t.date > last) last = t.date;
  });
  return { first, last, todayStr };
}

// What part of a month the ledger covers, or null when it covers all of it. A
// month the data starts partway through is partial, and so is this month. A past
// month whose last row falls before its end isn't: nothing was spent, or it was
// complete.
function monthCoverage(monthKey, cov) {
  if (!cov || !cov.first || !/^\d{4}-\d{2}$/.test(monthKey)) return null;
  const [y, mo] = monthKey.split("-").map(Number);
  const start = `${monthKey}-01`;
  const lastDay = new Date(y, mo, 0).getDate();
  const end = `${monthKey}-${String(lastDay).padStart(2, "0")}`;
  const from = cov.first > start && cov.first <= end ? cov.first : start;
  let to = end;
  if (cov.todayStr >= start && cov.todayStr <= end) to = cov.last && cov.last >= start && cov.last < cov.todayStr ? cov.last : cov.todayStr;
  if (from === start && to === end) return null;
  return { from, to, days: daysBetween(from, to) + 1, of: lastDay, startsLate: from !== start, endsEarly: to !== end };
}

function monthCoverageNote(c) {
  if (!c) return "";
  const when = c.startsLate && c.endsEarly ? `${formatShortDate(c.from)} to ${formatShortDate(c.to)}` : c.startsLate ? `data starts ${formatShortDate(c.from)}` : `through ${formatShortDate(c.to)}`;
  return `${when}, ${c.days} of ${c.of} days`;
}

export {
  ledgerCoverage, monthCoverage, monthCoverageNote, NECESSITY_WINDOW_DAYS, PER_MONTH,
  STALE_BALANCE_DAYS
};
