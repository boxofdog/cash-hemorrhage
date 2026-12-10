// Monthly category targets, measured against last month.

import { FILES } from "../core/constants.js";
import { monthLabel } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";

// The calendar month immediately before monthKey ("2026-01" -> "2025-12").
function priorMonthKey(monthKey) {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return null;
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(y, m - 1, 1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Total spend for one category in the month before currentMonthKey. Transfer
// categories return 0 — moving money between your own accounts isn't spending,
// so it must never become the baseline for a spending target.
function getPriorMonthCategorySpend(transactions, categoryName, currentMonthKey, categoryMeta) {
  if (!categoryName) return 0;
  const meta = (categoryMeta || []).find((c) => c.name === categoryName);
  if (meta && meta.is_transfer) return 0;

  const prior = priorMonthKey(currentMonthKey);
  if (!prior) return 0;

  return round2(
    (transactions || [])
      .filter((t) => t.amount < 0)
      .filter((t) => t.date && t.date.slice(0, 7) === prior)
      .filter((t) => (t.resolved_category || "Uncategorized") === categoryName)
      .reduce((s, t) => s + Math.abs(t.amount), 0)
  );
}

// "August" beside a month in the same year; "December 2025" beside January.
function targetMonthName(monthKey, beside) {
  if (!monthKey) return "";
  const full = monthLabel(monthKey);
  return beside && String(beside).slice(0, 4) === monthKey.slice(0, 4) ? full.split(" ")[0] : full;
}

async function setCategoryTarget(app, name, target) {
  const cats = await readJSON(app, FILES.categories, []);
  const i = cats.findIndex((c) => c.name === name);
  if (i >= 0) {
    if (target > 0) cats[i].monthly_target = round2(target);
    else delete cats[i].monthly_target;
  } else if (target > 0) {
    cats.push({ name, is_transfer: false, monthly_target: round2(target) });
  }
  await writeJSON(app, FILES.categories, cats);
}

export { getPriorMonthCategorySpend, priorMonthKey, setCategoryTarget, targetMonthName };
