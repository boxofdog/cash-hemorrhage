// Spending by month and by category.

import { round2 } from "../core/money.js";
import { PIE_COLORS } from "../core/palette.js";
import { isDiscretionaryCategory } from "../transactions/categories.js";

// Months present in the data, newest first, as {key:'2026-09', label:'September 2026'}
// Months that have transactions, newest first. `alsoKey` is added even when
// it has none yet, so the current month is there on the 1st, before the first
// purchase lands, instead of the view staying on last month.
function availableMonths(transactions, alsoKey = null) {
  const set = new Set();
  transactions.forEach((t) => {
    if (t.date && /^\d{4}-\d{2}/.test(t.date)) set.add(t.date.slice(0, 7));
  });
  if (alsoKey && /^\d{4}-\d{2}$/.test(alsoKey) && set.size) set.add(alsoKey);
  const names = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  return [...set]
    .sort()
    .reverse()
    .map((k) => {
      const [y, m] = k.split("-");
      return { key: k, label: `${names[parseInt(m, 10) - 1]} ${y}` };
    });
}

function transactionsInMonth(transactions, monthKey) {
  return transactions.filter((t) => t.date && t.date.slice(0, 7) === monthKey);
}

function discretionaryTotal(transactions, categoryMeta) {
  return round2(
    transactions
      .filter((t) => t.amount < 0 && isDiscretionaryCategory(t.resolved_category, categoryMeta))
      .reduce((s, t) => s + Math.abs(t.amount), 0)
  );
}

// Last N months of discretionary spend, oldest first, for the trend chart.
function discretionaryByMonth(transactions, categoryMeta, months = 6) {
  const keys = [...new Set(transactions.filter((t) => t.date).map((t) => t.date.slice(0, 7)))].sort().slice(-months);
  return keys.map((k) => ({
    key: k,
    label: k.slice(5) + "/" + k.slice(2, 4),
    total: discretionaryTotal(transactionsInMonth(transactions, k), categoryMeta)
  }));
}

// Discretionary category totals for one month, matching exactly what the trend
// bar is summing so the parts add up to the whole.
function discretionaryBreakdown(transactions, monthKey, categoryMeta) {
  const rows = new Map();
  transactionsInMonth(transactions, monthKey)
    .filter((t) => t.amount < 0 && isDiscretionaryCategory(t.resolved_category, categoryMeta))
    .forEach((t) => {
      const c = t.resolved_category;
      rows.set(c, round2((rows.get(c) || 0) + Math.abs(t.amount)));
    });
  const out = [...rows.entries()].map(([name, amount]) => ({ name, amount }));
  out.sort((a, b) => b.amount - a.amount);
  const total = round2(out.reduce((s, r) => s + r.amount, 0));
  out.forEach((r, i) => {
    r.pct = total > 0 ? (r.amount / total) * 100 : 0;
    r.color = PIE_COLORS[i % PIE_COLORS.length];
  });
  return { rows: out, total };
}

function categoryIncomeTotals(transactions, categories = []) {
  const transferSet = new Set(categories.filter((c) => c.is_transfer).map((c) => c.name));
  const totals = {};
  let transferTotal = 0;
  transactions.forEach((t) => {
    if (t.amount > 0) {
      const cat = t.resolved_category || "Uncategorized";
      if (transferSet.has(cat)) {
        transferTotal += t.amount;
        return;
      }
      totals[cat] = (totals[cat] || 0) + t.amount;
    }
  });
  return { totals, transferTotal };
}

function categorySpendTotals(transactions, categories = []) {
  const transferSet = new Set(categories.filter((c) => c.is_transfer).map((c) => c.name));
  const totals = {};
  let transferTotal = 0;
  transactions.forEach((t) => {
    if (t.amount < 0) {
      const cat = t.resolved_category || "Uncategorized";
      if (transferSet.has(cat)) {
        transferTotal += Math.abs(t.amount);
        return;
      }
      totals[cat] = (totals[cat] || 0) + Math.abs(t.amount);
    }
  });
  return { totals, transferTotal };
}

export {
  availableMonths, categoryIncomeTotals, categorySpendTotals, discretionaryBreakdown,
  discretionaryByMonth, transactionsInMonth
};
