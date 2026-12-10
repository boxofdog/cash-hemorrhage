// Which transactions could be the payment for a bill or a debt.

import { addDays, daysBetween } from "../core/dates.js";
import { debtPaymentCategories } from "../debts/common.js";
import { isLoan, loanMatchFrom } from "../debts/loans.js";
import { displayMerchant } from "./categorization.js";
import { candidateClassAllowed, completeOwnership } from "./ownership.js";
import { livePairPartner } from "./transfers.js";

// Outgoing transactions that match what's typed, newest first, for the "not
// listed?" search under Apply payment. Nothing is guessed about category or
// amount; that's the point of it.
function searchDebits(transactions, { query = "", notBefore = null, excludeIds = null, limit = 20, rules = [] } = {}) {
  const skip = excludeIds instanceof Set ? excludeIds : new Set(excludeIds || []);
  const byId = new Map((transactions || []).filter((t) => t && t.id).map((t) => [t.id, t]));
  const q = String(query || "").trim().toLowerCase();
  const amountQ = q.replace(/[$,\s]/g, "");
  return (transactions || [])
    .filter((t) => t && t.id && Number.isFinite(t.amount) && t.amount < 0 && !skip.has(t.id))
    .filter((t) => !livePairPartner(t, byId))
    .filter((t) => !notBefore || !t.date || t.date >= notBefore)
    .filter((t) => {
      if (!q) return true;
      const text = `${t.merchant_raw || ""} ${displayMerchant(t.merchant_raw, rules)} ${t.resolved_category || ""}`.toLowerCase();
      return text.includes(q) || (!!amountQ && Math.abs(t.amount).toFixed(2).includes(amountQ));
    })
    .sort((a, b) => (a.date || "") < (b.date || "") ? 1 : (a.date || "") > (b.date || "") ? -1 : 0)
    .slice(0, limit);
}

// One candidate finder behind every "which transaction was this?" flow.
//
// The three call sites — debt payments, fixed-expense payments, savings
// contributions — were each doing the same job with a different idea of what
// "unclaimed" means. Debt suggestions excluded only debt-linked transactions,
// so a payment already linked to a fixed expense or a savings goal could still
// be offered as a debt payment and claimed a second time.
//
// Exclusion now comes from the ownership index, which already knows what every
// transaction settles, so it cannot drift per call site again.
function findCandidateTransactions({
  transactions = [],
  ownership = null,
  excludeIds = null,
  notBefore = null,
  categories = null,
  near = null,
  windowDays = null,
  targetAmount = null,
  exactAmount = false,
  reviewGate = false,
  rank = "amount",
  forClass = null,
  limit = 0
}) {
  const extra = excludeIds instanceof Set ? excludeIds : new Set(excludeIds || []);
  let accountedElsewhere = 0;
  // A half of a transfer paired with a capped fund's account is money moved
  // into or out of that fund. It paid no bill and no debt, and counting it
  // toward a goal as well would count the same dollars twice. Only a pair that
  // still stands hides a row; one the user has relabelled no longer does.
  const byId = new Map((transactions || []).filter((t) => t && t.id).map((t) => [t.id, t]));

  let out = (transactions || [])
    .filter((t) => t && t.id && t.amount < 0)
    .filter((t) => !livePairPartner(t, byId))
    // Anything already settling an obligation belongs to that obligation.
    .filter((t) => !(ownership && ownership.settlementOf(t)))
    .filter((t) => !extra.has(t.id))
    // Already the right KIND of money for some other obligation. Counted so the
    // caller can say "those are accounted for elsewhere" instead of showing a
    // bare empty list.
    .filter((t) => {
      if (!ownership || !forClass) return true;
      if (candidateClassAllowed(ownership.classOf(t), forClass)) return true;
      accountedElsewhere++;
      return false;
    });

  if (reviewGate) {
    // "Already applied" is an explicit assertion that the balance reflects this
    // payment; "not a payment" that it never was one. Both hide it for good.
    out = out
      .filter((t) => t.debt_payment_review_status !== "already_applied")
      .filter((t) => !t.excluded_from_debt_payments);
  }
  if (notBefore) out = out.filter((t) => !t.date || t.date >= notBefore);
  if (categories) out = out.filter((t) => categories.has(t.resolved_category || ""));
  if (near && windowDays) {
    const from = addDays(near, -windowDays);
    const to = addDays(near, windowDays);
    out = out.filter((t) => t.date && t.date >= from && t.date <= to);
  }
  if (exactAmount && targetAmount != null) {
    out = out.filter((t) => Math.abs(Math.abs(t.amount) - Math.abs(targetAmount)) < 0.005);
  }

  const byDate = (a, b) => {
    if (!near) return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
    return Math.abs(daysBetween(near, a.date || near)) - Math.abs(daysBetween(near, b.date || near));
  };

  out.sort((a, b) => {
    if (rank === "category") {
      // Known payment categories first, unlabelled guesses after.
      const aUnk = (a.resolved_category || "Uncategorized") === "Uncategorized" ? 1 : 0;
      const bUnk = (b.resolved_category || "Uncategorized") === "Uncategorized" ? 1 : 0;
      if (aUnk !== bUnk) return aUnk - bUnk;
      return byDate(a, b);
    }
    if (rank === "amount" && targetAmount != null) {
      const da = Math.abs(Math.abs(a.amount) - Math.abs(targetAmount));
      const db = Math.abs(Math.abs(b.amount) - Math.abs(targetAmount));
      if (Math.abs(da - db) > 0.005) return da - db;
    }
    return byDate(a, b);
  });

  const result = limit > 0 ? out.slice(0, limit) : out;
  // Metadata for the empty state, hidden so spreads and JSON ignore it.
  Object.defineProperty(result, "accountedElsewhere", {
    value: accountedElsewhere,
    enumerable: false
  });
  return result;
}

function candidatePayments(debt, transactions, allDebts, categoryMeta = [], ownership = null, context = {}) {
  const index =
    ownership ||
    completeOwnership(
      Object.assign(
        {
          installmentDebts: allDebts.filter((d) => d && d.provider),
          revolvingDebts: allDebts.filter((d) => d && !d.provider),
          categoryMeta
        },
        context
      )
    );
  return findCandidateTransactions({
    transactions,
    ownership: index,
    notBefore: isLoan(debt) ? loanMatchFrom(debt) : debt.balance_anchor ? debt.balance_anchor.date : null,
    categories: debtPaymentCategories(debt, categoryMeta),
    reviewGate: true,
    forClass: "debt",
    rank: "category"
  });
}

export { candidatePayments, findCandidateTransactions, searchDebits };
