# Handoff: where things stand

Written at 1.27.0 (Sep 28, 2026), when work moved from a Claude chat session
into this repo. Every version before this was built in that chat, with the
same test tooling that's now in `tests/` and `tools/`.

## State at handoff

- **Version:** 1.27.0. All 2,684 checks pass, the TDZ scan is clean, and the
  snapshots are committed.
- **1.27.0 (Loans)** was the last feature. It added the Loan type (car,
  mortgage, student, personal), a future first payment date, SimpleFIN
  lender balances, closing a loan (sold, traded, refinanced, paid off, with
  equity or a shortfall), and the "Extra toward principal" toggle in Apply
  Payment.
- **Audits.** Two independent audit rounds found 16 bugs, then 5 more; all
  are fixed. Their regressions are sections 9–11 of `tests/test-loans.js`,
  and `tools/mutations/loans.py` has 38 mutations, all killed except one
  equivalent mutation.

## The modular refactor (after 1.32.0)

The single 22,804-line `main.js` became ES modules under `src/`, bundled by
esbuild back into the same three files. `docs/REFACTOR.md` has the baseline,
the plan and how each step was verified.

- **Nothing a user sees changed**: no calculation, data format or screen.
  `tools/migration/verify-equivalence.js` showed every declaration and method
  of the old file is in `src/` exactly once, character for character.
- **Verified** with the whole suite run against the modules and against the
  bundle, all mutation suites run against `src/`, the snapshots, and
  `tests/test-build.js`, which compares results with the last single-file
  version (`tests/baselines/main.modular-before.js`).
- **The build.** `main.js` and `styles.css` are generated but committed, as
  Obsidian installs them straight from the release. The release workflow
  rebuilds them and refuses to attach files that don't match `src/`.
- **One cosmetic difference.** In the built file `MarkPaidModal.name` reads
  `_MarkPaidModal` (esbuild names a self-referencing class's inner binding
  apart). Nothing reads it; `tests/test-build.js` pins every other name.
- **Big classes keep their methods in parts.** The dashboard view, the
  settings tab and the plugin are each spread over several modules, joined by
  `addMethods()` (`core/mixins.js`). It's plain composition, chosen over
  inheritance chains so each tab or command group sits in its own file with
  no change to how `this` works.

## Setup notes

The plugin imports transactions from SimpleFIN Bridge or CSV. When a bank shows
"Auth required", the fix is signing in again at SimpleFIN Bridge, not in the
plugin. Never assume any particular bills, accounts or rent in code or fixtures;
all test data is synthetic.

## Decisions and why (so they aren't undone)

- **Transfers are confirmed, not automatic** (1.26.0). Two rows of the same
  amount, opposite signs, on different accounts within 5 days are *suggested*
  as a transfer. The user said a real vendor charge can match a transfer
  amount exactly, so a person decides. Confirmed pairs are hidden from the
  transaction list and can be undone.
- **The label window is minimal** (1.26.1). It shows the name and amount,
  Category, Name, and Just this one / Apply to all, with "It's a transfer"
  set apart. The rule pattern is folded under "Applies to: …". The user
  called the earlier version "a LOT of information just to edit a
  transaction."
- **Sync notices are one line** (1.25.2), for example "Synced — 3 new · 2
  balances updated". Problems are grouped per bank, behind "see details".
- **Balances** (1.25.1–1.25.2).
  - A SimpleFIN balance is stamped with the bank's own balance date, not the
    sync time.
  - A balance the user typed after that is kept.
  - A 1.25.1 bug stamped the sync time instead, which let a stale bank
    balance overwrite a newer typed one.
- **SimpleFIN 43-day cap.** The bridge warns when a request goes past 45
  days. That warning once held every account's import marker back, so every
  sync requested the whole window again. The cap is 43 days, and the advisory
  is excluded from errors.
- **Snapshot export** (1.23.x). It's a stacked-table CSV (Summary, Cash &
  Savings, Debts & Credit, Subscriptions & Necessities) with raw numbers, plus
  Markdown.
  - A later request added 3-month spending, explicit rent and Insights targets.
  - The user then asked for it rolled back, saying they'd edit that part
    themselves. It stays out.
  - 1.32.0 made the snapshot say what it is without adding that analysis back:
    the surplus is labelled "before everyday spending", income is the average
    of recent paychecks, plans are capped at what's left, and a Data health list
    leads. An outside review also asked for a typical-discretionary-spending
    row, a reconciliation against actual spending, a table of categories the
    surplus doesn't count, and scheduled-vs-actual drift per bill. Those are
    the same 3-month spending analysis that was rolled back, so they were held
    for the user to say yes. "Cash not earmarked" was skipped too: it assumes
    where goals with no linked account keep their money.
