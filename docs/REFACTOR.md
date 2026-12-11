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

## Results

### What came out

- **132 modules in `src/`.** The median is 138 lines; the largest is the
  Overview tab (1,062).
  - Per folder: `core` 8, `budget` 8, `transactions` 11, `debts` 7,
    `savings` 8, `subscriptions` 3, `insights` 2, `export` 7, `portfolio` 9,
    `integrations` 8, `ui` 44, `plugin` 16.
  - The stylesheet is 31 parts in `src/styles/`.
- **No import cycles.** Core and the money engine import neither Obsidian
  nor the screens. `tests/test-modules.js` now enforces this, and it loads
  the engine in a bare Node with no Obsidian at all.
- **The three big classes are split into 29 parts**, attached by
  `addMethods()`.
- **The shipped files.**
  - `main.js` is 832 KB, down from 1,023 KB, because comments are dropped.
  - `styles.css` is the old file byte for byte, plus a two-line header.

### How it was verified

- **Equivalence.** `tools/migration/verify-equivalence.js` against
  `tests/baselines/main.modular-before.js`:
  - All 478 declarations and the 315 methods of the 45 classes are present
    once, character for character.
  - Nothing else was added beyond 759 import lists, 131 export lists, the
    29 part classes, 3 `addMethods` calls and the entry point's
    `module.exports` line.
  - It was run after every step.
- **The suite.**
  - With a browser, 3,578 checks passed against `src/` and against the built
    `main.js` before the review's tooling fixes (3,582 after; see below). The
    pre-refactor commit had 3,501, and the rest are the new build and module
    tests.
  - No existing check was removed, and no assertion changed.
  - Without a browser (the default here), it's 3,473 and 3,473.
- **The bundle.** `tests/test-build.js` confirms these things:
  - Every top-level name survives unrenamed, so there are no missing imports.
  - `module.exports` is the plugin class.
  - Source, fresh build and the old single file compute identical results:
    the allocation in two modes, loans, debt balances, the snapshot and its
    Markdown and CSV, transaction notes, the subscription audit,
    necessities, transfers, pay-schedule detection, categorization and CSV
    parsing, all on the fixture data.
- **Snapshots.** Overview and Settings are unchanged at every step.
- **Previews.** All 22 preview scripts were re-run against the built files.
  - 120 of the 127 screenshots are byte-identical to the baseline.
  - The other 7 (the portfolio tab and two showcase screens) differ by a few
    hundred pixels. Re-shooting them from the *old* code gives differences
    of the same size, so those screens vary from run to run on their own.
- **Mutations.**
  - Every suite was re-run on the final tree, twice: against `src/`, and with
    `--dist`, rebuilding and testing `main.js` for each mutation. Both runs:
    - all 382 mutations found and valid;
    - every one killed, except the same two the baseline names as equivalent.
  - Per-mutation results matched the baseline line by line after the money
    engine moved. The only differences were the mutations migrated below.
  - Five mutations had to be migrated because their replacement text used
    a name the module they now land in doesn't import:
    - `addLoanMonths`
    - `regularGoals`
    - `toLocalISO`
    - `goalAccountChoices` (two mutations)
  - The tests then died of a ReferenceError instead of noticing the change.
    Each now spells the same computation with names in scope and is killed
    exactly as in the baseline.
  - `tools/mutate.py` now reports such a mutation as INVALID instead of
    killed.
  - That check also caught one that was **always** invalid, on the old file
    too: "Paid isn't on the Overview row" called the test harness's `el()`.
    It's fixed, and now fails `test-sinking.js` on the missing button.
  - A second check, that each mutated module still parses (and with
    `--dist`, builds), caught another that never parsed:
    - "recalculate leaves them out" was one bracket short.
    - It now passes holds for no goals, as intended.
    - Only `test-sinking-sync.js` notices, and only because its sinking row is
      missing. That's a thinner net than the other sinking mutations have,
      and a test gap from before the refactor; it's noted, not widened here.
- **Independent review.** A separate agent tried to falsify the claim with
  runnable scripts and could not.
  - **Differential fuzzing.** 14,500 random worlds × 24 call groups × the
    three implementations (old file, built `main.js`, source modules), in 7
    time zones including DST edges, leap days and month ends:
    - 348,000 three-way comparisons, 0 differences.
    - Before trusting that, it confirmed the fuzzer flags 11 of 12 deliberate
      one-line money changes to the old file. The 12th is likely equivalent.
  - **The bundle, compared by syntax tree** with the old file: structurally
    identical apart from esbuild's known rewrites. All 90 load-time reads hit
    initialised names.
  - **Globals.** The modules read exactly the old file's globals.
  - **Snapshots.** Identical from all three.
  - **It found one difference the refactor introduced**, and it is cosmetic.
    In the bundle, `MarkPaidModal.name` reads `_MarkPaidModal`. The class
    refers to itself, so esbuild names its inner binding apart.
    - Nothing reads `.name`; it shows only in stack traces.
    - esbuild's `keepNames` would fix it only by adding about 700
      `__name()` calls to the bundle, so it's kept.
    - `tests/test-build.js` now pins every function's and class's `.name`,
      with this one listed.
  - **It noted**, with no effect, that the prototype key order of the
    dashboard view and the plugin changed: part methods come after the core
    ones. The set of keys and every descriptor are identical.
  - **Four weaknesses in the new tooling, all fixed:**
    - The bundle check missed a forgotten *Obsidian* import, which leaves a
      bare global instead of a rename. The build test and `test-modules.js`
      now require that nothing reads a global the old file didn't.
    - `mutate.py` spotted a mutation's unbound name only by grepping test
      output, which a `catch` that logs `e.message` hides. It now checks
      statically (`tools/unbound-names.js`).
    - `mutate.py` didn't restore `src/` on SIGTERM or SIGHUP. It does now,
      checked by stopping a run part-way.
    - `build.mjs` did nothing when run through a symlinked path. It now
      resolves the path first.
  - **It found one bug that predates the refactor**, present in the old file
    and the new code alike. A monthly payday on the 29th–31st gave the wrong
    period start. It was left alone in the refactor, then fixed separately
    afterwards, at the user's go-ahead (1.32.1 changelog,
    `tests/test-pay-days.js` sections 8–9).
- **Final count.** With a browser, 3,582 checks pass against `src/` and the
  same against the built `main.js`: the pre-refactor 3,501 plus 81 new build
  and module checks.

### Compatibility adjustments to the tests

No assertion changed. What changed is how some tests reach the code:

- Tests that check what the code *says* read the source (`P.sourceText()`)
  instead of `main.js`, which no longer has comments.
- The two helpers that cut a method's body out of the source also stop at the
  end of its class, since the last method in a file is no longer followed by
  a sibling.
- `harness-for.js`, asked for the current `main.js` while the tests run from
  source, hands back the main harness: the source modules load once per
  process.

### What could not be verified here

- The plugin wasn't run inside Obsidian itself; there is no Obsidian in this
  container. The bundle was loaded the way Obsidian loads it (CommonJS,
  `require("obsidian")` supplied, `module.exports` read). Every screen was
  rendered against the stub and in Chromium. It still deserves one look in a
  real vault before release.
- The release workflow was dry-run locally from a clean `npm ci` (build
  check and `npm run check` pass). The GitHub-only steps, attestation and
  upload, only run on a real tag.
