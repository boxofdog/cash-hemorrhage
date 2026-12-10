// When the debt would be paid off at the current pace.

import { daysBetween, todayLocal, toLocalISO } from "../core/dates.js";

// Projects when total debt hits $0 at the current period's paydown rate.
function projectPayoff(totalNow, result) {
  if (!result || totalNow <= 0) return null;
  const perPeriod = (result.recommendedExtraPayoff || 0) + (result.requiredMinimums || 0);
  if (perPeriod <= 0) return null;

  const periodDays = Math.max(daysBetween(result.todayStr, result.nextPaydayStr), 1);
  const perDay = perPeriod / periodDays;
  if (perDay <= 0) return null;

  const daysToZero = Math.ceil(totalNow / perDay);
  if (!isFinite(daysToZero) || daysToZero > 365 * 15) return null; // don't draw absurd horizons

  const zero = new Date(`${todayLocal()}T00:00:00`);
  zero.setDate(zero.getDate() + daysToZero);
  return { perDay, perPeriod, daysToZero, zeroDate: toLocalISO(zero) };
}

export { projectPayoff };
