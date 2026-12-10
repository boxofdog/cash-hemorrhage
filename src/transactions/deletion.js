// Deleting a transaction and everything that points at it, and bringing back
// suggestions you dismissed.

import { round2 } from "../core/money.js";
import { debtLabel } from "../debts/common.js";

// How a deleted bank row is recognised if an import or sync brings it back: by
// SimpleFIN's own id when it has one, and by what the row says otherwise. A row
// that went through both keeps both.
function transactionDeleteKeys(tx) {
  const keys = [];
  if (tx && tx.simplefin_id && tx.simplefin_account) keys.push(`sf:${tx.simplefin_account}::${tx.simplefin_id}`);
  if (tx) keys.push(`tx:${tx.date || ""}|${tx.merchant_raw || ""}|${round2(Number(tx.amount) || 0)}|${tx.account_id || ""}`);
  return keys;
}

// Incoming rows without the ones you deleted. `deleted` is the saved list.
function withoutDeletedTransactions(rows, deleted) {
  const gone = new Set();
  (deleted || []).forEach((d) => d && (d.keys || []).forEach((k) => gone.add(k)));
  if (!gone.size) return { kept: rows, dropped: 0 };
  const kept = (rows || []).filter((t) => !transactionDeleteKeys(t).some((k) => gone.has(k)));
  return { kept, dropped: (rows || []).length - kept.length };
}

// Everything that counts a transaction: the debts it was applied to, the bills
// it paid and the goals it was matched to. A transaction doing any of that
// isn't deleted from under it.
function transactionLinks(txId, { installmentDebts = [], revolvingDebts = [], fixedExpenses = [], goals = [] } = {}) {
  const out = [];
  [].concat(installmentDebts || [], revolvingDebts || []).forEach((d) => {
    if (d && (d.applied_payments || []).some((p) => p && p.tx_id === txId)) out.push({ kind: "debt", name: debtLabel(d) });
  });
  (fixedExpenses || []).forEach((f) => {
    if (f && (f.linked_payments || []).some((p) => p && p.tx_id === txId)) out.push({ kind: "bill", name: f.name || "a bill" });
  });
  (goals || []).forEach((g) => {
    if (g && (g.contributions || []).some((c) => c && c.linked_tx_id === txId)) out.push({ kind: "goal", name: g.name || "a goal" });
    // A sinking fund's payment is a bill paid.
    if (g && (g.linked_payments || []).some((p) => p && p.tx_id === txId)) out.push({ kind: "bill", name: g.name || "a bill" });
  });
  return out;
}

// The ledger without one transaction. Its transfer partner, if it had one, is
// let go rather than left pointing at a row that's gone.
function ledgerWithout(transactions, txId) {
  const gone = (transactions || []).find((t) => t && t.id === txId);
  if (!gone) return { ok: false, transactions: transactions || [], removed: null };
  const rest = transactions
    .filter((t) => t !== gone)
    .map((t) => {
      if (!t || t.transfer_pair !== txId) return t;
      const copy = Object.assign({}, t);
      delete copy.transfer_pair;
      return copy;
    });
  return { ok: true, transactions: rest, removed: gone };
}

// Things you told it to stop suggesting: two rows that aren't a transfer, two
// that aren't the same purchase, and rows kept out of a debt's payment list.
function dismissedSuggestions(transactions) {
  const rows = (transactions || []).filter((t) => t && t.id);
  const byId = new Map(rows.map((t) => [t.id, t]));
  const items = [];
  const pairs = (field, kind) => {
    const seen = new Set();
    rows.forEach((t) => {
      (t[field] || []).forEach((otherId) => {
        const other = byId.get(otherId);
        if (!other) return;
        const key = [t.id, otherId].sort().join("|");
        if (seen.has(key)) return;
        seen.add(key);
        items.push({ kind, key: `${kind}:${key}`, ids: [t.id, otherId], rows: [t, other] });
      });
    });
  };
  pairs("not_transfer_with", "transfer");
  pairs("not_duplicate_with", "duplicate");
  rows.forEach((t) => {
    if (t.excluded_from_debt_payments) items.push({ kind: "payment", key: `payment:${t.id}`, ids: [t.id], rows: [t], why: "not a payment" });
    else if (t.debt_payment_review_status === "already_applied") items.push({ kind: "payment", key: `payment:${t.id}`, ids: [t.id], rows: [t], why: "already applied" });
  });
  return items;
}

// The ledger with one dismissal taken back, so it can be suggested again.
function bringBackDismissed(transactions, item) {
  const ids = new Set(item.ids);
  return (transactions || []).map((t) => {
    if (!t || !ids.has(t.id)) return t;
    const copy = Object.assign({}, t);
    if (item.kind === "transfer") {
      copy.not_transfer_with = (copy.not_transfer_with || []).filter((x) => !ids.has(x));
      if (!copy.not_transfer_with.length) delete copy.not_transfer_with;
    } else if (item.kind === "duplicate") {
      copy.not_duplicate_with = (copy.not_duplicate_with || []).filter((x) => !ids.has(x));
      if (!copy.not_duplicate_with.length) delete copy.not_duplicate_with;
    } else if (item.kind === "payment") {
      delete copy.excluded_from_debt_payments;
      if (copy.debt_payment_review_status === "already_applied") {
        delete copy.debt_payment_review_status;
        delete copy.debt_payment_debt_key;
        delete copy.debt_payment_reviewed_at;
      }
    }
    return copy;
  });
}

export {
  bringBackDismissed, dismissedSuggestions, ledgerWithout, transactionDeleteKeys, transactionLinks,
  withoutDeletedTransactions
};
