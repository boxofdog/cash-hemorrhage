// Transactions you type in, and the bank's row for the same purchase when it
// arrives.

import { daysBetween, isISODateString, normalizeDate } from "../core/dates.js";
import { genId } from "../core/ids.js";
import { parseMoneyInput, round2 } from "../core/money.js";
import { applyCategorization } from "./categorization.js";
import { merchantWords } from "./merchants.js";

const DUPLICATE_REVIEW_DAYS = 3;

// Pairs worth asking about: a transaction you added by hand and one that came
// from the bank with the same account and the same amount to the cent, within a
// few days. The bank's row is never a typed one. It's only ever a question:
// two purchases can match, so nothing merges until you say they're the same.
// Each row is offered once, nearest dates first, then a shared word in the
// descriptions.
function manualDuplicateCandidates(transactions) {
  const txs = (transactions || []).filter((t) => t && t.id);
  const cents = (t) => Math.round(Number(t.amount) * 100);
  const manual = txs.filter((t) => t.manual && t.date && Number.isFinite(t.amount));
  const bank = txs.filter((t) => !t.manual && t.date && !t.pending && Number.isFinite(t.amount));
  const found = [];
  manual.forEach((m) => {
    const words = merchantWords(m.merchant_raw);
    bank.forEach((b) => {
      if (b.account_id !== m.account_id || cents(b) !== cents(m)) return;
      if ((m.not_duplicate_with || []).includes(b.id) || (b.not_duplicate_with || []).includes(m.id)) return;
      const gap = Math.abs(daysBetween(m.date, b.date));
      if (!(gap <= DUPLICATE_REVIEW_DAYS)) return;
      const shared = [...merchantWords(b.merchant_raw)].some((w) => words.has(w));
      found.push({ manual: m, bank: b, gap, shared });
    });
  });
  found.sort((a, b) => (b.shared ? 1 : 0) - (a.shared ? 1 : 0) || a.gap - b.gap || (a.manual.id < b.manual.id ? -1 : 1) || (a.bank.id < b.bank.id ? -1 : 1));
  const used = new Set();
  const out = [];
  found.forEach((c) => {
    if (used.has(c.manual.id) || used.has(c.bank.id)) return;
    used.add(c.manual.id);
    used.add(c.bank.id);
    out.push(c);
  });
  return out.sort((a, b) => (a.bank.date < b.bank.date ? 1 : a.bank.date > b.bank.date ? -1 : 0));
}

// Folds the typed row into the bank's. The bank's row stays, since it's the one
// the next sync or import knows by its ids; it takes the category you picked if
// it has none of its own, and any transfer pairing the typed row had. The typed
// row goes, and `relink` says where its payment links should point now.
function mergeManualIntoBank(transactions, manualId, bankId) {
  const rows = (transactions || []).map((t) => Object.assign({}, t));
  const m = rows.find((t) => t && t.id === manualId);
  const b = rows.find((t) => t && t.id === bankId);
  if (!m || !b || !m.manual || b.manual) return { ok: false, transactions: rows, relink: [] };
  if (!b.override_label && m.override_label) b.override_label = m.override_label;
  // The bank's row keeps a pairing it already has. The typed row's partner then
  // has nobody to pair with, so it's freed rather than left pointing at a row
  // that doesn't point back.
  const takesPair = !b.transfer_pair && !!m.transfer_pair;
  if (takesPair) b.transfer_pair = m.transfer_pair;
  rows.forEach((t) => {
    if (!t || t.transfer_pair !== m.id) return;
    if (takesPair) t.transfer_pair = b.id;
    else delete t.transfer_pair;
  });
  return {
    ok: true,
    transactions: rows.filter((t) => t !== m),
    relink: [{ from: m.id, to: b.id, date: b.date }]
  };
}

// A new transaction from the Manual Add form, or why it can't be saved.
// `amount` is typed positive and `direction` says which way the money went, so
// nobody has to remember the sign. A category you pick is your own choice and
// beats the rules; left on automatic, the rules decide as they do for imports.
function buildManualTransaction(form, rules = []) {
  const date = normalizeDate(form.date || "");
  if (!isISODateString(date)) return { ok: false, error: "Enter a date." };
  const merchant = String(form.merchant || "").trim();
  if (!merchant) return { ok: false, error: "Enter what it was for." };
  const r = parseMoneyInput(form.amount, {});
  if (!r.ok) return { ok: false, error: `Amount: ${r.message}` };
  if (r.empty || !(r.value > 0)) return { ok: false, error: "Enter an amount above zero." };
  if (!form.account_id) return { ok: false, error: "Choose an account." };
  const amount = round2(form.direction === "in" ? r.value : -r.value);
  const tx = {
    id: genId("tx"),
    date,
    merchant_raw: merchant,
    amount,
    account_id: form.account_id,
    resolved_category: null,
    override_label: form.category || null,
    manual: true
  };
  applyCategorization([tx], rules);
  return { ok: true, tx };
}

export { buildManualTransaction, manualDuplicateCandidates, mergeManualIntoBank };
