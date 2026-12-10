// Credit cards: the balance is the anchor plus the card's own activity since.

import { stampBalance } from "../budget/balance-source.js";
import { FILES } from "../core/constants.js";
import { isISODateString, todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";

// Balances are DERIVED, never mutated in place:
//   current balance = balance_anchor.amount - sum(applied_payments)
// Each applied payment records its transaction id, so re-importing the same CSV
// can never double-count it. "Edit Balance" resets the anchor and clears the
// ledger, which is the escape hatch when reality and the math disagree.
// A credit card, as opposed to a BNPL plan. The distinction matters because a
// BNPL plan only ever amortizes down, while a card's balance moves in BOTH
// directions — which the anchor-minus-payments model alone cannot express.
function isRevolvingDebt(debt) {
  return !!(debt && !debt.provider && debt.account_id);
}

// Charges and payments posted to the CARD ITSELF since its balance was anchored.
//
// Keyed strictly on the card's own account_id. A card payment appears twice in
// the ledger — negative on the checking side, positive on the card side, a day
// or two apart with different transaction ids — so widening this by merchant or
// amount would subtract every payment twice.
//
// Sign convention on a card account: a purchase is money out (negative), a
// payment or refund is money in (positive).
function cardActivitySince(debt, transactions) {
  const empty = { charges: 0, payments: 0, chargeCount: 0, paymentCount: 0, since: null, latest: null };
  if (!debt || !debt.account_id) return empty;
  const since = debt.balance_anchor ? debt.balance_anchor.date : null;
  if (!since) return empty;

  let charges = 0;
  let payments = 0;
  let chargeCount = 0;
  let paymentCount = 0;
  let latest = null;

  (transactions || []).forEach((t) => {
    if (!t || !t.date || t.account_id !== debt.account_id) return;
    // Strictly after: a balance read on the anchor date already includes that
    // day's posted activity.
    if (t.date <= since) return;
    if (!Number.isFinite(t.amount) || t.amount === 0) return;
    if (t.amount < 0) {
      charges = round2(charges + Math.abs(t.amount));
      chargeCount++;
    } else {
      payments = round2(payments + t.amount);
      paymentCount++;
    }
    if (!latest || t.date > latest) latest = t.date;
  });

  return { charges, payments, chargeCount, paymentCount, since, latest };
}

// What a card actually owes, and the seam the figure came from.
//
// The balance is anchored to a number the user can look up, then moved by the
// activity imported since. Both halves are returned rather than just the total,
// because the card and checking statements import on different cadences — the
// anchor can be days ahead of the transactions or behind them, and a silent
// single number gives no way to tell which.
//
// applied_payments deliberately does NOT reduce a card balance once the card
// ledger is driving it: that ledger already contains every payment as a credit,
// and Apply Payment normally records the CHECKING-side leg, which is a
// different transaction. Counting both subtracts each payment twice.
// applied_payments still does its other job — crediting the billing cycle's
// minimum — which is independent of the balance.
//
// With no imported card activity at all there is nothing to derive from, so it
// falls back to the original anchor-minus-payments figure rather than reporting
// a balance that ignores known payments.
function cardBalanceState(debt, transactions) {
  const anchor = debt && debt.balance_anchor ? round2(debt.balance_anchor.amount || 0) : 0;
  const anchorDate = debt && debt.balance_anchor ? debt.balance_anchor.date : null;
  // Only payments made AFTER the anchor can reduce it — an anchor is a
  // point-in-time balance that already reflects everything before it. Without
  // this, re-anchoring a card to its real balance would immediately subtract
  // payments that figure already included. Dateless payments are pending bank
  // holds and count as current, matching paidForCycle.
  const applied = round2(
    (debt.applied_payments || [])
      .filter((p) => p && (!anchorDate || !p.date || p.date > anchorDate))
      .reduce((s, p) => s + Math.abs(p.amount || 0), 0)
  );
  const activity = cardActivitySince(debt, transactions);
  const derived = !!(activity.since && (activity.chargeCount > 0 || activity.paymentCount > 0));
  const balance = derived
    ? Math.max(0, round2(anchor + activity.charges - activity.payments))
    : Math.max(0, round2(anchor - applied));
  return Object.assign({ anchor, applied, balance, derived }, activity);
}

// Re-anchors a card debt to a balance the user just stated, and keeps the
// account record holding the same figure. These lived in two files with an
// account_id between them that nothing ever read, so editing the balance in one
// place left the other showing a number from weeks ago.
//
// applied_payments is deliberately KEPT: it no longer reduces a card balance,
// but it still credits the billing cycle's minimum, and wiping it would make a
// minimum you already paid reappear as due.
// `asOf` is the date the balance was true as of — a bank feed reports its own,
// which can be a day behind. Card activity is counted strictly after it.
async function reanchorCardBalance(app, accountId, newBalance, asOf = null) {
  if (!accountId) return false;
  const today = asOf && isISODateString(asOf) ? asOf : todayLocal();
  const amount = round2(newBalance);
  let touched = false;

  const accounts = await readJSON(app, FILES.accounts, []);
  const ai = accounts.findIndex((a) => a.id === accountId);
  if (ai >= 0 && round2(accounts[ai].current_balance ?? 0) !== amount) {
    accounts[ai].current_balance = amount;
    stampBalance(accounts[ai], "manual");
    await writeJSON(app, FILES.accounts, accounts);
    touched = true;
  }

  const revolving = await readJSON(app, FILES.revolvingDebts, []);
  const di = revolving.findIndex((d) => d.account_id === accountId);
  if (di >= 0) {
    revolving[di].balance_anchor = { amount, date: today };
    // The record used to carry a third copy of the balance here. The anchor and
    // the account record are the two real sources; a third that nothing read
    // only looked authoritative.
    delete revolving[di].current_balance;
    await writeJSON(app, FILES.revolvingDebts, revolving);
    touched = true;
  }
  return touched;
}

export { cardActivitySince, cardBalanceState, isRevolvingDebt, reanchorCardBalance };
