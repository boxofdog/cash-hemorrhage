// Savings Mode: the pinned goal, and how much of the surplus goes to goals.

import { FILES } from "../core/constants.js";
import { addDays, daysBetween, todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { debtBalance, debtLabel } from "../debts/common.js";
import { allocateToFunds } from "./capped-funds.js";
import { isCappedFund, regularGoals } from "./goal-kinds.js";
import { goalProgress } from "./goals.js";

// The goal pinned to the top of the dashboard, chosen by the user.
//
// This used to be inferred from the goal's NAME against a hidden pattern, so a
// goal called "Moving Fund" was pinned and one called "New apartment" was not,
// with nothing on screen to explain the difference or any way to change it. The
// answer is now a flag the Pin button sets, and only one goal carries it.
function findPriorityGoal(goals) {
  // A capped fund has its own placement and never takes the pinned slot.
  return (goals || []).find((g) => g && g.pinned === true && !isCappedFund(g)) || null;
}

// Pins one goal and unpins the rest, so "pinned" can never mean two things at
// once. Passing null clears the pin entirely.
async function setPinnedGoal(app, goalId) {
  const goals = await readJSON(app, FILES.savingsGoals, []);
  let changed = false;
  goals.forEach((g) => {
    const shouldPin = !!goalId && g.id === goalId;
    if (!!g.pinned !== shouldPin) {
      if (shouldPin) g.pinned = true;
      else delete g.pinned;
      changed = true;
    }
  });
  if (changed) await writeJSON(app, FILES.savingsGoals, goals);
  return goals;
}

function savingsStatus(settings, todayStr = todayLocal()) {
  if (!settings || !settings.savingsMode) return null;
  const deadline = settings.savingsDeadline;
  // A deadline is optional — Savings Mode is useful with no end date at all.
  if (!deadline) return { deadline: null, days: null, openEnded: true };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
    return { deadline: null, days: null, invalid: true };
  }
  const days = daysBetween(todayStr, deadline);
  return {
    deadline,
    days,
    weeks: Math.floor(Math.abs(days) / 7),
    past: days < 0,
    imminent: days >= 0 && days <= 14
  };
}

// Suspending extra payoff is fine for interest-bearing debt — you just pay more
// interest later. It is NOT fine for a deferred-interest plan whose cliff falls
// while Savings Mode is active, where missing the payoff date applies interest
// retroactively to the original amount. That's worth surfacing loudly.
function deferredRisksDuring(installmentDebts, todayStr, deadline) {
  if (!deadline) return [];
  return (installmentDebts || [])
    .filter((d) => d.deferred_interest_risk && d.deferred_interest_risk.applies)
    .filter((d) => {
      const pd = d.deferred_interest_risk.payoff_deadline;
      return pd && pd >= todayStr && pd <= addDays(deadline, 30);
    })
    .map((d) => ({
      provider: debtLabel(d),
      balance: debtBalance(d),
      payoffDeadline: d.deferred_interest_risk.payoff_deadline,
      apr: d.deferred_interest_risk.retroactive_apr,
      principal: d.deferred_interest_risk.original_principal
    }));
}

// What has already gone into each savings goal this pay period, by goal id:
// contributions dated from the period's start up to (not including) the next
// payday. Dated by when they were logged — that's when saved_amount went up,
// and the pace is measured from saved_amount at the period's start. Dating a
// linked one by its bank transfer instead let a contribution logged last
// period count toward this period's pace too, once linked. Money taken back
// out this period counts against it; the total never goes below zero.
function goalMovesThisPeriod(goals, fromStr, toStr) {
  const out = {};
  if (!fromStr) return out;
  regularGoals(goals).forEach((g) => {
    let net = 0;
    (g.contributions || []).forEach((c) => {
      if (!c) return;
      const date = c.date;
      if (!date || date < fromStr || (toStr && date >= toStr)) return;
      net += Number(c.amount) || 0;
    });
    if (net > 0) out[g.id] = round2(net);
  });
  return out;
}

