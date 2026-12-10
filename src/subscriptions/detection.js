// Finding recurring charges and their cadence.

import { addDays, daysBetween, todayLocal, toLocalISO } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { findMatchingRule, subscriptionGroupKey } from "../transactions/categorization.js";

const MONTH_DAYS = 30.44;

// Interval in days for each manually selectable cadence.
const CADENCE_PRESETS = {
  weekly: 7,
  biweekly: 14,
  monthly: 30.44,
  quarterly: 91.31,
  semiannual: 182.62,
  yearly: 365.25
};

const CADENCE_LABELS = {
  weekly: "Weekly",
  biweekly: "Biweekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  semiannual: "Every 6 mo",
  yearly: "Yearly"
};

const SUBSCRIPTION_CATEGORIES = ["subscription"];

// "Flagged to cancel" and "confirmed gone" are different questions. The first is
// a status the user set; the second is a fact derived from evidence, and only
// evidence can retire a row — the same split as class vs settles in debt
// ownership. Conflating them would quietly hide a subscription that is still
// billing, which is the exact failure this feature exists to prevent.
//
// Four conditions, all required. Each one that fails names itself, because a
// button that silently never appears is indistinguishable from a broken one:
//   status    — still flagged keep or unreviewed; nothing to confirm yet
//   cadence   — a single charge with a guessed cadence is not evidence of
//               anything; "one full cadence" has no meaning without a cadence
//   not-due   — the next charge was not expected yet, so its absence proves
//               nothing
//   charged   — something from this merchant posted on or after that date
//   stale     — the account has not imported far enough to have seen it
//
// `stale` is the load-bearing one. Without it, an un-imported CSV looks exactly
// like a cancelled subscription.
function subscriptionPhaseOut({ status, latestDate, cadenceKey, chargeCount, cadenceSource }, opts = {}) {
  const { todayStr, accountIds = [], accountsById = new Map(), lastChargeAnywhere = null, unknownAccount = false } = opts;

  const base = { eligible: false, blockedBy: null, expectedDate: null, staleAccounts: [] };
  if (status !== "cancel") return Object.assign(base, { blockedBy: "status" });

  // An inferred cadence needed two charges to exist; a manual one is the user
  // telling us outright. Only a lone charge with a guessed "monthly" is too
  // thin — it could as easily be an annual plan four months into its year.
  // Setting the cadence by hand is the way out, so this is a prompt, not a wall.
  if (cadenceSource === "assumed" && chargeCount < 2) return Object.assign(base, { blockedBy: "cadence" });

  // The charge that should have arrived is the first renewal AFTER the last one
  // seen — not the next one from today, which is in the future by construction
  // and could never be overdue.
  const expectedDate = nextRenewalDate(latestDate, cadenceKey, addDays(latestDate, 1));
  if (!expectedDate) return Object.assign(base, { blockedBy: "not-due" });
  const withDate = Object.assign(base, { expectedDate });

  if (!(expectedDate < todayStr)) return Object.assign(withDate, { blockedBy: "not-due" });

  // Any charge from this merchant counts, not just the ones that landed in the
  // group: a renewal that posted under a different category, or arrived as a
  // refund, still says the subscription is alive.
  if (lastChargeAnywhere && lastChargeAnywhere >= expectedDate) {
    return Object.assign(withDate, { blockedBy: "charged" });
  }

  // Every account the group ever billed on has to have seen past the expected
  // date — not just one of them, or a service that moved cards would confirm
  // off the stale card's silence.
  if (unknownAccount || accountIds.length === 0) return Object.assign(withDate, { blockedBy: "stale" });
  const staleAccounts = accountIds.filter((id) => {
    const acct = accountsById.get(id);
    const through = acct && acct.last_imported_through;
    return !through || through < expectedDate;
  });
  if (staleAccounts.length) return Object.assign(withDate, { blockedBy: "stale", staleAccounts });

  return Object.assign(withDate, { eligible: true });
}

