// Paychecks: entering one, labelling the deposit, and the buffer it closes out.

import { Notice } from "obsidian";
import { cashAccount } from "../budget/balance-source.js";
import { classifyBufferSpending } from "../budget/buffer.js";
import {
  currentPeriodStart, nextPaydayFrom, PAY_CADENCES, payCadenceLabel, paydaysBetween,
  resolvePaySchedule
} from "../budget/pay-schedule.js";
import {
  findLatestPaycheck, irregularPaycheck, paycheckDepositCandidates, recordPaycheckEntry, runningOffCycle
} from "../budget/paychecks.js";
import { FILES } from "../core/constants.js";
import { todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { fundAccountIds } from "../savings/capped-funds.js";
import { regularGoals } from "../savings/goal-kinds.js";
import { buildSubscriptionAudit } from "../subscriptions/detection.js";
import { applyCategorization } from "../transactions/categorization.js";
import { findTxIndex } from "../transactions/transaction-list.js";
import { IrregularPaycheckModal, PaycheckModal } from "../ui/modals/paycheck.js";

class PaycheckCommands {
  async promptEnterPaycheck() {
    const txs = await readJSON(this.app, FILES.transactions, []);
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const checkingAcct = cashAccount(accounts);
    const today = todayLocal();
    const schedule = resolvePaySchedule(this.settings, txs);
    const cadence = schedule && PAY_CADENCES[schedule.cadence];
    const prefill = {
      detectedPaycheck: findLatestPaycheck(txs),
      checkingBalance: checkingAcct ? checkingAcct.current_balance : null,
      recentDeposits: paycheckDepositCandidates(txs, accounts, { schedule, todayStr: today }),
      rules,
      // A period an early paycheck started ends on the payday after the one
      // it beat, not the schedule's next.
      scheduledNextPayday: runningOffCycle(this.lastPaycheckInputs, today)
        ? this.lastPaycheckInputs.nextPaydayStr
        : schedule ? nextPaydayFrom(schedule, today) : null,
      scheduleLabel: cadence ? `${payCadenceLabel(schedule)}${schedule.inferred ? ", detected from your paychecks" : ""}` : ""
    };

    new PaycheckModal(
      this.app,
      async (entry) => {
        // A paycheck that came early asks first. Nothing is filed or saved
        // until it's answered, and closing the question enters nothing.
        const early = irregularPaycheck({ schedule, running: this.lastPaycheckInputs, deposit: entry.deposit, todayStr: todayLocal() });
        if (early) {
          new IrregularPaycheckModal(this.app, early, (choice) => this.applyPaycheck(entry, { txs, checkingAcct, early, choice })).open();
          return;
        }
        await this.applyPaycheck(entry, { txs, checkingAcct });
      },
      prefill
    ).open();
  }

  // Saves an entered paycheck and starts its period. `early` and `choice` are
  // the irregular-paycheck question and its answer, when it was asked: "reset"
  // moves the pay schedule to the day the paycheck came, "keep" leaves it.
  // Either way the new period starts that day, and the one it cut short ends
  // there.
  async applyPaycheck({ paycheckAmount, checkingBalance, alreadyDeposited, nextPaydayStr, deposit }, { txs, checkingAcct, early = null, choice = null }) {
    // Filed before anything reads the ledger: pay-schedule detection and
    // the income figures both go by Paycheck-labelled deposits.
    const ledger = (deposit && (await this.labelPaycheckDeposit(deposit))) || txs;
    // Grab the outgoing period before it's replaced — its unspent allowance
    // is the sweep candidate, and it's unreachable once this is overwritten.
    const closingPeriod = this.lastPaycheckInputs;
    let periodStartStr;
    let offCycle = false;
    if (early) {
      const picked = choice === "reset" ? early.reset : early.keep;
      this.settings.paySchedule = picked.schedule;
      await writeJSON(this.app, FILES.settings, this.settings);
      periodStartStr = early.payDate;
      nextPaydayStr = picked.paydays[0];
      // Kept, the schedule's paydays fall inside this period, and it mustn't
      // be cut or put back at one of them.
      offCycle = choice !== "reset";
    } else if (runningOffCycle(closingPeriod, todayLocal())) {
      // That period's paycheck entered again: it keeps its start.
      periodStartStr = closingPeriod.periodStartStr;
      offCycle = true;
    } else {
      // The period runs payday → payday, not entry-date → payday. Using the
      // day the paycheck happened to be entered orphans everything that
      // landed earlier in the period, including the paycheck itself.
      const sched = resolvePaySchedule(this.settings, ledger);
      periodStartStr = (sched && currentPeriodStart(sched, todayLocal())) || todayLocal();
    }
    // Left at the prefilled figure, it's still the account's balance, with
    // the account's own stamp; typed over, it's newer than that, until the
    // next sync or balance update is newer still.
    const kept = checkingAcct && checkingAcct.current_balance != null && round2(Number(checkingAcct.current_balance)) === round2(Number(checkingBalance));
    this.lastPaycheckInputs = Object.assign(
      {
        paycheckAmount,
        checkingBalance,
        alreadyDeposited,
        nextPaydayStr,
        periodStartStr,
        enteredOn: todayLocal(),
        checkingAccountId: checkingAcct ? checkingAcct.id : null,
        checkingBalanceAt: kept && checkingAcct.balance_updated_at ? checkingAcct.balance_updated_at : new Date().toISOString(),
        checkingBalanceSource: kept ? checkingAcct.balance_source || null : "paycheck"
      },
      offCycle ? { offCycle: true } : {}
    );

    // A period's paycheck entered again replaces its line, not adds a copy.
    const history = recordPaycheckEntry(await readJSON(this.app, FILES.paycheckHistory, []), { date: periodStartStr, amount: paycheckAmount, alreadyDeposited, nextPaydayStr });
    await writeJSON(this.app, FILES.paycheckHistory, history);

    await this.activateView();
    const result = await this.recalculate();
    if (result) new Notice(`Free cash this period: $${result.freeCash.toFixed(2)}`);
    // Cut short, the old period's leftover is what it hadn't spent by the day
    // the new one started; from then on, spending is the new period's.
    await this.offerBufferSweep(early ? Object.assign({}, closingPeriod, { nextPaydayStr: periodStartStr }) : closingPeriod, periodStartStr);
  }

  // The deposit picked in Enter Paycheck is the paycheck, so it's filed as one —
  // for that transaction only, the same as labelling it by hand. Returns the
  // updated ledger, or null if nothing changed.
  async labelPaycheckDeposit(tx) {
    const all = await readJSON(this.app, FILES.transactions, []);
    const idx = findTxIndex(all, tx);
    if (idx < 0) {
      new Notice("Couldn't find that deposit any more, so it wasn't labelled. The paycheck was still entered.", 8000);
      return null;
    }
    if (all[idx].resolved_category === "Paycheck") return null;
    all[idx].override_label = "Paycheck";
    applyCategorization(all, await readJSON(this.app, FILES.rules, []));
    await writeJSON(this.app, FILES.transactions, all);
    new Notice(`Filed the $${all[idx].amount.toFixed(2)} deposit on ${all[idx].date} as Paycheck.`);
    return all;
  }

  // Works out what the just-closed period actually had left of its spending
  // allowance. Recomputed from that period's own boundaries rather than read off
  // the last dashboard result, so transactions that imported after the dashboard
  // was last open are included.
  async closingBufferState(inputs) {
    if (!inputs) return null;
    const periodStart = inputs.periodStartStr || inputs.todayStr;
    const periodEnd = inputs.nextPaydayStr;
    const allocation = inputs.bufferAllocation;
    if (!periodStart || !periodEnd) return null;
    // No snapshot means the period ran entirely before this feature existed.
    // Inventing an allowance retroactively would be guesswork, so it's skipped.
    if (!allocation || typeof allocation.amount !== "number" || !isFinite(allocation.amount)) return null;

    const transactions = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const reviews = await readJSON(this.app, FILES.subscriptionReviews, []);
    const auditRows = buildSubscriptionAudit(transactions, reviews, rules);
    const goalsNow = await readJSON(this.app, FILES.savingsGoals, []);

    const spending = classifyBufferSpending({
      transactions,
      outsideAllowance: fundAccountIds(goalsNow),
      periodStartStr: periodStart,
      nextPaydayStr: periodEnd,
      categoryMeta: await readJSON(this.app, FILES.categories, []),
      fixedExpenses: await readJSON(this.app, FILES.fixedExpenses, []),
      installmentDebts: await readJSON(this.app, FILES.installmentDebts, []),
      revolvingDebts: await readJSON(this.app, FILES.revolvingDebts, []),
      subscriptionKeys: auditRows.filter((s) => s.status === "keep").map((s) => s.key),
      rules,
      goals: await readJSON(this.app, FILES.savingsGoals, [])
    });

    const allocated = round2(allocation.amount);
    const spent = spending.spent;
    return {
      periodStart,
      periodEnd,
      allocated,
      spent,
      remaining: round2(Math.max(0, allocated - spent)),
      overrun: round2(Math.max(0, spent - allocated))
    };
  }

  // How many paychecks each dated goal has left before its deadline. Shared by
  // recalculate and the sweep so both pace goals identically.
  async goalPaychecksMap(goals, fromDateStr, transactions) {
    const schedule = resolvePaySchedule(this.settings, transactions || []);
    const out = {};
    // Only a goal's own date paces it; the global deadline is a countdown, and a
    // capped fund has no date at all.
    regularGoals(goals).forEach((g) => {
      const target = g.target_date;
      if (!target) return;
      const list = paydaysBetween(schedule, fromDateStr, target);
      if (list) out[g.id] = list.length;
    });
    return out;
  }
}

export { PaycheckCommands };
