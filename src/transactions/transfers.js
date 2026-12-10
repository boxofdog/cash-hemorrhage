// Money moving between your own accounts. Pairs are suggested; you confirm
// them, and can undo them.

import { daysBetween } from "../core/dates.js";

// What a transfer between your own accounts is called: a phrase that names an
// account, not a bare word. "To Savings 00", "Transfer from SAV x1234", "Internal
// Transfer". Bare words matched too much — "SHARE DRAFT" is a credit-union
// cheque, "SAV-ON" a pharmacy, "INTERNAL REVENUE" the IRS, and "Online Transfer
// to Smith J" a payment to a person. Used only to accept an uncategorised half
// as a transfer; see pairFundTransfers.
const TRANSFER_WORDS = new RegExp(
  [
    "\\b(?:to|from)\\s+(?:share|shr|sav|savings|chk|checking)\\b",
    "\\b(?:transfer|xfer|trnsfr|tfr)\\b.*\\b(?:share|shr|sav|savings|chk|checking|acct|account)\\b",
    "\\b(?:transfer|xfer|trnsfr|tfr)\\b.*(?:\\bx+|\\*+)\\d{2,}\\b",
    "\\binternal\\s+(?:transfer|xfer)\\b",
    "\\bbetween\\s+(?:my\\s+)?accounts\\b"
  ].join("|"),
  "i"
);

// Person-to-person and wire payments can use the same words, and are spending.
const P2P_WORDS = /\b(zelle|venmo|cash ?app|paypal|apple ?cash|square cash|wire)\b/i;

// A deposit into the fund's account that is plainly pay, not a transfer.
const PAY_WORDS = /\b(payroll|direct dep|dir dep|salary|paycheck)\b/i;

// Whether a transfer pair still stands: both rows exist, point at each other,
// and are still filed alike. Relabelling either half (a mis-pair the user
// corrected) ends it, so it stops counting as a move and stops hiding the row
// from Mark Paid and the other candidate lists. The fields are left in place;
// a dead pair is simply ignored.
function livePairPartner(t, byId) {
  if (!t || !t.transfer_pair) return null;
  const partner = byId.get(t.transfer_pair);
  if (!partner || partner.transfer_pair !== t.id) return null;
  if ((partner.resolved_category || "") !== (t.resolved_category || "")) return null;
  return partner;
}

//
// Money moved from one of your accounts to another shows up twice: -$200 in
// one, +$200 in the other, a day or so apart. Neither half is spending or
// income. The plugin finds halves that match — the same amount to the cent,
// opposite signs, different accounts, within TRANSFER_REVIEW_DAYS — but only
// suggests them: a real purchase can come to exactly what a transfer did, so
// every pair waits for you to say it's a transfer. A confirmed pair is filed as
// a transfer on both sides and kept off the transaction list; a pair you say
// isn't one is never suggested again.
const TRANSFER_REVIEW_DAYS = 5;

function readsLikeTransfer(t) {
  const d = String((t && t.merchant_raw) || "");
  return TRANSFER_WORDS.test(d) && !P2P_WORDS.test(d);
}

// Kept off the transaction list: half of a confirmed pair, or a single row you
// marked as a transfer whose other half isn't in the plugin.
function isHiddenTransfer(t, byId) {
  return !!(t && (t.transfer_single || livePairPartner(t, byId)));
}

function notTransferTogether(a, b) {
  return (a.not_transfer_with || []).includes(b.id) || (b.not_transfer_with || []).includes(a.id);
}

// Pairs worth asking about, newest first. Each row is offered in one pair at
// most: nearest dates first, then a pair whose descriptions both read like a
// transfer ("To Savings 01", "Online Transfer from CHK"). `likely` marks those;
// they're the only ones "confirm all" takes. A row you've marked as a transfer
// on its own is offered with a half that arrives later. With `accounts`, a
// charge on a credit card is never offered: money leaving a card for one of
// your accounts would be a cash advance, and every purchase that happened to
// match a deposit would otherwise be asked about. Payments into a card are.
function transferCandidates(transactions, accounts = null) {
  const cards = new Set((accounts || []).filter((a) => a && a.type === "credit_card").map((a) => a.id));
  const txs = (transactions || []).filter((t) => t && t.id);
  const byId = new Map(txs.map((t) => [t.id, t]));
  const usable = (t) =>
    !!t.date && !t.pending && Number.isFinite(t.amount) && t.amount !== 0 && !!t.account_id && !livePairPartner(t, byId);
  const buckets = new Map();
  txs.filter(usable).forEach((t) => {
    const k = Math.round(Math.abs(t.amount) * 100);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(t);
  });
  const found = [];
  buckets.forEach((rows) => {
    const outs = rows.filter((t) => t.amount < 0 && !cards.has(t.account_id));
    const ins = rows.filter((t) => t.amount > 0);
    outs.forEach((o) =>
      ins.forEach((i) => {
        if (o.account_id === i.account_id || notTransferTogether(o, i)) return;
        const gap = Math.abs(daysBetween(o.date, i.date));
        if (!(gap <= TRANSFER_REVIEW_DAYS)) return;
        found.push({ out: o, in: i, gap, likely: readsLikeTransfer(o) && readsLikeTransfer(i) });
      })
    );
  });
  found.sort((a, b) => a.gap - b.gap || (b.likely ? 1 : 0) - (a.likely ? 1 : 0) || (a.out.id < b.out.id ? -1 : 1) || (a.in.id < b.in.id ? -1 : 1));
  const used = new Set();
  const out = [];
  found.forEach((c) => {
    if (used.has(c.out.id) || used.has(c.in.id)) return;
    used.add(c.out.id);
    used.add(c.in.id);
    out.push(c);
  });
  const latest = (c) => (c.out.date > c.in.date ? c.out.date : c.in.date);
  return out.sort((a, b) => (latest(a) < latest(b) ? 1 : latest(a) > latest(b) ? -1 : 0));
}

