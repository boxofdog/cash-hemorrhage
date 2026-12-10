# Architecture

The code is plain-JavaScript ES modules under `src/`. `npm run build`
(`build.mjs`, esbuild) bundles them into the one CommonJS `main.js` Obsidian
loads, and joins `src/styles/*.css` into `styles.css`. Both outputs are
committed and generated; the source is `src/`. `docs/NAVIGATION.md` maps
common changes to the modules and tests involved.

## `src/`, by folder

| Folder | What's there |
|---|---|
| `main.js` | The entry point: imports the plugin class and does `module.exports = BudgetTrackerPlugin`. |
| `core/` | No dependencies outside `core/`. `constants.js` (`DATA_DIR`, `FILES`, `DEFAULT_SETTINGS`), `money.js` (`round2`, money input parsing), `dates.js` (local `YYYY-MM-DD` dates, due days, date labels), `storage.js` (`readJSON`, `writeJSON`), `ids.js`, `palette.js`, `setup.js` (the Settings "Set up" button), `mixins.js` (`addMethods`, below). |
| `budget/` | The per-period engine (below): `allocation.js` (`runAllocation`), `obligations.js`, `buffer.js`, `necessities.js`, `fixed-expenses.js`, `pay-schedule.js`, `paychecks.js`, `balance-source.js` (typed vs SimpleFIN balances; the newest stamp wins). |
| `transactions/` | `ownership.js` (`buildOwnershipIndex`, `completeOwnership`: the single "who owns this transaction" answer, precedence in its comment), `categorization.js` (rules → `resolved_category`; `override_label` wins), `categories.js`, `category-order.js`, `candidates.js` (what could have paid a bill or debt), `transfers.js` (`transferCandidates` suggests, `confirmTransferPair`, `undoTransfer`), `transaction-list.js`, `deletion.js`, `manual-entry.js`, `merchants.js`, `ledger.js` (import merge, settled holds, ids). |
| `debts/` | `common.js` (`debtBalance`, `debtKey`, `totalDebt`), `credit-cards.js` (`cardBalanceState`), `installment-debts.js` (`advanceDueDateIfCovered`), `loans.js` (the loan model, below), `payments.js` (apply, edit, move, undo), `history.js`, `payoff.js`. |
| `savings/` | `goal-kinds.js` (regular, in checking, capped, sinking), `goals.js`, `checking-goals.js`, `contributions.js`, `account-linking.js` (`goalTransferQueue`: which goal a transfer was for), `capped-funds.js`, `sinking-funds.js`, `savings-strategy.js` (Savings Mode). |
| `subscriptions/` | `detection.js` (recurring charges, cadence, phase-out), `scheduling.js` (next renewals), `reviews.js` (keep/cancel). |
| `insights/` | `spending.js` (by month, by category), `targets.js`. |
| `export/` | `snapshot.js` (`buildFinancialSnapshot`), `markdown.js`, `csv.js` (stacked-table CSV), `coverage.js` (partial months), `transaction-notes.js`, `data-notes.js`, `files.js`. |
| `portfolio/` | The read-only investment tracker, which never feeds the budget. `text.js`, `providers/` (Fidelity readers; the Fidelity, Vanguard, Empower, Schwab and generic profiles), `detection.js`, `parsing.js` (the universal statement reader), `account-types.js`, `accounts.js`, `snapshots.js`, `reminders.js`. |
| `integrations/` | `csv/` (`parseCSV`, the bank adapters in `ADAPTERS`), `simplefin/` (`client.js`: claim, fetch, `simplefinConnectionProblems`; `normalize.js`; `merge.js`; `accounts.js`: `simplefinLoanUpdates`; `constants.js`; `errors.js`). |
| `ui/` | `modals/` (every dialog, by topic), `dashboard/` (`view.js` plus one module per tab or card group), `settings/` (`tab.js` plus one module per section), `charts/`, `components/` (inputs, the inbox toggle), `platform.js`. |
| `plugin/` | `plugin.js` (`BudgetTrackerPlugin`: loading, commands, views) plus one module per group of commands: `recalculate.js`, `simplefin.js` (`syncSimpleFIN`), `import.js`, `export.js`, `payments.js`, `debts.js`, … |
| `styles/` | `NN-name.css`, joined in file-name order. Order matters to the cascade. |

### How the modules fit together

