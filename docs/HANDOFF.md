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

### Pay periods: decisions needed before more fixes

The monthly-payday fix (29th–31st) went through four rounds of independent
review. What shipped is the fix itself, plus two changes the reviews vetted:
- the start repair doesn't move a period's start on or after its payday, so a
  period left open into payday keeps its leftover;
- a stale start is repaired when the plugin loads, not only on recalculate,
  so Enter Paycheck can't mistake a running period for a closed one after
  upgrading.

Everything below is older than that fix. Rules to fix each case were tried:
- moving or merging paycheck history lines to follow a corrected start;
- repairing only "the schedule's current period";
- leaving starts that are paydays alone;
- folding periods in Enter Paycheck;
- starting a rolled period where the last one ended.

Each fixed its own case and broke another, and the third review caught real
paychecks being deleted. They were all backed out. The underlying question
is how a pay period should behave when you deviate from your schedule.
Answer that first, then fix these together. Never move records to follow a
repaired start.

- **A paycheck that comes early** is settled: you're asked (see "Early
  paychecks" below). A period can still close before its recorded end when
  you're paid on a payday you'd typed as skipped, or with the next paycheck
  after a change of schedule.
  - What's offered then: the period's whole allowance minus what's been spent
    so far. That includes days not yet lived, fully so in auto mode, so it
    can over-suggest. You see and can edit the amount before anything moves.
  - Decision: should a period closed early this way be cut short at the new
    period's start, as an early paycheck's now is?
- **A later next payday typed on purpose** (paid the Monday after a weekend
  payday, a skipped check). A recalculation on the schedule's payday inside
  the period cuts it there into a short stub: the allowance is given again,
  and the leftover up to that day is never offered.
- **A pay schedule set or changed mid-period.**
  - The running period's start moves to the new schedule's at the next
    recalculation.
  - If Enter Paycheck runs before any recalculation, it compares the old start
    with the new schedule's, takes the running period for a closed one, and
    offers its allowance now and again when it ends.
  - Entering the running period's paycheck again can date the new line on an
    earlier paycheck's date and replace it.
- **A detected (not saved) pay schedule and a period that lapses before a
  reload.** The roll on load uses only the saved schedule, so that period's
  leftover is never offered.
- **A second history line for one period** when a paycheck is entered again
  on another date: with no schedule (each period starts the day its paycheck
  is entered), or once after upgrading, when a start the old arithmetic saved
  was put right. The export counts both. It can't be told apart from a real
  second paycheck (a bonus) by the data.
- **Test gap.** Only `test-sinking-sync.js` notices if `recalculate` stops
  passing sinking-fund rows to the allocation, and only because a row it
  expects is missing (the "recalculate leaves them out" mutation).

### Early paychecks: how the question works

Enter Paycheck asks "Irregular paycheck: reset schedule, or keep pay
periods?" when all of these hold:
- there's a pay schedule, saved or found from your paychecks;
- the running period hasn't reached its recorded end;
- the paycheck came on a day that isn't a payday. Its day is the picked
  deposit's date, or today without one;
- that day is past the running period's halfway point. Nearer its start,
  it's taken as that period's paycheck entered again, as before. A period
  with no paycheck entered yet is waiting for this one, so without a deposit
  it isn't asked. That means no `enteredOn`: a roll leaves it unset, and a
  balance update clears `autoRolled`, so the roll mark can't be relied on.

Both answers start the new period on the paycheck's day and save the
schedule in Settings. The period it cut short ends that day: its leftover
counts spending up to then, and spending from then on is the new period's.
- **Reset** re-anchors the schedule on that day. Twice a month, only the
  payday it came early for moves. If the paycheck came on the other payday's
  day of the month, no reset can work, so only Keep is offered.
- **Keep** records that payday as paid early, in the schedule:
  `paySchedule.moved = { "2026-12-14": "2026-12-10" }`.
  - `nextPaydayFrom` and `currentPeriodStart` honour it, and so does
    everything built on them: the period start and its repair, the roll,
    paychecks left before a goal, the deposits Enter Paycheck lists, its
    prefilled payday, and the Settings list of next paydays.
  - The kept period needs no special handling anywhere else.
  - A schedule found from your paychecks is saved as it was found, with the
    move. Found again after this paycheck is filed, it would count from this
    paycheck.
  - Moves over about a year old are dropped when another is added.
  - `movedPaydays` ignores a move that isn't onto one of the schedule's
    paydays, or that would land on or before the payday before it (as
    paid, if that one moved too, so a run of early paychecks chains). That
    keeps paydays in order after the schedule is changed. It checks once per
    schedule and caches the result: with dozens of moves, checking on every
    call made a recalculation take 40 times as long.
  - A kept monthly period can run past 35 days, so Enter Paycheck accepts the
    schedule's own payday up to 62 days out. A typed date is still held to
    35.

Closing the question enters nothing, and the deposit isn't filed.

Known limits:
- Entering this period's paycheck again late in the period, with no deposit
  picked, is asked about. Pick its deposit and it isn't.
- Enter Paycheck preselects the newest deposit already filed as Paycheck. If
  no rule files the early deposit, that's the running period's own, and left
  picked it means "this period's paycheck again": not asked. Pick the new
  deposit and it is. (Unfiled deposits are never preselected, so a refund
  isn't filed as pay.)
- With no saved schedule, if a rule files the early deposit as Paycheck
  before you enter it, the schedule found from your paychecks already counts
  from it, so you aren't asked. The running period moves to that day at the
  next recalculation, as a reset would.
- Kept, the payday it beat is no longer a payday. A deposit dated on it, a
  few days into the kept period, is that period's paycheck again (it
  replaces its line), as in any period.
- Obsidian left open past a period's end keeps that period in memory until
  you enter a paycheck (the "open into payday" behaviour). An early paycheck
  for the period after is then taken as the missed period's paycheck,
  without the question. After a reload, it's asked about.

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