// The savings equivalent of the debt payoff ladder. Debt prioritised by cost of
// carrying (deferred-interest cliffs, then APR); savings prioritises by
// deadline pressure, because a goal with a date can actually be missed.
//
//   Tier 1 — dated goals, soonest first, funded to the pace they need this
//            period to land on time, less what's already gone in this period.
//            Miss the pace and the goal fails, not just costs more.
//   Tier 2 — capped funds, from what the paces left, each taking a share
//            weighted by how empty it is (allocateToFunds). The cushion is
//            protection against the next surprise, so it's rebuilt before any
//            goal gets ahead of its schedule.
//   Tier 3 — leftover tops up dated goals beyond pace, soonest first.
//   Tier 4 — undated goals, least-funded first: wants with no deadline.
//
// Only a goal's own target date makes it dated. The global savings deadline is
// a countdown, not a date for every goal: an undated chef's knife isn't turned
// into an urgent five-paycheck goal because the deadline exists.
//
// A period's pace is measured from where the goal stood when the period began:
// what's left now plus what went in this period, spread over the paychecks
// left. What went in comes off the ask, so a goal that got its $563 pace — or
// $1,054 against it — asks for nothing more until the next period, and the
// surplus goes on to the other tiers.
//
// paychecksFor maps a goal id to how many paychecks remain before its deadline;
// it's passed in because the pay schedule lives outside the allocator.
// accounts is only read for capped funds, whose balance is an account's.
// goalMoves is goalMovesThisPeriod for the period being planned.
function recommendSavings(goals, available, paychecksFor = {}, todayStr = todayLocal(), savingsDeadline = null, accounts = [], fundOpts = {}, goalMoves = {}) {
  void savingsDeadline;
  const now = Math.max(0, round2(available));
  if (now <= 0) return { breakdown: [], total: 0 };

  // The ladder is worked out on the period's starting position — every goal
  // as it stood, and the surplus with what's gone into goals added back — and
  // each goal's ask is then its share less what it's had. Working it out on
  // today's position instead meant money moved into a goal under a later tier
  // shrank the pool the funds' share is taken from, so following the plan
  // changed it. (Funds do the same for their own moves, in allocateToFunds.)
  const open = regularGoals(goals)
    .map((g) => {
      const p = goalProgress(g);
      const moved = Math.max(0, round2((goalMoves && goalMoves[g.id]) || 0));
      return { goal: g, left: round2(p.remaining + moved), nowLeft: p.remaining, pct: p.pct, date: g.target_date || null, moved, share: 0, why: null };
    })
    .filter((x) => x.left > 0);
  let pool = round2(now + open.reduce((sum, x) => sum + x.moved, 0));

  const give = (x, amount, why) => {
    const amt = round2(Math.min(amount, x.left, pool));
    if (amt <= 0) return;
    x.share = round2(x.share + amt);
    x.left = round2(x.left - amt);
    pool = round2(pool - amt);
    if (!x.why) x.why = why;
    else if (!/topped up/.test(x.why)) x.why += ", then topped up";
  };

  const dated = open.filter((x) => x.date).sort((a, b) => a.date.localeCompare(b.date));
  const undated = open.filter((x) => !x.date).sort((a, b) => a.pct - b.pct);

  // Tier 1: the pace each dated goal needs this period.
  dated.forEach((x) => {
    const checks = paychecksFor[x.goal.id];
    const overdue = x.date < todayStr;
    const pace = overdue || !checks || checks < 1 ? x.left : round2(x.left / checks);
    x.pace = pace;
    give(
      x,
      pace,
      overdue
        ? `past its ${x.date} target`
        : checks
          ? `on pace for ${x.date} — ${checks} paycheck${checks === 1 ? "" : "s"} left`
          : `due ${x.date}`
    );
  });

  // Tier 2: capped funds, from what the paces left.
  const funds = allocateToFunds(goals, pool, accounts, Object.assign({ todayStr }, fundOpts));
  pool = round2(pool - funds.total);

  // Tier 3: anything left tops up dated goals ahead of schedule.
  dated.forEach((x) => give(x, x.left, "ahead of pace"));

  // Tier 4: undated goals, least funded first.
  undated.forEach((x) => give(x, x.left, "no deadline — funded after dated goals and funds"));

  // Each goal's ask: its share less what's gone in, never more than it still
  // needs. Where it sits and what it says depend on what's still owed: some of
  // the pace, and it's a pace ask (saying how much is already in); the pace
  // covered, and what's left of its share is a top-up, after the funds.
  const asks = { paced: [], topups: [], undated: [] };
  dated.forEach((x) => {
    const amount = round2(Math.min(x.share - x.moved, x.nowLeft));
    if (!(amount > 0)) return;
    const paceLeft = round2(Math.max(0, (x.pace || 0) - x.moved));
    if (paceLeft > 0) {
      const note = x.moved > 0 ? ` ($${x.moved.toFixed(2)} of $${x.pace.toFixed(2)} already in this period)` : "";
      const base = x.why.replace(/, then topped up$/, "");
      asks.paced.push({ id: x.goal.id, target: x.goal.name, amount, reason: base + note + (amount > paceLeft ? ", then topped up" : "") });
    } else {
      asks.topups.push({ id: x.goal.id, target: x.goal.name, amount, reason: "ahead of pace" });
    }
  });
  undated.forEach((x) => {
    const amount = round2(Math.min(x.share - x.moved, x.nowLeft));
    if (amount > 0) asks.undated.push({ id: x.goal.id, target: x.goal.name, amount, reason: x.why });
  });
  const ordered = [...asks.paced, ...funds.breakdown, ...asks.topups, ...asks.undated];

  let room = now;
  const breakdown = [];
  ordered.forEach((b) => {
    const amount = round2(Math.min(b.amount, room));
    if (!(amount > 0)) return;
    room = round2(room - amount);
    breakdown.push(Object.assign({}, b, { amount }));
  });

  return { breakdown, total: round2(breakdown.reduce((s, b) => s + b.amount, 0)), periods: funds.periods };
}

export {
  deferredRisksDuring, findPriorityGoal, goalMovesThisPeriod, recommendSavings, savingsStatus,
  setPinnedGoal
};
