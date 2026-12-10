// Talking to SimpleFIN Bridge: claiming a setup token, fetching accounts and
// transactions, and the errors that come back. Credentials stay in
// app.secretStorage and are redacted from anything shown.

import { requestUrl } from "obsidian";
import { SIMPLEFIN_STALE_BALANCE_DAYS } from "../../budget/balance-source.js";
import { addDays, daysBetween, formatChartDate, todayLocal } from "../../core/dates.js";
import {
  SIMPLEFIN_ADVISORY, SIMPLEFIN_AUTH, SIMPLEFIN_MAX_DAYS, SIMPLEFIN_OVERLAP_DAYS,
  SIMPLEFIN_TIMEOUT_MS
} from "./constants.js";
import { SimpleFINError } from "./errors.js";
import { normalizeSimpleFINPayload, simplefinEpoch } from "./normalize.js";

// The sync notice's problem lines, one per bank rather than one per account.
// A connection SimpleFIN has lost its sign-in to says to sign in again at the
// Bridge, with how old its balances now are; one that's simply behind says
// how far. Returns the lines, and which errors they've explained (those stay
// out of the details list).
function simplefinConnectionProblems(errors, linkedPairs, todayStr = todayLocal()) {
  const fmt = (d) => formatChartDate(d).replace(`, ${todayStr.slice(0, 4)}`, "");
  const orgOf = (sf, local) => (sf && sf.org) || (local && (local.institution || local.id)) || "A bank";
  const stale = (pair) => !!(pair.sf && pair.sf.balanceDate && daysBetween(pair.sf.balanceDate, todayStr) > SIMPLEFIN_STALE_BALANCE_DAYS);
  const norm = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const explained = new Set();
  const covered = new Set();
  const signIn = new Map(); // bank name → oldest balance date among its accounts
  (errors || []).forEach((e) => {
    if (SIMPLEFIN_ADVISORY.test(e.message)) {
      explained.add(e);
      return;
    }
    if (!SIMPLEFIN_AUTH.test(e.message)) return;
    const named = /connection to (.+?) (?:may|needs|requires|has|is)\b/i.exec(e.message);
    const name = named ? named[1].trim() : null;
    // The accounts it's about: by connection, by account, or by the bank it names.
    const pairs = linkedPairs.filter(({ sf, local }) => {
      if (!sf) return false;
      if (e.connId || e.accountId) return (e.connId && sf.connId === e.connId) || (e.accountId && sf.id === e.accountId);
      if (!name) return false;
      const n = norm(name);
      return [sf.org, sf.name, local && local.institution, local && local.id].some((x) => norm(x) && (norm(x) === n || norm(x).includes(n) || n.includes(norm(x))));
    });
    const org = name || (pairs[0] ? orgOf(pairs[0].sf, pairs[0].local) : "A bank connection");
    const dates = pairs.filter(stale).map((pr) => pr.sf.balanceDate).sort();
    const prev = signIn.has(org) ? signIn.get(org) : undefined;
    signIn.set(org, [prev, dates[0]].filter(Boolean).sort()[0] || null);
    pairs.forEach((pr) => covered.add(pr));
    explained.add(e);
  });
  const lines = [...signIn].map(([org, date]) => `${org} needs you to sign in again at SimpleFIN Bridge.` + (date ? ` Its balances are from ${fmt(date)}.` : ""));
  const behind = new Map();
  linkedPairs.forEach((pr) => {
    if (covered.has(pr) || !stale(pr)) return;
    const org = orgOf(pr.sf, pr.local);
    if (!behind.has(org) || pr.sf.balanceDate < behind.get(org)) behind.set(org, pr.sf.balanceDate);
  });
  behind.forEach((date, org) => lines.push(`${org}: SimpleFIN has nothing newer than ${fmt(date)} yet.`));
  return { lines, explained };
}

