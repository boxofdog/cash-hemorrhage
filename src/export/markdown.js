// The snapshot as a Markdown note.

import { formatChartDate, monthLabel } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { PAY_CADENCE_NAMES, snapshotMoney } from "./snapshot.js";

// A Markdown table: header, rows, and a bold total row when there is one.
function snapshotTable(head, rows, total = null) {
  const cell = (v) => String(v == null ? "—" : v).replace(/\|/g, "\\|").replace(/\n/g, " ");
  const line = (cols) => `| ${cols.map(cell).join(" | ")} |`;
  const align = head.map((h, i) => (i === 0 ? "---" : "---:"));
  const out = [line(head), `| ${align.join(" | ")} |`, ...rows.map(line)];
  if (total) out.push(line(total.map((t, i) => (t == null || t === "" ? "" : `**${t}**`))));
  return out.join("\n");
}

// `only` limits the note to some sections (and drops the title and the closing
// note), for the one-kind-of-data exports.
function snapshotMarkdown(snap, { only = null } = {}) {
  const want = (key) => !only || only.includes(key);
  const m = snapshotMoney;
  const d = (iso) => (iso ? formatChartDate(iso) : "—");
  const out = [];
  if (!only) out.push(`# Financial snapshot — ${formatChartDate(snap.date)}`, "");
  const inc = snap.income;
  // What makes the figures below less certain, so it's read first.
  if (!only && snap.health && snap.health.length) {
    out.push("## Data health", "", ...snap.health.map((h) => `- ${h}`), "");
  }
  if (want("glance")) {
    out.push("## At a glance", "");
    out.push(
      snapshotTable(["", "Amount", "As of"], [
        ["Cash on hand", m(snap.cashTotal), snap.cashAsOf ? d(snap.cashAsOf) : ""],
        ["Credit available", m(snap.creditAvailable), ""],
        ["Total debt", m(snap.debtTotal), ""],
        ["Invested (latest statements)", m(snap.investedTotal), snap.investedAsOf ? d(snap.investedAsOf) : ""],
        ["Estimated monthly income", inc.monthly != null ? m(inc.monthly) : "—", ""],
        ["Committed monthly outgoings", m(inc.outflow), ""]
      ], ["Surplus before everyday spending", inc.surplus != null ? m(inc.surplus) : "—", ""]),
      ""
    );
  }

  if (want("income")) {
    out.push("## Income & cash flow", "");
    out.push(
      snapshotTable(["", "Amount"], [
        ["Latest paycheck", inc.paycheck ? `${m(inc.paycheck.amount)} (${d(inc.paycheck.date)})` : "none recorded"],
        inc.average ? [`Average of the last ${inc.average.count} paychecks`, `${m(inc.average.amount)} (${m(inc.average.low)} to ${m(inc.average.high)})`] : null,
        ["Pay cadence", inc.cadence ? PAY_CADENCE_NAMES[inc.cadence] + (inc.cadenceInferred ? " (detected)" : "") : "not set"],
        inc.extraMonths && inc.extraMonths.length ? ["Months with an extra paycheck", inc.extraMonths.map(monthLabel).join(", ")] : null,
        ["Estimated monthly net income", inc.monthly != null ? m(inc.monthly) : "—"],
        ["Debt minimums", `-${m(snap.debtMonthly)}`],
        ["Recurring bills", `-${m(snap.billsMonthly)}`],
        ["Subscriptions", `-${m(snap.subscriptionsMonthly)}`],
        ["Projected necessities", `-${m(snap.necessitiesMonthly)}`]
      ].filter(Boolean), ["Surplus before everyday spending", inc.surplus != null ? m(inc.surplus) : "—"]),
      ""
    );
  }

  if (want("cash")) {
    out.push("## Cash", "");
    out.push(
      snapshotTable(["Account", "Type", "Balance", "As of"],
        snap.cash.map((c) => [c.name + (c.fund ? ` (${c.fund})` : ""), c.type, c.balance != null ? m(c.balance) : "—", c.asOf ? d(c.asOf) : "—"]),
        ["Total", "", m(snap.cashTotal), ""]),
      ""
    );
  }

  if (want("credit")) {
    if (snap.credit.length) {
      out.push("## Credit", "");
      out.push(
        snapshotTable(["Card", "Limit", "Balance", "Available"],
          snap.credit.map((c) => [c.name, c.limit != null ? m(c.limit) : "no limit set", m(c.balance), c.available != null ? m(c.available) : "—"]),
          ["Total available", "", "", m(snap.creditAvailable)]),
        ""
      );
    }
  }

  if (want("savings")) {
    if (snap.savings.length || snap.funds.length) {
      out.push("## Savings", "");
      const rows = [
        ...snap.savings.map((g) => [g.name, m(g.saved), m(g.target), g.targetDate ? d(g.targetDate) : "no date"]),
        ...snap.funds.map((f) => [`${f.name} (capped fund)`, f.balance != null ? m(f.balance) : "—", m(f.cap), "—"])
      ];
      const saved = round2(snap.savings.reduce((s, g) => s + g.saved, 0) + snap.funds.reduce((s, f) => s + (f.balance || 0), 0));
      out.push(snapshotTable(["Goal", "Saved", "Target", "By"], rows, ["Total saved", m(saved), "", ""]), "");
    }
  }

  if (want("debts")) {
    out.push("## Debts", "");
    const debtRows = [
      // Paid-off debts aren't listed; they'd add a row of zeros.
      ...snap.cards.filter((c) => c.balance > 0).map((c) => [c.name, m(c.balance), c.apr != null ? `${c.apr}% APR` : "—", `${m(c.minimum)} min`]),
      ...snap.plans.filter((p) => p.balance > 0).map((p) => [
        p.name,
        m(p.balance),
        `${p.apr != null ? `${p.apr}% APR, ` : ""}${m(p.installment)} ${p.frequency}, ${p.remaining != null ? `${p.remaining} payment${p.remaining === 1 ? "" : "s"} left` : "never paid off at this payment"}`,
        `${m(p.monthly)}/mo${p.capped ? " (all that's left)" : ""}`
      ])
    ];
    out.push(debtRows.length ? snapshotTable(["Debt", "Balance", "Terms", "Monthly"], debtRows, ["Total", m(snap.debtTotal), "", `${m(snap.debtMonthly)}/mo`]) : "_No debts tracked._", "");
  }

  if (want("bills")) {
    if (snap.bills.length) {
      out.push("## Recurring bills", "");
      out.push(snapshotTable(["Bill", "Amount", "When", "Monthly"], snap.bills.map((b) => [b.name, m(b.amount), b.cadence, m(b.monthly)]), ["Total", "", "", m(snap.billsMonthly)]), "");
    }
  }

  if (want("subscriptions")) {
    out.push("## Subscriptions", "");
    const anyNote = snap.subscriptions.some((s) => s.flags && s.flags.length);
    const note = (s) => (s.flags || []).map((f) => (f.kind === "credit" ? `credit ${d(f.date)}, may be cancelled` : f.kind === "varies" ? `amounts vary ${m(f.low)} to ${m(f.high)}` : "one charge, counted monthly")).join("; ");
    out.push(snap.subscriptions.length
      ? anyNote
        ? snapshotTable(["Service", "Cadence", "Last charge", "Monthly", "Note"], snap.subscriptions.map((s) => [s.name, s.cadence, m(s.latest), m(s.monthly), note(s)]), ["Total", "", "", m(snap.subscriptionsMonthly), ""])
        : snapshotTable(["Service", "Cadence", "Last charge", "Monthly"], snap.subscriptions.map((s) => [s.name, s.cadence, m(s.latest), m(s.monthly)]), ["Total", "", "", m(snap.subscriptionsMonthly)])
      : "_No active subscriptions._", "");
    if (anyNote) out.push(`_Rows with a note come to ${m(snap.subscriptionsFlaggedMonthly)} a month of the total._`, "");
  }

  if (want("necessities")) {
    if (snap.necessities.length) {
      out.push("## Projected necessities", "");
      out.push(snapshotTable(["Category", "Typical purchase", "Every", "Last 90 days", "Per month"],
        snap.necessities.map((n) => [n.name, n.typical != null ? m(n.typical) : "—", n.everyDays != null ? `${n.everyDays} day${n.everyDays === 1 ? "" : "s"}` : "not enough history", m(n.spent90), m(n.monthly)]),
        ["Total", "", "", "", m(snap.necessitiesMonthly)]), "");
    }
  }

  if (want("investments")) {
    if (snap.investments.length) {
      out.push("## Investments", "");
      out.push(snapshotTable(["Account", "Kind", "Value", "Statement"],
        snap.investments.map((i) => [i.name, i.kind || "—", i.value != null ? m(i.value) : "—", i.asOf ? d(i.asOf) : "none yet"]),
        ["Total", "", m(snap.investedTotal), ""]), "");
    }
  }

  if (!only) out.push("_Monthly figures are estimates: your recent paychecks averaged × paychecks a month, bills and debts at their scheduled amounts, subscriptions from their usual charge and spacing, and necessities at the last 90 days' rate. Groceries, eating out, shopping and other everyday spending aren't in the committed outgoings, so the surplus is before that spending._");
  return out.join("\n") + "\n";
}

export { snapshotMarkdown, snapshotTable };
