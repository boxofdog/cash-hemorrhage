// Dates as local "YYYY-MM-DD" strings: today, adding days, the gap between two
// dates, a due day in a given month, and month names.

function monthNameFromKey(key) {
  const names = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const [y, m] = String(key).split("-").map(Number);
  return `${names[m - 1]} ${y}`;
}

// Normalizes M/D/YYYY, MM/DD/YYYY, or YYYY-MM-DD into YYYY-MM-DD so date
// string comparisons work consistently throughout the plugin.
function normalizeDate(dateStr) {
  if (!dateStr) return dateStr;
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const m = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const [, mo, d, y] = m;
    return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  return trimmed;
}

function monthLabel(monthKey) {
  if (!monthKey) return "";
  const names = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const [y, m] = monthKey.split("-");
  return `${names[parseInt(m, 10) - 1]} ${y}`;
}

// "Sep 22, 2026". Built by hand rather than toLocaleDateString, whose output
// depends on the machine's locale settings.
function formatChartDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!m) return String(iso || "");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

// "Oct 6" this year, "Oct 6, 2027" any other, for lines of small text where the
// year is noise.
function formatShortDate(iso) {
  const full = formatChartDate(iso);
  const year = todayLocal().slice(0, 4);
  return full.endsWith(`, ${year}`) ? full.slice(0, -(year.length + 2)) : full;
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  d.setDate(d.getDate() + Math.round(days));
  return toLocalISO(d);
}

// What "due on the 31st" means in a month that doesn't have one. A bill due on
// the 29th, 30th or 31st lands on the last day of any shorter month; without
// this the strict day match never fires and the obligation silently disappears
// from the budget for February, April, June, September and November.
function dueDayInMonth(dayOfMonth, year, monthIndex) {
  // Day 0 of the following month is the last day of this one.
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  return Math.min(dayOfMonth, lastDay);
}

function getDueDateInRange(dayOfMonth, todayStr, nextPaydayStr) {
  if (!dayOfMonth) return null;
  // Parse as LOCAL midnight. `new Date("2026-09-01")` is parsed as UTC, which
  // west of UTC is 17:00 on August 31 local. getDate() then reads local, so both
  // ends of the window sat seven hours early and the LAST day of the period was
  // never tested — a bill due on the day before payday silently dropped out of
  // the budget. It also put getMonth() in the previous month at the boundary,
  // which would give the clamp below the wrong month length.
  const cur = new Date(`${todayStr}T00:00:00`);
  const end = new Date(`${nextPaydayStr}T00:00:00`);
  if (isNaN(cur.getTime()) || isNaN(end.getTime())) return null;
  while (cur < end) {
    if (cur.getDate() === dueDayInMonth(dayOfMonth, cur.getFullYear(), cur.getMonth())) {
      return toLocalISO(cur);
    }
    cur.setDate(cur.getDate() + 1);
  }
  return null;
}

function nextDueDateOnOrAfter(dayOfMonth, fromDateStr) {
  if (!dayOfMonth) return null;
  const cur = new Date(`${fromDateStr}T00:00:00`);
  if (isNaN(cur.getTime())) return null;
  // Clamping guarantees a hit within 31 days; 62 leaves margin without ever
  // running long enough to matter.
  for (let i = 0; i < 62; i++) {
    if (cur.getDate() === dueDayInMonth(dayOfMonth, cur.getFullYear(), cur.getMonth())) {
      return toLocalISO(cur);
    }
    cur.setDate(cur.getDate() + 1);
  }
  return null;
}

// All dates in this plugin are LOCAL calendar dates (YYYY-MM-DD). Using
// toISOString() converts to UTC first, so west of UTC an evening becomes
// tomorrow's date, and east of UTC a parsed local midnight becomes yesterday.
// Both matter here because due dates and pay periods are compared as strings.
function toLocalISO(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// A real calendar date in YYYY-MM-DD. The pattern alone isn't enough: Date
// silently rolls 2026-02-31 forward to March 3, so the round-trip is what
// actually rejects it.
function isISODateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const d = new Date(`${value}T00:00:00`);
  return !isNaN(d.getTime()) && toLocalISO(d) === value;
}

function todayLocal() {
  return toLocalISO(new Date());
}

function daysBetween(fromStr, toStr) {
  const from = new Date(`${fromStr}T00:00:00`);
  const to = new Date(`${toStr}T00:00:00`);
  return Math.round((to - from) / 86400000);
}

export {
  addDays, daysBetween, dueDayInMonth, formatChartDate, formatShortDate, getDueDateInRange,
  isISODateString, monthLabel, monthNameFromKey, nextDueDateOnOrAfter, normalizeDate, todayLocal,
  toLocalISO
};
