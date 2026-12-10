# Budget Tracker — Obsidian plugin

A per-paycheck budget dashboard that lives in an Obsidian vault. It imports
bank transactions (CSV, or SimpleFIN Bridge sync), tracks cards, BNPL plans,
loans, fixed bills, subscriptions and savings goals, and each pay period works
out what's owed before the next payday and what's left to spend.

This file is the guide for anyone working on the code, person or AI agent.
`CLAUDE.md` adds only what's specific to Claude.

Current version: see `manifest.json`. History: `CHANGELOG.md`. Where things
stand and what's next: `docs/HANDOFF.md`. How the code is laid out:
`docs/ARCHITECTURE.md`. Where to find the code for a given change:
`docs/NAVIGATION.md`.

## The plugin ships as three files, built from `src/`

- `src/` holds the code as plain-JavaScript ES modules: `core/`, the money
  engine (`budget/`, `transactions/`, `debts/`, `savings/`, `subscriptions/`,
  `insights/`, `export/`, `portfolio/`), `integrations/`, the screens (`ui/`)
  and the plugin's commands (`plugin/`). Styling is in `src/styles/`.
- `npm run build` (esbuild, `build.mjs`) turns that into:
  - `main.js`: one CommonJS file with `require("obsidian")` as its only
    dependency.
  - `styles.css`: `src/styles/*.css` joined in file-name order.
- `manifest.json` holds the version number.

The user installs by copying those three files into
`<vault>/.obsidian/plugins/budget-tracker/`. `main.js` and `styles.css` are
committed, but they're generated: **never edit them by hand.** Edit `src/`,
run `npm run build`, and commit the rebuilt files with the change.
`npm run check` fails if they don't match `src/`. The plugin's data lives in
the vault, under `Budget/data/*.json`, never in the repo.

## Commands

```bash
npm install            # esbuild, acorn (TDZ scan), playwright (browser checks)
npm run build          # src/ → main.js and styles.css
npm run dev            # rebuild on every change under src/
npm test               # every tests/test-*.js against src/, in parallel (~15s)
npm test -- loans      # just the files whose names match
npm run test:dist      # the same tests against the built main.js
npm run check:build    # the committed main.js and styles.css are what src/ builds
npm run tdz            # new const/let self-references (a real crash class here)
npm run snapshots      # Overview + Settings render structure vs tools/snapshots/
npm run check          # all of the above: build check, syntax, tdz, snapshots, both test runs
npm run mutate:loans   # break the loan core on purpose; tests must notice
node tools/previews/preview-loans.js   # screenshots → .preview/ (look at them)
```

Browser checks run when Playwright can launch Chromium. If its own browser
isn't installed, set `PW_EXECUTABLE` to a Chromium binary; otherwise they're
skipped and the runner says so. Nothing else depends on a browser.

## How to work here

These are the user's standing expectations, learned over many versions.

1. **Pull first. The user edits files themselves.** Always work from the
   repo's current `src/`. Never paste in an older copy from memory.
2. **Every change gets tests.** Put them in the matching
   `tests/test-<feature>.js`, or a new file for a new feature. A test reaches
   a function through `tests/harness.js`. So export the function from its
   module, and add its name to `EXPORTS` there, or to `OPTIONAL_EXPORTS` if
   it's missing from the old single-file copies in `tests/baselines/`.
3. **Before calling anything done**, run:
   - `npm run build`, then `npm run check`: everything has to be green.
   - For money math (allocation, loans, balances, matching): add mutations
     under `tools/mutations/` and run them. A surviving mutation is a missing
     test. Mutations apply to `src/`. Each one's text must occur exactly once
     there, or it reports NOT FOUND. Its replacement may only use names the
     module already imports, or it reports INVALID: a test that dies of a
     ReferenceError hasn't noticed anything.
   - For UI changes: a preview script under `tools/previews/` in dark theme
     at phone width (390px), then actually look at the screenshot. Check for
     overflow and for clutter. Previews read the built `main.js`, so build
     first.
   - `npm run snapshots`: if the Overview or Settings render changed on
     purpose, run `npm run snapshots:update` and let the diff go in the
     commit. If it changed and shouldn't have, you broke something.
4. **Get an independent review of risky logic.** For anything that moves
   money numbers, have someone who didn't write it (a separate agent) audit
   it with runnable repro scripts. Two rounds of that found 21 real loan bugs.
5. **Ship a version.**
   - Bump `manifest.json`: minor for a feature, patch for a fix. Do it **only
     on release day**, in the same step as publishing the GitHub release.
     Obsidian reads the latest version from `manifest.json` on `main` and
     downloads that version's release files, so a manifest ahead of the last
     release shows every user an Update button that fails. Until then the
     manifest stays at the last released version and the changelog heading
     reads `## x.y.z (unreleased)`.
   - Add a `CHANGELOG.md` entry at the top: `## x.y.z`, then `### Added` /
     `### Changed` / `### Fixed`, with bold lead-ins, written for the user.
     The user reads these, so say what they'll see and do, not how the code
     works.
   - Tell the user which of the three plugin files changed.
   - Release day: after the push, the user creates the GitHub release (tag =
     the version, no "v", target `main`). `.github/workflows/release.yml`
     then installs, rebuilds, checks the build matches what's committed, runs
     the checks, and attaches `main.js`, `manifest.json` and `styles.css` from
     the tagged commit with build attestations, within a few minutes. The user
     checks all three show under Assets. If the checks failed, nothing is
     attached: fix it rather than attaching by hand.

