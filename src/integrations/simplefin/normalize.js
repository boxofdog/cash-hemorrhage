// SimpleFIN's payload, turned into this plugin's transactions and dates.

import { toLocalISO } from "../../core/dates.js";
import { genId } from "../../core/ids.js";
import { round2 } from "../../core/money.js";
import { SimpleFINError } from "./errors.js";

// Calendar date for a SimpleFIN timestamp (seconds since the epoch). Banks that
// only know the day send it as midnight UTC; read in local time west of UTC
// that would land the day before, so exact midnight UTC is taken as a date.
function simplefinDate(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n % 86400 === 0) return new Date(n * 1000).toISOString().slice(0, 10);
  return toLocalISO(new Date(n * 1000));
}

function simplefinStamp(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return null;
  const d = new Date(n * 1000);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

// The start of a day, as a timestamp: whichever of local and UTC midnight comes
// first, so a posting stamped either way on the first day is included.
function simplefinEpoch(dateStr) {
  const local = new Date(`${dateStr}T00:00:00`).getTime();
  const utc = Date.parse(`${dateStr}T00:00:00Z`);
  return Math.floor(Math.min(local, utc) / 1000);
}

// One shape out of either protocol version. v2 lists errors as objects in
// `errlist` and institutions as `connections`; v1 sent `errors` as plain strings
// and an `org` on each account. Asking for v2 doesn't guarantee getting it.
function normalizeSimpleFINPayload(json) {
  if (!json || typeof json !== "object" || !Array.isArray(json.accounts)) {
    throw new SimpleFINError("payload", "SimpleFIN sent back something that isn’t account data.");
  }
  const num = (v) => {
    const n = Number(v);
    return v === "" || v == null || !Number.isFinite(n) ? null : n;
  };
  const errors = [];
  const pushError = (e) => {
    if (typeof e === "string" && e.trim()) errors.push({ message: e.trim(), accountId: null, connId: null, code: null });
    else if (e && typeof e.msg === "string") {
      errors.push({
        message: e.msg.trim(),
        accountId: e.account_id != null ? String(e.account_id) : null,
        connId: e.conn_id != null ? String(e.conn_id) : null,
        code: e.code || null
      });
    }
  };
  (Array.isArray(json.errlist) ? json.errlist : []).forEach(pushError);
  (Array.isArray(json.errors) ? json.errors : []).forEach(pushError);

  const connections = new Map(
    (Array.isArray(json.connections) ? json.connections : []).filter((c) => c && c.conn_id).map((c) => [c.conn_id, c])
  );
  const accounts = [];
  const counts = new Map();
  json.accounts.forEach((a) => {
    if (!a || a.id == null) return;
    const id = String(a.id);
    counts.set(id, (counts.get(id) || 0) + 1);
    const conn = connections.get(a.conn_id);
    accounts.push({
      id,
      name: String(a.name || id),
      org: String((conn && conn.name) || (a.org && (a.org.name || a.org.domain)) || ""),
      connId: a.conn_id != null ? String(a.conn_id) : null,
      currency: String(a.currency || "USD").toUpperCase(),
      balance: num(a.balance),
      balanceDate: simplefinDate(a["balance-date"]),
      // The moment the bank's figure is from, to order it against a typed one.
      balanceAt: simplefinStamp(a["balance-date"]),
      transactions: Array.isArray(a.transactions) ? a.transactions : []
    });
  });
  // Account ids are only unique within a connection. Two connections using the
  // same one means a link can't say which is meant, so neither is used.
  const ambiguous = [...counts.entries()].filter(([, n]) => n > 1).map(([id]) => id);
  return { accounts, errors, ambiguous };
}

// SimpleFIN transactions in the plugin's own shape. Each keeps the SimpleFIN
// account and transaction ids it came with: transaction ids are only unique
// within an account, so the pair is the identity checked on every later sync.
// It also keeps the posting date, which recognising the same purchase in a CSV
// needs whenever the bank's CSV dates by posting rather than by purchase.
function simplefinToLocalTransactions(sfAccount, localAccount) {
  const out = [];
  let pending = 0;
  let zero = 0;
  let invalid = 0;
  (sfAccount.transactions || []).forEach((t) => {
    if (!t || typeof t !== "object") return;
    // Not requested, and skipped if sent anyway: a pending charge can post under
    // a new id or never post at all, and either way would be counted twice. The
    // protocol lets a pending one arrive as `posted: 0` without the flag.
    if (t.pending || !(Number(t.posted) > 0)) {
      pending++;
      return;
    }
    let amount = Number(String(t.amount == null ? "" : t.amount).replace(/[,$\s]/g, ""));
    const posted = simplefinDate(t.posted);
    if (t.id == null || String(t.amount == null ? "" : t.amount).trim() === "" || !Number.isFinite(amount) || !posted) {
      invalid++;
      return;
    }
    amount = round2(amount);
    if (amount === 0) {
      zero++;
      return;
    }
    // SimpleFIN defines the sign itself — positive is money in — which is this
    // plugin's convention too. The account's "exports purchases as positive"
    // setting is deliberately NOT applied: it describes the bank's CSV files, not
    // this feed. An Amex account needs it on for its CSVs, and would have every
    // purchase read as income if it were applied here.
    out.push({
      id: genId("tx"),
      date: simplefinDate(t.transacted_at) || posted,
      merchant_raw: String(t.description || t.payee || "").trim(),
      amount,
      account_id: localAccount.id,
      resolved_category: null,
      override_label: null,
      simplefin_account: sfAccount.id,
      simplefin_id: String(t.id),
      simplefin_posted: posted
    });
  });
  return { transactions: out, pending, zero, invalid };
}

export { normalizeSimpleFINPayload, simplefinDate, simplefinEpoch, simplefinToLocalTransactions };
