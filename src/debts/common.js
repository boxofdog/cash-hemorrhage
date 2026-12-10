// What every debt has: a balance, a key, a label, its payment categories.

import { FILES } from "../core/constants.js";
import { todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { cardBalanceState, isRevolvingDebt } from "./credit-cards.js";
import { isLoan, LOAN_TYPES, loanState, loanType } from "./loans.js";

// Pass `transactions` to get a card's live balance. Without them — or for a BNPL
// plan, where it would be wrong — this is the original anchor-minus-payments
// figure, so every existing call site keeps its old behavior until threaded.
function debtBalance(debt, transactions = null) {
  if (isLoan(debt)) return loanState(debt).balance;
  if (transactions && isRevolvingDebt(debt)) return cardBalanceState(debt, transactions).balance;
  const anchorAmt = debt.balance_anchor ? debt.balance_anchor.amount : 0;
  const anchorDate = debt.balance_anchor ? debt.balance_anchor.date : null;
  // A balance typed on a date already reflects every payment made before it, as
  // a loan's and a card's do. Such a payment still counts toward the
  // installment it paid (see paidForCycle); it just doesn't come off again.
  const applied = (debt.applied_payments || [])
    .filter((p) => p && (!anchorDate || !p.date || p.date >= anchorDate))
    .reduce((s, p) => s + Math.abs(p.amount), 0);
  return Math.max(0, round2(anchorAmt - applied));
}

function debtLabel(debt) {
  return debt.provider || debt.account_id || "Unnamed debt";
}

// Stable identity for a debt. Keyed on its own id; the name-derived form is
// only a fallback for a record that hasn't been through ensureIds yet. Deriving
// identity from the provider name meant renaming a plan orphaned everything
// that pointed at it — the same lesson as transaction ids in 1.0.0.
function debtKey(debt) {
  if (debt && debt.id) return debt.id;
  return debt.provider ? `bnpl:${debt.provider}` : `cc:${debt.account_id}`;
}

function totalDebt(revolving, installment, transactions = null) {
  return round2(
    revolving.reduce((s, d) => s + debtBalance(d, transactions), 0) +
      installment.reduce((s, d) => s + debtBalance(d), 0)
  );
}

// Backfills the anchor/ledger fields onto debts created before this model existed.
async function ensureDebtAnchors(app) {
  const today = todayLocal();
  let changed = false;

  const revolving = await readJSON(app, FILES.revolvingDebts, []);
  revolving.forEach((d) => {
    if (!d.payment_category) {
      d.payment_category = "Credit Card Payment";
      changed = true;
    }
    if (!d.balance_anchor) {
      d.balance_anchor = { amount: d.current_balance || 0, date: today };
      changed = true;
    }
    if (!d.applied_payments) d.applied_payments = [];
  });
  if (changed) await writeJSON(app, FILES.revolvingDebts, revolving);

  changed = false;
  const installment = await readJSON(app, FILES.installmentDebts, []);
  installment.forEach((d) => {
    // payment_category is what tells the resolver a category is debt-class
    // money. Plans created before the field existed have none, so a single
    // legacy plan could leave its whole category reading as ordinary spending.
    if (!d.payment_category) {
      d.payment_category = isLoan(d) ? LOAN_TYPES[loanType(d)].category : "BNPL";
      changed = true;
    }
    if (!d.balance_anchor) {
      const amt = (d.installment_amount || 0) * (d.remaining_installments || 0);
      d.balance_anchor = { amount: round2(amt), date: today };
      changed = true;
    }
    if (!d.applied_payments) d.applied_payments = [];
  });
  if (changed) await writeJSON(app, FILES.installmentDebts, installment);

  return { revolving, installment };
}

// Transactions that look like they could pay down this debt: money out, not
// already applied to ANY debt, and (when the debt names a payment category)
// matching that category.
// Categories a debt payment could plausibly live in. Anything outside this set
// (Groceries, Gas, Retail...) is never offered, so routine spending can't be
// mistakenly applied against a balance.
function debtPaymentCategories(debt, categoryMeta) {
  // Uncategorized is included deliberately: a real payment that hasn't been
  // labeled yet would otherwise be invisible here. It's a small share of rows.
  const allowed = new Set(["BNPL", "Credit Card Payment", "Uncategorized"]);
  if (debt && debt.payment_category) allowed.add(debt.payment_category);
  (categoryMeta || []).forEach((c) => {
    if (c.is_transfer && c.name) allowed.add(c.name);
  });
  return allowed;
}

export { debtBalance, debtKey, debtLabel, debtPaymentCategories, ensureDebtAnchors, totalDebt };
