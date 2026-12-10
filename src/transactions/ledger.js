// Keeping the transaction file consistent: merging an import into it, pending
// holds that settled, duplicate ids, and links that moved.

import { FILES } from "../core/constants.js";
import { genId } from "../core/ids.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { debtKey } from "../debts/common.js";

// Repairs transactions that were written with colliding ids. The first record in
// a duplicate group keeps the id, so existing references stay pointed at a real
// transaction; the rest are reassigned.
async function dedupeTransactionIds(app) {
  const txs = await readJSON(app, FILES.transactions, []);
  if (txs.length === 0) return { repaired: 0, missing: 0 };

  const seen = new Set();
  let repaired = 0;
  let missing = 0;

  txs.forEach((t) => {
    if (!t.id) {
      t.id = genId("tx");
      missing++;
      seen.add(t.id);
      return;
    }
    if (seen.has(t.id)) {
      const old = t.id;
      t.id = genId("tx");
      repaired++;
      // A capped fund's transfer partner that pointed back at this row.
      if (t.transfer_pair) {
        const partner = txs.find((x) => x && x.id === t.transfer_pair && x.transfer_pair === old);
        if (partner) partner.transfer_pair = t.id;
      }
    }
    seen.add(t.id);
  });

  if (repaired || missing) await writeJSON(app, FILES.transactions, txs);
  return { repaired, missing };
}

