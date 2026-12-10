// Reading the data files an export needs, and writing the snapshot.

import { FILES } from "../core/constants.js";
import { readJSON } from "../core/storage.js";
import { snapshotCSV } from "./csv.js";
import { snapshotMarkdown } from "./markdown.js";
import { buildFinancialSnapshot } from "./snapshot.js";

// Every file the exports read, in the shape buildFinancialSnapshot takes.
async function readExportData(app) {
  const read = (f, d) => readJSON(app, f, d);
  return {
    accounts: await read(FILES.accounts, []),
    goals: await read(FILES.savingsGoals, []),
    revolvingDebts: await read(FILES.revolvingDebts, []),
    installmentDebts: await read(FILES.installmentDebts, []),
    fixedExpenses: await read(FILES.fixedExpenses, []),
    transactions: await read(FILES.transactions, []),
    reviews: await read(FILES.subscriptionReviews, []),
    rules: await read(FILES.rules, []),
    categoryMeta: await read(FILES.categories, []),
    paycheckHistory: await read(FILES.paycheckHistory, []),
    portfolioAccounts: await read(FILES.portfolioAccounts, []),
    portfolioSnapshots: await read(FILES.portfolioSnapshots, [])
  };
}

async function generateFinancialSnapshot(app, settings = {}) {
  const data = await readExportData(app);
  const snapshot = buildFinancialSnapshot(data, { settings });
  return { snapshot, markdown: snapshotMarkdown(snapshot), csv: snapshotCSV(snapshot) };
}

export { generateFinancialSnapshot, readExportData };
