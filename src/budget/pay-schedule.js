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

// The next payday strictly after fromDateStr, derived from an anchor payday and
// a cadence. Deterministic, so the date half of a pay period never needs typing.
function nextPaydayFrom(schedule, fromDateStr) {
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

// The payday on or before a date — i.e. when the current period began.
function currentPeriodStart(schedule, onDateStr) {
  const next = nextPaydayFrom(schedule, onDateStr);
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

// The start a saved pay period should have. A stale start is put right: one
// saved before starts were derived from the schedule (the day the paycheck was
// entered), or one from older date arithmetic. It becomes the schedule's start,
// but only when the saved period is the schedule's current one: it ends on the
// schedule's next payday, and its start isn't a payday itself. Everything else
// is left as you entered it:
// - a period that has ended, or ends today: on payday the schedule's start is
//   the next period's, and ending this one is for Enter Paycheck or the next
//   load (taking it here would empty the period, its leftover with it);
// - a period whose next payday isn't the schedule's: you typed a later one
//   (paid the Monday after a weekend payday, a skipped check), or entered it
//   early, or changed your schedule since. It runs until your next paycheck;
// - a start that is a payday: a later payday inside the period was skipped on
//   purpose, and splitting the period there would lose its leftover;
// - a move back into another period: `otherPeriods` are the [start, end) of
//   periods on record (paychecks and sweeps). A stale start sits just after
//   its own payday, with no other period in between; moving back into one
//   (after a schedule was set or changed) would count its days twice.
// Moving a start never changes your records; it only decides which days the
// dashboard counts as this period's.
function repairedPeriodStart(schedule, savedStart, nextPaydayStr, todayStr, otherPeriods = []) {
  const trueStart = schedule ? currentPeriodStart(schedule, todayStr) : null;
  if (!trueStart || trueStart === savedStart || trueStart > todayStr) return savedStart;
  if (nextPaydayStr && nextPaydayFrom(schedule, todayStr) !== nextPaydayStr) return savedStart;
  if (savedStart && nextPaydayFrom(schedule, addDays(savedStart, -1)) === savedStart) return savedStart;
  const inTheWay = ([from, to]) => from < savedStart && (to ? to > trueStart : from >= trueStart);
  if (savedStart && trueStart < savedStart && (otherPeriods || []).some(inTheWay)) return savedStart;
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
function validateNextPayday(nextPaydayStr, todayStr = todayLocal()) {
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
  if (diff > 35) {
    return `That payday (${normalized}) is ${diff} days away. A pay period over 35 days is almost certainly a typo — check the year and month.`;
  }
  return null;
}

export {
  currentPeriodStart, dayOrdinal, detectPaySchedule, nextPaydayFrom, PAY_CADENCES, payCadenceLabel,
  paydaysBetween, repairedPeriodStart, resolvePaySchedule, semimonthlyDays, semimonthlyPaydaysAround,
  validateNextPayday
};
