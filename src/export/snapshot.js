// The financial snapshot: one picture of balances, debts, bills and goals.

import { accountLabel } from "../budget/balance-source.js";
import { isRollingExpense } from "../budget/fixed-expenses.js";
import { calculateVariableNecessities } from "../budget/necessities.js";
import { resolvePaySchedule } from "../budget/pay-schedule.js";
import {
  extraPaycheckMonths, mergedPaychecks, PAYCHECK_AVERAGE_COUNT
} from "../budget/paychecks.js";
import { addDays, daysBetween, formatShortDate, todayLocal } from "../core/dates.js";
import { formatMoneyInput, round2 } from "../core/money.js";
import { debtBalance, debtLabel } from "../debts/common.js";
import { remainingInstallments } from "../debts/installment-debts.js";
import { isLoan } from "../debts/loans.js";
import {
  ledgerCoverage, monthCoverage, monthCoverageNote, NECESSITY_WINDOW_DAYS, PER_MONTH,
  STALE_BALANCE_DAYS
} from "./coverage.js";
import { availableMonths } from "../insights/spending.js";
import { PF_TYPES } from "../portfolio/account-types.js";
import { normalizePortfolioAccounts } from "../portfolio/accounts.js";
import { fundProgress, withoutFundAccountRows } from "../savings/capped-funds.js";
import { cappedFunds, regularGoals } from "../savings/goal-kinds.js";
import { goalProgress } from "../savings/goals.js";
import {
  buildSubscriptionAudit, MONTH_DAYS, SUBSCRIPTION_CATEGORIES
} from "../subscriptions/detection.js";
import { subscriptionGroupKey } from "../transactions/categorization.js";
import { completeOwnership } from "../transactions/ownership.js";

const PAY_CADENCE_NAMES = { weekly: "Weekly", biweekly: "Every 2 weeks", semimonthly: "Twice a month", monthly: "Monthly" };

function snapshotMoney(v) {
  const n = round2(Number(v) || 0);
  return n < 0 ? `-$${formatMoneyInput(-n)}` : `$${formatMoneyInput(n)}`;
}

function snapshotNumber(v) {
  return v != null && v !== "" && Number.isFinite(Number(v)) ? round2(Number(v)) : null;
}

