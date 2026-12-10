// Category pickers list what you use most first.

import { FILES } from "../core/constants.js";
import { addDays, todayLocal } from "../core/dates.js";
import { readJSON, writeJSON } from "../core/storage.js";

// Category dropdowns list what you actually use first. The order is a snapshot
// taken when transactions are imported, not recomputed every time a dropdown
// opens: a list that reshuffles each time you relabel something is harder to
// find things in, not easier.
const CATEGORY_USAGE_WINDOW_DAYS = 90;

// Most-used first, by count over the recent window; ties go to all-time count,
// then the name. The window runs back from the newest transaction rather than
// from today, so a vault that hasn't been imported into for a while still ranks
// by what was last in use instead of flattening everything to zero.
function computeCategoryUsageOrder(transactions, { windowDays = CATEGORY_USAGE_WINDOW_DAYS } = {}) {
  const list = transactions || [];
  const latest = list.reduce(
    (m, t) => (t && typeof t.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && t.date > m ? t.date : m),
    ""
  );
  const since = latest ? addDays(latest, -windowDays) : null;
  const recent = new Map();
  const allTime = new Map();
  list.forEach((t) => {
    const c = t && t.resolved_category;
    if (!c || c === "Uncategorized") return;
    allTime.set(c, (allTime.get(c) || 0) + 1);
    if (since && t.date && t.date > since) recent.set(c, (recent.get(c) || 0) + 1);
  });
  return [...allTime.keys()].sort(
    (a, b) =>
      (recent.get(b) || 0) - (recent.get(a) || 0) || allTime.get(b) - allTime.get(a) || a.localeCompare(b)
  );
}

// The snapshot every category dropdown reads. Module-level because the plugin is
// one instance per vault and seven different modals build category lists;
// threading it through each constructor would buy nothing.
let categoryUsageOrder = [];

function setCategoryUsageOrder(order) {
  categoryUsageOrder = Array.isArray(order) ? order.filter((n) => typeof n === "string") : [];
}

// Orders names for a dropdown: ranked names in snapshot order, then anything the
// snapshot hasn't seen (a category created since the last import), alphabetically.
function sortCategoriesByUse(names, order = categoryUsageOrder) {
  const ranked = order || [];
  const rank = new Map(ranked.map((n, i) => [n, i]));
  const unranked = ranked.length;
  return [...new Set((names || []).filter(Boolean))].sort((a, b) => {
    const ra = rank.has(a) ? rank.get(a) : unranked;
    const rb = rank.has(b) ? rank.get(b) : unranked;
    return ra - rb || a.localeCompare(b);
  });
}

async function refreshCategoryUsageOrder(app, transactions = null) {
  const txs = transactions || (await readJSON(app, FILES.transactions, []));
  const order = computeCategoryUsageOrder(txs);
  await writeJSON(app, FILES.categoryOrder, {
    computed_at: todayLocal(),
    window_days: CATEGORY_USAGE_WINDOW_DAYS,
    order
  });
  setCategoryUsageOrder(order);
  return order;
}

async function loadCategoryUsageOrder(app) {
  const saved = await readJSON(app, FILES.categoryOrder, null);
  if (saved && Array.isArray(saved.order)) {
    setCategoryUsageOrder(saved.order);
    return categoryUsageOrder;
  }
  // No import has taken a snapshot yet — first run, or first run after upgrading.
  return refreshCategoryUsageOrder(app);
}

// A rename or delete changes a category's name, not how much it's used, so the
// snapshot follows it rather than waiting for the next import. Renaming onto a
// category that already exists is a merge; the merged one keeps whichever of the
// two positions was higher. `newName` null means deleted with nowhere to go.
async function carryCategoryOrder(app, oldName, newName) {
  const saved = await readJSON(app, FILES.categoryOrder, null);
  if (!saved || !Array.isArray(saved.order)) return;
  const order = saved.order.slice();
  const from = order.indexOf(oldName);
  if (from < 0) return;
  const into = newName ? order.indexOf(newName) : -1;
  if (!newName) {
    order.splice(from, 1);
  } else if (into < 0) {
    order[from] = newName;
  } else {
    order[Math.min(from, into)] = newName;
    order.splice(Math.max(from, into), 1);
  }
  await writeJSON(app, FILES.categoryOrder, Object.assign({}, saved, { order }));
  setCategoryUsageOrder(order);
}

export {
  carryCategoryOrder, CATEGORY_USAGE_WINDOW_DAYS, computeCategoryUsageOrder,
  loadCategoryUsageOrder, refreshCategoryUsageOrder, setCategoryUsageOrder, sortCategoriesByUse
};