// Collapses a bank hold and its settled charge back into the one transaction
// they always were.
//
// Holds imported before the expected-posting date was read out of the
// Transaction ID carry no date, and the import's pending reconciliation used to
// require a date on both sides. So those holds could never settle: the posted
// charge was filed as a second row and the pair sat in the vault forever. That
// is harmless for the period math — an undated row is outside every window — but
// it quietly breaks payment links, because Apply Payment offered the hold (it
// was the row that existed at the time) and linked THAT id. The posted charge
// stayed unclaimed, so the budget kept asking the user to match a payment they
// had already applied.
//
// Deliberately conservative. A hold is merged only when exactly one settled
// charge could be its other half, and never when the two carry links to
// different obligations; anything else is reported and left alone. Guessing here
// would silently delete a real transaction.
function mergeSettledHolds(transactions, { installmentDebts = [], revolvingDebts = [], fixedExpenses = [], goals = [] } = {}) {
  const rows = (transactions || []).slice();
  const linkOwner = new Map();
  [].concat(installmentDebts || [], revolvingDebts || []).forEach((d) =>
    (d.applied_payments || []).forEach((p) => p && p.tx_id && linkOwner.set(p.tx_id, `debt:${debtKey(d)}`))
  );
  (fixedExpenses || []).forEach((f) =>
    (f.linked_payments || []).forEach((p) => p && p.tx_id && linkOwner.set(p.tx_id, `fixed:${f.id || f.name}`))
  );
  (goals || []).forEach((g) => {
    (g.contributions || []).forEach((c) => c && c.linked_tx_id && linkOwner.set(c.linked_tx_id, `goal:${g.id}`));
    // A sinking fund's rent payment is a link to the same fund.
    (g.linked_payments || []).forEach((p) => p && p.tx_id && linkOwner.set(p.tx_id, `goal:${g.id}`));
  });

  const LEAD_IN = /^(pos hold|hold|pending|pos debit|point of sale withdrawal|recurring withdrawal debit card|withdrawal debit card|debit card purchase|purchase authorized on)[\s,:;-]*/;
  const core = (v) => {
    let s = String(v || "").toLowerCase().trim();
    let prev;
    do {
      prev = s;
      s = s.replace(LEAD_IN, "");
    } while (s !== prev);
    return s.replace(/\s+/g, " ").trim();
  };
  const looksLikeSame = (hold, posted) => {
    if (hold.merchant_raw === posted.merchant_raw) return true;
    const x = core(hold.merchant_raw);
    const y = core(posted.merchant_raw);
    if (!x || !y) return false;
    if (x === y) return true;
    const [short, long] = x.length <= y.length ? [x, y] : [y, x];
    return short.length >= 6 && long.startsWith(short);
  };

  const isHold = (t) => !!(t && (t.pending || !t.date));
  const holds = rows.filter((t) => t && t.id && isHold(t) && Number.isFinite(t.amount));
  const settledRows = rows.filter((t) => t && t.id && !isHold(t));

  const relink = [];
  const drop = new Set();
  const skipped = [];
  // A hold paired with a capped fund's transfer: its partner has to follow it
  // to the posted row, or the pair is broken and the posted row can be paired
  // a second time.
  const pairMoves = new Map();

  holds.forEach((hold) => {
    const matches = settledRows.filter(
      (t) => !drop.has(t.id) && t.account_id === hold.account_id && t.amount === hold.amount && looksLikeSame(hold, t)
    );
    if (matches.length !== 1) {
      if (matches.length > 1 && linkOwner.has(hold.id)) {
        skipped.push(`${hold.merchant_raw || "(no description)"} — ${matches.length} settled charges could be its other half.`);
      }
      return;
    }
    const posted = matches[0];
    const holdOwner = linkOwner.get(hold.id) || null;
    const postedOwner = linkOwner.get(posted.id) || null;
    // Two different obligations each believing they own one of the pair is a
    // real disagreement, not a duplicate. Leave it for the user.
    if (holdOwner && postedOwner && holdOwner !== postedOwner) {
      skipped.push(`${hold.merchant_raw || "(no description)"} — the hold and the posted charge are applied to different things.`);
      return;
    }
    drop.add(hold.id);
    // The settled row is the one to keep: it has the real posting date and the
    // full description. Anything the user set on the hold that the settled row
    // lacks comes across with it.
    const idx = rows.findIndex((t) => t.id === posted.id);
    if (idx >= 0) {
      const keep = Object.assign({}, rows[idx]);
      if (!keep.override_label && hold.override_label) keep.override_label = hold.override_label;
      if (!keep.transfer_pair && hold.transfer_pair) keep.transfer_pair = hold.transfer_pair;
      // Only when the posted row now carries the hold's pair. If it already had
      // one of its own, the hold's partner is left pointing at nothing — a dead
      // pair, free to be paired again — rather than half of a lopsided one.
      if (hold.transfer_pair && keep.transfer_pair === hold.transfer_pair) pairMoves.set(hold.id, posted.id);
      if (hold.excluded_from_debt_payments) keep.excluded_from_debt_payments = true;
      if (!keep.debt_payment_review_status && hold.debt_payment_review_status) {
        keep.debt_payment_review_status = hold.debt_payment_review_status;
      }
      keep.pending = undefined;
      rows[idx] = keep;
    }
    if (holdOwner) relink.push({ from: hold.id, to: posted.id, date: posted.date || null });
  });

  rows.forEach((t, i) => {
    if (t && t.transfer_pair && pairMoves.has(t.transfer_pair)) {
      rows[i] = Object.assign({}, t, { transfer_pair: pairMoves.get(t.transfer_pair) });
    }
  });

  return {
    transactions: rows.filter((t) => !(t && drop.has(t.id))),
    relink,
    merged: drop.size,
    skipped
  };
}

