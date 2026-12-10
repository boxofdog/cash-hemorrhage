// Reading numbers, percentages, dates and periods out of pasted statement text.

import { toLocalISO } from "../core/dates.js";
import { round2 } from "../core/money.js";

//
// Allowlist parser. Statements contain name, address, employee number, division
// and linked bank details; none of that is extracted, so none of it can be
// persisted by accident. Only the named financial fields below are read, and
// the pasted text itself is never written to disk or logged.

function pfNormalizeText(raw) {
  return String(raw || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[ \t]+/g, " ");
}

// Currency: strips $ and separators, keeps sign, tolerates (1,234.56) negatives.
function pfMoney(v) {
  if (v == null) return null;
  let s = String(v).trim();
  if (!s) return null;
  const paren = /^\(.*\)$/.test(s);
  s = s.replace(/[()]/g, "").replace(/[$,\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = parseFloat(s);
  if (isNaN(n)) return null;
  return round2(paren ? -n : n);
}

function pfPercent(v) {
  if (v == null) return null;
  const s = String(v).replace(/[%\s,]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}

const PF_MONTHS = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12
};

function pfDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();

  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    let y = parseInt(m[3], 10);
    if (y < 100) y += 2000;
    return pfIsoIfValid(y, parseInt(m[1], 10), parseInt(m[2], 10));
  }

  m = s.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const mo = PF_MONTHS[m[1].toLowerCase()];
    if (mo) return pfIsoIfValid(parseInt(m[3], 10), mo, parseInt(m[2], 10));
  }

  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return pfIsoIfValid(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));

  return null;
}

function pfIsoIfValid(y, mo, d) {
  if (!y || !mo || !d || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return toLocalISO(dt);
}

// Finds a labelled amount. Tolerates the value sitting on the same line or the
// next one, arbitrary whitespace, and repeated page headers.
// Real statements put column headers between a label and its value —
// "Your Personal Rate of Return / This Period 2.4%" — and footnote markers
// after it: "Change in Investment Value * 1.07 2.10". The filler allowance
// covers both, while staying narrow enough not to wander into another row.
const PF_FILLER = "(?:\\s|[:.*†‡]|This\\s+Period|Year-to-Date|Period\\s+to\\s+date|Total)*";

function pfFindAmount(text, labels) {
  for (const label of labels) {
    const esc = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const re = new RegExp(esc + PF_FILLER + "\\s*\\$?\\s*(\\(?-?[\\d,]+\\.?\\d*\\)?)", "i");
    const m = text.match(re);
    if (m) {
      const v = pfMoney(m[1]);
      if (v != null) return v;
    }
  }
  return null;
}

function pfFindPercent(text, labels) {
  for (const label of labels) {
    const esc = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const re = new RegExp(esc + PF_FILLER + "\\s*(-?[\\d,]+\\.?\\d*)\\s*%?", "i");
    const m = text.match(re);
    if (m) {
      const v = pfPercent(m[1]);
      if (v != null) return v;
    }
  }
  return null;
}

// "Statement Period 08/01/2026 - 08/31/2026", "August 1, 2026 to August 31, 2026",
// or the two dates on the line following the label.
function pfFindPeriod(text) {
  const dateAlt =
    "(\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}|[A-Za-z]+\\.?\\s+\\d{1,2},?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2})";
  const sep = "\\s*(?:-|–|to|through|thru)\\s*";
  const labels = ["Statement Period", "Statement Dates", "Period Covered", "For the Period", "Reporting Period"];

  for (const label of labels) {
    const re = new RegExp(
      label.replace(/\s+/g, "\\s+") + "\\s*[:.]?\\s*" + dateAlt + sep + dateAlt,
      "i"
    );
    const m = text.match(re);
    if (m) {
      const start = pfDate(m[1]);
      const end = pfDate(m[2]);
      if (start && end) return { start, end };
    }
  }

  // Unlabelled range near the top of the document, as a fallback.
  const bare = new RegExp(dateAlt + sep + dateAlt, "i");
  const m = text.slice(0, 2500).match(bare);
  if (m) {
    const start = pfDate(m[1]);
    const end = pfDate(m[2]);
    if (start && end && start <= end) return { start, end };
  }
  return null;
}

// "2026-08" -> the full calendar month. Used only when the document itself
// carries no period and the user picks the month. For an account that gets
// quarterly statements the month is the quarter's last, and the period is the
// three months ending with it.
function pfPeriodFromMonth(monthKey, cadence = "monthly") {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return null;
  const [y, m] = monthKey.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return null;
  const last = new Date(y, m, 0).getDate();
  const end = `${monthKey}-${String(last).padStart(2, "0")}`;
  if (cadence === "quarterly") return { start: toLocalISO(new Date(y, m - 3, 1)), end };
  return { start: `${monthKey}-01`, end };
}

export {
  PF_MONTHS, pfDate, pfFindAmount, pfFindPercent, pfFindPeriod, pfIsoIfValid, pfMoney,
  pfNormalizeText, pfPercent, pfPeriodFromMonth
};
