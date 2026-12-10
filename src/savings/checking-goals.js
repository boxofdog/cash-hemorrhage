// Goals kept in checking: what's set aside there, and whether checking covers it.

import { accountLabel, cashAccount } from "../budget/balance-source.js";
import { round2 } from "../core/money.js";
import { goalAccountChoices } from "./account-linking.js";
import { isCheckingGoal, regularGoals } from "./goal-kinds.js";
import { earmarkedSavings } from "./goals.js";

// What's set aside in checking by goals kept there.
function checkingGoalsHeld(goals) {
  return round2((goals || []).filter(isCheckingGoal).reduce((s, g) => s + Math.max(0, Number(g.saved_amount) || 0), 0));
}

// A goal is in one place: a savings account it follows, or checking. Drops the
// fields that don't apply.
function tidyGoalPlacement(goal) {
  if (!goal) return goal;
  if (!goal.in_checking) delete goal.in_checking;
  if (goal.in_checking || !goal.account_id) {
    delete goal.account_id;
    delete goal.track_from;
  }
  return goal;
}

// How far the checking account is below what's been set aside in it, for goals
// kept there and for contributions not yet matched to a transfer. Zero when it
// covers it, or when its balance isn't known.
function checkingShortfall(goals, accounts) {
  const held = earmarkedSavings(goals);
  const cash = cashAccount(accounts);
  const balance = cash && cash.current_balance != null ? Number(cash.current_balance) : null;
  if (!(held > 0) || !Number.isFinite(balance)) return 0;
  return round2(Math.max(0, held - balance));
}

// Which goals the checking account covers. Its balance goes to them from the
// top, in the order they're listed: first what older-style goals hold back
// there (unmatched contributions), then each goal kept in checking, which takes
// what it has set aside until the balance runs out. Returns, for each goal that
// holds something in checking, how much of it isn't covered. Empty when the
// balance isn't known.
function checkingCover(goals, accounts) {
  const cover = new Map();
  const cash = cashAccount(accounts);
  const balance = cash && cash.current_balance != null ? Number(cash.current_balance) : null;
  if (!Number.isFinite(balance)) return cover;
  let left = Math.max(0, balance);
  const take = (g, held) => {
    if (!(held > 0)) return;
    const covered = Math.min(held, left);
    left = round2(left - covered);
    cover.set(g.id, round2(held - covered));
  };
  const listed = regularGoals(goals);
  listed.filter((g) => !isCheckingGoal(g)).forEach((g) => take(g, earmarkedSavings([g])));
  listed.filter(isCheckingGoal).forEach((g) => take(g, Math.max(0, Number(g.saved_amount) || 0)));
  return cover;
}

// The places a goal can be kept: the savings accounts it can follow, and the
// checking account the budget counts.
function goalPlacementChoices(accounts, goals, goal = null) {
  const cash = cashAccount(accounts);
  return { accountChoices: goalAccountChoices(accounts, goals, goal), checkingChoice: cash ? { label: accountLabel(cash) } : null };
}

export {
  checkingCover, checkingGoalsHeld, checkingShortfall, goalPlacementChoices, tidyGoalPlacement
};
