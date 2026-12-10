// Savings goals: progress, pace, adding funds, and what's held back for them.

import { paydaysBetween } from "../budget/pay-schedule.js";
import { FILES } from "../core/constants.js";
import { daysBetween, todayLocal } from "../core/dates.js";
import { genId } from "../core/ids.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { fundProgress } from "./capped-funds.js";
import { isCappedFund, isCheckingGoal, isSinkingFund } from "./goal-kinds.js";

// `accounts` is only needed for a capped fund, whose progress is its account's
// balance; an ordinary goal ignores it.
function goalProgress(goal, accounts = null) {
  if (isCappedFund(goal)) return fundProgress(goal, accounts);
  const target = goal.target_amount || 0;
  const saved = goal.saved_amount || 0;
  return {
    saved: round2(saved),
    target: round2(target),
    remaining: round2(Math.max(0, target - saved)),
    pct: target > 0 ? Math.min(100, (saved / target) * 100) : 0,
    complete: target > 0 && saved >= target
  };
}

// What each remaining paycheck needs to carry to land the goal on time.
function goalPace(goal, todayStr, periodDays, schedule) {
  if (!goal.target_date) return null;
  const days = daysBetween(todayStr, goal.target_date);
  const remaining = Math.max(0, (goal.target_amount || 0) - (goal.saved_amount || 0));
  if (remaining <= 0) return { days, perPeriod: 0, paychecks: 0, exact: true, onTrack: true };
  if (days <= 0) return { days, perPeriod: remaining, paychecks: 0, exact: true, onTrack: false };

  // Preferred: count the paychecks that actually arrive before the target date.
  const paydays = paydaysBetween(schedule, todayStr, goal.target_date);
  if (paydays) {
    if (paydays.length === 0) {
      // Target lands before the next payday — it all has to come from this one.
      return { days, perPeriod: round2(remaining), paychecks: 0, exact: true, onTrack: false };
    }
    return {
      days,
      paychecks: paydays.length,
      perPeriod: round2(remaining / paydays.length),
      lastPayday: paydays[paydays.length - 1],
      exact: true,
      inferred: !!schedule.inferred,
      onTrack: true
    };
  }

  // Nothing to go on: assume a normal two-week cycle rather than the current
  // period's length, which is often a partial window and badly skews the result.
  const cycle = periodDays && periodDays >= 7 ? periodDays : 14;
  const periods = Math.max(1, days / cycle);
  return { days, perPeriod: round2(remaining / periods), paychecks: null, exact: false, onTrack: true };
}

async function addGoalFunds(app, goalId, amount, note) {
  const goals = await readJSON(app, FILES.savingsGoals, []);
  const idx = goals.findIndex((g) => g.id === goalId);
  if (idx < 0) return null;
  const today = todayLocal();
  goals[idx].saved_amount = round2((goals[idx].saved_amount || 0) + amount);
  goals[idx].contributions = (goals[idx].contributions || []).concat([
    { id: genId("contrib"), date: today, amount: round2(amount), note: note || null, linked_tx_id: null }
  ]);
  await writeJSON(app, FILES.savingsGoals, goals);
  return goals[idx];
}

// Money promised to a goal but not yet actually moved out of checking. It's
// still sitting in the balance, so it has to come off free cash or it gets
// spent twice. Once a contribution is linked to a real transfer the money has
// physically left the account, the balance already reflects it, and deducting
// again here would double-count — so linked contributions are excluded.
function earmarkedSavings(goals) {
  return round2(
    (goals || []).reduce(
      (sum, g) =>
        sum +
        // A goal kept in checking is held back for what it has saved. There's no
        // transfer to match, so its money never leaves the balance.
        (isCheckingGoal(g)
          ? Math.max(0, Number(g.saved_amount) || 0)
          : // A sinking fund's hold is worked out from its schedule, not from
            // logged contributions, so counting them here would hold the money
            // back twice.
            (isSinkingFund(g) ? [] : g.contributions || [])
              .filter((c) => !c.linked_tx_id && c.amount > 0)
              .reduce((s, c) => s + c.amount, 0)),
      0
    )
  );
}

export { addGoalFunds, earmarkedSavings, goalPace, goalProgress };
