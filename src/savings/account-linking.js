// Goals that follow a savings account: which goal each transfer was for.

import { accountLabel } from "../budget/balance-source.js";
import { daysBetween } from "../core/dates.js";
import { genId } from "../core/ids.js";
import { round2 } from "../core/money.js";
import { FUND_TRANSFER_WINDOW_DAYS, fundAccountIds } from "./capped-funds.js";
import { assignableGoals, isCappedFund, isSinkingFund } from "./goal-kinds.js";

//
// An ordinary goal can optionally follow a savings account. Unlike a capped
// fund, whose balance *is* its account's, several goals can share one account,
// so the account's balance can't say how much is each goal's. What it can say
// is where each transfer went: every row in the account — money in, or money
// taken back out — belongs to one of the goals on it, and adds to (or comes
// off) that goal's saved amount as a contribution linked to the row.
//
// One goal on the account: its transfers go to it on their own. Several: each
// transfer waits for you to say which goal it was for. A contribution you
// logged by hand (Add Funds) that the transfer carries out — same amount,
// within GOAL_CONTRIBUTION_MATCH_DAYS — is linked instead of adding the money
// twice, and when only one of the goals has such a contribution, that settles
// which goal the transfer was for.
const GOAL_CONTRIBUTION_MATCH_DAYS = 7;

function accountGoals(goals) {
  return assignableGoals(goals).filter((g) => g && g.id && g.account_id);
}

// The contribution on `goal` that `tx` carries out: not yet matched to any
// transaction, the same signed amount to the cent, logged within the window;
// the nearest date wins. `taken` holds contribution ids already spoken for.
function pendingContributionFor(goal, tx, taken = null) {
  let best = null;
  let bestGap = Infinity;
  (goal.contributions || []).forEach((c) => {
    if (!c || c.linked_tx_id || !c.date || (taken && taken.has(c.id))) return;
    if (Math.abs((Number(c.amount) || 0) - tx.amount) > 0.005) return;
    const gap = Math.abs(daysBetween(c.date, tx.date));
    if (gap <= GOAL_CONTRIBUTION_MATCH_DAYS && gap < bestGap) {
      best = c;
      bestGap = gap;
    }
  });
  return best;
}

// Which rows in goal-linked accounts still need a goal. Returns
//   auto — { tx, goalId, contributionId } the rules above settle on their own;
//   ask  — { tx, goalIds, suggested } for you to choose, oldest first.
// A row is left alone when:
//   - a contribution already links it (on any goal);
//   - it's the savings-side half of a transfer whose checking-side half a
//     goal's contribution was matched to by hand (Match transaction) — the
//     same money, already counted;
//   - it's marked "not for a goal" (goal_skip), is still pending, or is dated
//     before every goal on the account started counting (track_from).
// A row whose assignment was undone (goal_review) is always asked about, so
// undoing it doesn't just make the next sync redo it.
function goalTransferQueue(transactions, goals) {
  const out = { auto: [], ask: [] };
  const linked = accountGoals(goals);
  if (!linked.length) return out;
  const txs = (transactions || []).filter((t) => t && t.id);
  const byId = new Map(txs.map((t) => [t.id, t]));
  const accountIds = new Set(linked.map((g) => g.account_id));

  const claimed = new Set();
  (goals || []).forEach((g) => ((g && g.contributions) || []).forEach((c) => c && c.linked_tx_id && claimed.add(c.linked_tx_id)));
  linked.forEach((g) =>
    (g.contributions || []).forEach((c) => {
      const half = c && c.linked_tx_id ? byId.get(c.linked_tx_id) : null;
      if (!half || half.account_id === g.account_id || !half.date || !Number.isFinite(half.amount)) return;
      let best = null;
      let bestGap = Infinity;
      txs.forEach((t) => {
        if (t.account_id !== g.account_id || claimed.has(t.id) || !t.date || !Number.isFinite(t.amount)) return;
        if (Math.sign(t.amount) === Math.sign(half.amount) || Math.abs(t.amount + half.amount) > 0.005) return;
        const gap = Math.abs(daysBetween(half.date, t.date));
        if (gap <= FUND_TRANSFER_WINDOW_DAYS && gap < bestGap) {
          best = t;
          bestGap = gap;
        }
      });
      if (best) claimed.add(best.id);
    })
  );

  const taken = new Set();
  txs
    .filter(
      (t) =>
        accountIds.has(t.account_id) &&
        !claimed.has(t.id) &&
        !t.goal_skip &&
        !t.pending &&
        t.date &&
        Number.isFinite(t.amount) &&
        t.amount !== 0
    )
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .forEach((t) => {
      const eligible = linked.filter((g) => g.account_id === t.account_id && (!g.track_from || g.track_from <= t.date));
      if (!eligible.length) return;
      const hits = eligible.map((g) => ({ g, c: pendingContributionFor(g, t, taken) })).filter((h) => h.c);
      if (!t.goal_review && hits.length === 1) {
        taken.add(hits[0].c.id);
        out.auto.push({ tx: t, goalId: hits[0].g.id, contributionId: hits[0].c.id });
      } else if (!t.goal_review && !hits.length && eligible.length === 1) {
        out.auto.push({ tx: t, goalId: eligible[0].id, contributionId: null });
      } else {
        out.ask.push({ tx: t, goalIds: eligible.map((g) => g.id), suggested: hits.map((h) => h.g.id) });
      }
    });
  return out;
}

