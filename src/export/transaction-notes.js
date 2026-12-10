// Transactions as Markdown notes, one per month.

import { accountLabel } from "../budget/balance-source.js";
import { isISODateString, monthLabel, todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { ledgerCoverage, monthCoverage, monthCoverageNote } from "./coverage.js";
import { snapshotTable } from "./markdown.js";
import { snapshotMoney } from "./snapshot.js";
import { transferTester } from "../transactions/transfers.js";

// Reads everything the snapshot needs and builds it.

// One markdown note per month, plus an index linking them, so the transaction
// history can be searched, linked and queried from inside Obsidian. It is a
// read-only copy: the plugin never reads these notes back, and every export
// rewrites them. Pure so a test can check the notes without a vault.
function buildTransactionNotes(transactions, accounts = [], { categoryMeta = [], todayStr = todayLocal() } = {}) {
  const isTransfer = transferTester(transactions, categoryMeta);
  const cov = ledgerCoverage(transactions, todayStr);
  const accountName = new Map((accounts || []).filter((a) => a && a.id).map((a) => [a.id, accountLabel(a)]));
  const NOTE_WARNING = "Made by Budget Tracker. Changes here are overwritten the next time you export.";
  const byMonth = new Map();
  const undated = [];
  (transactions || []).forEach((t) => {
    if (!t) return;
    if (isISODateString(t.date)) {
      const key = t.date.slice(0, 7);
      if (!byMonth.has(key)) byMonth.set(key, []);
      byMonth.get(key).push(t);
    } else {
      undated.push(t);
    }
  });

  // In and out, and the same without transfers: money moved between your own
  // accounts and card payments are in the first and not the second.
  const totals = (list) => {
    let moneyIn = 0;
    let moneyOut = 0;
    let incomeIn = 0;
    let spendOut = 0;
    list.forEach((t) => {
      const a = Number(t.amount) || 0;
      const own = isTransfer(t);
      if (a > 0) {
        moneyIn += a;
        if (!own) incomeIn += a;
      } else {
        moneyOut -= a;
        if (!own) spendOut -= a;
      }
    });
    return { moneyIn: round2(moneyIn), moneyOut: round2(moneyOut), incomeIn: round2(incomeIn), spendOut: round2(spendOut) };
  };
  const row = (t) => [
    t.date || "no date",
    `${t.merchant_raw || "—"}${t.pending ? " (pending)" : ""}`,
    (t.override_label || t.resolved_category || "Uncategorized") + (isTransfer(t) ? " (transfer)" : ""),
    t.account_id ? accountName.get(t.account_id) || t.account_id : "—",
    snapshotMoney(t.amount)
  ];
  const sorted = (list) =>
    list.slice().sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) || String(a.id || "").localeCompare(String(b.id || "")));
  const head = ["Date", "Merchant", "Category", "Account", "Amount"];
  const noteName = (key) => `Transactions ${key}`;

  const files = [];
  const indexRows = [];
  [...byMonth.keys()].sort().reverse().forEach((key) => {
    const list = sorted(byMonth.get(key));
    const { moneyIn, moneyOut, incomeIn, spendOut } = totals(list);
    const part = monthCoverage(key, cov);
    files.push({
      name: noteName(key),
      content: [
        "---",
        `month: ${key}`,
        `transactions: ${list.length}`,
        `money_in: ${moneyIn.toFixed(2)}`,
        `money_out: ${moneyOut.toFixed(2)}`,
        `income_excluding_transfers: ${incomeIn.toFixed(2)}`,
        `spending_excluding_transfers: ${spendOut.toFixed(2)}`,
        ...(part ? [`covers: ${part.from} to ${part.to}`] : []),
        "---",
        `# Transactions ${monthLabel(key)}`,
        "",
        `${list.length} transaction${list.length === 1 ? "" : "s"} · in ${snapshotMoney(moneyIn)} · out ${snapshotMoney(moneyOut)}`,
        `Without transfers: in ${snapshotMoney(incomeIn)} · out ${snapshotMoney(spendOut)}`,
        ...(part ? ["", `Partial month: ${monthCoverageNote(part)}`] : []),
        "",
        snapshotTable(head, list.map(row)),
        "",
        `_${NOTE_WARNING}_`,
        ""
      ].join("\n")
    });
    indexRows.push([`[[${noteName(key)}|${monthLabel(key)}]]`, list.length, snapshotMoney(moneyIn), snapshotMoney(moneyOut)]);
  });

  if (undated.length) {
    const list = undated.slice();
    files.push({
      name: "Transactions no date",
      content: ["# Transactions with no date", "", "Usually bank holds that haven't posted yet.", "", snapshotTable(head, list.map(row)), "", `_${NOTE_WARNING}_`, ""].join("\n")
    });
    indexRows.push(["[[Transactions no date|No date]]", list.length, "—", "—"]);
  }

  files.push({
    name: "Transactions",
    content: [
      "# Transactions",
      "",
      indexRows.length ? snapshotTable(["Month", "Transactions", "In", "Out"], indexRows) : "No transactions yet.",
      "",
      `_${NOTE_WARNING}_`,
      ""
    ].join("\n")
  });
  return files;
}

export { buildTransactionNotes };
