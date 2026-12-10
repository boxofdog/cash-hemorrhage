// Variable necessities (gas, groceries): what the rest of the period will
// probably need.

import { addDays, daysBetween } from "../core/dates.js";
import { round2 } from "../core/money.js";

function medianOf(nums) {
  if (!nums || !nums.length) return 0;
  const s = nums.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Forward-looking reserve for spending that's unavoidable but irregular — gas,
// dog food. Learns size and cadence from history and projects only the
// purchases still ahead of the user between now and payday.
//
// Deliberately anchored to currentDateStr, not the pay-period start: this is
// about what's still to come, not what the period as a whole will cost.
function calculateVariableNecessities(transactions, categoryMeta, currentDateStr, nextPaydayStr, ownership = null) {
  const detail = [];
  let totalReserve = 0;

  let flagged = (categoryMeta || []).filter((c) => c && c.is_variable_necessity && c.name);
  if (!flagged.length || !currentDateStr || !nextPaydayStr) {
    return { detail, totalReserve: 0 };
  }

  // Cadence forecasting is a FALLBACK. It exists for costs with no scheduled
  // source of truth — gas, pet food — and must never re-forecast something a
  // tracker already schedules. A category the debt tracker would accept payments
  // in is already modelled as installments and minimums, so projecting it too
  // would reserve the same money twice.
  const skipped = [];
  if (ownership) {
    flagged = flagged.filter((c) => {
      // A transfer category is money moving between accounts, never a purchase
      // to forecast. Previously this fell out of the wider debt-category set;
      // now it is stated, because the set above no longer includes it.
      if (c.is_transfer) {
        skipped.push(c.name);
        return false;
      }
      if (!ownership.isScheduledCategory(c.name)) return true;
      skipped.push(c.name);
      return false;
    });
  }

  // Look back far enough to cross pay-period boundaries — the most recent fill
  // is frequently the day before the current period began.
  const windowStart = addDays(currentDateStr, -60);

  flagged.forEach((meta) => {
    const minAmount = Number(meta.variable_min_amount) || 0;

    const qualifying = (transactions || [])
      .filter((t) => t && t.amount < 0 && t.date)
      .filter((t) => (t.resolved_category || "") === meta.name)
      // A purchase an explicit link has already assigned elsewhere isn't part of
      // this necessity's rhythm, so it must not shape the cadence either.
      .filter((t) => {
        if (!ownership) return true;
        const owner = ownership.ownerOf(t);
        if (!owner) return true;
        return owner.class === "variable_necessity";
      })
      .filter((t) => t.date >= windowStart && t.date <= currentDateStr)
      .map((t) => ({ date: t.date, amount: round2(Math.abs(t.amount)) }))
      // A $3.49 top-up or a $25 partial fill isn't a normal tank and would drag
      // the median down.
      .filter((t) => t.amount >= minAmount)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

    const recent = qualifying.slice(-8);

    // A rhythm needs purchases on at least two different days. Two on the same
    // day have no gap between them, and defaulting to one day projected a
    // purchase every day until payday — held back from Spendable.
    if (new Set(recent.map((r) => r.date)).size < 2) {
      detail.push({
        category: meta.name,
        sufficientHistory: false,
        medianAmount: 0,
        medianGap: 0,
        lastPurchaseDate: recent.length ? recent[recent.length - 1].date : null,
        projectedDates: [],
        projectedCount: 0,
        reserveAmount: 0
      });
      return;
    }

    const medianAmount = round2(medianOf(recent.map((r) => r.amount)));

    const gaps = [];
    for (let i = 1; i < recent.length; i++) {
      const g = daysBetween(recent[i - 1].date, recent[i].date);
      if (g > 0) gaps.push(g);
    }
    const medianGap = Math.max(1, Math.round(medianOf(gaps.length ? gaps : [1])));

    const lastPurchaseDate = recent[recent.length - 1].date;

    // Phase-aware: step forward from the last actual purchase so the rhythm is
    // preserved, then keep only the steps that land in the remaining window.
    const projectedDates = [];
    let cursor = lastPurchaseDate;
    let guard = 0;
    while (guard++ < 400) {
      cursor = addDays(cursor, medianGap);
      if (cursor >= nextPaydayStr) break;
      if (cursor >= currentDateStr) projectedDates.push(cursor);
    }

    const reserveAmount = round2(projectedDates.length * medianAmount);
    totalReserve += reserveAmount;

    detail.push({
      category: meta.name,
      sufficientHistory: true,
      medianAmount,
      medianGap,
      lastPurchaseDate,
      projectedDates,
      projectedCount: projectedDates.length,
      reserveAmount
    });
  });

  return { detail, totalReserve: round2(totalReserve), skipped };
}

export { calculateVariableNecessities };