// Puts a transfer on a goal, in `goals` (changed in place): links the logged
// contribution it carries out when there is one (that money is already in
// saved_amount), otherwise adds it as a new contribution. Money taken back out
// of the account comes off the goal the same way. Returns what it did, or null
// when the goal isn't there.
function assignGoalTransfer(goals, tx, goalId, contributionId = null) {
  const goal = (goals || []).find((g) => g && g.id === goalId && !isCappedFund(g));
  if (!goal || !tx) return null;
  const logged = contributionId
    ? (goal.contributions || []).find((c) => c && c.id === contributionId && !c.linked_tx_id) || null
    : pendingContributionFor(goal, tx);
  if (logged) {
    logged.linked_tx_id = tx.id;
    logged.linked_tx_date = tx.date;
    return { goal, contribution: logged, matched: true };
  }
  const contribution = {
    id: genId("contrib"),
    date: tx.date,
    amount: round2(tx.amount),
    note: null,
    linked_tx_id: tx.id,
    linked_tx_date: tx.date,
    source: "account"
  };
  goal.contributions = (goal.contributions || []).concat([contribution]);
  const next = round2((Number(goal.saved_amount) || 0) + contribution.amount);
  // A sinking fund can't hold less than nothing: a withdrawal of more than it had
  // would otherwise swallow the next deposit.
  goal.saved_amount = isSinkingFund(goal) ? Math.max(0, next) : next;
  return { goal, contribution, matched: false };
}

// The account-side row of an assigned transfer, filed as a transfer (so money
// arriving in savings isn't read as income, nor money leaving it as spending)
// unless you've already filed it yourself. Its queue flags are cleared.
function fileGoalTransferRow(tx, category) {
  if (!tx) return;
  delete tx.goal_skip;
  delete tx.goal_review;
  const uncategorised = !tx.override_label && (!tx.resolved_category || tx.resolved_category === "Uncategorized");
  if (uncategorised && category) {
    tx.override_label = category;
    tx.resolved_category = category;
  }
}

// What an account-linked goal can follow: savings-type accounts, not checking
// (that's the cash the budget counts), not a card, and not one backing a capped
// fund (its balance is the fund's, all of it).
function goalAccountChoices(accounts, goals, goal = null) {
  const fundAccounts = fundAccountIds(goals);
  return (accounts || [])
    .filter((a) => a && a.id && a.type !== "checking" && a.type !== "credit_card" && (!fundAccounts.has(a.id) || (goal && goal.account_id === a.id)))
    .map((a) => {
      const others = accountGoals(goals).filter((g) => g.account_id === a.id && (!goal || g.id !== goal.id)).map((g) => g.name);
      return { id: a.id, label: accountLabel(a), others };
    });
}

function goalTransfersAddedText(n) {
  return n ? ` Counted ${n} savings transfer${n === 1 ? "" : "s"} toward ${n === 1 ? "its goal" : "their goals"}.` : "";
}

export {
  accountGoals, assignGoalTransfer, fileGoalTransferRow, GOAL_CONTRIBUTION_MATCH_DAYS,
  goalAccountChoices, goalTransferQueue, goalTransfersAddedText, pendingContributionFor
};
