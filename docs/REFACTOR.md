# The modular refactor

The plugin was one 22,804-line `main.js` and one 3,702-line `styles.css`. The
refactor moves it into ES modules under `src/`, which esbuild bundles back into
the same three files Obsidian installs. It is structural only: no financial
rule, data format or screen changes. This document records the baseline it
started from, the plan, and how each step was verified.

## Baseline (before any change)

Taken on the refactor branch at `1e4a07b` (1.32.0, unreleased at the time).

| Check | Result |
|---|---|
| `npm run check` | 3,396 passed, 0 failed across 45 files. Syntax, TDZ scan and both snapshots pass. |
| Browser checks | Skipped by the runner here: Playwright 1.56.0's own Chromium isn't installed in this container. `test-charts-browser.js` run by hand against the preinstalled Chromium (`/opt/pw-browsers/chromium`): 64 passed, 0 failed. |
| TDZ scan | Only the 7 known self-references: `frame`, `outside`, `drawResults`, `btn` ×4. |
| Snapshots | `render.txt` and `settings.txt` unchanged. |
| Mutations | All 11 suites pass: 382 mutations, every one killed except the 2 named as equivalent (`_first window (equivalent)` in loans, `_capped and sinking funds are in it (equivalent)` in checking goals). |
| Strict mode | The whole suite also passes against a copy of `main.js` with `"use strict"` added, so loading the code as ES modules (always strict) changes nothing the tests can see. |
| Previews | All 22 preview scripts ran; their 127 screenshots were kept for comparison. |

No test was failing and nothing was flaky.

## What the code looked like

A scope analysis of `main.js` (acorn, every identifier resolved):

- 524 top-level statements: the `require("obsidian")` destructure, 522
  declarations, and `module.exports = class BudgetTrackerPlugin …`.
- No name is declared twice.
- Two module-level variables are reassigned: `categoryUsageOrder` (by
  `setCategoryUsageOrder`) and `__idCounter` (by `genId`). Each must stay in
  the same module as the function that writes it, since an ES module can't
  assign another module's binding.
- What runs at load time is tiny: 6 constants built from other constants
  (`FILES` from `DATA_DIR`, `ADAPTERS` from the two CSV readers, …) and 44
  classes extending an Obsidian class. Everything else runs only when called,
  so modules can refer to each other freely without load-order bugs.
- Three classes hold more than a third of the code: `BudgetDashboardView`
  (3,896 lines, 52 methods), `BudgetTrackerPlugin` (3,134 lines, 104 methods)
  and `BudgetSettingTab` (1,264 lines, 20 methods). They have only methods,
  with no fields, accessors or statics, and `super` appears only in two
  constructors.
- The section markers (`// ---------- loans ----------`) drifted over time.
  The "form inputs" section holds all 45 dialogs, and "pie chart" holds the
  CSV import merge.

## What depended on `main.js` being one file

- `tests/harness.js` and `tests/harness-for.js` load `main.js` as text and
  `eval` each test-visible name in its single scope.
- `tools/mutate.py` finds each mutation by its exact text in `main.js`.
- `tools/tdz-scan.js` scans `main.js`.
- The snapshot tools and previews load `main.js` (previews inject it into a
  page, and `preview-label.js` cuts declarations out of its text).
- Nine test files assert on the source text (`test-csv`, `test-inputs`,
  `test-issues`, `test-modals`, `test-overview`, `test-phaseout`, `test-setup`,
  `test-ux`), some cutting a method's body out by its indentation.

## How esbuild treats the code

Checked before deciding anything (esbuild 0.28.2):

- It drops comments and reprints the code in its own layout. The shipped
  `main.js` is no longer the readable copy; `src/` is.
- It turns top-level `const`, `let` and `class` into `var` and rewrites
  `Modal` as `import_obsidian.Modal`. Neither changes behavior.
- It drops a module whose imports are never used.
- If one module uses a name without importing it, esbuild renames the real
  declaration elsewhere (`helperFn` becomes `helperFn2`) and leaves the
  reference pointing at a global that doesn't exist. **This is the main risk
  of any split by hand.** So the build is checked for it: every top-level
  name in `src/` must keep its name in the bundle.

## The plan

1. **Baseline**: the above.
2. **Build**: esbuild bundles `src/main.js` into `main.js` (CommonJS,
   `obsidian` external, not minified, no syntax lowering, no tree shaking) and
   concatenates `src/styles/*.css` into `styles.css`. The monolith moves to
   `src/monolith.js` as a single ES module. Tests run against the source
   modules (Node 22 loads them directly), and again against the built
   `main.js`.
3. **Standalone pieces**: constants, money, dates, storage, ids, setup, the
   portfolio statement readers and the CSV readers.
4. **The money engine**: transactions (categorization, ownership, transfers,
   the ledger), the budget (pay schedule, buffer, necessities, obligations,
   allocation), debts, savings, subscriptions, insights and export.
5. **Screens and integrations**: SimpleFIN, the charts, every dialog, the
   dashboard tabs, the settings sections and the plugin's commands.
6. **Styles and tooling**: split the stylesheet, and finish the harness, the
   distribution tests and the tools.
7. **Release and docs.**

### How the code is moved

By a tool, not by hand. `tools/migration/split-monolith.js` reads the old
file and `tools/migration/module-map.js`, which places every declaration and
method in a module. It copies each one byte for byte, works out each module's
imports from what its code actually references, and writes the export lists.
Comments above a declaration move with it. The three big classes keep their
constructor and core methods in their own module. Their other methods are
grouped by tab, section or command into plain classes in neighbouring
modules, which `addMethods()` copies back onto the class at load time.

`tools/migration/verify-equivalence.js` then parses old and new
independently. It checks that every declaration and every method is present
exactly once and character for character identical, and that nothing else
was added beyond imports, exports and that wiring.

The map was checked before anything was written:

- **Cycles.** There are no import cycles. Seven placements were adjusted to
  get there. For example, `isCheckingGoal` sits with the other goal-kind
  checks, and `SimpleFINError` got its own module.
- **Layering.** Nothing in core or the money engine imports a screen,
  Obsidian, or SimpleFIN code. That meant three moves:
  - The date formatters the export uses moved from the chart helpers to
    `core/dates.js`.
  - The pie palette moved to `core/palette.js`.
  - `merchantWords` moved from the SimpleFIN merge to
    `transactions/merchants.js`.
- **Load order.** No load-time reference crosses a module boundary inside a
  cycle (there are none).

### What every step must pass

- The full suite against the source modules, and again against the built
  `main.js` (`npm run test:dist`).
- `npm run check:build`: the committed `main.js` and `styles.css` are exactly
  what `src/` builds.
- The equivalence check against the frozen pre-refactor file.
- The bundle name check: no top-level name was renamed.
- From the money-engine step on: all 11 mutation suites, now applied to
  `src/`, each mutation killed by the same tests as before.
- The snapshots, unchanged, and the previews, compared pixel for pixel
  against the baseline screenshots.