## The user's preferences (important)

- **Terse UI.** Notices are one short line. Dialogs show only what there is
  to decide: no explanatory paragraphs, no redundant labels, and details
  folded away. They pushed back hard on a cluttered label dialog and on a
  multi-paragraph sync notice. When adding UI, cut words.
- **Never invent data.** Don't fill in numbers, categories or assumptions they
  didn't give. Don't pad exports with guessed figures.
- **Don't over-ask.** They dislike being asked "what about rent and food?"
  about things they didn't raise. Make the sensible call, and ask only when a
  wrong guess would be expensive.
- **Money safety over automation.** Anything that could misfile real money
  gets confirmed by the user, never done automatically. For example, a vendor
  charge can exactly match a transfer amount, so transfers are only suggested.
- **Plain language.** Use sentence case and "you". No jargon in user-facing
  text. Code comments explain *why*, in plain English.
- They use it on desktop and phone, in dark theme.

## Conventions in `src/`

- **Modules.**
  - Each file starts with a one-line comment saying what it holds.
  - Imports go at the top and one `export { … }` list at the bottom.
  - Import what you use, by name, from the module that declares it. There is
    no shared global object. (A missing import is a real bug: esbuild would
    rename the declaration, and `tests/test-build.js` catches it.)
  - No import cycles.
- **Layers.** `tests/test-modules.js` enforces these rules.
  - `core/` imports nothing outside `core/`.
  - The money engine (`budget/`, `transactions/`, `debts/`, `savings/`,
    `subscriptions/`, `insights/`, `export/`, `portfolio/`) imports `core/`
    and itself.
  - Only `integrations/`, `ui/` and `plugin/` may import `obsidian`, and the
    engine never imports them.
- **Dates** are local `"YYYY-MM-DD"` strings. Use `todayLocal()`, `addDays()`
  and `daysBetween()` (`core/dates.js`), and never `new Date(str)` arithmetic
  across DST. Money goes through `round2()` (`core/money.js`). A transaction
  `amount < 0` is money out.
- **Data files** are read with `readJSON(app, FILES.x, fallback)` and written
  with `writeJSON` (`core/storage.js`). A missing file is the fallback value.
  Add new files to `FILES` (`core/constants.js`); the setup button and its
  test pick them up automatically.
- **Transaction ownership is derived, never stored.** `buildOwnershipIndex`
  and `completeOwnership` (`transactions/ownership.js`) decide which bucket
  (debt, bill, goal, subscription, transfer, necessity or discretionary) owns
  each transaction. Explicit links (`applied_payments`, `linked_payments`,
  `contributions`) outrank inference. Don't add a parallel classifier.
- **Logic and UI stay apart.**
  - Keep logic in pure functions in the engine modules, so the tests can
    call them.
  - UI goes in `Modal` subclasses (`ui/modals/`) and the dashboard's
    `render*` methods (`ui/dashboard/`).
  - The three big classes (the dashboard view, the settings tab, the plugin)
    keep their constructor and core methods in their own module. Their other
    methods sit in neighbouring modules, as plain classes that `addMethods()`
    attaches. Add a method to the part it belongs with. Don't use `super` in
    a part's method.
- **Module state.** A module-level `let` can only be reassigned by its own
  module (`categoryUsageOrder`, `__idCounter`). Keep any new one next to the
  function that writes it.
- **Secrets.** SimpleFIN credentials live in `app.secretStorage`, never in a
  data file.
- **TDZ.** The scan's known, safe self-references are `frame`, `outside`,
  `drawResults` and `btn` ×4. Anything new fails the scan: check it isn't read
  while it's still being initialised.
- **Styles.** `src/styles/NN-name.css` are joined in file-name order, and
  later rules win ties, so keep a rule in the part it was in. Add new parts
  with a number that puts them where they need to be in the cascade.

## Things that are deliberate (don't "fix")

The reasons are in `docs/HANDOFF.md`.

- **Loan payments.**
  - An unflagged payment is a regular payment. If it's early or large, it pays
    installments ahead.
  - Only payments marked **Extra toward principal** are principal-only, and
    then next month is still due. The toggle in Apply Payment auto-suggests
    this.
- **Missed installments.** For a loan, only the most recent missed
  installment is reserved, not every one since.
- **Transfers.** Transfer pairs are suggested and the user confirms them.
  They are never auto-hidden.
- **SimpleFIN history.** Requests are capped at 43 days
  (`SIMPLEFIN_MAX_DAYS`), and the bridge's 45-day advisory is ignored on
  purpose.
- **Balances.** The newest stamp wins: the bank's own balance date versus the
  time the user typed a balance.
- **Snapshot export.** The financial snapshot export has no 3-month
  spending, rent or insights section. It was added, then rolled back at the
  user's request. Don't re-add it unless asked.
- **The build.**
  - `main.js` has no comments and esbuild's own layout: the readable code is
    `src/`.
  - The build doesn't minify, lower syntax or tree-shake, so the shipped
    code is the source, re-printed.
  - `tools/migration/` holds the one-time tools that split the old single
    file. They're kept for review, not for re-running.
