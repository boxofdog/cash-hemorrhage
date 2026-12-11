// Recalculating the period: reading every data file and running the allocation.

import { runAllocation } from "../budget/allocation.js";
import { accountLabel, adoptCashBalance, cashAccount } from "../budget/balance-source.js";
import { bufferAllocationStale, captureBufferAllocation } from "../budget/buffer.js";
import { redatePaycheckEntry } from "../budget/paychecks.js";
import { currentPeriodStart, nextPaydayFrom, repairedPeriodStart, resolvePaySchedule } from "../budget/pay-schedule.js";
import { FILES, VIEW_TYPE } from "../core/constants.js";
import { daysBetween, todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { logDebtSnapshot } from "../debts/history.js";
import { withoutFundAccountRows } from "../savings/capped-funds.js";
import { earmarkedSavings } from "../savings/goals.js";
import { sinkingHolds } from "../savings/sinking-funds.js";
import { buildSubscriptionAudit } from "../subscriptions/detection.js";
import { upcomingSubscriptions } from "../subscriptions/scheduling.js";

class Recalculation {
  // The subscriptions the audit is still keeping. Needed wherever an ownership
  // index is built outside runAllocation, so a recurring charge is recognised as
  // subscription money there too rather than reading as ordinary spending.
  async keptSubscriptionKeys(transactions = null, rules = null) {
    const txs = transactions || (await readJSON(this.app, FILES.transactions, []));
    const rls = rules || (await readJSON(this.app, FILES.rules, []));
    const reviews = await readJSON(this.app, FILES.subscriptionReviews, []);
    return buildSubscriptionAudit(txs, reviews, rls)
      .filter((s) => s.status === "keep")
      .map((s) => s.key);
  }

  async recalculate() {
    if (!this.lastPaycheckInputs) return null;
    // Cash on hand is the checking account's balance whenever that's newer than
    // the period's copy — a sync here, or one on another device that reached
    // this vault since the period was loaded. Done first, so everything below
    // works from the current figure, and it's what gets saved with the period.
    adoptCashBalance(
      this.lastPaycheckInputs,
      await readJSON(this.app, FILES.accounts, []),
      await readJSON(this.app, FILES.transactions, [])
    );
    const { paycheckAmount, checkingBalance, alreadyDeposited, nextPaydayStr } = this.lastPaycheckInputs;
    // The period START stays fixed at whenever the paycheck was entered — it does
    // NOT advance to today. Moving it forward would silently drop fixed expenses
    // that came due earlier in the period but haven't been paid yet.
    let todayStr = this.lastPaycheckInputs.periodStartStr || this.lastPaycheckInputs.todayStr;

    // Repair periods stored before the start was derived from the schedule.
    // Without this an existing period keeps its entry-date start forever.
    // (loadActivePeriod does the same, so no command sees a stale start.)
    const schedForStart = resolvePaySchedule(
      this.settings,
      await readJSON(this.app, FILES.transactions, [])
    );
    const repaired = repairedPeriodStart(schedForStart, todayStr, nextPaydayStr, todayLocal());
    if (repaired !== todayStr) {
      await this.movePeriodStart(todayStr, repaired, nextPaydayStr, schedForStart);
      todayStr = repaired;
      this.lastPaycheckInputs.periodStartStr = repaired;
    }

    const fixedExpenses = await readJSON(this.app, FILES.fixedExpenses, []);
    const installmentDebts = await readJSON(this.app, FILES.installmentDebts, []);
    const revolvingDebts = await readJSON(this.app, FILES.revolvingDebts, []);

    const allTxForSubs = await readJSON(this.app, FILES.transactions, []);
    await logDebtSnapshot(this.app, revolvingDebts, installmentDebts, allTxForSubs);

    const subRules = await readJSON(this.app, FILES.rules, []);
    const subReviews = await readJSON(this.app, FILES.subscriptionReviews, []);
    const auditRows = buildSubscriptionAudit(allTxForSubs, subReviews, subRules);
    const upcomingSubs = upcomingSubscriptions(auditRows, allTxForSubs, subRules, todayStr, nextPaydayStr);
    // Every kept subscription, not just the ones still upcoming. One that has
    // already billed this period is deliberately absent from upcomingSubs, and
    // that is exactly the charge the buffer must not also be asked to fund.
    const subscriptionKeys = auditRows.filter((s) => s.status === "keep").map((s) => s.key);
    const goalsForEarmark = await readJSON(this.app, FILES.savingsGoals, []);
    const earmarked = earmarkedSavings(goalsForEarmark);

    // How many paychecks each dated goal has left, so the allocator can pace it.
    const paychecksFor = await this.goalPaychecksMap(goalsForEarmark, todayStr, allTxForSubs);

    // If the paycheck already landed, checking balance already includes it —
    // don't add it again. If it hasn't landed yet, add it to the balance.
    const cashOnHand = alreadyDeposited ? checkingBalance : checkingBalance + paycheckAmount;

    const categoryMeta = await readJSON(this.app, FILES.categories, []);
    // Read before allocating: a capped fund's balance is its account's.
    const accounts = await readJSON(this.app, FILES.accounts, []);

    // Capture the period's spending allowance if it hasn't been captured yet, or
    // if the user deliberately changed it. Periods created before this feature
    // existed get a snapshot on their first recalculation, which is why an
    // in-flight period keeps working without a migration step.
    const bufferModeNow = this.settings.bufferMode || "auto";
    const manualBufferNow = this.settings.manualBuffer ?? 100;
    if (bufferAllocationStale(this.lastPaycheckInputs.bufferAllocation, bufferModeNow, manualBufferNow, todayStr)) {
      this.lastPaycheckInputs.bufferAllocation = captureBufferAllocation({
        transactions: withoutFundAccountRows(allTxForSubs, goalsForEarmark),
        categoryMeta,
        periodStartStr: todayStr,
        nextPaydayStr,
        bufferMode: bufferModeNow,
        manualBuffer: manualBufferNow
      });
    }

    const result = runAllocation({
      cashOnHand,
      todayStr,
      nextPaydayStr,
      fixedExpenses,
      installmentDebts,
      revolvingDebts,
      upcomingSubs,
      earmarked,
      savingsMode: !!this.settings.savingsMode,
      goals: goalsForEarmark,
      paychecksFor,
      transactions: allTxForSubs,
      categoryMeta,
      bufferMode: bufferModeNow,
      manualBuffer: manualBufferNow,
      // todayStr above is the pay-period start; this is the real date.
      currentDateStr: todayLocal(),
      savingsDeadline: this.settings.savingsMode ? this.settings.savingsDeadline || null : null,
      bufferAllocation: this.lastPaycheckInputs.bufferAllocation,
      subscriptionKeys,
      rules: subRules,
      accounts,
      sinkingRows: sinkingHolds(goalsForEarmark, {
        schedule: resolvePaySchedule(this.settings, allTxForSubs),
        todayStr: todayLocal(),
        periodDays: Math.max(1, daysBetween(todayStr, nextPaydayStr))
      }).rows
    });

    const totalAvailableCredit = accounts
      .filter((a) => a.type === "credit_card")
      .reduce((s, a) => s + (a.credit_limit - a.current_balance), 0);

    // Spendable cash is the buffer plus any true surplus; adding credit on top
    // gives the "if I really had to" figure. Using freeCash alone reported just
    // the credit line, since freeCash is normally zero.
    result.totalFlexibility = round2(result.freeCash + (result.effectiveBuffer || 0) + totalAvailableCredit);
    result.todayStr = todayStr;
    result.nextPaydayStr = nextPaydayStr;
    result.autoRolled = !!this.lastPaycheckInputs.autoRolled;
    const cashAcct = accounts.find((a) => a && a.id === this.lastPaycheckInputs.checkingAccountId) || cashAccount(accounts);
    result.cashSource = {
      account: cashAcct ? accountLabel(cashAcct) : null,
      balance: round2(Number(checkingBalance) || 0),
      at: this.lastPaycheckInputs.checkingBalanceAt || null,
      source: this.lastPaycheckInputs.checkingBalanceSource || null,
      paycheckPending: !alreadyDeposited && (Number(paycheckAmount) || 0) > 0 ? round2(Number(paycheckAmount)) : 0
    };

    await writeJSON(this.app, FILES.activePeriod, {
      inputs: this.lastPaycheckInputs,
      savedAt: todayLocal(),
      result
    });

    this.lastResult = result;
    // Every open dashboard, not just the first: a second one (a sidebar and a
    // tab, say) otherwise kept showing the figures from before.
    this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach((l) => l && l.view && typeof l.view.setResult === "function" && l.view.setResult(result));

    // Flush a sweep left over from an auto-rolled period, once the dashboard has
    // something to show behind the modal. Cleared first so a re-entrant
    // recalculation can't open it twice.
    if (this.pendingSweepClosing) {
      const pending = this.pendingSweepClosing;
      this.pendingSweepClosing = null;
      await this.offerBufferSweep(pending, todayStr);
    }
    return result;
  }

  // Restores an in-flight pay period after a reload. Returns true if a still-valid
  // period was loaded. Results are recomputed rather than replayed from disk, so
  // anything that changed since (payments marked, imports, edited debts) is picked up.
  async loadActivePeriod() {
    const saved = await readJSON(this.app, FILES.activePeriod, null);
    if (!saved || !saved.inputs) return false;

    const todayStr = todayLocal();
    const { nextPaydayStr } = saved.inputs;

    if (!nextPaydayStr || todayStr >= nextPaydayStr) {
      // The period lapsed. With a pay schedule we know exactly when the new one
      // started and ends, so roll it forward rather than blanking the dashboard.
      const schedule = this.settings.paySchedule;
      const rolledNext = schedule ? nextPaydayFrom(schedule, todayStr) : null;
      const rolledStart = schedule ? currentPeriodStart(schedule, todayStr) : null;

      if (rolledNext && rolledStart) {
        const accounts = await readJSON(this.app, FILES.accounts, []);
        const checking = cashAccount(accounts);
        // A period can also close by simply lapsing, without Enter Paycheck ever
        // being run. Hold onto it so its unspent allowance still gets offered,
        // rather than disappearing when the roll overwrites it.
        if (rolledStart !== (saved.inputs.periodStartStr || saved.inputs.todayStr)) {
          this.pendingSweepClosing = saved.inputs;
        }
        this.lastPaycheckInputs = {
          paycheckAmount: 0,
          checkingBalance: checking ? checking.current_balance : saved.inputs.checkingBalance,
          alreadyDeposited: true,
          nextPaydayStr: rolledNext,
          periodStartStr: rolledStart,
          autoRolled: true,
          checkingAccountId: checking ? checking.id : null,
          checkingBalanceAt: checking ? checking.balance_updated_at || null : saved.inputs.checkingBalanceAt || null,
          checkingBalanceSource: checking ? checking.balance_source || null : saved.inputs.checkingBalanceSource || null
        };
        this.expiredPeriod = null;
        return true;
      }

      this.expiredPeriod = { nextPaydayStr };
      return false;
    }

    // A period that hasn't ended gets the same start repair recalculate makes,
    // before anything can read it. Enter Paycheck compares the saved start
    // with the schedule's to tell whether a period is closing, so a stale one
    // (from older date arithmetic) would make a running period look closed and
    // offer its allowance as a sweep, and then again when it really ends.
    const schedule = resolvePaySchedule(this.settings, await readJSON(this.app, FILES.transactions, []));
    const savedStart = saved.inputs.periodStartStr || saved.inputs.todayStr;
    const repaired = repairedPeriodStart(schedule, savedStart, nextPaydayStr, todayStr);
    if (repaired !== savedStart) await this.movePeriodStart(savedStart, repaired, nextPaydayStr, schedule);
    this.lastPaycheckInputs = repaired !== savedStart ? Object.assign({}, saved.inputs, { periodStartStr: repaired }) : saved.inputs;
    this.expiredPeriod = null;
    return true;
  }

  // A period's start was put right: its paycheck line moves with it, so the
  // history keeps one line per period. Only by a schedule you saved: one
  // detected from deposits is a guess that can shift as deposits arrive, and a
  // line moved on a wrong guess can be replaced by the next paycheck's, which
  // loses a real paycheck. A duplicate line is the lesser harm.
  async movePeriodStart(fromDate, toDate, nextPaydayStr, schedule) {
    if (!schedule || schedule.inferred) return;
    const history = await readJSON(this.app, FILES.paycheckHistory, []);
    const moved = redatePaycheckEntry(history, fromDate, toDate, nextPaydayStr);
    if (moved !== history) await writeJSON(this.app, FILES.paycheckHistory, moved);
  }
}

export { Recalculation };
