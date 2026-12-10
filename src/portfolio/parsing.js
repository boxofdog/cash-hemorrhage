// The universal statement reader: finds each field by its provider's labels,
// then checks the result.

import { toLocalISO } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { PF_TYPES, pfCadence } from "./account-types.js";
import { pfAccountTails, pfSuggestedAccount, resolvePortfolioAccount } from "./accounts.js";
import { detectPortfolioStatement } from "./detection.js";
import { pfSection } from "./providers/fidelity.js";
import {
  PF_AVOID_BEFORE, PF_BASE_LABELS, PF_FIELDS, PF_OUTFLOWS, PF_PROFILES
} from "./providers/profiles.js";
import { pfJumpNote, validatePortfolioSnapshot } from "./snapshots.js";
import {
  PF_MONTHS, pfDate, pfIsoIfValid, pfMoney, pfNormalizeText, pfPercent, pfPeriodFromMonth
} from "./text.js";

// ---- reading figures ----

const PF_DATE_RE = "(?:\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}|[A-Za-z]{3,9}\\.?\\s+\\d{1,2},?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2})";

// What can sit between a label and its value: column headings, footnote marks,
// an "as of" date, and a lone footnote number ("Ending Value 1 $12,000.00").
const PF_WIDE_FILLER =
  "(?:\\s|[:.*†‡]|This\\s+(?:Period|Quarter|Month)|Year-to-Date|Quarter-to-Date|Month-to-Date|YTD|QTD|" +
  "Period\\s+to\\s+date|Total|as\\s+of\\s+" + PF_DATE_RE + "|on\\s+" + PF_DATE_RE + "|\\(\\s*" + PF_DATE_RE + "\\s*\\)|" +
  PF_DATE_RE + ")*";

const PF_FOOTNOTE = "(?:[1-9]\\d?\\s+(?=[$(+-]|\\d{1,3}(?:,\\d{3})+|\\d+\\.\\d{2}))?";

// A sign has to touch its number (or its $). "Deposits - 2,000.00" is an empty
// this-period column followed by the year-to-date one, not minus two thousand.
const PF_MONEY_VALUE = "((?:[+-](?=[$(\\d]))?\\$?\\s*\\(?\\s*(?:[+-](?=[$\\d]))?\\$?\\s*(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?\\s*\\)?)(?![\\d\\/%.,])";

// "-0.85%", "(0.85)%" and "(0.85%)" are all a loss.
const PF_PERCENT_VALUE = "(\\(\\s*\\d{1,3}(?:\\.\\d+)?\\s*(?:\\)\\s*%|%\\s*\\))|[+-]?\\d{1,3}(?:\\.\\d+)?\\s*%)";

// A number reads as money only if it looks like money: a dollar sign, cents,
// or thousands separators. A bare "3" after a label is a footnote or a count,
// and taking it as a balance would be worse than finding nothing.
function pfMoneyLike(raw) {
  const s = String(raw || "");
  // A lone 0 isn't a footnote (they start at 1); it's a figure of nothing.
  return /\$/.test(s) || /\.\d{2}\b/.test(s) || /\d,\d{3}/.test(s) || /^\s*0\s*$/.test(s);
}

function pfParseMoneyToken(raw) {
  let s = String(raw || "").replace(/\s+/g, "");
  let neg = false;
  if (/^[+-]/.test(s)) {
    neg = s[0] === "-";
    s = s.slice(1);
  }
  s = s.replace(/^\$/, "");
  if (/^[+-]/.test(s)) {
    neg = neg !== (s[0] === "-");
    s = s.slice(1);
  }
  const v = pfMoney(s);
  if (v == null) return null;
  return neg ? round2(-v) : v;
}

