// The kinds of goal: regular, kept in checking, capped fund, sinking fund.

function isCappedFund(goal) {
  return !!goal && goal.kind === "capped";
}

function regularGoals(goals) {
  return (goals || []).filter((g) => g && !isCappedFund(g) && !isSinkingFund(g));
}

// A bill set aside a little each paycheck, so the whole of it is there on its
// due date. Kept with the goals because it follows a savings account the same
// way, and a transfer into that account can be for it.
function isSinkingFund(goal) {
  return !!goal && goal.kind === "sinking";
}

function sinkingFunds(goals) {
  return (goals || []).filter(isSinkingFund);
}

// Everything a transfer into a savings account can be for: goals and sinking
// funds, not a capped fund (whose account is all its own).
function assignableGoals(goals) {
  return (goals || []).filter((g) => g && !isCappedFund(g));
}

function cappedFunds(goals) {
  return (goals || []).filter(isCappedFund);
}

// A goal whose money is set aside inside the checking account, by hand. A
// checking account is where paychecks and bills pass through, so there's no
// transfer to watch for: it's kept apart from `account_id`, which is how a goal
// follows a savings account.
function isCheckingGoal(goal) {
  return !!goal && goal.in_checking === true && !isCappedFund(goal) && !isSinkingFund(goal);
}

export {
  assignableGoals, cappedFunds, isCappedFund, isCheckingGoal, isSinkingFund, regularGoals,
  sinkingFunds
};
