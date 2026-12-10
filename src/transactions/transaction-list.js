// The Transactions tab's list: how far back it reaches, and finding a row.

import { addDays, todayLocal, toLocalISO } from "../core/dates.js";
import { sameTxFields } from "./ledger.js";
import { isHiddenTransfer } from "./transfers.js";

// How far back "All transactions" goes, one step at a time. The last step is
// everything.
const TX_RANGE_STEPS = [14, 30, 60, 90, 180, 365];

const TX_ALL_DAYS = 36500;

const TX_ROW_CAP = 250;

function nextTxRange(days) {
  const next = TX_RANGE_STEPS.find((d) => d > days);
  return next || TX_ALL_DAYS;
}

// The rows the Transactions list shows, and what it says about the rest.
//
//   mode "recent": the newest `limit` rows.
//   mode "all":    everything within `days` of today, newest first.
//   moneyIn:       only money coming in.
//   hideTransfers: no transfers at all: confirmed pairs, and anything filed
//                  under a transfer category.
//
// Without hideTransfers, confirmed pairs between your own accounts stay off the
// list unless showPairs asks for them, and `hiddenPairs` says how many.
function transactionListView(
  allTx,
  { mode = "recent", days = 14, moneyIn = false, hideTransfers = false, showPairs = false, limit = 15, categoryMeta = [], todayStr = todayLocal() } = {}
) {
  const rowsAll = (allTx || []).filter(Boolean);
  const byId = new Map(rowsAll.filter((t) => t.id).map((t) => [t.id, t]));
  const transferCats = new Set((categoryMeta || []).filter((c) => c && c.is_transfer).map((c) => c.name));
  const isPair = (t) => isHiddenTransfer(t, byId);
  const isTransfer = (t) => isPair(t) || transferCats.has(t.resolved_category);
  // A bank hold with no date yet is as new as anything.
  const dateOf = (t) => t.date || "9999-12-31";
  let rows = rowsAll.slice().sort((a, b) => (dateOf(a) < dateOf(b) ? 1 : dateOf(a) > dateOf(b) ? -1 : 0));
  if (moneyIn) rows = rows.filter((t) => t.amount > 0);

  const cutoff = mode === "all" ? addDays(todayStr, -days) : null;
  const inRange = (t) => !cutoff || !t.date || t.date >= cutoff;
  const visible = (t) => (hideTransfers ? !isTransfer(t) : showPairs || !isPair(t));

  const within = rows.filter(inRange);
  let shown = within.filter(visible);
  let hiddenPairs = 0;
  if (!hideTransfers) {
    if (mode === "recent") {
      // The hidden ones that would have been on this list: all of them when it
      // isn't full, otherwise those as new as the oldest row it shows.
      const notPairs = rows.filter((t) => !isPair(t));
      const oldest = notPairs.length >= limit ? notPairs[limit - 1].date : null;
      const base = showPairs ? rows : notPairs;
      shown = base.slice(0, limit);
      hiddenPairs = rows.filter((t) => isPair(t) && (!oldest || t.date >= oldest)).length;
    } else {
      hiddenPairs = within.filter(isPair).length;
    }
  } else if (mode === "recent") {
    shown = rows.filter(visible).slice(0, limit);
  }
  let capped = 0;
  if (mode === "all" && shown.length > TX_ROW_CAP) {
    capped = shown.length - TX_ROW_CAP;
    shown = shown.slice(0, TX_ROW_CAP);
  }
  const hasOlder = !!cutoff && rows.filter((t) => t.date && t.date < cutoff && visible(t)).length > 0;
  return { rows: shown, hiddenPairs, hasOlder, cutoff, capped };
}

function filterTransactionsByRange(transactions, range, periodBounds) {
  if (range === "period" && periodBounds) {
    return transactions.filter((t) => t.date >= periodBounds.todayStr && t.date < periodBounds.nextPaydayStr);
  }
  if (range === "30d") {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);
    const cutoffStr = toLocalISO(cutoff);
    return transactions.filter((t) => t.date >= cutoffStr);
  }
  return transactions; // "all"
}

// Resolves a transaction to its index. An id match is only trusted when it's
// unambiguous AND the record actually looks like the same transaction — a
// duplicate id would otherwise silently resolve to a different row.
function findTxIndex(all, tx) {
  if (tx.id) {
    const matches = [];
    all.forEach((t, i) => {
      if (t.id === tx.id) matches.push(i);
    });
    if (matches.length === 1) {
      const hit = matches[0];
      if (!tx.date || sameTxFields(all[hit], tx)) return hit;
    } else if (matches.length > 1) {
      // Ambiguous id: fall through to field matching rather than guessing.
      const exact = matches.find((i) => sameTxFields(all[i], tx));
      if (exact !== undefined) return exact;
    }
  }
  return all.findIndex((t) => sameTxFields(t, tx));
}

export { filterTransactionsByRange, findTxIndex, nextTxRange, transactionListView, TX_RANGE_STEPS };
