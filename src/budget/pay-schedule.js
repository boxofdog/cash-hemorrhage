// Paydays: the cadence, the next payday, where the current period starts.

import { addDays, daysBetween, dueDayInMonth, normalizeDate, todayLocal, toLocalISO } from "../core/dates.js";

const PAY_CADENCES = {
  weekly: { label: "Weekly", days: 7 },
  biweekly: { label: "Every 2 weeks", days: 14 },
  semimonthly: { label: "Twice a month", days: null },
  monthly: { label: "Monthly", days: null }
};

// The actual paydays falling in (fromDateStr, toDateStr]. Counting real dates
// matters: a goal due in 21 days is funded by however many paychecks actually
// land in that window, not by 21 divided by some period length.
function paydaysBetween(schedule, fromDateStr, toDateStr) {
  if (!schedule || !schedule.anchor_date || !toDateStr) return null;
  const out = [];
  let cursor = fromDateStr;
  for (let i = 0; i < 400; i++) {
    const next = nextPaydayFrom(schedule, cursor);
    if (!next || next > toDateStr) break;
    // Defensive: if the date doesn't move forward, the schedule can't be walked
    // and looping would just repeat the same day up to the guard limit.
    if (next <= cursor) break;
    out.push(next);
    cursor = next;
  }
  return out;
}

// A twice-a-month schedule's two paydays. A schedule saved before this was a
// setting has none, and those were always the 1st and 15th.
function semimonthlyDays(schedule) {
  const raw = schedule && Array.isArray(schedule.days) ? schedule.days : [];
  const days = [...new Set(raw.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 31))].sort((a, b) => a - b);
  return days.length === 2 ? days : [1, 15];
}

// Every payday of a twice-a-month schedule in the months around a date, oldest
// first. A day a short month doesn't have is that month's last day, as a
// monthly payday on the 31st is.
function semimonthlyPaydaysAround(schedule, dateStr) {
  const [y, m] = dateStr.split("-").map(Number);
  const days = semimonthlyDays(schedule);
  const out = [];
  for (let off = -1; off <= 2; off++) {
    const first = new Date(y, m - 1 + off, 1);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    days.forEach((d) => out.push(toLocalISO(new Date(first.getFullYear(), first.getMonth(), Math.min(d, last)))));
  }
  return [...new Set(out)].sort();
}

function dayOrdinal(n) {
  const v = n % 100;
  return `${n}${["th", "st", "nd", "rd"][(v - 20) % 10] || ["th", "st", "nd", "rd"][v] || "th"}`;
}

// "every 2 weeks", or "twice a month (10th & 25th)" for a twice-a-month schedule.
function payCadenceLabel(schedule) {
  const spec = schedule && PAY_CADENCES[schedule.cadence];
  if (!spec) return "";
  if (schedule.cadence === "semimonthly") {
    const [a, b] = semimonthlyDays(schedule);
    return `twice a month (${dayOrdinal(a)} & ${dayOrdinal(b)})`;
  }
  return spec.label.toLowerCase();
}

// The schedule's own next payday strictly after fromDateStr, from its anchor
// and cadence, before any one-off move (see movedPaydays).
function baseNextPayday(schedule, fromDateStr) {
  if (!schedule || !schedule.anchor_date || !schedule.cadence) return null;
  const spec = PAY_CADENCES[schedule.cadence];
  if (!spec) return null;

  const from = new Date(`${fromDateStr}T00:00:00`);
  const cursor = new Date(`${schedule.anchor_date}T00:00:00`);
  if (isNaN(cursor.getTime()) || isNaN(from.getTime())) return null;

  let guard = 0;

  if (spec.days) {
    // Fixed-day cadences are CALENDAR schedules, not elapsed-hour schedules.
    // Convert both local dates to UTC day ordinals before doing the division so
    // crossing a DST boundary cannot make a 14-day interval look like
    // 13 days + 23 hours or 14 days + 1 hour.
    const msPerDay = 86400000;
    const step = spec.days;
    const calendarDay = (d) =>
      Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / msPerDay);
    const diffDays = calendarDay(from) - calendarDay(cursor);
    const periods = Math.floor(diffDays / step) + 1;

    cursor.setDate(cursor.getDate() + periods * step);

    // Guarantee strictly-after even if an unusual local-time transition makes
    // Date comparison behave unexpectedly. setDate() advances calendar days.
    while (cursor <= from) cursor.setDate(cursor.getDate() + step);
    return toLocalISO(cursor);
  }

  if (schedule.cadence === "semimonthly") {
    return semimonthlyPaydaysAround(schedule, fromDateStr).find((d) => d > fromDateStr) || null;
  }

  // monthly: same day-of-month as the anchor
  const day = cursor.getDate();
  const d = new Date(from);
  d.setDate(1);
  for (let i = 0; i < 24; i++) {
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const candidate = new Date(d.getFullYear(), d.getMonth(), Math.min(day, lastDay));
    if (candidate > from) return toLocalISO(candidate);
    d.setMonth(d.getMonth() + 1);
  }
  return null;
}