// Runs the hold/settled merge across the vault and repairs the links that
// pointed at the row it removed. Writes only the files that actually changed.
async function repairSettledHolds(app) {
  const transactions = await readJSON(app, FILES.transactions, []);
  if (!transactions.length) return { merged: 0, relinked: 0, skipped: [] };

  const installmentDebts = await readJSON(app, FILES.installmentDebts, []);
  const revolvingDebts = await readJSON(app, FILES.revolvingDebts, []);
  const fixedExpenses = await readJSON(app, FILES.fixedExpenses, []);
  const goals = await readJSON(app, FILES.savingsGoals, []);

  const result = mergeSettledHolds(transactions, {
    installmentDebts,
    revolvingDebts,
    fixedExpenses,
    goals
  });

  // Runs whether or not anything merged: a duplicate link can exist on its own,
  // from applying both the hold and the posted charge to the same obligation.
  let relinked = 0;
  let deduped = 0;
  [
    [installmentDebts, "applied_payments"],
    [revolvingDebts, "applied_payments"],
    [fixedExpenses, "linked_payments"],
    [goals, "contributions"],
    [goals, "linked_payments"]
  ].forEach(([records, field]) => {
    const r = applyTransactionRelinks(records, result.relink, field);
    relinked += r.moved;
    deduped += r.deduped;
  });

  if (result.merged) await writeJSON(app, FILES.transactions, result.transactions);
  if (relinked || deduped) {
    await writeJSON(app, FILES.installmentDebts, installmentDebts);
    await writeJSON(app, FILES.revolvingDebts, revolvingDebts);
    await writeJSON(app, FILES.fixedExpenses, fixedExpenses);
    await writeJSON(app, FILES.savingsGoals, goals);
  }
  return { merged: result.merged, relinked, deduped, skipped: result.skipped };
}

// Points every stored payment link at the surviving transaction id, then drops
// links that have become duplicates of each other. Mirrors the three ledgers the
// ownership index reads, so a repaired link is visible to every subsystem at
// once.
//
// The dedupe is not housekeeping. One transaction can only have paid a given
// obligation once, so two links to the same id mean the amount is counted twice
// against the balance — which is how a $24.37 installment ended up recorded as
// $48.74 paid, rolling its due date forward a cycle early. That can happen
// without any merge at all: the user applies the bank hold, the charge posts as
// a second row, and they apply that too.
function applyTransactionRelinks(records, relink, field) {
  const map = new Map((relink || []).map((r) => [r.from, r.to]));
  // A payment applied while it was an undated hold takes the settled row's
  // date. Left undated it would count as "today" forever — for a loan, every
  // later month's payment, and again after every re-anchor.
  const dates = new Map((relink || []).filter((r) => r.date).map((r) => [r.to, r.date]));
  const key = field === "contributions" ? "linked_tx_id" : "tx_id";
  let moved = 0;
  let deduped = 0;

  (records || []).forEach((rec) => {
    if (!rec || !Array.isArray(rec[field])) return;

    if (map.size) {
      rec[field].forEach((entry) => {
        if (!entry) return;
        const next = map.get(entry[key]);
        if (next) {
          entry[key] = next;
          if (field === "applied_payments" && !entry.date && dates.get(next)) entry.date = dates.get(next);
          moved++;
        }
      });
    }

    // Keep the entry that carries a date — it came from the settled charge and
    // is the one with real provenance.
    const best = new Map();
    rec[field].forEach((entry) => {
      if (!entry || !entry[key]) return;
      const seen = best.get(entry[key]);
      if (!seen) best.set(entry[key], entry);
      else if (!seen.date && entry.date) best.set(entry[key], entry);
    });
    const kept = rec[field].filter((entry) => !entry || !entry[key] || best.get(entry[key]) === entry);
    if (kept.length !== rec[field].length) {
      deduped += rec[field].length - kept.length;
      rec[field] = kept;
    }
  });
  return { moved, deduped };
}

// Backfills a stable id on any record missing one (e.g. fixed expenses added
// before the "Mark as Paid" feature existed). Without this, id-based lookups
// can match the wrong record since `undefined === undefined` is true.
async function ensureIds(app, filePath, prefix) {
  const items = await readJSON(app, filePath, []);
  let changed = false;
  const seen = new Set();
  items.forEach((item) => {
    // An id another record already has (an entry copied by hand) would send every
    // apply, undo and edit to the first of them, so the later one gets its own.
    if (!item.id || seen.has(item.id)) {
      item.id = genId(prefix);
      changed = true;
    }
    seen.add(item.id);
  });
  if (changed) await writeJSON(app, filePath, items);
  return items;
}