- **Imports and exports.**
  - Every module imports what it uses, by name, from the module that
    declares it, and lists its exports at the bottom. There's no shared
    global object.
  - No two modules declare the same name, so a name means the same thing
    everywhere.
  - Only `integrations/`, `ui/` and `plugin/` import `obsidian`.
- **Layers.** These rules are checked by `tests/test-modules.js`.
  - `core/` depends on nothing else.
  - The money engine depends on `core/` and itself.
  - `integrations/` add the outside world, `ui/` draws, and `plugin/` wires
    it together.
  - There are no import cycles.
- **The three big classes.** `BudgetDashboardView`, `BudgetSettingTab` and
  `BudgetTrackerPlugin` are too big for one file.
  - Each keeps its constructor and core methods in its own module.
  - Each group of its other methods (a tab, a settings section, a set of
    commands) is a plain class in a neighbouring module, for example
    `OverviewTab` in `ui/dashboard/overview.js`.
  - `addMethods()` (`core/mixins.js`) copies those methods onto the real
    class when the module loads, as non-enumerable methods, exactly as if
    they had been written in its body. It refuses a name defined twice.
  - No part uses `super`.
- **The build.**
  - esbuild bundles from `src/main.js`: CommonJS, `obsidian` external, not
    minified, target `esnext` (no syntax lowering), no tree shaking.
  - It drops comments and turns top-level `const`/`class` into `var`. Neither
    changes behavior.
  - `tests/test-build.js` checks the bundle:
    - Every top-level name is still there under its own name. esbuild
      renames a declaration when another module uses it without importing
      it, so this is the missing-import check.
    - `module.exports` is the plugin class.
    - It computes what the source does, and what the last single-file
      version did.

## The per-period engine

`plugin.recalculate()` reads every data file and calls `runAllocation(...)`.
The pay period runs from its fixed start date to the day before the next
payday. `runAllocation`:

1. Builds the ownership index once, so every step below agrees on what each
   transaction is.
2. Collects the period's obligations. These are fixed bills, card minimums,
   BNPL installments, and loan installments (`loanPeriodDues`: the ones due in
   the period, plus the most recent missed one, capped at the payoff amount).
   It also takes upcoming subscriptions and variable necessities.
3. Marks what's already paid, from explicit links: `applied_payments`,
   `linked_payments` and contributions.
4. Holds back a discretionary buffer, `manual` or `auto`.
5. Splits the surplus. Debts go by APR (cards, and loans that take extra); in
   Savings Mode, goals come first.

The results (`periodObligations`, `requiredMinimums`, `payoffBreakdown`,
buffer figures, …) drive the Overview.

## Debts