// The schedule moved to a paycheck that came on payDate, so paydays count from
// that day. Twice a month, the payday it came early for moves to that day of
// the month and the other stays.
function resetPaySchedule(schedule, payDate) {
  if (!schedule || !PAY_CADENCES[schedule.cadence] || !payDate) return null;
  const out = { cadence: schedule.cadence, anchor_date: payDate };
  if (schedule.cadence !== "semimonthly") return out;
  const upcoming = nextPaydayFrom(schedule, payDate);
  if (!upcoming) return null;
  const [y, m, d] = upcoming.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  const days = semimonthlyDays(schedule);
  const i = days.findIndex((x) => Math.min(x, last) === d);
  if (i < 0) return null;
  const moved = days.slice();
  moved[i] = Number(payDate.slice(8, 10));
  if (moved[0] === moved[1]) return null;
  out.days = moved.sort((a, b) => a - b);
  return out;
}

// The schedule's own payday on or before a date, before any one-off move.
function baseCurrentStart(schedule, onDateStr) {
  const next = baseNextPayday(schedule, onDateStr);
  if (!next) return null;
  const spec = PAY_CADENCES[schedule.cadence];
  if (spec && spec.days) return addDays(next, -spec.days);
  const d = new Date(`${next}T00:00:00`);
  if (schedule.cadence === "semimonthly") {
    const past = semimonthlyPaydaysAround(schedule, onDateStr).filter((x) => x <= onDateStr);
    return past.length ? past[past.length - 1] : null;
  }
  // Monthly: the anchor's day in the month before the next payday, held to
  // that month's last day, the way nextPaydayFrom finds paydays going forward
  // (paid on the 31st means Feb 28, Apr 30). Stepping back with setMonth(-1)
  // can't do that: from May 31 it reaches "April 31", which is May 1.
  const anchorDay = new Date(`${schedule.anchor_date}T00:00:00`).getDate();
  const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  prev.setDate(dueDayInMonth(anchorDay, prev.getFullYear(), prev.getMonth()));
  return toLocalISO(prev);
}

// Paydays paid on another day, once, with the schedule kept: { "2026-12-14":
// "2026-12-10" } is the Dec 14 payday, paid Dec 10. Only a move onto a payday
// the schedule has, to a day after the payday before it (as paid, if that one
// moved too), counts, so the paydays stay in order whatever the schedule is
// changed to. Checked once per schedule: the dates are asked for in loops.
// The last check is kept, keyed by everything it depends on.
let movedSig = null;
let movedOut = null;
function movedPaydays(schedule) {
  const raw = schedule && schedule.moved;
  if (!raw || typeof raw !== "object") return null;
  const keys = Object.keys(raw).sort();
  const sig = [schedule.cadence, schedule.anchor_date, String(schedule.days), ...keys.map((k) => `${k}>${raw[k]}`)].join("|");
  if (sig === movedSig) return movedOut;
  const out = {};
  let any = false;
  keys.forEach((from) => {
    const to = raw[from];
    if (!isISODate(from) || !isISODate(to) || !(to < from)) return;
    if (baseCurrentStart(schedule, from) !== from) return;
    const prev = baseCurrentStart(schedule, addDays(from, -1));
    const before = prev && out[prev] ? out[prev] : prev;
    if (before && !(to > before)) return;
    out[from] = to;
    any = true;
  });
  movedSig = sig;
  movedOut = any ? out : null;
  return movedOut;
}