- **Goals linked to a savings account** (1.24.0) are optional. When several
  goals share an account, the user assigns each transfer to a goal.
- **Loans.**
  - Nothing is reserved before the first payment's pay period.
  - Only the most recent missed installment is reserved. Older gaps are
    usually payments made from an account that isn't imported, and reserving
    all of them would swallow the budget.
  - An unflagged payment pays ahead; a flagged one is extra principal. The
    toggle suggests "extra" when this month is already paid and the amount
    isn't about one installment.
  - A mortgage paid a few days early is charged interest as of its due date,
    as lenders do.

## Open items and ideas

Found by the independent reviews of the pay-period fixes. They're older than
those fixes, and each needs a decision about how the plugin should behave
before it can be fixed:

- **A period that closes before its recorded end.** This happens with a
  paycheck entered before its payday (the deposit lands early, pay arrives the
  Friday before a weekend payday), with being paid on a payday you'd typed as
  skipped, or with the next paycheck after a change of schedule.
  - What's offered: the period's whole allowance minus what's been spent so
    far. With an automatic allowance, that includes days not yet lived, so
    the suggestion can be too high. You see and can edit the amount before
    anything moves.
  - Example: entering the paycheck the day before payday, then again on
    payday, offers about $733 in auto mode against a real $415.
  - Why it shows up more now: the old code mostly lost these sweeps
    altogether. Its start repair folded the period into the next one. The
    pay-period fixes keep a period that starts on a real payday, so its
    leftover is offered now. In a fuzz of 400 random lives: 7,572 days
    covered by a sweep against 4,523 before, but 79 sweeps offered before
    their period's recorded end against 48.
  - A paycheck entered before its payday is also taken as this period's
    paycheck entered again, so the previous paycheck's history line is
    overwritten (same date).
  - It needs a decision: should a period that closes early be cut short at
    the new period's start, with an automatic allowance prorated to the days
    lived? And should an early paycheck start the new period on the day it's
    entered, or on the payday?
- **A schedule saved after periods were entered without one.** If a period
  entered that way has ended, the next paycheck's period begins at the
  schedule's start, which can fall before that end. A few days then belong to
  both, and both leftovers count them. This happened in 2 of 1,000 fuzzed
  lives; the old code lost the earlier leftover instead. Starting the new
  period at the old one's end fixed it, but it also added duplicate history
  lines (a re-entry after a typed next payday had passed started a new
  period), so it was left out.
- **A detected (not saved) pay schedule and a period that lapses before a
  reload.** The roll on load uses only the saved schedule, so that period's
  leftover is never offered. The fix could be rolling with the detected
  schedule too, or asking to save it.
- **A second history line for one period.** It appears when a paycheck is
  entered again on a different date from the first entry: with no schedule
  (each period starts the day its paycheck is entered), or after a stale
  start was put right. The export then counts both lines. It can't be told
  apart from a real second paycheck (a bonus) by the data. Re-dating or
  merging lines to avoid it was tried during the pay-period fixes; the third
  review showed it deleting real paychecks after a schedule change, so it was
  taken out. A duplicate is the lesser harm.
- **Test gap.** Only `test-sinking-sync.js` notices if `recalculate` stops
  passing sinking-fund rows to the allocation, and only because a row it
  expects is missing (the "recalculate leaves them out" mutation).

Nobody has asked for the items below; raise them only if relevant.

- **Apply Payment is wordy.** It opens with two explanatory paragraphs for
  every debt type. It's a candidate for the same trim the label window got
  in 1.26.1.
- **Unverified portfolio profiles.** The Vanguard, Empower and Schwab
  statement profiles were written from general knowledge, not real
  statements. They need a real pasted statement to verify; the
  light-confirm step is the safety net.
- **Loans already underway.** For a loan added part-way through, "As of"
  should be the last payment date, and the dialog's hint says so. Nothing
  infers it.
- **`loanState` ignores the as-of date for payments.** It counts every
  applied payment regardless of the date passed in. That's fine for "today",
  which is all the UI asks for.
- **Legacy undated payments.** An `applied_payments` entry with no `date` and
  no `applied_on` counts as today. Loans are new enough that none should
  exist; BNPL entries behave as they always have.

## How past sessions worked (keep doing this)

1. Read the request literally. Build the smallest thing that does it, and
   keep the UI terse.
2. Write tests alongside the code, including the negative cases (what must
   *not* happen).
3. For money logic, have a separate agent write runnable repro scripts
   against the code, then fix what they find and add each repro as a test.
4. Take preview screenshots of any UI (dark, and 390px wide), look at them,
   and trim.
5. Build, then run the full check (the build check, the TDZ scan, the
   snapshots and the suite against both `src/` and the build) and the
   mutations.
6. Write a changelog entry and bump the version. Then give the user a short
   summary: what changed, how to use it, and which files to copy.
