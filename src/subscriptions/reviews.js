// Your keep/cancel decisions about each subscription.

import { FILES } from "../core/constants.js";
import { todayLocal } from "../core/dates.js";
import { readJSON, writeJSON } from "../core/storage.js";

async function patchSubscriptionReview(app, merchantKey, patch) {
  const reviews = await readJSON(app, FILES.subscriptionReviews, []);
  const idx = reviews.findIndex((r) => r.merchant_key === merchantKey);
  const base = idx >= 0 ? reviews[idx] : { merchant_key: merchantKey, status: "unreviewed", cadence_override: null };
  const merged = Object.assign({}, base, patch, {
    merchant_key: merchantKey,
    updated: todayLocal()
  });
  if (idx >= 0) reviews[idx] = merged;
  else reviews.push(merged);
  await writeJSON(app, FILES.subscriptionReviews, reviews);
}

// Changing the flag re-opens the question, so a prior "confirmed gone" stops
// being the current answer — otherwise pressing Keep on a resurfaced row would
// leave a stale confirmation behind to hide it again on the next render.
async function setSubscriptionStatus(app, merchantKey, status) {
  return patchSubscriptionReview(app, merchantKey, { status, faded_out_at: null, faded_out_after: null });
}

// Records WHAT was true when the user confirmed it, not just when they clicked.
// Reappearance is then judged against that evidence.
async function confirmSubscriptionGone(app, merchantKey, latestDate) {
  return patchSubscriptionReview(app, merchantKey, {
    faded_out_at: todayLocal(),
    faded_out_after: latestDate
  });
}

async function setSubscriptionCadence(app, merchantKey, cadence) {
  return patchSubscriptionReview(app, merchantKey, { cadence_override: cadence || null });
}

export {
  confirmSubscriptionGone, patchSubscriptionReview, setSubscriptionCadence, setSubscriptionStatus
};
