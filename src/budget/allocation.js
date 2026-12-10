// The per-period engine: obligations, what's paid, the buffer, then the surplus.
// docs/ARCHITECTURE.md walks through it.

import { calculateDynamicBuffer, classifyBufferSpending } from "./buffer.js";
import { fixedExpenseDueInRange, isRollingExpense } from "./fixed-expenses.js";
import { calculateVariableNecessities } from "./necessities.js";
import { buildPeriodObligations, findUnreconciledObligations } from "./obligations.js";
import { addDays } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { debtBalance, debtKey, debtLabel } from "../debts/common.js";
import { addLoanMonths, isLoan, loanPeriodDues, loanTakesExtra } from "../debts/loans.js";
import {
  allocateToFunds, fundAccountIds, fundMovesThisPeriod, withoutFundAccountRows
} from "../savings/capped-funds.js";
import { sinkingFunds } from "../savings/goal-kinds.js";
import { goalMovesThisPeriod, recommendSavings } from "../savings/savings-strategy.js";
import { buildOwnershipIndex, summarizeOwnership } from "../transactions/ownership.js";

function inPeriod(dateStr, todayStr, nextPaydayStr) {
  return dateStr >= todayStr && dateStr < nextPaydayStr;
}

function runAllocation({ cashOnHand, todayStr, nextPaydayStr, fixedExpenses, installmentDebts, revolvingDebts, upcomingSubs = [], earmarked = 0, savingsMode = false, goals = [], paychecksFor = {}, transactions = [], categoryMeta = [], bufferMode = "auto", manualBuffer = 100, currentDateStr = null, savingsDeadline = null, bufferAllocation = null, subscriptionKeys = [], rules = [], accounts = [], sinkingRows = [] }) {
  // todayStr is the FIXED pay-period start, so obligations that came due earlier
  // in the period stay visible. The discretionary buffer is a forward-looking
  // reserve and must count from the actual current date instead.
  const currentDate = currentDateStr || todayStr;
  // Spending out of a capped fund's own account is the fund's business, not
  // this period's: the allowance's sizing reads these rows, and its charging
  // leaves those accounts out (outsideAllowance below).
  const budgetTx = withoutFundAccountRows(transactions, goals);
  // What has already been moved into each fund this period, so its ask holds
  // still once it's been followed.
  const fundMoves = fundMovesThisPeriod(transactions, goals, accounts, todayStr, nextPaydayStr);
  const fundOpts = { moves: fundMoves, todayStr: currentDate };
  // And into each savings goal, so a goal that's had its pace stops asking.
  const goalMoves = goalMovesThisPeriod(goals, todayStr, nextPaydayStr);

  // One index, built once, consulted by every subsystem below. This is what
  // stops the buffer, the necessity projector and the committed math forming
  // three different opinions about the same transaction.
  const ownership = buildOwnershipIndex({
    fixedExpenses,
    installmentDebts,
    revolvingDebts,
    goals,
    categoryMeta,
    subscriptionKeys,
    rules
  });

  // A bill a sinking fund has taken over is held back by the fund, a share at a
  // time, so it isn't also due in full when its day comes.
  const replacedBills = new Set(sinkingFunds(goals).map((g) => g.replaces_bill_id).filter(Boolean));
  const sinkingHeld = round2((sinkingRows || []).reduce((s, r) => s + (Number(r.hold) || 0), 0));
  const dueThisPeriod = fixedExpenses.filter((f) => !(f.id && replacedBills.has(f.id)) && fixedExpenseDueInRange(f, todayStr, nextPaydayStr));
  const isPaid = (f) => {
    // Rolling expenses advance their own next_due_date when paid, so being
    // still due here already means unpaid.
    if (isRollingExpense(f)) return false;
    const dueInstance = fixedExpenseDueInRange(f, todayStr, nextPaydayStr);
    return !!(f.last_paid_date && dueInstance && f.last_paid_date >= dueInstance);
  };
  // Paid items are surfaced separately so the UI can show them (with an undo)
  // rather than having them silently vanish from the list.
  const periodFixedPaid = dueThisPeriod.filter(isPaid);
  const periodFixed = dueThisPeriod.filter((f) => !isPaid(f));
  const periodFixedTotal = periodFixed.reduce((sum, f) => sum + f.amount, 0);

  // A payment already applied inside this period has left the account, so the
  // balance the user entered already reflects it. Charging the full minimum on
  // top would subtract the same money twice. Credit is partial, not binary:
  // paying $20 of a $62.50 installment leaves $42.50 still owed this period.
  // Credit is scoped to the debt's BILLING CYCLE, not the pay period. A payment
  // made before the period started still covers the installment it was for —
  // paying early shouldn't make the credit invisible and charge the minimum
  // again. The cycle runs from the previous due date up to this one.
  const cycleStart = (dueDateStr, frequency) => {
    if (!dueDateStr) return null;
    if (frequency === "weekly") return addDays(dueDateStr, -7);
    if (frequency === "biweekly") return addDays(dueDateStr, -14);
    if (isNaN(new Date(`${dueDateStr}T00:00:00`).getTime())) return null;
    return addLoanMonths(dueDateStr, -1);
  };

  const cyclePayments = (d, dueDateStr, frequency) => {
    const from = cycleStart(dueDateStr, frequency);
    // A payment with no date is one deliberately applied to this debt —
    // pending bank holds carry no posting date. Ignoring it silently
    // charges the minimum a second time, so count it for the current cycle.
    return (d.applied_payments || []).filter((p) => !p.date || !from || p.date > from);
  };
  const paidForCycle = (d, dueDateStr, frequency) =>
    round2(cyclePayments(d, dueDateStr, frequency).reduce((s, p) => s + Math.abs(p.amount || 0), 0));

  const annotate = (d, due, dueDateStr, frequency) => {
    const paid = paidForCycle(d, dueDateStr, frequency);
    const remaining = Math.max(0, round2(due - paid));
    return Object.assign(Object.create(Object.getPrototypeOf(d) || Object.prototype), d, {
      _due: round2(due),
      // Which payments those were, so the Overview can say.
      _payments: cyclePayments(d, dueDateStr, frequency).map((p) => ({ date: p.date || null, amount: round2(Math.abs(p.amount || 0)) })),
      _paidThisPeriod: paid,
      _remaining: remaining,
      _settled: paid > 0 && remaining <= 0.005
    });
  };

  const dueInstallments = installmentDebts
    .filter((d) => !isLoan(d) && inPeriod(d.next_due_date, todayStr, nextPaydayStr))
    .map((d) => annotate(d, d.installment_amount || 0, d.next_due_date, d.frequency));
  // Loans answer from their own schedule: which installments fall in this
  // period, and whether each is paid.
  const loanReserved = new Map();
  installmentDebts.filter(isLoan).forEach((d) => {
    loanPeriodDues(d, todayStr, nextPaydayStr, currentDate).forEach((row) => {
      dueInstallments.push(
        Object.assign(Object.create(Object.getPrototypeOf(d) || Object.prototype), d, {
          next_due_date: row.due,
          _due: row.amount,
          _paidThisPeriod: row.paid,
          _remaining: row.remaining,
          _settled: row.settled,
          _overdue: row.overdue
        })
      );
      loanReserved.set(debtKey(d), round2((loanReserved.get(debtKey(d)) || 0) + row.remaining));
    });
  });

  const dueRevolvingMins = revolvingDebts
    .filter((d) => inPeriod(d.due_date, todayStr, nextPaydayStr))
    .map((d) => annotate(d, d.min_payment_due || 0, d.due_date, "monthly"));

  const minimumsPaid = round2(
    dueInstallments.reduce((s, d) => s + d._paidThisPeriod, 0) +
      dueRevolvingMins.reduce((s, d) => s + d._paidThisPeriod, 0)
  );

  const requiredMinimums = round2(
    dueInstallments.reduce((s, d) => s + d._remaining, 0) +
      dueRevolvingMins.reduce((s, d) => s + d._remaining, 0)
  );

  // Subscriptions you've chosen to keep that will actually bill before the next
  // paycheck are real obligations, not background noise.
  const periodSubsTotal = round2(upcomingSubs.reduce((s, x) => s + x.amount, 0));

  // Unavoidable but irregular spending still ahead of us this period. It joins
  // committed obligations rather than the discretionary buffer, so it reduces
  // what Savings Mode recommends before it ever touches spending money.
  const variableNecessities = calculateVariableNecessities(
    budgetTx,
    categoryMeta,
    currentDate,
    nextPaydayStr,
    ownership
  );
  const variableNecessitiesTotal = variableNecessities.totalReserve;

  // The umbrella view: everything this paycheck answers for, whichever tracker
  // it came from. Built from the same annotated records the totals above use, so
  // the list and the arithmetic cannot disagree.
  const periodObligations = buildPeriodObligations({
    periodFixed,
    periodFixedPaid,
    dueInstallments,
    dueRevolvingMins,
    upcomingSubs,
    todayStr,
    nextPaydayStr
  });

  const committed =
    periodFixedTotal + requiredMinimums + periodSubsTotal + round2(earmarked) + variableNecessitiesTotal + sinkingHeld;

  const bufferCalc = calculateDynamicBuffer(budgetTx, categoryMeta, currentDate, nextPaydayStr);

  // This period's spending allowance. The snapshot is authoritative; the live
  // figure is only a fallback for a period that predates snapshotting, or for a
  // caller that doesn't keep period state (the launcher block, tests).
  const allocatedBuffer =
    bufferAllocation && typeof bufferAllocation.amount === "number" && isFinite(bufferAllocation.amount)
      ? round2(bufferAllocation.amount)
      : bufferMode === "auto"
        ? bufferCalc.total
        : round2(manualBuffer || 0);

  const bufferSpending = classifyBufferSpending({
    transactions,
    outsideAllowance: fundAccountIds(goals),
    periodStartStr: todayStr,
    nextPaydayStr,
    ownership
  });
  const bufferSpent = bufferSpending.spent;
  const bufferRemaining = round2(Math.max(0, allocatedBuffer - bufferSpent));
  const bufferOverrun = round2(Math.max(0, bufferSpent - allocatedBuffer));

  // Only the UNSPENT part of the allowance still needs holding back. The spent
  // part already left the account, so reserving it again would deduct the same
  // money twice and wrongly shrink savings capacity just because planned
  // spending happened. Overrun needs no separate deduction for the same reason:
  // cash on hand has already fallen by it, so it reduces what's available on
  // its own.
  const effectiveBuffer = bufferRemaining;

  const availableForDebt = cashOnHand - committed - effectiveBuffer;

  const payoffBreakdown = [];
  // Savings Mode short-circuits the whole priority ladder. Minimums were
  // already counted above; what changes is that nothing extra is recommended,
  // so the surplus stays liquid instead of going to principal.
  let remaining = savingsMode ? 0 : Math.max(availableForDebt, 0);

  // priority: deferred-interest BNPL closest to deadline, then revolving by APR desc, then other installments
  const deferredRisk = installmentDebts
    .filter((d) => !isLoan(d) && d.deferred_interest_risk && d.deferred_interest_risk.applies)
    .sort((a, b) => new Date(a.deferred_interest_risk.payoff_deadline) - new Date(b.deferred_interest_risk.payoff_deadline));

  for (const d of deferredRisk) {
    if (remaining <= 0) break;
    // debtBalance() is authoritative: the stored installment count / balance
    // can lag behind applied payments, which would recommend paying more than
    // is actually owed.
    const chunk = Math.min(remaining, debtBalance(d));
    if (chunk > 0) {
      payoffBreakdown.push({ target: debtLabel(d), amount: round2(chunk), reason: "deferred-interest deadline approaching" });
      remaining -= chunk;
    }
  }

  // Capped funds refill before extra principal, and after deferred-interest
  // cliffs. A cliff is a dated, retroactive charge — the one thing worth
  // clearing even ahead of a cushion — while an emergency buffer is what stops
  // the next surprise landing on a card at its APR. The share is weighted by
  // how empty the fund is, so a nearly full fund leaves nearly everything to
  // the ladder below. In Savings Focus the funds come after goals instead,
  // inside recommendSavings.
  const debtModeFunds = savingsMode ? null : allocateToFunds(goals, remaining, accounts, fundOpts);
  if (debtModeFunds) remaining -= debtModeFunds.total;

  // Cards and loans that take extra, highest rate first: a 29.99% card before
  // a 7% car loan. A mortgage sits out unless it's been told otherwise.
  const revolvingByAPR = [...revolvingDebts, ...installmentDebts.filter((d) => isLoan(d) && loanTakesExtra(d) && Number(d.apr) > 0)].sort(
    (a, b) => (Number(b.apr) || 0) - (Number(a.apr) || 0)
  );
  for (const d of revolvingByAPR) {
    if (remaining <= 0) break;
    // Live balance: a card that has been charged since its anchor owes more than
    // the anchor says, and recommending against the stale figure under-pays it.
    // A loan's payment already set aside this period isn't asked for again.
    const owed = isLoan(d) ? Math.max(0, round2(debtBalance(d) - (loanReserved.get(debtKey(d)) || 0))) : debtBalance(d, transactions);
    const chunk = Math.min(remaining, owed);
    if (chunk > 0) {
      payoffBreakdown.push({ target: debtLabel(d), amount: round2(chunk), reason: `highest APR (${d.apr}%)` });
      remaining -= chunk;
    }
  }

  const otherInstallments = installmentDebts.filter((d) => !isLoan(d) && !deferredRisk.includes(d));
  for (const d of otherInstallments) {
    if (remaining <= 0) break;
    const chunk = Math.min(remaining, debtBalance(d));
    if (chunk > 0) {
      payoffBreakdown.push({ target: debtLabel(d), amount: round2(chunk), reason: "0% installment payoff" });
      remaining -= chunk;
    }
  }

  const recommendedExtraPayoff = savingsMode ? 0 : payoffBreakdown.reduce((s, p) => s + p.amount, 0);

  // In Savings Mode the same surplus that would have gone to principal is
  // distributed across goals instead. In Debt Reduction the only savings are
  // capped funds, already carved out above.
  const savingsPlan = savingsMode
    ? recommendSavings(goals, Math.max(availableForDebt, 0), paychecksFor, currentDate, savingsDeadline, accounts, fundOpts, goalMoves)
    : debtModeFunds;
  const recommendedSavings = savingsPlan.total;

  // The buffer is money reserved for ordinary spending over the days remaining,
  // so free cash is what's left beyond that — not everything unspent.
  const freeCash = cashOnHand - committed - recommendedExtraPayoff - recommendedSavings - effectiveBuffer;

  return {
    periodFixed,
    periodFixedPaid,
    periodFixedTotal,
    requiredMinimums,
    dueInstallments,
    dueRevolvingMins,
    availableForDebt,
    payoffBreakdown,
    recommendedExtraPayoff,
    freeCash,
    savingsMode,
    minimumsPaid,
    savingsBreakdown: savingsPlan.breakdown,
    recommendedSavings,
    fundPeriods: savingsPlan.periods || {},
    upcomingSubs,
    periodSubsTotal,
    earmarked: round2(earmarked),
    sinkingRows: sinkingRows || [],
    sinkingHeld,
    committed: round2(committed),
    variableNecessities,
    variableNecessitiesTotal,
    cashOnHand: round2(cashOnHand),
    obligationShortfall: round2(Math.max(0, committed - cashOnHand)),
    effectiveBuffer,
    bufferMode,
    bufferCalc,
    allocatedBuffer,
    bufferSpent,
    bufferRemaining,
    bufferOverrun,
    bufferSpending,
    bufferAllocation,
    periodObligations,
    ownershipSummary: summarizeOwnership(
      transactions,
      todayStr,
      nextPaydayStr,
      ownership,
      new Set(["Credit Card Payment"].concat((revolvingDebts || []).map((d) => d && d.payment_category).filter(Boolean)))
    ),
    unreconciled: findUnreconciledObligations({
      periodObligations,
      unsettled: bufferSpending.unsettled
    }),
    // A true shortfall means obligations exceed cash; failing to fully fund the
    // discretionary allowance is a milder situation and is surfaced separately.
    deficit: cashOnHand - committed < 0
  };
}

export { runAllocation };
