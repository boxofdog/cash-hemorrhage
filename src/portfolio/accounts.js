// The investment accounts you track, and matching a statement to one of them.

import { daysBetween } from "../core/dates.js";
import { genId } from "../core/ids.js";
import { round2 } from "../core/money.js";
import { PF_TYPES, pfCadence } from "./account-types.js";

// The two accounts the portfolio import was first built around. They are no
// longer a fixed list — investment accounts are the user's own, kept in
// portfolio_accounts.json — but these ids are what existing snapshots point at,
// so a vault whose account file has gone missing gets back exactly the ones its
// snapshots still reference, and nothing it never had.
const PF_LEGACY_ACCOUNTS = [
  { id: "fidelity_401k", provider: "Fidelity", type: "401k", label: "Fidelity 401(k)" },
  { id: "fidelity_hsa", provider: "Fidelity", type: "hsa", label: "Fidelity HSA" }
];

// Named so a statement can be recognised as theirs. Anything else is still
// importable under "Other" — the generic wording covers most statements.
const PF_PROVIDERS = ["Fidelity", "Vanguard", "Empower", "Charles Schwab"];

// The last four digits of every account number the statement prints. Read
// only to tell accounts apart and never kept — two different numbers mean the
// paste covers more than one account.
function pfAccountTails(text) {
  const out = new Set();
  const re = /(?:account\s*(?:number|no\.?|#)|acct\.?\s*(?:number|no\.?|#)?|ending\s+in)\s*[:#]?\s*([A-Za-z0-9*•xX-]+(?: [A-Za-z0-9*•xX-]+)*)/gi;
  let m;
  let guard = 0;
  while ((m = re.exec(text)) !== null && guard++ < 200) {
    // A linked bank or card account isn't this one.
    const lineStart = text.lastIndexOf("\n", m.index - 1) + 1;
    const prefix = text.slice(lineStart, m.index);
    if (/(?:bank|checking|routing|card|debit|credit)\b[^\n]{0,20}$/i.test(prefix)) continue;
    if (/savings\b[^\n]{0,20}$/i.test(prefix) && !/(?:health|retirement)\s+savings\b[^\n]{0,20}$/i.test(prefix)) continue;
    // The number is the first group, plus further groups only while what came
    // before was masking ("XXXX XXXX 5678"). A balance or "2 of 4" after it on
    // the same line isn't part of it.
    const groups = m[1].split(" ");
    let number = groups[0];
    // Further groups join only while they're more of the number: masking, or
    // three or more digits ("XXXX XXXX 5678", "6789 1234"). A balance
    // ("12,345.67") or a page count ("2 of 4") is not.
    for (let i = 1; i < groups.length && /^(?:[*•xX]+|\d{3,})$/.test(groups[i]); i++) number += " " + groups[i];
    const digits = number.replace(/\D/g, "");
    if (digits.length >= 4) out.add(digits.slice(-4));
  }
  return [...out];
}

// ---- which of the user's accounts a statement belongs to ----

function pfSameProvider(a, b) {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}

function resolvePortfolioAccount(detected, accounts, text) {
  const list = (accounts || []).filter((a) => a && a.id);
  const tails = pfAccountTails(text || "");
  const hinted = (a) => !!a.account_hint && tails.includes(String(a.account_hint));
  const provider = detected && detected.provider;
  const type = detected && detected.type;
  // No recognisable provider: only accounts at providers the reader doesn't
  // know by name could be it.
  const pool = provider
    ? list.filter((a) => pfSameProvider(a.provider, provider))
    : list.filter((a) => !PF_PROVIDERS.some((p) => pfSameProvider(p, a.provider)));
  let candidates = type ? pool.filter((a) => a.type === type) : pool;
  const typeMatched = !!type && candidates.length > 0;
  // No account of that kind at this provider. A single account there is
  // probably it, set up under a different type.
  if (!candidates.length && pool.length === 1) candidates = pool;
  if (candidates.length > 1) {
    const byHint = candidates.filter(hinted);
    if (byHint.length === 1) candidates = byHint;
  }
  if (!candidates.length) {
    // The last 4 alone only speak for a statement whose company is unknown. A
    // Schwab statement is never a Vanguard account, whatever its digits.
    const byHint = provider ? [] : list.filter(hinted);
    if (byHint.length === 1) {
      return { account: byHint[0], candidates: byHint, confident: false, reason: "matched by account number only" };
    }
    // Several accounts at the provider, none of this kind: it's none of them,
    // and they're only offered as choices.
    return { account: null, candidates: pool, confident: false, reason: "none" };
  }
  const account = candidates.length === 1 ? candidates[0] : null;
  let reason = null;
  if (!account) reason = candidates.length ? "several" : "none";
  // The digits saved for the account are on the statement's own list of
  // numbers, or the statement shows none; any other number means it's a
  // different account at the same provider.
  else if (account.account_hint && tails.length && !tails.includes(String(account.account_hint))) reason = "number";
  else if (type && !typeMatched) reason = "type";
  else if (!provider) reason = "provider";
  return { account, candidates, confident: !!account && !reason, reason };
}

function pfSuggestedAccount(detected, period) {
  const provider = (detected && detected.provider) || "";
  const type = (detected && detected.type) || "other";
  const days = period && period.start && period.end ? daysBetween(period.start, period.end) : 0;
  return {
    provider,
    type,
    label: `${provider ? provider + " " : ""}${PF_TYPES[type] || PF_TYPES.other}`.trim(),
    cadence: days > 45 ? "quarterly" : "monthly"
  };
}

// Investment accounts as stored, tidied: every account has a label, a known
// type and a cadence, whatever an older version of the plugin wrote.
function normalizePortfolioAccounts(list) {
  return (Array.isArray(list) ? list : [])
    .filter((a) => a && typeof a === "object" && a.id)
    .map((a) => {
      const type = Object.prototype.hasOwnProperty.call(PF_TYPES, a.type) ? a.type : "other";
      const provider = String(a.provider || "").trim();
      return Object.assign({}, a, {
        provider,
        type,
        label: String(a.label || "").trim() || pfDefaultLabel(provider, type),
        cadence: pfCadence(a),
        account_hint: /^\d{4}$/.test(String(a.account_hint || "")) ? String(a.account_hint) : null
      });
    });
}

// A missing account file is rebuilt from what the snapshots still reference —
// never from a fixed list, so nobody is nagged about an account they never had.
function seedPortfolioAccounts(snapshots) {
  const used = new Set((snapshots || []).map((s) => s && s.account_id));
  return PF_LEGACY_ACCOUNTS.filter((a) => used.has(a.id)).map((a) => Object.assign({}, a));
}

// An investment account as the user described it, tidied. The last four digits
// are only for telling two accounts of the same kind apart; anything that isn't
// exactly four digits is dropped rather than half-kept.
function pfAccountFromForm(data, existing = null) {
  const provider = String((data && data.provider) || "").trim();
  const type = Object.prototype.hasOwnProperty.call(PF_TYPES, data && data.type) ? data.type : "other";
  const hint = String((data && data.account_hint) || "").replace(/\D/g, "");
  return normalizePortfolioAccounts([
    Object.assign({}, existing || {}, {
      id: (existing && existing.id) || genId("pf"),
      provider,
      type,
      label: String((data && data.label) || "").trim(),
      cadence: data && data.cadence,
      account_hint: hint.length === 4 ? hint : null
    })
  ])[0];
}

// "Fidelity 401(k)", or "Vanguard Roth IRA" — what an account is called until
// someone names it themselves.
function pfDefaultLabel(provider, type) {
  return `${provider ? String(provider).trim() + " " : ""}${PF_TYPES[type] || PF_TYPES.other}`.trim();
}

// A figure as a card or form shows it.
function pfFormatField(field, value) {
  if (value == null || !Number.isFinite(value)) return "";
  return field.kind === "percent" ? `${value}%` : `$${round2(value).toFixed(2)}`;
}

export {
  normalizePortfolioAccounts, PF_LEGACY_ACCOUNTS, PF_PROVIDERS, pfAccountFromForm, pfAccountTails,
  pfDefaultLabel, pfFormatField, pfSameProvider, pfSuggestedAccount, resolvePortfolioAccount,
  seedPortfolioAccounts
};
