// When each subscription renews next.

import { CADENCE_LABELS, inferCadenceKey, nextRenewalDate } from "./detection.js";
import { subscriptionGroupKey } from "../transactions/categorization.js";

// Subscriptions marked "keep" whose next renewal lands in this pay period and
// which haven't already been charged since that date.
function upcomingSubscriptions(auditRows, transactions, rules, todayStr, nextPaydayStr) {
  const out = [];
  auditRows
    .filter((s) => s.status === "keep")
    .forEach((s) => {
      // The audit row already resolved this; the fallback only covers rows built
      // by hand rather than by buildSubscriptionAudit.
      const cadence = s.cadenceKey || s.cadenceOverride || inferCadenceKey(s.intervalDays);
      const renewal = nextRenewalDate(s.latestDate, cadence, todayStr);
      if (!renewal) return;
      if (!(renewal >= todayStr && renewal < nextPaydayStr)) return;

      // Already posted for this cycle? Then it's in the balance already.
      const alreadyBilled = transactions.some(
        (t) =>
          t.amount < 0 &&
          t.date >= renewal &&
          t.date < nextPaydayStr &&
          subscriptionGroupKey(t.merchant_raw, rules) === s.key
      );
      if (alreadyBilled) return;

      out.push({
        key: s.key,
        amount: s.latestAmount,
        dueDate: renewal,
        cadence,
        cadenceLabel: CADENCE_LABELS[cadence] || cadence
      });
    });
  return out.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
}

export { upcomingSubscriptions };
