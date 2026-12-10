// Contributions to a goal, and linking them to the transfer that paid them.

import { FILES } from "../core/constants.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { findCandidateTransactions } from "../transactions/candidates.js";
import { setCategoryTransfer } from "../transactions/categories.js";
import { applyCategorization } from "../transactions/categorization.js";
import { completeOwnership } from "../transactions/ownership.js";

// Outgoing transactions that could be this contribution: same amount, not
// already claimed by another contribution, nearest date first.
function contributionCandidates(contribution, transactions, goals, ownership = null, context = {}) {
  const index = ownership || completeOwnership(Object.assign({ goals }, context));
  return findCandidateTransactions({
    transactions,
    ownership: index,
    near: contribution.date,
    targetAmount: contribution.amount,
    exactAmount: true,
    forClass: "savings",
    rank: "date"
  });
}

async function linkContribution(app, goalId, contributionId, tx, savingsCategory = "Savings") {
  const goals = await readJSON(app, FILES.savingsGoals, []);
  const gi = goals.findIndex((g) => g.id === goalId);
  if (gi < 0) return null;
  const ci = (goals[gi].contributions || []).findIndex((c) => c.id === contributionId);
  if (ci < 0) return null;

  goals[gi].contributions[ci].linked_tx_id = tx.id;
  goals[gi].contributions[ci].linked_tx_date = tx.date;
  await writeJSON(app, FILES.savingsGoals, goals);

  // Categorize the matching transaction, and make sure the category counts as a
  // transfer so moving money to savings isn't reported as spending.
  const txs = await readJSON(app, FILES.transactions, []);
  const ti = txs.findIndex((t) => t.id === tx.id);
  if (ti >= 0) {
    txs[ti].override_label = savingsCategory;
    const rules = await readJSON(app, FILES.rules, []);
    applyCategorization(txs, rules);
    await writeJSON(app, FILES.transactions, txs);
  }
  await setCategoryTransfer(app, savingsCategory, true);
  return goals[gi];
}

async function unlinkContribution(app, goalId, contributionId) {
  const goals = await readJSON(app, FILES.savingsGoals, []);
  const gi = goals.findIndex((g) => g.id === goalId);
  if (gi < 0) return null;
  const ci = (goals[gi].contributions || []).findIndex((c) => c.id === contributionId);
  if (ci < 0) return null;
  goals[gi].contributions[ci].linked_tx_id = null;
  delete goals[gi].contributions[ci].linked_tx_date;
  await writeJSON(app, FILES.savingsGoals, goals);
  return goals[gi];
}

async function deleteContribution(app, goalId, contributionId) {
  const goals = await readJSON(app, FILES.savingsGoals, []);
  const gi = goals.findIndex((g) => g.id === goalId);
  if (gi < 0) return null;
  const list = goals[gi].contributions || [];
  const ci = list.findIndex((c) => c.id === contributionId);
  if (ci < 0) return null;
  const removed = list[ci];
  goals[gi].saved_amount = round2(Math.max(0, (goals[gi].saved_amount || 0) - removed.amount));
  list.splice(ci, 1);
  await writeJSON(app, FILES.savingsGoals, goals);
  return goals[gi];
}

export { contributionCandidates, deleteContribution, linkContribution, unlinkContribution };
