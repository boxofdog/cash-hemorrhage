# Where things are

A map from "I need to change X" to the code, its tests, its mutation set and
its preview. Paths are under `src/` unless they start with `tests/` or
`tools/`. `docs/ARCHITECTURE.md` explains how the pieces fit.

Each module starts with a one-line comment saying what it holds, so a quick
look at the top of the files in a folder is usually the fastest way in.

## Money: the engine and its data

| To change… | Code | Tests | Mutations | Preview |
|---|---|---|---|---|
| What's owed before payday and what's left (the per-period engine) | `budget/allocation.js`, `budget/obligations.js` | `test-overview`, `test-reconcile`, `test-applied-payments`, `test-build` | `applied` | `preview-hero` |
| The discretionary buffer, sweeps | `budget/buffer.js`, `ui/modals/buffer-sweep.js`, `plugin/sweeps.js` | `test-buffer`, `test-modals` | | |
| Gas, groceries: projected necessities | `budget/necessities.js` | `test-ownership`, `test-snapshot` | | |
| Fixed bills: due dates, marking paid | `budget/fixed-expenses.js`, `ui/modals/bills.js`, `plugin/bills.js` | `test-candidates`, `test-matchflow`, `test-modals` | | |
| Paydays and the pay period | `budget/pay-schedule.js` | `test-pay-days` | `paydays` | |
| Paychecks and deposits | `budget/paychecks.js`, `ui/modals/paycheck.js`, `plugin/paychecks.js` | `test-deposits`, `test-export-health` | | `preview-deposits` |
| Where a balance came from (typed vs bank) | `budget/balance-source.js`, `plugin/accounts.js` | `test-balance-source` | | |
| Who owns a transaction (debt, bill, goal, …) | `transactions/ownership.js` | `test-ownership`, `test-issues`, `test-reconcile` | | |
| Which transaction paid a bill or debt | `transactions/candidates.js`, `ui/modals/payments.js`, `plugin/payments.js` | `test-candidates`, `test-matchflow`, `test-retro-payments` | `retro` | |
| Applied payments: edit, move, unapply | `debts/payments.js`, `ui/modals/payments.js`, `ui/dashboard/debts.js` | `test-applied-payments` | `applied` | `preview-applied` |
| Credit cards | `debts/credit-cards.js`, `debts/common.js` | `test-cardbalance`, `test-debt-types` | `debttypes` | |
| Buy-now-pay-later plans | `debts/installment-debts.js`, `ui/modals/debts.js` | `test-debt-types`, `test-loans` | `debttypes` | |
| Loans | `debts/loans.js`, `ui/modals/loans.js`, `plugin/debts.js` | `test-loans` | `loans` | `preview-loans` |
| The debt chart and its history | `debts/history.js`, `debts/payoff.js`, `ui/charts/line-charts.js` | `test-debt-types`, `test-charts` | `debttypes` | `preview-debt-chart` |
| Savings goals | `savings/goals.js`, `savings/goal-kinds.js`, `savings/contributions.js`, `ui/modals/goals.js`, `ui/dashboard/goals.js` | `test-goal-accounts`, `test-savings-ladder` | | `preview-goals` |
| Goals kept in checking | `savings/checking-goals.js` | `test-goals-in-checking` | `checkinggoals` | `preview-checking-goals` |
| Goals that follow a savings account | `savings/account-linking.js`, `plugin/transfers.js` | `test-goal-accounts` | | |
| Capped funds | `savings/capped-funds.js`, `ui/dashboard/funds.js`, `plugin/funds.js` | `test-fund` | | `preview-fund` |
| Sinking funds | `savings/sinking-funds.js`, `ui/modals/sinking-fund.js`, `plugin/sinking.js` | `test-sinking`, `test-sinking-audit`, `test-sinking-sync` | `sinking` | `preview-sinking` |
| Savings Mode, the pinned goal | `savings/savings-strategy.js` | `test-savings-ladder`, `test-ux` | | `preview-strategy` |
| Subscriptions | `subscriptions/` | `test-phaseout` | | `preview-subs` |
| Spending by month, targets | `insights/`, `ui/dashboard/insights.js` | `test-targets`, `test-ux` | | `preview-targets` |

## Transactions

