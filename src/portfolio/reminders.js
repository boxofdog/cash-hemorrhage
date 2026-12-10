// When a statement is due, by each account's cadence.

import { monthNameFromKey, todayLocal } from "../core/dates.js";
import { pfCadence } from "./account-types.js";

// Day of the month from which a missing prior-month statement is worth nagging
// about — statements are not all published on the 1st.
const PORTFOLIO_REMINDER_DAY = 7;

function portfolioMonthKey(dateStr) {
  return dateStr ? dateStr.slice(0, 7) : null;
}

function previousMonthKey(todayStr) {
  const [y, m] = todayStr.split("-").map(Number);
  const d = new Date(y, m - 1, 1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// The last month of the most recent quarter that has fully ended.
function lastQuarterEndKey(todayStr) {
  const [y, m] = todayStr.split("-").map(Number);
  const qm = Math.floor((m - 1) / 3) * 3;
  return qm === 0 ? `${y - 1}-12` : `${y}-${String(qm).padStart(2, "0")}`;
}

function nextMonthKey(key) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// "August 2026", or "Q2 2026" for a quarterly account.
function pfPeriodName(monthKey, cadence) {
  if (cadence === "quarterly") {
    const [y, m] = String(monthKey).split("-").map(Number);
    return `Q${Math.ceil(m / 3)} ${y}`;
  }
  return monthNameFromKey(monthKey);
}

// Authoritative on stored snapshot coverage alone — never on whether an import
// was attempted, acknowledged, or a file was seen.
//
// Monthly accounts: last month's statement, from the reminder day on (as it
// always was). Quarterly: the last finished quarter's, from the reminder day of
// the month after it ends, and until one is imported — a quarterly statement
// can take weeks to publish. "Don't remind me" never does.
function portfolioReminders(snapshots, accounts, todayStr = todayLocal(), reminderDay = PORTFOLIO_REMINDER_DAY) {
  const dayOfMonth = parseInt(todayStr.slice(8, 10), 10);
  const monthNow = todayStr.slice(0, 7);
  const snaps = snapshots || [];
  const out = [];
  (accounts || []).filter((a) => a && a.id).forEach((a) => {
    const cadence = pfCadence(a);
    if (cadence === "none") return;
    if (cadence === "quarterly") {
      const q = lastQuarterEndKey(todayStr);
      if (nextMonthKey(q) === monthNow && dayOfMonth < reminderDay) return;
      const covered = snaps.some((s) => s.account_id === a.id && (portfolioMonthKey(s.statement_end) || "") >= q);
      if (!covered) out.push({ account: a, monthKey: q, cadence });
      return;
    }
    if (dayOfMonth < reminderDay) return;
    const wanted = previousMonthKey(todayStr);
    if (!snaps.some((s) => s.account_id === a.id && portfolioMonthKey(s.statement_end) === wanted)) {
      out.push({ account: a, monthKey: wanted, cadence });
    }
  });
  return out;
}

function portfolioReminderText(r) {
  return `${pfPeriodName(r.monthKey, r.cadence)} ${r.account.label} statement hasn't been imported.`;
}

export {
  lastQuarterEndKey, pfPeriodName, portfolioMonthKey, portfolioReminders, portfolioReminderText,
  previousMonthKey
};