function pfFindLabeled(text, labels, kind = "money", avoid = null) {
  for (const label of labels || []) {
    const esc = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const value = kind === "percent" ? PF_PERCENT_VALUE : PF_FOOTNOTE + PF_MONEY_VALUE;
    const re = new RegExp("(^|[^A-Za-z])(" + esc + ")" + PF_WIDE_FILLER + value, "gi");
    let m;
    let guard = 0;
    while ((m = re.exec(text)) !== null && guard++ < 50) {
      const at = m.index + m[1].length;
      const lineStart = text.lastIndexOf("\n", at - 1) + 1;
      const before = text.slice(Math.max(lineStart, at - 32), at);
      // A skipped match resumes right after the label, not after the value:
      // the value pattern can swallow the line break that follows it, and the
      // next line's label then has nothing before it to anchor on.
      const skip = () => (re.lastIndex = at + 1);
      if (avoid && avoid.test(before)) {
        skip();
        continue;
      }
      const raw = m[3];
      // Labels across one line and values across the next ("Beginning balance
      // Ending balance" / "$45,102.10 $48,210.55"): the first number below
      // belongs to the first label, whichever label this is. There's no safe
      // way to line columns up from pasted text, so it isn't guessed at.
      const gap = m[0].slice(m[1].length + m[2].length, m[0].lastIndexOf(raw));
      if (gap.includes("\n") && /[A-Za-z]/.test(text.slice(lineStart, at))) {
        const valueAt = m.index + m[0].lastIndexOf(raw);
        const valueLine = text.slice(valueAt, (text.indexOf("\n", valueAt) + 1 || text.length + 1) - 1);
        const figuresOnLine = (valueLine.match(/\$?\(?\d{1,3}(?:,\d{3})*\.\d{2}\)?|\$\d[\d,]*/g) || []).length;
        // Several figures under a line of several labels: which is whose can't
        // be told from pasted text, and a later mention elsewhere is no safer.
        if (figuresOnLine > 1) break;
      }
      // "Rate of Return / Year-to-Date 7.10% / This Period (0.85%)": a value
      // reached by stepping over a year-to-date heading is the year's figure.
      if (/year-to-date|ytd/i.test(gap)) {
        skip();
        continue;
      }
      if (kind === "percent") {
        const neg = /^\s*\(/.test(raw);
        const v = pfPercent(raw.replace(/[()]/g, ""));
        if (v != null) return neg ? -Math.abs(v) : v;
        skip();
        continue;
      }
      if (!pfMoneyLike(raw)) {
        skip();
        continue;
      }
      const v = pfParseMoneyToken(raw);
      if (v != null) return v;
    }
  }
  return null;
}

// Periods the Fidelity reader doesn't need but other statements print:
// "April 1, 2026, through June 30, 2026", "June 1-30, 2026", "April 1 - June 30, 2026".
function pfFindPeriodWide(text) {
  // Every date range the statement prints, labelled ones first. Statements
  // also print year-to-date ranges ("Year-to-date (01/01/2026 - 06/30/2026)"),
  // so a range introduced as year-to-date is never the period, and a range a
  // month or a quarter long wins over a longer one.
  const dateAlt = "(\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}|[A-Za-z]+\\.?\\s+\\d{1,2},?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2})";
  const sep = "\\s*,?\\s*(?:-|to|through|thru)\\s*";
  const ytd = /(?:year[\s-]*to[\s-]*date|ytd|year\s+ending|calendar\s+year|annual)[^\n]{0,24}$/i;
  const strong = [];
  const loose = [];
  const add = (at, a, b, into = loose) => {
    const start = pfDate(String(a).replace(/,$/, ""));
    const end = pfDate(b);
    if (!start || !end || start > end) return;
    const lineStart = text.lastIndexOf("\n", at - 1) + 1;
    if (ytd.test(text.slice(lineStart, at))) return;
    into.push({ start, end, at });
  };
  // Labels that name the statement's own period come first. Anything else —
  // "Fourth quarter 10/01 - 12/31" on an annual statement, a bare range — is
  // taken in the order the statement prints it.
  const labels = ["Statement Period", "Statement Dates", "Period Covered", "For the Period", "Reporting Period", "Statement for the period"];
  labels.forEach((label) => {
    const re = new RegExp(label.replace(/\s+/g, "\\s+") + "\\s*(?:of|from)?\\s*[:.]?\\s*" + dateAlt + sep + dateAlt, "gi");
    let m;
    let guard = 0;
    while ((m = re.exec(text)) !== null && guard++ < 20) add(m.index, m[1], m[2], strong);
  });
  const bare = new RegExp(dateAlt + sep + dateAlt, "gi");
  const head = text.slice(0, 4000);
  let m;
  let guard = 0;
  while ((m = bare.exec(head)) !== null && guard++ < 40) add(m.index, m[1], m[2]);
  strong.sort((a, b) => a.at - b.at);
  loose.sort((a, b) => a.at - b.at);
  const candidates = [...strong, ...loose];
  if (candidates.length) {
    const first = candidates[0];
    // A range from January 1 that ends where a later-starting one does is the
    // year-to-date column beside the period — unless the statement is annual.
    const annual = /\bannual\b|year-end statement/i.test(text.slice(0, 1500));
    // A range labelled as the statement's period is taken as it says.
    const inner = !strong.length && first.start.slice(5) === "01-01" && !annual && candidates.find((c) => c.end === first.end && c.start > first.start);
    const pick = inner || first;
    return { start: pick.start, end: pick.end };
  }

  // "June 1-30, 2026" and "April 1 - June 30, 2026": one year for both ends.
  const month = "(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\\.?";
  m = head.match(new RegExp(month + "\\s+(\\d{1,2})\\s*(?:-|to|through|thru)\\s*(\\d{1,2}),?\\s+(\\d{4})", "i"));
  if (m) {
    const mo = PF_MONTHS[m[1].toLowerCase()];
    const y = parseInt(m[4], 10);
    const start = pfIsoIfValid(y, mo, parseInt(m[2], 10));
    const end = pfIsoIfValid(y, mo, parseInt(m[3], 10));
    if (start && end && start <= end) return { start, end };
  }
  m = head.match(new RegExp(month + "\\s+(\\d{1,2})\\s*(?:-|to|through|thru)\\s*" + month + "\\s+(\\d{1,2}),?\\s+(\\d{4})", "i"));
  if (m) {
    const mo1 = PF_MONTHS[m[1].toLowerCase()];
    const mo2 = PF_MONTHS[m[3].toLowerCase()];
    const y2 = parseInt(m[5], 10);
    const y1 = mo1 > mo2 ? y2 - 1 : y2;
    const start = pfIsoIfValid(y1, mo1, parseInt(m[2], 10));
    const end = pfIsoIfValid(y2, mo2, parseInt(m[4], 10));
    if (start && end && start <= end) return { start, end };
  }
  return null;
}

// A single "as of" date — common on web pages and quarterly statements that
// print only when the period ended.
function pfFindAsOf(text) {
  const re = new RegExp(
    "(quarter\\s+end(?:ed|ing)|period\\s+end(?:ed|ing)|valued?\\s+as\\s+of|balance\\s+as\\s+of|as\\s+of|statement\\s+date)\\s*[:,]?\\s*(" +
      "\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}|[A-Za-z]+\\.?\\s+\\d{1,2},?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2})",
    "i"
  );
  const m = text.match(re);
  if (!m) return null;
  const end = pfDate(m[2]);
  if (!end) return null;
  return { end, quarter: /quarter/i.test(m[1]) };
}

// The period a statement ending on `end` covers, when only the end is known.
function pfPeriodEndingOn(end, cadence) {
  if (!end) return null;
  const [y, m] = end.split("-").map(Number);
  const back = cadence === "quarterly" ? 2 : 0;
  const d = new Date(y, m - 1 - back, 1);
  return { start: toLocalISO(d), end };
}

// Stocks / bonds / cash, read only when all three are there and add up. A
// statement's asset classes that don't fold into those three are left out
// rather than forced into one.
function pfFindAllocation(text) {
  const accept = (s, b, o) =>
    s != null && b != null && o != null && s + b + o >= 98 && s + b + o <= 102
      ? { stocks_pct: s, bonds_pct: b, short_term_other_pct: o }
      : null;
  const hdr = text.match(
    /Stocks\s+Bonds\s+Short-?Term\s*\/?\s*Other[\s\S]{0,120}?(\d{1,3}(?:\.\d+)?)\s*%?\s+(\d{1,3}(?:\.\d+)?)\s*%?\s+(\d{1,3}(?:\.\d+)?)\s*%?/i
  );
  if (hdr) {
    const got = accept(pfPercent(hdr[1]), pfPercent(hdr[2]), pfPercent(hdr[3]));
    if (got) return got;
  }
  const sec = pfSection(text, ["Asset Allocation", "Asset Mix", "Asset Composition", "Investment Mix", "Asset Class"], []).slice(0, 1200);
  if (!sec) return null;
  const pick = (re) => {
    const m = sec.match(re);
    return m ? pfPercent(m[1]) : null;
  };
  return accept(
    pick(/\b(?:stocks?|equit(?:y|ies))\b[^%\n]{0,40}?(\d{1,3}(?:\.\d+)?)\s*%/i),
    pick(/\b(?:bonds?|fixed income)\b[^%\n]{0,40}?(\d{1,3}(?:\.\d+)?)\s*%/i),
    pick(/\b(?:short-term reserves|short-term\s*\/\s*other|short-term|cash(?:\s+(?:and|&)\s+cash\s+(?:investments|equivalents))?|money market)\b[^%\n]{0,40}?(\d{1,3}(?:\.\d+)?)\s*%/i)
  );
}

// A long dash (— or –) standing alone right after a figure's label is an empty
// column — nothing this period — and reads as 0, so the year-to-date figure
// beside it isn't taken instead. Only long dashes, only after a word: a hyphen
// can be a minus sign ("- $1,234.56"), and a dash between dates is a range.
// Runs on the raw text, before long dashes become hyphens.
function pfNilDashes(raw) {
  return String(raw || "").replace(/([A-Za-z:)])([ \t\u00a0]+)[\u2013\u2014](?=[ \t\u00a0]+[$(\d]|[ \t\u00a0]*(?:\r?\n|$))/g, "$1$2 0 ");
}

function pfParseGeneric(text, profile, monthHint, cadence, figures = null) {
  const warnings = [];
  let period = pfFindPeriodWide(text);
  let periodFrom = period ? "statement" : null;
  if (!period) {
    const asOf = pfFindAsOf(text);
    if (asOf) {
      const span = asOf.quarter ? "quarterly" : cadence;
      period = pfPeriodEndingOn(asOf.end, span);
      periodFrom = "as-of";
      warnings.push(
        `The statement shows only its end date, so it's taken as covering the ${span === "quarterly" ? "quarter" : "month"} up to ${asOf.end}.`
      );
    }
  }
  if (!period) {
    period = pfPeriodFromMonth(monthHint, cadence);
    if (period) {
      periodFrom = "month";
      warnings.push("Statement period taken from the month you selected.");
    }
  }
  // Only the figures read this copy: long dashes standing for "none" are
  // zeros in it (see pfNilDashes). The period above is read from the original.
  figures = figures || text;
  const snapshot = {
    account_id: null,
    statement_start: period ? period.start : null,
    statement_end: period ? period.end : null
  };
  PF_FIELDS.forEach((f) => {
    const labels = [...new Set([...((profile.labels || {})[f.key] || []), ...(PF_BASE_LABELS[f.key] || [])])];
    const v = pfFindLabeled(figures, labels, f.kind, PF_AVOID_BEFORE[f.key] || null);
    if (v == null) return;
    // Money out is printed every which way — "-100.00", "(100.00)", "100.00"
    // under a Withdrawals heading. The label already says which direction it
    // went, so it's stored as the amount, and every statement reads alike.
    snapshot[f.key] = PF_OUTFLOWS.has(f.key) ? Math.abs(v) : v;
  });
  const allocation = pfFindAllocation(text);
  if (allocation) snapshot.allocation = allocation;
  // Holdings are only read for statements whose layout has been checked
  // against real ones. A wrong list of holdings is worse than none.
  return { snapshot, warnings, periodFrom };
}

// The whole read: which statement, which account, what it says, and whether
// it can be saved as is or needs a look first.
function parsePortfolioStatement(rawText, monthHint, { accounts = [], snapshots = [] } = {}) {
  const text = pfNormalizeText(rawText);
  const detected = detectPortfolioStatement(text);
  const profile = PF_PROFILES[detected.profileId] || PF_PROFILES.generic;
  const resolved = resolvePortfolioAccount(detected, accounts, text);
  const cadence = resolved.account ? pfCadence(resolved.account) : "monthly";

  const parsed = profile.legacy
    ? profile.legacy(rawText, monthHint)
    : pfParseGeneric(text, profile, monthHint, cadence, pfNormalizeText(pfNilDashes(rawText)));
  const snapshot = parsed.snapshot;
  // Fidelity's HSA reader falls back to a bare "Account Value", which also sits
  // inside "Beginning Account Value" — so a paste missing its ending line had
  // its beginning balance saved as the ending one. When the ending value
  // can't be found anywhere but a beginning line, it isn't known, and the
  // review asks for it.
  if (detected.profileId === "fidelity_hsa" && typeof snapshot.ending_value === "number") {
    const guarded = pfFindLabeled(text, ["Ending Account Value", "Ending Value", "Ending Balance", "Account Value"], "money", PF_AVOID_BEFORE.ending_value);
    if (guarded == null) snapshot.ending_value = null;
  }
  // Set in place so the key keeps its position — a stored snapshot is compared
  // with a fresh read of the same statement.
  snapshot.account_id = resolved.account ? resolved.account.id : null;

  // Nothing statement-shaped at all: no period, no ending value, and hardly any
  // of the figures a statement carries. Not worth a review form.
  const found = PF_FIELDS.filter((f) => snapshot[f.key] != null).length;
  if (!profile.legacy && snapshot.ending_value == null && !pfFindPeriodWide(text) && !pfFindAsOf(text) && found < 2) {
    return {
      ok: false,
      autoSave: false,
      detected,
      snapshot: null,
      warnings: [],
      missing: ["a recognizable investment or retirement statement"],
      review: []
    };
  }

  const type = detected.type;
  const check = validatePortfolioSnapshot(snapshot, profile.legacy ? type : null);
  const review = [...detected.reasons];
  const who = resolved.account ? resolved.account.label : null;
  const suggested = pfSuggestedAccount(detected, snapshot.statement_start ? { start: snapshot.statement_start, end: snapshot.statement_end } : null);
  if (resolved.reason === "none") {
    review.push(
      (accounts || []).length
        ? `This reads as ${suggested.label}, and none of your investment accounts matches — choose one, or add it.`
        : "Add the account this statement belongs to."
    );
  } else if (resolved.reason === "several") {
    review.push("More than one of your accounts could be this one — choose which.");
  } else if (resolved.reason === "number") {
    review.push(`The account number on this statement doesn't end in ${resolved.account.account_hint}, the digits saved for ${who}.`);
  } else if (resolved.reason === "type") {
    review.push(`This statement reads as ${PF_TYPES[type] || "a different kind of account"}, but ${who} is set up as ${PF_TYPES[resolved.account.type] || "another kind"}.`);
  } else if (resolved.reason === "provider" && who) {
    review.push(`Filed under ${who} as the only account it could be.`);
  } else if (resolved.reason === "matched by account number only") {
    review.push(`Matched to ${who} by its account number only.`);
  }
  if (!check.ok) review.push(`Couldn't find: ${check.missing.join(", ")}.`);
  // Fidelity's HSA detail view never prints a period, so it has always taken
  // the month picked; anything else that has none gets a look at the dates.
  if (parsed.periodFrom === "month") review.push("The statement shows no dates, so check the period below.");
  if (pfAccountTails(text).length > 1) {
    review.push(
      "This seems to cover more than one account (it shows several account numbers). The figures below may be combined totals."
    );
  }
  const jump = pfJumpNote(snapshot, snapshots, resolved.account);
  if (jump) review.push(jump);

  return {
    ok: true,
    autoSave: detected.confidence === "high" && resolved.confident && check.ok && review.length === 0,
    detected,
    profileId: detected.profileId,
    type,
    account: resolved.account,
    candidates: resolved.candidates,
    suggested,
    snapshot,
    warnings: parsed.warnings || [],
    missing: check.missing,
    review
  };
}

export {
  parsePortfolioStatement, pfFindAllocation, pfFindAsOf, pfFindLabeled, pfFindPeriodWide,
  pfNilDashes, pfParseGeneric, pfParseMoneyToken, pfPeriodEndingOn
};