// "Transfer" for a move between your own accounts, unless you've made a
// category by that name that counts as spending — then the next free name.
function accountTransferCategory(categoryMeta) {
  const byName = new Map((categoryMeta || []).filter((c) => c && c.name).map((c) => [c.name, c]));
  for (let n = 1; n < 50; n++) {
    const name = n === 1 ? "Transfer" : n === 2 ? "Account Transfer" : `Account Transfer ${n - 1}`;
    const c = byName.get(name);
    if (!c) return { name, create: true };
    if (c.is_transfer) return { name, create: false };
  }
  return { name: "Transfer (between accounts)", create: true };
}

// What a confirmed transfer is filed under. Money into a card is paying it, so
// it's the card's payment category — that's what the Debts tab and the payment
// matching read. Otherwise a transfer category one half is already filed under
// (Savings, say) is kept, so both halves agree; otherwise Transfer.
function transferCategoryFor(rows, { accounts = [], revolvingDebts = [], categoryMeta = [] } = {}) {
  const card = rows.map((t) => (accounts || []).find((a) => a && a.id === t.account_id)).find((a) => a && a.type === "credit_card");
  if (card) {
    const debt = (revolvingDebts || []).find((d) => d && d.account_id === card.id);
    const name = (debt && debt.payment_category) || "Credit Card Payment";
    return { name, create: !(categoryMeta || []).some((c) => c && c.name === name) };
  }
  const debtCats = new Set(["Credit Card Payment", "BNPL"].concat((revolvingDebts || []).map((d) => d && d.payment_category).filter(Boolean)));
  const transferNames = new Set((categoryMeta || []).filter((c) => c && c.is_transfer && !debtCats.has(c.name)).map((c) => c.name));
  const already = rows.map((t) => t.resolved_category).find((c) => transferNames.has(c));
  if (already) return { name: already, create: false };
  return accountTransferCategory(categoryMeta);
}

// Files a row as a transfer, remembering what you'd labelled it so undoing it
// puts that back.
function fileAsTransfer(t, category) {
  if (!("transfer_prev_label" in t)) t.transfer_prev_label = t.override_label || null;
  t.override_label = category;
  t.resolved_category = category;
}

// Confirms two rows (by id) as one transfer. Changes `transactions` in place.
function confirmTransferPair(transactions, outId, inId, category) {
  const o = (transactions || []).find((t) => t && t.id === outId);
  const i = (transactions || []).find((t) => t && t.id === inId);
  if (!o || !i || o === i) return false;
  [o, i].forEach((t) => {
    fileAsTransfer(t, category);
    delete t.transfer_single;
  });
  o.transfer_pair = i.id;
  i.transfer_pair = o.id;
  return true;
}

// Undoes a transfer, for the row and its other half: what you'd labelled them
// comes back (a pair the plugin filed for a capped fund keeps its label — it
// had none of yours to restore), they're no longer paired, and they won't be
// suggested together again. The caller re-runs categorisation.
function undoTransfer(transactions, id) {
  const t = (transactions || []).find((x) => x && x.id === id);
  if (!t) return [];
  const partner = t.transfer_pair ? (transactions || []).find((x) => x && x.id === t.transfer_pair && x.transfer_pair === t.id) : null;
  const rows = [t, partner].filter(Boolean);
  rows.forEach((r) => {
    if ("transfer_prev_label" in r) {
      if (r.transfer_prev_label) r.override_label = r.transfer_prev_label;
      else delete r.override_label;
      delete r.transfer_prev_label;
    }
    delete r.transfer_pair;
    delete r.transfer_single;
  });
  if (partner) {
    t.not_transfer_with = [...new Set((t.not_transfer_with || []).concat(partner.id))];
    partner.not_transfer_with = [...new Set((partner.not_transfer_with || []).concat(t.id))];
  }
  return rows;
}

// Whether a row is a transfer: half of a confirmed pair, one marked as a
// transfer, or filed under a transfer category. The same test as "Hide
// transfers" on the Transactions list.
function transferTester(allTx, categoryMeta = []) {
  const byId = new Map((allTx || []).filter((t) => t && t.id).map((t) => [t.id, t]));
  const cats = new Set((categoryMeta || []).filter((c) => c && c.is_transfer).map((c) => c.name));
  return (t) => isHiddenTransfer(t, byId) || cats.has(t.resolved_category);
}

export {
  accountTransferCategory, confirmTransferPair, fileAsTransfer, isHiddenTransfer, livePairPartner,
  notTransferTogether, P2P_WORDS, PAY_WORDS, readsLikeTransfer, TRANSFER_REVIEW_DAYS,
  TRANSFER_WORDS, transferCandidates, transferCategoryFor, transferTester, undoTransfer
};