// Groups real transactions (not fixed_expenses) by merchant so recurring
// charges can be reviewed against what actually hit the account.
//
// `options.accounts` unlocks the phase-out CTA: without it the import-freshness
// condition cannot be checked, so no row is ever offered as confirmable. The
// confirmed/reappeared state is derived regardless, so a group the user already
// retired stays retired for every reader.
function buildSubscriptionAudit(transactions, reviews, rules = [], categoryNames = SUBSCRIPTION_CATEGORIES, options = {}) {
  const wanted = categoryNames.map((c) => c.toLowerCase());
  const reviewMap = new Map((reviews || []).map((r) => [r.merchant_key, r]));
  const accounts = options.accounts || null;
  const todayStr = options.todayStr || todayLocal();
  const includePhasedOut = !!options.includePhasedOut;

  // Only paid for when eligibility is actually being evaluated — every other
  // caller keeps its original single pass over the filtered subset.
  let lastSeenByKey = null;
  let accountsById = null;
  if (accounts) {
    accountsById = new Map((accounts || []).map((a) => [a.id, a]));
    lastSeenByKey = new Map();
    (transactions || []).forEach((t) => {
      if (!t || !t.date) return;
      const k = subscriptionGroupKey(t.merchant_raw, rules);
      const prev = lastSeenByKey.get(k);
      if (!prev || t.date > prev) lastSeenByKey.set(k, t.date);
    });
  }

  const groups = new Map();
  transactions
    .filter((t) => t.amount < 0)
    .filter((t) => wanted.includes((t.resolved_category || "").toLowerCase()))
    .forEach((t) => {
      const key = subscriptionGroupKey(t.merchant_raw, rules);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    });

  const out = [];
  groups.forEach((txs, key) => {
    txs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const latest = txs[txs.length - 1];
    const amounts = txs.map((t) => Math.abs(t.amount));
    const latestAmount = Math.abs(latest.amount);

    // Infer cadence from the gaps between charges; fall back to monthly.
    let intervalDays = null;
    if (txs.length >= 2) {
      const gaps = [];
      for (let i = 1; i < txs.length; i++) {
        const g = daysBetween(txs[i - 1].date, txs[i].date);
        if (g > 0) gaps.push(g);
      }
      if (gaps.length) {
        gaps.sort((a, b) => a - b);
        intervalDays = gaps[Math.floor(gaps.length / 2)]; // median resists odd gaps
      }
    }

    const review = reviewMap.get(key);
    const override = review && review.cadence_override ? review.cadence_override : null;

    // A manual cadence always wins — inference can't know that an annual plan
    // billed once simply hasn't come around again yet.
    let safeInterval;
    let cadenceLabel;
    let cadenceSource;
    if (override && CADENCE_PRESETS[override]) {
      safeInterval = CADENCE_PRESETS[override];
      cadenceLabel = CADENCE_LABELS[override];
      cadenceSource = "manual";
    } else {
      safeInterval = intervalDays && intervalDays >= 1 && intervalDays <= 400 ? intervalDays : MONTH_DAYS;
      cadenceLabel = describeCadence(intervalDays);
      cadenceSource = intervalDays ? "inferred" : "assumed";
    }

    const monthlyEstimate = round2(latestAmount * (MONTH_DAYS / safeInterval));

    // The one cadence everything downstream agrees on. Resolving it here rather
    // than at each call site keeps the date the row DISPLAYS and the date
    // phase-out reasons about from ever drifting apart.
    const cadenceKey = override && CADENCE_PRESETS[override] ? override : inferCadenceKey(intervalDays);

    const storedStatus = review ? review.status : "unreviewed";
    const fadedOutAfter = review && review.faded_out_after ? review.faded_out_after : null;
    const fadedOutAt = review && review.faded_out_at ? review.faded_out_at : null;

    // A charge later than the last one we had when it was retired means it came
    // back — no manual un-phase step, and no way for a resumed charge to stay
    // hidden. Comparing against the evidence rather than the date of the click
    // also survives a backfilled import.
    const resurfaced = !!(fadedOutAt && fadedOutAfter && latest.date > fadedOutAfter);
    // A confirmation with no recorded evidence date cannot be checked for
    // reappearance, so it is not honoured.
    const phasedOut = !!(fadedOutAt && fadedOutAfter) && !resurfaced;

    // Coming back after being confirmed gone is suspicious enough to re-triage
    // rather than silently resume the old verdict.
    const status = resurfaced ? "unreviewed" : storedStatus;

    const groupAccounts = [...new Set(txs.map((t) => t.account_id).filter(Boolean))];
    const phaseOut = accounts
      ? subscriptionPhaseOut(
          { status, latestDate: latest.date, cadenceKey, chargeCount: txs.length, cadenceSource },
          {
            todayStr,
            accountIds: groupAccounts,
            accountsById,
            lastChargeAnywhere: lastSeenByKey.get(key) || null,
            unknownAccount: txs.some((t) => !t.account_id)
          }
        )
      : null;

    const hit = findMatchingRule(latest.merchant_raw, rules);
    out.push({
      key,
      rawSamples: [...new Set(txs.map((t) => t.merchant_raw))],
      accountIds: groupAccounts,
      category: latest.resolved_category || "Subscription",
      matchedRule: hit ? hit.rule : null,
      hasNickname: !!(hit && hit.rule.display_name),
      latestAmount: round2(latestAmount),
      latestDate: latest.date,
      chargeCount: txs.length,
      intervalDays,
      cadenceLabel,
      cadenceSource,
      cadenceOverride: override,
      cadenceKey,
      monthlyEstimate,
      totalSpent: round2(amounts.reduce((s, a) => s + a, 0)),
      status,
      phasedOut,
      fadedOutAt,
      resurfaced,
      phaseOut
    });
  });

  return out
    .filter((s) => includePhasedOut || !s.phasedOut)
    .sort((a, b) => b.monthlyEstimate - a.monthlyEstimate);
}

