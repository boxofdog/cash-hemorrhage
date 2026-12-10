// Where the plugin keeps its files, and the settings a new vault starts with.

const VIEW_TYPE = "budget-tracker-dashboard";

const DATA_DIR = "Budget/data";

const IMPORT_DIR = "Budget/imports";

// Where Export Snapshot saves its Markdown and CSV copies.
const EXPORT_DIR = "Budget/exports";

const TX_NOTES_DIR = `${EXPORT_DIR}/Transactions`;

const FILES = {
  accounts: `${DATA_DIR}/accounts.json`,
  revolvingDebts: `${DATA_DIR}/revolving_debts.json`,
  installmentDebts: `${DATA_DIR}/installment_debts.json`,
  fixedExpenses: `${DATA_DIR}/fixed_expenses.json`,
  rules: `${DATA_DIR}/category_rules.json`,
  categories: `${DATA_DIR}/categories.json`,
  transactions: `${DATA_DIR}/transactions.json`,
  paycheckHistory: `${DATA_DIR}/paycheck_history.json`,
  activePeriod: `${DATA_DIR}/active_period.json`,
  debtHistory: `${DATA_DIR}/debt_history.json`,
  subscriptionReviews: `${DATA_DIR}/subscription_reviews.json`,
  savingsGoals: `${DATA_DIR}/savings_goals.json`,
  settings: `${DATA_DIR}/settings.json`,
  bufferSweeps: `${DATA_DIR}/buffer_sweeps.json`,
  portfolioAccounts: `${DATA_DIR}/portfolio_accounts.json`,
  portfolioSnapshots: `${DATA_DIR}/portfolio_snapshots.json`,
  categoryOrder: `${DATA_DIR}/category_order.json`,
  // Loans that have ended (sold, traded in, refinanced, paid off), with how.
  closedLoans: `${DATA_DIR}/closed_loans.json`,
  // Bank rows you deleted, so a later import or sync doesn't bring them back.
  deletedTransactions: `${DATA_DIR}/deleted_transactions.json`,
  // What SimpleFIN last reported (account names, balances) and when it was
  // asked — never the connection itself, which lives in secret storage.
  simplefinAccounts: `${DATA_DIR}/simplefin_accounts.json`
};

const DEFAULT_SETTINGS = {
  // Buffer: "auto" derives a holdback from run-rate and days remaining;
  // "manual" uses a flat figure.
  bufferMode: "auto",
  manualBuffer: 100,
  // { cadence: "biweekly", anchor_date: "2026-09-01" } — the date half of a pay
  // period is fully determined by this, so it never needs typing again.
  paySchedule: null,
  // Savings Mode: redirects the payoff allocator's surplus into savings goals
  // instead of debt principal. Minimums are still paid — this changes where
  // *extra* money goes, it doesn't skip anything owed. The deadline is optional;
  // without one, goals are paced by their own target dates.
  savingsMode: false,
  savingsDeadline: null
};

export { DATA_DIR, DEFAULT_SETTINGS, EXPORT_DIR, FILES, IMPORT_DIR, TX_NOTES_DIR, VIEW_TYPE };
