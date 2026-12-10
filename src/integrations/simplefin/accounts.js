// What SimpleFIN says about your accounts: balances, lender balances, names.

import { toLocalISO } from "../../core/dates.js";
import { formatMoneyInput, round2 } from "../../core/money.js";
import { isLoan, loanState } from "../../debts/loans.js";

// The balance to store for a linked account. Banks sign card balances through
// SimpleFIN both ways — some report what's owed as negative, some as positive —
// so a card takes the size of the figure. The one case that reads wrong is a
// card that has been overpaid into credit, which is rare and small.
function simplefinLocalBalance(localAccount, sfAccount) {
  if (!sfAccount || sfAccount.balance == null) return null;
  return localAccount.type === "credit_card" ? round2(Math.abs(sfAccount.balance)) : round2(sfAccount.balance);
}

// What a sync does to loans linked to a SimpleFIN account: each takes the
// lender's balance (its size — lenders report what's owed either sign) as its
// new anchor, dated and timed by the lender. A balance typed after the lender's
// figure is newer and is kept, as for an account. `now` caps a lender's time
// that's ahead of this clock.
function simplefinLoanUpdates(loans, byId, now = new Date().toISOString(), { ambiguous = [] } = {}) {
  const out = { updates: [], kept: [], missing: [], refused: [] };
  (loans || []).forEach((loan) => {
    if (!isLoan(loan) || !loan.simplefin_id) return;
    // The same checks a linked account gets: an id two connections share
    // can't say which is meant, and a balance in another currency isn't dollars.
    if (ambiguous.includes(loan.simplefin_id)) {
      out.refused.push({ loan, why: "two SimpleFIN connections use the same account id, so its balance can't be followed" });
      return;
    }
    const sf = byId.get(loan.simplefin_id);
    if (!sf) {
      out.missing.push(loan);
      return;
    }
    if (sf.currency && sf.currency !== "USD") {
      out.refused.push({ loan, why: `SimpleFIN reports it in ${sf.currency}, and this plugin budgets in dollars` });
      return;
    }
    if (sf.balance == null || !Number.isFinite(Number(sf.balance))) return;
    const at = sf.balanceAt ? (sf.balanceAt < now ? sf.balanceAt : now) : now;
    const a = loan.balance_anchor || {};
    if (a.source && a.source !== "simplefin" && a.at && a.at > at) {
      out.kept.push(loan);
      return;
    }
    out.updates.push({ id: loan.id, amount: round2(Math.abs(Number(sf.balance))), date: sf.balanceDate || toLocalISO(new Date(at)), at, was: loanState(loan).balance });
  });
  return out;
}

// "Chase — Freedom Unlimited · $590.46"
function simplefinAccountLabel(a) {
  if (!a) return "";
  const bal = typeof a.balance === "number" ? ` · $${formatMoneyInput(Math.abs(a.balance))}` : "";
  return `${a.org ? `${a.org} — ` : ""}${a.name || a.id}${bal}`;
}

export { simplefinAccountLabel, simplefinLoanUpdates, simplefinLocalBalance };