// Pure: the caller reads the files. `data` holds what they contain; `settings`
// is the plugin's (for the pay schedule).
function buildFinancialSnapshot(data = {}, { todayStr = todayLocal(), settings = {} } = {}) {
  const accounts = (data.accounts || []).filter((a) => a && a.id);
  const goals = data.goals || [];
  const revolving = data.revolvingDebts || [];
  const installments = data.installmentDebts || [];
  const fixedExpenses = (data.fixedExpenses || []).filter(Boolean);
  const transactions = data.transactions || [];
  const rules = data.rules || [];
  const categoryMeta = data.categoryMeta || [];
  const sum = (rows, key) => round2(rows.reduce((s, r) => s + (Number(r[key]) || 0), 0));

  // Cash: every account that isn't a card. A capped fund's account says so.
  const fundByAccount = new Map(cappedFunds(goals).map((f) => [f.account_id, f]));
  const cash = accounts
    .filter((a) => a.type !== "credit_card")
    .map((a) => ({
      name: accountLabel(a),
      type: a.type || "account",
      balance: snapshotNumber(a.current_balance),
      asOf: a.balance_as_of || null,
      fund: fundByAccount.has(a.id) ? fundByAccount.get(a.id).name : null
    }));
  const cashTotal = sum(cash.filter((c) => c.balance != null), "balance");

  // Credit: limit less balance. A card tracked on the Debts tab is at its live
  // balance there, so the card's row and its debt agree; otherwise it's the
  // account's balance, as the dashboard's Total Flexibility counts it.
  const credit = accounts
    .filter((a) => a.type === "credit_card")
    .map((a) => {
      const limit = snapshotNumber(a.credit_limit);
      const debt = revolving.find((d) => d && d.account_id === a.id);
      const balance = debt ? debtBalance(debt, transactions) : snapshotNumber(a.current_balance) || 0;
      return { accountId: a.id, name: accountLabel(a), limit, balance, available: limit != null ? round2(limit - balance) : null };
    });
  const creditAvailable = sum(credit.filter((c) => c.available != null), "available");

  // Savings goals, and capped funds (whose balance is their account's).
  const savings = regularGoals(goals).map((g) => {
    const p = goalProgress(g);
    return { name: g.name, saved: p.saved, target: p.target, remaining: p.remaining, targetDate: g.target_date || null };
  });
  const funds = cappedFunds(goals).map((f) => {
    const p = fundProgress(f, accounts);
    return { name: f.name, balance: p.known ? p.saved : null, cap: p.target, account: p.account ? accountLabel(p.account) : null };
  });

  // Debts: cards at their live balance, plans at theirs, and what each costs a
  // month at minimum. Paid-off debts cost nothing.
  const cards = revolving.map((d) => {
    const balance = debtBalance(d, transactions);
    return {
      name: debtLabel(d),
      accountId: d.account_id || null,
      balance,
      apr: snapshotNumber(d.apr),
      minimum: balance > 0 ? round2(Number(d.min_payment_due) || 0) : 0,
      dueDate: d.due_date || null
    };
  });
  const plans = installments.map((d) => {
    const balance = debtBalance(d);
    const frequency = d.frequency || "monthly";
    const installment = round2(Number(d.installment_amount) || 0);
    const left = balance > 0 ? remainingInstallments(d) : 0;
    // A month's cost can't be more than what's left to pay: a plan down to its
    // last payment costs that payment, not a month of them.
    const perMonth = installment * (PER_MONTH[frequency] || 1);
    return {
      name: debtLabel(d),
      balance,
      installment,
      frequency,
      // A loan's rate; a plan has none. A loan whose payment can't cover its
      // interest has no count of payments left.
      apr: isLoan(d) ? snapshotNumber(d.apr) : null,
      remaining: Number.isFinite(left) ? left : null,
      monthly: balance > 0 ? round2(Math.min(perMonth, balance)) : 0,
      capped: balance > 0 && perMonth > balance,
      nextDue: d.next_due_date || null
    };
  });
  const debtTotal = round2(sum(cards, "balance") + sum(plans, "balance"));
  const debtMonthly = round2(sum(cards, "minimum") + sum(plans, "monthly"));

  // Recurring bills, as a month: a monthly bill is its amount; one every N days
  // is its amount scaled to a month.
  const bills = fixedExpenses.map((f) => {
    const amount = round2(Number(f.amount) || 0);
    const rolling = isRollingExpense(f);
    return {
      name: f.name || "Bill",
      category: f.category || null,
      amount,
      cadence: rolling ? `every ${f.interval_days} days` : `monthly, day ${f.due_day_of_month || "?"}`,
      monthly: rolling ? round2(amount * (MONTH_DAYS / Math.max(1, Number(f.interval_days) || 30))) : amount
    };
  });
  const billsMonthly = sum(bills, "monthly");

  // Subscriptions still being paid: not flagged to cancel, not faded out. One
  // that's also set up as a bill is counted there, not twice.
  const billNames = fixedExpenses.map((f) => String(f.name || "").toLowerCase().replace(/[^a-z0-9]/g, "")).filter((n) => n.length >= 3);
  const isBill = (key) => {
    const k = String(key || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    return k.length >= 3 && billNames.some((n) => n.includes(k) || k.includes(n));
  };
  // What each one's charges ranged over, and credits that came after its last
  // charge, so a row can say when it doesn't look like a steady subscription.
  const subAmounts = new Map();
  transactions.forEach((t) => {
    if (!t || !(t.amount < 0) || !SUBSCRIPTION_CATEGORIES.includes(String(t.resolved_category || "").toLowerCase())) return;
    const k = subscriptionGroupKey(t.merchant_raw, rules);
    if (!subAmounts.has(k)) subAmounts.set(k, []);
    subAmounts.get(k).push(Math.abs(t.amount));
  });
  const loose = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const subscriptions = buildSubscriptionAudit(transactions, data.reviews || [], rules, undefined, { accounts, todayStr })
    .filter((s) => s.status !== "cancel" && !s.phasedOut && !isBill(s.key))
    .map((s) => {
      const flags = [];
      if (s.cadenceSource === "assumed") flags.push({ kind: "one charge" });
      const credit = transactions
        .filter((t) => t && t.amount > 0 && t.date && t.date >= s.latestDate && (subscriptionGroupKey(t.merchant_raw, rules) === s.key || (loose(s.key).length >= 5 && loose(t.merchant_raw).includes(loose(s.key)))))
        .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
      if (credit) flags.push({ kind: "credit", date: credit.date });
      const seen = subAmounts.get(s.key) || [];
      if (seen.length >= 3 && Math.max(...seen) > Math.min(...seen) * 1.5) flags.push({ kind: "varies", low: round2(Math.min(...seen)), high: round2(Math.max(...seen)) });
      return { name: s.key, cadence: s.cadenceLabel, latest: s.latestAmount, monthly: s.monthlyEstimate, status: s.status, flags };
    });
  const subscriptionsMonthly = sum(subscriptions, "monthly");
  const subscriptionsFlaggedMonthly = sum(subscriptions.filter((s) => s.flags.length), "monthly");

  // Irregular necessities (gas, pet food): the typical purchase and how often
  // it comes, as the dashboard projects them, and what they actually cost a
  // month — the last 90 days' spending as a monthly rate. Typical × frequency
  // alone runs wild when purchases cluster (two on one day reads as "every
  // day"), so the rate is what the cash flow counts. Categories a bill or debt
  // already schedules are left to those, as they are on the dashboard.
  const ownership = completeOwnership({ fixedExpenses, installmentDebts: installments, revolvingDebts: revolving, goals, categoryMeta, rules });
  const budgetTx = withoutFundAccountRows(transactions, goals);
  const since = addDays(todayStr, -NECESSITY_WINDOW_DAYS);
  const necessities = calculateVariableNecessities(budgetTx, categoryMeta, todayStr, addDays(todayStr, 31), ownership)
    .detail.map((d) => {
      const spent = round2(
        budgetTx
          .filter((t) => t && t.amount < 0 && t.date > since && t.date <= todayStr && (t.resolved_category || "") === d.category)
          .reduce((s, t) => s - t.amount, 0)
      );
      const known = d.sufficientHistory !== false && d.medianGap > 0;
      return {
        name: d.category,
        typical: known ? d.medianAmount : null,
        everyDays: known ? d.medianGap : null,
        spent90: spent,
        monthly: round2((spent / NECESSITY_WINDOW_DAYS) * MONTH_DAYS)
      };
    });
  const necessitiesMonthly = sum(necessities, "monthly");

  // Investments: each account at its latest statement.
  const pfAccounts = normalizePortfolioAccounts(data.portfolioAccounts || []);
  const investments = pfAccounts.map((a) => {
    const latest = (data.portfolioSnapshots || [])
      .filter((s) => s && s.account_id === a.id && Number.isFinite(s.ending_value))
      .sort((x, y) => (x.statement_end < y.statement_end ? -1 : 1))
      .slice(-1)[0];
    return { name: a.label, kind: [a.provider, PF_TYPES[a.type]].filter(Boolean).join(" "), value: latest ? latest.ending_value : null, asOf: latest ? latest.statement_end : null };
  });
  const investedTotal = sum(investments.filter((i) => i.value != null), "value");

  // Income: the paychecks on record (entered in Enter Paycheck or deposited and
  // filed as Paycheck, each once), averaged over the latest few at the pay
  // cadence. One check is rarely the usual one.
  const { rows: paychecks, duplicates: duplicatePaychecks } = mergedPaychecks(data.paycheckHistory, transactions);
  const newest = paychecks[0] || null;
  const paycheck = newest ? { amount: newest.amount, date: newest.date, source: newest.source === "deposit" ? "deposit" : "entered" } : null;
  const recent = paychecks.slice(0, PAYCHECK_AVERAGE_COUNT);
  const average = recent.length >= 2
    ? {
        count: recent.length,
        amount: round2(recent.reduce((s, p) => s + p.amount, 0) / recent.length),
        low: Math.min(...recent.map((p) => p.amount)),
        high: Math.max(...recent.map((p) => p.amount))
      }
    : null;
  const schedule = resolvePaySchedule(settings, transactions);
  const cadence = schedule && PER_MONTH[schedule.cadence] ? schedule.cadence : null;
  const basis = average ? average.amount : paycheck ? paycheck.amount : null;
  const monthlyIncome = basis != null && cadence ? round2(basis * PER_MONTH[cadence]) : null;
  const monthlyOutflow = round2(debtMonthly + billsMonthly + subscriptionsMonthly + necessitiesMonthly);
  const extraMonths = cadence ? extraPaycheckMonths(schedule, todayStr) : [];

  // The oldest date behind a figure that mixes several accounts' dates.
  const oldest = (dates) => dates.filter(Boolean).sort()[0] || null;
  const cashAsOf = oldest(cash.filter((c) => c.balance != null).map((c) => c.asOf));
  const investedAsOf = oldest(investments.filter((i) => i.value != null).map((i) => i.asOf));

  // Things that make the figures less certain, for the top of the snapshot.
  const health = [];
  const cov = ledgerCoverage(transactions, todayStr);
  const partial = availableMonths(transactions)
    .slice()
    .reverse()
    .map((mo) => ({ mo, note: monthCoverageNote(monthCoverage(mo.key, cov)) }))
    .filter((x) => x.note);
  if (partial.length) health.push(`Partial months: ${partial.map((x) => `${x.mo.label}: ${x.note}`).join("; ")}.`);
  const stale = cash.filter((c) => c.balance != null && c.asOf && daysBetween(c.asOf, todayStr) > STALE_BALANCE_DAYS);
  if (stale.length) health.push(`Balances over a week old: ${stale.map((c) => `${c.name} (${formatShortDate(c.asOf)})`).join(", ")}.`);
  const over = credit.filter((c) => c.limit != null && c.balance > c.limit);
  if (over.length) health.push(`Over the credit limit: ${over.map((c) => c.name).join(", ")}.`);
  const noted = subscriptions.filter((s) => s.flags.length).length;
  if (noted) health.push(`${noted} subscription${noted === 1 ? "" : "s"} with a note: see Subscriptions.`);
  if (duplicatePaychecks) health.push(`${duplicatePaychecks} paycheck ${duplicatePaychecks === 1 ? "entry" : "entries"} repeated a day already entered, counted once.`);
  const uncategorized = transactions.filter((t) => t && t.date && t.date > since && t.date <= todayStr && !(t.override_label) && (!t.resolved_category || t.resolved_category === "Uncategorized")).length;
  if (uncategorized) health.push(`${uncategorized} transaction${uncategorized === 1 ? "" : "s"} in the last ${NECESSITY_WINDOW_DAYS} days ${uncategorized === 1 ? "is" : "are"} uncategorized.`);

  return {
    date: todayStr,
    cash,
    cashTotal,
    credit,
    creditAvailable,
    savings,
    funds,
    cards,
    plans,
    debtTotal,
    debtMonthly,
    bills,
    billsMonthly,
    subscriptions,
    subscriptionsMonthly,
    subscriptionsFlaggedMonthly,
    necessities,
    necessitiesMonthly,
    investments,
    investedTotal,
    cashAsOf,
    investedAsOf,
    paychecks,
    health,
    income: {
      paycheck,
      average,
      extraMonths,
      cadence,
      cadenceInferred: !!(schedule && schedule.inferred),
      monthly: monthlyIncome,
      outflow: monthlyOutflow,
      surplus: monthlyIncome != null ? round2(monthlyIncome - monthlyOutflow) : null
    }
  };
}

export { buildFinancialSnapshot, PAY_CADENCE_NAMES, snapshotMoney };
