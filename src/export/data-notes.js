// One kind of data (debts, bills, goals, …) as a note, or all of it.

import { todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { ledgerCoverage, monthCoverage, monthCoverageNote } from "./coverage.js";
import { snapshotMarkdown, snapshotTable } from "./markdown.js";
import { buildFinancialSnapshot, snapshotMoney } from "./snapshot.js";
import { buildTransactionNotes } from "./transaction-notes.js";
import { availableMonths, categorySpendTotals, transactionsInMonth } from "../insights/spending.js";
import { normalizePortfolioAccounts } from "../portfolio/accounts.js";

// What the "one kind of data" export offers, in the order it's listed.
const EXPORT_KINDS = [
  { key: "transactions", label: "Transactions" },
  { key: "spending", label: "Spending by month" },
  { key: "debts", label: "Debts" },
  { key: "income", label: "Income" },
  { key: "accounts", label: "Cash and credit" },
  { key: "savings", label: "Savings goals" },
  { key: "bills", label: "Bills and subscriptions" },
  { key: "portfolio", label: "Portfolio" }
];

const EXPORT_NOTE_WARNING = "Made by Budget Tracker. Changes here are overwritten the next time you export.";

// A note's title, a date property, the body and the overwrite warning.
function exportNote(title, body, todayStr) {
  return ["---", `exported: ${todayStr}`, "---", `# ${title}`, "", ...body, "", `_${EXPORT_NOTE_WARNING}_`, ""].join("\n");
}

// The files for one kind of data, as { path, content } with the path under
// Budget/exports. Pure: `data` is what readExportData returns.
function buildDataNotes(kind, data, { todayStr = todayLocal(), settings = {} } = {}) {
  if (kind === "transactions") {
    return buildTransactionNotes(data.transactions, data.accounts, { categoryMeta: data.categoryMeta, todayStr }).map((f) => ({ path: `Transactions/${f.name}.md`, content: f.content }));
  }
  const snap = buildFinancialSnapshot(data, { todayStr, settings });
  const sections = (keys) => snapshotMarkdown(snap, { only: keys }).trimEnd().split("\n");
  // A section that repeats the note's own title doesn't need its heading.
  const one = (name, body) => {
    const at = body.indexOf(`## ${name}`);
    const lines = at === 0 ? body.slice(2) : body;
    return [{ path: `${name}.md`, content: exportNote(name, lines, todayStr) }];
  };

  if (kind === "debts") return one("Debts", sections(["debts"]));
  if (kind === "accounts") return one("Cash and credit", sections(["cash", "credit"]));
  if (kind === "savings") return one("Savings goals", sections(["savings"]));
  if (kind === "bills") return one("Bills and subscriptions", sections(["bills", "subscriptions", "necessities"]));

  if (kind === "income") {
    const body = sections(["income"]);
    if (snap.paychecks.length) {
      // One line per paycheck: what you entered and the deposit are the same one.
      const source = (p) => (p.source === "both" ? (p.deposit !== p.amount ? `entered, deposit ${snapshotMoney(p.deposit)}` : "entered + deposit") : p.source);
      body.push("", "## Paychecks", "", snapshotTable(["Date", "Amount", "Source"], snap.paychecks.map((p) => [p.date, snapshotMoney(p.amount), source(p)])));
    }
    return one("Income", body);
  }

  if (kind === "portfolio") {
    const accounts = normalizePortfolioAccounts(data.portfolioAccounts || []);
    const label = new Map(accounts.map((a) => [a.id, a.label]));
    const rows = (data.portfolioSnapshots || [])
      .filter((s) => s && s.statement_end && Number.isFinite(s.ending_value))
      .sort((a, b) => (a.statement_end < b.statement_end ? 1 : a.statement_end > b.statement_end ? -1 : 0))
      .map((s) => [
        label.get(s.account_id) || s.account_id || "—",
        s.statement_end,
        s.beginning_value != null ? snapshotMoney(s.beginning_value) : "—",
        s.contributions != null ? snapshotMoney(s.contributions) : "not tracked",
        snapshotMoney(s.ending_value)
      ]);
    const body = sections(["investments"]);
    if (rows.length) body.push("", "## Statements and balances", "", snapshotTable(["Account", "Period end", "Beginning", "Contributions", "Ending"], rows));
    return one("Portfolio", body);
  }

  if (kind === "spending") {
    const meta = data.categoryMeta || [];
    const body = [];
    const cov = ledgerCoverage(data.transactions, todayStr);
    availableMonths(data.transactions || []).forEach((mo) => {
      const { totals, transferTotal } = categorySpendTotals(transactionsInMonth(data.transactions, mo.key), meta);
      const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
      if (!entries.length && !transferTotal) return;
      const total = round2(entries.reduce((s, [, v]) => s + v, 0));
      const part = monthCoverageNote(monthCoverage(mo.key, cov));
      body.push(`## ${mo.label}`, "");
      if (part) body.push(`_Partial month: ${part}._`, "");
      body.push(entries.length
        ? snapshotTable(["Category", "Spent", "Share"], entries.map(([c, v]) => [c, snapshotMoney(round2(v)), total > 0 ? `${Math.round((v / total) * 100)}%` : "—"]), ["Total", snapshotMoney(total), ""])
        : "_No spending._");
      if (transferTotal > 0) body.push("", `Transfers between your own accounts, not counted above: ${snapshotMoney(round2(transferTotal))}`);
      body.push("");
    });
    if (!body.length) body.push("No spending yet.");
    return one("Spending by month", body);
  }
  return [];
}

// Every kind, for a full export.
function buildFullExportNotes(data, opts) {
  return EXPORT_KINDS.flatMap((k) => buildDataNotes(k.key, data, opts));
}

export { buildDataNotes, buildFullExportNotes, EXPORT_KINDS };