function isISODate(v) {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

// The next payday strictly after fromDateStr. Deterministic, so the date half
// of a pay period never needs typing. A payday paid early is on the day it
// was paid.
function nextPaydayFrom(schedule, fromDateStr) {
  let next = baseNextPayday(schedule, fromDateStr);
  const moved = movedPaydays(schedule);
  if (!moved) return next;
  for (let i = 0; next && i < 24; i++) {
    const to = moved[next];
    if (!to) return next;
    if (to > fromDateStr) return to;
    next = baseNextPayday(schedule, next);
  }
  return next;
}

// The payday on or before a date — i.e. when the current period began.
function currentPeriodStart(schedule, onDateStr) {
  const base = baseCurrentStart(schedule, onDateStr);
  const moved = base && movedPaydays(schedule);
  if (!moved) return base;
  // From the schedule's own payday (or the day it was paid, if earlier), on
  // through any paid early since: a later payday can have been paid by now.
  let start = moved[base] || base;
  for (let i = 0; i < 24; i++) {
    const next = nextPaydayFrom(schedule, start);
    if (!next || next > onDateStr) return start;
    start = next;
  }
  return start;
}

// The start a saved pay period should have: the schedule's, when that differs
// from the saved one, has already come, and still falls inside the saved
// period. On payday itself the schedule's start is the next period's, and
// taking it would empty the period that's ending (its allowance and its sweep
// with it): ending it is for Enter Paycheck or the next load. A start saved
// before it was derived from the schedule, or by older date arithmetic, is put
// right this way.
function repairedPeriodStart(schedule, savedStart, nextPaydayStr, todayStr) {
  const trueStart = schedule ? currentPeriodStart(schedule, todayStr) : null;
  if (!trueStart || trueStart === savedStart || trueStart > todayStr) return savedStart;
  if (nextPaydayStr && trueStart >= nextPaydayStr) return savedStart;
  return trueStart;
}

// Guesses a schedule from paycheck-categorized deposits, so the setting can be
// filled in with one click instead of by hand.
// The schedule to use: the saved setting when it's complete, otherwise one
// inferred from paycheck history. Falling back to detection means goal pacing
// is right even before the setting has been filled in.
function resolvePaySchedule(settings, transactions) {
  const saved = settings && settings.paySchedule;
  if (saved && saved.cadence && saved.anchor_date) return saved;
  const detected = detectPaySchedule(transactions || []);
  if (detected) return Object.assign({ cadence: detected.cadence, anchor_date: detected.anchor_date, inferred: true }, detected.days ? { days: detected.days } : {});
  return null;
}

function detectPaySchedule(transactions) {
  const pays = transactions
    .filter((t) => t.amount > 0 && (t.resolved_category || "") === "Paycheck" && t.date)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  if (pays.length < 2) return null;

  const gaps = [];
  for (let i = 1; i < pays.length; i++) {
    const g = daysBetween(pays[i - 1].date, pays[i].date);
    if (g > 0) gaps.push(g);
  }
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];

  let cadence = null;
  let days = null;
  if (median >= 6 && median <= 8) {
    cadence = "weekly";
  } else if (median >= 13 && median <= 18) {
    // Biweekly and semimonthly overlap on gap length alone, so distinguish them
    // by shape instead: biweekly is always exactly 14 days and drifts across
    // the month, while semimonthly alternates (14 / 16-17) and keeps landing on
    // the same two days of the month.
    const allExactly14 = gaps.every((g) => g === 14);
    const daysOfMonth = new Set(pays.map((p) => Number(p.date.slice(8, 10))));
    if (allExactly14) cadence = "biweekly";
    else if (daysOfMonth.size <= 2) {
      cadence = "semimonthly";
      // The two days they keep landing on, so a 10th and 25th payday isn't
      // read as the 1st and 15th.
      if (daysOfMonth.size === 2) days = [...daysOfMonth].sort((a, b) => a - b);
    } else cadence = "biweekly";
  } else if (median >= 26 && median <= 34) {
    cadence = "monthly";
  }
  if (!cadence) return null;

  return {
    cadence,
    anchor_date: pays[pays.length - 1].date,
    sampleSize: pays.length,
    medianGap: median,
    days
  };
}

// Returns an error message string, or null if the date is usable.
// maxDays is longer for your schedule's own payday: with a payday paid early,
// a monthly period can run past 35 days.
function validateNextPayday(nextPaydayStr, todayStr = todayLocal(), maxDays = 35) {
  if (!nextPaydayStr || !nextPaydayStr.trim()) {
    return "Pick your next expected payday.";
  }
  const normalized = normalizeDate(nextPaydayStr.trim());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return `"${nextPaydayStr}" isn't a valid date.`;
  }
  const parsed = new Date(`${normalized}T00:00:00`);
  if (isNaN(parsed.getTime())) {
    return `"${nextPaydayStr}" isn't a real calendar date.`;
  }
  // JS silently rolls invalid days over (Feb 30 -> Mar 2), so verify the parsed
  // date still matches what was typed before trusting it.
  const [y, m, d] = normalized.split("-").map(Number);
  if (parsed.getFullYear() !== y || parsed.getMonth() + 1 !== m || parsed.getDate() !== d) {
    return `"${nextPaydayStr}" isn't a real calendar date — check the day of the month.`;
  }
  const diff = daysBetween(todayStr, normalized);
  if (diff < 0) {
    return `That payday (${normalized}) is in the past. Enter your NEXT payday, not the last one.`;
  }
  if (diff > maxDays) {
    return `That payday (${normalized}) is ${diff} days away. A pay period over 35 days is almost certainly a typo — check the year and month.`;
  }
  return null;
}

export {
  currentPeriodStart, dayOrdinal, detectPaySchedule, movedPaydays, nextPaydayFrom, PAY_CADENCES, payCadenceLabel,
  paydaysBetween, repairedPeriodStart, resetPaySchedule, resolvePaySchedule, semimonthlyDays,
  semimonthlyPaydaysAround, validateNextPayday
};