function sameTxFields(a, b) {
  return (
    a.date === b.date &&
    a.merchant_raw === b.merchant_raw &&
    a.amount === b.amount &&
    a.account_id === b.account_id
  );
}

// Reconciles a fresh bank export against transactions already stored in the
// tracker. Exact duplicates are ignored. A settled charge can replace its
// earlier pending version while preserving the existing transaction id and any
// user-applied metadata. Ambiguous pending matches are deliberately left
// unresolved instead of guessing; the import UI keeps the source CSV so the
// user can review those rows.
//
// `holdsOnly` is for a source that identifies its transactions itself (SimpleFIN
// ids): identical fields then prove nothing — two same-price fares on one day
// are two charges — so only a bank hold waiting to settle is matched.
function reconcileImport(existing, incoming, { holdsOnly = false } = {}) {
  const merged = (existing || []).map((t) => Object.assign({}, t));
  let added = 0;
  let updated = 0;
  let skipped = 0;
  let unresolved = 0;
  const issues = [];

  const describe = (tx) =>
    `${tx && tx.date ? tx.date : "undated"} · ${tx && tx.merchant_raw ? tx.merchant_raw : "(no description)"} · ` +
    `$${Math.abs(Number(tx && tx.amount) || 0).toFixed(2)}`;

  const calendarDistance = (a, b) => {
    const parse = (s) => {
      const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
      return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
    };
    const left = parse(a);
    const right = parse(b);
    return Number.isFinite(left) && Number.isFinite(right) ? Math.abs(Math.round((right - left) / 86400000)) : Infinity;
  };

  // A stored hold may carry no date at all. The bank leaves both date columns
  // empty until a charge settles, and rows imported before the expected-posting
  // date was read out of the Transaction ID have nothing else to fall back on.
  //
  // Those rows must still be recognised as holds, or they can never settle: both
  // matchers below used to require a date on BOTH sides, so an undated hold was
  // unreachable and its posted twin was filed as a second, separate charge. Any
  // payment link made against the hold then pointed at a row the budget no
  // longer treated as real, which is how an applied BNPL payment could keep
  // showing up as unmatched.
  const isHold = (t) => !!(t && (t.pending || !t.date));

  // Dates only constrain the match when both rows actually have one.
  const datesCompatible = (a, b) => !a.date || !b.date || calendarDistance(a.date, b.date) <= 3;

  // Banks truncate a hold's description and rewrite it on posting:
  //   "POS Hold, ZIP* BEST BUY"
  //   "Withdrawal Debit Card ZIP* BEST BUY 183-37823729 NY Date 09/08/26 ..."
  // Strip the boilerplate lead-in and the hold's text is a prefix of the posted
  // one. Requiring a decent run of characters keeps "POS Hold, SQ *" from
  // swallowing an unrelated charge.
  const LEAD_IN = /^(pos hold|hold|pending|pos debit|point of sale withdrawal|recurring withdrawal debit card|withdrawal debit card|debit card purchase|purchase authorized on)[\s,:;-]*/;
  const merchantCore = (v) => {
    let s = String(v || "").toLowerCase().trim();
    let prev;
    do {
      prev = s;
      s = s.replace(LEAD_IN, "");
    } while (s !== prev);
    return s.replace(/\s+/g, " ").trim();
  };
  const sameMerchant = (a, b) => {
    if (a.merchant_raw === b.merchant_raw) return true;
    const x = merchantCore(a.merchant_raw);
    const y = merchantCore(b.merchant_raw);
    if (!x || !y) return false;
    if (x === y) return true;
    const [short, long] = x.length <= y.length ? [x, y] : [y, x];
    return short.length >= 6 && long.startsWith(short);
  };

  const samePendingCore = (a, b) =>
    !!a && !!b && a.account_id === b.account_id && a.amount === b.amount && sameMerchant(a, b) && datesCompatible(a, b);

  // The loose matcher only WITHHOLDS a row for review, so it deliberately keeps
  // the original requirement that both sides carry a date. With no date and no
  // merchant agreement it would be matching on amount alone, which is weak
  // enough to hold back a legitimate new charge.
  const samePendingLoose = (a, b) =>
    !!a &&
    !!b &&
    a.account_id === b.account_id &&
    a.amount === b.amount &&
    !!a.date &&
    !!b.date &&
    calendarDistance(a.date, b.date) <= 3;

  const settlePendingAt = (idx, tx) => {
    const prev = merged[idx];
    merged[idx] = Object.assign({}, prev, tx, {
      id: prev.id || tx.id,
      // Never discard a deliberate one-off category override when a pending
      // bank hold is replaced by its settled form.
      override_label: prev.override_label || tx.override_label || null
    });
    // `pending: undefined` is omitted by JSON.stringify, which is exactly what
    // we want once the settled transaction replaces the hold.
    if (!tx.pending) merged[idx].pending = undefined;
    updated++;
  };

  for (const tx of incoming || []) {
    if (!tx || !tx.date || !tx.account_id || !Number.isFinite(tx.amount) || tx.amount === 0) {
      unresolved++;
      issues.push(`Unresolved row: ${describe(tx)} — missing/invalid date, account, or amount.`);
      continue;
    }

    const exactIdx = merged.findIndex((t) => (!holdsOnly || isHold(t)) && sameTxFields(t, tx));
    if (exactIdx >= 0) {
      const prev = merged[exactIdx];
      if (isHold(prev) && !tx.pending) settlePendingAt(exactIdx, tx);
      else skipped++;
      continue;
    }

    // Settled transactions may post a day or two away from the bank's expected
    // pending date. Reconcile only when there is one unambiguous candidate.
    if (!tx.pending) {
      const pendingExact = [];
      merged.forEach((t, i) => {
        if (isHold(t) && samePendingCore(t, tx)) pendingExact.push(i);
      });

      // A source with ids can't leave a charge waiting on review: the same posted
      // charge comes back at every sync and would stop on the same hold each
      // time, forever. So it settles the closest hold it could be — among holds
      // of the same amount on the same account, which one changes no total.
      if (holdsOnly) {
        const pool = pendingExact.length ? pendingExact : [];
        if (!pool.length) {
          merged.forEach((t, i) => {
            if (isHold(t) && samePendingLoose(t, tx)) pool.push(i);
          });
        }
        if (pool.length) {
          const dist = (i) => {
            const d = calendarDistance(merged[i].date, tx.date);
            return Number.isFinite(d) ? d : 1e6;
          };
          settlePendingAt(pool.slice().sort((a, b) => dist(a) - dist(b) || a - b)[0], tx);
          continue;
        }
      }

      if (pendingExact.length === 1) {
        settlePendingAt(pendingExact[0], tx);
        continue;
      }
      if (pendingExact.length > 1) {
        unresolved++;
        issues.push(
          `Ambiguous pending match: ${describe(tx)} matched ${pendingExact.length} existing pending rows. Nothing was guessed.`
        );
        continue;
      }

      // Same account/amount/date neighborhood but a changed description is
      // suspicious enough to require review rather than silently creating what
      // could be a duplicate settled charge.
      const pendingLoose = [];
      merged.forEach((t, i) => {
        if (isHold(t) && samePendingLoose(t, tx)) pendingLoose.push(i);
      });
      if (pendingLoose.length > 0) {
        unresolved++;
        issues.push(
          `Possible pending match needs review: ${describe(tx)} has ${pendingLoose.length} nearby pending row(s) with the same amount but a different description.`
        );
        continue;
      }
    }

    merged.push(Object.assign({}, tx));
    added++;
  }

  return { merged, added, updated, skipped, unresolved, issues };
}

export {
  applyTransactionRelinks, dedupeTransactionIds, ensureIds, mergeSettledHolds, reconcileImport,
  repairSettledHolds, sameTxFields
};