function describeCadence(intervalDays) {
  if (!intervalDays) return "cadence unknown";
  if (intervalDays <= 9) return "weekly";
  if (intervalDays <= 18) return "biweekly";
  if (intervalDays <= 45) return "monthly";
  if (intervalDays <= 120) return "quarterly";
  if (intervalDays <= 400) return "yearly";
  return "irregular";
}

// Status (keep/cancel) and cadence override are independent: patching one must
// never clobber the other, so this merges into the existing entry.
function inferCadenceKey(intervalDays) {
  if (!intervalDays) return "monthly";
  let best = "monthly";
  let bestDiff = Infinity;
  Object.keys(CADENCE_PRESETS).forEach((k) => {
    const diff = Math.abs(CADENCE_PRESETS[k] - intervalDays);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = k;
    }
  });
  return best;
}

// Next calendar renewal on or after `fromDateStr`, stepping by real months for
// monthly+ cadences rather than a flat day count. A yearly plan billed Sept 1
// must land on Sept 1 next year, not reappear every 30 days; day-of-month alone
// would wrongly match a yearly plan in every month of the period.
function nextRenewalDate(lastChargeDate, cadenceKey, fromDateStr) {
  if (!lastChargeDate) return null;
  const from = new Date(`${fromDateStr}T00:00:00`);
  const cursor = new Date(`${lastChargeDate}T00:00:00`);
  if (isNaN(cursor.getTime())) return null;

  const monthSteps = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12 };
  const step = monthSteps[cadenceKey];

  if (!step) {
    const days = Math.round(CADENCE_PRESETS[cadenceKey] || 14);
    let guard = 0;
    while (cursor < from && guard++ < 1000) cursor.setDate(cursor.getDate() + days);
    return toLocalISO(cursor);
  }

  const billingDay = cursor.getDate();
  let guard = 0;
  while (cursor < from && guard++ < 400) {
    cursor.setDate(1); // avoid Jan 31 + 1 month overflowing into March
    cursor.setMonth(cursor.getMonth() + step);
    const lastDayOfMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
    cursor.setDate(Math.min(billingDay, lastDayOfMonth));
  }
  return toLocalISO(cursor);
}

export {
  buildSubscriptionAudit, CADENCE_LABELS, CADENCE_PRESETS, describeCadence, inferCadenceKey,
  MONTH_DAYS, nextRenewalDate, SUBSCRIPTION_CATEGORIES, subscriptionPhaseOut
};
