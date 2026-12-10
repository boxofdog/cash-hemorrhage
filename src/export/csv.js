// The snapshot as a stacked-table CSV.

import { PER_MONTH } from "./coverage.js";

// The same figures for a spreadsheet, as stacked tables: one block per kind of
// figure, each with its own header row, separated by a blank row. Every amount,
// rate and count is a bare number (1450.00, 29.99, 11) so it can be summed and
// charted as it lands; a figure that doesn't apply is an empty cell.
const SNAPSHOT_ACCOUNT_TYPES = { checking: "Checking", savings: "Savings", cash: "Cash", credit_card: "Credit card" };

function snapshotCSV(snap) {
  const n = (v, dp = 2) => (v == null || !Number.isFinite(Number(v)) ? "" : Number(v).toFixed(dp));
  const rate = (v) => (v == null || !Number.isFinite(Number(v)) ? "" : String(Math.round(Number(v) * 1000) / 1000));
  const inc = snap.income;
  const blocks = [];

  // 1. Summary & cash flow. Outgoings are positive: income less them is the surplus.
  blocks.push([
    ["Metric", "Amount"],
    ["Latest paycheck", n(inc.paycheck && inc.paycheck.amount)],
    ["Average recent paycheck", n(inc.average && inc.average.amount)],
    ["Paychecks per month", inc.cadence ? rate(PER_MONTH[inc.cadence]) : ""],
    ["Estimated monthly income", n(inc.monthly)],
    ["Debt minimums (monthly)", n(snap.debtMonthly)],
    ["Recurring bills (monthly)", n(snap.billsMonthly)],
    ["Subscriptions (monthly)", n(snap.subscriptionsMonthly)],
    ["Projected necessities (monthly)", n(snap.necessitiesMonthly)],
    ["Committed monthly outgoings", n(inc.outflow)],
    ["Surplus before everyday spending (monthly)", n(inc.surplus)],
    ["Total cash", n(snap.cashTotal)],
    ["Credit available", n(snap.creditAvailable)],
    ["Total debt", n(snap.debtTotal)],
    ["Invested", n(snap.investedTotal)]
  ]);

  // 2. Cash & savings. A capped fund's cap sits on the account that holds it;
  // savings goals are money set aside inside these accounts, so the Type column
  // tells them apart (summing everything would count that money twice).
  const heldFunds = new Set(snap.cash.filter((c) => c.fund).map((c) => c.fund));
  const fundCap = new Map(snap.funds.map((f) => [f.name, f.cap]));
  blocks.push([
    ["Account", "Type", "Balance", "Target Goal", "Target Date"],
    ...snap.cash.map((c) => [
      c.fund ? `${c.name} (${c.fund})` : c.name,
      SNAPSHOT_ACCOUNT_TYPES[c.type] || c.type,
      n(c.balance),
      c.fund ? n(fundCap.get(c.fund)) : "",
      ""
    ]),
    ...snap.funds.filter((f) => !heldFunds.has(f.name)).map((f) => [f.name, "Capped fund", n(f.balance), n(f.cap), ""]),
    ...snap.savings.map((g) => [g.name, "Savings goal", n(g.saved), n(g.target), g.targetDate || ""])
  ]);

  // 3. Debts & credit: one row per lender. A card carries its limit and what's
  // left of it; a plan carries its monthly cost and how long it has to run.
  const cardByAccount = new Map(snap.cards.filter((c) => c.accountId).map((c) => [c.accountId, c]));
  const debtRows = [];
  snap.credit.forEach((c) => {
    const card = cardByAccount.get(c.accountId);
    if (!(c.balance > 0) && c.limit == null) return; // paid off, nothing to borrow against
    debtRows.push([card ? card.name : c.name, n(c.balance), n(c.limit), n(c.available), card ? rate(card.apr) : "", card ? n(card.minimum) : "", ""]);
  });
  const listed = new Set(snap.credit.map((c) => c.accountId));
  snap.cards.filter((c) => c.balance > 0 && !(c.accountId && listed.has(c.accountId))).forEach((c) => {
    debtRows.push([c.name, n(c.balance), "", "", rate(c.apr), n(c.minimum), ""]);
  });
  snap.plans.filter((p) => p.balance > 0).forEach((p) => {
    // Payments left, as months: a monthly plan's count as is; otherwise the
    // count over payments a month (7 biweekly payments ≈ 3.2 months).
    const months = p.remaining == null ? null : p.frequency === "monthly" ? p.remaining : Math.round((p.remaining / (PER_MONTH[p.frequency] || 1)) * 10) / 10;
    debtRows.push([p.name, n(p.balance), "", "", rate(p.apr), n(p.monthly), rate(months)]);
  });
  blocks.push([["Lender", "Balance", "Credit Limit", "Available Credit", "APR (%)", "Monthly Min", "Remaining Months"], ...debtRows]);

  // 4. Subscriptions & necessities, with recurring bills alongside so the block
  // holds every non-debt outgoing the surplus counts.
  const cap = (t) => (t ? String(t).charAt(0).toUpperCase() + String(t).slice(1) : "");
  blocks.push([
    ["Item", "Category", "Monthly Cost", "Billing Cadence", "Note"],
    ...snap.bills.map((b) => [b.name, "Bill", n(b.monthly), cap(b.cadence).replace(/^Monthly, day (.+)$/, "Monthly (day $1)"), ""]),
    // Plain words and bare numbers: no $ in this file.
    ...snap.subscriptions.map((s) => [s.name, "Subscription", n(s.monthly), cap(s.cadence), (s.flags || []).map((f) => (f.kind === "credit" ? `credit ${f.date}` : f.kind === "varies" ? `amounts vary ${n(f.low)} to ${n(f.high)}` : "one charge")).join("; ")]),
    ...snap.necessities.map((x) => [x.name, "Necessity", n(x.monthly), x.everyDays != null ? `Every ${x.everyDays} day${x.everyDays === 1 ? "" : "s"}` : "Irregular", ""])
  ]);

  // 5. Investments, each at its latest statement.
  if (snap.investments.length) {
    blocks.push([
      ["Account", "Kind", "Value", "Statement Date"],
      ...snap.investments.map((i) => [i.name, i.kind || "", n(i.value), i.asOf || ""])
    ]);
  }

  const q = (v) => {
    const t = String(v == null ? "" : v);
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return blocks.map((rows) => rows.map((r) => r.map(q).join(",")).join("\r\n")).join("\r\n\r\n") + "\r\n";
}

export { snapshotCSV };