| To change… | Code | Tests | Mutations | Preview |
|---|---|---|---|---|
| Rules that name and categorize | `transactions/categorization.js` | `test-inbox`, `test-label-modal` | | `preview-label` |
| Categories: flags, rename, delete | `transactions/categories.js`, `ui/modals/categories.js`, `ui/settings/categories.js` | `test-categories`, `test-deletes` | `deletes` | `preview-categories` |
| The order categories are offered in | `transactions/category-order.js` | `test-inputs` | | |
| Transfers between your accounts | `transactions/transfers.js`, `ui/modals/transfers.js`, `plugin/transfers.js` | `test-transfers` | | `preview-transfers` |
| The transaction list and its inboxes | `transactions/transaction-list.js`, `ui/dashboard/transactions.js`, `ui/components/inbox.js` | `test-tx-list`, `test-inbox` | `txlist` | `preview-inbox` |
| Typed-in transactions and their duplicates | `transactions/manual-entry.js`, `ui/modals/manual-entry.js` | `test-manual-duplicates`, `test-export-manual` | `duplicates` | |
| Deleting and undoing | `transactions/deletion.js`, `plugin/transactions.js` | `test-deletes` | `deletes` | |
| Merging an import, settled holds, ids | `transactions/ledger.js` | `test-csv`, `test-reconcile`, `test-sinking-audit` | | |
| Merchant names | `transactions/merchants.js` | `test-manual-duplicates`, `test-simplefin` | `duplicates` | |

## Getting data in and out

| To change… | Code | Tests | Mutations | Preview |
|---|---|---|---|---|
| CSV import | `integrations/csv/`, `plugin/import.js`, `ui/modals/import.js` | `test-csv` | | |
| SimpleFIN sync | `integrations/simplefin/`, `plugin/simplefin.js`, `ui/settings/accounts.js` | `test-simplefin`, `test-sinking-sync` | | `preview-sync` |
| The financial snapshot export | `export/snapshot.js`, `export/markdown.js`, `export/csv.js`, `export/files.js` | `test-snapshot`, `test-export-health` | `export` | |
| Transaction notes, data notes | `export/transaction-notes.js`, `export/data-notes.js`, `plugin/export.js` | `test-tx-notes`, `test-export-manual` | `export` | |
| Investment statements (read-only) | `portfolio/`, `ui/modals/portfolio.js`, `ui/dashboard/portfolio.js`, `plugin/portfolio.js` | `test-portfolio` | | `preview-portfolio` |
| Data files, folders, first-run setup | `core/constants.js`, `core/storage.js`, `core/setup.js` | `test-setup` | | |

## Screens

| To change… | Code | Tests | Preview |
|---|---|---|---|
| The Overview | `ui/dashboard/overview.js` (+ `funds.js`, `goals.js`) | `test-overview`, snapshot `tools/snapshots/render.txt` | `preview`, `preview-hero`, `preview-money-went` |
| The dashboard's tabs, sync button, loading | `ui/dashboard/view.js` | `test-overview`, `test-issues` | |
| The Settings tab | `ui/settings/` | `test-settings-render`, snapshot `tools/snapshots/settings.txt` | `preview-categories` |
| A dialog | `ui/modals/<topic>.js` | the topic's test above, `test-modals` | the topic's preview |
| Money and date fields | `core/money.js`, `ui/components/inputs.js` | `test-inputs` | `preview-inputs` |
| Charts | `ui/charts/` | `test-charts`, `test-charts-browser` | `preview-debt-chart` |
| The first-run tour | `ui/modals/tour.js` | `test-tour` | `preview-tour` |
| Commands, ribbon, views, loading | `plugin/plugin.js` (+ the other `plugin/*.js`) | `test-setup`, `test-issues` | |
| Styles | `src/styles/NN-*.css` (joined in file-name order) | `test-charts-browser` | any |

## The build and the rules it enforces

| To change… | Code | Tests |
|---|---|---|
| How `main.js` and `styles.css` are built | `build.mjs`, `src/main.js` | `test-build`, `npm run check:build` |
| Which module may import which | `tests/test-modules.js` (the rules are at its top) | `test-modules` |
| What the tests can reach | `EXPORTS` and `OPTIONAL_EXPORTS` in `tests/harness.js` | every test |
