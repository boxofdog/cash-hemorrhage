// Saved statement snapshots: building one from the form, where it goes in the
// history, and flagging a jump that's probably a typo.

import { normalizeDate } from "../core/dates.js";
import { parseMoneyInput, round2 } from "../core/money.js";
import { PF_FIELDS, PF_OUTFLOWS } from "./providers/profiles.js";
import { portfolioMonthKey } from "./reminders.js";

function validatePortfolioSnapshot(snapshot, type) {
  const missing = [];
  if (!snapshot || !snapshot.statement_start) missing.push("statement start date");
  if (!snapshot || !snapshot.statement_end) missing.push("statement end date");
  if (!snapshot || typeof snapshot.ending_value !== "number") {
    missing.push(type === "hsa" ? "ending account value" : type === "401k" ? "ending balance" : "ending value");
  }
  if (snapshot && snapshot.statement_start && snapshot.statement_end && snapshot.statement_start > snapshot.statement_end) {
    missing.push("a statement period that ends after it starts");
  }
  return { ok: missing.length === 0, missing };
}

// Two snapshots say the same thing, whatever order their keys were written in.
function pfSameSnapshot(a, b) {
  const norm = (s) => {
    const out = {};
    Object.keys(s || {})
      .sort()
      .forEach((k) => {
        if (s[k] != null) out[k] = s[k];
      });
    return JSON.stringify(out);
  };
  return norm(a) === norm(b);
}

// Slow-moving is the premise: a retirement account doesn't normally move 40% in
// a statement. When it seems to, the likelier story is a misread figure or the
// wrong account, so it's shown for a check instead of saved.
const PF_JUMP_SHARE = 0.4;

const PF_JUMP_MIN = 250;

function pfJumpNote(snapshot, snapshots, account) {
  if (!account || !snapshot || typeof snapshot.ending_value !== "number") return null;
  const prior = (snapshots || [])
    .filter((s) => s.account_id === account.id && s.statement_end && (!snapshot.statement_end || s.statement_end < snapshot.statement_end))
    .sort((a, b) => (a.statement_end < b.statement_end ? -1 : 1))
    .slice(-1)[0];
  if (!prior || !(prior.ending_value > 0)) return null;
  const diff = snapshot.ending_value - prior.ending_value;
  const share = Math.abs(diff) / prior.ending_value;
  if (share <= PF_JUMP_SHARE || Math.abs(diff) < PF_JUMP_MIN) return null;
  return (
    `The ending value is ${Math.round(share * 100)}% ${diff > 0 ? "higher" : "lower"} than the last statement ` +
    `($${round2(prior.ending_value).toFixed(2)} on ${prior.statement_end}). That's a big move for this kind of ` +
    "account, so check the figure and the account before saving."
  );
}

// Builds the snapshot a review form describes. Every figure the form holds is
// re-read from what's typed; anything the statement had that the form doesn't
// show (holdings, allocation) is carried over from the read. A blank field is
// left out, never saved as 0 — a missing figure and a zero one mean different
// things on a card.
function pfSnapshotFromForm(read, form) {
  const errors = [];
  const snapshot = {
    account_id: form.account_id || null,
    statement_start: normalizeDate(form.statement_start || "") || null,
    statement_end: normalizeDate(form.statement_end || "") || null
  };
  PF_FIELDS.forEach((f) => {
    const raw = (form.values || {})[f.key];
    const r = parseMoneyInput(raw, { allowNegative: !PF_OUTFLOWS.has(f.key), percent: f.kind === "percent" });
    if (!r.ok) errors.push(`${f.label}: ${r.message}`);
    else if (!r.empty) snapshot[f.key] = f.kind === "percent" ? r.value : round2(r.value);
  });
  if (read && read.allocation) snapshot.allocation = read.allocation;
  if (read && Array.isArray(read.holdings) && read.holdings.length) snapshot.holdings = read.holdings;
  const check = validatePortfolioSnapshot(snapshot, null);
  if (!snapshot.account_id) errors.unshift("Choose which account this statement belongs to.");
  check.missing.forEach((m) => errors.push(`Missing ${m}.`));
  return { snapshot, errors };
}

// An investment balance typed in by hand, as the snapshot a statement would
// have made: one day, with an ending value.
function buildManualBalance(form) {
  const r = pfSnapshotFromForm(null, {
    account_id: form.account_id,
    statement_start: form.date,
    statement_end: form.date,
    values: { ending_value: form.value }
  });
  if (r.errors.length) return { ok: false, error: r.errors[0].replace(/^Missing ending value\.$/, "Enter what it's worth.") };
  r.snapshot.manual = true;
  return { ok: true, snapshot: r.snapshot };
}

// Where a snapshot goes: one per account per statement end. Re-importing the
// same statement changes nothing; a different read of it needs saying so.
function pfPlaceSnapshot(snapshots, snapshot) {
  const index = (snapshots || []).findIndex(
    (s) => s && s.account_id === snapshot.account_id && s.statement_end === snapshot.statement_end
  );
  if (index < 0) return { status: "new", index };
  return { status: pfSameSnapshot(snapshots[index], snapshot) ? "same" : "replace", index };
}

// Month by month, what everything was worth: each account at its latest
// statement up to that month. Carrying values forward keeps a quarterly account
// in the total for the months between its statements, instead of the combined
// line dipping every time one account has no statement that month.
function portfolioHistory(snapshots, accounts) {
  const ids = (accounts || []).map((a) => a.id);
  const known = new Set(ids);
  const snaps = (snapshots || [])
    .filter((s) => s && known.has(s.account_id) && s.statement_end && Number.isFinite(s.ending_value))
    .sort((a, b) => (a.statement_end < b.statement_end ? -1 : 1));
  const months = [...new Set(snaps.map((s) => portfolioMonthKey(s.statement_end)))].sort();
  return months.map((mk) => {
    let total = 0;
    ids.forEach((id) => {
      let last = null;
      snaps.forEach((s) => {
        if (s.account_id === id && portfolioMonthKey(s.statement_end) <= mk) last = s;
      });
      if (last) total += last.ending_value;
    });
    return { month: mk, value: round2(total) };
  });
}

// A saved balance or statement, gone. One per account per statement end.
function removePortfolioSnapshot(snapshots, accountId, statementEnd) {
  const kept = (snapshots || []).filter((s) => !(s && s.account_id === accountId && s.statement_end === statementEnd));
  return { snapshots: kept, removed: (snapshots || []).length - kept.length };
}

export {
  buildManualBalance, PF_JUMP_MIN, PF_JUMP_SHARE, pfJumpNote, pfPlaceSnapshot, pfSameSnapshot,
  pfSnapshotFromForm, portfolioHistory, removePortfolioSnapshot, validatePortfolioSnapshot
};
