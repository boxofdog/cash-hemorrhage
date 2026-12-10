// Merging synced rows into the ledger without duplicating rows a CSV already
// brought in.

import { addDays, daysBetween } from "../../core/dates.js";
import { SIMPLEFIN_POSTING_LAG_DAYS } from "./constants.js";
import { reconcileImport } from "../../transactions/ledger.js";
import { merchantWords } from "../../transactions/merchants.js";

// The dates a synced row could be recognised by in a CSV. A CSV carries one
// date — the purchase or the posting, depending on the bank. A synced row knows
// its posting date and usually its purchase date; when the two are the same
// day, the purchase date may simply not have been sent.
function simplefinRowDates(row) {
  const posted = row.simplefin_posted || row.date;
  const bought = row.date && row.date !== posted ? row.date : null;
  return { bought, posted };
}

// How many days apart a CSV date and a synced row are, or null when they can't
// be one transaction: within three days of either of its dates, or — when only
// the posting date is known — up to a week before it (a purchase can take that
// long to post) and three days after.
function csvToSyncedGap(csvDate, syncedRow) {
  if (!csvDate) return null;
  const { bought, posted } = simplefinRowDates(syncedRow);
  if (!posted) return null;
  if (bought) {
    const g = Math.min(Math.abs(daysBetween(csvDate, bought)), Math.abs(daysBetween(csvDate, posted)));
    return g <= 3 ? g : null;
  }
  const before = daysBetween(csvDate, posted); // > 0: the CSV date is earlier
  return before < -3 || before > SIMPLEFIN_POSTING_LAG_DAYS ? null : Math.abs(before);
}

// Pairs incoming transactions with the same transactions already in the ledger
// from the other source — SimpleFIN against CSV, or CSV against SimpleFIN.
// Neither side carries the other's id, so the id check can't see these.
//
// A pair needs the same account, the same amount to the cent, and compatible
// dates (`gapOf`, null when they can't match). Descriptions come from different
// sources and are compared loosely. Pairing is one to one and settled across
// the whole batch at once, best pairs first — a shared merchant word, then the
// closest dates — so two same-price purchases on neighbouring days each find
// their own row whatever order either side lists them.
function pairAcrossSources(existing, incoming, gapOf) {
  const words = incoming.map((tx) => merchantWords(tx && tx.merchant_raw));
  const options = [];
  incoming.forEach((tx, k) => {
    if (!tx || !tx.date || !tx.account_id || !Number.isFinite(tx.amount)) return;
    existing.forEach((t, i) => {
      if (!t || t.pending || !t.date) return;
      // A row you typed in is only ever suggested as a match, never claimed.
      if (t.manual) return;
      if (t.account_id !== tx.account_id || t.amount !== tx.amount) return;
      const gap = gapOf(t, tx);
      if (gap == null) return;
      const shared = [...merchantWords(t.merchant_raw)].some((w) => words[k].has(w));
      options.push({ k, i, shared, gap });
    });
  });
  options.sort((a, b) => b.shared - a.shared || a.gap - b.gap || a.k - b.k || a.i - b.i);

  const taken = new Set();
  const pairs = new Map(); // incoming index -> existing index
  options.forEach(({ k, i }) => {
    if (pairs.has(k) || taken.has(i)) return;
    pairs.set(k, i);
    taken.add(i);
  });
  return pairs;
}