| Kind | Stored in | Balance comes from |
|---|---|---|
| Credit card | `revolving_debts.json` | `balance_anchor` plus the card's own imported activity (`cardBalanceState`). Applying a payment credits the cycle minimum only; it doesn't subtract again. |
| BNPL plan | `installment_debts.json` | `balance_anchor` minus applied payments; the due date advances when a cycle is covered |
| Loan (`kind: "loan"`) | `installment_debts.json` | `balance_anchor` (typed, or the lender's balance via SimpleFIN) plus interest math (`loanState`). Closed loans move to `closed_loans.json`. |

The loan model:

- **Interest:** car, student and personal loans accrue daily simple interest;
  a mortgage accrues a month's interest and escrow at each due date.
- **Payments:** a payment pays escrow, then interest, then principal. Anything
  unpaid carries forward.
- **Installments:** a payment covers the installment whose window it falls in.
  Windows open `LOAN_EARLY_DAYS` (20) before each due date, and the first one
  opens at funding. A month left part-paid is finished first, then the
  payment's own month, then earlier unpaid months (most recent first), then
  months ahead.
- **Extra toward principal:** a payment flagged `extra` is principal only and
  covers no installment.
- **Dates:** `first_payment_date` pins the due-date series. Moving a started
  loan's due date records `due_history` (the old dates stay for interest) and
  `coverage_from` (payments before it belong to the old dates).

## Data files (`Budget/data/`)

| File | Holds |
|---|---|
| `transactions.json` | Every imported row: `id`, `date`, `amount` (negative is money out), `merchant_raw`, `account_id`, `resolved_category`, `override_label`, transfer fields (`transfer_pair`, `transfer_prev_label`, …) |
| `category_rules.json` | `merchant_pattern` → `home_label`, with an optional `display_name` |
| `categories.json` | Category flags: `is_transfer`, `is_variable_necessity`, `exclude_from_discretionary`, `monthly_target` |
| `accounts.json` | Checking, savings and credit cards: `current_balance`, `balance_updated_at`, `balance_source`, `simplefin_id` |
| `revolving_debts.json`, `installment_debts.json`, `closed_loans.json` | See Debts above |
| `fixed_expenses.json` | Bills: amount, due day or interval, `payment_category`, `linked_payments` |
| `savings_goals.json` | Goals (`contributions`, optional `account_id` / `track_from`) and capped funds (`kind: "capped"`) |
| `paycheck_history.json`, `active_period.json` | Pay periods and paychecks |
| `settings.json` | `DEFAULT_SETTINGS` keys (buffer mode, pay schedule, savings mode) |
| `subscription_reviews.json`, `buffer_sweeps.json`, `debt_history.json`, `category_order.json` | Supporting state |
| `portfolio_accounts.json`, `portfolio_snapshots.json` | The read-only investment tracker |
| `simplefin_accounts.json` | What SimpleFIN last reported (names, balances). Never credentials: those are in `app.secretStorage`. |

## Tests and tools

- **`tests/harness.js`.** Loads the plugin with an Obsidian stub and a small
  DOM shim.
  - By default it loads the modules in `src/` (Node runs them as ES modules;
    `obsidian` resolves to the stub).
  - With `BT_DIST=1` (`npm run test:dist`) it loads the built `main.js`
    instead, as one script.
  - Only names listed in `EXPORTS` or `OPTIONAL_EXPORTS` are exposed, and
    in source mode each must be exported by its module.
  - Nodes come from `el()`, and each has `tag`, `classes`, `_text`,
    `children`, `attrs` and listeners you can dispatch. `SettingStub` records
    every `Setting`'s texts, buttons, dropdowns and toggles, so a test can
    type, pick, flip and click. `global.__notices` collects `Notice`
    messages, and `global.__requestUrl` plays the network (SimpleFIN).
- **`tests/harness-for.js`.** Loads any single-file copy of the plugin the
  same way. The differential tests use it to compare the current code with a
  frozen old copy in `tests/baselines/` ("this refactor changed nothing for
  existing data"). `main.modular-before.js` is the last single-file version,
  from before the modules. Never edit the baselines.
- **Test files.** Each `tests/test-*.js` is a plain Node script: `check(name,
  got, want)` with JSON equality, numbered sections, and a final line reading
  `N passed, M failed`.
  - Tests that check what the code *says* (a comment, a guard, a method's
    body) read `P.sourceText()`, since the built file has no comments.
  - `test-modules.js` loads the engine's modules directly, without the
    Obsidian stub, and enforces the layering rules.
- **`tests/fixtures/`.** A real vault's transactions and a computed result,
  with names and card numbers replaced by placeholders. Used by the render
  snapshots, previews and several tests. Don't add real personal data.
- **`tools/render-snapshot.js` and `tools/settings-snapshot.js`.** Text dumps
  of the Overview and Settings renders. `tools/snapshot.js` compares them
  with the committed copies.
- **`tools/previews/*.js`.** Render a screen or dialog with the real
  stylesheet and Obsidian theme variables, then screenshot it with
  Playwright into `.preview/`. They read the built `main.js` and
  `styles.css`, so build first. `preview-loans.js` loads all of `main.js` in
  the page against a real-DOM Obsidian stand-in, which is the easiest
  pattern to copy for a new dialog.
- **`tools/mutate.py`.** Applies each mutation in a mutations file to the one
  module in `src/` that holds its text, runs the named tests, and always
  restores the module, checking every file byte for byte. With `--dist` it
  rebuilds and tests `main.js` each time. It reports NOT FOUND when a
  mutation's text isn't in `src/` exactly once, and INVALID when its
  replacement leaves the module unparseable or uses a name the module neither
  declares nor imports (checked statically). Stopped with Ctrl-C, SIGTERM or
  SIGHUP, it still restores `src/`.
- **`tools/scope.js`.** Scope analysis: which names code reads without
  declaring or importing them.
  - `tests/test-build.js` and `test-modules.js` use it to hold the bundle and
    every module to the old file's globals, so a forgotten import fails.
  - `tools/unbound-names.js` exposes it to `mutate.py`.
- **`tools/tdz-scan.js`.** Scans every module in `src/`.
- **`tools/migration/`.** The one-time tools that split the single file
  (`docs/REFACTOR.md`). Kept for review; re-running them would overwrite
  `src/`.