function withSimpleFINTimeout(promise, ms = SIMPLEFIN_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new SimpleFINError("timeout", "SimpleFIN didn’t answer in time. Try again in a few minutes.")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// The access URL carries a username and password. Anything that might end up in
// a notice or the console goes through this first.
function redactSimpleFIN(text) {
  return String(text == null ? "" : text)
    .replace(/(https?:\/\/)[^\s/@]+@/gi, "$1[redacted]@")
    .replace(/Basic\s+[A-Za-z0-9+/=]+/g, "Basic [redacted]");
}

// Splits an access URL into the endpoint and an Authorization header. Browsers
// refuse URLs with credentials in them, so they travel as a header instead.
// Returns null for anything that isn't an https URL with credentials.
function parseSimpleFINAccessUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || "").trim());
  } catch (e) {
    return null;
  }
  if (u.protocol !== "https:" || !u.username) return null;
  let auth;
  try {
    auth = btoa(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`);
  } catch (e) {
    return null;
  }
  u.username = "";
  u.password = "";
  return { base: u.toString().replace(/\/+$/, ""), authHeader: `Basic ${auth}` };
}

// A setup token or access URL pasted where an account id belongs. Either is a
// credential, and the account id is saved in the vault.
function looksLikeSimpleFINCredential(value) {
  const v = String(value || "").trim();
  if (!v) return false;
  if (/:\/\/|@/.test(v)) return true;
  try {
    return /^https?:\/\//i.test(atob(v.replace(/\s+/g, "")));
  } catch (e) {
    return false;
  }
}

// Accepts either what SimpleFIN Bridge hands out (a setup token) or an access
// URL someone already has. A setup token is claimed here — once; SimpleFIN
// won't honour it a second time — and the access URL comes back.
async function claimSimpleFINToken(input, { request = requestUrl, timeoutMs = SIMPLEFIN_TIMEOUT_MS } = {}) {
  const value = String(input || "").trim();
  if (!value) throw new SimpleFINError("input", "Paste a SimpleFIN setup token first.");
  if (parseSimpleFINAccessUrl(value)) return value;

  let claimUrl;
  try {
    claimUrl = atob(value.replace(/\s+/g, ""));
  } catch (e) {
    throw new SimpleFINError("input", "That doesn’t look like a SimpleFIN setup token.");
  }
  let parsed;
  try {
    parsed = new URL(claimUrl);
  } catch (e) {
    throw new SimpleFINError("input", "That doesn’t look like a SimpleFIN setup token.");
  }
  if (parsed.protocol !== "https:") throw new SimpleFINError("input", "That doesn’t look like a SimpleFIN setup token.");

  let res;
  try {
    res = await withSimpleFINTimeout(request({ url: claimUrl, method: "POST", throw: false }), timeoutMs);
  } catch (e) {
    if (e instanceof SimpleFINError) throw e;
    throw new SimpleFINError("network", "Couldn’t reach SimpleFIN — check your connection and try again.");
  }
  if (res.status === 403) {
    throw new SimpleFINError(
      "claimed",
      "That setup token has already been used, or has expired. Create a new one in SimpleFIN Bridge."
    );
  }
  if (res.status < 200 || res.status >= 300) {
    throw new SimpleFINError("http", `SimpleFIN couldn’t connect (HTTP ${res.status}).`);
  }
  const access = String(res.text || "").trim();
  if (!parseSimpleFINAccessUrl(access)) {
    throw new SimpleFINError("payload", "SimpleFIN answered, but not with a connection this plugin can use.");
  }
  return access;
}

// GET /accounts through Obsidian's requestUrl, which runs outside the browser
// sandbox and so isn't subject to CORS. `request` is injectable for tests.
async function fetchSimpleFINData(
  accessUrl,
  { startDate = null, balancesOnly = false, request = requestUrl, timeoutMs = SIMPLEFIN_TIMEOUT_MS } = {}
) {
  const parsed = parseSimpleFINAccessUrl(accessUrl);
  if (!parsed) throw new SimpleFINError("auth", "The saved SimpleFIN connection is unreadable. Reconnect in Settings.");

  const params = new URLSearchParams();
  params.set("version", "2");
  // Always bounded: leaving start-date off asks for everything and is the
  // quickest way to burn through the day's allowance.
  if (startDate) params.set("start-date", String(simplefinEpoch(startDate)));
  if (balancesOnly) params.set("balances-only", "1");

  let res;
  try {
    res = await withSimpleFINTimeout(
      request({
        url: `${parsed.base}/accounts?${params.toString()}`,
        method: "GET",
        headers: { Authorization: parsed.authHeader, Accept: "application/json" },
        throw: false
      }),
      timeoutMs
    );
  } catch (e) {
    if (e instanceof SimpleFINError) throw e;
    throw new SimpleFINError("network", "Couldn’t reach SimpleFIN — check your connection and try again.");
  }
  if (res.status === 403) {
    throw new SimpleFINError(
      "auth",
      "SimpleFIN turned the connection down — access may have been revoked. Reconnect in Settings with a new setup token."
    );
  }
  if (res.status === 402) throw new SimpleFINError("payment", "SimpleFIN says the Bridge subscription needs attention.");
  if (res.status < 200 || res.status >= 300) {
    throw new SimpleFINError("http", `SimpleFIN returned an error (HTTP ${res.status}).`);
  }
  let json;
  try {
    json = typeof res.json === "object" && res.json ? res.json : JSON.parse(res.text);
  } catch (e) {
    throw new SimpleFINError("payload", "SimpleFIN sent back something that isn’t account data.");
  }
  return normalizeSimpleFINPayload(json);
}

// Where the next fetch should start: five days before the least-recently
// imported linked account, never further back than the Bridge allows. An
// account never imported at all gets the full SIMPLEFIN_MAX_DAYS.
function simplefinStartDate(linkedAccounts, todayStr) {
  const floor = addDays(todayStr, -SIMPLEFIN_MAX_DAYS);
  const earliest = (linkedAccounts || [])
    .map((a) => (a.last_imported_through ? addDays(a.last_imported_through, -SIMPLEFIN_OVERLAP_DAYS) : floor))
    .reduce((m, d) => (d < m ? d : m), todayStr);
  return earliest < floor ? floor : earliest;
}

export {
  claimSimpleFINToken, fetchSimpleFINData, looksLikeSimpleFINCredential, parseSimpleFINAccessUrl,
  redactSimpleFIN, simplefinConnectionProblems, simplefinStartDate, withSimpleFINTimeout
};