// SimpleFIN rows against what's already in the ledger.
//
// A row this same SimpleFIN account already sent is a different transaction —
// the id check said so. One stamped by another SimpleFIN account is from before
// a relink (a bank connection re-added in SimpleFIN comes back with new ids) and
// pairs like a CSV row.
//
// The window: the batch holds what posted since `windowStart`, so a ledger row
// dated inside it has its twin in the batch. A row dated before it usually
// doesn't — its twin posted earlier and wasn't asked for — so it only pairs with
// a transaction that could have been bought before the window too.
function matchSimpleFINToLedger(existing, incoming, windowStart) {
  return pairAcrossSources(existing, incoming, (t, tx) => {
    if (t.simplefin_id && t.simplefin_account === tx.simplefin_account) return null;
    if (windowStart && t.date < windowStart) {
      const { bought, posted } = simplefinRowDates(tx);
      const earliest = bought || addDays(posted, -SIMPLEFIN_POSTING_LAG_DAYS);
      if (earliest >= windowStart) return null;
    }
    return csvToSyncedGap(t.date, tx);
  });
}

// CSV rows against transactions SimpleFIN already brought in — an account that
// was synced, unlinked, and is now getting a CSV. Those CSV rows are skipped.
// Only synced rows dated within the CSV's own span are considered: a history
// file ending the day before syncing began must not lose its last rows to the
// first synced ones.
function matchCSVToSimpleFIN(existing, incoming) {
  const span = new Map(); // account -> [first, last] date in the CSV
  (incoming || []).forEach((tx) => {
    if (!tx || !tx.date || !tx.account_id) return;
    const r = span.get(tx.account_id);
    if (!r) span.set(tx.account_id, [tx.date, tx.date]);
    else {
      if (tx.date < r[0]) r[0] = tx.date;
      if (tx.date > r[1]) r[1] = tx.date;
    }
  });
  return pairAcrossSources(existing, incoming, (t, tx) => {
    if (!t.simplefin_id) return null;
    const r = span.get(t.account_id);
    if (!r || t.date < r[0] || t.date > r[1]) return null;
    return csvToSyncedGap(tx.date, t);
  });
}

// Brings SimpleFIN transactions into the ledger without ever counting one twice:
//   1. an id already in the ledger (for that SimpleFIN account) is skipped;
//   2. the same transaction already imported from CSV is claimed — stamped with
//      its SimpleFIN id so the next sync recognises it by id — rather than added;
//   3. everything else goes through the CSV importer's reconciliation for one
//      job only — settling a bank hold imported earlier into its posted form —
//      and is otherwise added. Matching fields are not treated as a duplicate
//      here; the id already answered that.
// Claimed rows keep their own id, date, description and labels, so every payment
// link and override pointing at them keeps working.
function mergeSimpleFINTransactions(existing, incoming, windowStart = null) {
  const ledger = (existing || []).map((t) => Object.assign({}, t));
  const key = (acct, id) => `${acct}::${id}`;
  const known = new Set(
    ledger.filter((t) => t && t.simplefin_id && t.simplefin_account).map((t) => key(t.simplefin_account, t.simplefin_id))
  );

  let duplicates = 0;
  const fresh = [];
  (incoming || []).forEach((tx) => {
    const k = key(tx.simplefin_account, tx.simplefin_id);
    if (known.has(k)) {
      duplicates++;
      return;
    }
    known.add(k); // a batch repeating an id counts once
    fresh.push(tx);
  });

  const pairs = matchSimpleFINToLedger(ledger, fresh, windowStart);
  pairs.forEach((i, k) => {
    ledger[i].simplefin_account = fresh[k].simplefin_account;
    ledger[i].simplefin_id = fresh[k].simplefin_id;
    if (fresh[k].simplefin_posted) ledger[i].simplefin_posted = fresh[k].simplefin_posted;
  });
  const rest = fresh.filter((_, k) => !pairs.has(k));

  const r = reconcileImport(ledger, rest, { holdsOnly: true });
  return {
    merged: r.merged,
    added: r.added,
    claimed: pairs.size,
    settled: r.updated,
    duplicates: duplicates + r.skipped,
    unresolved: r.unresolved,
    issues: r.issues || []
  };
}

export {
  csvToSyncedGap, matchCSVToSimpleFIN, matchSimpleFINToLedger, mergeSimpleFINTransactions,
  pairAcrossSources, simplefinRowDates
};
