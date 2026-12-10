// The debt history behind the chart: a point per day, by kind of debt.

import { FILES } from "../core/constants.js";
import { todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { debtBalance, totalDebt } from "./common.js";
import { isLoan } from "./loans.js";

// A debt-history point, gone. One per day.
function removeDebtHistoryPoint(history, date) {
  const kept = (history || []).filter((h) => !(h && h.date === date));
  return { history: kept, removed: (history || []).length - kept.length };
}

// What's owed, by kind of debt. Saved with each point so the chart can show one
// kind on its own; a point saved before this has only the total.
function debtBalancesByType(revolving, installment, transactions = null) {
  const sum = (list, fn) => round2((list || []).reduce((s, d) => s + fn(d), 0));
  return {
    card: sum(revolving, (d) => debtBalance(d, transactions)),
    plan: sum((installment || []).filter((d) => !isLoan(d)), (d) => debtBalance(d)),
    loan: sum((installment || []).filter(isLoan), (d) => debtBalance(d))
  };
}

const DEBT_TYPE_LABELS = { card: "Cards", plan: "BNPL", loan: "Loans" };

// The points to draw for one kind of debt: its own balance at each saved point
// that recorded it. "all" is every point's total.
function debtChartSeries(history, type) {
  if (!type || type === "all") return (history || []).slice();
  return (history || [])
    .filter((h) => h && h.types && Number.isFinite(h.types[type]))
    .map((h) => ({ date: h.date, total_debt: h.types[type] }));
}

async function logDebtSnapshot(app, revolving, installment, transactions = null) {
  const total = totalDebt(revolving, installment, transactions);
  const types = debtBalancesByType(revolving, installment, transactions);
  const history = await readJSON(app, FILES.debtHistory, []);
  const today = todayLocal();

  const idx = history.findIndex((h) => h.date === today);
  if (idx >= 0) {
    if (history[idx].total_debt === total && JSON.stringify(history[idx].types) === JSON.stringify(types)) return history; // nothing changed
    history[idx].total_debt = total;
    history[idx].types = types;
  } else {
    history.push({ date: today, total_debt: total, types });
  }
  history.sort((a, b) => (a.date < b.date ? -1 : 1));
  await writeJSON(app, FILES.debtHistory, history);
  return history;
}

// Builds an SVG line chart of total debt over time, with an optional dotted
// projection to $0 based on the current period's paydown rate.
// The debt burndown line, and — with `opts` — any other value over time drawn
// the same way (the Portfolio tab's). opts: ariaLabel(first, last) for the
// chart's accessible name, xLabel(date) for the two axis dates, pointLabel(date)
// for what the hover readout calls a point (data-label), and cls for the svg.
// A debt added or paid off makes the total jump, and the jump makes everything
// on the other side of it a sliver. Finds a step that dwarfs the movement on
// both sides of it, and which side has more points, since that's the one the
// chart should be scaled to.
function detectLevelShift(ys) {
  if (!ys || ys.length < 3) return null;
  let at = 1;
  let jump = 0;
  for (let i = 1; i < ys.length; i++) {
    const d = Math.abs(ys[i] - ys[i - 1]);
    if (d > jump) {
      jump = d;
      at = i;
    }
  }
  const spread = (a) => (a.length ? Math.max(...a) - Math.min(...a) : 0);
  const before = ys.slice(0, at);
  const after = ys.slice(at);
  // The step has to dwarf the movement on both sides of it (which also makes it
  // most of the line's height).
  if (!(jump >= 3 * Math.max(spread(before), spread(after), 1))) return null;
  // A tie goes to the later side: that's where you are now.
  return { index: at, coreBefore: before.length > after.length };
}

export {
  DEBT_TYPE_LABELS, debtBalancesByType, debtChartSeries, detectLevelShift, logDebtSnapshot,
  removeDebtHistoryPoint
};
