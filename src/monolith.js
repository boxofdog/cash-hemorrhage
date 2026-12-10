// Everything not yet moved into its own module. The refactor empties this file
// one group of modules at a time.

import {
  Plugin, Modal, ItemView, Notice, Setting, FuzzySuggestModal, PluginSettingTab, Platform, Menu,
  requestUrl
} from "obsidian";
import { runAllocation } from "./budget/allocation.js";
import {
  accountLabel, adoptCashBalance, balanceSourceText, cashAccount, SIMPLEFIN_STALE_BALANCE_DAYS,
  stampBalance
} from "./budget/balance-source.js";
import {
  bufferAllocationStale, captureBufferAllocation, classifyBufferSpending
} from "./budget/buffer.js";
import {
  clearFixedPayment, ensureFixedExpenseLinks, fixedExpenseCandidates, fixedExpenseDueInRange,
  isRollingExpense, recordFixedPayment
} from "./budget/fixed-expenses.js";
import {
  currentPeriodStart, detectPaySchedule, nextPaydayFrom, PAY_CADENCES, payCadenceLabel,
  paydaysBetween, resolvePaySchedule, semimonthlyDays, validateNextPayday
} from "./budget/pay-schedule.js";
import {
  findLatestPaycheck, paycheckDepositCandidates, recordPaycheckEntry
} from "./budget/paychecks.js";
import {
  DATA_DIR, DEFAULT_SETTINGS, EXPORT_DIR, FILES, IMPORT_DIR, TX_NOTES_DIR, VIEW_TYPE
} from "./core/constants.js";
import {
  addDays, daysBetween, formatChartDate, formatShortDate, isISODateString, monthLabel,
  nextDueDateOnOrAfter, normalizeDate, todayLocal, toLocalISO
} from "./core/dates.js";
import { genId } from "./core/ids.js";
import { formatMoneyInput, parseMoneyInput, round2 } from "./core/money.js";
import { PIE_COLORS } from "./core/palette.js";
import { setupBudgetVault, setupStatus } from "./core/setup.js";
import { ensureDataDir, readJSON, writeJSON } from "./core/storage.js";
import {
  debtBalance, debtKey, debtLabel, debtPaymentCategories, ensureDebtAnchors, totalDebt
} from "./debts/common.js";
import { cardBalanceState, isRevolvingDebt, reanchorCardBalance } from "./debts/credit-cards.js";
import {
  DEBT_TYPE_LABELS, debtChartSeries, detectLevelShift, logDebtSnapshot, removeDebtHistoryPoint
} from "./debts/history.js";
import { remainingInstallments } from "./debts/installment-debts.js";
import {
  assetSaleCategory, isLoan, LOAN_EARLY_DAYS, LOAN_TYPES, loanEquity, loanExtraSavings,
  loanExtraSuggested, loanFirstDue, loanPayoff, loanSchedule, loanState, loanType
} from "./debts/loans.js";
import {
  applyPickedPayments, editAppliedPayment, moveAppliedPayment, sameDebtKind, undoAppliedPayment
} from "./debts/payments.js";
import { projectPayoff } from "./debts/payoff.js";
import { buildDataNotes, buildFullExportNotes, EXPORT_KINDS } from "./export/data-notes.js";
import { generateFinancialSnapshot, readExportData } from "./export/files.js";
import { snapshotMoney } from "./export/snapshot.js";
import { buildTransactionNotes } from "./export/transaction-notes.js";
import {
  availableMonths, categoryIncomeTotals, categorySpendTotals, discretionaryBreakdown,
  discretionaryByMonth, transactionsInMonth
} from "./insights/spending.js";
import {
  getPriorMonthCategorySpend, priorMonthKey, setCategoryTarget, targetMonthName
} from "./insights/targets.js";
import { ADAPTERS } from "./integrations/csv/adapters.js";
import { PF_CADENCES, PF_TYPES, pfCadence } from "./portfolio/account-types.js";
import {
  normalizePortfolioAccounts, PF_PROVIDERS, pfAccountFromForm, pfAccountTails, pfDefaultLabel,
  pfFormatField, pfSameProvider, seedPortfolioAccounts
} from "./portfolio/accounts.js";
import { parsePortfolioStatement } from "./portfolio/parsing.js";
import { PF_FIELDS, PF_OUTFLOWS } from "./portfolio/providers/profiles.js";
import {
  pfPeriodName, portfolioMonthKey, portfolioReminders, portfolioReminderText, previousMonthKey
} from "./portfolio/reminders.js";
import {
  buildManualBalance, pfPlaceSnapshot, pfSnapshotFromForm, portfolioHistory,
  removePortfolioSnapshot
} from "./portfolio/snapshots.js";
import { pfNormalizeText } from "./portfolio/text.js";
import {
  accountGoals, assignGoalTransfer, fileGoalTransferRow, goalAccountChoices, goalTransferQueue,
  goalTransfersAddedText
} from "./savings/account-linking.js";
import {
  applyFundTransferPairs, FUND_PLACEMENT_LABELS, FUND_PLACEMENT_PLACES, FUND_PLACEMENTS,
  FUND_STALE_DAYS, fundAccountIds, fundBalanceAge, fundBalanceFresh, fundPlacement, fundProgress,
  fundTransferCategory, pairFundTransfers, withoutFundAccountRows
} from "./savings/capped-funds.js";
import {
  checkingCover, checkingGoalsHeld, checkingShortfall, goalPlacementChoices, tidyGoalPlacement
} from "./savings/checking-goals.js";
import {
  contributionCandidates, deleteContribution, linkContribution, unlinkContribution
} from "./savings/contributions.js";
import {
  assignableGoals, cappedFunds, isCappedFund, isCheckingGoal, isSinkingFund, regularGoals,
  sinkingFunds
} from "./savings/goal-kinds.js";
import { addGoalFunds, earmarkedSavings, goalPace, goalProgress } from "./savings/goals.js";
import {
  deferredRisksDuring, findPriorityGoal, recommendSavings, savingsStatus, setPinnedGoal
} from "./savings/savings-strategy.js";
import {
  recordSinkingPayment, sinkingDueAfter, sinkingDueBefore, sinkingHold, sinkingHolds,
  sinkingProgress, undoSinkingPayment
} from "./savings/sinking-funds.js";
import {
  buildSubscriptionAudit, CADENCE_LABELS, describeCadence
} from "./subscriptions/detection.js";
import {
  confirmSubscriptionGone, patchSubscriptionReview, setSubscriptionCadence, setSubscriptionStatus
} from "./subscriptions/reviews.js";
import { upcomingSubscriptions } from "./subscriptions/scheduling.js";
import { candidatePayments, searchDebits } from "./transactions/candidates.js";
import {
  categoryKindOf, collectCategories, deleteCategory, isDiscretionaryCategory,
  NON_DISCRETIONARY_PATTERN, renameCategory, setCategoryKind, setCategoryScheduled,
  setCategoryTransfer
} from "./transactions/categories.js";
import {
  applyCategorization, commonBaseName, describePatternReach, displayMerchant, findMatchingRule,
  patternReach, ruleIndexOf
} from "./transactions/categorization.js";
import {
  loadCategoryUsageOrder, refreshCategoryUsageOrder, sortCategoriesByUse
} from "./transactions/category-order.js";
import {
  bringBackDismissed, dismissedSuggestions, ledgerWithout, transactionDeleteKeys, transactionLinks,
  withoutDeletedTransactions
} from "./transactions/deletion.js";
import {
  applyTransactionRelinks, dedupeTransactionIds, ensureIds, reconcileImport, repairSettledHolds
} from "./transactions/ledger.js";
import {
  buildManualTransaction, manualDuplicateCandidates, mergeManualIntoBank
} from "./transactions/manual-entry.js";
import { guessMerchantKey, merchantWords } from "./transactions/merchants.js";
import { completeOwnership } from "./transactions/ownership.js";
import {
  filterTransactionsByRange, findTxIndex, nextTxRange, transactionListView, TX_RANGE_STEPS
} from "./transactions/transaction-list.js";
import {
  confirmTransferPair, fileAsTransfer, isHiddenTransfer, transferCandidates, transferCategoryFor,
  undoTransfer
} from "./transactions/transfers.js";

// Obsidian sets .is-mobile on <body>; Platform is the documented API but guard
// it in case an older desktop build doesn't expose it.
function isMobileApp() {
  try {
    if (Platform && typeof Platform.isMobile === "boolean") return Platform.isMobile;
  } catch (e) {
    /* fall through */
  }
  return document.body.classList.contains("is-mobile");
}

// Geometry shared by the trend chart and its sandwich drilldown.
const TREND_W = 640;

const TREND_H = 200;

const TREND_PAD = { top: 14, right: 14, bottom: 28, left: 58 };

function buildTrendChart(series, selectedKey = null) {
  if (!series || series.length === 0) return null;
  const W = TREND_W;
  const H = TREND_H;
  const PAD = TREND_PAD;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const maxY = Math.max(...series.map((s) => s.total), 1);

  const slot = plotW / series.length;
  const barW = Math.min(slot * 0.62, 70);

  // Each month is its own group — bar, figure, label — so the drilldown can
  // fade the others out and move this one without redrawing the chart.
  const bars = series
    .map((s, i) => {
      const h = (s.total / maxY) * plotH;
      const x = PAD.left + slot * i + (slot - barW) / 2;
      const y = PAD.top + plotH - h;
      const isLast = i === series.length - 1;
      const isSel = selectedKey && s.key === selectedKey;
      const fill = isSel
        ? "var(--text-accent, #7b6cd9)"
        : isLast
          ? "var(--text-accent, #7b6cd9)"
          : "var(--background-modifier-border)";
      return (
        `<g class="budget-trend-month" data-month="${s.key}">` +
        `<rect class="budget-trend-bar${isSel ? " budget-trend-bar-sel" : ""}" data-month="${s.key}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(h, 1).toFixed(1)}" rx="3" fill="${fill}" tabindex="0" role="button" aria-label="${s.label}: $${s.total.toFixed(2)}. Show what it was spent on.">` +
        `<title>${s.label}: $${s.total.toFixed(2)}</title></rect>` +
        `<text class="budget-trend-figure" x="${(x + barW / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="var(--text-muted)">$${Math.round(s.total)}</text>` +
        `<text class="budget-trend-month-label" x="${(x + barW / 2).toFixed(1)}" y="${H - 9}" text-anchor="middle" font-size="8.5" fill="var(--text-muted)">${s.label}</text>` +
        `</g>`
      );
    })
    .join("");

  const grid = [0, maxY / 2, maxY]
    .map((v) => {
      const y = PAD.top + plotH - (v / maxY) * plotH;
      return (
        `<line x1="${PAD.left}" y1="${y.toFixed(1)}" x2="${W - PAD.right}" y2="${y.toFixed(1)}" stroke="var(--background-modifier-border)" stroke-width="1"/>` +
        `<text x="${PAD.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="8.5" fill="var(--text-muted)">$${Math.round(v)}</text>`
      );
    })
    .join("");

  return (
    `<svg class="budget-trend-chart" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet">` +
    `<g class="budget-trend-grid">${grid}</g>${bars}<g class="budget-trend-stage"></g></svg>`
  );
}

// ---- the sandwich: one month's discretionary spend, drilled down in place ----
//
// The clicked month's bar slides to the left of the chart and grows to its full
// height, and splits into a layer per category, stacked biggest first — the
// sandwich. Each layer's label sits in a column to its right, joined to it by a
// leader line: the category, then what it cost and its share. When there are
// more categories than rows fit, the chart grows taller rather than squeezing
// them, so every layer keeps a label.

const TREND_SANDWICH = {
  left: 14,
  // The pillar: about twice a month's bar, so it still reads as that bar,
  // with the bar's rounded ends scaled to match.
  barW: 120,
  rx: 6,
  right: TREND_W - 14,
  // Rough glyph width of a bold 12px category name, for placing the amounts.
  // (The chart is drawn 640 wide and scaled to the panel, so its text scales
  // too: sizes here are about two-thirds of what they render at on a desktop.)
  nameCharW: 5.3,
  // Where the label column starts, past the bar and the leaders' elbows.
  labelGap: 44,
  // A callout row, and how tight rows may get before the chart grows instead.
  rowH: 18,
  minRowH: 14,
  top: TREND_PAD.top,
  // Room below for the heading, in the row the month labels used.
  bottomPad: TREND_PAD.bottom
};

// Where the bar, each layer and each label goes. Pure: the chart's DOM code
// draws it. rows: [{ name, amount, pct, color }] (discretionaryBreakdown's).
function trendSandwichLayout(rows, geom = {}) {
  const g = Object.assign({}, TREND_SANDWICH, geom);
  const kept = (rows || []).filter((r) => r && r.amount > 0).slice().sort((a, b) => b.amount - a.amount);
  const total = kept.reduce((s, r) => s + r.amount, 0);
  const baseH = TREND_H - g.top - g.bottomPad;
  // A row per callout: rows tighten a little to fit the chart as it is, and
  // only past that does the chart grow.
  const rowH = kept.length ? Math.min(g.rowH, Math.max(g.minRowH, baseH / kept.length)) : g.rowH;
  const plotH = Math.max(baseH, kept.length * rowH);
  const height = g.top + plotH + g.bottomPad;
  const bar = { x: g.left, y: g.top, w: g.barW, h: plotH };

  const slices = [];
  let y = g.top;
  kept.forEach((r) => {
    const h = total > 0 ? (r.amount / total) * plotH : 0;
    slices.push({ i: (rows || []).indexOf(r), name: r.name, amount: r.amount, pct: r.pct != null ? r.pct : (r.amount / total) * 100, color: r.color, x: g.left, y, w: g.barW, h, cy: y + h / 2 });
    y += h;
  });

  // Each label wants to sit level with its layer. Where layers are thinner
  // than a row, labels are pushed apart — down first, then back up if the last
  // ran off the bottom — keeping their order, so no two leaders cross.
  const want = slices.map((sl) => sl.cy);
  const pos = want.slice();
  const first = g.top + rowH / 2;
  const last = g.top + plotH - rowH / 2;
  for (let i = 0; i < pos.length; i++) pos[i] = Math.max(pos[i], i === 0 ? first : pos[i - 1] + rowH);
  for (let i = pos.length - 1; i >= 0; i--) pos[i] = Math.min(pos[i], i === pos.length - 1 ? last : pos[i + 1] - rowH);

  const edge = g.left + g.barW;
  const labelX = edge + g.labelGap;
  // Amounts line up in a column just past the longest name, not at the far
  // edge, so each reads as one line: "Eating Out   $402.20 · 33%".
  const longest = slices.reduce((m, sl) => Math.max(m, String(sl.name).length), 0);
  const figureX = Math.min(labelX + 8 + longest * g.nameCharW + 24, g.right - 120);
  const labels = slices.map((sl, k) => {
    const mid = pos[k];
    return {
      i: sl.i,
      name: sl.name,
      figure: `$${sl.amount.toFixed(2)} · ${Math.round(sl.pct)}%`,
      nameX: labelX,
      figureX,
      baseline: mid + 3.2,
      mid,
      // Out from the layer, across to the label's row, into the label.
      leader: [[edge, sl.cy], [edge + 12, sl.cy], [labelX - 14, mid], [labelX - 6, mid]]
    };
  });
  return { bar, slices, labels, height, rowH, total: Math.round(total * 100) / 100 };
}

// Makes a trend chart's bars open into the sandwich and close again, in place.
// Standard DOM only, like enableChartHover, so it runs unchanged in a browser.
//
//   breakdown(key) -> { rows, total, title }   what a month was spent on
//   onToggle(key|null)                          told what's open, to remember it
//   narrow() -> bool                            true where there's no room for the
//                                               sandwich: onNarrow(key) is called
//                                               instead, for the list below the chart
//   reducedMotion                               skip the animation (defaults to
//                                               the system setting)
//
// Opening: the bar slides to the left and widens as the other months fade; it
// grows to the chart's full height; it splits into a layer per category; the
// leaders and labels come in. Closing runs the same steps backwards.
function enableTrendSandwich(wrap, { breakdown, onToggle = null, narrow = () => false, onNarrow = null, reducedMotion = null } = {}) {
  const svg = wrap && typeof wrap.querySelector === "function" ? wrap.querySelector("svg.budget-trend-chart") : null;
  if (!svg || typeof breakdown !== "function") return null;
  const stage = svg.querySelector(".budget-trend-stage");
  const grid = svg.querySelector(".budget-trend-grid");
  const months = Array.from(svg.querySelectorAll(".budget-trend-month"));
  if (!stage || !months.length) return null;
  const NS = "http://www.w3.org/2000/svg";
  const doc = svg.ownerDocument;
  const win = doc.defaultView || {};
  const reduce =
    reducedMotion != null
      ? !!reducedMotion
      : !!(win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const raf = win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : (f) => setTimeout(f, 16);
  const clock = () => (win.performance && win.performance.now ? win.performance.now() : Date.now());
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const lerp = (a, b, t) => a + (b - a) * t;
  const tween = (ms, step, instant) =>
    new Promise((done) => {
      if (instant || reduce || ms <= 0) {
        step(1);
        done();
        return;
      }
      const t0 = clock();
      const frame = () => {
        const t = Math.min(1, (clock() - t0) / ms);
        step(ease(t));
        if (t < 1) raf(frame);
        else done();
      };
      raf(frame);
    });
  const make = (tag, attrs, parent, text) => {
    const n = doc.createElementNS(NS, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, String(v)));
    if (text != null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  };
  const fade = (nodes, v) => nodes.forEach((n) => n && (n.style.opacity = String(v)));
  const num = (n, a) => Number(n.getAttribute(a));

  const state = { open: null, busy: false, bar: null, orig: null, parts: null };

  async function open(key, { instant = false } = {}) {
    if (state.busy || state.open) return false;
    const g = months.find((m) => m.getAttribute("data-month") === key);
    if (!g) return false;
    const bar = g.querySelector(".budget-trend-bar");
    const info = breakdown(key) || {};
    const L = trendSandwichLayout(info.rows || []);
    state.busy = true;
    state.open = key;
    state.bar = bar;
    state.orig = { x: num(bar, "x"), y: num(bar, "y"), w: num(bar, "width"), h: num(bar, "height"), rx: num(bar, "rx") || 3, fill: bar.getAttribute("fill") };
    // An older month's bar is drawn in the border grey; opened, it takes the
    // accent a selected bar has, so it's the month — not a grey slab — that
    // stretches across the chart.
    bar.setAttribute("fill", "var(--text-accent, #7b6cd9)");
    svg.classList.add("budget-trend-open");
    g.classList.add("is-open");
    bar.setAttribute("aria-expanded", "true");

    // Everything the sandwich brings, drawn now and faded in later.
    stage.textContent = "";
    const heading = `${info.title || key} · $${(Number(info.total) || 0).toFixed(2)} discretionary`;
    const group = make("g", { class: "budget-trend-sandwich", tabindex: "0", role: "button", "aria-label": `${heading}. ${L.slices.map((r) => `${r.name} $${r.amount.toFixed(2)}`).join(", ")}. Close.` }, stage);
    const slices = [];
    const extras = [];
    // The slices sit inside the expanded bar's own silhouette — rounded ends
    // and all — so the stack reads as the bar, cut into layers, not as a pile
    // of boxes. The clip is the bar at its final size.
    const clipId = `budget-trend-clip-${Math.random().toString(36).slice(2, 10)}`;
    const defs = make("defs", {}, group);
    const clip = make("clipPath", { id: clipId }, defs);
    make("rect", { x: L.bar.x, y: L.bar.y, width: L.bar.w, height: L.bar.h, rx: TREND_SANDWICH.rx }, clip);
    const sliceGroup = make("g", { class: "budget-trend-slices", "clip-path": `url(#${clipId})` }, group);
    L.slices.forEach((sl, k) => {
      const lb = L.labels[k];
      // A layer and its label are one thing: pointing at either lights both.
      // The slice lives in the clipped group, so it's lit alongside the layer.
      const layer = make("g", { class: "budget-trend-layer", "data-category": sl.name }, group);
      const r = make("rect", {
        class: "budget-trend-slice",
        "data-category": sl.name,
        x: sl.x,
        y: sl.y.toFixed(2),
        width: sl.w,
        // A 1px cut between layers, so each reads as its own block.
        height: Math.max(sl.h - (k < L.slices.length - 1 ? 1 : 0), 0.75).toFixed(2),
        fill: sl.color || "var(--text-accent, #7b6cd9)"
      }, sliceGroup);
      make("title", {}, r, `${sl.name}: $${sl.amount.toFixed(2)} (${Math.round(sl.pct)}%)`);
      const leader = make("polyline", {
        class: "budget-trend-tick",
        points: lb.leader.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
        fill: "none",
        stroke: sl.color || "var(--text-faint, var(--text-muted))",
        "stroke-width": "1.25"
      }, layer);
      // The row behind a label takes the pointer too, so a thin layer can be
      // pointed at by its label.
      const hot = make("rect", { class: "budget-trend-label-hit", x: lb.nameX - 6, y: (lb.mid - L.rowH / 2).toFixed(1), width: TREND_SANDWICH.right - lb.nameX + 6, height: L.rowH.toFixed(2), rx: 4, fill: "transparent" }, layer);
      make("title", {}, hot, `${sl.name}: $${sl.amount.toFixed(2)} (${Math.round(sl.pct)}%)`);
      const swatch = make("rect", { class: "budget-trend-swatch-mark", x: lb.nameX - 2, y: (lb.mid - 4).toFixed(1), width: 2.5, height: 8, rx: 1.25, fill: sl.color || "var(--text-accent, #7b6cd9)" }, layer);
      // Light type: the name in the normal ink, the figure muted, and that
      // contrast carries the hierarchy rather than weight.
      const name = make("text", { class: "budget-trend-slice-name", x: lb.nameX + 8, y: lb.baseline.toFixed(1), "font-size": "9.5", "font-weight": "400", fill: "var(--text-normal)" }, layer, lb.name);
      const fig = make("text", { class: "budget-trend-slice-figure", x: lb.figureX.toFixed(1), y: lb.baseline.toFixed(1), "font-size": "9", "font-weight": "400", fill: "var(--text-muted)" }, layer, lb.figure);
      const light = (on) => {
        layer.classList.toggle("is-hot", on);
        r.classList.toggle("is-hot", on);
        // CSS can't ask "does this contain a lit layer" without :has, which is
        // slow to invalidate, so the group says so itself.
        group.classList.toggle("has-hot", !!group.querySelector(".is-hot"));
      };
      [r, hot].forEach((n) => {
        n.addEventListener("pointerenter", () => light(true));
        n.addEventListener("pointerleave", () => light(false));
      });
      slices.push(r);
      extras.push(leader, hot, swatch, name, fig);
    });
    const head = make("text", {
      class: "budget-trend-heading",
      x: TREND_W / 2,
      y: (L.height - 9).toFixed(1),
      "text-anchor": "middle",
      "font-size": "9",
      fill: "var(--text-muted)"
    }, group, L.slices.length ? `${heading} · click to close` : `${info.title || key}: no discretionary spending · click to close`);
    extras.push(head);
    fade([...slices, ...extras], 0);
    state.parts = { g, slices, extras, group, L, fading: [...months.filter((m) => m !== g), grid, g.querySelector(".budget-trend-figure"), g.querySelector(".budget-trend-month-label")] };

    const o = state.orig;
    const B = L.bar;
    const H0 = TREND_H;
    const setHeight = (h) => svg.setAttribute("viewBox", `0 0 ${TREND_W} ${h.toFixed(2)}`);
    // One motion, as the others fade: the bar stretches up to the ceiling
    // while it widens and moves to the left (the chart grows, if it must).
    await tween(460, (t) => {
      fade(state.parts.fading, 1 - t);
      setHeight(lerp(H0, L.height, t));
      bar.setAttribute("x", lerp(o.x, B.x, t).toFixed(2));
      bar.setAttribute("width", lerp(o.w, B.w, t).toFixed(2));
      bar.setAttribute("y", lerp(o.y, B.y, t).toFixed(2));
      bar.setAttribute("height", lerp(o.h, B.h, t).toFixed(2));
      bar.setAttribute("rx", lerp(o.rx, TREND_SANDWICH.rx, t).toFixed(2));
    }, instant);
    // Split into layers.
    await tween(260, (t) => {
      fade(slices, t);
      if (slices.length) bar.style.opacity = String(1 - t);
    }, instant);
    // The leaders and labels.
    await tween(220, (t) => fade(extras, t), instant);
    // Settled: the stylesheet takes over, so a hovered layer can dim.
    [...slices, ...extras].forEach((n) => (n.style.opacity = ""));
    state.busy = false;
    if (onToggle) onToggle(key);
    return true;
  }

  async function close({ instant = false } = {}) {
    if (state.busy || !state.open) return false;
    state.busy = true;
    const { g, slices, extras, fading, L } = state.parts;
    const bar = state.bar;
    const o = state.orig;
    const now = { x: num(bar, "x"), y: num(bar, "y"), w: num(bar, "width"), h: num(bar, "height"), rx: num(bar, "rx") };
    const setHeight = (h) => svg.setAttribute("viewBox", `0 0 ${TREND_W} ${h.toFixed(2)}`);
    fade([...slices, ...extras], 1);
    await tween(160, (t) => fade(extras, 1 - t), instant);
    await tween(220, (t) => {
      fade(slices, 1 - t);
      bar.style.opacity = String(Math.max(Number(bar.style.opacity === "" ? 1 : bar.style.opacity), t));
    }, instant);
    bar.style.opacity = "";
    // The same motion backwards: down from the ceiling and back into its slot.
    await tween(460, (t) => {
      setHeight(lerp(L.height, TREND_H, t));
      bar.setAttribute("x", lerp(now.x, o.x, t).toFixed(2));
      bar.setAttribute("width", lerp(now.w, o.w, t).toFixed(2));
      bar.setAttribute("y", lerp(now.y, o.y, t).toFixed(2));
      bar.setAttribute("height", lerp(now.h, o.h, t).toFixed(2));
      bar.setAttribute("rx", lerp(now.rx, o.rx, t).toFixed(2));
      fade(fading, t);
    }, instant);
    fading.forEach((n) => n && (n.style.opacity = ""));
    if (o.fill != null) bar.setAttribute("fill", o.fill);
    setHeight(TREND_H);
    stage.textContent = "";
    svg.classList.remove("budget-trend-open");
    g.classList.remove("is-open");
    bar.setAttribute("aria-expanded", "false");
    state.open = null;
    state.parts = null;
    state.busy = false;
    if (onToggle) onToggle(null);
    return true;
  }

  const activate = (key, viaKeyboard) => {
    if (narrow()) {
      if (onNarrow) onNarrow(key);
      return;
    }
    if (state.open) {
      close();
      return;
    }
    open(key).then((ok) => {
      if (ok && viaKeyboard && state.parts) state.parts.group.focus();
    });
  };
  months.forEach((m) => {
    const bar = m.querySelector(".budget-trend-bar");
    if (!bar) return;
    bar.setAttribute("aria-expanded", "false");
    bar.addEventListener("click", () => activate(m.getAttribute("data-month"), false));
    bar.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      activate(m.getAttribute("data-month"), true);
    });
  });
  stage.addEventListener("click", () => close());
  stage.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " " && e.key !== "Escape") return;
    e.preventDefault();
    const bar = state.bar;
    close().then(() => bar && bar.focus());
  });

  return { open, close, get openKey() { return state.open; }, get busy() { return state.busy; } };
}

function buildDebtChart(history, projection, opts = {}) {
  const W = 640;
  const H = 220;
  const PAD = { top: 16, right: 16, bottom: 30, left: 58 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  if (!history || history.length === 0) return null;

  const toDays = (d) => Math.round(new Date(`${d}T00:00:00`).getTime() / 86400000);
  const pts = history.map((h) => ({ x: toDays(h.date), y: h.total_debt, date: h.date }));

  let projPts = [];
  if (projection && projection.zeroDate && projection.perDay > 0) {
    const last = pts[pts.length - 1];
    projPts = [
      { x: last.x, y: last.y, date: last.date },
      { x: toDays(projection.zeroDate), y: 0, date: projection.zeroDate }
    ];
  }

  const allX = pts.concat(projPts).map((p) => p.x);
  const allY = pts.concat(projPts).map((p) => p.y);
  const minX = Math.min(...allX);
  const maxX = Math.max(...allX);
  const dataMax = Math.max(...allY, 1);
  // Zoomed, the axis fits the line (with a little air) instead of running down
  // to $0, which is what makes a few weeks of paydown visible. Not the default:
  // a chart that doesn't start at zero should be asked for.
  let minY = 0;
  let maxY = dataMax;
  // With a big step in the line, the axis fits the longer side of it and the
  // other side is drawn on the edge (hollow, with its real figure), so one new
  // debt doesn't shrink everything before it.
  let shift = null;
  if (opts.zoom) {
    shift = projPts.length ? null : detectLevelShift(pts.map((p) => p.y));
    const core = shift ? (shift.coreBefore ? pts.slice(0, shift.index) : pts.slice(shift.index)).map((p) => p.y) : allY;
    const coreHi = Math.max(...core);
    const lo = Math.min(...core);
    const pad = (coreHi - lo) * 0.12 || coreHi * 0.1 || 1;
    minY = Math.max(0, lo - pad);
    maxY = coreHi + pad;
  }
  const isClipped = (p) => !!shift && (p.y > maxY || p.y < minY);

  const spanX = maxX - minX || 1;
  const sx = (x) => PAD.left + ((x - minX) / spanX) * plotW;
  const sy = (y) => PAD.top + plotH - ((Math.min(Math.max(y, minY), maxY) - minY) / (maxY - minY || 1)) * plotH;

  const line = (arr) => arr.map((p, i) => `${i === 0 ? "M" : "L"} ${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(" ");

  // y gridlines at 0 / 50% / 100%
  const yTicks = [minY, (minY + maxY) / 2, maxY];
  const grid = yTicks
    .map(
      (v) =>
        `<line x1="${PAD.left}" y1="${sy(v).toFixed(1)}" x2="${W - PAD.right}" y2="${sy(v).toFixed(1)}" stroke="var(--background-modifier-border)" stroke-width="1"/>` +
        `<text x="${PAD.left - 8}" y="${(sy(v) + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--text-muted)">$${Math.round(v).toLocaleString()}</text>`
    )
    .join("");

  const fmtDate = opts.xLabel || ((d) => d.slice(5)); // MM-DD
  const xLabels =
    `<text x="${PAD.left}" y="${H - 10}" font-size="10" fill="var(--text-muted)">${fmtDate(history[0].date)}</text>` +
    (projPts.length
      ? `<text x="${W - PAD.right}" y="${H - 10}" text-anchor="end" font-size="10" fill="var(--text-muted)">${fmtDate(projPts[1].date)} (proj.)</text>`
      : `<text x="${W - PAD.right}" y="${H - 10}" text-anchor="end" font-size="10" fill="var(--text-muted)">${fmtDate(history[history.length - 1].date)}</text>`);

  const projPath = projPts.length
    ? `<path d="${line(projPts)}" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-dasharray="5 4" opacity="0.8"/>`
    : "";

  const solid =
    pts.length > 1
      ? `<path d="${line(pts)}" fill="none" stroke="var(--text-accent, #7b6cd9)" stroke-width="2.5" stroke-linejoin="round"/>`
      : "";

  // Each point carries its own date and exact value for the hover layer
  // (enableChartHover). The projected payoff gets an unpainted marker so the
  // crosshair can land on it too.
  const dots = pts
    .map(
      (p) =>
        `<circle class="budget-chart-pt${isClipped(p) ? " budget-chart-pt-off" : ""}" cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="3" ` +
        (isClipped(p) ? `fill="var(--background-primary)" stroke="var(--text-accent, #7b6cd9)" stroke-width="2"` : `fill="var(--text-accent, #7b6cd9)"`) +
        ` data-date="${p.date}" data-value="${p.y.toFixed(2)}"` +
        (opts.pointLabel ? ` data-label="${escapeAttr(opts.pointLabel(p.date))}"` : "") +
        "/>"
    )
    .join("");
  // The off-scale side says where it really is, once: the latest such point.
  const off = pts.filter(isClipped);
  const offNote = off.length
    ? (() => {
        const p = off[off.length - 1];
        const up = p.y > maxY;
        const x = Math.min(Math.max(sx(p.x) - 8, PAD.left + 40), W - PAD.right);
        const y = up ? PAD.top + 14 : PAD.top + plotH - 8;
        return `<text class="budget-chart-off" x="${x.toFixed(1)}" y="${y}" text-anchor="end" font-size="10" fill="var(--text-muted)">${up ? "\u2191" : "\u2193"} $${Math.round(p.y).toLocaleString()}</text>`;
      })()
    : "";
  const projMark = projPts.length
    ? `<circle class="budget-chart-pt" cx="${sx(projPts[1].x).toFixed(1)}" cy="${sy(0).toFixed(1)}" r="0" data-date="${projPts[1].date}" data-value="0.00" data-projected="1"/>`
    : "";

  // Drawn last so it sits over everything and takes the pointer; padded a little
  // past the plot so the first and last points are easy to reach.
  const focusLayer =
    `<g class="budget-chart-focus" visibility="hidden" pointer-events="none">` +
    `<line class="budget-chart-guide" x1="0" x2="0" y1="${PAD.top}" y2="${(PAD.top + plotH).toFixed(1)}" stroke="var(--text-faint, var(--text-muted))" stroke-width="1"/>` +
    `<circle class="budget-chart-ring" cx="0" cy="0" r="5.5" fill="var(--background-primary)" stroke="var(--text-accent, #7b6cd9)" stroke-width="2.5"/>` +
    `</g>`;
  const hit = `<rect class="budget-chart-hit" x="${PAD.left - 10}" y="${PAD.top}" width="${plotW + 20}" height="${plotH}" fill="transparent" pointer-events="all"/>`;

  const first = pts[0];
  const last = pts[pts.length - 1];
  const label =
    (opts.ariaLabel
      ? opts.ariaLabel(first, last)
      : `Total debt, ${first.date} to ${last.date}: $${first.y.toFixed(2)} to $${last.y.toFixed(2)}.`) +
    " Use the arrow keys to read each point.";

  return (
    `<svg class="budget-debt-chart${opts.cls ? " " + opts.cls : ""}" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet" tabindex="0" role="img" aria-label="${label}">` +
    `${grid}${projPath}${solid}${dots}${offNote}${projMark}${xLabels}${focusLayer}${hit}</svg>`
  );
}

function escapeAttr(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// The Portfolio tab's value over time: the debt chart's line, crosshair and
// readout, with each point at the end of its month — the value is each
// account's latest statement as of then — and read out as the month.
function buildPortfolioChart(history) {
  if (!history || !history.length) return null;
  const monthEnd = (mk) => {
    const [y, m] = mk.split("-").map(Number);
    return toLocalISO(new Date(y, m, 0));
  };
  const short = (iso) => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${months[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
  };
  return buildDebtChart(
    history.map((p) => ({ date: monthEnd(p.month), total_debt: p.value })),
    null,
    {
      cls: "budget-pf-chart",
      xLabel: short,
      pointLabel: (d) => `End of ${monthLabel(d.slice(0, 7))}`,
      ariaLabel: (first, last) =>
        `Combined investment value, ${monthLabel(first.date.slice(0, 7))} to ${monthLabel(last.date.slice(0, 7))}: ` +
        `$${first.y.toFixed(2)} to $${last.y.toFixed(2)}.`
    }
  );
}

// "$4,213.07" — the full figure, to the cent. The axis rounds; this is the one
// place a reader goes for the exact number.
function formatChartMoney(value) {
  return `$${formatMoneyInput(Number(value) || 0)}`;
}

// The point closest to x, ties to the earlier one.
function nearestIndexByX(points, x) {
  let best = -1;
  let bestDist = Infinity;
  (points || []).forEach((p, i) => {
    const d = Math.abs(p.x - x);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}

// Crosshair and readout for the debt chart. Hover anywhere over the plot and it
// snaps to the nearest date; nobody should have to land a cursor on a 6px dot
// and wait for the browser's own tooltip to read a number. A tap or drag works
// the same on touch, and the chart takes keyboard focus — arrow keys step
// through the points, Home/End jump to the ends, Escape clears.
//
// Standard DOM only, no Obsidian helpers, so it runs unchanged in a plain
// browser. Returns null when there's nothing to attach to.
function enableChartHover(wrap) {
  const svg = wrap && typeof wrap.querySelector === "function" ? wrap.querySelector("svg") : null;
  if (!svg) return null;
  const focus = svg.querySelector(".budget-chart-focus");
  const guide = svg.querySelector(".budget-chart-guide");
  const ring = svg.querySelector(".budget-chart-ring");
  const hit = svg.querySelector(".budget-chart-hit");
  const marks = Array.from(svg.querySelectorAll(".budget-chart-pt"));
  if (!focus || !guide || !ring || !hit || marks.length === 0) return null;

  const pts = marks.map((m) => ({
    x: Number(m.getAttribute("cx")),
    y: Number(m.getAttribute("cy")),
    date: m.getAttribute("data-date"),
    label: m.getAttribute("data-label"),
    value: Number(m.getAttribute("data-value")),
    projected: m.getAttribute("data-projected") === "1"
  }));
  const lastActual = pts.reduce((k, p, i) => (p.projected ? k : i), 0);

  const doc = wrap.ownerDocument;
  const tip = doc.createElement("div");
  tip.className = "budget-chart-tip";
  tip.setAttribute("aria-live", "polite");
  const valueEl = doc.createElement("div");
  valueEl.className = "budget-chart-tip-value";
  const dateEl = doc.createElement("div");
  dateEl.className = "budget-chart-tip-date";
  tip.appendChild(valueEl);
  tip.appendChild(dateEl);
  tip.hidden = true;
  wrap.appendChild(tip);

  const toScreen = (x, y, inverse) => {
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const p = svg.createSVGPoint();
    p.x = x;
    p.y = y;
    return p.matrixTransform(inverse ? ctm.inverse() : ctm);
  };

  let current = -1;
  const show = (i) => {
    if (i < 0 || i >= pts.length) return;
    current = i;
    const p = pts[i];
    guide.setAttribute("x1", p.x);
    guide.setAttribute("x2", p.x);
    ring.setAttribute("cx", p.x);
    ring.setAttribute("cy", p.y);
    focus.setAttribute("visibility", "visible");

    valueEl.textContent = formatChartMoney(p.value);
    dateEl.textContent = p.projected
      ? `Projected payoff \u00b7 ${formatChartDate(p.date)}`
      : p.label || formatChartDate(p.date);
    tip.hidden = false;

    // Centred over the point and kept inside the card; drops below the point
    // when there's no room above it.
    const at = toScreen(p.x, p.y, false);
    if (!at) return;
    const box = wrap.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const left = Math.min(Math.max(at.x - box.left - w / 2, 0), Math.max(wrap.clientWidth - w, 0));
    let top = at.y - box.top - h - 12;
    if (top < 0) top = at.y - box.top + 14;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  };
  const hide = () => {
    current = -1;
    focus.setAttribute("visibility", "hidden");
    tip.hidden = true;
  };
  const track = (e) => {
    const v = toScreen(e.clientX, e.clientY, true);
    if (v) show(nearestIndexByX(pts, v.x));
  };

  hit.addEventListener("pointermove", track);
  hit.addEventListener("pointerdown", track);
  // A finger lifting off counts as leaving; on touch the readout stays until a
  // tap somewhere else, or it would vanish the instant it appeared.
  hit.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "touch") hide();
  });
  const outside = (e) => {
    if (!wrap.isConnected) {
      doc.removeEventListener("pointerdown", outside, true);
      return;
    }
    if (!wrap.contains(e.target)) hide();
  };
  doc.addEventListener("pointerdown", outside, true);

  svg.addEventListener("focus", () => show(current >= 0 ? current : lastActual));
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", (e) => {
    const from = current >= 0 ? current : lastActual;
    let next = null;
    if (e.key === "ArrowLeft") next = Math.max(0, from - 1);
    else if (e.key === "ArrowRight") next = Math.min(pts.length - 1, from + 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = pts.length - 1;
    else if (e.key === "Escape") {
      hide();
      return;
    }
    if (next == null) return;
    e.preventDefault();
    show(next);
  });

  return { show, hide, points: pts };
}

// Obsidian's plugin rules forbid assigning innerHTML. The charts are built as
// SVG strings, so parse them as SVG and attach the result instead.
function setSvgContent(host, svgMarkup) {
  if (!svgMarkup) return;
  const markup = /^\s*<svg\b[^>]*\bxmlns=/.test(svgMarkup)
    ? svgMarkup
    : String(svgMarkup).replace(/^\s*<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"');
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  if (doc.getElementsByTagName("parsererror").length) return;
  host.appendChild(document.importNode(doc.documentElement, true));
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

//
// Optional bank sync through SimpleFIN Bridge. Accounts that aren't linked keep
// using Import CSV; nothing here runs unless the user connects and presses Sync.
//
// The protocol, briefly: a setup token is a base64-encoded claim URL. POSTing to
// it once returns an access URL with Basic-auth credentials in it; the token is
// spent. GET {access}/accounts then returns accounts, balances and transactions.
// The Bridge expects about 24 requests a day and disables access for going well
// past that. It now recommends asking for no more than 45 days at a time, and
// warns (and says it may later refuse) when asked for more.

// Obsidian's secret-storage id rules: lowercase alphanumeric and dashes.
const SIMPLEFIN_SECRET_ID = "budget-tracker-simplefin-access";

// 43 rather than 45: the Bridge measures the span itself, from the start date
// the request gives (the earlier of local and UTC midnight, which west of UTC
// is up to a day before local midnight) to the moment it arrives. 43 stays
// inside 45 at any hour in any timezone.
const SIMPLEFIN_MAX_DAYS = 43;

// The Bridge's own advice: overlap each fetch by about five days so nothing
// posting late falls between two syncs. De-duplication absorbs the overlap.
const SIMPLEFIN_OVERLAP_DAYS = 5;

// Stops short of the Bridge's ~24/day, where tokens start getting disabled.
const SIMPLEFIN_DAILY_LIMIT = 20;

// How long after a purchase it can post. Only used when SimpleFIN gives the
// posting date alone, to recognise the same purchase in a CSV dated the day it
// was made.
const SIMPLEFIN_POSTING_LAG_DAYS = 7;

// A request that hasn't answered by then is given up on, so a hung connection
// can't leave Sync stuck.
const SIMPLEFIN_TIMEOUT_MS = 60000;

// The Bridge's advice about the request itself ("Requested date range exceeds
// recommended range…"), not a problem with any account's data. It mustn't
// hold accounts back from counting as imported: it names no account, so it
// read as covering all of them, no account's import date ever moved, and every
// sync asked for the full window again — which is what set the warning off.
const SIMPLEFIN_ADVISORY = /recommended range|may be capped/i;

// A bank connection SimpleFIN can't sign in to any more.
const SIMPLEFIN_AUTH = /auth(entication)? required|may need attention|re-?authenticat|credentials|sign(ed)? ?in|log(ged)? ?in|password|\bmfa\b|verification code/i;

// The sync notice's problem lines, one per bank rather than one per account.
// A connection SimpleFIN has lost its sign-in to says to sign in again at the
// Bridge, with how old its balances now are; one that's simply behind says
// how far. Returns the lines, and which errors they've explained (those stay
// out of the details list).
function simplefinConnectionProblems(errors, linkedPairs, todayStr = todayLocal()) {
  const fmt = (d) => formatChartDate(d).replace(`, ${todayStr.slice(0, 4)}`, "");
  const orgOf = (sf, local) => (sf && sf.org) || (local && (local.institution || local.id)) || "A bank";
  const stale = (pair) => !!(pair.sf && pair.sf.balanceDate && daysBetween(pair.sf.balanceDate, todayStr) > SIMPLEFIN_STALE_BALANCE_DAYS);
  const norm = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const explained = new Set();
  const covered = new Set();
  const signIn = new Map(); // bank name → oldest balance date among its accounts
  (errors || []).forEach((e) => {
    if (SIMPLEFIN_ADVISORY.test(e.message)) {
      explained.add(e);
      return;
    }
    if (!SIMPLEFIN_AUTH.test(e.message)) return;
    const named = /connection to (.+?) (?:may|needs|requires|has|is)\b/i.exec(e.message);
    const name = named ? named[1].trim() : null;
    // The accounts it's about: by connection, by account, or by the bank it names.
    const pairs = linkedPairs.filter(({ sf, local }) => {
      if (!sf) return false;
      if (e.connId || e.accountId) return (e.connId && sf.connId === e.connId) || (e.accountId && sf.id === e.accountId);
      if (!name) return false;
      const n = norm(name);
      return [sf.org, sf.name, local && local.institution, local && local.id].some((x) => norm(x) && (norm(x) === n || norm(x).includes(n) || n.includes(norm(x))));
    });
    const org = name || (pairs[0] ? orgOf(pairs[0].sf, pairs[0].local) : "A bank connection");
    const dates = pairs.filter(stale).map((pr) => pr.sf.balanceDate).sort();
    const prev = signIn.has(org) ? signIn.get(org) : undefined;
    signIn.set(org, [prev, dates[0]].filter(Boolean).sort()[0] || null);
    pairs.forEach((pr) => covered.add(pr));
    explained.add(e);
  });
  const lines = [...signIn].map(([org, date]) => `${org} needs you to sign in again at SimpleFIN Bridge.` + (date ? ` Its balances are from ${fmt(date)}.` : ""));
  const behind = new Map();
  linkedPairs.forEach((pr) => {
    if (covered.has(pr) || !stale(pr)) return;
    const org = orgOf(pr.sf, pr.local);
    if (!behind.has(org) || pr.sf.balanceDate < behind.get(org)) behind.set(org, pr.sf.balanceDate);
  });
  behind.forEach((date, org) => lines.push(`${org}: SimpleFIN has nothing newer than ${fmt(date)} yet.`));
  return { lines, explained };
}

function withSimpleFINTimeout(promise, ms = SIMPLEFIN_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new SimpleFINError("timeout", "SimpleFIN didn’t answer in time. Try again in a few minutes.")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

class SimpleFINError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

// The access URL carries a username and password. Anything that might end up in
// a notice or the console goes through this first.
function redactSimpleFIN(text) {
  return String(text == null ? "" : text)
    .replace(/(https?:\/\/)[^\s/@]+@/gi, "$1[redacted]@")
    .replace(/Basic\s+[A-Za-z0-9+/=]+/g, "Basic [redacted]");
}

// Splits an access URL into the endpoint and an Authorization header. Browsers
// refuse URLs with credentials in them, so they travel as a header instead.
// Returns null for anything that isn't an https URL with credentials.
function parseSimpleFINAccessUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || "").trim());
  } catch (e) {
    return null;
  }
  if (u.protocol !== "https:" || !u.username) return null;
  let auth;
  try {
    auth = btoa(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`);
  } catch (e) {
    return null;
  }
  u.username = "";
  u.password = "";
  return { base: u.toString().replace(/\/+$/, ""), authHeader: `Basic ${auth}` };
}

// A setup token or access URL pasted where an account id belongs. Either is a
// credential, and the account id is saved in the vault.
function looksLikeSimpleFINCredential(value) {
  const v = String(value || "").trim();
  if (!v) return false;
  if (/:\/\/|@/.test(v)) return true;
  try {
    return /^https?:\/\//i.test(atob(v.replace(/\s+/g, "")));
  } catch (e) {
    return false;
  }
}

// Accepts either what SimpleFIN Bridge hands out (a setup token) or an access
// URL someone already has. A setup token is claimed here — once; SimpleFIN
// won't honour it a second time — and the access URL comes back.
async function claimSimpleFINToken(input, { request = requestUrl, timeoutMs = SIMPLEFIN_TIMEOUT_MS } = {}) {
  const value = String(input || "").trim();
  if (!value) throw new SimpleFINError("input", "Paste a SimpleFIN setup token first.");
  if (parseSimpleFINAccessUrl(value)) return value;

  let claimUrl;
  try {
    claimUrl = atob(value.replace(/\s+/g, ""));
  } catch (e) {
    throw new SimpleFINError("input", "That doesn’t look like a SimpleFIN setup token.");
  }
  let parsed;
  try {
    parsed = new URL(claimUrl);
  } catch (e) {
    throw new SimpleFINError("input", "That doesn’t look like a SimpleFIN setup token.");
  }
  if (parsed.protocol !== "https:") throw new SimpleFINError("input", "That doesn’t look like a SimpleFIN setup token.");

  let res;
  try {
    res = await withSimpleFINTimeout(request({ url: claimUrl, method: "POST", throw: false }), timeoutMs);
  } catch (e) {
    if (e instanceof SimpleFINError) throw e;
    throw new SimpleFINError("network", "Couldn’t reach SimpleFIN — check your connection and try again.");
  }
  if (res.status === 403) {
    throw new SimpleFINError(
      "claimed",
      "That setup token has already been used, or has expired. Create a new one in SimpleFIN Bridge."
    );
  }
  if (res.status < 200 || res.status >= 300) {
    throw new SimpleFINError("http", `SimpleFIN couldn’t connect (HTTP ${res.status}).`);
  }
  const access = String(res.text || "").trim();
  if (!parseSimpleFINAccessUrl(access)) {
    throw new SimpleFINError("payload", "SimpleFIN answered, but not with a connection this plugin can use.");
  }
  return access;
}

// Calendar date for a SimpleFIN timestamp (seconds since the epoch). Banks that
// only know the day send it as midnight UTC; read in local time west of UTC
// that would land the day before, so exact midnight UTC is taken as a date.
function simplefinDate(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n % 86400 === 0) return new Date(n * 1000).toISOString().slice(0, 10);
  return toLocalISO(new Date(n * 1000));
}

function simplefinStamp(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return null;
  const d = new Date(n * 1000);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

// The start of a day, as a timestamp: whichever of local and UTC midnight comes
// first, so a posting stamped either way on the first day is included.
function simplefinEpoch(dateStr) {
  const local = new Date(`${dateStr}T00:00:00`).getTime();
  const utc = Date.parse(`${dateStr}T00:00:00Z`);
  return Math.floor(Math.min(local, utc) / 1000);
}

// One shape out of either protocol version. v2 lists errors as objects in
// `errlist` and institutions as `connections`; v1 sent `errors` as plain strings
// and an `org` on each account. Asking for v2 doesn't guarantee getting it.
function normalizeSimpleFINPayload(json) {
  if (!json || typeof json !== "object" || !Array.isArray(json.accounts)) {
    throw new SimpleFINError("payload", "SimpleFIN sent back something that isn’t account data.");
  }
  const num = (v) => {
    const n = Number(v);
    return v === "" || v == null || !Number.isFinite(n) ? null : n;
  };
  const errors = [];
  const pushError = (e) => {
    if (typeof e === "string" && e.trim()) errors.push({ message: e.trim(), accountId: null, connId: null, code: null });
    else if (e && typeof e.msg === "string") {
      errors.push({
        message: e.msg.trim(),
        accountId: e.account_id != null ? String(e.account_id) : null,
        connId: e.conn_id != null ? String(e.conn_id) : null,
        code: e.code || null
      });
    }
  };
  (Array.isArray(json.errlist) ? json.errlist : []).forEach(pushError);
  (Array.isArray(json.errors) ? json.errors : []).forEach(pushError);

  const connections = new Map(
    (Array.isArray(json.connections) ? json.connections : []).filter((c) => c && c.conn_id).map((c) => [c.conn_id, c])
  );
  const accounts = [];
  const counts = new Map();
  json.accounts.forEach((a) => {
    if (!a || a.id == null) return;
    const id = String(a.id);
    counts.set(id, (counts.get(id) || 0) + 1);
    const conn = connections.get(a.conn_id);
    accounts.push({
      id,
      name: String(a.name || id),
      org: String((conn && conn.name) || (a.org && (a.org.name || a.org.domain)) || ""),
      connId: a.conn_id != null ? String(a.conn_id) : null,
      currency: String(a.currency || "USD").toUpperCase(),
      balance: num(a.balance),
      balanceDate: simplefinDate(a["balance-date"]),
      // The moment the bank's figure is from, to order it against a typed one.
      balanceAt: simplefinStamp(a["balance-date"]),
      transactions: Array.isArray(a.transactions) ? a.transactions : []
    });
  });
  // Account ids are only unique within a connection. Two connections using the
  // same one means a link can't say which is meant, so neither is used.
  const ambiguous = [...counts.entries()].filter(([, n]) => n > 1).map(([id]) => id);
  return { accounts, errors, ambiguous };
}

// GET /accounts through Obsidian's requestUrl, which runs outside the browser
// sandbox and so isn't subject to CORS. `request` is injectable for tests.
async function fetchSimpleFINData(
  accessUrl,
  { startDate = null, balancesOnly = false, request = requestUrl, timeoutMs = SIMPLEFIN_TIMEOUT_MS } = {}
) {
  const parsed = parseSimpleFINAccessUrl(accessUrl);
  if (!parsed) throw new SimpleFINError("auth", "The saved SimpleFIN connection is unreadable. Reconnect in Settings.");

  const params = new URLSearchParams();
  params.set("version", "2");
  // Always bounded: leaving start-date off asks for everything and is the
  // quickest way to burn through the day's allowance.
  if (startDate) params.set("start-date", String(simplefinEpoch(startDate)));
  if (balancesOnly) params.set("balances-only", "1");

  let res;
  try {
    res = await withSimpleFINTimeout(
      request({
        url: `${parsed.base}/accounts?${params.toString()}`,
        method: "GET",
        headers: { Authorization: parsed.authHeader, Accept: "application/json" },
        throw: false
      }),
      timeoutMs
    );
  } catch (e) {
    if (e instanceof SimpleFINError) throw e;
    throw new SimpleFINError("network", "Couldn’t reach SimpleFIN — check your connection and try again.");
  }
  if (res.status === 403) {
    throw new SimpleFINError(
      "auth",
      "SimpleFIN turned the connection down — access may have been revoked. Reconnect in Settings with a new setup token."
    );
  }
  if (res.status === 402) throw new SimpleFINError("payment", "SimpleFIN says the Bridge subscription needs attention.");
  if (res.status < 200 || res.status >= 300) {
    throw new SimpleFINError("http", `SimpleFIN returned an error (HTTP ${res.status}).`);
  }
  let json;
  try {
    json = typeof res.json === "object" && res.json ? res.json : JSON.parse(res.text);
  } catch (e) {
    throw new SimpleFINError("payload", "SimpleFIN sent back something that isn’t account data.");
  }
  return normalizeSimpleFINPayload(json);
}

// Where the next fetch should start: five days before the least-recently
// imported linked account, never further back than the Bridge allows. An
// account never imported at all gets the full SIMPLEFIN_MAX_DAYS.
function simplefinStartDate(linkedAccounts, todayStr) {
  const floor = addDays(todayStr, -SIMPLEFIN_MAX_DAYS);
  const earliest = (linkedAccounts || [])
    .map((a) => (a.last_imported_through ? addDays(a.last_imported_through, -SIMPLEFIN_OVERLAP_DAYS) : floor))
    .reduce((m, d) => (d < m ? d : m), todayStr);
  return earliest < floor ? floor : earliest;
}

// SimpleFIN transactions in the plugin's own shape. Each keeps the SimpleFIN
// account and transaction ids it came with: transaction ids are only unique
// within an account, so the pair is the identity checked on every later sync.
// It also keeps the posting date, which recognising the same purchase in a CSV
// needs whenever the bank's CSV dates by posting rather than by purchase.
function simplefinToLocalTransactions(sfAccount, localAccount) {
  const out = [];
  let pending = 0;
  let zero = 0;
  let invalid = 0;
  (sfAccount.transactions || []).forEach((t) => {
    if (!t || typeof t !== "object") return;
    // Not requested, and skipped if sent anyway: a pending charge can post under
    // a new id or never post at all, and either way would be counted twice. The
    // protocol lets a pending one arrive as `posted: 0` without the flag.
    if (t.pending || !(Number(t.posted) > 0)) {
      pending++;
      return;
    }
    let amount = Number(String(t.amount == null ? "" : t.amount).replace(/[,$\s]/g, ""));
    const posted = simplefinDate(t.posted);
    if (t.id == null || String(t.amount == null ? "" : t.amount).trim() === "" || !Number.isFinite(amount) || !posted) {
      invalid++;
      return;
    }
    amount = round2(amount);
    if (amount === 0) {
      zero++;
      return;
    }
    // SimpleFIN defines the sign itself — positive is money in — which is this
    // plugin's convention too. The account's "exports purchases as positive"
    // setting is deliberately NOT applied: it describes the bank's CSV files, not
    // this feed. An Amex account needs it on for its CSVs, and would have every
    // purchase read as income if it were applied here.
    out.push({
      id: genId("tx"),
      date: simplefinDate(t.transacted_at) || posted,
      merchant_raw: String(t.description || t.payee || "").trim(),
      amount,
      account_id: localAccount.id,
      resolved_category: null,
      override_label: null,
      simplefin_account: sfAccount.id,
      simplefin_id: String(t.id),
      simplefin_posted: posted
    });
  });
  return { transactions: out, pending, zero, invalid };
}

// The dates a synced row could be recognised by in a CSV. A CSV carries one
// date — the purchase or the posting, depending on the bank. A synced row knows
// its posting date and usually its purchase date; when the two are the same
// day, the purchase date may simply not have been sent.
function simplefinRowDates(row) {
  const posted = row.simplefin_posted || row.date;
  const bought = row.date && row.date !== posted ? row.date : null;
  return { bought, posted };
}

// How many days apart a CSV date and a synced row are, or null when they can't
// be one transaction: within three days of either of its dates, or — when only
// the posting date is known — up to a week before it (a purchase can take that
// long to post) and three days after.
function csvToSyncedGap(csvDate, syncedRow) {
  if (!csvDate) return null;
  const { bought, posted } = simplefinRowDates(syncedRow);
  if (!posted) return null;
  if (bought) {
    const g = Math.min(Math.abs(daysBetween(csvDate, bought)), Math.abs(daysBetween(csvDate, posted)));
    return g <= 3 ? g : null;
  }
  const before = daysBetween(csvDate, posted); // > 0: the CSV date is earlier
  return before < -3 || before > SIMPLEFIN_POSTING_LAG_DAYS ? null : Math.abs(before);
}

// Pairs incoming transactions with the same transactions already in the ledger
// from the other source — SimpleFIN against CSV, or CSV against SimpleFIN.
// Neither side carries the other's id, so the id check can't see these.
//
// A pair needs the same account, the same amount to the cent, and compatible
// dates (`gapOf`, null when they can't match). Descriptions come from different
// sources and are compared loosely. Pairing is one to one and settled across
// the whole batch at once, best pairs first — a shared merchant word, then the
// closest dates — so two same-price purchases on neighbouring days each find
// their own row whatever order either side lists them.
function pairAcrossSources(existing, incoming, gapOf) {
  const words = incoming.map((tx) => merchantWords(tx && tx.merchant_raw));
  const options = [];
  incoming.forEach((tx, k) => {
    if (!tx || !tx.date || !tx.account_id || !Number.isFinite(tx.amount)) return;
    existing.forEach((t, i) => {
      if (!t || t.pending || !t.date) return;
      // A row you typed in is only ever suggested as a match, never claimed.
      if (t.manual) return;
      if (t.account_id !== tx.account_id || t.amount !== tx.amount) return;
      const gap = gapOf(t, tx);
      if (gap == null) return;
      const shared = [...merchantWords(t.merchant_raw)].some((w) => words[k].has(w));
      options.push({ k, i, shared, gap });
    });
  });
  options.sort((a, b) => b.shared - a.shared || a.gap - b.gap || a.k - b.k || a.i - b.i);

  const taken = new Set();
  const pairs = new Map(); // incoming index -> existing index
  options.forEach(({ k, i }) => {
    if (pairs.has(k) || taken.has(i)) return;
    pairs.set(k, i);
    taken.add(i);
  });
  return pairs;
}

// SimpleFIN rows against what's already in the ledger.
//
// A row this same SimpleFIN account already sent is a different transaction —
// the id check said so. One stamped by another SimpleFIN account is from before
// a relink (a bank connection re-added in SimpleFIN comes back with new ids) and
// pairs like a CSV row.
//
// The window: the batch holds what posted since `windowStart`, so a ledger row
// dated inside it has its twin in the batch. A row dated before it usually
// doesn't — its twin posted earlier and wasn't asked for — so it only pairs with
// a transaction that could have been bought before the window too.
function matchSimpleFINToLedger(existing, incoming, windowStart) {
  return pairAcrossSources(existing, incoming, (t, tx) => {
    if (t.simplefin_id && t.simplefin_account === tx.simplefin_account) return null;
    if (windowStart && t.date < windowStart) {
      const { bought, posted } = simplefinRowDates(tx);
      const earliest = bought || addDays(posted, -SIMPLEFIN_POSTING_LAG_DAYS);
      if (earliest >= windowStart) return null;
    }
    return csvToSyncedGap(t.date, tx);
  });
}

// CSV rows against transactions SimpleFIN already brought in — an account that
// was synced, unlinked, and is now getting a CSV. Those CSV rows are skipped.
// Only synced rows dated within the CSV's own span are considered: a history
// file ending the day before syncing began must not lose its last rows to the
// first synced ones.
function matchCSVToSimpleFIN(existing, incoming) {
  const span = new Map(); // account -> [first, last] date in the CSV
  (incoming || []).forEach((tx) => {
    if (!tx || !tx.date || !tx.account_id) return;
    const r = span.get(tx.account_id);
    if (!r) span.set(tx.account_id, [tx.date, tx.date]);
    else {
      if (tx.date < r[0]) r[0] = tx.date;
      if (tx.date > r[1]) r[1] = tx.date;
    }
  });
  return pairAcrossSources(existing, incoming, (t, tx) => {
    if (!t.simplefin_id) return null;
    const r = span.get(t.account_id);
    if (!r || t.date < r[0] || t.date > r[1]) return null;
    return csvToSyncedGap(tx.date, t);
  });
}

// Brings SimpleFIN transactions into the ledger without ever counting one twice:
//   1. an id already in the ledger (for that SimpleFIN account) is skipped;
//   2. the same transaction already imported from CSV is claimed — stamped with
//      its SimpleFIN id so the next sync recognises it by id — rather than added;
//   3. everything else goes through the CSV importer's reconciliation for one
//      job only — settling a bank hold imported earlier into its posted form —
//      and is otherwise added. Matching fields are not treated as a duplicate
//      here; the id already answered that.
// Claimed rows keep their own id, date, description and labels, so every payment
// link and override pointing at them keeps working.
function mergeSimpleFINTransactions(existing, incoming, windowStart = null) {
  const ledger = (existing || []).map((t) => Object.assign({}, t));
  const key = (acct, id) => `${acct}::${id}`;
  const known = new Set(
    ledger.filter((t) => t && t.simplefin_id && t.simplefin_account).map((t) => key(t.simplefin_account, t.simplefin_id))
  );

  let duplicates = 0;
  const fresh = [];
  (incoming || []).forEach((tx) => {
    const k = key(tx.simplefin_account, tx.simplefin_id);
    if (known.has(k)) {
      duplicates++;
      return;
    }
    known.add(k); // a batch repeating an id counts once
    fresh.push(tx);
  });

  const pairs = matchSimpleFINToLedger(ledger, fresh, windowStart);
  pairs.forEach((i, k) => {
    ledger[i].simplefin_account = fresh[k].simplefin_account;
    ledger[i].simplefin_id = fresh[k].simplefin_id;
    if (fresh[k].simplefin_posted) ledger[i].simplefin_posted = fresh[k].simplefin_posted;
  });
  const rest = fresh.filter((_, k) => !pairs.has(k));

  const r = reconcileImport(ledger, rest, { holdsOnly: true });
  return {
    merged: r.merged,
    added: r.added,
    claimed: pairs.size,
    settled: r.updated,
    duplicates: duplicates + r.skipped,
    unresolved: r.unresolved,
    issues: r.issues || []
  };
}

// The balance to store for a linked account. Banks sign card balances through
// SimpleFIN both ways — some report what's owed as negative, some as positive —
// so a card takes the size of the figure. The one case that reads wrong is a
// card that has been overpaid into credit, which is rare and small.
function simplefinLocalBalance(localAccount, sfAccount) {
  if (!sfAccount || sfAccount.balance == null) return null;
  return localAccount.type === "credit_card" ? round2(Math.abs(sfAccount.balance)) : round2(sfAccount.balance);
}

// What a sync does to loans linked to a SimpleFIN account: each takes the
// lender's balance (its size — lenders report what's owed either sign) as its
// new anchor, dated and timed by the lender. A balance typed after the lender's
// figure is newer and is kept, as for an account. `now` caps a lender's time
// that's ahead of this clock.
function simplefinLoanUpdates(loans, byId, now = new Date().toISOString(), { ambiguous = [] } = {}) {
  const out = { updates: [], kept: [], missing: [], refused: [] };
  (loans || []).forEach((loan) => {
    if (!isLoan(loan) || !loan.simplefin_id) return;
    // The same checks a linked account gets: an id two connections share
    // can't say which is meant, and a balance in another currency isn't dollars.
    if (ambiguous.includes(loan.simplefin_id)) {
      out.refused.push({ loan, why: "two SimpleFIN connections use the same account id, so its balance can't be followed" });
      return;
    }
    const sf = byId.get(loan.simplefin_id);
    if (!sf) {
      out.missing.push(loan);
      return;
    }
    if (sf.currency && sf.currency !== "USD") {
      out.refused.push({ loan, why: `SimpleFIN reports it in ${sf.currency}, and this plugin budgets in dollars` });
      return;
    }
    if (sf.balance == null || !Number.isFinite(Number(sf.balance))) return;
    const at = sf.balanceAt ? (sf.balanceAt < now ? sf.balanceAt : now) : now;
    const a = loan.balance_anchor || {};
    if (a.source && a.source !== "simplefin" && a.at && a.at > at) {
      out.kept.push(loan);
      return;
    }
    out.updates.push({ id: loan.id, amount: round2(Math.abs(Number(sf.balance))), date: sf.balanceDate || toLocalISO(new Date(at)), at, was: loanState(loan).balance });
  });
  return out;
}

// "Chase — Freedom Unlimited · $590.46"
function simplefinAccountLabel(a) {
  if (!a) return "";
  const bal = typeof a.balance === "number" ? ` · $${formatMoneyInput(Math.abs(a.balance))}` : "";
  return `${a.org ? `${a.org} — ` : ""}${a.name || a.id}${bal}`;
}

function buildPieSlices(totals) {
  const entries = Object.entries(totals)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, v]) => s + v, 0);
  if (total === 0) return { slices: [], total: 0 };

  const cx = 100, cy = 100, r = 90;
  let angle = -90; // start at 12 o'clock
  const slices = entries.map(([cat, val], i) => {
    const fraction = val / total;
    const startAngle = angle;
    const endAngle = angle + fraction * 360;
    angle = endAngle;
    const large = endAngle - startAngle > 180 ? 1 : 0;
    const rad = (deg) => (Math.PI / 180) * deg;
    const x1 = cx + r * Math.cos(rad(startAngle));
    const y1 = cy + r * Math.sin(rad(startAngle));
    const x2 = cx + r * Math.cos(rad(endAngle));
    const y2 = cy + r * Math.sin(rad(endAngle));
    // A near-full-circle single-category case needs two arcs to render correctly
    const path =
      fraction >= 0.9999
        ? `M ${cx - r} ${cy} A ${r} ${r} 0 1 1 ${cx + r} ${cy} A ${r} ${r} 0 1 1 ${cx - r} ${cy} Z`
        : `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
    return { path, color: PIE_COLORS[i % PIE_COLORS.length], category: cat, amount: val, pct: fraction * 100 };
  });
  return { slices, total };
}

// Open/closed state for the Transactions tab's label inbox. It only sets a class
// and ARIA; the stylesheet does the motion. Uses nothing but the methods
// Obsidian adds to every element (toggleClass, setAttr, setText), so the same
// function runs unchanged in a plain browser under test.
function bindInboxToggle({ inbox, badge, action }, { open = false, onChange = null } = {}) {
  let state = !!open;
  const apply = () => {
    inbox.toggleClass("budget-inbox-open", state);
    badge.setAttr("aria-expanded", state ? "true" : "false");
    if (action) action.setText(state ? "Hide" : "Review");
  };
  apply();
  badge.addEventListener("click", () => {
    state = !state;
    apply();
    if (onChange) onChange(state);
  });
  return { isOpen: () => state };
}

// Where a live message about a field goes: under the field's description, so it
// reads as part of the setting rather than a stray line beside the input.
function fieldNoteHost(setting, input) {
  return (setting && (setting.descEl || setting.settingEl)) || (input && input.parentElement) || null;
}

// One message line under a field, created on first use and reused after, so
// repeated keystrokes update it in place rather than stacking lines.
function fieldNote(host, cls) {
  let el = null;
  return (text, { warn = false } = {}) => {
    if (!host) return;
    if (!text) {
      if (el) {
        el.remove();
        el = null;
      }
      return;
    }
    if (!el) el = host.createDiv({ cls });
    el.setText(text);
    el.toggleClass("budget-field-note-warn", !!warn);
  };
}

// A calendar picker instead of a typed YYYY-MM-DD field. A native date input
// always reports YYYY-MM-DD, or "" when cleared, so validation and storage are
// untouched — only how the date gets chosen changes. `month` gives a YYYY-MM
// month picker instead.
function bindDateInput(text, value, { month = false } = {}) {
  const input = text.inputEl;
  input.type = month ? "month" : "date";
  input.addClass("budget-date-input");
  const raw = String(value == null ? "" : value).trim();
  const clean = month ? raw : normalizeDate(raw) || "";
  const ok = month ? /^\d{4}-\d{2}$/.test(clean) : isISODateString(clean);
  text.setValue(ok ? clean : "");
  return text;
}

// The save-side gate that pairs with bindMoneyInput. It runs the same parser, so
// a field that showed no error can't then be refused at save, and one that did
// can't slip through. Returns the number, or null after saying what's wrong.
// An empty optional field comes back as `fallback`.
function requireMoney(raw, label, opts = {}) {
  const { allowNegative = false, percent = false, optional = false } = opts;
  // Not a destructuring default: `fallback: undefined` is a real request (an
  // unset credit limit), and a default would quietly turn it into 0.
  const fallback = Object.prototype.hasOwnProperty.call(opts, "fallback") ? opts.fallback : 0;
  const r = parseMoneyInput(raw, { allowNegative, percent });
  if (!r.ok) {
    new Notice(`${label}: ${r.message}`);
    return null;
  }
  if (r.empty) {
    if (optional) return fallback;
    new Notice(`Enter the ${label.toLowerCase()}.`);
    return null;
  }
  return r.value;
}

// Live checking for a money field. It deliberately doesn't filter keystrokes —
// rewriting a field under the caret while you type fights you. It checks every
// keystroke, says what's wrong under the field for as long as it's wrong, and
// tidies the number into its canonical form once you leave. The tidied value is
// sent through the field's own change handler so the owner's copy agrees.
//
// Returns the text component for chaining; `text.moneyCheck()` re-runs the check
// for code that writes the field programmatically.
function bindMoneyInput(text, setting, opts = {}) {
  const input = text.inputEl;
  // The iOS decimal pad has no minus key, so fields that may go negative keep
  // the full keyboard.
  if (!opts.allowNegative) input.setAttr("inputmode", "decimal");
  input.setAttr("autocomplete", "off");
  input.setAttr("spellcheck", "false");
  input.addClass("budget-money-input");

  const note = fieldNote(fieldNoteHost(setting, input), "budget-field-note budget-field-error");
  const check = () => {
    const r = parseMoneyInput(input.value, opts);
    note(r.ok ? null : r.message, { warn: true });
    input.toggleClass("budget-input-invalid", !r.ok);
    input.setAttr("aria-invalid", r.ok ? "false" : "true");
    return r;
  };
  input.addEventListener("input", check);
  input.addEventListener("blur", () => {
    const r = check();
    if (!r.ok || r.empty) return;
    const tidy = formatMoneyInput(r.value, opts);
    if (tidy === input.value) return;
    input.value = tidy;
    if (typeof input.dispatchEvent === "function" && typeof Event === "function") {
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  text.moneyCheck = check;
  return text;
}

// The live "what would this pattern catch" line under a merchant-pattern field.
// Returns a refresh function to call with the current pattern.
function bindPatternReach(setting, { transactions, rules, selfIndex = null, sample = null }) {
  const note = fieldNote(fieldNoteHost(setting, null), "budget-field-note budget-match-count");
  return (pattern) => {
    const d = describePatternReach(patternReach(pattern, transactions, rules, selfIndex), sample, pattern);
    note(d.text, { warn: d.warn });
  };
}

// The first-run tour. Plain data so the wording is easy to find and test;
// **double asterisks** mark the names of things you'll see on screen.
const TOUR_PAGES = [
  { title: "Welcome", body: "Budget Tracker works out what you owe before your next paycheck and what's left to spend. This quick tour takes a minute." },
  { title: "How it thinks", body: "Bills, debt payments and savings come first. What's left is yours to spend until payday." },
  { title: "Set up your files", body: "Press **Set up** in settings once. It creates the Budget folder in your vault, where your data stays. If you use Obsidian Sync, turn on **Sync all other types** in Settings → Sync, or your data won't reach your other devices." },
  { title: "Enter your most recent paycheck", body: "Run **Enter paycheck** and give it two dates: when your latest paycheck arrived, and when you expect the next one. From those two dates the plugin works out your pay cadence, and every pay period after that follows it." },
  { title: "Add what you owe", body: "On the Debts tab, add cards, loans and buy-now-pay-later plans. Bills and subscriptions go in Settings." },
  { title: "Bring in transactions", body: "Import a CSV from your bank, or connect SimpleFIN to sync. Then label each merchant yourself and set a rule for it. It's upfront work, but once your transactions are classified, the plugin sorts new ones for you." },
  { title: "Pick your focus", body: "Debt reduction sends spare cash to debt. Savings focus sends it to your goals. Switch any time and everything updates." },
  { title: "You're set", body: "Reopen this tour any time from the command palette: **Budget Tracker: Show tour**." }
];

// Splits "a **b** c" into [text, bold] pieces for building spans without innerHTML.
function tourSegments(text) {
  return String(text).split("**").map((t, i) => ({ text: t, bold: i % 2 === 1 })).filter((p) => p.text);
}

class IntroTourModal extends Modal {
  constructor(app, onClose = () => {}) {
    super(app);
    this.page = 0;
    this.onCloseCb = onClose;
  }
  onOpen() {
    this.modalEl.addClass("budget-tour-modal");
    this.draw();
  }
  draw() {
    const { contentEl } = this;
    contentEl.empty();
    const p = TOUR_PAGES[this.page];
    const last = this.page === TOUR_PAGES.length - 1;
    contentEl.createDiv({ cls: "budget-muted budget-tour-step", text: `${this.page + 1} of ${TOUR_PAGES.length}` });
    contentEl.createEl("h2", { text: p.title });
    const body = contentEl.createEl("p", { cls: "budget-tour-body" });
    tourSegments(p.body).forEach((seg) => (seg.bold ? body.createEl("strong", { text: seg.text }) : body.createSpan({ text: seg.text })));
    const row = contentEl.createDiv({ cls: "budget-tour-btns" });
    if (!last) {
      const skip = row.createEl("button", { text: "Skip tour", cls: "budget-btn" });
      skip.onclick = () => this.close();
    }
    if (this.page > 0) {
      const back = row.createEl("button", { text: "Back", cls: "budget-btn" });
      back.onclick = () => {
        this.page--;
        this.draw();
      };
    }
    const next = row.createEl("button", { text: last ? "Done" : "Next", cls: "budget-btn mod-cta" });
    next.onclick = () => {
      if (last) return this.close();
      this.page++;
      this.draw();
    };
  }
  onClose() {
    this.contentEl.empty();
    this.onCloseCb();
  }
}

// The export dialog. Each row does its job and closes the dialog.
class ExportModal extends Modal {
  constructor(app, actions) {
    super(app);
    this.actions = actions;
    this.kind = EXPORT_KINDS[0].key;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Export" });
    const go = (fn) => () => {
      this.close();
      return fn();
    };
    new Setting(contentEl)
      .setName("Snapshot")
      .setDesc("Where you stand today, in one note and a CSV. Also copied.")
      .addButton((b) => b.setButtonText("Export").setCta().onClick(go(() => this.actions.snapshot())));
    new Setting(contentEl)
      .setName("Full export")
      .setDesc("The snapshot, plus a note for each kind of data.")
      .addButton((b) => b.setButtonText("Export").onClick(go(() => this.actions.full())));
    new Setting(contentEl)
      .setName("One kind of data")
      .addDropdown((dd) => {
        EXPORT_KINDS.forEach((k) => dd.addOption(k.key, k.label));
        dd.setValue(this.kind).onChange((v) => (this.kind = v));
      })
      .addButton((b) => b.setButtonText("Export").onClick(go(() => this.actions.kind(this.kind))));
  }
  onClose() {
    this.contentEl.empty();
  }
}

// Add a transaction by hand.
class ManualTransactionModal extends Modal {
  constructor(app, { accounts, categories, rules }, onSubmit) {
    super(app);
    this.accounts = accounts;
    this.categories = categories;
    this.rules = rules;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Manual Add" });
    const form = { date: todayLocal(), merchant: "", amount: "", direction: "out", account_id: this.accounts[0].id, category: "" };
    new Setting(contentEl).setName("Date").addText((t) => bindDateInput(t, form.date).onChange((v) => (form.date = v.trim())));
    new Setting(contentEl).setName("What it was for").addText((t) => t.setPlaceholder("Merchant or note").onChange((v) => (form.merchant = v)));
    const amountRow = new Setting(contentEl).setName("Amount");
    amountRow.addDropdown((dd) => {
      dd.addOption("out", "Money out");
      dd.addOption("in", "Money in");
      dd.setValue("out").onChange((v) => (form.direction = v));
    });
    amountRow.addText((t) => bindMoneyInput(t, amountRow, {}).onChange((v) => (form.amount = v)));
    new Setting(contentEl).setName("Account").addDropdown((dd) => {
      this.accounts.forEach((a) => dd.addOption(a.id, accountLabel(a)));
      dd.setValue(form.account_id).onChange((v) => (form.account_id = v));
    });
    new Setting(contentEl).setName("Category").addDropdown((dd) => {
      dd.addOption("", "Automatic");
      this.categories.forEach((c) => dd.addOption(c, c));
      dd.setValue("").onChange((v) => (form.category = v));
    });
    const error = contentEl.createDiv({ cls: "budget-field-error" });
    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b.setButtonText("Add").setCta().onClick(() => {
          const r = buildManualTransaction(form, this.rules);
          if (!r.ok) {
            error.setText(r.error);
            return;
          }
          this.close();
          this.onSubmit(r.tx);
        })
      );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// Type in what an investment account is worth on a date.
class ManualBalanceModal extends Modal {
  constructor(app, { accounts }, onSubmit) {
    super(app);
    this.accounts = accounts;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Manual Add" });
    const form = { account_id: this.accounts[0].id, date: todayLocal(), value: "" };
    new Setting(contentEl).setName("Account").addDropdown((dd) => {
      this.accounts.forEach((a) => dd.addOption(a.id, a.label));
      dd.setValue(form.account_id).onChange((v) => (form.account_id = v));
    });
    new Setting(contentEl).setName("As of").addText((t) => bindDateInput(t, form.date).onChange((v) => (form.date = v.trim())));
    const valueRow = new Setting(contentEl).setName("Worth");
    valueRow.addText((t) => bindMoneyInput(t, valueRow, {}).onChange((v) => (form.value = v)));
    const error = contentEl.createDiv({ cls: "budget-field-error" });
    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b.setButtonText("Save").setCta().onClick(() => {
          const r = buildManualBalance(form);
          if (!r.ok) {
            error.setText(r.error);
            return;
          }
          this.close();
          this.onSubmit(r.snapshot);
        })
      );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// A bill set aside a little each paycheck.
class SinkingFundModal extends Modal {
  // `accountChoices` is goalAccountChoices(...); `bills` the monthly bills this
  // can take over; `prefill` a bill to start from.
  constructor(app, onSubmit, existing = null, { accountChoices = [], bills = [], prefill = null } = {}) {
    super(app);
    this.onSubmit = onSubmit;
    this.existing = existing;
    this.accountChoices = accountChoices || [];
    this.bills = bills || [];
    this.prefill = prefill;
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.existing;
    const p = this.prefill;
    const isEdit = !!(e && e.id);
    contentEl.createEl("h2", { text: isEdit ? `Edit sinking fund: ${e.name}` : "New sinking fund" });
    const d = {
      name: e ? e.name : p ? p.name || "" : "",
      amount: e ? String(e.target_amount || "") : p && p.amount ? String(p.amount) : "",
      day: e ? String(e.due_day_of_month || "") : p && p.due_day_of_month ? String(p.due_day_of_month) : "",
      account_id: e ? e.account_id || "" : "",
      track_from: e ? e.track_from || "" : "",
      replaces: e ? e.replaces_bill_id || "" : p && p.id ? p.id : ""
    };

    new Setting(contentEl).setName("Name").addText((t) => t.setPlaceholder("Rent").setValue(d.name).onChange((v) => (d.name = v)));
    const amountSetting = new Setting(contentEl).setName("Amount due");
    amountSetting.addText((t) => bindMoneyInput(t, amountSetting).setValue(d.amount).onChange((v) => (d.amount = v)));
    new Setting(contentEl)
      .setName("Due day of the month")
      .addText((t) => {
        t.inputEl.type = "number";
        t.inputEl.min = "1";
        t.inputEl.max = "31";
        t.setValue(d.day).onChange((v) => (d.day = v.trim()));
      });

    // A bill this takes over is held back here, a share at a time, so it isn't
    // also due in full on its day.
    if (this.bills.length) {
      new Setting(contentEl)
        .setName("Takes over bill")
        .addDropdown((dd) => {
          dd.addOption("", "None");
          this.bills.forEach((b) => dd.addOption(b.id, `${b.name} ($${(b.amount || 0).toFixed(2)})`));
          dd.setValue(d.replaces).onChange((v) => (d.replaces = v));
        });
    }

    const choices = this.accountChoices.slice();
    if (d.account_id && !choices.some((c) => c.id === d.account_id)) {
      choices.unshift({ id: d.account_id, label: `${d.account_id} (no longer in your accounts)`, others: [] });
    }
    if (choices.length) {
      new Setting(contentEl)
        .setName("Savings account")
        .setDesc("Optional. Transfers into it count as set aside.")
        .addDropdown((dd) => {
          dd.addOption("", "None — hold it back here");
          choices.forEach((c) => dd.addOption(c.id, c.label + (c.others.length ? ` (also ${c.others.join(", ")})` : "")));
          dd.setValue(d.account_id).onChange((v) => {
            // A new account starts counting today: what's in it already was there first.
            if (v && v !== (e && e.account_id)) d.track_from = todayLocal();
            if (!v) d.track_from = "";
            d.account_id = v;
          });
        });
    }

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(isEdit ? "Save changes" : "Create")
        .setCta()
        .onClick(() => {
          if (!d.name.trim()) {
            new Notice("Give it a name.");
            return;
          }
          const amount = requireMoney(d.amount, "Amount due");
          if (amount == null) return;
          if (amount <= 0) {
            new Notice("Amount due must be above 0.");
            return;
          }
          const day = Number(d.day);
          if (!Number.isInteger(day) || day < 1 || day > 31) {
            new Notice("Due day: a number from 1 to 31.");
            return;
          }
          this.close();
          this.onSubmit({
            name: d.name.trim(),
            target_amount: round2(amount),
            due_day_of_month: day,
            account_id: d.account_id || null,
            track_from: d.account_id ? d.track_from || todayLocal() : null,
            replaces_bill_id: d.replaces || null
          });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class PaycheckModal extends Modal {
  constructor(app, onSubmit, prefill = {}) {
    super(app);
    this.onSubmit = onSubmit;
    this.prefill = prefill;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Enter Paycheck" });

    const detected = this.prefill.detectedPaycheck || null;
    const scheduled = this.prefill.scheduledNextPayday || null;
    const deposits = this.prefill.recentDeposits || [];
    const rules = this.prefill.rules || [];
    // A deposit already filed as a paycheck in this period is this paycheck.
    // An unfiled one is only picked by the user: choosing it files it as
    // Paycheck, and that shouldn't happen to a refund because it was newest.
    let chosen = deposits.find((t) => t.resolved_category === "Paycheck") || null;
    let amount = chosen ? chosen.amount.toFixed(2) : detected ? detected.amount.toFixed(2) : "";
    let nextPayday = scheduled || "";
    let checking = this.prefill.checkingBalance != null ? String(this.prefill.checkingBalance) : "";
    let alreadyDeposited = true;
    let amountText = null;
    let hint = null;
    const radios = [];

    const choose = (t, { fill = true } = {}) => {
      chosen = t;
      radios.forEach((r) => {
        r.input.checked = r.tx === t;
        r.row.toggleClass("budget-apply-chosen", r.tx === t && !!t);
      });
      // The last-paycheck hint describes an amount a picked deposit replaces.
      if (hint) hint.style.display = t ? "none" : "";
      if (t && fill) {
        amount = t.amount.toFixed(2);
        if (amountText) {
          amountText.setValue(amount);
          amountText.moneyCheck();
        }
      }
    };

    if (deposits.length) {
      contentEl.createEl("p", {
        text: "Recent deposits to checking. Pick the one that's this paycheck and it's filed as Paycheck:",
        cls: "budget-muted budget-apply-scope"
      });
      const list = contentEl.createDiv({ cls: "budget-apply-list budget-deposit-list" });
      const addRow = (t) => {
        const row = list.createEl("label", { cls: "budget-apply-row budget-deposit-row" });
        const input = row.createEl("input", { type: "radio" });
        input.name = "budget-paycheck-deposit";
        input.onchange = () => {
          if (input.checked) choose(t);
        };
        radios.push({ tx: t, input, row });
        const label = row.createDiv({ cls: "budget-apply-label" });
        if (t) {
          label.createDiv({ text: displayMerchant(t.merchant_raw, rules) || "Deposit" }).setAttr("title", t.merchant_raw || "");
          const meta = label.createDiv({ cls: "budget-apply-meta" });
          meta.createSpan({ text: t.date });
          meta.createSpan({ text: t.resolved_category || "Uncategorized" });
          if (t.pending) meta.createSpan({ text: "pending" });
          row.createSpan({ text: `+$${t.amount.toFixed(2)}`, cls: "budget-amount budget-positive" });
        } else {
          label.createDiv({ text: "None of these" });
        }
      };
      deposits.forEach(addRow);
      addRow(null);
      choose(chosen, { fill: false });
    }

    if (detected) {
      hint = contentEl.createEl("p", {
        text: `Auto-filled from your most recent Paycheck transaction: $${detected.amount.toFixed(2)} on ${detected.date} (${guessMerchantKey(detected.merchant_raw)}). Change it if this check differs.`,
        cls: "budget-muted budget-autodetect-hint"
      });
      if (chosen) hint.style.display = "none";
    }

    const amountSetting = new Setting(contentEl).setName("Paycheck amount");
    amountSetting.addText((t) => {
      amountText = bindMoneyInput(t, amountSetting)
        .setValue(amount)
        .onChange((v) => {
          amount = v;
          // A typed amount that isn't the chosen deposit's means it isn't that
          // deposit. (The field tidies to "1,748.95" on leaving, which still is.)
          if (!chosen) return;
          const r = parseMoneyInput(v);
          if (!r.ok || r.empty || Math.abs(r.value - chosen.amount) > 0.005) choose(null, { fill: false });
        });
    });
    if (detected) {
      amountSetting.addExtraButton((b) =>
        b
          .setIcon("rotate-ccw")
          .setTooltip("Reset to detected amount")
          .onClick(() => {
            amount = detected.amount.toFixed(2);
            if (chosen && Math.abs(chosen.amount - detected.amount) > 0.005) choose(null, { fill: false });
            if (amountText) {
              amountText.setValue(amount);
              amountText.moneyCheck();
            }
          })
      );
    }

    new Setting(contentEl)
      .setName("Has this paycheck already hit your checking account?")
      .setDesc(
        "On = your checking balance below already includes it, so it won't be added twice. " +
          "Off = you're entering it ahead of time and your balance below doesn't include it yet."
      )
      .addToggle((tg) => tg.setValue(true).onChange((v) => (alreadyDeposited = v)));

    const checkingSetting = new Setting(contentEl)
      .setName("Current checking balance")
      .setDesc("Your actual balance right now, whatever the account says today.");
    checkingSetting.addText((t) =>
      bindMoneyInput(t, checkingSetting, { allowNegative: true }).setValue(checking).onChange((v) => (checking = v))
    );

    const paydaySetting = new Setting(contentEl).setName("Next expected payday");
    if (scheduled) {
      paydaySetting.setDesc(
        `Filled in from your pay schedule (${this.prefill.scheduleLabel}). Only change this for an off-cycle check.`
      );
    } else {
      paydaySetting.setDesc("Set a pay schedule in Settings and this fills itself in from now on.");
    }
    paydaySetting.addText((t) => bindDateInput(t, nextPayday).onChange((v) => (nextPayday = v)));
    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Calculate")
        .setCta()
        .onClick(() => {
          const error = validateNextPayday(nextPayday);
          if (error) {
            new Notice(error, 6000);
            return; // keep the modal open so the value can be corrected
          }
          // Blank still means zero, as it always has. A typo no longer does.
          const paycheckAmount = requireMoney(amount, "Paycheck amount", { optional: true });
          if (paycheckAmount == null) return;
          const checkingBalance = requireMoney(checking, "Checking balance", { allowNegative: true, optional: true });
          if (checkingBalance == null) return;
          this.close();
          this.onSubmit({
            paycheckAmount,
            checkingBalance,
            alreadyDeposited,
            nextPaydayStr: nextPayday,
            deposit: chosen
          });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// Handles both creating and editing a BNPL plan. Installment amount, count and
// total balance are kept in sync live: editing any two updates the third.
// A loan: what it is, what's owed and since when, the rate, the payment and
// when it's due, and — optionally — the lender's SimpleFIN account for its
// balance. The things most loans never change (what it's worth, the category
// its payments are filed under, whether spare cash goes toward it) are folded
// under More. `sfChoices` are SimpleFIN accounts from the last sync.
class LoanModal extends Modal {
  constructor(app, { existing = null, prefill = null, sfChoices = [] } = {}, onSubmit) {
    super(app);
    this.existing = existing;
    this.prefill = prefill;
    this.sfChoices = sfChoices || [];
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.existing || this.prefill || {};
    const isEdit = !!(this.existing && this.existing.id);
    const started = isEdit && (this.existing.applied_payments || []).length > 0;
    contentEl.createEl("h2", { text: isEdit ? `Edit ${debtLabel(this.existing)}` : "Add a loan" });
    const anchor = e.balance_anchor || {};
    const d = {
      type: LOAN_TYPES[e.loan_type] ? e.loan_type : "car",
      name: e.provider || "",
      balance: isEdit ? String(loanState(this.existing).balance) : anchor.amount != null ? String(anchor.amount) : "",
      asOf: isEdit ? todayLocal() : anchor.date || todayLocal(),
      apr: e.apr != null ? String(e.apr) : "",
      payment: e.installment_amount != null ? String(e.installment_amount) : "",
      escrow: e.escrow ? String(e.escrow) : "",
      due: e.next_due_date || "",
      category: e.payment_category || "",
      value: e.estimated_value ? String(e.estimated_value) : "",
      sf: e.simplefin_id || "",
      extra: typeof e.extra_payments === "boolean" ? e.extra_payments : null
    };
    // Compared as numbers: the field tidies "24788.47" to "24,788.47" when you
    // leave it, and that isn't a change.
    const startBalance = parseMoneyInput(d.balance, {}).ok ? round2(parseMoneyInput(d.balance, {}).value || 0) : null;
    let escrowSetting = null;
    let categoryText = null;
    let extraToggle = null;

    new Setting(contentEl).setName("Type").addDropdown((dd) => {
      Object.entries(LOAN_TYPES).forEach(([k, v]) => dd.addOption(k, v.label));
      dd.setValue(d.type).onChange((v) => {
        const before = LOAN_TYPES[d.type];
        d.type = v;
        if (escrowSetting) escrowSetting.settingEl.toggleClass("budget-hidden", v !== "mortgage");
        // Defaults follow the type until you've changed them yourself.
        if (!d.category || d.category === before.category) {
          d.category = LOAN_TYPES[v].category;
          if (categoryText) categoryText.setValue(d.category);
        }
        if (d.extra === null && extraToggle) extraToggle.setValue(LOAN_TYPES[v].extra);
      });
    });
    new Setting(contentEl)
      .setName("Name")
      .addText((t) => t.setPlaceholder("e.g. Credit union auto loan").setValue(d.name).onChange((v) => (d.name = v)));
    const balSetting = new Setting(contentEl)
      .setName("Balance")
      .setDesc(isEdit ? "What you owe now. Change it only to correct it." : "What you owe. For a new loan, the amount financed.");
    balSetting.addText((t) => bindMoneyInput(t, balSetting).setValue(d.balance).onChange((v) => (d.balance = v)));
    new Setting(contentEl)
      .setName("As of")
      .setDesc(isEdit ? "Only used if you change the balance." : "The funding date, or your last payment date if you're already paying it. Interest counts from here.")
      .addText((t) => bindDateInput(t, d.asOf).onChange((v) => (d.asOf = v)));
    const aprSetting = new Setting(contentEl).setName("APR (%)");
    aprSetting.addText((t) => bindMoneyInput(t, aprSetting, { percent: true }).setValue(d.apr).onChange((v) => (d.apr = v)));
    const paySetting = new Setting(contentEl).setName("Monthly payment");
    paySetting.addText((t) => bindMoneyInput(t, paySetting).setValue(d.payment).onChange((v) => (d.payment = v)));
    escrowSetting = new Setting(contentEl)
      .setName("Escrow in that payment")
      .setDesc("Taxes and insurance collected with the payment. They don't lower the balance.");
    escrowSetting.addText((t) => bindMoneyInput(t, escrowSetting).setValue(d.escrow).onChange((v) => (d.escrow = v)));
    escrowSetting.settingEl.toggleClass("budget-hidden", d.type !== "mortgage");
    new Setting(contentEl)
      .setName(started ? "Next payment" : "First payment")
      .setDesc(started ? "" : "Nothing is set aside for it until the pay period this falls in.")
      .addText((t) => bindDateInput(t, d.due).onChange((v) => (d.due = v)));

    const choices = this.sfChoices.slice();
    if (d.sf && !choices.some((c) => c.id === d.sf)) choices.unshift({ id: d.sf, label: `${d.sf} (not in the last sync)` });
    new Setting(contentEl)
      .setName("Balance from SimpleFIN")
      .setDesc(
        choices.length
          ? "The lender's own balance at each sync. Not linked, the balance is worked out from your payments."
          : "No SimpleFIN accounts yet. To use the lender's balance, add the lender in SimpleFIN Bridge, sync, then edit the loan."
      )
      .addDropdown((dd) => {
        dd.addOption("", "Not linked — calculate it");
        choices.forEach((c) => dd.addOption(c.id, c.label));
        dd.setValue(d.sf).onChange((v) => (d.sf = v));
      });

    const more = contentEl.createEl("details", { cls: "budget-loan-more" });
    more.createEl("summary", { text: "More" });
    const valueSetting = new Setting(more).setName("What it's worth (optional)").setDesc("For equity: worth less owed. Update it now and then.");
    valueSetting.addText((t) => bindMoneyInput(t, valueSetting).setValue(d.value).onChange((v) => (d.value = v)));
    new Setting(more)
      .setName("Payment category")
      .setDesc("Its payments are filed under this, so Apply Payment can find them.")
      .addText((t) => {
        categoryText = t;
        t.setValue(d.category || LOAN_TYPES[d.type].category).onChange((v) => (d.category = v));
      });
    if (!d.category) d.category = LOAN_TYPES[d.type].category;
    new Setting(more)
      .setName("Put spare cash toward it")
      .setDesc("In Debt Reduction, ranked by APR after higher-rate debts.")
      .addToggle((tg) => {
        extraToggle = tg;
        tg.setValue(d.extra === null ? LOAN_TYPES[d.type].extra : d.extra).onChange((v) => (d.extra = v));
      });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(isEdit ? "Save" : "Add loan")
        .setCta()
        .onClick(() => {
          if (!d.name.trim()) {
            new Notice("Give the loan a name.");
            return;
          }
          const balance = requireMoney(d.balance, "Balance");
          if (balance == null) return;
          const apr = requireMoney(d.apr, "APR", { percent: true, optional: true });
          if (apr == null) return;
          const payment = requireMoney(d.payment, "Monthly payment");
          if (payment == null) return;
          if (!(payment > 0)) {
            new Notice("The monthly payment has to be more than $0.");
            return;
          }
          const escrow = d.type === "mortgage" ? requireMoney(d.escrow, "Escrow", { optional: true }) : 0;
          if (escrow == null) return;
          if (escrow >= payment) {
            new Notice("Escrow has to be less than the whole payment.");
            return;
          }
          const value = requireMoney(d.value, "What it's worth", { optional: true });
          if (value == null) return;
          const due = normalizeDate(String(d.due || "").trim());
          if (!/^\d{4}-\d{2}-\d{2}$/.test(due || "")) {
            new Notice(`Pick the ${started ? "next" : "first"} payment date.`);
            return;
          }
          const asOf = normalizeDate(String(d.asOf || "").trim()) || todayLocal();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
            new Notice("Pick the date the balance is from.");
            return;
          }
          this.close();
          this.onSubmit({
            loan_type: d.type,
            name: d.name.trim(),
            balance: round2(balance),
            balanceChanged: !isEdit || round2(balance) !== startBalance,
            asOf,
            apr: round2(apr),
            payment: round2(payment),
            escrow: round2(escrow || 0),
            due,
            category: (d.category || LOAN_TYPES[d.type].category).trim(),
            value: value > 0 ? round2(value) : null,
            simplefin_id: d.sf || null,
            extra: d.extra
          });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// How a loan ends. Sold: what it sold for, the payoff and costs, and what came
// to you (or what you covered). Traded in: its trade-in value against the
// payoff, carried into the next loan. Refinanced: the payoff the new loan
// starts from. Paid off: just the date. For a sale, the money that moved can be
// picked out so it's filed right — proceeds aren't income, a shortfall is a
// payment on the loan. `candidates(sign, amount, date)` supplies the choices.
class CloseLoanModal extends Modal {
  constructor(app, loan, { candidates = () => [], rules = [] } = {}, onSubmit, onDelete = null) {
    super(app);
    this.loan = loan;
    this.candidates = candidates;
    this.rules = rules;
    this.onSubmit = onSubmit;
    this.onDelete = onDelete;
  }
  onOpen() {
    const { contentEl } = this;
    const this_ = this;
    const loan = this.loan;
    const balance = loanState(loan).balance;
    contentEl.createEl("h2", { text: `Close ${debtLabel(loan)}` });
    const d = { reason: "sold", date: todayLocal(), price: "", payoff: balance ? String(balance) : "", fees: "", tx: null };
    const shown = { price: ["sold", "traded"], payoff: ["sold", "traded", "refinanced"], fees: ["sold"] };
    const settings = {};
    const refresh = () => {
      Object.entries(shown).forEach(([k, reasons]) => settings[k] && settings[k].settingEl.toggleClass("budget-hidden", !reasons.includes(d.reason)));
      if (settings.price) settings.price.nameEl && settings.price.setName(d.reason === "traded" ? "Trade-in value" : "Sold for");
      drawResult();
    };
    new Setting(contentEl).setName("What happened").addDropdown((dd) => {
      [["sold", "Sold it"], ["traded", "Traded it in"], ["refinanced", "Refinanced"], ["paid", "Paid it off"]].forEach(([k, v]) => dd.addOption(k, v));
      dd.setValue(d.reason).onChange((v) => {
        d.reason = v;
        d.tx = null;
        refresh();
      });
    });
    new Setting(contentEl).setName("Date").addText((t) => bindDateInput(t, d.date).onChange((v) => ((d.date = v), drawResult())));
    settings.price = new Setting(contentEl).setName("Sold for");
    settings.price.addText((t) => bindMoneyInput(t, settings.price).onChange((v) => ((d.price = v), drawResult())));
    settings.payoff = new Setting(contentEl).setName("Payoff amount").setDesc("What the lender needed to close it, from their payoff quote.");
    settings.payoff.addText((t) => bindMoneyInput(t, settings.payoff).setValue(d.payoff).onChange((v) => ((d.payoff = v), drawResult())));
    settings.fees = new Setting(contentEl).setName("Selling costs (optional)");
    settings.fees.addText((t) => bindMoneyInput(t, settings.fees).onChange((v) => ((d.fees = v), drawResult())));

    const resultEl = contentEl.createDiv({ cls: "budget-loan-result" });
    const pickEl = contentEl.createDiv({ cls: "budget-loan-pick" });
    const num = (v) => {
      const r = parseMoneyInput(v, {});
      return r.ok && !r.empty ? r.value : null;
    };
    const outcome = () => {
      const price = num(d.price);
      const payoff = num(d.payoff);
      const fees = num(d.fees) || 0;
      if (d.reason === "sold" && price != null && payoff != null) return round2(price - payoff - fees);
      if (d.reason === "traded" && price != null && payoff != null) return round2(price - payoff);
      return null;
    };
    const money = (v) => `$${Math.abs(v).toFixed(2)}`;
    function drawResult() {
      resultEl.empty();
      pickEl.empty();
      const r = outcome();
      if (d.reason !== "sold") d.tx = null;
      if (r == null) {
        d.tx = null;
        return;
      }
      resultEl.setText(
        d.reason === "sold"
          ? r >= 0
            ? `${money(r)} to you.`
            : `You covered ${money(r)} — it sold for less than was owed.`
          : r >= 0
            ? `${money(r)} toward the next one.`
            : `${money(r)} owed on it carries into the next loan.`
      );
      if (d.reason !== "sold" || Math.abs(r) < 0.005) {
        d.tx = null;
        return;
      }
      // The money that moved, so it's filed as what it is.
      const list = this_.candidates(r > 0 ? 1 : -1, Math.abs(r), d.date);
      // A pick that's no longer on the list (the result changed sign) isn't a pick.
      if (d.tx && !list.some((t) => t.id === d.tx)) d.tx = null;
      if (!list.length) return;
      pickEl.createDiv({ text: r > 0 ? "Which deposit was it?" : "Which payment covered it?", cls: "budget-loan-pick-title" });
      const none = pickEl.createEl("label", { cls: "budget-loan-pick-row" });
      const noneInput = none.createEl("input", { attr: { type: "radio", name: "budget-loan-pick" } });
      noneInput.checked = !d.tx;
      noneInput.onchange = () => (d.tx = null);
      none.createSpan({ text: "None of these / not yet" });
      list.forEach((t) => {
        const row = pickEl.createEl("label", { cls: "budget-loan-pick-row" });
        const input = row.createEl("input", { attr: { type: "radio", name: "budget-loan-pick" } });
        input.checked = d.tx === t.id;
        input.onchange = () => (d.tx = t.id);
        row.createSpan({ text: `${t.date} · ${displayMerchant(t.merchant_raw, this_.rules)} · ${t.amount > 0 ? "+" : "-"}$${Math.abs(t.amount).toFixed(2)}` });
      });
    }
    refresh();

    const btnRow = contentEl.createDiv({ cls: "budget-modal-btn-row" });
    if (this.onDelete) {
      const del = btnRow.createEl("button", { text: "Added by mistake? Delete it", cls: "budget-link-btn budget-loan-delete" });
      del.onclick = () => {
        this.close();
        this.onDelete();
      };
    }
    const go = btnRow.createEl("button", { text: "Close loan", cls: "mod-cta" });
    go.onclick = () => {
      const date = normalizeDate(String(d.date || "").trim());
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
        new Notice("Pick the date.");
        return;
      }
      const price = d.reason === "sold" || d.reason === "traded" ? requireMoney(d.price, d.reason === "traded" ? "Trade-in value" : "Sold for") : null;
      if ((d.reason === "sold" || d.reason === "traded") && price == null) return;
      const payoff = d.reason !== "paid" ? requireMoney(d.payoff, "Payoff amount") : null;
      if (d.reason !== "paid" && payoff == null) return;
      const fees = d.reason === "sold" ? requireMoney(d.fees, "Selling costs", { optional: true }) : 0;
      if (fees == null) return;
      this.close();
      this.onSubmit({
        reason: d.reason,
        date,
        price: price != null ? round2(price) : null,
        payoff: payoff != null ? round2(payoff) : null,
        fees: round2(fees || 0),
        result: d.reason === "sold" ? round2(price - payoff - (fees || 0)) : d.reason === "traded" ? round2(price - payoff) : null,
        txId: d.reason === "sold" ? d.tx : null
      });
    };
  }
  onClose() {
    this.contentEl.empty();
  }
}

// One line for a closed loan, from how it ended.
function closedLoanSummary(rec) {
  const c = (rec && rec.closed) || {};
  const m = (v) => `$${Math.abs(Number(v) || 0).toFixed(2)}`;
  const when = c.date ? formatChartDate(c.date) : "";
  if (c.reason === "sold") {
    return [`Sold ${when} for ${m(c.price)}`, `paid off ${m(c.payoff)}`, c.fees ? `${m(c.fees)} in costs` : null, c.result >= 0 ? `${m(c.result)} to you` : `you covered ${m(c.result)}`]
      .filter(Boolean)
      .join(" · ");
  }
  if (c.reason === "traded") {
    return [`Traded in ${when} for ${m(c.price)}`, `paid off ${m(c.payoff)}`, c.result >= 0 ? `${m(c.result)} toward the next one` : `${m(c.result)} rolled into the next loan`].join(" · ");
  }
  if (c.reason === "refinanced") return `Refinanced ${when} · paid off ${m(c.payoff)}`;
  return `Paid off ${when}`;
}

class BNPLModal extends Modal {
  constructor(app, onSubmit, existing = null) {
    super(app);
    this.onSubmit = onSubmit;
    this.existing = existing;
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.existing;
    const isEdit = !!e;
    contentEl.createEl("h2", { text: isEdit ? `Edit BNPL plan: ${e.provider}` : "Add BNPL Plan" });

    const currentBalance = isEdit ? debtBalance(e) : 0;
    const appliedCount = isEdit ? (e.applied_payments || []).length : 0;

    const d = {
      provider: isEdit ? e.provider || "" : "",
      installment_amount: isEdit ? String(e.installment_amount || "") : "",
      remaining_installments: isEdit ? String(remainingInstallments(e)) : "",
      balance: isEdit ? currentBalance.toFixed(2) : "",
      frequency: isEdit ? e.frequency || "monthly" : "monthly",
      next_due_date: isEdit ? e.next_due_date || "" : "",
      hasDeferredRisk: isEdit ? !!(e.deferred_interest_risk && e.deferred_interest_risk.applies) : false,
      retroactive_apr: isEdit && e.deferred_interest_risk ? String(e.deferred_interest_risk.retroactive_apr || "") : "",
      payoff_deadline: isEdit && e.deferred_interest_risk ? e.deferred_interest_risk.payoff_deadline || "" : "",
      original_principal: isEdit && e.deferred_interest_risk ? String(e.deferred_interest_risk.original_principal || "") : ""
    };

    new Setting(contentEl)
      .setName("Provider / item")
      .setDesc("e.g. \u201cAffirm \u2014 Sofa\u201d or \u201cKlarna \u2014 TikTok Shop\u201d")
      .addText((t) => t.setValue(d.provider).onChange((v) => (d.provider = v)));

    contentEl.createEl("h3", { text: "Balance", cls: "budget-modal-section" });
    contentEl.createEl("p", {
      text: "Change the installment amount or count and the total updates. Or type the true total directly and the count is recalculated.",
      cls: "budget-muted"
    });

    let amtInput, cntInput, balInput, balText;
    let editingBalanceDirectly = false;

    // Only for the live installment/total arithmetic while typing, where a half-
    // typed figure should count as zero. Saving goes through requireMoney.
    const num = (v) => {
      const r = parseMoneyInput(v);
      return r.ok && !r.empty ? r.value : 0;
    };

    const syncFromParts = () => {
      if (editingBalanceDirectly) return;
      const total = num(d.installment_amount) * num(d.remaining_installments);
      d.balance = total.toFixed(2);
      if (balInput) {
        balInput.value = d.balance;
        if (balText) balText.moneyCheck();
      }
    };
    const syncFromBalance = () => {
      const amt = num(d.installment_amount);
      if (amt <= 0) return;
      const cnt = Math.ceil(num(d.balance) / amt);
      d.remaining_installments = String(cnt);
      if (cntInput) cntInput.value = d.remaining_installments;
    };

    const amtSetting = new Setting(contentEl).setName("Installment amount");
    amtSetting.addText((t) => {
      amtInput = t.inputEl;
      bindMoneyInput(t, amtSetting);
      t.setValue(d.installment_amount).onChange((v) => {
        d.installment_amount = v;
        syncFromParts();
      });
    });

    new Setting(contentEl)
      .setName("Remaining installments")
      .addText((t) => {
        cntInput = t.inputEl;
        t.setValue(d.remaining_installments).onChange((v) => {
          d.remaining_installments = v;
          syncFromParts();
        });
      });

    const balSetting = new Setting(contentEl)
      .setName("Total balance owed")
      .setDesc(
        isEdit && appliedCount
          ? `Tracker shows $${currentBalance.toFixed(2)} (anchor minus ${appliedCount} applied payment${appliedCount === 1 ? "" : "s"}). Changing this sets a new baseline and clears that history.`
          : "The exact amount still owed on this plan right now."
      );
    // Added after the Setting exists: the field's live message needs the Setting
    // itself, and inside its own constructor chain it isn't assigned yet.
    balSetting.addText((t) => {
      balInput = t.inputEl;
      balText = bindMoneyInput(t, balSetting);
      t.setValue(d.balance).onChange((v) => {
        editingBalanceDirectly = true;
        d.balance = v;
        syncFromBalance();
        editingBalanceDirectly = false;
      });
    });

    contentEl.createEl("h3", { text: "Schedule", cls: "budget-modal-section" });

    new Setting(contentEl).setName("Frequency").addDropdown((dd) =>
      dd
        .addOption("monthly", "Monthly")
        .addOption("biweekly", "Biweekly")
        .setValue(d.frequency)
        .onChange((v) => (d.frequency = v))
    );

    new Setting(contentEl)
      .setName("Next due date")
      .addText((t) => bindDateInput(t, d.next_due_date).onChange((v) => (d.next_due_date = v)));

    contentEl.createEl("h3", { text: "Deferred interest", cls: "budget-modal-section" });

    const riskFields = contentEl.createDiv();
    const toggleRiskFields = () => {
      riskFields.style.display = d.hasDeferredRisk ? "" : "none";
    };

    new Setting(contentEl)
      .setName("Has a deferred-interest cliff?")
      .setDesc("0% only if paid off by a deadline \u2014 miss it and interest applies retroactively to the original amount.")
      .addToggle((tg) =>
        tg.setValue(d.hasDeferredRisk).onChange((v) => {
          d.hasDeferredRisk = v;
          toggleRiskFields();
        })
      );
    contentEl.appendChild(riskFields);

    const aprSetting = new Setting(riskFields).setName("Retroactive APR (%)");
    aprSetting.addText((t) =>
      bindMoneyInput(t, aprSetting, { percent: true }).setValue(d.retroactive_apr).onChange((v) => (d.retroactive_apr = v))
    );
    new Setting(riskFields)
      .setName("Payoff deadline")
      .addText((t) => bindDateInput(t, d.payoff_deadline).onChange((v) => (d.payoff_deadline = v)));
    const principalSetting = new Setting(riskFields)
      .setName("Original principal")
      .setDesc("What interest would be charged on if the deadline is missed.");
    principalSetting.addText((t) =>
      bindMoneyInput(t, principalSetting).setValue(d.original_principal).onChange((v) => (d.original_principal = v))
    );
    toggleRiskFields();

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(isEdit ? "Save changes" : "Add plan")
        .setCta()
        .onClick(() => {
          if (!d.provider.trim()) {
            new Notice("Give the plan a provider / item name.");
            return;
          }
          const amt = requireMoney(d.installment_amount, "Installment amount");
          if (amt == null) return;
          if (amt <= 0) {
            new Notice("Installment amount must be greater than 0.");
            return;
          }
          const bal = requireMoney(d.balance, "Total balance owed", { optional: true });
          if (bal == null) return;
          if (d.hasDeferredRisk && !d.payoff_deadline.trim()) {
            new Notice("A deferred-interest plan needs a payoff deadline.");
            return;
          }

          const plan = {
            provider: d.provider.trim(),
            installment_amount: round2(amt),
            frequency: d.frequency,
            remaining_installments: parseInt(d.remaining_installments) || 0,
            next_due_date: d.next_due_date.trim()
          };
          if (d.hasDeferredRisk) {
            const apr = requireMoney(d.retroactive_apr, "Retroactive APR", { percent: true, optional: true });
            if (apr == null) return;
            const principal = requireMoney(d.original_principal, "Original principal", { optional: true });
            if (principal == null) return;
            plan.deferred_interest_risk = {
              applies: true,
              retroactive_apr: apr,
              payoff_deadline: d.payoff_deadline.trim(),
              original_principal: principal
            };
          }
          this.close();
          // balanceChanged tells the caller whether to reset the anchor/ledger
          this.onSubmit(plan, round2(bal), isEdit ? Math.abs(bal - currentBalance) > 0.005 : true);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class AddFixedExpenseModal extends Modal {
  constructor(app, onSubmit, existing = null, categoryNames = []) {
    super(app);
    this.onSubmit = onSubmit;
    this.existing = existing;
    this.categoryNames = categoryNames;
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.existing;
    contentEl.createEl("h2", { text: e ? `Edit: ${e.name}` : "Add Fixed Expense" });
    const data = e
      ? {
          name: e.name || "",
          amount: String(e.amount ?? ""),
          expense_type: isRollingExpense(e) ? "rolling" : "monthly",
          due_day_of_month: e.due_day_of_month ? String(e.due_day_of_month) : "",
          next_due_date: e.next_due_date || "",
          interval_days: e.interval_days ? String(e.interval_days) : "",
          payment_category: e.payment_category || "",
          payment_category_learned: !!e.payment_category_learned,
          flagged: !!e.flagged_for_review
        }
      : {
      name: "",
      amount: "",
      expense_type: "monthly",
      due_day_of_month: "",
      next_due_date: "",
      interval_days: "",
      payment_category: "",
      payment_category_learned: false,
      flagged: false
    };

    new Setting(contentEl).setName("Name").addText((t) => t.setValue(data.name).onChange((v) => (data.name = v)));
    const amountSetting = new Setting(contentEl).setName("Amount");
    amountSetting.addText((t) =>
      bindMoneyInput(t, amountSetting).setValue(data.amount).onChange((v) => (data.amount = v))
    );

    // The same field debts carry. An expense's NAME rarely matches the category
    // its charges land in — "Phone Co" against "Phone Bill" — so without this
    // the plugin has no way to know they are the same thing, and every charge
    // reads as ordinary spending.
    new Setting(contentEl)
      .setName("Payment category")
      .setDesc(
        "Transactions in this category are treated as payments toward this bill, even when the merchant name " +
          "doesn't match the bill's name. Leave it blank and it's filled in the first time you link a payment." +
          (e && e.payment_category_learned && e.payment_category
            ? "  \u2014 Learned from a linked payment."
            : "")
      )
      .addDropdown((d) => {
        d.addOption("", "\u2014 none \u2014");
        sortCategoriesByUse(this.categoryNames).forEach((n) => d.addOption(n, n));
        if (data.payment_category && !this.categoryNames.includes(data.payment_category)) {
          d.addOption(data.payment_category, data.payment_category);
        }
        d.setValue(data.payment_category || "");
        d.onChange((v) => {
          data.payment_category = v;
          data.payment_category_learned = false;
        });
      });

    const monthlyFields = contentEl.createDiv();
    const rollingFields = contentEl.createDiv();
    const syncFields = () => {
      monthlyFields.style.display = data.expense_type === "monthly" ? "" : "none";
      rollingFields.style.display = data.expense_type === "rolling" ? "" : "none";
    };

    new Setting(contentEl)
      .setName("Expense type")
      .setDesc("Rent and subscriptions land on a set day. Things like dog food come due every so many days instead.")
      .addDropdown((d) =>
        d
          .addOption("monthly", "Monthly on a specific day")
          .addOption("rolling", "Rolling interval (every X days)")
          .setValue(data.expense_type)
          .onChange((v) => {
            data.expense_type = v;
            syncFields();
          })
      );

    contentEl.appendChild(monthlyFields);
    contentEl.appendChild(rollingFields);

    new Setting(monthlyFields)
      .setName("Due day of month")
      .setDesc("1\u201331. Months that are too short fall back to the last day.")
      .addText((t) => t.setValue(data.due_day_of_month).onChange((v) => (data.due_day_of_month = v)));

    new Setting(rollingFields)
      .setName("Next expected date")
      .setDesc("When you next expect to pay it.")
      .addText((t) => bindDateInput(t, data.next_due_date).onChange((v) => (data.next_due_date = v)));
    new Setting(rollingFields)
      .setName("Cadence in days")
      .setDesc("e.g. 35 for roughly every five weeks. Marking it paid advances this automatically.")
      .addText((t) => t.setValue(data.interval_days).onChange((v) => (data.interval_days = v)));

    syncFields();

    new Setting(contentEl)
      .setName("Flag for subscription review")
      .addToggle((tg) => tg.setValue(data.flagged).onChange((v) => (data.flagged = v)));

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(e ? "Save changes" : "Save")
        .setCta()
        .onClick(() => {
          if (!data.name.trim()) {
            new Notice("Give the expense a name.");
            return;
          }
          const amount = requireMoney(data.amount, "Amount");
          if (amount == null) return;
          if (amount <= 0) {
            new Notice("Enter an amount greater than 0.");
            return;
          }

          const expense = {
            name: data.name.trim(),
            amount: round2(amount),
            payment_category: (data.payment_category || "").trim() || null,
            payment_category_learned: !!data.payment_category_learned,
            flagged_for_review: data.flagged
          };

          if (data.expense_type === "rolling") {
            const interval = parseInt(data.interval_days);
            if (!interval || interval < 1) {
              new Notice("Cadence must be at least 1 day.");
              return;
            }
            const next = normalizeDate((data.next_due_date || "").trim());
            if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) {
              new Notice("Pick the next expected date.");
              return;
            }
            expense.interval_days = interval;
            expense.next_due_date = next;
          } else {
            const day = parseInt(data.due_day_of_month);
            if (!day || day < 1 || day > 31) {
              new Notice("Due day must be between 1 and 31.");
              return;
            }
            expense.due_day_of_month = day;
          }

          this.close();
          this.onSubmit(expense);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class AddAccountModal extends Modal {
  // `existing` switches this to an edit, mirroring AddFixedExpenseModal. The id
  // is shown but not editable: every transaction, credit-card term and import
  // marker refers to an account BY id, so changing it here would silently
  // orphan all of them. Renaming the display name is what people actually want,
  // and that is what Institution is.
  // `context.simplefinAccounts` is what SimpleFIN last reported, for the link
  // dropdown; `context.linkedBy` maps a SimpleFIN id to the local account that
  // already has it, so one bank account can't be linked twice.
  constructor(app, onSubmit, existing = null, context = {}) {
    super(app);
    this.onSubmit = onSubmit;
    this.existing = existing;
    this.simplefinAccounts = context.simplefinAccounts || [];
    this.linkedBy = context.linkedBy || {};
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.existing;
    contentEl.createEl("h2", { text: e ? `Edit: ${e.institution || e.id}` : "Add Account" });

    const data = e
      ? {
          id: e.id || "",
          type: e.type || "checking",
          institution: e.institution || "",
          current_balance: e.current_balance != null ? String(e.current_balance) : "",
          credit_limit: e.credit_limit != null ? String(e.credit_limit) : "",
          csv_source: e.csv_source || "mainbank",
          invert_positive_charges: !!e.invert_positive_charges,
          simplefin_id: e.simplefin_id || ""
        }
      : {
          id: "",
          type: "checking",
          institution: "",
          current_balance: "",
          credit_limit: "",
          csv_source: "mainbank",
          invert_positive_charges: false,
          simplefin_id: ""
        };

    const idSetting = new Setting(contentEl).setName("Account ID");
    if (e) {
      idSetting
        .setDesc(
          "Fixed once the account exists — transactions, card terms and import markers all refer to it. " +
            "Change Institution below to rename what you see."
        )
        .addText((t) => {
          t.setValue(data.id);
          if (t.inputEl) {
            t.inputEl.disabled = true;
            t.inputEl.setAttr("title", "An account's ID can't change after it's created");
          }
        });
    } else {
      idSetting
        .setDesc("A short unique name you'll recognize, e.g. 'checking-mainbank'")
        .addText((t) => t.setValue(data.id).onChange((v) => (data.id = v)));
    }

    new Setting(contentEl).setName("Type").addDropdown((d) =>
      d
        .addOption("checking", "Checking")
        .addOption("savings", "Savings")
        .addOption("credit_card", "Credit Card")
        .setValue(data.type)
        .onChange((v) => (data.type = v))
    );

    new Setting(contentEl)
      .setName("Institution")
      .addText((t) => t.setValue(data.institution).onChange((v) => (data.institution = v)));

    const balanceSetting = new Setting(contentEl)
      .setName("Current balance")
      .setDesc("For checking/savings: what's in it. For credit cards: what you owe right now.");
    balanceSetting.addText((t) =>
      bindMoneyInput(t, balanceSetting, { allowNegative: true })
        .setValue(data.current_balance)
        .onChange((v) => (data.current_balance = v))
    );

    const limitSetting = new Setting(contentEl)
      .setName("Credit limit")
      .setDesc("Only needed for credit cards — leave blank otherwise");
    limitSetting.addText((t) =>
      bindMoneyInput(t, limitSetting).setValue(data.credit_limit).onChange((v) => (data.credit_limit = v))
    );

    new Setting(contentEl)
      .setName("CSV source")
      .setDesc("Which adapter should parse this account's CSV exports")
      .addDropdown((d) =>
        d
          .addOption("capital_one", "Capital One")
          .addOption("mainbank", "Universal / Auto-detect (Chase, Amex, BofA, etc.)")
          .setValue(data.csv_source)
          .onChange((v) => (data.csv_source = v))
      );

    // Most exports write spending as a negative number. Some cards bill the
    // other way round, and nothing in the file says so — there is no header and
    // no type column to read it from, so it has to be told.
    new Setting(contentEl)
      .setName("Exports purchases as positive numbers")
      .setDesc("Turn this on for Amex or Apple Card exports where spending is listed as positive numbers.")
      .addToggle((tg) =>
        tg.setValue(!!data.invert_positive_charges).onChange((v) => (data.invert_positive_charges = v))
      );

    // Which SimpleFIN account feeds this one. SimpleFIN's ids are opaque, so it's
    // chosen from what SimpleFIN last reported rather than typed; before a
    // connection there's nothing to choose from, and a plain field stands in.
    // linkedBy never includes the account being edited, so any hit is another one.
    const others = (id) => !!this.linkedBy[id];
    const sfSetting = new Setting(contentEl)
      .setName("SimpleFIN account")
      .setDesc(
        this.simplefinAccounts.length
          ? "Linking it means Sync Transactions brings in its transactions and balance, and Import CSV stops being used for it."
          : "Connect SimpleFIN under Settings → Bank sync to pick this from a list."
      );
    if (this.simplefinAccounts.length) {
      sfSetting.addDropdown((d) => {
        d.addOption("", "Not linked");
        this.simplefinAccounts.forEach((a) =>
          d.addOption(a.id, `${simplefinAccountLabel(a)}${others(a.id) ? ` (linked to ${this.linkedBy[a.id]})` : ""}`)
        );
        if (data.simplefin_id && !this.simplefinAccounts.some((a) => a.id === data.simplefin_id)) {
          d.addOption(data.simplefin_id, `Linked to ${data.simplefin_id} (not in SimpleFIN's last report)`);
        }
        d.setValue(data.simplefin_id).onChange((v) => (data.simplefin_id = v));
      });
    } else {
      sfSetting.addText((t) =>
        t.setPlaceholder("SimpleFIN account id").setValue(data.simplefin_id).onChange((v) => (data.simplefin_id = v))
      );
    }

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(e ? "Save changes" : "Save")
        .setCta()
        .onClick(() => {
          const currentBalance = requireMoney(data.current_balance, "Current balance", {
            allowNegative: true,
            optional: true
          });
          if (currentBalance == null) return;
          const creditLimit = requireMoney(data.credit_limit, "Credit limit", { optional: true, fallback: undefined });
          if (creditLimit === null) return;
          const simplefinId = String(data.simplefin_id || "").trim();
          if (looksLikeSimpleFINCredential(simplefinId)) {
            new Notice(
              "That's a SimpleFIN setup token or connection, not an account id — it wasn't saved. Paste it under Settings → Bank sync instead."
            );
            return;
          }
          if (simplefinId && others(simplefinId)) {
            new Notice(
              `That SimpleFIN account is already linked to ${this.linkedBy[simplefinId]}. Linking it twice would import every transaction twice.`
            );
            return;
          }
          this.close();
          const patch = {
            id: e ? e.id : data.id,
            type: data.type,
            institution: data.institution,
            current_balance: currentBalance,
            credit_limit: creditLimit || undefined,
            csv_source: data.csv_source,
            invert_positive_charges: !!data.invert_positive_charges,
            simplefin_id: simplefinId || null
          };
          // An edit must not reset how far the account has been imported, or the
          // next import would re-offer everything already in the ledger.
          patch.last_imported_through = e ? e.last_imported_through || null : null;
          this.onSubmit(patch);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class AddRevolvingDebtModal extends Modal {
  constructor(app, creditCardAccounts, onSubmit) {
    super(app);
    this.creditCardAccounts = creditCardAccounts;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Add Credit Card Terms" });

    if (this.creditCardAccounts.length === 0) {
      contentEl.createEl("p", {
        text: "No credit card accounts found yet — run 'Add Account' first and set its type to Credit Card."
      });
      return;
    }

    const data = {
      account_id: this.creditCardAccounts[0].id,
      current_balance: "",
      statement_balance: "",
      apr: "",
      min_payment_due: "",
      due_date: ""
    };

    new Setting(contentEl).setName("Which credit card").addDropdown((d) => {
      this.creditCardAccounts.forEach((a) => d.addOption(a.id, `${a.institution} (${a.id})`));
      d.onChange((v) => (data.account_id = v));
    });
    const moneySetting = (name, key, opts = {}, desc = null) => {
      const setting = new Setting(contentEl).setName(name);
      if (desc) setting.setDesc(desc);
      setting.addText((t) => bindMoneyInput(t, setting, opts).onChange((v) => (data[key] = v)));
    };
    moneySetting("Current balance", "current_balance");
    moneySetting(
      "Statement balance",
      "statement_balance",
      {},
      "What was owed as of the last statement — this is what your minimum payment is based on"
    );
    moneySetting("APR (%)", "apr", { percent: true });
    moneySetting("Minimum payment due", "min_payment_due");
    new Setting(contentEl)
      .setName("Due date")
      .addText((t) => bindDateInput(t, data.due_date).onChange((v) => (data.due_date = v)));

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save")
        .setCta()
        .onClick(() => {
          const current = requireMoney(data.current_balance, "Current balance", { optional: true });
          if (current == null) return;
          const statement = requireMoney(data.statement_balance, "Statement balance", { optional: true });
          if (statement == null) return;
          const apr = requireMoney(data.apr, "APR", { percent: true, optional: true });
          if (apr == null) return;
          const minimum = requireMoney(data.min_payment_due, "Minimum payment due", { optional: true });
          if (minimum == null) return;
          this.close();
          this.onSubmit({
            account_id: data.account_id,
            current_balance: current,
            statement_balance: statement,
            apr,
            min_payment_due: minimum,
            due_date: data.due_date
          });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class AccountPickerModal extends FuzzySuggestModal {
  constructor(app, accounts, onChoose) {
    super(app);
    this.accounts = accounts;
    this.onChoose = onChoose;
  }
  getItems() {
    return this.accounts;
  }
  getItemText(item) {
    return `${item.institution} — ${item.id} (${item.type})`;
  }
  onChooseItem(item) {
    this.onChoose(item);
  }
}

class FixedExpensePickerModal extends FuzzySuggestModal {
  constructor(app, expenses, onChoose) {
    super(app);
    this.expenses = expenses;
    this.onChoose = onChoose;
  }
  getItems() {
    return this.expenses;
  }
  getItemText(item) {
    return `${item.name} — $${item.amount.toFixed(2)} (due day ${item.due_day_of_month})`;
  }
  onChooseItem(item) {
    this.onChoose(item);
  }
}

class MarkPaidModal extends Modal {
  constructor(app, expense, defaultDate, onSubmit, plugin, rules = []) {
    super(app);
    this.expense = expense;
    this.defaultDate = defaultDate;
    this.onSubmit = onSubmit;
    // The candidate list depends on the due date, and the due date is editable,
    // so the modal loads candidates itself rather than being handed a snapshot
    // that goes stale the moment the user retypes the date.
    this.plugin = plugin;
    this.rules = rules;
    this.candidates = [];
    this.chosenTx = null;
    this.paidForDate = defaultDate;
    this.loadToken = 0;
    this.reloadTimer = null;
  }

  static get DATE_HINT() {
    return "Pick the due date this payment covers.";
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: `Mark Paid: ${this.expense.name}` });

    new Setting(contentEl)
      .setName("This payment covers the due date of")
      .setDesc(
        "Defaults to the next upcoming due date for this expense. Change it if you're " +
          "catching up a different cycle — the transaction list below follows it."
      )
      .addText((t) =>
        bindDateInput(t, this.defaultDate).onChange((v) => {
          this.paidForDate = v;
          // Invalidate SYNCHRONOUSLY with the edit. Only the lookup is worth
          // debouncing; the stale state is not. Deferring this too left the
          // previous cycle's list on screen and still selected during the wait,
          // so pressing Mark Paid inside that window filed the newly typed date
          // against the old cycle's transaction.
          this.loadToken++;
          this.chosenTx = null;
          this.candidates = [];

          const valid = isISODateString(v);
          this.renderCandidates(
            valid ? "Loading transactions…" : MarkPaidModal.DATE_HINT
          );

          if (this.reloadTimer) clearTimeout(this.reloadTimer);
          // The field fires on every keystroke, so a half-typed date would
          // otherwise hit the vault repeatedly.
          if (valid) this.reloadTimer = setTimeout(() => this.reloadCandidates(), 250);
        })
      );

    contentEl.createEl("h3", { text: "Which transaction was it?" });
    contentEl.createEl("p", {
      text:
        "Linking the real transaction is what stops it being counted twice — once as this bill, " +
        "and again out of your spending allowance. Closest amounts are listed first. " +
        "You can skip this, but then the payment will come out of your allowance.",
      cls: "budget-muted budget-apply-scope"
    });

    this.listEl = contentEl.createDiv({ cls: "budget-apply-list" });
    this.renderCandidates(
      isISODateString(this.paidForDate) ? "Loading transactions…" : MarkPaidModal.DATE_HINT
    );

    new Setting(contentEl)
      .addButton((b) =>
        b
          .setButtonText("Mark Paid")
          .setCta()
          .onClick(() => {
            // Submitting a blank or impossible date used to write it straight to
            // last_paid_date, which either did nothing or set a due date that no
            // cycle could ever match.
            if (!isISODateString(this.paidForDate)) {
              new Notice(MarkPaidModal.DATE_HINT);
              return;
            }
            this.close();
            this.onSubmit(this.paidForDate, this.chosenTx);
          })
      )
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));

    this.reloadCandidates();
  }

  async reloadCandidates() {
    const date = this.paidForDate;
    if (!isISODateString(date)) {
      this.loadToken++;
      this.candidates = [];
      this.chosenTx = null;
      this.renderCandidates(MarkPaidModal.DATE_HINT);
      return;
    }
    // Out-of-order responses: a slow load for an earlier date must not overwrite
    // the list for the date the user has since typed.
    const token = ++this.loadToken;
    const list = await this.plugin.fixedPaymentCandidates(this.expense, date);
    if (token !== this.loadToken || !this.listEl) return;
    this.candidates = list;
    // A transaction picked for one cycle shouldn't stay selected for another.
    if (this.chosenTx && !list.some((c) => c.id === this.chosenTx.id)) this.chosenTx = null;
    this.renderCandidates();
  }

  renderCandidates(emptyMessage) {
    if (!this.listEl) return;
    this.listEl.empty();

    if (!this.candidates.length) {
      const hidden = this.candidates.accountedElsewhere || 0;
      this.listEl.createEl("p", {
        text:
          emptyMessage ||
          (hidden
            ? `No matching payment found in this date range. ${hidden} nearby transaction${hidden === 1 ? " is" : "s are"} already accounted for elsewhere \u2014 as a debt payment, a subscription, or something you'll need to buy.`
            : "No matching payment found in this date range. Import the statement first, or mark it paid without linking."),
        cls: "budget-muted"
      });
      return;
    }

    const rows = [];
    this.candidates.forEach((t) => {
      const row = this.listEl.createDiv({ cls: "budget-apply-row" });
      const cb = row.createEl("input", { type: "radio" });
      cb.name = "budget-fixed-link";
      if (this.chosenTx && this.chosenTx.id === t.id) {
        cb.checked = true;
        row.addClass("budget-apply-chosen");
      }
      cb.onchange = () => {
        if (cb.checked) this.chosenTx = t;
        rows.forEach((r) => r.row.toggleClass("budget-apply-chosen", r.cb === cb));
      };
      rows.push({ row, cb });

      const exact = Math.abs(Math.abs(t.amount) - Math.abs(this.expense.amount || 0)) < 0.005;
      const label = row.createDiv({ cls: "budget-apply-label" });
      label.createDiv({ text: displayMerchant(t.merchant_raw, this.rules) }).setAttr("title", t.merchant_raw);
      const meta = label.createDiv({ cls: "budget-apply-meta" });
      meta.createSpan({ text: t.date });
      meta.createSpan({ text: t.resolved_category || "Uncategorized" });
      if (exact) meta.createSpan({ text: "exact amount", cls: "budget-badge budget-badge-pinned" });
      row.createSpan({ text: `$${Math.abs(t.amount).toFixed(2)}`, cls: "budget-amount" });
    });
  }

  onClose() {
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    // Invalidate any load still in flight so it can't touch a torn-down DOM.
    this.loadToken++;
    this.listEl = null;
    this.contentEl.empty();
  }
}

class OverrideModal extends Modal {
  constructor(app, tx, existingLabels, onSubmit, rules = []) {
    super(app);
    this.tx = tx;
    this.existingLabels = existingLabels;
    this.onSubmit = onSubmit;
    this.rules = rules;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Move this transaction" });
    contentEl.createEl("p", {
      text: `${this.tx.date}  ${displayMerchant(this.tx.merchant_raw, this.rules)}  $${Math.abs(this.tx.amount).toFixed(2)}`,
      cls: "budget-muted"
    });
    contentEl.createEl("p", {
      text: "This only changes this one transaction \u2014 it won't touch the merchant's usual rule.",
      cls: "budget-muted"
    });

    let selected = "";
    let typed = "";
    if (this.existingLabels.length > 0) {
      new Setting(contentEl).setName("Move to existing category").addDropdown((d) => {
        d.addOption("", "— choose —");
        sortCategoriesByUse(this.existingLabels).forEach((l) => d.addOption(l, l));
        d.onChange((v) => (selected = v));
      });
    }
    new Setting(contentEl).setName("Or type a new category").addText((t) => t.onChange((v) => (typed = v)));

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Move")
        .setCta()
        .onClick(() => {
          const label = (typed && typed.trim()) || selected;
          if (!label) {
            new Notice("Pick a category from the dropdown, or type a new one.");
            return; // keep the modal open so the choice isn't lost
          }
          this.close();
          this.onSubmit(label);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// One dialog for what used to be five buttons on every category row: its name
// and how it counts. Exactly one type at a time, so a category can't be both a
// transfer and a necessity.
const CATEGORY_KINDS = [
  ["spending", "Spending", "Draws down your spending allowance."],
  ["variable_necessity", "Variable necessity", "Unavoidable and regular, like gas. Projected ahead from your purchases and reserved."],
  ["scheduled_bill", "Scheduled bill", "A recurring bill the plugin has no other record of. Stays out of your allowance."],
  ["necessary_expense", "Necessary expense", "Unavoidable but one-off, like an oil change. Stays out of your allowance; nothing is projected or reserved."],
  ["transfer", "Transfer", "Money moving between your own accounts."]
];

class CategorySettingsModal extends Modal {
  constructor(app, category, allNames, onSave) {
    super(app);
    this.category = category;
    this.allNames = allNames;
    this.onSave = onSave;
  }
  onOpen() {
    const { contentEl } = this;
    const c = this.category;
    contentEl.createEl("h2", { text: `\u201c${c.name}\u201d` });

    let name = c.name;
    let kind = categoryKindOf(c);
    let minAmount = c.variableMinAmount || 0;

    const warnEl = contentEl.createEl("p", { cls: "budget-muted budget-merge-warning" });
    warnEl.style.display = "none";
    const refreshWarning = () => {
      const trimmed = name.trim();
      const collides = trimmed && trimmed !== c.name && this.allNames.includes(trimmed);
      if (collides) {
        warnEl.setText(
          `\u201c${trimmed}\u201d already exists \u2014 saving will MERGE these two categories into one. This can't be undone automatically.`
        );
        warnEl.style.display = "";
      } else {
        warnEl.style.display = "none";
      }
    };

    new Setting(contentEl).setName("Name").addText((t) =>
      t.setValue(name).onChange((v) => {
        name = v;
        refreshWarning();
      })
    );

    const hintEl = contentEl.createEl("p", { cls: "budget-muted budget-cat-kind-hint" });
    let minSetting = null;
    const refreshKind = () => {
      const row = CATEGORY_KINDS.find((k) => k[0] === kind);
      hintEl.setText(row ? row[2] : "");
      if (minSetting) minSetting.settingEl.toggleClass("budget-hidden", kind !== "variable_necessity");
    };

    new Setting(contentEl).setName("Treat as").addDropdown((dd) => {
      CATEGORY_KINDS.forEach(([k, label]) => dd.addOption(k, label));
      dd.setValue(kind).onChange((v) => {
        kind = v;
        refreshKind();
      });
    });
    contentEl.appendChild(hintEl);

    minSetting = new Setting(contentEl).setName("Ignore purchases under").addText((t) => {
      t.setPlaceholder("$0");
      t.setValue(minAmount ? String(minAmount) : "");
      bindMoneyInput(t, null);
      t.onChange((v) => {
        const r = parseMoneyInput(v);
        if (r.ok) minAmount = r.empty ? 0 : r.value;
      });
    });
    refreshKind();

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save")
        .setCta()
        .onClick(() => {
          const trimmed = name.trim();
          if (!trimmed) {
            new Notice("Category name can't be empty.");
            return;
          }
          if (trimmed === "Uncategorized") {
            new Notice("\u201cUncategorized\u201d is reserved \u2014 pick a different name.");
            return;
          }
          this.close();
          this.onSave({ name: trimmed, kind, minAmount: round2(minAmount || 0) });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class RenameCategoryModal extends Modal {
  constructor(app, category, allNames, onSubmit) {
    super(app);
    this.category = category;
    this.allNames = allNames;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    const c = this.category;
    contentEl.createEl("h2", { text: `Rename \u201c${c.name}\u201d` });

    const usage = [];
    if (c.ruleCount) usage.push(`${c.ruleCount} rule${c.ruleCount === 1 ? "" : "s"}`);
    if (c.txCount) usage.push(`${c.txCount} transaction${c.txCount === 1 ? "" : "s"}`);
    if (c.overrideCount) usage.push(`${c.overrideCount} one-off override${c.overrideCount === 1 ? "" : "s"}`);
    contentEl.createEl("p", {
      text: usage.length ? `Used by ${usage.join(", ")}. All of them will be updated.` : "Not used by anything yet.",
      cls: "budget-muted"
    });

    let newName = c.name;
    const warnEl = contentEl.createEl("p", { cls: "budget-muted budget-merge-warning" });
    warnEl.style.display = "none";

    const refreshWarning = () => {
      const trimmed = newName.trim();
      const collides = trimmed && trimmed !== c.name && this.allNames.includes(trimmed);
      if (collides) {
        warnEl.setText(
          `\u201c${trimmed}\u201d already exists \u2014 saving will MERGE these two categories into one. This can't be undone automatically.`
        );
        warnEl.style.display = "";
      } else {
        warnEl.style.display = "none";
      }
    };

    new Setting(contentEl)
      .setName("New name")
      .addText((t) =>
        t.setValue(newName).onChange((v) => {
          newName = v;
          refreshWarning();
        })
      );

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Rename")
        .setCta()
        .onClick(() => {
          const trimmed = newName.trim();
          if (!trimmed) {
            new Notice("Category name can't be empty.");
            return;
          }
          if (trimmed === "Uncategorized") {
            new Notice("\u201cUncategorized\u201d is reserved \u2014 pick a different name.");
            return;
          }
          if (trimmed === c.name) {
            this.close();
            return;
          }
          this.close();
          this.onSubmit(trimmed);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class EditBalanceModal extends Modal {
  constructor(app, debt, onSubmit, transactions = null) {
    super(app);
    this.debt = debt;
    this.onSubmit = onSubmit;
    this.transactions = transactions;
  }
  onOpen() {
    const { contentEl } = this;
    const d = this.debt;
    const isInstallment = !!d.provider;
    contentEl.createEl("h2", { text: `Edit balance: ${debtLabel(d)}` });

    const appliedCount = (d.applied_payments || []).length;
    const cardState = !isInstallment && this.transactions ? cardBalanceState(d, this.transactions) : null;
    const shown = cardState ? cardState.balance : debtBalance(d);

    contentEl.createEl("p", {
      text:
        `Tracker currently shows $${shown.toFixed(2)}` +
        (cardState && cardState.derived
          ? ` (anchor $${cardState.anchor.toFixed(2)} from ${cardState.since}, plus $${cardState.charges.toFixed(2)} charged and less $${cardState.payments.toFixed(2)} paid since).`
          : appliedCount
            ? ` (anchor $${d.balance_anchor.amount.toFixed(2)} minus ${appliedCount} applied payment${appliedCount === 1 ? "" : "s"}).`
            : ".") +
        " Saving here resets the baseline to whatever you enter and clears the applied-payment history, so the tracker matches reality again.",
      cls: "budget-muted"
    });

    if (cardState) {
      contentEl.createEl("p", {
        text:
          "Enter the balance your card shows right now. It re-anchors to today, so only activity imported " +
          "after today counts toward it \u2014 anything already in that figure won't be added again.",
        cls: "budget-muted budget-apply-scope"
      });
    }

    let value = String(shown.toFixed(2));
    let installments = String(remainingInstallments(d));
    let balanceText = null;

    if (isInstallment) {
      new Setting(contentEl)
        .setName("Remaining installments")
        .setDesc(`At $${(d.installment_amount || 0).toFixed(2)} each.`)
        .addText((t) =>
          t.setValue(installments).onChange((v) => {
            installments = v;
            const n = parseInt(v);
            if (!isNaN(n)) {
              value = String((n * (d.installment_amount || 0)).toFixed(2));
              // The balance field shows what Save will store. It used to keep
              // showing the old figure while Save quietly used the new one.
              if (balanceText) {
                balanceText.setValue(value);
                balanceText.moneyCheck();
              }
            }
          })
        );
    }

    const balanceSetting = new Setting(contentEl).setName(
      isInstallment ? "Or set the remaining balance directly" : "Current balance owed"
    );
    balanceSetting.addText((t) => {
      balanceText = bindMoneyInput(t, balanceSetting).setValue(value).onChange((v) => (value = v));
    });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save balance")
        .setCta()
        .onClick(() => {
          const n = requireMoney(value, "Balance");
          if (n == null) return;
          this.close();
          this.onSubmit(round2(n));
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// Everything you've told it to stop suggesting, each with a way to bring it back.
class DismissedModal extends Modal {
  constructor(app, items, rules, onBringBack) {
    super(app);
    this.items = items;
    this.rules = rules || [];
    this.onBringBack = onBringBack;
  }
  onOpen() {
    this.draw();
  }
  draw() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "Dismissed suggestions" });
    if (!this.items.length) {
      contentEl.createEl("p", { text: "Nothing dismissed.", cls: "budget-muted" });
      return;
    }
    const money = (t) => (t.amount > 0 ? `+$${t.amount.toFixed(2)}` : `-$${Math.abs(t.amount).toFixed(2)}`);
    const name = (t) => displayMerchant(t.merchant_raw, this.rules);
    const groups = [
      ["transfer", "Not transfers"],
      ["duplicate", "Not duplicates"],
      ["payment", "Kept out of debt payments"]
    ];
    groups.forEach(([kind, title]) => {
      const mine = this.items.filter((i) => i.kind === kind);
      if (!mine.length) return;
      contentEl.createEl("h4", { text: title });
      mine.forEach((item) => {
        const row = contentEl.createDiv({ cls: "budget-apply-row" });
        const label = row.createDiv({ cls: "budget-apply-label" });
        item.rows.forEach((t) => {
          label.createDiv({ text: `${name(t)} \u00b7 ${money(t)}` });
        });
        const meta = label.createDiv({ cls: "budget-apply-meta" });
        meta.createSpan({ text: item.rows.map((t) => t.date || "pending").join(" \u00b7 ") });
        if (item.why) meta.createSpan({ text: item.why, cls: "budget-badge budget-badge-empty" });
        const back = row.createEl("button", { text: "Bring back", cls: "budget-btn" });
        back.setAttr("title", "Let it be suggested again");
        back.onclick = async () => {
          const next = await this.onBringBack(item);
          if (!next) return;
          this.items = next;
          this.draw();
        };
      });
    });
  }
  onClose() {
    this.contentEl.empty();
  }
}

// What's been applied to one debt, newest first, each with Undo.
// One applied payment's amount and date, and for a loan whether it was extra
// toward principal.
class EditAppliedPaymentModal extends Modal {
  constructor(app, entry, isLoanDebt, onSubmit) {
    super(app);
    this.entry = entry || {};
    this.isLoanDebt = !!isLoanDebt;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.entry;
    contentEl.createEl("h2", { text: "Edit payment" });
    const d = { amount: String(Math.abs(Number(e.amount) || 0).toFixed(2)), date: e.date || "", extra: !!e.extra };
    const amountSetting = new Setting(contentEl).setName("Amount");
    amountSetting.addText((t) => bindMoneyInput(t, amountSetting).setValue(d.amount).onChange((v) => (d.amount = v)));
    new Setting(contentEl).setName("Date").addText((t) => bindDateInput(t, d.date).onChange((v) => (d.date = v)));
    if (this.isLoanDebt) {
      new Setting(contentEl).setName("Extra toward principal").addToggle((tg) => tg.setValue(d.extra).onChange((v) => (d.extra = v)));
    }
    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save")
        .setCta()
        .onClick(() => {
          const amount = requireMoney(d.amount, "Amount");
          if (amount == null) return;
          if (!(amount > 0)) {
            new Notice("Amount must be above 0.");
            return;
          }
          const date = normalizeDate(d.date || "");
          if (!isISODateString(date)) {
            new Notice("Enter a date.");
            return;
          }
          this.close();
          this.onSubmit(Object.assign({ amount, date }, this.isLoanDebt ? { extra: d.extra } : {}));
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class ApplyPaymentModal extends Modal {
  constructor(app, debt, candidates, onSubmit, rules = [], categoryMeta = [], onReviewChange = null, transactions = null, ownership = null) {
    super(app);
    this.transactions = transactions;
    this.ownership = ownership;
    this.debt = debt;
    this.candidates = candidates.slice();
    this.onSubmit = onSubmit;
    this.rules = rules;
    this.categoryMeta = categoryMeta;
    this.onReviewChange = onReviewChange;
  }
  onOpen() {
    const { contentEl } = this;
    const d = this.debt;
    contentEl.createEl("h2", { text: `Apply payments: ${debtLabel(d)}` });
    const cardMode = isRevolvingDebt(d) && this.transactions;
    const liveBalance = cardMode ? cardBalanceState(d, this.transactions).balance : debtBalance(d);

    contentEl.createEl("p", {
      text: cardMode
        ? `Current balance $${liveBalance.toFixed(2)}, taken from this card's own imported activity. ` +
          `Applying a payment here credits it against this cycle's minimum \u2014 it does not reduce the balance, because the card's ledger already records the payment as a credit. Counting both would subtract it twice.`
        : `Current balance $${liveBalance.toFixed(2)}. Tick payments that still need to reduce this balance. ` +
          `Applied transactions are normally hidden by transaction id; if an older or reconciled import reappears even though the balance already reflects it, use \u201cAlready applied\u201d instead of applying it again.`,
      cls: "budget-muted"
    });

    const catList = [...debtPaymentCategories(d, this.categoryMeta)].join(", ");
    contentEl.createEl("p", {
      text: `Showing transactions categorized as: ${catList}. Uncategorized ones are included in case a real payment hasn't been labeled yet \u2014 they're marked and listed last. Routine spending (groceries, gas, retail) is never shown.`,
      cls: "budget-muted budget-apply-scope"
    });

    if (this.candidates.length === 0) {
      const hidden = this.candidates.accountedElsewhere || 0;
      contentEl.createEl("p", {
        text: hidden
          ? `No unmatched payments found. ${hidden} nearby transaction${hidden === 1 ? " is" : "s are"} already accounted for elsewhere \u2014 as a bill, a subscription, or something you'll need to buy.`
          : "No unapplied payments found in those categories since this balance was set.",
        cls: "budget-muted"
      });
    }

    const chosen = new Set();
    const totalEl = contentEl.createEl("p", { cls: "budget-muted budget-apply-total" });
    // For a loan: whether what's picked is extra toward principal (so next
    // month is still due) or the payment itself. Suggested — this month already
    // paid, and an amount that isn't an installment — until you set it.
    const loan = isLoan(d);
    const extraState = { value: false, touched: false, toggle: null };
    const pickedNow = () => this.candidates.filter((c) => chosen.has(c.id));
    const suggestExtra = () => loanExtraSuggested(d, pickedNow());
    const refreshTotal = () => {
      const picked = pickedNow();
      const sum = picked.reduce((s, c) => s + Math.abs(c.amount), 0);
      if (loan && !extraState.touched) {
        extraState.value = suggestExtra();
        if (extraState.toggle) extraState.toggle.setValue(extraState.value);
      }
      // A loan's balance falls by the principal part only; the rest is interest.
      const after = loan
        ? loanState(Object.assign({}, d, { applied_payments: (d.applied_payments || []).concat(picked.map((c) => ({ amount: Math.abs(c.amount), date: c.date, extra: extraState.value || undefined }))) })).balance
        : debtBalance(Object.assign({}, d, { applied_payments: (d.applied_payments || []).concat(picked.map((c) => ({ amount: Math.abs(c.amount), date: c.date }))) }));
      totalEl.setText(
        sum <= 0
          ? "Nothing selected yet."
          : cardMode
            ? `Crediting $${sum.toFixed(2)} against this cycle's minimum.`
            : `Applying $${sum.toFixed(2)} \u2192 new balance $${after.toFixed(2)}`
      );
    };
    refreshTotal();

    const list = contentEl.createDiv({ cls: "budget-apply-list" });

    const renderRow = (t, startChecked = false) => {
      const row = list.createDiv({ cls: "budget-apply-row" });
      const cb = row.createEl("input", { type: "checkbox" });
      if (startChecked) cb.checked = true;
      cb.onchange = () => {
        if (cb.checked) chosen.add(t.id);
        else chosen.delete(t.id);
        refreshTotal();
      };
      const isUnknown = (t.resolved_category || "Uncategorized") === "Uncategorized";
      if (isUnknown) row.addClass("budget-apply-unknown");

      const label = row.createDiv({ cls: "budget-apply-label" });
      label.createDiv({ text: displayMerchant(t.merchant_raw, this.rules) }).setAttr("title", t.merchant_raw);
      const meta = label.createDiv({ cls: "budget-apply-meta" });
      meta.createSpan({ text: t.date });
      if (isUnknown) {
        meta.createSpan({ text: "uncategorized", cls: "budget-badge budget-badge-empty" });
      } else {
        meta.createSpan({ text: t.resolved_category });
      }
      row.createSpan({ text: `$${Math.abs(t.amount).toFixed(2)}`, cls: "budget-amount" });

      const appliedBtn = row.createEl("button", { text: "Already applied", cls: "budget-btn" });
      appliedBtn.setAttr(
        "title",
        "This really was a debt payment, but the current balance already reflects it. Hide it from future suggestions without reducing the balance again."
      );
      appliedBtn.onclick = async () => {
        const all = await readJSON(this.app, FILES.transactions, []);
        const idx = findTxIndex(all, t);
        if (idx < 0) {
          new Notice("Couldn’t find that transaction in the saved ledger, so nothing was changed. Refresh and try again.", 9000);
          return;
        }

        // Keep this distinct from `excluded_from_debt_payments`: the latter
        // means it was never a debt payment. This status means it WAS a payment
        // but must not be applied again because the balance already includes it.
        all[idx].debt_payment_review_status = "already_applied";
        all[idx].debt_payment_debt_key = debtKey(this.debt);
        all[idx].debt_payment_reviewed_at = todayLocal();
        delete all[idx].excluded_from_debt_payments;
        await writeJSON(this.app, FILES.transactions, all);

        chosen.delete(t.id);
        this.candidates = this.candidates.filter((c) => c.id !== t.id);
        row.remove();
        refreshTotal();
        if (this.onReviewChange) await this.onReviewChange();
        new Notice(
          `Marked as already applied to ${debtLabel(this.debt)} without changing the balance: ${displayMerchant(t.merchant_raw, this.rules)}`
        );
        if (this.candidates.length === 0) {
          list.createEl("p", { text: "Nothing left to review.", cls: "budget-muted" });
        }
      };

      const dismissBtn = row.createEl("button", { text: "Not a payment", cls: "budget-btn budget-btn-dismiss" });
      dismissBtn.setAttr("title", "Hide this from debt payment suggestions permanently");
      dismissBtn.onclick = async () => {
        const all = await readJSON(this.app, FILES.transactions, []);
        const idx = findTxIndex(all, t);
        if (idx < 0) {
          new Notice("Couldn’t find that transaction in the saved ledger, so nothing was changed. Refresh and try again.", 9000);
          return;
        }
        all[idx].excluded_from_debt_payments = true;
        await writeJSON(this.app, FILES.transactions, all);

        chosen.delete(t.id);
        this.candidates = this.candidates.filter((c) => c.id !== t.id);
        row.remove();
        refreshTotal();
        if (this.onReviewChange) await this.onReviewChange();
        new Notice(`Hidden from debt payment suggestions: ${displayMerchant(t.merchant_raw, this.rules)}`);
        if (this.candidates.length === 0) {
          list.createEl("p", { text: "Nothing left to review.", cls: "budget-muted" });
        }
      };
    };

    this.candidates.slice(0, 40).forEach((t) => renderRow(t));

    // Not everything that paid this debt is labelled, or labelled the way this
    // list looks for. Search every outgoing transaction and add the one you
    // mean; nothing here goes by its category or its amount.
    if (this.transactions) {
      const finder = contentEl.createEl("details", { cls: "budget-apply-find" });
      finder.createEl("summary", { text: "Not listed? Search all transactions" });
      const box = finder.createEl("input", { type: "text", cls: "budget-apply-search" });
      box.setAttr("placeholder", "Merchant, category or amount");
      const results = finder.createDiv({ cls: "budget-apply-results" });
      // Payments from before the balance was set are fine to apply: they count
      // toward the installment they paid, not the balance, which has them.
      const floor = d.balance_anchor && d.balance_anchor.date ? d.balance_anchor.date : null;
      const appliedHere = new Set((d.applied_payments || []).map((p) => p && p.tx_id).filter(Boolean));
      const drawResults = () => {
        results.empty();
        const listed = new Set(this.candidates.map((c) => c.id));
        const found = searchDebits(this.transactions, { query: box.value, excludeIds: new Set([...appliedHere, ...listed]), rules: this.rules });
        if (!found.length) {
          results.createEl("p", { text: "Nothing matches.", cls: "budget-muted" });
          return;
        }
        found.forEach((t) => {
          const row = results.createDiv({ cls: "budget-apply-row" });
          const label = row.createDiv({ cls: "budget-apply-label" });
          label.createDiv({ text: displayMerchant(t.merchant_raw, this.rules) }).setAttr("title", t.merchant_raw || "");
          const meta = label.createDiv({ cls: "budget-apply-meta" });
          meta.createSpan({ text: t.date || "pending" });
          meta.createSpan({ text: t.resolved_category || "Uncategorized" });
          if (floor && t.date && t.date < floor) meta.createSpan({ text: "already in the balance", cls: "budget-badge budget-badge-empty" });
          row.createSpan({ text: `$${Math.abs(t.amount).toFixed(2)}`, cls: "budget-amount" });
          const settled = this.ownership ? this.ownership.settlementOf(t) : null;
          if (settled) {
            row.createSpan({ text: `counts toward ${settled.label || "something else"}`, cls: "budget-muted" });
            return;
          }
          const add = row.createEl("button", { text: "Add", cls: "budget-btn" });
          add.onclick = () => {
            this.candidates.push(t);
            chosen.add(t.id);
            renderRow(t, true);
            refreshTotal();
            drawResults();
          };
        });
      };
      box.addEventListener("input", drawResults);
      finder.addEventListener("toggle", () => {
        if (finder.open) drawResults();
      });
      if (floor) finder.createEl("p", { text: `Before ${formatShortDate(floor)} it counts toward the installment, not the balance.`, cls: "budget-muted budget-apply-scope" });
      // With nothing suggested, the search is the way in.
      if (!this.candidates.length) {
        finder.open = true;
        drawResults();
      }
    }

    if (loan) {
      new Setting(contentEl)
        .setName("Extra toward principal")
        .setDesc("Next month's payment is still due. Leave it off for a regular payment, early or not.")
        .addToggle((tg) => {
          extraState.toggle = tg;
          tg.setValue(extraState.value).onChange((v) => {
            extraState.value = v;
            extraState.touched = true;
            refreshTotal();
          });
        });
    }

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Apply selected")
        .setCta()
        .onClick(() => {
          const picked = this.candidates.filter((c) => chosen.has(c.id));
          if (picked.length === 0) {
            new Notice("Select at least one payment.");
            return;
          }
          this.close();
          this.onSubmit(picked, { extra: loan && extraState.value });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class RenameSubscriptionModal extends Modal {
  constructor(app, group, allTx, onSubmit, rules = []) {
    super(app);
    this.group = group;
    this.allTx = allTx;
    this.onSubmit = onSubmit;
    this.rules = rules || [];
  }
  onOpen() {
    const { contentEl } = this;
    const g = this.group;
    contentEl.createEl("h2", { text: `Rename: ${g.key}` });

    let nickname = g.matchedRule && g.matchedRule.display_name ? g.matchedRule.display_name : g.key;
    let pattern = g.matchedRule ? g.matchedRule.merchant_pattern : commonBaseName(g.rawSamples) || g.key;

    if (g.rawSamples.length > 1) {
      const det = contentEl.createEl("details", { cls: "budget-raw-samples" });
      det.createEl("summary", { text: `${g.rawSamples.length} raw descriptions in this group` });
      g.rawSamples.slice(0, 12).forEach((r) => det.createEl("div", { text: r, cls: "budget-sub-meta" }));
    }

    new Setting(contentEl)
      .setName("Display nickname")
      .setDesc("Clean name shown everywhere, e.g. \u201cKindle Unlimited\u201d or \u201cGoogle \u2014 Relay for Reddit\u201d.")
      .addText((t) => t.setValue(nickname).onChange((v) => (nickname = v)));

    const patternSetting = new Setting(contentEl)
      .setName("Pattern to match")
      .setDesc("Widen this to pull in charges that are currently splitting into separate groups.");
    const refreshReach = bindPatternReach(patternSetting, {
      transactions: this.allTx,
      rules: this.rules,
      selfIndex: ruleIndexOf(this.rules, g.matchedRule)
    });
    patternSetting.addText((t) =>
      t.setValue(pattern).onChange((v) => {
        pattern = v;
        refreshReach(pattern);
      })
    );
    refreshReach(pattern);

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save nickname")
        .setCta()
        .onClick(() => {
          if (!nickname.trim()) {
            new Notice("Give it a display name.");
            return;
          }
          if (!pattern.trim()) {
            new Notice("A pattern is required so future charges match too.");
            return;
          }
          this.close();
          this.onSubmit({ nickname: nickname.trim(), pattern: pattern.trim() });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class SavingsGoalModal extends Modal {
  // `accountChoices` is goalAccountChoices(...): the savings accounts this goal
  // may follow. With none, the account setting isn't shown at all.
  constructor(app, onSubmit, existing = null, { accountChoices = [], checkingChoice = null } = {}) {
    super(app);
    this.onSubmit = onSubmit;
    this.existing = existing;
    this.accountChoices = accountChoices || [];
    // The checking account, as somewhere to set money aside by hand.
    this.checkingChoice = checkingChoice;
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.existing;
    const isEdit = !!(e && e.id);
    contentEl.createEl("h2", { text: isEdit ? `Edit goal: ${e.name}` : "New savings goal" });
    const d = {
      name: e ? e.name : "",
      target_amount: e ? String(e.target_amount || "") : "",
      saved_amount: e ? String(e.saved_amount || 0) : "0",
      target_date: e ? e.target_date || "" : "",
      account_id: e ? e.account_id || "" : "",
      track_from: e ? e.track_from || "" : "",
      in_checking: !!(e && e.in_checking === true)
    };

    new Setting(contentEl)
      .setName("Goal name")
      .setDesc("e.g. Emergency Fund, Car Repairs, Vet Bill")
      .addText((t) => t.setValue(d.name).onChange((v) => (d.name = v)));
    const targetSetting = new Setting(contentEl).setName("Target amount");
    targetSetting.addText((t) =>
      bindMoneyInput(t, targetSetting).setValue(d.target_amount).onChange((v) => (d.target_amount = v))
    );
    const savedSetting = new Setting(contentEl).setName("Already saved").setDesc("What's set aside for this today.");
    savedSetting.addText((t) =>
      bindMoneyInput(t, savedSetting).setValue(d.saved_amount).onChange((v) => (d.saved_amount = v))
    );
    new Setting(contentEl)
      .setName("Target date (optional)")
      .setDesc("Used to suggest a per-paycheck pace.")
      .addText((t) => bindDateInput(t, d.target_date).onChange((v) => (d.target_date = v)));

    // Optional: the savings account the goal's money lives in. Its transfers
    // then count toward the goal without logging each one by hand.
    const choices = this.accountChoices.slice();
    if (d.account_id && !choices.some((c) => c.id === d.account_id)) {
      choices.unshift({ id: d.account_id, label: `${d.account_id} (no longer in your accounts)`, others: [] });
    }
    let fromSetting = null;
    let fromInput = null;
    let hint = null;
    const IN_CHECKING = "__checking__";
    // A goal already kept in checking stays choosable even if the account is gone.
    const checking = this.checkingChoice || (d.in_checking ? { label: "Your checking account" } : null);
    const showFrom = () => fromSetting && fromSetting.settingEl.toggleClass("budget-hidden", !d.account_id);
    const showHint = () => hint && hint.toggleClass("budget-hidden", !d.in_checking);
    if (choices.length || checking) {
      new Setting(contentEl)
        .setName("Savings account (optional)")
        .setDesc(
          "Transfers into and out of this account count toward the goal. If other goals use the same account, you'll pick the goal for each transfer."
        )
        .addDropdown((dd) => {
          dd.addOption("", "None — I'll log contributions myself");
          if (checking) dd.addOption(IN_CHECKING, `${checking.label} — set aside here`);
          choices.forEach((c) => dd.addOption(c.id, c.label + (c.others.length ? ` (also ${c.others.join(", ")})` : "")));
          dd.setValue(d.in_checking ? IN_CHECKING : d.account_id).onChange((v) => {
            if (v === IN_CHECKING) {
              d.in_checking = true;
              d.account_id = "";
              d.track_from = "";
            } else {
              d.in_checking = false;
              // A new account starts counting today unless you say otherwise:
              // its older history is money that was there before this goal.
              if (v && v !== (e && e.account_id)) d.track_from = todayLocal();
              if (!v) d.track_from = "";
              d.account_id = v;
            }
            if (fromInput) fromInput.setValue(d.track_from);
            showFrom();
            showHint();
          });
        });
      hint = contentEl.createEl("p", { text: "Held back from what you can spend. You add and take out funds yourself.", cls: "budget-muted" });
      showHint();
      fromSetting = new Setting(contentEl)
        .setName("Count transfers from")
        .setDesc("Transfers on or after this date count toward the goal. Set it earlier to include ones already imported.")
        .addText((t) => {
          fromInput = bindDateInput(t, d.track_from).onChange((v) => (d.track_from = v));
        });
      showFrom();
    }

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(isEdit ? "Save changes" : "Create goal")
        .setCta()
        .onClick(() => {
          if (!d.name.trim()) {
            new Notice("Give the goal a name.");
            return;
          }
          const target = requireMoney(d.target_amount, "Target amount");
          if (target == null) return;
          if (target <= 0) {
            new Notice("Target amount must be greater than 0.");
            return;
          }
          const saved = requireMoney(d.saved_amount, "Already saved", { optional: true });
          if (saved == null) return;
          const date = d.target_date.trim() ? normalizeDate(d.target_date.trim()) : "";
          if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            new Notice("Pick a target date, or leave it blank.");
            return;
          }
          let from = null;
          if (d.account_id) {
            from = String(d.track_from || "").trim() ? normalizeDate(String(d.track_from).trim()) : todayLocal();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) {
              new Notice("Pick the date to count transfers from.");
              return;
            }
          }
          this.close();
          const payload = {
            name: d.name.trim(),
            target_amount: round2(target),
            saved_amount: round2(saved),
            target_date: date || null,
            account_id: d.account_id || null,
            track_from: from
          };
          // Said when it's on, and when it's being turned off.
          if (d.in_checking || (e && e.in_checking)) payload.in_checking = !!d.in_checking;
          this.onSubmit(payload);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// Creates or edits a capped fund: a name, a ceiling, the account it follows and
// where it sits on the Overview. There's no "already saved" and no date — the
// account's balance is what's saved, and a buffer has no finish line.
//
// `choices` come from the plugin (fundAccountChoices) so this modal never reads
// the vault itself; `openBankSync` is how it sends someone to set sync up when
// there is nothing to choose yet.
class CappedFundModal extends Modal {
  constructor(app, { existing = null, choices = [], connected = false, unlinkedLocal = [], openBankSync = null } = {}, onSubmit) {
    super(app);
    this.existing = existing;
    this.choices = choices || [];
    this.unlinkedLocal = unlinkedLocal || [];
    this.connected = connected;
    this.openBankSync = openBankSync;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("budget-fund-modal");
    const e = this.existing;
    contentEl.createEl("h2", { text: e ? `Edit ${e.name}` : "New capped fund" });
    contentEl.createEl("p", {
      text:
        "A fund that follows a savings account. Its balance is the account's balance at each sync, so there's " +
        "nothing to log by hand. It asks for a share of your surplus until it reaches its ceiling, and less the " +
        "closer it gets.",
      cls: "budget-muted"
    });

    const d = {
      name: e ? e.name : "Oopsie Fund",
      target_amount: e && e.target_amount != null ? String(e.target_amount) : "",
      choice: e && e.account_id ? `local:${e.account_id}` : "",
      placement: e ? fundPlacement(e) : "cards"
    };

    new Setting(contentEl)
      .setName("Name")
      .setDesc("Oopsie Fund, Bullshit Balance — whatever you'll recognise.")
      .addText((t) => t.setValue(d.name).onChange((v) => (d.name = v)));

    const capSetting = new Setting(contentEl)
      .setName("Ceiling")
      .setDesc("Where it stops asking for surplus. The account can hold more; the fund just won't ask for it.");
    capSetting.addText((t) => bindMoneyInput(t, capSetting).setValue(d.target_amount).onChange((v) => (d.target_amount = v)));

    const acct = new Setting(contentEl).setName("Account");
    // A savings account already here but not linked may be the one they want.
    // Adding it again from SimpleFIN would import its history twice, so those
    // aren't offered, and this says how to get it listed.
    const waiting = this.unlinkedLocal.length
      ? `${this.unlinkedLocal.join(", ")} ${this.unlinkedLocal.length === 1 ? "is" : "are"} in your accounts but not linked to ` +
        "SimpleFIN, so SimpleFIN accounts aren't offered here \u2014 adding one could import the same history twice. " +
        "Link it under Settings \u2192 Accounts (Edit \u2192 SimpleFIN account) and it will be listed."
      : "";
    if (this.choices.length) {
      acct.setDesc("Use an account that holds only this fund \u2014 all of its balance counts toward the ceiling.");
      acct.addDropdown((dd) => {
        dd.addOption("", "Choose an account\u2026");
        this.choices.forEach((c) => dd.addOption(c.value, c.label));
        dd.setValue(d.choice).onChange((v) => (d.choice = v));
      });
      if (waiting) contentEl.createEl("p", { text: waiting, cls: "budget-muted budget-fund-waiting" });
    } else {
      acct.setDesc(
        waiting ||
          (this.connected
            ? "SimpleFIN hasn't reported an account to use yet. Sync once, then try again."
            : "The balance comes from bank sync, so connect SimpleFIN first.")
      );
      if (!this.connected && this.openBankSync) {
        acct.addButton((b) =>
          b.setButtonText("Set up bank sync").onClick(() => {
            this.close();
            this.openBankSync();
          })
        );
      }
    }

    new Setting(contentEl)
      .setName("Show it")
      .setDesc("Where it sits on the Overview. Move it any time.")
      .addDropdown((dd) => {
        FUND_PLACEMENTS.forEach((p) => dd.addOption(p, FUND_PLACEMENT_LABELS[p]));
        dd.setValue(d.placement).onChange((v) => (d.placement = v));
      });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(e ? "Save changes" : "Create fund")
        .setCta()
        .onClick(() => {
          const name = String(d.name || "").trim();
          if (!name) {
            new Notice("Give the fund a name.");
            return;
          }
          const cap = requireMoney(d.target_amount, "Ceiling");
          if (cap == null) return;
          if (cap <= 0) {
            new Notice("The ceiling has to be more than $0.");
            return;
          }
          const chosen = this.choices.find((c) => c.value === d.choice);
          if (!chosen) {
            new Notice(
              this.choices.length
                ? "Choose the account this fund follows."
                : "There's no account for it to follow yet. Set up bank sync first."
            );
            return;
          }
          if (chosen.missing) {
            new Notice("That account is gone. Choose another one.");
            return;
          }
          if (chosen.takenBy) {
            new Notice(`${chosen.takenBy} already follows that account. One account can back one fund.`);
            return;
          }
          this.close();
          this.onSubmit({
            name,
            target_amount: round2(cap),
            choice: d.choice,
            placement: FUND_PLACEMENTS.includes(d.placement) ? d.placement : "cards"
          });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// Offered once, when a pay period closes with part of its spending allowance
// unspent. The leftover is real money the user already decided they could live
// without, so it's the cleanest sweep candidate there is — but nothing moves
// until they say so, and declining is recorded so it is never asked again.
// The "still need matching" list, one place to clear them from.
//
// Deliberately plain: a payment, what it probably paid, and one button. The
// suggestion comes from the same amount-and-class pairing the Overview uses, and
// is never applied without the user choosing it.
// Plain-language names for the kinds of money the match list can contain. The
// resolver's own vocabulary never reaches the screen.
const KIND_LABELS = {
  debt: "debt payment",
  fixed_expense: "bill",
  subscription: "subscription"
};

// "Which of these did it pay?" — asked when more than one thing could be the
// answer, which is the normal case rather than an edge case: six BNPL plans all
// take payments in the same category, so the category alone can never decide.
//
// Before this existed the flow gave up at exactly that point and dropped the
// user on the Debts tab with a notice, which made the whole match window look
// broken. Nothing is inferred here; the list is shown and the user picks.
class PickObligationModal extends Modal {
  constructor(app, { tx, options = [], rules = [], title = "What did this pay?" }, onPick) {
    super(app);
    this.tx = tx;
    this.options = options;
    this.rules = rules;
    this.title = title;
    this.onPick = onPick;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("budget-match-modal");
    contentEl.createEl("h2", { text: this.title });

    const amount = Math.abs(Number(this.tx && this.tx.amount) || 0);
    contentEl.createEl("p", {
      text:
        `${displayMerchant(this.tx && this.tx.merchant_raw, this.rules)} — ` +
        `$${amount.toFixed(2)}${this.tx && this.tx.date ? ` on ${this.tx.date}` : ""}.`,
      cls: "budget-muted"
    });

    const list = contentEl.createDiv({ cls: "budget-apply-list" });
    this.options.forEach((opt) => {
      const row = list.createDiv({ cls: "budget-apply-row" });
      const label = row.createDiv({ cls: "budget-apply-label" });
      label.createDiv({ text: opt.label });
      const meta = label.createDiv({ cls: "budget-apply-meta" });
      if (opt.sublabel) meta.createSpan({ text: opt.sublabel });
      // An exact amount match is a strong hint but never an instruction — this
      // is the same amount-matching that once let a $50 dinner stand in for a
      // $50 insurance bill, so it is shown and not acted on.
      if (opt.amount != null && Math.abs(Math.abs(opt.amount) - amount) < 0.005) {
        meta.createSpan({ text: "same amount", cls: "budget-badge budget-badge-pinned" });
      }
      if (opt.amount != null) {
        row.createSpan({ text: `$${Math.abs(opt.amount).toFixed(2)}`, cls: "budget-amount" });
      }
      const btn = row.createEl("button", { text: "This one", cls: "budget-btn budget-review-btn" });
      btn.onclick = async () => {
        this.close();
        await this.onPick(opt);
      };
    });

    new Setting(contentEl).addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
  }
  onClose() {
    this.contentEl.empty();
  }
}

class MatchPaymentsModal extends Modal {
  constructor(app, plugin, { payments = [], pairs = [], obligations = [], rules = [] }) {
    super(app);
    this.plugin = plugin;
    this.payments = payments;
    this.pairs = pairs;
    this.obligations = obligations;
    this.rules = rules;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("budget-match-modal");
    contentEl.createEl("h2", { text: "Payments to match" });
    contentEl.createEl("p", {
      text:
        "Each of these is already treated as a bill or debt payment rather than spending. " +
        "Matching one tells the budget which obligation it paid, so the money still being held " +
        "back for that obligation is released.",
      cls: "budget-muted"
    });

    const suggestionFor = (tx) => {
      const hit = this.pairs.find((p) => p.candidate && p.candidate.id === tx.id);
      return hit ? hit.obligation : null;
    };

    const list = contentEl.createDiv({ cls: "budget-apply-list" });
    this.payments.forEach((tx) => {
      const row = list.createDiv({ cls: "budget-apply-row" });
      const label = row.createDiv({ cls: "budget-apply-label" });
      label
        .createDiv({ text: displayMerchant(tx.merchant_raw, this.rules) })
        .setAttr("title", tx.merchant_raw || "");
      const meta = label.createDiv({ cls: "budget-apply-meta" });
      meta.createSpan({ text: tx.date });
      if (tx.category) meta.createSpan({ text: tx.category });
      const sug = suggestionFor(tx);
      if (sug) meta.createSpan({ text: `probably ${sug.label}`, cls: "budget-badge budget-badge-pinned" });
      else if (KIND_LABELS[tx.class]) meta.createSpan({ text: KIND_LABELS[tx.class] });
      row.createSpan({ text: `$${tx.amount.toFixed(2)}`, cls: "budget-amount" });

      const btn = row.createEl("button", { text: "Match", cls: "budget-btn budget-review-btn" });
      btn.onclick = async () => {
        this.close();
        await this.plugin.startMatchFlow(tx, sug, this.obligations);
      };
    });

    new Setting(contentEl).addButton((b) => b.setButtonText("Done").setCta().onClick(() => this.close()));
  }
  onClose() {
    this.contentEl.empty();
  }
}

class BufferSweepModal extends Modal {
  constructor(app, { remaining, allocated, spent, periodStart, periodEnd, plan }, onSubmit) {
    super(app);
    this.remaining = remaining;
    this.allocated = allocated;
    this.spent = spent;
    this.periodStart = periodStart;
    this.periodEnd = periodEnd;
    // plan(amount) -> { breakdown, total }, supplied by the caller so the split
    // comes from recommendSavings rather than a second allocator living here.
    this.plan = plan;
    this.onSubmit = onSubmit;
    this.amount = remaining;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("budget-sweep-modal");
    contentEl.createEl("h2", { text: "Unspent allowance" });
    contentEl.createEl("p", {
      text:
        `You finished ${this.periodStart} → ${this.periodEnd} with $${this.remaining.toFixed(2)} of your ` +
        `$${this.allocated.toFixed(2)} spending allowance unused ($${this.spent.toFixed(2)} spent).`
    });
    contentEl.createEl("p", {
      text:
        "It's split across your goals the same way any surplus would be — dated goals at the pace they " +
        "need first, then top-ups. Each contribution is held back from free cash until you match it to the " +
        "real transfer.",
      cls: "budget-muted budget-apply-scope"
    });

    const planBox = contentEl.createDiv({ cls: "budget-apply-list" });
    const totalEl = contentEl.createEl("p", { cls: "budget-muted budget-apply-total" });

    const renderPlan = () => {
      planBox.empty();
      const { breakdown, total } = this.plan(this.amount);
      breakdown.forEach((b) => {
        const row = planBox.createDiv({ cls: "budget-apply-row" });
        const label = row.createDiv({ cls: "budget-apply-label" });
        label.createDiv({ text: b.target });
        label.createDiv({ text: b.reason, cls: "budget-apply-meta" });
        row.createSpan({ text: `$${b.amount.toFixed(2)}`, cls: "budget-amount" });
      });
      if (!breakdown.length) {
        planBox.createEl("p", { text: "No goal has room for this right now.", cls: "budget-muted" });
      }
      const leftover = round2(this.amount - total);
      totalEl.setText(
        leftover > 0.005
          ? `$${total.toFixed(2)} to goals. $${leftover.toFixed(2)} won't fit — every goal it could reach is already at its target, so that stays as free cash.`
          : `$${total.toFixed(2)} to goals.`
      );
      return total;
    };
    renderPlan();

    const sweepSetting = new Setting(contentEl)
      .setName("Amount")
      .setDesc("Defaults to the whole unspent allowance. Lower it if some of that money is already spoken for.");
    sweepSetting.addText((t) =>
      bindMoneyInput(t, sweepSetting)
        .setValue(this.remaining.toFixed(2))
        .onChange((v) => {
          const r = parseMoneyInput(v);
          this.amount = r.ok && !r.empty ? round2(Math.min(Math.max(0, r.value), this.remaining)) : 0;
          renderPlan();
        })
    );

    new Setting(contentEl)
      .addButton((b) =>
        b
          .setButtonText("Add to savings")
          .setCta()
          .onClick(() => {
            if (this.amount <= 0) {
              new Notice("Enter an amount.");
              return;
            }
            const { breakdown, total } = this.plan(this.amount);
            if (!breakdown.length || total <= 0) {
              new Notice("No goal has room for this right now.");
              return;
            }
            this.close();
            this.onSubmit({ action: "sweep", breakdown, amount: total });
          })
      )
      .addButton((b) =>
        b.setButtonText("Not this time").onClick(() => {
          this.close();
          this.onSubmit({ action: "dismiss" });
        })
      );
  }
  onClose() {
    this.contentEl.empty();
    // Closing without choosing leaves the sweep PENDING, not dismissed. The
    // offer only appears at a period boundary, so treating a stray close as a
    // permanent decline destroyed the opportunity and stranded the money.
  }
}

class AddFundsModal extends Modal {
  constructor(app, goal, freeCash, onSubmit) {
    super(app);
    this.goal = goal;
    this.freeCash = freeCash;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    const g = this.goal;
    const p = goalProgress(g);
    contentEl.createEl("h2", { text: `Add funds: ${g.name}` });
    contentEl.createEl("p", {
      text: `$${p.saved.toFixed(2)} of $${p.target.toFixed(2)} saved \u2014 $${p.remaining.toFixed(2)} to go.`,
      cls: "budget-muted"
    });
    if (this.freeCash != null) {
      contentEl.createEl("p", {
        text:
          `Free cash this period: $${this.freeCash.toFixed(2)}. This amount is held back from free cash right away, ` +
          "even before the transfer actually posts \u2014 match it to the real transaction later and it stops being held back.",
        cls: "budget-muted budget-apply-scope"
      });
    }

    let amount = "";
    let note = "";
    const moveSetting = new Setting(contentEl)
      .setName("Amount to move")
      .setDesc("Negative takes money back out of the goal.");
    moveSetting.addText((t) => bindMoneyInput(t, moveSetting, { allowNegative: true }).onChange((v) => (amount = v)));
    new Setting(contentEl).setName("Note (optional)").addText((t) => t.onChange((v) => (note = v)));

    if (p.remaining > 0) {
      new Setting(contentEl).addButton((b) =>
        b.setButtonText(`Fill remaining ($${p.remaining.toFixed(2)})`).onClick(() => {
          this.close();
          this.onSubmit(p.remaining, note);
        })
      );
    }

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Add funds")
        .setCta()
        .onClick(() => {
          const n = requireMoney(amount, "Amount to move", { allowNegative: true });
          if (n == null) return;
          if (n === 0) {
            new Notice("Enter an amount.");
            return;
          }
          this.close();
          this.onSubmit(round2(n), note);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class LinkContributionModal extends Modal {
  constructor(app, goal, contribution, candidates, onSubmit, rules = []) {
    super(app);
    this.goal = goal;
    this.contribution = contribution;
    this.candidates = candidates;
    this.onSubmit = onSubmit;
    this.rules = rules;
  }
  onOpen() {
    const { contentEl } = this;
    const c = this.contribution;
    contentEl.createEl("h2", { text: "Match this contribution to a transaction" });
    contentEl.createEl("p", {
      text: `$${c.amount.toFixed(2)} recorded on ${c.date} for ${this.goal.name}.`,
      cls: "budget-muted"
    });
    contentEl.createEl("p", {
      text:
        "Linking doesn't move any more money. It marks the transfer as this contribution, categorizes " +
        "it as Savings (a transfer, so it won't count as spending), and stops the amount being held " +
        "back from free cash \u2014 your balance already reflects it.",
      cls: "budget-muted budget-apply-scope"
    });

    if (this.candidates.length === 0) {
      contentEl.createEl("p", {
        text: `No unclaimed outgoing transaction for exactly $${Math.abs(c.amount).toFixed(2)} found. Import the export containing the transfer, then try again.`,
        cls: "budget-muted"
      });
      return;
    }

    const list = contentEl.createDiv({ cls: "budget-apply-list" });
    this.candidates.slice(0, 25).forEach((t) => {
      const row = list.createDiv({ cls: "budget-apply-row" });
      const label = row.createDiv({ cls: "budget-apply-label" });
      label.createDiv({ text: displayMerchant(t.merchant_raw, this.rules) }).setAttr("title", t.merchant_raw);
      const gap = Math.abs(daysBetween(c.date, t.date || c.date));
      label.createDiv({
        text: `${t.date} \u00b7 ${t.resolved_category || "Uncategorized"}${gap ? ` \u00b7 ${gap} day${gap === 1 ? "" : "s"} from the contribution` : " \u00b7 same day"}`,
        cls: "budget-apply-meta"
      });
      row.createSpan({ text: `$${Math.abs(t.amount).toFixed(2)}`, cls: "budget-amount" });
      const pick = row.createEl("button", { text: "Link", cls: "budget-btn mod-cta" });
      pick.onclick = () => {
        this.close();
        this.onSubmit(t);
      };
    });
  }
  onClose() {
    this.contentEl.empty();
  }
}

class TargetTunerModal extends Modal {
  constructor(app, categoryName, baseline, baselineMonthKey, currentTarget, onSubmit, onRemove = null) {
    super(app);
    this.categoryName = categoryName;
    this.baseline = baseline;
    this.baselineMonthKey = baselineMonthKey;
    this.currentTarget = currentTarget || 0;
    this.onSubmit = onSubmit;
    this.onRemove = onRemove;
  }
  // Only a category that has a target has one to take away.
  addRemoveLink() {
    if (!(this.currentTarget > 0) || !this.onRemove) return;
    const row = this.contentEl.createDiv({ cls: "budget-modal-btn-row" });
    const link = row.createEl("button", { text: "Remove this target", cls: "budget-link-btn" });
    link.onclick = () => {
      this.close();
      this.onRemove();
    };
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: `Tune Target: ${this.categoryName}` });

    if (this.baseline <= 0) {
      contentEl.createEl("p", {
        text: `No spending recorded for ${this.categoryName} in ${monthLabel(this.baselineMonthKey)}, so there's no baseline to cut from. Set a target by hand in Settings instead.`,
        cls: "budget-muted"
      });
      this.addRemoveLink();
      return;
    }

    contentEl.createEl("p", {
      text: `Spent in ${monthLabel(this.baselineMonthKey)}: $${this.baseline.toFixed(2)}`,
      cls: "budget-tuner-baseline"
    });
    if (this.currentTarget > 0) {
      contentEl.createEl("p", {
        text: `Current target: $${this.currentTarget.toFixed(2)}/mo`,
        cls: "budget-muted"
      });
    }

    // Start at the existing target's implied reduction, rounded to the step.
    let reduction = 0;
    if (this.currentTarget > 0 && this.currentTarget < this.baseline) {
      const implied = (1 - this.currentTarget / this.baseline) * 100;
      reduction = Math.min(60, Math.max(0, Math.round(implied / 5) * 5));
    }

    const preview = contentEl.createDiv({ cls: "budget-tuner-preview" });
    const targetEl = preview.createDiv({ cls: "budget-tuner-target" });
    const savedEl = preview.createDiv({ cls: "budget-tuner-saved" });

    const sliderWrap = contentEl.createDiv({ cls: "budget-tuner-slider-wrap" });
    const slider = sliderWrap.createEl("input", { cls: "budget-tuner-slider" });
    slider.type = "range";
    slider.min = "0";
    slider.max = "60";
    slider.step = "5";
    slider.value = String(reduction);

    const ticks = sliderWrap.createDiv({ cls: "budget-tuner-ticks" });
    ["0%", "15%", "30%", "45%", "60%"].forEach((t) => ticks.createSpan({ text: t }));

    const calcTarget = (pct) => round2(this.baseline * (1 - pct / 100));

    const refresh = () => {
      const pct = parseInt(slider.value, 10) || 0;
      const target = calcTarget(pct);
      const freed = round2(this.baseline - target);
      targetEl.setText(`Target: $${target.toFixed(2)}/mo (${pct === 0 ? "no change" : `-${pct}%`})`);
      savedEl.setText(
        pct === 0
          ? "Matches last month's spending \u2014 nothing freed up."
          : `+$${freed.toFixed(2)}/mo freed up \u00b7 $${(freed * 12).toFixed(2)} a year`
      );
      savedEl.toggleClass("budget-positive", pct > 0);
    };

    slider.addEventListener("input", refresh);
    refresh();

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save target")
        .setCta()
        .onClick(() => {
          const pct = parseInt(slider.value, 10) || 0;
          this.close();
          this.onSubmit(calcTarget(pct), pct);
        })
    );
    this.addRemoveLink();
  }
  onClose() {
    this.contentEl.empty();
  }
}

// Free cash is only as good as the balance it's derived from, and an
// auto-rolled period reuses the last known figure. This makes correcting it a
// single step instead of a full Enter Paycheck round trip.
class QuickBalanceModal extends Modal {
  constructor(app, accounts, onSubmit) {
    super(app);
    this.accounts = accounts;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Update balances" });
    contentEl.createEl("p", {
      text: "Everything on the dashboard is calculated from these. If free cash looks wrong, it's almost always because one of these is stale.",
      cls: "budget-muted"
    });

    if (!this.accounts.length) {
      contentEl.createEl("p", { text: "No accounts yet — add one first.", cls: "budget-muted" });
      return;
    }

    const values = {};
    this.accounts.forEach((a) => {
      values[a.id] = String(a.current_balance ?? 0);
      const setting = new Setting(contentEl)
        .setName(`${a.institution || a.id}`)
        .setDesc(
          a.type === "credit_card"
            ? `Credit card — what you owe right now${a.credit_limit ? ` (limit $${a.credit_limit})` : ""}`
            : `${a.type} — what's in it right now`
        );
      setting.addText((t) =>
        bindMoneyInput(t, setting, { allowNegative: true }).setValue(values[a.id]).onChange((v) => (values[a.id] = v))
      );
    });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save balances")
        .setCta()
        .onClick(() => {
          const patch = {};
          for (const a of this.accounts) {
            const n = requireMoney(values[a.id], a.institution || a.id, { allowNegative: true });
            if (n == null) return;
            patch[a.id] = round2(n);
          }
          this.close();
          this.onSubmit(patch);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class ConfirmModal extends Modal {
  constructor(app, { title, body, confirmText = "Delete", onConfirm }) {
    super(app);
    this.opts = { title, body, confirmText, onConfirm };
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: this.opts.title });
    (Array.isArray(this.opts.body) ? this.opts.body : [this.opts.body])
      .filter(Boolean)
      .forEach((line) => contentEl.createEl("p", { text: line, cls: "budget-muted" }));
    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText(this.opts.confirmText)
          .setWarning()
          .onClick(() => {
            this.close();
            this.opts.onConfirm();
          })
      );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// Deleting a category isn't just removing a row: rules produce it and
// transactions carry it. Those have to go somewhere, so the choice is explicit
// rather than silently dumping everything into Uncategorized.
class DeleteCategoryModal extends Modal {
  constructor(app, category, allCategories, dependents, onConfirm) {
    super(app);
    this.category = category;
    this.allCategories = allCategories;
    // Bills and debts that declared this category as where their charges land.
    // They are the quiet casualty of a delete: nothing visibly breaks, the
    // tracker just stops recognising its own payments.
    this.dependents = dependents || [];
    this.onConfirm = onConfirm;
  }
  onOpen() {
    const { contentEl } = this;
    const c = this.category;
    contentEl.createEl("h2", { text: `Delete “${c.name}”` });

    const bits = [];
    if (c.ruleCount) bits.push(`${c.ruleCount} rule${c.ruleCount === 1 ? "" : "s"}`);
    if (c.txCount) bits.push(`${c.txCount} transaction${c.txCount === 1 ? "" : "s"}`);
    if (c.overrideCount) bits.push(`${c.overrideCount} override${c.overrideCount === 1 ? "" : "s"}`);

    contentEl.createEl("p", {
      text: bits.length ? `Currently used by ${bits.join(", ")}.` : "Not used by anything.",
      cls: "budget-muted"
    });

    if (this.dependents.length) {
      contentEl.createEl("p", {
        text:
          `${this.dependents.join(", ")} ${this.dependents.length === 1 ? "expects" : "expect"} ` +
          `charges in this category. ${this.dependents.length === 1 ? "It follows" : "They follow"} ` +
          "whatever you choose below, so payments keep being recognised.",
        cls: "budget-muted"
      });
    }

    let target = "";
    const options = sortCategoriesByUse(this.allCategories.filter((x) => x.name !== c.name).map((x) => x.name));

    if (bits.length) {
      new Setting(contentEl)
        .setName("Move its transactions and rules to")
        .setDesc("Leave as Uncategorized to strip the label instead.")
        .addDropdown((d) => {
          d.addOption("", "Uncategorized");
          options.forEach((n) => d.addOption(n, n));
          d.onChange((v) => (target = v));
        });
      contentEl.createEl("p", {
        text: "Rules pointing at this category are re-pointed too, so future imports follow the same choice.",
        cls: "budget-muted"
      });
    }

    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText("Delete category")
          .setWarning()
          .onClick(() => {
            this.close();
            this.onConfirm(target || null);
          })
      );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// An investment account: which company, what kind, what to call it, and how
// often its statements come. Nothing here is a balance — balances only ever
// come from imported statements.
class PortfolioAccountModal extends Modal {
  constructor(app, { existing = null, prefill = null, others = [], onCancel = null } = {}, onSubmit) {
    super(app);
    this.existing = existing;
    this.prefill = prefill;
    this.others = others || [];
    this.onSubmit = onSubmit;
    this.onCancel = onCancel;
    this.submitted = false;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("budget-pf-account-modal");
    const e = this.existing;
    const p = e || this.prefill || {};
    contentEl.createEl("h2", { text: e ? `Edit ${e.label}` : "New investment account" });
    contentEl.createEl("p", {
      text:
        "A slow-moving account — retirement, HSA, brokerage — tracked from the statements you paste. " +
        "It never counts toward cash, Spendable, goals or debt.",
      cls: "budget-muted"
    });

    const known = PF_PROVIDERS.find((x) => pfSameProvider(x, p.provider));
    const d = {
      providerChoice: known || (p.provider ? "__other" : ""),
      otherProvider: known ? "" : String(p.provider || ""),
      type: Object.prototype.hasOwnProperty.call(PF_TYPES, p.type) ? p.type : "401k",
      label: String(p.label || ""),
      cadence: pfCadence(p),
      account_hint: p.account_hint ? String(p.account_hint) : ""
    };
    const provider = () => (d.providerChoice === "__other" ? d.otherProvider.trim() : d.providerChoice);
    // The name follows the company and type until someone types their own.
    let named = !!e || (!!p.label && p.label !== pfDefaultLabel(p.provider, p.type));
    let labelText = null;
    const suggest = () => {
      if (named || !labelText) return;
      d.label = pfDefaultLabel(provider(), d.type);
      labelText.setValue(d.label);
    };

    new Setting(contentEl)
      .setName("Company")
      .setDesc("Named companies' statements are recognised on sight. Any other works too.")
      .addDropdown((dd) => {
        dd.addOption("", "Choose…");
        PF_PROVIDERS.forEach((x) => dd.addOption(x, x));
        dd.addOption("__other", "Other…");
        dd.setValue(d.providerChoice).onChange((v) => {
          d.providerChoice = v;
          otherRow.settingEl.toggleClass("budget-hidden", v !== "__other");
          suggest();
        });
      });
    const otherRow = new Setting(contentEl)
      .setName("Company name")
      .addText((t) =>
        t
          .setPlaceholder("e.g. TIAA")
          .setValue(d.otherProvider)
          .onChange((v) => {
            d.otherProvider = v;
            suggest();
          })
      );
    otherRow.settingEl.toggleClass("budget-hidden", d.providerChoice !== "__other");

    new Setting(contentEl).setName("Kind of account").addDropdown((dd) => {
      Object.entries(PF_TYPES).forEach(([k, v]) => dd.addOption(k, v));
      dd.setValue(d.type).onChange((v) => {
        d.type = v;
        suggest();
      });
    });

    new Setting(contentEl).setName("Name").addText((t) => {
      labelText = t;
      t.setValue(d.label).onChange((v) => {
        d.label = v;
        named = !!v.trim();
      });
    });
    if (!d.label) suggest();

    new Setting(contentEl)
      .setName("Statements come")
      .setDesc("Decides when a missing statement is worth a reminder. Many retirement plans only publish quarterly.")
      .addDropdown((dd) => {
        Object.entries(PF_CADENCES).forEach(([k, v]) => dd.addOption(k, v));
        dd.setValue(d.cadence).onChange((v) => (d.cadence = v));
      });

    new Setting(contentEl)
      .setName("Last 4 of account number")
      .setDesc("Optional. Only used to tell two accounts of the same kind apart.")
      .addText((t) => {
        t.inputEl.setAttr("inputmode", "numeric");
        t.inputEl.setAttr("maxlength", "4");
        t.setValue(d.account_hint).onChange((v) => (d.account_hint = v));
      });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(e ? "Save changes" : "Add account")
        .setCta()
        .onClick(() => {
          if (!provider()) {
            new Notice(d.providerChoice === "__other" ? "Enter the company's name." : "Choose the company.");
            return;
          }
          const hint = String(d.account_hint || "").trim();
          if (hint && !/^\d{4}$/.test(hint)) {
            new Notice("The last 4 has to be exactly four digits, or left blank.");
            return;
          }
          const account = pfAccountFromForm(
            { provider: provider(), type: d.type, label: d.label, cadence: d.cadence, account_hint: hint },
            e
          );
          const clash = this.others.find((o) => o.id !== account.id && o.label.toLowerCase() === account.label.toLowerCase());
          if (clash) {
            new Notice(`There's already an account called ${clash.label}. Give this one a different name.`);
            return;
          }
          // Names are checked against the list read when the form opened; the
          // save itself re-checks against the file (savePortfolioAccount).
          this.submitted = true;
          this.close();
          this.onSubmit(account);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
    if (!this.submitted && this.onCancel) this.onCancel();
  }
}

class PortfolioImportModal extends Modal {
  constructor(app, plugin, onImported) {
    super(app);
    this.plugin = plugin;
    this.onImported = onImported;
    // Held in a closure only. Never written to disk, never logged.
    this.pastedText = "";
  }

  onOpen() {
    this.modalEl.addClass("budget-portfolio-modal");
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Import Portfolio Statement" });
    contentEl.createEl("p", {
      text:
        "Open a statement from a retirement, HSA or brokerage account — Fidelity, Vanguard, Empower, Schwab or " +
        "another company — then Select All, Copy, and paste it below.",
      cls: "budget-muted"
    });
    contentEl.createEl("p", {
      text:
        "Only balances, dates, holdings and allocation are read. Name, address, employee number and " +
        "bank details are ignored and never saved, and the pasted text itself is never written to disk. The last " +
        "4 digits of the account number are looked at to match the statement to your account, and aren't kept.",
      cls: "budget-muted budget-apply-scope"
    });

    // Only consulted when the pasted statement carries no period of its own —
    // Fidelity's HSA detail view does not include one. For a quarterly account
    // it's the quarter's last month.
    const defaultMonth = previousMonthKey(todayLocal());
    this.monthHint = this.monthHint || defaultMonth;
    new Setting(contentEl)
      .setName("Statement month")
      .setDesc("Used only if the pasted text has no statement period. For a quarterly statement, the quarter's last month.")
      .addText((t) =>
        bindDateInput(t, this.monthHint, { month: true }).onChange((v) => (this.monthHint = v.trim()))
      );

    const ta = contentEl.createEl("textarea", {
      cls: "budget-portfolio-textarea",
      attr: { placeholder: "Paste statement text here…", rows: "12", spellcheck: "false" }
    });
    ta.value = this.pastedText;
    ta.addEventListener("input", () => (this.pastedText = ta.value));

    this.resultEl = contentEl.createDiv({ cls: "budget-portfolio-result" });

    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText("Parse Statement")
          .setCta()
          .onClick(() => this.handleParse(ta))
      );
  }

  showResult(kind, title, lines) {
    this.resultEl.empty();
    const box = this.resultEl.createDiv({
      cls: `budget-portfolio-report budget-portfolio-${kind}`
    });
    box.createDiv({ text: title, cls: "budget-portfolio-report-title" });
    (lines || []).forEach((l) => box.createDiv({ text: l, cls: "budget-portfolio-report-line" }));
  }

  async handleParse(ta) {
    const text = ta.value;
    if (!text || !text.trim()) {
      this.showResult("fail", "Nothing pasted", ["Paste the statement text first."]);
      return;
    }

    const accounts = await this.plugin.loadPortfolioAccounts();
    const snapshots = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const parsed = parsePortfolioStatement(text, this.monthHint, { accounts, snapshots });

    if (!parsed.ok) {
      // Textarea intentionally left intact so the user can retry.
      this.showResult("fail", "Import failed — nothing was saved", [
        ...parsed.missing.map((m) => `Could not identify: ${m}`),
        "The pasted text has been kept so you can check and try again."
      ]);
      return;
    }

    if (parsed.autoSave) {
      await this.store(ta, parsed.snapshot, parsed.account, parsed.warnings, "Statement imported");
      return;
    }
    // Only the digits are kept for the review — enough to fill in a new
    // account's last 4 when the statement shows exactly one number.
    const tails = pfAccountTails(pfNormalizeText(text));
    this.showReview(ta, parsed, accounts, tails.length === 1 ? tails[0] : "");
  }

  // Anything short of a sure read: what it found, laid out to check and fix,
  // with the account to file it under. Nothing is saved until Save.
  showReview(ta, parsed, accounts, hint) {
    this.resultEl.empty();
    const box = this.resultEl.createDiv({ cls: "budget-portfolio-report budget-portfolio-review" });
    box.createDiv({ text: "Check this before it's saved", cls: "budget-portfolio-report-title" });
    parsed.review.forEach((l) => box.createDiv({ text: l, cls: "budget-portfolio-report-line" }));
    (parsed.warnings || []).forEach((w) => box.createDiv({ text: `Note: ${w}`, cls: "budget-portfolio-report-line budget-muted" }));

    const read = parsed.snapshot;
    const suggested = Object.assign({}, parsed.suggested, hint ? { account_hint: hint } : {});
    const candidateIds = new Set((parsed.candidates || []).map((a) => a.id));
    const form = {
      account_id: parsed.account ? parsed.account.id : (parsed.candidates || []).length ? "" : "__new",
      statement_start: read.statement_start || "",
      statement_end: read.statement_end || "",
      values: {}
    };

    const fields = box.createDiv({ cls: "budget-pf-review-form" });
    new Setting(fields)
      .setName("Account")
      .setDesc(parsed.account ? "" : `Reads as ${suggested.label || "an investment account"}.`)
      .addDropdown((dd) => {
        dd.addOption("", "Choose…");
        // Accounts it could be come first, then the rest.
        const ordered = [...accounts.filter((a) => candidateIds.has(a.id)), ...accounts.filter((a) => !candidateIds.has(a.id))];
        ordered.forEach((a) => dd.addOption(a.id, a.label));
        dd.addOption("__new", `New account: ${suggested.label || "Investment account"}…`);
        dd.setValue(form.account_id).onChange((v) => (form.account_id = v));
      });
    new Setting(fields)
      .setName("Statement period")
      .addText((t) => bindDateInput(t, form.statement_start).onChange((v) => (form.statement_start = v.trim())))
      .addText((t) => bindDateInput(t, form.statement_end).onChange((v) => (form.statement_end = v.trim())));

    const addField = (host, f) => {
      const found = read[f.key] != null;
      const opts = { allowNegative: !PF_OUTFLOWS.has(f.key), percent: f.kind === "percent" };
      form.values[f.key] = found ? formatMoneyInput(read[f.key], opts) : "";
      const row = new Setting(host).setName(f.label + (f.kind === "percent" ? " (%)" : ""));
      row.setDesc(found ? "Found on the statement" : f.required ? "Not found — type it in" : "Not found");
      row.settingEl.addClass(found ? "budget-pf-found" : "budget-pf-missing");
      row.addText((t) =>
        bindMoneyInput(t, row, opts)
          .setValue(form.values[f.key])
          .onChange((v) => (form.values[f.key] = v))
      );
    };
    const shown = PF_FIELDS.filter((f) => f.required || f.key === "beginning_value" || read[f.key] != null);
    const rest = PF_FIELDS.filter((f) => !shown.includes(f));
    shown.forEach((f) => addField(fields, f));
    if (rest.length) {
      const more = fields.createEl("details", { cls: "budget-pf-more" });
      more.createEl("summary", { text: `Add a figure it didn't find (${rest.length})` });
      rest.forEach((f) => addField(more, f));
    }

    new Setting(box)
      .addButton((b) => b.setButtonText("Start over").onClick(() => this.resultEl.empty()))
      .addButton((b) =>
        b
          .setButtonText("Save snapshot")
          .setCta()
          .onClick(() => this.saveReviewed(ta, parsed, form, accounts, suggested))
      );
  }

  async saveReviewed(ta, parsed, form, accounts, suggested) {
    // One save at a time: a second press while the account form is open
    // would otherwise make the account twice.
    if (this.saving) return;
    const creating = form.account_id === "__new";
    const built = pfSnapshotFromForm(parsed.snapshot, Object.assign({}, form, { account_id: creating ? "__new" : form.account_id }));
    if (built.errors.length) {
      new Notice(built.errors[0]);
      return;
    }
    const warnings = parsed.warnings || [];
    if (!creating) {
      // Read again: the account may have been deleted in Settings while this
      // form was open, and a statement filed under it would belong to nothing.
      const account = (await this.plugin.loadPortfolioAccounts()).find((a) => a.id === form.account_id);
      if (!account) {
        new Notice("That account is gone. Choose another one.");
        return;
      }
      await this.store(ta, built.snapshot, account, warnings, "Statement imported");
      return;
    }
    // The account is only created once the snapshot is known to be saveable,
    // so a form with a mistake in it can't leave a stray empty account behind.
    this.saving = true;
    this.plugin.promptPortfolioAccount(null, async (account) => {
      this.saving = false;
      if (!account) return;
      built.snapshot.account_id = account.id;
      await this.store(ta, built.snapshot, account, warnings, "Account added and statement imported");
    }, suggested, () => (this.saving = false));
  }

  async store(ta, snapshot, account, warnings, title) {
    const snapshots = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const place = pfPlaceSnapshot(snapshots, snapshot);
    if (place.status === "same") {
      this.showResult("ok", "Already imported", [
        `${account.label} — ${snapshot.statement_start} to ${snapshot.statement_end}`,
        "This statement is already stored and identical. Nothing changed."
      ]);
      return;
    }
    if (place.status === "replace") {
      const old = snapshots[place.index];
      new ConfirmModal(this.app, {
        title: `Replace the ${pfPeriodName(portfolioMonthKey(snapshot.statement_end), pfCadence(account))} snapshot?`,
        body: [
          `${account.label} already has a snapshot ending ${snapshot.statement_end}, and this one has different values.`,
          `Stored ending value $${round2(old.ending_value).toFixed(2)} → new $${round2(snapshot.ending_value).toFixed(2)}.`
        ],
        confirmText: "Replace",
        onConfirm: async () => {
          const list = await readJSON(this.app, FILES.portfolioSnapshots, []);
          const again = pfPlaceSnapshot(list, snapshot);
          if (again.index >= 0) list[again.index] = snapshot;
          else list.push(snapshot);
          await writeJSON(this.app, FILES.portfolioSnapshots, list);
          this.finish(ta, account, snapshot, warnings, "Snapshot replaced");
        }
      }).open();
      return;
    }
    snapshots.push(snapshot);
    snapshots.sort((a, b) => (a.statement_end < b.statement_end ? -1 : 1));
    await writeJSON(this.app, FILES.portfolioSnapshots, snapshots);
    this.finish(ta, account, snapshot, warnings, title);
  }

  finish(ta, account, s, warnings, title) {
    const lines = [`${account.label} — ${s.statement_start} to ${s.statement_end}`];
    PF_FIELDS.forEach((f) => {
      if (s[f.key] != null) lines.push(`${f.label} ${pfFormatField(f, s[f.key])}`);
    });
    if (s.allocation)
      lines.push(
        `Allocation ${s.allocation.stocks_pct}% stocks · ${s.allocation.bonds_pct}% bonds · ${s.allocation.short_term_other_pct}% short-term/other`
      );
    if (s.holdings && s.holdings.length) lines.push(`${s.holdings.length} holding(s) captured`);
    (warnings || []).forEach((w) => lines.push(`Note: ${w}`));

    this.showResult("ok", title, lines);
    ta.value = "";
    this.pastedText = "";
    new Notice(`${account.label}: ${s.statement_end} snapshot saved.`, 8000);
    if (this.onImported) this.onImported();
  }

  onClose() {
    this.pastedText = "";
    this.contentEl.empty();
  }
}

class ManageTransfersModal extends Modal {
  constructor(app, categoryNames, categoryMeta, onSubmit) {
    super(app);
    this.categoryNames = categoryNames;
    this.categoryMeta = categoryMeta;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Manage Transfer Categories" });
    contentEl.createEl("p", {
      text:
        "Turn on any category that's really money moving between your own accounts \u2014 like paying your " +
        "credit card bill from checking \u2014 rather than actual spending. Transfer categories are excluded " +
        "from the spending pie chart.",
      cls: "budget-muted"
    });
    const state = { ...this.categoryMeta };
    if (this.categoryNames.length === 0) {
      contentEl.createEl("p", { text: "No categories yet \u2014 label some transactions first." });
    }
    this.categoryNames.forEach((name) => {
      new Setting(contentEl).setName(name).addToggle((tg) => tg.setValue(!!state[name]).onChange((v) => (state[name] = v)));
    });
    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save")
        .setCta()
        .onClick(() => {
          this.close();
          this.onSubmit(state);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class ImportResultModal extends Modal {
  constructor(app, summary) {
    super(app);
    this.summary = summary || {};
  }

  onOpen() {
    const { contentEl } = this;
    const s = this.summary;
    const status = s.status || "failed";
    const title = s.title || (
      status === "success"
        ? "Import succeeded"
        : status === "review"
          ? "Import succeeded — review needed"
          : "Import failed");

    contentEl.createEl("h2", { text: title });

    if (s.filePath) {
      contentEl.createEl("p", {
        text: `Source: ${s.filePath}${s.accountId ? ` → ${s.accountId}` : ""}`,
        cls: "budget-muted"
      });
    }

    if (s.counts) {
      const c = s.counts;
      contentEl.createEl("p", {
        text:
          `${c.added || 0} new · ${c.updated || 0} pending→settled · ` +
          `${c.skipped || 0} duplicate${(c.skipped || 0) === 1 ? "" : "s"} skipped` +
          ((c.unresolved || 0) ? ` · ${c.unresolved} unresolved` : ""),
        cls: "budget-amount-hint"
      });
    }

    if (s.message) contentEl.createEl("p", { text: s.message });

    if (s.notes && s.notes.length) {
      contentEl.createEl("h3", { text: "Notes" });
      const list = contentEl.createEl("ul");
      s.notes.forEach((msg) => list.createEl("li", { text: msg }));
    }

    if (s.issues && s.issues.length) {
      contentEl.createEl("h3", { text: "Review these issues" });
      const list = contentEl.createEl("ul");
      s.issues.forEach((msg) => list.createEl("li", { text: msg }));
    }

    const disposition =
      s.sourceRemoved
        ? "The source CSV was removed from Budget/imports after the clean import."
        : s.filePath
          ? "The source CSV was kept in Budget/imports so you can review or retry it."
          : null;
    if (disposition) contentEl.createEl("p", { text: disposition, cls: "budget-muted" });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Close")
        .setCta()
        .onClick(() => this.close())
    );
  }

  onClose() {
    this.contentEl.empty();
  }
}

class ImportSourceModal extends FuzzySuggestModal {
  constructor(app, files, onChoose) {
    super(app);
    this.files = files;
    this.onChoose = onChoose;
  }
  getItems() {
    return this.files;
  }
  getItemText(item) {
    return item.path;
  }
  onChooseItem(item) {
    this.onChoose(item);
  }
}

class LabelModal extends Modal {
  constructor(app, merchant, amount, existingLabels, onSubmit, existingRule = null, context = {}) {
    super(app);
    this.merchant = merchant;
    this.amount = amount;
    this.existingLabels = existingLabels;
    this.onSubmit = onSubmit;
    this.existingRule = existingRule;
    // For the live match line under the pattern. Without them the field still
    // works; it just can't say what it would catch.
    this.transactions = context.transactions || null;
    this.rules = context.rules || [];
    // Offered when the caller can file a transfer.
    this.onTransfer = context.onTransfer || null;
    // Offered when the caller can delete the transaction.
    this.onDelete = context.onDelete || null;
  }
  // Three things to decide — category, name, and whether it's this charge or
  // every one like it — so that's what's on screen. The pattern that decides
  // "every one like it" is folded into one line that opens to edit it, and the
  // explanations the old version carried are gone: the buttons say it.
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("budget-label-modal");
    const rule = this.existingRule;
    let pattern = rule ? rule.merchant_pattern : guessMerchantKey(this.merchant);
    let selected = rule ? rule.home_label : "";
    const startName = rule && rule.display_name ? rule.display_name : "";
    let nickname = startName;
    let typed = "";
    let creating = false;

    const head = contentEl.createDiv({ cls: "budget-label-head" });
    head.createEl("h2", { text: startName || guessMerchantKey(this.merchant) || "Transaction", cls: "budget-label-name" });
    const isIncome = this.amount > 0;
    head.createSpan({
      text: `${isIncome ? "+" : "-"}$${Math.abs(this.amount).toFixed(2)}`,
      cls: `budget-label-amount ${isIncome ? "budget-positive" : "budget-negative"}`
    });
    contentEl.createDiv({ text: this.merchant, cls: "budget-muted budget-label-raw" });

    // Category: the list, with a new one as its last choice.
    const dropdownLabels = sortCategoriesByUse(this.existingLabels.concat(selected ? [selected] : []));
    let newSetting = null;
    if (dropdownLabels.length > 0) {
      new Setting(contentEl).setName("Category").addDropdown((d) => {
        d.addOption("", "— choose —");
        dropdownLabels.forEach((l) => d.addOption(l, l));
        d.addOption("__new", "New category…");
        d.setValue(selected);
        d.onChange((v) => {
          creating = v === "__new";
          selected = creating ? "" : v;
          if (newSetting) newSetting.settingEl.toggleClass("budget-hidden", !creating);
        });
      });
    } else {
      creating = true;
    }
    newSetting = new Setting(contentEl)
      .setName(dropdownLabels.length ? "New category" : "Category")
      .addText((t) => t.setPlaceholder("e.g. Eating Out").onChange((v) => (typed = v)));
    newSetting.settingEl.toggleClass("budget-hidden", !creating);

    new Setting(contentEl)
      .setName("Name")
      .addText((t) => t.setPlaceholder(guessMerchantKey(this.merchant)).setValue(nickname).onChange((v) => (nickname = v)));

    // What "Apply to all" means, in one line; opened, the pattern and what it
    // would catch.
    const scope = contentEl.createEl("details", { cls: "budget-label-scope" });
    const summary = scope.createEl("summary");
    const setSummary = () => summary.setText(`Applies to: “${pattern.trim() || "—"}”`);
    setSummary();
    const patternSetting = new Setting(scope)
      .setName("Pattern to match")
      .setDesc("Charges containing this text. Shorten it to catch every version of this merchant.");
    const refreshReach = this.transactions
      ? bindPatternReach(patternSetting, {
          transactions: this.transactions,
          rules: this.rules,
          selfIndex: ruleIndexOf(this.rules, rule),
          sample: this.merchant
        })
      : () => {};
    patternSetting.addText((t) =>
      t.setValue(pattern).onChange((v) => {
        pattern = v;
        setSummary();
        refreshReach(pattern);
      })
    );
    refreshReach(pattern);

    const resolveLabel = () => (creating ? (typed || "").trim() : selected);
    const btnRow = contentEl.createDiv({ cls: "budget-modal-btn-row budget-label-btns" });
    if (this.onTransfer) {
      const tb = btnRow.createEl("button", { text: "It's a transfer", cls: "budget-label-transfer" });
      tb.setAttr("title", "Money moved between your own accounts: not spending or income, and off the transaction list");
      tb.onclick = () => {
        this.close();
        this.onTransfer();
      };
    }
    // The two answers stay together, whatever the width.
    const answers = btnRow.createDiv({ cls: "budget-label-answers" });
    const overrideBtn = answers.createEl("button", { text: "Just this one" });
    overrideBtn.setAttr("title", "Change only this transaction; its usual rule stays as it is");
    overrideBtn.onclick = () => {
      const label = resolveLabel();
      if (!label) {
        new Notice("Pick a category first.");
        return;
      }
      this.close();
      // A name belongs to the merchant, so it's only saved with Apply to all.
      if (nickname.trim() !== startName) new Notice("Category changed for this one. A new name only saves with Apply to all.");
      this.onSubmit({ mode: "override", pattern: null, label, nickname: null });
    };
    const ruleBtn = answers.createEl("button", { text: "Apply to all", cls: "mod-cta" });
    ruleBtn.setAttr("title", "Every transaction matching the pattern, now and in future imports");
    ruleBtn.onclick = () => {
      const label = resolveLabel();
      if (!label) {
        new Notice("Pick a category first.");
        return;
      }
      if (!pattern.trim()) {
        scope.open = true;
        new Notice("Apply to all needs a pattern to match.");
        return;
      }
      this.close();
      this.onSubmit({ mode: "rule", pattern: pattern.trim(), label, nickname: nickname.trim() });
    };
    if (this.onDelete) {
      const foot = contentEl.createDiv({ cls: "budget-label-foot" });
      const del = foot.createEl("button", { text: "Delete this transaction\u2026", cls: "budget-link-btn" });
      del.onclick = () => {
        this.close();
        this.onDelete();
      };
    }
  }
  onClose() {
    this.contentEl.empty();
  }
}

class EditRuleModal extends Modal {
  constructor(app, rule, onSubmit, context = {}) {
    super(app);
    this.rule = rule;
    this.onSubmit = onSubmit;
    this.transactions = context.transactions || null;
    this.rules = context.rules || [];
    this.index = context.index != null ? context.index : null;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Edit rule" });
    let pattern = this.rule.merchant_pattern;
    let label = this.rule.home_label;
    let nickname = this.rule.display_name || "";

    const patternSetting = new Setting(contentEl)
      .setName("Pattern to match")
      .setDesc("Shorten this to just the merchant name if it's currently a whole raw transaction line — that's usually why it stops matching future transactions.");
    const refreshReach = this.transactions
      ? bindPatternReach(patternSetting, {
          transactions: this.transactions,
          rules: this.rules,
          selfIndex: this.index
        })
      : () => {};
    patternSetting.addText((t) =>
      t.setValue(pattern).onChange((v) => {
        pattern = v;
        refreshReach(pattern);
      })
    );
    refreshReach(pattern);

    new Setting(contentEl)
      .setName("Home label")
      .setDesc("Renaming this retroactively relabels every transaction using this rule, except ones you've individually overridden.")
      .addText((t) => t.setValue(label).onChange((v) => (label = v)));

    new Setting(contentEl)
      .setName("Display nickname (optional)")
      .setDesc("Shown instead of the raw bank description wherever this rule matches.")
      .addText((t) => t.setValue(nickname).onChange((v) => (nickname = v)));

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save")
        .setCta()
        .onClick(() => {
          this.close();
          this.onSubmit({ pattern: pattern.trim(), label: label.trim(), nickname: nickname.trim() });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class BudgetDashboardView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.lastResult = null;
    this.pieRange = null; // null = auto (period if available, else 30d)
    this.expandedSpendCategory = null;
    this.expandedIncomeCategory = null;
    this.activePieTab = "spending"; // which half of the cash-flow card is showing
    this.activeTab = "overview";
    this.insightsMonth = null;
    this.trendMonth = null; // month expanded in the trend chart
    this.sectionOpen = {};   // collapsible open/closed, survives re-render
    this.scrollMemory = {};  // per-tab scroll offset
  }
  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return "Budget Tracker";
  }
  getIcon() {
    return "wallet";
  }
  async onOpen() {
    // If the plugin restored a saved pay period but nothing has been rendered
    // yet this session, recompute it so the dashboard comes up populated.
    if (!this.lastResult && this.plugin.lastPaycheckInputs) {
      const result = await this.plugin.recalculate();
      if (result) return; // recalculate() -> setResult() -> render()
    }
    await this.render();
  }
  setResult(result) {
    this.lastResult = result;
    this.render();
  }

  // Single path for everything LabelModal can return, so the uncategorized list
  // and the recent-transactions feed behave identically.
  async handleLabelSubmit(tx, { mode, pattern, label, nickname }, existingRule) {
    if (!label) return;
    const all = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);

    if (mode === "override") {
      const idx = findTxIndex(all, tx);
      if (idx < 0) return;
      all[idx].override_label = label;
      applyCategorization(all, rules);
      await writeJSON(this.app, FILES.transactions, all);
      new Notice(`This transaction only \u2192 ${label}`);
      this.render();
      return;
    }

    if (!pattern) return;

    let msg;
    const existingIdx = existingRule
      ? rules.findIndex(
          (r) => r.merchant_pattern === existingRule.merchant_pattern && r.home_label === existingRule.home_label
        )
      : -1;

    const nick = (nickname || "").trim();
    if (existingIdx >= 0) {
      rules[existingIdx].merchant_pattern = pattern;
      rules[existingIdx].home_label = label;
      if (nick) rules[existingIdx].display_name = nick;
      else delete rules[existingIdx].display_name;
      msg = `Rule updated: "${pattern}" \u2192 ${label}`;
    } else {
      const newRule = { merchant_pattern: pattern, home_label: label };
      if (nick) newRule.display_name = nick;
      rules.push(newRule);
      msg = `Rule saved: "${pattern}" \u2192 ${label}`;
    }
    if (nick) msg += ` (shown as "${nick}")`;
    await writeJSON(this.app, FILES.rules, rules);

    // A lingering one-off override would keep beating the rule that was just
    // asked for, making it look like nothing happened. Clear it on this row.
    const txIdx = findTxIndex(all, tx);
    if (txIdx >= 0 && all[txIdx].override_label) {
      all[txIdx].override_label = null;
      msg += " (cleared this row's one-off override)";
    }

    applyCategorization(all, rules);
    await writeJSON(this.app, FILES.transactions, all);
    new Notice(msg);
    this.render();
  }
  // Serialized for the same reason the settings render is: renderView() empties
  // the container and then awaits, so two calls that overlap across any of those
  // awaits both paint into the same container and the tab comes out with two of
  // everything. Twenty-five call sites fire this, several of them from handlers
  // that also trigger a recalculation, so overlapping is routine rather than
  // exotic.
  //
  // A request arriving mid-render is collapsed into exactly one follow-up no
  // matter how many arrive, so a burst of updates costs one extra render rather
  // than one per update.
  render() {
    if (this._rendering) {
      this._renderQueued = true;
      return this._renderPromise || Promise.resolve();
    }
    this._rendering = true;
    this._renderQueued = false;
    this._renderPromise = this.renderView()
      .catch((e) => {
        console.error("Budget Tracker: dashboard render failed", e);
      })
      .finally(() => {
        this._rendering = false;
        if (this._renderQueued) this.render();
      });
    return this._renderPromise;
  }

  async renderView() {
    const container = this.contentEl || this.containerEl.children[1];
    // Capture BEFORE empty() wipes the DOM, otherwise scrollTop reads 0.
    const prevScroll = this.scrollMemory[this.activeTab] != null && container.scrollTop === 0
      ? this.scrollMemory[this.activeTab]
      : container.scrollTop;
    this.scrollMemory[this.activeTab] = prevScroll;
    container.empty();
    container.addClass("budget-dashboard");
    if (isMobileApp()) container.addClass("budget-mobile");

    container.createEl("h2", { text: "Budget Tracker", cls: "budget-title" });

    // ---- Action bar: everything reachable without the command palette ----
    const actions = container.createDiv({ cls: "budget-action-bar" });
    const addAction = (label, handler, opts = {}) => {
      const btn = actions.createEl("button", {
        text: label,
        cls: `budget-action-btn${opts.primary ? " mod-cta" : ""}`
      });
      if (opts.tooltip) btn.setAttr("title", opts.tooltip);
      btn.onclick = () => handler();
      return btn;
    };

    addAction("Enter Paycheck", () => this.plugin.promptEnterPaycheck(), {
      primary: true,
      tooltip: "Start a new pay period and recalculate your budget"
    });
    addAction("Import CSV", () => this.plugin.promptImportCSV(), {
      tooltip: `Import a bank export from ${IMPORT_DIR}`
    });
    const shortLabels = isMobileApp();
    this.renderSyncButton(addAction, shortLabels);
    addAction(shortLabels ? "Mark Paid" : "Mark Bill Paid", () => this.plugin.promptMarkFixedPaid(), {
      tooltip: "Record a recurring bill as paid and link the transaction that paid it"
    });
    addAction("Export", () => this.plugin.promptExport(), {
      tooltip: `A snapshot, everything, or one kind of data, saved to ${EXPORT_DIR}`
    });
    // The bar is for what you do DURING a pay period. Adding accounts, plans,
    // card terms and bills is setup, and setup now lives in one place instead of
    // being split between here and Settings.
    addAction(shortLabels ? "Settings" : "Settings & Setup", () => this.plugin.openSettings(), {
      tooltip: "Accounts, bills, debts, goals, categories, merchant rules and the buffer"
    });

    // Right-aligned in the action bar, which had a screen's width of nothing to
    // the right of the last button. Living here rather than in the Overview body
    // also means it is reachable from every tab and before the first paycheck is
    // entered — it is a global mode, like the tabs themselves, not a property of
    // one view.
    this.renderStrategySwitch(actions);


    // ---- View tabs ----
    this.renderTabs(container);

    const ctx = await this.loadRenderContext();
    const body = container.createDiv({ cls: "budget-tab-body" });

    if (this.activeTab === "debts") await this.renderDebts(body, ctx);
    else if (this.activeTab === "transactions") await this.renderTransactions(body, ctx);
    else if (this.activeTab === "subscriptions") await this.renderSubscriptions(body, ctx);
    else if (this.activeTab === "insights") await this.renderInsights(body, ctx);
    else if (this.activeTab === "portfolio") await this.renderPortfolio(body, ctx);
    else await this.renderOverview(body, ctx);

    // Restore the scroll offset captured before empty() so clicking a row
    // button doesn't throw the view back to the top.
    requestAnimationFrame(() => {
      container.scrollTop = prevScroll;
    });
  }

  renderTabs(container) {
    const mobile = isMobileApp();
    const tabs = [
      { id: "overview", label: mobile ? "Home" : "Overview" },
      { id: "debts", label: "Debts" },
      { id: "transactions", label: mobile ? "Txns" : "Transactions" },
      { id: "subscriptions", label: mobile ? "Subs" : "Subscriptions" },
      { id: "insights", label: mobile ? "Trends" : "Insights" },
      { id: "portfolio", label: mobile ? "Invest" : "Portfolio" }
    ];
    const bar = container.createDiv({ cls: "budget-tabs" });
    tabs.forEach((t) => {
      const btn = bar.createEl("button", {
        text: t.label,
        cls: `budget-tab${this.activeTab === t.id ? " budget-tab-active" : ""}`
      });
      btn.onclick = () => {
        if (this.activeTab === t.id) return;
        this.activeTab = t.id;
        this.scrollMemory[t.id] = 0;
        this.render();
      };
    });
  }

  // Bank sync. Always in the bar so it can be found; without a connection it's
  // dimmed and takes you to where the token goes, rather than doing nothing.
  // While a sync runs it reads "Syncing…" and won't take another click — the
  // guard is on the plugin, so a re-render mid-sync can't hand back a live
  // button, and every request counts against SimpleFIN's daily allowance.
  renderSyncButton(addAction, shortLabels = false) {
    const connected = this.plugin.hasSimpleFINConnection();
    const idle = shortLabels ? "Sync" : "Sync Transactions";
    const busyText = "Syncing…";
    const busy = !!this.plugin.syncing;
    let label = null;
    const btn = addAction("", async () => {
      if (!this.plugin.hasSimpleFINConnection()) {
        this.plugin.openSettings({ focus: "simplefin" });
        return;
      }
      if (this.plugin.syncing) return;
      label.setText(busyText);
      btn.disabled = true;
      btn.addClass("budget-sync-busy");
      try {
        await this.plugin.syncSimpleFIN();
      } finally {
        // The sync re-renders the bar; this only matters if it stopped early.
        label.setText(idle);
        btn.disabled = false;
        btn.toggleClass("budget-sync-busy", false);
      }
    }, {
      tooltip: connected
        ? "Pull new transactions and balances from your bank through SimpleFIN"
        : "Set up bank sync with SimpleFIN — opens Settings"
    });
    btn.addClass("budget-sync-btn");
    label = btn.createSpan({ cls: "budget-sync-label", text: busy ? busyText : idle });
    // Both labels, invisible, in the same spot: the button keeps the width of
    // the longer one, so the rest of the bar doesn't shift as a sync starts and
    // finishes.
    [idle, busyText].forEach((t) => btn.createSpan({ cls: "budget-sync-sizer", text: t, attr: { "aria-hidden": "true" } }));
    btn.addClass(connected ? "budget-sync-on" : "budget-sync-off");
    if (!connected) btn.setAttr("aria-description", "Not set up yet. Opens Settings to connect SimpleFIN.");
    if (busy) {
      btn.disabled = true;
      btn.addClass("budget-sync-busy");
    }
    return btn;
  }

  async loadRenderContext() {
    const allTx = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const revolvingDebts = await readJSON(this.app, FILES.revolvingDebts, []);
    const installmentDebts = await readJSON(this.app, FILES.installmentDebts, []);
    const categoryMetaList = await readJSON(this.app, FILES.categories, []);
    const savingsGoals = await readJSON(this.app, FILES.savingsGoals, []);
    const fixedExpenses = await readJSON(this.app, FILES.fixedExpenses, []);
    const subscriptionReviews = await readJSON(this.app, FILES.subscriptionReviews, []);
    const subscriptionKeys = buildSubscriptionAudit(allTx, subscriptionReviews, rules)
      .filter((s) => s.status === "keep")
      .map((s) => s.key);

    return {
      allTx,
      rules,
      // Rules' categories, plus any category that exists without a rule yet
      // (a new vault's starter set), so the label picker offers them too.
      existingLabels: [...new Set(rules.map((r) => r.home_label).concat(categoryMetaList.map((c) => c && c.name)))]
        .filter((n) => n && n !== "Uncategorized")
        .sort(),
      revolvingDebts,
      installmentDebts,
      allDebts: revolvingDebts.concat(installmentDebts),
      categoryMetaList,
      accounts: await readJSON(this.app, FILES.accounts, []),
      savingsGoals,
      fixedExpenses,
      subscriptionKeys,
      // One index for the whole render. Every tab that asks "what owns this
      // transaction?" gets the same answer, instead of each call site building
      // its own from whatever it happened to have loaded.
      ownership: completeOwnership({
        fixedExpenses,
        installmentDebts,
        revolvingDebts,
        goals: savingsGoals,
        categoryMeta: categoryMetaList,
        subscriptionKeys,
        rules
      })
    };
  }

  // Collapsible wrapper. Open/closed state lives on the view, so it survives
  // re-renders, and toggling only flips the <details> element — no re-render.
  collapsible(container, id, title, subtitle, defaultOpen = true) {
    if (!(id in this.sectionOpen)) this.sectionOpen[id] = defaultOpen;
    const det = container.createEl("details", { cls: "budget-collapsible" });
    det.open = this.sectionOpen[id];
    const sum = det.createEl("summary", { cls: "budget-collapsible-summary" });
    sum.createSpan({ text: title, cls: "budget-collapsible-title" });
    if (subtitle) sum.createSpan({ text: subtitle, cls: "budget-collapsible-sub" });
    det.addEventListener("toggle", () => {
      this.sectionOpen[id] = det.open;
    });
    return det.createDiv({ cls: "budget-collapsible-body" });
  }

  async renderOverview(container, ctx) {
    const { allTx, rules, existingLabels, categoryMetaList } = ctx;
    // Dragging a capped fund marks this element, which is what reveals the
    // places it can be dropped.
    this.overviewEl = container;
    this.fundDrag = null;

    const sav = savingsStatus(this.plugin.settings);
    if (sav) {
      // The banner only earns its space when it carries something the strategy
      // switch below it doesn't: a deadline countdown, or a malformed date to
      // fix. Open-ended, it just repeated "Savings Focus is on" directly above
      // a control that says so and can change it.
      if (!sav.openEnded) this.renderSavingsBanner(container, sav, ctx);
      await this.renderPinnedGoal(container, ctx, sav);
    }

    if (!this.lastResult) {
      const empty = container.createDiv({ cls: "budget-card budget-empty" });
      const expired = this.plugin.expiredPeriod;
      if (expired && expired.nextPaydayStr) {
        empty.createEl("p", {
          text: `Your last pay period ended ${expired.nextPaydayStr}. Set a pay schedule in Settings and periods will roll over on their own.`
        });
      } else {
        empty.createEl("p", { text: "Run \u2018Enter Paycheck\u2019 to generate a budget for this pay period." });
      }
      return;
    }

    const r = this.lastResult;
    this.renderPeriodHero(container, r, ctx);
    this.renderAlerts(container, r, ctx);

    const grid = container.createDiv({ cls: "budget-grid" });
    this.renderObligationsCard(grid, r, ctx);
    this.renderSubsCard(grid, r);
    this.renderFundCards(grid, r, ctx);
    this.renderRecommendationsCard(grid, r);

    this.renderGoalsCard(container, ctx);

    // Both charts read the same window, so it is resolved once here rather than
    // each chart deriving it and risking them disagreeing.
    const periodBounds = this.lastResult
      ? { todayStr: this.lastResult.todayStr, nextPaydayStr: this.lastResult.nextPaydayStr }
      : null;
    const effectiveRange = this.pieRange || (periodBounds ? "period" : "30d");
    const scope = {
      periodBounds,
      effectiveRange,
      scopedTx: filterTransactionsByRange(ctx.allTx, effectiveRange, periodBounds)
    };
    this.renderCashFlowChart(container, ctx, scope);
  }

  // The period bar and the three headline figures. Everything here reads from
  // the allocation result; nothing is computed.
  renderPeriodHero(container, r, ctx) {

    const todayStr = todayLocal();
    const daysLeft = daysBetween(todayStr, r.nextPaydayStr);
    if (r.autoRolled) {
      const banner = container.createDiv({ cls: "budget-warning-soft" });
      banner.createSpan({
        text: "New pay period started automatically from your schedule. Numbers use your last known checking balance \u2014 confirm it to be accurate. "
      });
      const confirmBtn = banner.createEl("button", { text: "Enter this paycheck", cls: "budget-btn mod-cta" });
      confirmBtn.onclick = () => this.plugin.promptEnterPaycheck();
    }

    const periodBar = container.createDiv({ cls: "budget-period-bar" });
    periodBar.createSpan({ text: `Pay period ${r.todayStr} \u2192 ${r.nextPaydayStr}` });
    periodBar.createSpan({
      text: daysLeft <= 0 ? "next payday is today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} to next payday`,
      cls: "budget-period-days"
    });

    const hero = container.createDiv({ cls: "budget-hero" });

    // The free-cash block used to lead here, and it showed the same figure as
    // "Recommended savings" further down whenever Savings Mode was on — the
    // allocator sweeps everything available into goals, so "to stash" and the
    // savings recommendation are the same dollars counted twice. What is left is
    // the pair of numbers you actually check before spending: what's still
    // spendable, and what's reachable including credit.
    //
    // Spendable is a live figure: the allowance minus what has already gone out
    // of it this period, not the untouched original.
    // The figures share a row of their own, so the hero can stack: numbers,
    // then what they were derived from, then the ways to check them.
    // A fund dragged into the hero is a taller tile than the figures beside it
    // (a bar, its status and two buttons under the number). The figures grow to
    // match, rather than leaving a gap under them.
    const funds = cappedFunds(ctx && ctx.savingsGoals);
    const heroFunds = funds.filter((f) => fundPlacement(f) === "hero");
    const figures = hero.createDiv({ cls: "budget-hero-figures" + (heroFunds.length ? " budget-hero-figures-tall" : "") });
    const spendBlock = figures.createDiv({ cls: "budget-hero-block" });
    spendBlock.createEl("div", { text: "Spendable till payday", cls: "budget-hero-label" });
    const remainingBuffer = r.bufferRemaining != null ? r.bufferRemaining : r.effectiveBuffer || 0;
    // Safe to be unconditionally positive: bufferRemaining is clamped at zero
    // upstream (`Math.max(0, allocated - spent)`), and an overrun is reported by
    // the subtitle below rather than by this figure going negative.
    spendBlock.createEl("div", {
      text: `$${remainingBuffer.toFixed(2)}`,
      cls: "budget-hero-number budget-positive"
    });
    if ((r.bufferOverrun || 0) > 0.005) {
      spendBlock.createEl("div", {
        text: `$${r.bufferOverrun.toFixed(2)} over your $${(r.allocatedBuffer || 0).toFixed(2)} allowance`,
        cls: "budget-hero-sub budget-negative"
      });
    } else if ((r.bufferSpent || 0) > 0.005) {
      spendBlock.createEl("div", {
        text: `of $${(r.allocatedBuffer || 0).toFixed(2)} allowance`,
        cls: "budget-hero-sub"
      });
    }

    // Only worth a slot once it's actually non-zero — i.e. every goal funded.
    if (r.freeCash > 0.005) {
      const leftBlock = figures.createDiv({ cls: "budget-hero-block budget-hero-secondary" });
      leftBlock.createEl("div", {
        text: r.savingsMode ? "Surplus beyond goals" : "Surplus",
        cls: "budget-hero-label"
      });
      leftBlock.createEl("div", { text: `$${r.freeCash.toFixed(2)}`, cls: "budget-hero-number-sm" });
    }

    const flexBlock = figures.createDiv({ cls: "budget-hero-block budget-hero-secondary" });
    flexBlock.createEl("div", { text: "Total flexibility (incl. credit)", cls: "budget-hero-label" });
    flexBlock.createEl("div", { text: `$${r.totalFlexibility.toFixed(2)}`, cls: "budget-hero-number" });

    heroFunds.forEach((f) => this.renderFundHero(figures, f, ctx, r));
    if (funds.length) this.fundDropSlot(figures, "hero", "Drop here to show it in the hero");

    // Where the headline number came from. It sat inside the free-cash block
    // and went with it, but it explains the whole hero rather than one figure,
    // so it belongs under all of them.
    const basis = hero.createDiv({ cls: "budget-hero-basis" });
    // Must invert every term freeCash subtracts, or the reconstructed
    // cash-on-hand understates what's actually in the account.
    const cashOnHand = round2(
      r.freeCash +
        (r.committed || 0) +
        (r.recommendedExtraPayoff || 0) +
        (r.recommendedSavings || 0) +
        (r.effectiveBuffer || 0)
    );
    const deductions = [];
    if (r.committed) deductions.push(`$${r.committed.toFixed(2)} committed`);
    if (r.effectiveBuffer) deductions.push(`$${r.effectiveBuffer.toFixed(2)} held for daily spend`);
    // Capped funds are part of recommendedSavings, but "to goals" would
    // misdescribe them, so they're named apart.
    const fundAsks = (r.savingsBreakdown || []).filter((b) => b && b.fund);
    const toFunds = round2(fundAsks.reduce((s, b) => s + b.amount, 0));
    const toGoals = round2((r.recommendedSavings || 0) - toFunds);
    if (toGoals > 0.005) deductions.push(`$${toGoals.toFixed(2)} to goals`);
    if (toFunds > 0.005) {
      deductions.push(`$${toFunds.toFixed(2)} to ${fundAsks.length === 1 ? fundAsks[0].target : "capped funds"}`);
    }
    if (r.recommendedExtraPayoff) deductions.push(`$${r.recommendedExtraPayoff.toFixed(2)} to debt`);
    basis.createSpan({
      text: `from $${cashOnHand.toFixed(2)} on hand` + (deductions.length ? ` − ${deductions.join(" − ")}` : "")
    });
    // Which balance "on hand" is, and where it came from, so a figure that
    // hasn't moved can be told apart from one that was never updated.
    const cs = r.cashSource;
    if (cs && (cs.account || cs.source || cs.at)) {
      const from = balanceSourceText(cs.source, cs.at);
      basis.createSpan({
        text:
          `${cs.account || "Checking"} $${(cs.balance || 0).toFixed(2)}` +
          (from ? ` ${from}` : " (not updated since this period began)") +
          (cs.paycheckPending ? ` + $${cs.paycheckPending.toFixed(2)} paycheck not in yet` : ""),
        cls: "budget-hero-source"
      });
    }
    const fixBtn = basis.createEl("button", { text: "Update balance", cls: "budget-basis-btn" });
    fixBtn.onclick = () => this.plugin.promptQuickBalance();

    // The three ways to check the spending allowance, moved here from the
    // obligations card. They explain the Spendable number above them, so they
    // sit with it rather than under a list of bills.
    this.renderBufferDetail(hero, r);

    if (r.deficit) {
      // Must match result.deficit's definition: obligations vs cash on hand.
      // freeCash also nets off the discretionary buffer, recommended payoff
      // and recommended savings, which overstated the shortfall.
      const gap =
        r.obligationShortfall != null
          ? r.obligationShortfall
          : Math.max(0, round2((r.committed || 0) - (r.cashOnHand || 0)));
      // Names all five things `committed` adds up, not the three it used to.
      // Earmarked savings and projected necessities are often the larger half,
      // so a user comparing the figure against their bills couldn't make it
      // reconcile and had no way to tell which part was missing.
      container.createDiv({ cls: "budget-warning" }).setText(
        `Short by about $${gap.toFixed(2)}: fixed costs, minimum payments, subscriptions, earmarked savings ` +
          "and projected necessities exceed your cash on hand."
      );
    }

    // A sweep offered at a period boundary and left undecided lives on here,
  }

  // Which of the two things a surplus can do. This was a toggle buried in
  // settings called "Savings Mode", which made it read as an option on the
  // budget rather than the choice the whole allocation turns on — the payoff
  // ladder, the savings pacing and half the copy on this page all change with
  // it. A switch above the numbers says that plainly, and shows which one is
  // running without anyone having to go looking for it.
  renderStrategySwitch(container) {
    const stratWrap = container.createDiv({ cls: "budget-strategy-wrap" });
    const group = stratWrap.createDiv({ cls: "budget-segmented budget-segmented-lg" });

    const choose = (label, wantSavings) => {
      const on = !!this.plugin.settings.savingsMode === wantSavings;
      const b = group.createEl("button", {
        text: label,
        cls: `budget-segment${on ? " budget-segment-on" : ""}`
      });
      b.setAttr(
        "title",
        wantSavings
          ? "Pause extra debt payoff and route the surplus into savings goals"
          : "Send the surplus to debt principal beyond the minimums"
      );
      b.onclick = async () => {
        if (on) return;
        this.plugin.settings.savingsMode = wantSavings;
        await writeJSON(this.app, FILES.settings, this.plugin.settings);
        new Notice(
          wantSavings
            ? "Savings Focus \u2014 extra payoff paused, surplus routed to your goals."
            : "Debt Reduction \u2014 surplus goes to principal beyond the minimums."
        );
        // Recalculates rather than just repainting: the strategy changes what
        // the allocator does, so every number on this page has to move with it.
        await this.plugin.refreshAfterDataChange();
      };
      return b;
    };
    choose("Debt Reduction", false);
    choose("Savings Focus", true);
  }

  // The three ways to check the Spendable figure: where every dollar this
  // period went, what has drawn the allowance down, and how the allowance was
  // arrived at. All three used to hang off the obligations card, which put an
  // explanation of the spending allowance under a list of bills. They explain
  // the hero number, so they live with it.
  renderBufferDetail(hero, r) {
    const box = hero.createDiv({ cls: "budget-hero-detail" });

    const spentSoFar = r.bufferSpent || 0;
    const alloc = r.bufferAllocation || null;
    const bc = (alloc && alloc.mode === "auto" && alloc.detail && alloc.detail.length ? alloc : r.bufferCalc) || {
      daysLeft: 0,
      detail: []
    };

    // Every outgoing dollar this period, and the one bucket that absorbed it.
    // The reconciliation answer in full: if a transaction isn't here, no bucket
    // claimed it; if it's here twice, something is wrong.
    const own = r.ownershipSummary;
    if (own && own.count) {
      const OWNER_LABELS = {
        debt: "Debt payments",
        fixed_expense: "Fixed bills",
        subscription: "Subscriptions",
        card_payment: "Card payments",
        variable_necessity: "Variable necessities",
        necessary_expense: "Necessary expenses",
        discretionary: "Spending allowance",
        income: "Money in"
      };
      const ownBox = this.collapsible(
        box,
        "ownership-breakdown",
        "Where this period's money went",
        `$${own.total.toFixed(2)} across ${own.count} transaction${own.count === 1 ? "" : "s"}`,
        false
      );
      own.byType.forEach((b) => {
        const isCard = b.type === "card_payment";
        const row = ownBox.createDiv({ cls: "budget-fixed-row" + (isCard ? " budget-owner-card" : "") });
        const col = row.createDiv({ cls: "budget-fixed-name budget-buffer-text" });
        col.createDiv({ text: OWNER_LABELS[b.type] || b.type });
        col.createDiv({
          text:
            `${b.count} transaction${b.count === 1 ? "" : "s"}` +
            (b.explicit ? ` · ${b.explicit} linked` : b.type === "discretionary" ? "" : " · matched by category"),
          cls: "budget-buffer-sub"
        });
        if (isCard) col.createDiv({ text: "Pays off spending already counted on the card", cls: "budget-buffer-sub budget-owner-card-note" });
        row.createSpan({ text: `$${b.amount.toFixed(2)}`, cls: "budget-amount" });
      });
    }

    // Where the spending actually went, so the number is checkable rather than
    // something the user has to take on faith.
    const spendDetail = (r.bufferSpending && r.bufferSpending.byCategory) || [];
    if (spendDetail.length) {
      const spentBox = this.collapsible(
        box,
        "buffer-spent",
        "What's used it",
        `$${spentSoFar.toFixed(2)} across ${spendDetail.length} categor${spendDetail.length === 1 ? "y" : "ies"}`,
        false
      );
      spentBox.createEl("p", {
        text: "Known bills and debt payments are accounted for separately — this is just your own spending.",
        cls: "budget-muted budget-apply-scope"
      });

      spendDetail.forEach((d) => {
        const row = spentBox.createDiv({ cls: "budget-fixed-row" });
        const col = row.createDiv({ cls: "budget-fixed-name budget-buffer-text" });
        col.createDiv({ text: d.category });
        if (d.refunded > 0.005) {
          col.createDiv({
            text: `$${d.gross.toFixed(2)} spent less $${d.refunded.toFixed(2)} refunded`,
            cls: "budget-buffer-sub"
          });
        }
        row.createSpan({ text: `$${d.net.toFixed(2)}`, cls: "budget-amount" });
      });
    }

    if (r.bufferMode === "auto" && bc.detail && bc.detail.length) {
      const breakdown = this.collapsible(
        box,
        "buffer-detail",
        "What that's made of",
        `${bc.detail.length} categor${bc.detail.length === 1 ? "y" : "ies"}`,
        false
      );
      bc.detail.forEach((d) => {
        const row = breakdown.createDiv({ cls: "budget-fixed-row" });
        const col = row.createDiv({ cls: "budget-fixed-name budget-buffer-text" });
        col.createDiv({ text: d.name });
        col.createDiv({
          text:
            d.basis === "over target"
              ? `over its $${d.target.toFixed(2)} target — assuming $${d.daily.toFixed(2)}/day continues`
              : d.basis === "on target"
                ? `on target — $${d.daily.toFixed(2)}/day`
                : `no target — last month's pace, $${d.daily.toFixed(2)}/day`,
          cls: "budget-buffer-sub"
        });
        row.createSpan({ text: `$${d.hold.toFixed(2)}`, cls: "budget-amount" });
      });
      breakdown.createEl("p", {
        text: "Plus 15% for the unforeseen. Only discretionary categories count — rent, insurance and transfers are already obligations.",
        cls: "budget-muted"
      });
    }
  }

  // Anything that needs saying before the numbers: an auto-rolled period, an
  // undecided sweep, a real deficit, an unreconciled obligation, an overrun.
  renderAlerts(container, r, ctx) {
    const { rules } = ctx;
    // so closing the modal doesn't strand the money until the next payday.
    const sweepSlot = container.createDiv();
    this.plugin.pendingSweep().then((rec) => {
      if (!rec || !sweepSlot.isConnected) return;
      const row = sweepSlot.createDiv({ cls: "budget-warning-soft budget-sweep-pending" });
      row.createSpan({
        text:
          `You finished ${rec.period_start} → ${rec.period_end} with $${rec.remaining.toFixed(2)} of your ` +
          `spending allowance unused.`
      });
      const reviewBtn = row.createEl("button", { text: "Move it to savings", cls: "budget-btn" });
      reviewBtn.onclick = () => this.plugin.openSweepModal(rec);
    });

    // Payments the budget already knows are bills or debt — it just doesn't know
    // WHICH one yet. This is ordinary bookkeeping, not a financial problem: the
    // spendable number is already correct, because these were never counted as
    // spending. Matching them only releases the reserve still held for the
    // obligation they paid. So it gets one quiet line, not a card.
    // Gated on there still being an open obligation of that kind: if nothing is
    // being held back, matching releases nothing and the line shouldn't appear.
    const needsMatching = (r.unreconciled && r.unreconciled.needsMatching) || [];
    if (needsMatching.length) {
      const row = container.createDiv({ cls: "budget-warning-soft budget-review-row" });
      const text = row.createDiv({ cls: "budget-review-text" });
      text.createDiv({
        text: `${needsMatching.length} payment${needsMatching.length === 1 ? "" : "s"} still need${needsMatching.length === 1 ? "s" : ""} matching`
      });
      text.createDiv({
        text:
          "These aren't counted as spending. Matching them tells the budget which bill or debt they already paid, " +
          "so it stops holding money back for it.",
        cls: "budget-review-sub"
      });
      const review = row.createEl("button", { text: "Review", cls: "budget-btn budget-review-btn mod-cta" });
      review.onclick = () => {
        new MatchPaymentsModal(this.app, this.plugin, {
          payments: needsMatching,
          pairs: (r.unreconciled && r.unreconciled.pairs) || [],
          obligations: r.periodObligations || [],
          rules: ctx.rules
        }).open();
      };
    }

    // Overspending the allowance is not a deficit — obligations are still
    // covered — but the money came out of what goals or debt were going to get,
    // so it shouldn't pass silently.
    if ((r.bufferOverrun || 0) > 0.005) {
      container.createDiv({ cls: "budget-warning-soft" }).setText(
        `You're $${r.bufferOverrun.toFixed(2)} past this period's $${(r.allocatedBuffer || 0).toFixed(2)} spending allowance. ` +
          `That came out of money earmarked for goals or debt, not out of thin air.`
      );
    }

  }

  // What this paycheck answers for, and what is left of the spending allowance.
  renderObligationsCard(grid, r, ctx) {
    const { rules } = ctx;
    const fixedCard = grid.createDiv({ cls: "budget-card" });
    fixedCard.createEl("h4", { text: "Due this pay period" });
    fixedCard.createEl("p", {
      text: "Bills, debt payments and subscriptions the budget already knows you owe.",
      cls: "budget-muted budget-card-sub"
    });
    const paidList = r.periodFixedPaid || [];
    if (r.periodFixed.length === 0 && paidList.length === 0) {
      fixedCard.createEl("p", { text: "None due before your next paycheck.", cls: "budget-muted" });
    } else {
      r.periodFixed.forEach((f) => {
        const row = fixedCard.createDiv({ cls: "budget-fixed-row" });
        row.createSpan({ text: f.name, cls: "budget-fixed-name" });
        row.createSpan({ text: `$${f.amount.toFixed(2)}`, cls: "budget-amount" });
        const payBtn = row.createEl("button", { text: "Mark Paid", cls: "budget-btn" });
        payBtn.onclick = async () => {
          const dueInstance = fixedExpenseDueInRange(f, r.todayStr, r.nextPaydayStr);
          if (!dueInstance) return;
          // Goes through the same modal as the settings flow, so the real
          // transaction gets linked here too. Without the link the payment
          // would be charged again against the spending allowance.
          const rules = await readJSON(this.app, FILES.rules, []);
          new MarkPaidModal(
            this.app,
            f,
            dueInstance,
            async (paidForDate, tx) => {
              const all = await readJSON(this.app, FILES.fixedExpenses, []);
              const idx = all.findIndex((e) => (f.id ? e.id === f.id : e.name === f.name));
              if (idx >= 0) {
                recordFixedPayment(all[idx], paidForDate, tx);
                await writeJSON(this.app, FILES.fixedExpenses, all);
                new Notice(
                  isRollingExpense(all[idx])
                    ? `"${f.name}" paid \u2014 next due ${all[idx].next_due_date}`
                    : `Marked "${f.name}" paid for ${paidForDate}`
                );
                await this.plugin.recalculate();
              }
            },
            this.plugin,
            rules
          ).open();
        };
      });

      paidList.forEach((f) => {
        const row = fixedCard.createDiv({ cls: "budget-fixed-row budget-fixed-paid" });
        const paidLabel = row.createDiv({ cls: "budget-fixed-name" });
        paidLabel.createDiv({ text: `${f.name} \u2014 paid` });
        // An expense marked paid with no linked transaction is the one case
        // that still double-counts: it's out of committed, but its real
        // payment is indistinguishable from ordinary spending, so it also
        // eats the allowance. Say so rather than guessing which one it was.
        const linkedForCycle = (f.linked_payments || []).some(
          (p) => p && f.last_paid_date && p.paid_for === f.last_paid_date
        );
        if (!linkedForCycle) {
          paidLabel.createDiv({ text: "no transaction linked", cls: "budget-buffer-sub" });
        }
        row.createSpan({ text: `$${f.amount.toFixed(2)}`, cls: "budget-amount" });

        if (!linkedForCycle) {
          const linkBtn = row.createEl("button", { text: "Link payment", cls: "budget-btn" });
          linkBtn.onclick = async () => {
            const rules = await readJSON(this.app, FILES.rules, []);
            new MarkPaidModal(
              this.app,
              f,
              f.last_paid_date,
              async (paidForDate, tx) => {
                if (!tx) return;
                const all = await readJSON(this.app, FILES.fixedExpenses, []);
                const idx = all.findIndex((e) => (f.id ? e.id === f.id : e.name === f.name));
                if (idx < 0) return;
                // Linking after the fact must not advance a rolling due date
                // a second time, so the link is recorded directly.
                if (!Array.isArray(all[idx].linked_payments)) all[idx].linked_payments = [];
                if (!all[idx].linked_payments.some((p) => p && p.tx_id === tx.id)) {
                  all[idx].linked_payments.push({
                    tx_id: tx.id,
                    amount: round2(Math.abs(tx.amount || 0)),
                    date: tx.date || paidForDate,
                    paid_for: f.last_paid_date
                  });
                }
                await writeJSON(this.app, FILES.fixedExpenses, all);
                new Notice(`Linked ${displayMerchant(tx.merchant_raw, rules)} to "${f.name}".`);
                await this.plugin.recalculate();
              },
              this.plugin,
              rules
            ).open();
          };
        }

        const undoBtn = row.createEl("button", { text: "Undo", cls: "budget-btn" });
        undoBtn.onclick = async () => {
          const all = await readJSON(this.app, FILES.fixedExpenses, []);
          const idx = all.findIndex((e) => (f.id ? e.id === f.id : e.name === f.name));
          if (idx >= 0) {
            const paidFor = all[idx].last_paid_date;
            if (isRollingExpense(all[idx]) && paidFor) {
              all[idx].next_due_date = paidFor; // roll back
            }
            clearFixedPayment(all[idx], paidFor);
            all[idx].last_paid_date = null;
            await writeJSON(this.app, FILES.fixedExpenses, all);
            new Notice(`Marked "${f.name}" as unpaid again`);
            await this.plugin.recalculate();
          }
        };
      });
    }

    // Minimum payments, showing what's already been paid this period so a
    // settled one reads as settled rather than silently disappearing.
    const mins = (r.dueInstallments || []).concat(r.dueRevolvingMins || []);
    mins.forEach((d) => {
      const li = fixedCard.createDiv({
        cls: `budget-fixed-row${d._settled ? " budget-fixed-paid" : ""}`
      });
      const label = d.provider || d.account_id || "Minimum payment";
      const heading = d._settled
        ? `${label} — paid`
        : d._paidThisPeriod > 0
          ? `${label} — $${d._paidThisPeriod.toFixed(2)} paid`
          : `${label} minimum`;
      // Which payments it counted, when it counted any: "Nov 6 · $23.24". If one
      // isn't the one you meant, it's on the debt's row under Debts.
      const counted = (d._payments || []).filter((p) => p.amount > 0);
      if (!counted.length) {
        li.createSpan({
          text: heading,
          // With Apply beside it, a long debt name wraps instead of being cut off.
          cls: d._settled ? "budget-fixed-name" : "budget-fixed-name budget-buffer-text"
        });
      } else {
        const nameCell = li.createSpan({ cls: "budget-fixed-name budget-buffer-text" });
        nameCell.createSpan({ text: heading });
        nameCell.createSpan({
          text: counted.map((p) => `${p.date ? formatShortDate(p.date) : "no date"} \u00b7 $${p.amount.toFixed(2)}`).join(", "),
          cls: "budget-buffer-sub"
        });
      }
      li.createSpan({
        text: d._settled ? `$${d._due.toFixed(2)}` : `$${d._remaining.toFixed(2)}`,
        cls: "budget-amount"
      });
      // Already paid, but not recorded here? Say which payment it was.
      if (!d._settled) {
        const apply = li.createEl("button", { text: "Apply", cls: "budget-btn" });
        apply.setAttr("title", "Pick the payment you already made");
        apply.onclick = () => this.plugin.openApplyPaymentForKey(debtKey(d));
      }
    });

    // Sinking funds: what's held back so far for each, and what each paycheck
    // carries. Paid, once the payment has come out of your account.
    (r.sinkingRows || []).forEach((s) => {
      const li = fixedCard.createDiv({ cls: "budget-fixed-row" });
      const name = li.createSpan({ cls: "budget-fixed-name budget-buffer-text" });
      name.createSpan({ text: s.name });
      name.createSpan({
        text:
          `$${s.perCheck.toFixed(2)} a check · ` +
          (s.overdue ? `was due ${formatShortDate(s.due)}` : `due ${formatShortDate(s.due)}`) +
          (s.saved > 0 ? ` · $${s.saved.toFixed(2)} in savings` : ""),
        cls: "budget-buffer-sub"
      });
      li.createSpan({ text: `$${s.hold.toFixed(2)}`, cls: "budget-amount" });
      const paid = li.createEl("button", { text: "Paid", cls: "budget-btn" });
      paid.setAttr("title", "Pick the payment that covered this due date");
      paid.onclick = () => this.plugin.markSinkingPaid(s.id);
    });

    if (r.earmarked > 0) {
      const li = fixedCard.createDiv({ cls: "budget-fixed-row" });
      li.createSpan({ text: "Earmarked for savings goals", cls: "budget-fixed-name" });
      li.createSpan({ text: `$${r.earmarked.toFixed(2)}`, cls: "budget-amount" });
    }

    // The buffer row and the three drill-downs that explained it moved to the
    // hero, beside the Spendable figure they describe; the standalone
    // necessities card is now nested under subscriptions. What is left here is
    // exactly what the card claims to be: things due this pay period.

    if (r.minimumsPaid > 0) {
      fixedCard.createEl("p", {
        text: `$${r.minimumsPaid.toFixed(2)} total paid in minimums this period.`,
        cls: "budget-muted"
      });
    }

  }

  // Kept subscriptions billing before payday.
  renderSubsCard(grid, r) {
    const subsDue = r.upcomingSubs || [];
    const subsCard = grid.createDiv({ cls: "budget-card" });
    const subsHead = subsCard.createDiv({ cls: "budget-sub-head" });
    subsHead.createEl("h4", { text: "Upcoming subscriptions due" });
    if (subsDue.length) {
      subsHead.createSpan({ text: `$${r.periodSubsTotal.toFixed(2)}`, cls: "budget-sub-total" });
      const list = subsCard.createEl("ul", { cls: "budget-list" });
      subsDue.forEach((s) => {
        const li = list.createEl("li");
        const nameCol = li.createDiv({ cls: "budget-sub-text-col" });
        nameCol.createDiv({ text: s.key });
        nameCol.createDiv({ text: `renews ${s.dueDate} \u00b7 ${s.cadenceLabel}`, cls: "budget-sub-meta" });
        li.createSpan({ text: `$${s.amount.toFixed(2)}`, cls: "budget-amount" });
      });
    } else {
      subsCard.createEl("p", {
        text: "None billing before your next paycheck. Only subscriptions marked \u201cKeep\u201d are counted here.",
        cls: "budget-muted"
      });
    }

    // Projected necessities used to own a whole card. It is the same kind of
    // thing as a subscription — money the budget expects to go out before
    // payday that nobody sent a bill for — so it shares this one, below a rule.
    const vn = r.variableNecessities;
    if (vn && vn.detail && vn.detail.length) {
      const nHead = subsCard.createDiv({ cls: "budget-sub-head budget-nested-head" });
      nHead.createEl("h4", { text: "Projected necessities" });
      nHead.createSpan({
        text: `$${(r.variableNecessitiesTotal || 0).toFixed(2)}`,
        cls: "budget-sub-total"
      });

      vn.detail.forEach((d) => {
        const row = subsCard.createDiv({ cls: "budget-fixed-row budget-necessity-row" });
        const col = row.createDiv({ cls: "budget-fixed-name budget-buffer-text" });
        col.createDiv({ text: d.category });
        if (!d.sufficientHistory) {
          col.createDiv({ text: "Not enough history to estimate", cls: "budget-buffer-sub" });
          row.createSpan({ text: "—", cls: "budget-amount budget-muted" });
          return;
        }
        // The explanatory paragraph under this list is gone; each row already
        // says it is a forecast from purchase history, which is the part that
        // mattered.
        col.createDiv({
          text:
            `~${d.projectedCount} ${d.projectedCount === 1 ? "purchase" : "purchases"} before payday · ` +
            `~$${d.medianAmount.toFixed(2)} each · typical gap ${d.medianGap} day${d.medianGap === 1 ? "" : "s"}`,
          cls: "budget-buffer-sub"
        });
        row.createSpan({ text: `$${d.reserveAmount.toFixed(2)}`, cls: "budget-amount" });
      });
    }
  }

  // Where surplus is recommended to go — debt on one side, goals on the other.
  //
  // These were two separate cards in a two-column grid, which meant two narrow
  // boxes answering halves of one question, and Savings Mode made it worse: the
  // savings card only appeared when the mode was on, so the payoff card sat
  // beside a hole. One full-width card with two columns says what is actually
  // true — these are the two places a surplus can go, and the mode decides which
  // one gets it.
  renderRecommendationsCard(grid, r) {
    // No card heading: the two column headers already say what this is, and a
    // title above them was a third label for the same thing.
    const card = grid.createDiv({ cls: "budget-card budget-card-wide" });
    const split = card.createDiv({ cls: "budget-split" });

    // ---- Debt payoff ----
    const payoff = split.createDiv();
    payoff.createEl("h5", { text: "Recommended payoff" });
    if (r.savingsMode) {
      payoff.createEl("p", {
        text:
          "Paused while Savings Focus is on \u2014 switch to Debt Reduction at the top of the " +
          "dashboard to see payoff targets.",
        cls: "budget-muted"
      });
    } else if (!r.payoffBreakdown || r.payoffBreakdown.length === 0) {
      payoff.createEl("p", { text: "Nothing recommended beyond minimums this period.", cls: "budget-muted" });
    } else {
      const list = payoff.createEl("ul", { cls: "budget-list" });
      r.payoffBreakdown.forEach((p) => {
        const li = list.createEl("li");
        li.createSpan({ text: p.target });
        li.createSpan({ text: `$${p.amount.toFixed(2)}`, cls: "budget-amount" });
        li.createEl("div", { text: p.reason, cls: "budget-muted budget-reason" });
      });
    }

    // ---- Savings ----
    const savings = split.createDiv();
    savings.createEl("h5", { text: "Recommended savings" });
    const listSavings = (entries) => {
      const list = savings.createEl("ul", { cls: "budget-list" });
      entries.forEach((b) => {
        const li = list.createEl("li");
        li.createSpan({ text: b.target });
        li.createSpan({ text: `$${b.amount.toFixed(2)}`, cls: "budget-amount budget-positive" });
        li.createEl("div", { text: b.reason, cls: "budget-muted budget-reason" });
      });
    };
    if (!r.savingsMode) {
      // In Debt Reduction the only savings are capped funds, which refill
      // ahead of extra principal. Said so, because otherwise money going to a
      // fund while the switch says "Debt Reduction" looks like a mistake.
      const fundAsks = (r.savingsBreakdown || []).filter((b) => b && b.fund);
      if (fundAsks.length) {
        listSavings(fundAsks);
        savings.createEl("p", {
          text:
            "Capped funds refill before extra principal; the rest of the surplus goes to debt. Switch to " +
            "Savings Focus at the top of the dashboard to route it to your goals instead.",
          cls: "budget-muted"
        });
        return;
      }
      // Previously this column simply did not exist when the mode was off,
      // which read as "savings isn't a thing" rather than "it's switched off".
      savings.createEl("p", {
        text:
          "Debt Reduction is on, so surplus goes to principal. Switch to Savings Focus at the top " +
          "of the dashboard to route it to your goals instead.",
        cls: "budget-muted"
      });
    } else {
      const sb = r.savingsBreakdown || [];
      if (!sb.length) {
        savings.createEl("p", {
          text:
            (r.availableForDebt || 0) <= 0
              ? "Nothing left to allocate after obligations and your safety buffer."
              : "No goals with anything left to fund. Create one and it'll be allocated here.",
          cls: "budget-muted"
        });
      } else {
        listSavings(sb);
        savings.createEl("p", {
          text: `$${r.recommendedSavings.toFixed(2)} allocated to goals${sb.some((b) => b && b.fund) ? " and capped funds" : ""}.`,
          cls: "budget-muted"
        });
      }
    }
  }

  // ---- Capped funds ----
  //
  // One fund, three looks, depending on where it has been put: a figure in the
  // hero, a card of its own among the cards, or a row in Savings goals. What it
  // says is the same everywhere and comes from fundFacts, so the three can only
  // differ in layout.

  fundFacts(fund, ctx, r) {
    const p = fundProgress(fund, (ctx && ctx.accounts) || []);
    const entry = ((r && r.savingsBreakdown) || []).find((b) => b && b.fund && b.id === fund.id) || null;
    const today = todayLocal();
    // Stale once it's a few days old; with no date at all it's stale too — an
    // account synced before balances were dated, which the next sync fixes.
    const age = fundBalanceAge(p, today);
    const stale = !!p.account && p.known && (age == null || age > FUND_STALE_DAYS);
    const tooOld = !!p.account && p.known && !fundBalanceFresh(p, today);

    let status;
    let statusCls = "";
    if (!p.account) {
      status = "Its account is gone — edit the fund to choose another";
      statusCls = "budget-negative";
    } else if (!p.known) {
      status = "No balance yet — it arrives with the next sync";
    } else if (p.over > 0.005) {
      status = `$${p.over.toFixed(2)} over the cap`;
    } else if (p.complete) {
      status = "At its cap";
    } else {
      status = `$${p.remaining.toFixed(2)} below the cap`;
    }

    // The hero's one line under the bar: the cap is already in it, so it isn't
    // repeated as "of $1000 cap \u00b7 $359 below the cap".
    const cap = `$${p.target.toFixed(2)} cap`;
    let capLine;
    if (!p.account || !p.known) capLine = `${cap} \u00b7 ${status.charAt(0).toLowerCase()}${status.slice(1)}`;
    else if (p.over > 0.005) capLine = `$${p.over.toFixed(2)} over its ${cap}`;
    else if (p.complete) capLine = `At its ${cap}`;
    else capLine = `$${p.remaining.toFixed(2)} below its ${cap}`;

    let source = "";
    if (p.account) {
      const asOf = p.asOf ? formatChartDate(p.asOf).replace(`, ${today.slice(0, 4)}`, "") : "";
      source = `${accountLabel(p.account)}${asOf ? ` \u00b7 as of ${asOf}` : ""}${stale ? " \u2014 sync to refresh" : ""}`;
    }

    // What to do this period, or why there's nothing to do.
    const period = (r && r.fundPeriods && r.fundPeriods[fund.id]) || null;
    let ask = null;
    if (entry) ask = `Move $${entry.amount.toFixed(2)} in this period`;
    else if (tooOld) ask = "Its balance is too old to go by \u2014 sync before moving anything in";
    else if (p.known && p.remaining > 0 && r) {
      if (period && period.moved > 0 && period.moved >= period.share - 0.005) {
        ask = `Done for this period \u2014 $${period.moved.toFixed(2)} moved in`;
      } else if ((r.availableForDebt || 0) <= 0) ask = "No surplus this period, so nothing to move in";
      else if (p.pct >= 95) ask = "Close to its cap, so it isn't asking for anything this period";
      else ask = "Nothing left over for it this period";
    }
    // Status and source as one run of text. The meta row is a wrapping flex
    // row, so separate pieces broke onto new lines that began with a dot.
    const meta = source ? `${status} \u00b7 ${source}` : status;
    const metaCls = statusCls || (stale ? "budget-fund-stale" : "");
    return { p, entry, stale, status, statusCls, source, ask, capLine, meta, metaCls };
  }

  fundBar(parent, p, extra = "") {
    const track = parent.createDiv({ cls: `budget-progress-track budget-fund-track${extra ? ` ${extra}` : ""}` });
    const fill = track.createDiv({ cls: `budget-progress-fill budget-fund-fill${p.complete ? " budget-progress-done" : ""}` });
    fill.style.width = `${p.pct.toFixed(1)}%`;
    track.setAttr("role", "progressbar");
    track.setAttr("aria-valuemin", "0");
    track.setAttr("aria-valuemax", String(p.target));
    track.setAttr("aria-valuenow", String(Math.max(0, p.saved)));
    return track;
  }

  // Desktop only. Dragging needs a pointer and Obsidian's mobile web views don't
  // start an HTML drag from a touch, so on a phone the Move button is the way.
  fundGrip(parent, fund, source) {
    if (isMobileApp()) return null;
    const grip = parent.createSpan({ text: "\u283F", cls: "budget-fund-grip" });
    grip.setAttr("draggable", "true");
    // The Move button next to it does the same thing and is reachable by
    // keyboard; the grip is a pointer shortcut, so it stays out of the tab order.
    grip.setAttr("aria-hidden", "true");
    grip.setAttr("title", "Drag to the hero, the cards or Savings goals");
    grip.addEventListener("dragstart", (e) => {
      const from = fundPlacement(fund);
      this.fundDrag = { id: fund.id, from };
      if (e && e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        // A private type, so dropping it into a note doesn't paste anything.
        e.dataTransfer.setData("application/x-budget-fund", fund.id);
        if (source && typeof e.dataTransfer.setDragImage === "function") e.dataTransfer.setDragImage(source, 12, 12);
      }
      // Marked on the next tick, not now. Revealing the drop targets moves the
      // page under the pointer, and Chromium abandons a drag whose source moves
      // during dragstart.
      const root = this.overviewEl;
      if (root) {
        setTimeout(() => {
          if (!this.fundDrag || this.overviewEl !== root) return;
          root.addClass("budget-fund-dragging");
          root.addClass(`budget-fund-from-${from}`);
        }, 0);
      }
    });
    grip.addEventListener("dragend", () => this.endFundDrag());
    return grip;
  }

  endFundDrag() {
    this.fundDrag = null;
    const root = this.overviewEl;
    if (!root) return;
    ["budget-fund-dragging"].concat(FUND_PLACEMENTS.map((p) => `budget-fund-from-${p}`)).forEach((c) => root.toggleClass(c, false));
  }

  // Where a dragged fund can land. Hidden until a drag starts.
  fundDropSlot(parent, placement, text) {
    if (isMobileApp()) return null;
    const slot = parent.createDiv({ cls: `budget-fund-drop budget-fund-drop-${placement}`, text });
    const accept = (e) => {
      if (!this.fundDrag) return false;
      if (e && typeof e.preventDefault === "function") e.preventDefault();
      if (e && e.dataTransfer) e.dataTransfer.dropEffect = "move";
      return true;
    };
    slot.addEventListener("dragenter", (e) => {
      if (accept(e)) slot.addClass("budget-fund-drop-over");
    });
    slot.addEventListener("dragover", (e) => {
      if (accept(e)) slot.addClass("budget-fund-drop-over");
    });
    slot.addEventListener("dragleave", () => slot.toggleClass("budget-fund-drop-over", false));
    slot.addEventListener("drop", async (e) => {
      if (!accept(e)) return;
      const id = this.fundDrag.id;
      this.endFundDrag();
      await this.plugin.moveCappedFund(id, placement);
    });
    return slot;
  }

  fundMoveButton(parent, fund, cls = "budget-btn") {
    const btn = parent.createEl("button", { text: "Move", cls });
    btn.setAttr("aria-haspopup", "menu");
    btn.setAttr("title", "Choose where this fund shows on the Overview");
    btn.onclick = (evt) => this.openFundMoveMenu(fund, btn, evt);
    return btn;
  }

  openFundMoveMenu(fund, btn, evt) {
    const menu = new Menu();
    const here = fundPlacement(fund);
    FUND_PLACEMENTS.forEach((p) => {
      menu.addItem((item) => {
        const canCheck = typeof item.setChecked === "function";
        item.setTitle(canCheck || p !== here ? FUND_PLACEMENT_LABELS[p] : `${FUND_PLACEMENT_LABELS[p]} (here now)`);
        if (canCheck) item.setChecked(p === here);
        item.onClick(() => {
          if (p !== here) this.plugin.moveCappedFund(fund.id, p);
        });
      });
    });
    // Anchored to the button rather than the pointer, so opening it from the
    // keyboard puts it somewhere sensible instead of the window's corner.
    const rect = btn && typeof btn.getBoundingClientRect === "function" ? btn.getBoundingClientRect() : null;
    if (rect) menu.showAtPosition({ x: rect.left, y: rect.bottom });
    else if (evt) menu.showAtMouseEvent(evt);
    return menu;
  }

  fundButtons(parent, fund, ctx, { compact = false } = {}) {
    const cls = compact ? "budget-basis-btn" : "budget-btn";
    this.fundMoveButton(parent, fund, cls);
    const edit = parent.createEl("button", { text: "Edit", cls });
    edit.onclick = () => this.plugin.promptCappedFund(fund);
    if (compact) return;
    const del = parent.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
    del.onclick = () => this.confirmDeleteFund(fund, ctx);
  }

  confirmDeleteFund(fund, ctx) {
    const account = ((ctx && ctx.accounts) || []).find((a) => a.id === fund.account_id);
    new ConfirmModal(this.app, {
      title: `Delete “${fund.name}”?`,
      body: [
        "It stops showing on the Overview and stops asking for surplus.",
        account
          ? `${accountLabel(account)} stays in your accounts and keeps syncing, and its balance and transactions aren't touched. Remove it under Settings → Accounts if you don't want it at all.`
          : null
      ],
      onConfirm: async () => {
        await this.plugin.deleteCappedFund(fund);
      }
    }).open();
  }

  // In the hero: a figure beside Spendable and Total flexibility.
  renderFundHero(figures, fund, ctx, r) {
    const f = this.fundFacts(fund, ctx, r);
    const block = figures.createDiv({ cls: "budget-hero-block budget-hero-secondary budget-fund budget-fund-hero" });
    if (f.source) block.setAttr("title", f.source);
    const label = block.createDiv({ cls: "budget-hero-label budget-fund-label" });
    this.fundGrip(label, fund, block);
    label.createSpan({ text: fund.name });
    block.createEl("div", {
      text: f.p.known ? `$${f.p.saved.toFixed(2)}` : "—",
      cls: `budget-hero-number budget-fund-number${f.p.known ? " budget-fund-glow" : ""}`
    });
    this.fundBar(block, f.p, "budget-fund-hero-track");
    block.createEl("div", { text: f.capLine, cls: `budget-hero-sub ${f.statusCls}`.trim() });
    if (f.ask) block.createEl("div", { text: f.ask, cls: `budget-hero-sub${f.entry ? " budget-fund-ask" : ""}` });
    if (f.stale) block.createEl("div", { text: f.source, cls: "budget-hero-sub budget-fund-stale" });
    this.fundButtons(block.createDiv({ cls: "budget-fund-hero-btns" }), fund, ctx, { compact: true });
  }

  // Among the cards: a full-width card of its own.
  renderFundCard(grid, fund, ctx, r) {
    const f = this.fundFacts(fund, ctx, r);
    const card = grid.createDiv({ cls: "budget-card budget-card-wide budget-fund budget-fund-card" });
    const head = card.createDiv({ cls: "budget-sub-head" });
    const title = head.createDiv({ cls: "budget-fund-title" });
    this.fundGrip(title, fund, card);
    title.createEl("h4", { text: fund.name });
    title.createSpan({ text: "capped fund", cls: "budget-badge budget-badge-fund" });
    const fig = head.createDiv({ cls: "budget-fund-figure" });
    fig.createSpan({ text: f.p.known ? `$${f.p.saved.toFixed(2)}` : "—", cls: `budget-fund-number${f.p.known ? " budget-fund-glow" : ""}` });
    fig.createSpan({ text: ` of $${f.p.target.toFixed(2)} cap`, cls: "budget-fund-cap" });
    this.fundBar(card, f.p, "budget-fund-card-track");

    card.createDiv({ cls: "budget-goal-meta budget-fund-meta" }).createSpan({ text: f.meta, cls: f.metaCls });

    if (f.entry) {
      const ask = card.createDiv({ cls: "budget-fund-ask-row" });
      ask.createSpan({ text: f.ask, cls: "budget-fund-ask" });
      ask.createSpan({ text: ` — ${f.entry.reason}`, cls: "budget-muted" });
    } else if (f.ask) {
      card.createDiv({ text: f.ask, cls: "budget-goal-meta" });
    }
    this.fundButtons(card.createDiv({ cls: "budget-goal-btns" }), fund, ctx);
  }

  // In Savings goals: a row like the goals around it, minus the parts that
  // don't apply — no Add Funds, no pin, no contributions ledger.
  renderFundGoalRow(goalsCard, fund, ctx, r) {
    const f = this.fundFacts(fund, ctx, r);
    const row = goalsCard.createDiv({ cls: "budget-goal-row budget-fund budget-fund-row" });
    const top = row.createDiv({ cls: "budget-goal-top" });
    const nameEl = top.createDiv({ cls: "budget-goal-name" });
    this.fundGrip(nameEl, fund, row);
    nameEl.createSpan({ text: fund.name });
    nameEl.createSpan({ text: "capped fund", cls: "budget-badge budget-badge-fund" });
    if (f.p.complete) nameEl.createSpan({ text: "at cap", cls: "budget-badge budget-badge-keep" });
    // The balance and the ceiling as two parts, so the balance can carry the
    // fund's glow the way it does in the hero and on its card.
    const amt = top.createSpan({ cls: "budget-amount" });
    amt.createSpan({ text: f.p.known ? `$${f.p.saved.toFixed(2)}` : "—", cls: `budget-fund-number${f.p.known ? " budget-fund-glow" : ""}` });
    amt.createSpan({ text: ` / $${f.p.target.toFixed(2)}` });
    this.fundBar(row, f.p);
    row.createDiv({ cls: "budget-goal-meta budget-fund-meta" }).createSpan({ text: f.meta, cls: f.metaCls });
    if (f.ask) row.createDiv({ cls: "budget-goal-meta" }).createSpan({ text: f.ask, cls: f.entry ? "budget-fund-ask" : "" });
    this.fundButtons(row.createDiv({ cls: "budget-goal-btns" }), fund, ctx);
  }

  renderFundCards(grid, r, ctx) {
    const funds = cappedFunds(ctx && ctx.savingsGoals);
    funds.filter((f) => fundPlacement(f) === "cards").forEach((f) => this.renderFundCard(grid, f, ctx, r));
    if (funds.length) this.fundDropSlot(grid, "cards", "Drop here to show it as a card");
  }

  // Transfers in an account several goals share, waiting for you to say which
  // goal each was for. Same badge-and-panel as the label inbox; one button per
  // goal (the one a logged contribution points to marked as the likely one),
  // and "Not for a goal" for interest, a stray deposit, or money that was
  // there before.
  renderGoalTransferInbox(container, ask, ctx) {
    const { rules } = ctx;
    const goalsById = new Map(assignableGoals(ctx.savingsGoals).map((g) => [g.id, g]));
    const n = ask.length;
    if (!this.goalInboxId) this.goalInboxId = `budget-goal-inbox-${Math.random().toString(36).slice(2, 8)}`;
    const inbox = container.createDiv({ cls: "budget-inbox budget-goal-inbox" });
    const badge = inbox.createEl("button", { cls: "budget-inbox-badge", attr: { type: "button", "aria-controls": this.goalInboxId } });
    badge.createSpan({ text: "!", cls: "budget-inbox-dot", attr: { "aria-hidden": "true" } });
    badge.createSpan({
      text: n === 1 ? "1 savings transfer needs a goal" : `${n} savings transfers need a goal`,
      cls: "budget-inbox-text"
    });
    const action = badge.createSpan({ cls: "budget-inbox-action" });
    badge.createSpan({ cls: "budget-inbox-chevron", attr: { "aria-hidden": "true" } });
    const panel = inbox.createDiv({
      cls: "budget-inbox-panel",
      attr: { id: this.goalInboxId, role: "region", "aria-label": "Savings transfers that need a goal" }
    });
    const list = panel.createDiv({ cls: "budget-inbox-panel-inner" }).createDiv({ cls: "budget-card budget-inbox-list" });
    // Newest first, like the label inbox.
    const queue = ask.slice().sort((a, b) => (a.tx.date < b.tx.date ? 1 : a.tx.date > b.tx.date ? -1 : 0));
    const shown = queue.slice(0, isMobileApp() ? 10 : 20);
    const account = (id) => (ctx.accounts || []).find((a) => a && a.id === id);
    shown.forEach(({ tx, goalIds, suggested }) => {
      const row = list.createDiv({ cls: "budget-recent-row budget-inbox-row budget-goal-inbox-row" });
      const main = row.createDiv({ cls: "budget-recent-main" });
      main.createSpan({ text: displayMerchant(tx.merchant_raw, rules), cls: "budget-recent-name" }).setAttr("title", tx.merchant_raw || "");
      main.createSpan({ text: `${tx.date} \u00b7 ${accountLabel(account(tx.account_id)) || tx.account_id}`, cls: "budget-recent-date" });
      const meta = row.createDiv({ cls: "budget-recent-meta" });
      const into = tx.amount > 0;
      meta.createSpan({
        text: into ? `+$${tx.amount.toFixed(2)}` : `-$${Math.abs(tx.amount).toFixed(2)}`,
        cls: into ? "budget-positive budget-tx-amount" : "budget-negative budget-tx-amount"
      });
      const btns = row.createDiv({ cls: "budget-goal-btns budget-goal-inbox-btns" });
      const answer = async (goalId, label) => {
        const done = await this.plugin.answerGoalTransfer(tx.id, goalId);
        if (!done) {
          new Notice("That transfer or goal has changed since this opened. Take another look.");
        } else if (done.skipped) {
          new Notice("Left out of your goals.");
        } else {
          new Notice(
            `$${Math.abs(tx.amount).toFixed(2)} ${into ? "added to" : "taken off"} ${label}` +
              (done.matched ? ", matched to the contribution you logged." : ".")
          );
        }
        await this.plugin.refreshAfterDataChange();
      };
      goalIds.forEach((id) => {
        const g = goalsById.get(id);
        if (!g) return;
        const likely = (suggested || []).includes(id);
        const b = btns.createEl("button", { text: g.name, cls: `budget-btn${likely ? " mod-cta" : ""}` });
        b.setAttr("title", likely ? `You logged a contribution of this amount to ${g.name}` : `${into ? "Add this to" : "Take this off"} ${g.name}`);
        b.onclick = () => answer(id, g.name);
      });
      const skip = btns.createEl("button", { text: "Not for a goal", cls: "budget-btn" });
      skip.setAttr("title", "Interest, a stray deposit, or money that was already there — don't count it toward any goal");
      skip.onclick = () => answer(null, "");
    });
    if (n > shown.length) {
      list.createEl("p", { text: `${n - shown.length} more after these.`, cls: "budget-muted budget-inbox-more" });
    }
    bindInboxToggle({ inbox, badge, action }, { open: !!this.goalInboxOpen, onChange: (open) => (this.goalInboxOpen = open) });
  }

  renderGoalsCard(container, ctx) {
    const { allTx, rules } = ctx;
    const txById = new Map((allTx || []).filter((t) => t && t.id).map((t) => [t.id, t]));
    // ---- Savings goals ----
    // Capped funds share the goals file but not this list, unless one has been
    // put here; they render after the goals, which is also the order surplus
    // reaches them.
    const goals = regularGoals(ctx.savingsGoals);
    const sinking = sinkingFunds(ctx.savingsGoals);
    const allFunds = cappedFunds(ctx.savingsGoals);
    const fundsHere = allFunds.filter((f) => fundPlacement(f) === "goals");
    const goalsCard = container.createDiv({ cls: "budget-card budget-goals-card" });
    const goalsHead = goalsCard.createDiv({ cls: "budget-sub-head" });
    goalsHead.createEl("h4", { text: "Savings goals" });
    const headBtns = goalsHead.createDiv({ cls: "budget-goals-head-btns" });
    const addGoalBtn = headBtns.createEl("button", { text: "New goal", cls: "budget-btn" });
    addGoalBtn.onclick = () => {
    new SavingsGoalModal(this.app, async (goal) => {
      goal.id = genId("goal");
      goal.contributions = [];
      tidyGoalPlacement(goal);
      const list = await readJSON(this.app, FILES.savingsGoals, []);
      list.push(goal);
      await writeJSON(this.app, FILES.savingsGoals, list);
      const added = goal.account_id ? await this.plugin.assignGoalTransfersNow() : 0;
      new Notice(`Created goal: ${goal.name}.` + goalTransfersAddedText(added));
      await this.plugin.refreshAfterDataChange();
    }, null, goalPlacementChoices(ctx.accounts, ctx.savingsGoals)).open();
    };
    const addFundBtn = headBtns.createEl("button", { text: "New capped fund", cls: "budget-btn" });
    addFundBtn.setAttr("title", "A fund that follows a savings account's balance, up to a ceiling");
    addFundBtn.onclick = () => this.plugin.promptCappedFund();
    const addSinkBtn = headBtns.createEl("button", { text: "New sinking fund", cls: "budget-btn" });
    addSinkBtn.setAttr("title", "A bill like rent, set aside a little each paycheck");
    addSinkBtn.onclick = () => this.plugin.promptSinkingFund();

    if (allFunds.length) this.fundDropSlot(goalsCard, "goals", "Drop here to show it in Savings goals");

    const transferQueue = goalTransferQueue(allTx, ctx.savingsGoals);
    if (transferQueue.ask.length) this.renderGoalTransferInbox(goalsCard, transferQueue.ask, ctx);

    if (goals.length === 0 && !fundsHere.length && !sinking.length) {
    goalsCard.createEl("p", {
      text: "No goals yet. Sinking funds are useful for irregular costs \u2014 vet bills, car repairs, annual renewals.",
      cls: "budget-muted"
    });
    } else {
    const periodDays = this.lastResult ? Math.max(daysBetween(this.lastResult.todayStr, this.lastResult.nextPaydayStr), 1) : 14;
    const payScheduleNow = resolvePaySchedule(this.plugin.settings, allTx);
    // What each goal kept in checking has that checking doesn't.
    const cover = checkingCover(ctx.savingsGoals, ctx.accounts);
    const cashName = (cashAccount(ctx.accounts) && accountLabel(cashAccount(ctx.accounts))) || "Checking";
    goals.concat(sinking).forEach((g) => {
      // A sinking fund shows what's set aside for it, not a goal's saved amount.
      const sinkRow = isSinkingFund(g) ? sinkingHold(g, { schedule: payScheduleNow, todayStr: todayLocal(), periodDays }) : null;
      const p = sinkRow ? sinkingProgress(sinkRow) : goalProgress(g);
      const row = goalsCard.createDiv({ cls: "budget-goal-row" });

      const top = row.createDiv({ cls: "budget-goal-top" });
      const nameEl = top.createDiv({ cls: "budget-goal-name" });
      nameEl.createSpan({ text: g.name });
      if (p.complete) nameEl.createSpan({ text: "funded", cls: "budget-badge budget-badge-keep" });
      top.createSpan({
        text: `$${p.saved.toFixed(2)} / $${p.target.toFixed(2)}`,
        cls: "budget-amount"
      });

      // Dashed and red when what's set aside in checking isn't all there.
      const uncovered = isCheckingGoal(g) ? cover.get(g.id) || 0 : 0;
      const unbacked = uncovered > 0;
      const track = row.createDiv({ cls: `budget-progress-track${unbacked ? " budget-progress-short" : ""}` });
      if (unbacked) track.setAttr("title", `$${uncovered.toFixed(2)} of this isn't in ${cashName}`);
      const fill = track.createDiv({ cls: `budget-progress-fill${p.complete ? " budget-progress-done" : ""}` });
      fill.style.width = `${p.pct.toFixed(1)}%`;

      // One quiet line under the bar: what's left, the pace it asks, and which
      // account it follows. Notes that only matter sometimes live in the
      // tooltip instead of taking a line of their own.
      const meta = row.createDiv({ cls: "budget-goal-meta" });
      const pace = goalPace(g, todayLocal(), periodDays, resolvePaySchedule(this.plugin.settings, allTx));
      const bits = [];
      let note = "";
      const due = g.target_date ? formatShortDate(g.target_date) : "";
      if (sinkRow) {
        bits.push(`$${sinkRow.perCheck.toFixed(2)} a check`, sinkRow.overdue ? `was due ${formatShortDate(sinkRow.due)}` : `due ${formatShortDate(sinkRow.due)}`);
      } else if (p.complete) {
        bits.push("Goal reached.");
      } else if (pace && g.target_date) {
        bits.push(`$${p.remaining.toFixed(2)} to go`);
        if (pace.days <= 0) {
          bits.push(`target date ${due} has passed`);
        } else if (pace.paychecks === 0) {
          bits.push(`no paycheck before ${due}, so it all comes from this one`);
        } else if (pace.exact) {
          bits.push(`${pace.paychecks} paycheck${pace.paychecks === 1 ? "" : "s"} of $${pace.perPeriod.toFixed(2)}`, `by ${due}`);
          if (pace.inferred) note = "Pay schedule inferred from your paycheck history.";
        } else {
          bits.push(`about $${pace.perPeriod.toFixed(2)} a paycheck`, `by ${due} (${pace.days} days)`);
          note = "Set a pay schedule in Settings for an exact count.";
        }
      } else {
        bits.push(`$${p.remaining.toFixed(2)} to go`);
      }
      const goalAccount = g.account_id ? (ctx.accounts || []).find((a) => a && a.id === g.account_id) : null;
      if (isCheckingGoal(g)) bits.push(`set aside in ${cashName}`);
      if (g.account_id) {
        bits.push(
          `follows ${goalAccount ? accountLabel(goalAccount) : `${g.account_id} (no longer in your accounts)`}` +
            (g.track_from && !sinkRow ? ` since ${formatShortDate(g.track_from)}` : "")
        );
      }
      const metaSpan = meta.createSpan({ text: bits.join(" \u00b7 ") });
      if (note) metaSpan.setAttr("title", note);

      const btns = row.createDiv({ cls: "budget-goal-btns" });

      if (sinkRow) {
        const paidBtn = btns.createEl("button", { text: "Paid", cls: "budget-btn" });
        paidBtn.setAttr("title", "Pick the payment that covered this due date");
        paidBtn.onclick = () => this.plugin.markSinkingPaid(g.id);
        if ((g.linked_payments || []).length) {
          const undoPaid = btns.createEl("button", { text: "Undo last paid", cls: "budget-btn" });
          undoPaid.onclick = () => this.plugin.undoSinkingPaid(g.id);
        }
      }

      if (!sinkRow) {
      // Pinning is one goal at a time, so this toggles rather than accumulates.
      const pinBtn = btns.createEl("button", {
        text: g.pinned ? "Unpin" : "Pin to dashboard",
        cls: `budget-btn${g.pinned ? " budget-btn-necessity" : ""}`
      });
      pinBtn.setAttr(
        "title",
        g.pinned
          ? "Stop showing this goal at the top of the Overview"
          : "Show this goal at the top of the Overview, replacing whatever is pinned now"
      );
      pinBtn.onclick = async () => {
        await setPinnedGoal(this.app, g.pinned ? null : g.id);
        new Notice(g.pinned ? `Unpinned ${g.name}.` : `Pinned ${g.name} to the dashboard.`);
        await this.plugin.refreshAfterDataChange();
      };

      const fundBtn = btns.createEl("button", { text: "Add Funds", cls: "budget-btn mod-cta" });
      fundBtn.onclick = () => {
        new AddFundsModal(this.app, g, this.lastResult ? this.lastResult.freeCash : null, async (amount, note) => {
          const updated = await addGoalFunds(this.app, g.id, amount, note);
          if (updated) {
            new Notice(
              `$${Math.abs(amount).toFixed(2)} ${amount < 0 ? "removed from" : "added to"} ${updated.name}.` +
                (amount > 0 ? (isCheckingGoal(updated) ? " Set aside in checking." : " Held back from free cash until matched to a transfer.") : "")
            );
            await this.plugin.refreshAfterDataChange();
          }
        }).open();
      };
      }
      const editBtn = btns.createEl("button", { text: "Edit", cls: "budget-btn" });
      editBtn.onclick = () => {
        if (sinkRow) {
          this.plugin.promptSinkingFund(g);
          return;
        }
        new SavingsGoalModal(
          this.app,
          async (patch) => {
            const list = await readJSON(this.app, FILES.savingsGoals, []);
            const i = list.findIndex((x) => x.id === g.id);
            if (i >= 0) {
              list[i] = tidyGoalPlacement(Object.assign({}, list[i], patch));
              await writeJSON(this.app, FILES.savingsGoals, list);
              const added = list[i].account_id ? await this.plugin.assignGoalTransfersNow() : 0;
              new Notice(`Updated ${patch.name}.` + goalTransfersAddedText(added));
              await this.plugin.refreshAfterDataChange();
            }
          },
          g,
          goalPlacementChoices(ctx.accounts, ctx.savingsGoals, g)
        ).open();
      };

      const delGoal = btns.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
      delGoal.onclick = () => {
        if (sinkRow) {
          this.plugin.confirmDeleteSinkingFund(g);
          return;
        }
        const pr = goalProgress(g);
        const unlinked = isCheckingGoal(g) ? 0 : (g.contributions || []).filter((c) => !c.linked_tx_id && c.amount > 0).length;
        new ConfirmModal(this.app, {
          title: `Delete “${g.name}”?`,
          body: [
            `$${pr.saved.toFixed(2)} of contribution history will be removed along with the goal.`,
            isCheckingGoal(g) && pr.saved > 0 ? `The $${pr.saved.toFixed(2)} set aside in checking becomes spendable again.` : null,
            unlinked
              ? `${unlinked} unmatched contribution${unlinked === 1 ? "" : "s"} are currently held back from free cash — deleting returns that money to spendable.`
              : null,
            g.account_id ? "Its transfers won't be offered to the other goals on the account." : null,
            "This doesn't move any real money; it only stops tracking the goal."
          ],
          onConfirm: async () => {
            const list = await readJSON(this.app, FILES.savingsGoals, []);
            // Its account's transfers stay out of the queue rather than landing
            // on whichever goal is left on the account at the next sync.
            await this.plugin.releaseGoalTransfers((g.contributions || []).map((c) => c && c.linked_tx_id), { skip: true });
            await writeJSON(this.app, FILES.savingsGoals, list.filter((x) => x.id !== g.id));
            new Notice(`Deleted ${g.name}.`);
            await this.plugin.refreshAfterDataChange();
          }
        }).open();
      };

      // ---- Contributions ledger ----
      const contribs = (g.contributions || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
      if (contribs.length) {
        const inChecking = isCheckingGoal(g);
        const heldBack = inChecking ? 0 : round2(
          contribs.filter((c) => !c.linked_tx_id && c.amount > 0).reduce((s, c) => s + c.amount, 0)
        );
        const body = this.collapsible(
          row,
          `goal-contribs-${g.id}`,
          "Contributions",
          heldBack > 0 ? `${contribs.length} \u00b7 $${heldBack.toFixed(2)} held back from free cash` : String(contribs.length),
          false
        );

        contribs.forEach((c) => {
          const cr = body.createDiv({ cls: "budget-contrib-row" });
          const left = cr.createDiv({ cls: "budget-contrib-main" });
          left.createSpan({
            text: `${c.amount < 0 ? "-" : "+"}$${Math.abs(c.amount).toFixed(2)}`,
            cls: `budget-amount ${c.amount < 0 ? "budget-negative" : "budget-positive"}`
          });
          const meta = left.createDiv({ cls: "budget-contrib-meta" });
          meta.createSpan({ text: c.date });
          if (c.note) meta.createSpan({ text: c.note });
          const linkedTx = c.linked_tx_id ? txById.get(c.linked_tx_id) : null;
          const fromAccount = !!(linkedTx && g.account_id && linkedTx.account_id === g.account_id);
          if (c.linked_tx_id && fromAccount) {
            meta.createSpan({
              text: c.amount < 0 ? "taken out of savings" : "transfer to savings",
              cls: "budget-badge budget-badge-keep"
            });
          } else if (c.linked_tx_id) {
            meta.createSpan({ text: "matched to transaction", cls: "budget-badge budget-badge-keep" });
          } else if (c.amount > 0) {
            meta.createSpan({ text: inChecking ? "set aside" : "held back from free cash", cls: "budget-badge budget-badge-manual" });
          }

          const acts = cr.createDiv({ cls: "budget-contrib-btns" });
          if (c.linked_tx_id && fromAccount && c.source === "account") {
            // Added from the account, so undoing it takes it off the goal and
            // puts the transfer back in the queue to be assigned again.
            const unassign = acts.createEl("button", { text: "Unassign", cls: "budget-btn" });
            unassign.setAttr("title", "Take this transfer off the goal; it goes back to the transfers waiting for a goal");
            unassign.onclick = async () => {
              await deleteContribution(this.app, g.id, c.id);
              await this.plugin.releaseGoalTransfers([c.linked_tx_id]);
              new Notice("Unassigned \u2014 it's back with the transfers waiting for a goal.");
              await this.plugin.refreshAfterDataChange();
            };
          } else if (c.linked_tx_id) {
            const unlink = acts.createEl("button", { text: "Unmatch", cls: "budget-btn" });
            unlink.onclick = async () => {
              await unlinkContribution(this.app, g.id, c.id);
              if (fromAccount) await this.plugin.releaseGoalTransfers([c.linked_tx_id]);
              new Notice("Unmatched \u2014 this amount is held back from free cash again.");
              await this.plugin.refreshAfterDataChange();
            };
          } else if (c.amount > 0 && !inChecking) {
            const link = acts.createEl("button", { text: "Match transaction", cls: "budget-btn" });
            link.onclick = () => {
              const cands = contributionCandidates(c, allTx, goals, ctx.ownership);
              new LinkContributionModal(
                this.app,
                g,
                c,
                cands,
                async (tx) => {
                  await linkContribution(this.app, g.id, c.id, tx);
                  new Notice(`Matched to ${displayMerchant(tx.merchant_raw, rules)} on ${tx.date}.`);
                  await this.plugin.refreshAfterDataChange();
                },
                rules
              ).open();
            };
          }
          if (c.source === "account" && fromAccount) return;
          const del = acts.createEl("button", { text: "Remove", cls: "budget-btn budget-btn-danger" });
          del.onclick = async () => {
            await deleteContribution(this.app, g.id, c.id);
            if (fromAccount) await this.plugin.releaseGoalTransfers([c.linked_tx_id]);
            new Notice("Contribution removed.");
            await this.plugin.refreshAfterDataChange();
          };
        });
      }
    });

    const inCheckingHeld = checkingGoalsHeld(goals);
    const totalHeld = round2(earmarkedSavings(goals) - inCheckingHeld);
    if (totalHeld > 0) {
      goalsCard.createEl("p", {
        text: `$${totalHeld.toFixed(2)} is held back from free cash for goals. Match a contribution to its transfer transaction once it shows up in an import and it stops being held back \u2014 your balance will already account for it.`,
        cls: "budget-muted budget-apply-scope"
      });
    }
    if (inCheckingHeld > 0) {
      const shortNow = checkingShortfall(ctx.savingsGoals, ctx.accounts);
      const where = (cashAccount(ctx.accounts) && accountLabel(cashAccount(ctx.accounts))) || "checking";
      goalsCard.createEl("p", {
        text: `$${inCheckingHeld.toFixed(2)} is set aside in ${where}.` + (shortNow > 0 ? ` It's $${shortNow.toFixed(2)} short.` : ""),
        cls: `budget-muted budget-apply-scope${shortNow > 0 ? " budget-short-note" : ""}`
      });
    }

    // After the goals and their note, which is about goals, not funds.
    fundsHere.forEach((f) => this.renderFundGoalRow(goalsCard, f, ctx, this.lastResult));
    }

  }

  // One card, two views. Spending and income were two full-height cards
  // stacked down the page showing the same shape of thing about the same
  // window, so the second was always below the fold and the range select on
  // the first silently governed both. A toggle makes that relationship
  // explicit and halves the scrolling.
  //
  // The two branches are the previous methods' bodies unchanged: same totals,
  // same slices, same drill-downs, same Move and mark-as-transfer actions.
  renderCashFlowChart(container, ctx, scope) {
    const { allTx, rules, categoryMetaList } = ctx;
    const { periodBounds, effectiveRange, scopedTx } = scope;
    const showing = this.activePieTab === "income" ? "income" : "spending";

    const pieCard = container.createDiv({ cls: "budget-card budget-pie-card" });
    const pieHeader = pieCard.createDiv({ cls: "budget-pie-header" });

    // Switching view clears the open drill-down: it belongs to the other
    // dataset, and leaving it set reopens a category that isn't on screen.
    const toggle = pieHeader.createDiv({ cls: "budget-segmented" });
    const tabBtn = (label, key) => {
      const b = toggle.createEl("button", {
        text: label,
        cls: `budget-segment${showing === key ? " budget-segment-on" : ""}`
      });
      b.onclick = () => {
        if (this.activePieTab === key) return;
        this.activePieTab = key;
        this.expandedSpendCategory = null;
        this.expandedIncomeCategory = null;
        this.render();
      };
      return b;
    };
    tabBtn("Spending", "spending");
    tabBtn("Income", "income");

    // One range select for both views, which is what it always governed.
    const rangeSelect = pieHeader.createEl("select", { cls: "budget-range-select" });
    const rangeOptions = [
      { value: "period", label: "This pay period", disabled: !periodBounds },
      { value: "30d", label: "Last 30 days" },
      { value: "all", label: "All time (everything imported)" }
    ];
    rangeOptions.forEach((o) => {
      const opt = rangeSelect.createEl("option", { text: o.label, value: o.value });
      if (o.disabled) opt.disabled = true;
    });
    rangeSelect.value = effectiveRange;
    rangeSelect.onchange = (e) => {
      this.pieRange = e.target.value;
      this.expandedSpendCategory = null;
      this.expandedIncomeCategory = null;
      this.render();
    };

    if (showing === "spending") {
      if (!periodBounds) {
      pieCard.createEl("p", {
        text: "Run 'Enter Paycheck' to unlock \u2018This pay period\u2019 scoping.",
        cls: "budget-muted"
      });
      }

      const { totals, transferTotal } = categorySpendTotals(scopedTx, categoryMetaList);
      const { slices, total } = buildPieSlices(totals);

      if (slices.length === 0) {
      pieCard.createEl("p", { text: "No spend in this range yet.", cls: "budget-muted" });
      if (transferTotal > 0) {
        pieCard.createEl("p", { text: `(There is $${transferTotal.toFixed(2)} in transfer-only spend for this range, excluded from the chart.)`, cls: "budget-muted" });
      }
      } else {
      const pieWrap = pieCard.createDiv({ cls: "budget-pie-wrap" });
      const svgParts = slices
        .map((s) => `<path d="${s.path}" fill="${s.color}"><title>${escapeHtml(s.category)}: $${s.amount.toFixed(2)}</title></path>`)
        .join("");
      const chartDiv = pieWrap.createDiv({ cls: "budget-pie-chart" });
      setSvgContent(chartDiv, `<svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid meet">${svgParts}</svg>`);

      const legend = pieWrap.createDiv({ cls: "budget-pie-legend" });
      slices.forEach((s) => {
        const row = legend.createDiv({ cls: "budget-legend-row budget-legend-clickable" });
        row.createSpan({ cls: "budget-legend-swatch" }).style.backgroundColor = s.color;
        row.createSpan({ text: s.category, cls: "budget-legend-label" });
        row.createSpan({ text: `$${s.amount.toFixed(2)} (${s.pct.toFixed(0)}%)`, cls: "budget-legend-amount" });
        row.onclick = () => {
          this.expandedSpendCategory = this.expandedSpendCategory === s.category ? null : s.category;
          this.render();
        };
      });
      pieCard.createEl("p", { text: `Total spend in range: $${total.toFixed(2)} \u2014 click a category to see its transactions`, cls: "budget-muted" });
      if (transferTotal > 0) {
        pieCard.createEl("p", {
          text: `Transfers excluded from this chart: $${transferTotal.toFixed(2)} (run 'Manage Transfer Categories' to change which ones count)`,
          cls: "budget-muted"
        });
      }

      if (this.expandedSpendCategory) {
        const catTx = scopedTx.filter((t) => t.amount < 0 && (t.resolved_category || "Uncategorized") === this.expandedSpendCategory);
        const drill = pieCard.createDiv({ cls: "budget-drilldown" });
        const drillHead = drill.createDiv({ cls: "budget-drill-head" });
        drillHead.createEl("h5", { text: `${this.expandedSpendCategory} (${catTx.length} transactions)` });

        if (this.expandedSpendCategory !== "Uncategorized") {
          const transferBtn = drillHead.createEl("button", {
            text: "Not spending \u2014 mark as transfer",
            cls: "budget-btn"
          });
          transferBtn.setAttr(
            "title",
            "Money moved between your own accounts (e.g. paying your credit card from checking). Excluded from spending totals."
          );
          transferBtn.onclick = async () => {
            await setCategoryTransfer(this.app, this.expandedSpendCategory, true);
            new Notice(`\u201c${this.expandedSpendCategory}\u201d is now treated as a transfer and excluded from spending.`);
            this.expandedSpendCategory = null;
            this.render();
          };
        }
        const drillLabels = [...new Set(rules.map((r) => r.home_label).concat(slices.map((s) => s.category)))].sort();
        catTx
          .sort((a, b) => (a.date < b.date ? 1 : -1))
          .forEach((t) => {
            const row = drill.createDiv({ cls: "budget-tx-row" });
            row.createSpan({
              text: `${t.date}  ${displayMerchant(t.merchant_raw, rules)}  $${Math.abs(t.amount).toFixed(2)}`,
              cls: "budget-tx-text"
            }).setAttr("title", t.merchant_raw);
            const moveBtn = row.createEl("button", { text: "Move", cls: "budget-btn" });
            moveBtn.onclick = () => {
              new OverrideModal(this.app, t, drillLabels, async (newLabel) => {
                const all = await readJSON(this.app, FILES.transactions, []);
                const idx = findTxIndex(all, t);
                if (idx < 0) {
                  new Notice("Couldn't locate that transaction in transactions.json \u2014 try re-importing.", 8000);
                  return;
                }
                all[idx].override_label = newLabel;
                const currentRules = await readJSON(this.app, FILES.rules, []);
                applyCategorization(all, currentRules);
                await writeJSON(this.app, FILES.transactions, all);
                new Notice(`Moved to ${newLabel}`);
                this.render();
              }, rules).open();
            };
          });
      }
      }
    } else {
      // ---- Income by category (mirrors the spending chart) ----
      const { totals: incomeTotals, transferTotal: incomeTransferTotal } = categoryIncomeTotals(scopedTx, categoryMetaList);
      const { slices: incomeSlices, total: incomeTotal } = buildPieSlices(incomeTotals);

      if (incomeSlices.length === 0) {
      pieCard.createEl("p", { text: "No categorized income in this range yet.", cls: "budget-muted" });
      if (incomeTransferTotal > 0) {
        pieCard.createEl("p", {
          text: `(There is $${incomeTransferTotal.toFixed(2)} in transfer-only income for this range, excluded from the chart.)`,
          cls: "budget-muted"
        });
      }
      } else {
      const incomeWrap = pieCard.createDiv({ cls: "budget-pie-wrap" });
      const incomeSvg = incomeSlices
        .map((s) => `<path d="${s.path}" fill="${s.color}"><title>${escapeHtml(s.category)}: $${s.amount.toFixed(2)}</title></path>`)
        .join("");
      setSvgContent(
        incomeWrap.createDiv({ cls: "budget-pie-chart" }),
        `<svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid meet">${incomeSvg}</svg>`
      );

      const incomeLegend = incomeWrap.createDiv({ cls: "budget-pie-legend" });
      incomeSlices.forEach((s) => {
        const row = incomeLegend.createDiv({ cls: "budget-legend-row budget-legend-clickable" });
        row.createSpan({ cls: "budget-legend-swatch" }).style.backgroundColor = s.color;
        row.createSpan({ text: s.category, cls: "budget-legend-label" });
        row.createSpan({ text: `$${s.amount.toFixed(2)} (${s.pct.toFixed(0)}%)`, cls: "budget-legend-amount" });
        row.onclick = () => {
          this.expandedIncomeCategory = this.expandedIncomeCategory === s.category ? null : s.category;
          this.render();
        };
      });

      pieCard.createEl("p", {
        text: `Total income in range: $${incomeTotal.toFixed(2)} \u2014 click a category to see its deposits`,
        cls: "budget-muted"
      });
      if (incomeTransferTotal > 0) {
        pieCard.createEl("p", {
          text: `Transfers excluded from this chart: $${incomeTransferTotal.toFixed(2)}`,
          cls: "budget-muted"
        });
      }

      if (this.expandedIncomeCategory) {
        const incomeTx = scopedTx.filter(
          (t) => t.amount > 0 && (t.resolved_category || "Uncategorized") === this.expandedIncomeCategory
        );
        const drill = pieCard.createDiv({ cls: "budget-drilldown" });
        const drillHead = drill.createDiv({ cls: "budget-drill-head" });
        drillHead.createEl("h5", {
          text: `${this.expandedIncomeCategory} (${incomeTx.length} deposit${incomeTx.length === 1 ? "" : "s"})`
        });

        if (this.expandedIncomeCategory !== "Uncategorized") {
          const xferBtn = drillHead.createEl("button", {
            text: "Not income \u2014 mark as transfer",
            cls: "budget-btn"
          });
          xferBtn.setAttr(
            "title",
            "Money moved in from your own accounts rather than earned. Excluded from income and spending totals."
          );
          xferBtn.onclick = async () => {
            await setCategoryTransfer(this.app, this.expandedIncomeCategory, true);
            new Notice(`\u201c${this.expandedIncomeCategory}\u201d is now treated as a transfer and excluded from income.`);
            this.expandedIncomeCategory = null;
            this.render();
          };
        }

        const incomeLabels = [
          ...new Set(rules.map((r) => r.home_label).concat(incomeSlices.map((s) => s.category)))
        ].sort();

        incomeTx
          .sort((a, b) => (a.date < b.date ? 1 : -1))
          .forEach((t) => {
            const row = drill.createDiv({ cls: "budget-tx-row" });
            row
              .createSpan({
                text: `${t.date}  ${displayMerchant(t.merchant_raw, rules)}  +$${t.amount.toFixed(2)}`,
                cls: "budget-tx-text budget-positive"
              })
              .setAttr("title", t.merchant_raw);
            const moveBtn = row.createEl("button", { text: "Move", cls: "budget-btn" });
            moveBtn.onclick = () => {
              new OverrideModal(
                this.app,
                t,
                incomeLabels,
                async (newLabel) => {
                  const all = await readJSON(this.app, FILES.transactions, []);
                  const idx = findTxIndex(all, t);
                  if (idx >= 0) {
                    all[idx].override_label = newLabel;
                    const currentRules = await readJSON(this.app, FILES.rules, []);
                    applyCategorization(all, currentRules);
                    await writeJSON(this.app, FILES.transactions, all);
                    new Notice(`Moved to ${newLabel}`);
                    this.render();
                  }
                },
                rules
              ).open();
            };
          });
      }
      }
    }
  }

  renderSavingsBanner(container, sav, ctx) {
    const modeLabel = "Savings Focus";
    const banner = container.createDiv({
      cls: `budget-reloc-banner${sav.past ? " budget-reloc-past" : sav.imminent ? " budget-reloc-imminent" : ""}`
    });

    if (sav.invalid) {
      banner.createDiv({ text: modeLabel, cls: "budget-reloc-title" });
      banner.createDiv({
        text: "The saved deadline isn\u2019t a valid date \u2014 pick it again in Settings.",
        cls: "budget-reloc-sub"
      });
      return;
    }

    const left = banner.createDiv({ cls: "budget-reloc-left" });
    left.createDiv({ text: `\u{1F6A8} ${modeLabel}`, cls: "budget-reloc-title" });
    left.createDiv({
      text: sav.past
        ? `Deadline ${sav.deadline} has passed — turn this off in settings when you're done.`
        : "Extra debt payoff is paused. Minimums are still covered; the surplus is routed into your goals.",
      cls: "budget-reloc-sub"
    });

    if (sav.openEnded) return; // no deadline set — no countdown to show

    const right = banner.createDiv({ cls: "budget-reloc-count" });
    right.createDiv({
      text: sav.past ? `${Math.abs(sav.days)}` : `${sav.days}`,
      cls: "budget-reloc-days"
    });
    right.createDiv({
      text: sav.past
        ? `day${Math.abs(sav.days) === 1 ? "" : "s"} ago`
        : `day${sav.days === 1 ? "" : "s"} to deadline${sav.weeks >= 2 ? ` · ~${sav.weeks} weeks` : ""}`,
      cls: "budget-reloc-days-label"
    });

    // Pausing payoff is cheap for interest-bearing debt and expensive for a
    // deferred-interest plan that lapses mid-move.
    const risks = deferredRisksDuring(
      ctx.installmentDebts,
      todayLocal(),
      sav.deadline
    );
    risks.forEach((r) => {
      const warn = container.createDiv({ cls: "budget-warning" });
      warn.setText(
        `${r.provider} is 0% only until ${r.payoffDeadline}. Miss that and ${r.apr}% applies retroactively to the original $${(r.principal || 0).toFixed(2)} — $${r.balance.toFixed(2)} is still owed. This one is worth clearing even while hoarding cash.`
      );
    });
  }

  async renderPinnedGoal(container, ctx, sav) {
    const goal = findPriorityGoal(ctx.savingsGoals || []);

    if (!goal) {
      const hint = container.createDiv({ cls: "budget-card budget-reloc-hint" });
      // Capped funds can't be pinned — they have a placement of their own.
      const goals = regularGoals(ctx.savingsGoals);
      if (goals.length) {
        // Goals exist, none is pinned. Say what to press rather than describing
        // a naming convention the user can't see.
        hint.createEl("p", {
          text: "No goal pinned. Press “Pin to dashboard” on any savings goal below to track it here.",
          cls: "budget-muted"
        });
        return;
      }
      hint.createEl("p", {
        text: "No savings goals yet. Create one and you can pin it here to keep it in front of you.",
        cls: "budget-muted"
      });
      const btn = hint.createEl("button", { text: "Create a savings goal", cls: "budget-btn mod-cta" });
      btn.onclick = () => {
        new SavingsGoalModal(this.app, async (g) => {
          g.id = genId("goal");
          g.contributions = [];
          // The first goal created from here is the one this card is for, so it
          // arrives pinned rather than needing a second press.
          g.pinned = true;
          const list = await readJSON(this.app, FILES.savingsGoals, []);
          list.forEach((x) => delete x.pinned);
          list.push(g);
          await writeJSON(this.app, FILES.savingsGoals, list);
          new Notice(`Created ${g.name} and pinned it here.`);
          this.render();
        }, { name: "", target_amount: "", saved_amount: "0", target_date: sav.deadline || "" }).open();
      };
      return;
    }

    const p = goalProgress(goal);
    const card = container.createDiv({ cls: "budget-card budget-pinned-goal" });

    const head = card.createDiv({ cls: "budget-goal-top" });
    const name = head.createDiv({ cls: "budget-goal-name" });
    name.createSpan({ text: goal.name });
    name.createSpan({ text: "pinned", cls: "budget-badge budget-badge-pinned" });
    head.createSpan({ text: `$${p.saved.toFixed(2)} / $${p.target.toFixed(2)}`, cls: "budget-amount" });

    const pinnedShort = isCheckingGoal(goal) && (checkingCover(ctx.savingsGoals, ctx.accounts).get(goal.id) || 0) > 0;
    const track = card.createDiv({ cls: `budget-progress-track budget-pinned-track${pinnedShort ? " budget-progress-short" : ""}` });
    const fill = track.createDiv({
      cls: `budget-progress-fill budget-pinned-fill${p.complete ? " budget-pinned-done" : ""}`
    });
    fill.style.width = `${p.pct.toFixed(1)}%`;

    const meta = card.createDiv({ cls: "budget-goal-meta" });
    if (p.complete) {
      meta.createSpan({ text: "Funded. Anything further is cushion." , cls: "budget-positive" });
    } else {
      const pace = goalPace(
        goal,
        todayLocal(),
        this.lastResult ? Math.max(daysBetween(this.lastResult.todayStr, this.lastResult.nextPaydayStr), 1) : 14,
        resolvePaySchedule(this.plugin.settings, ctx.allTx)
      );
      const bits = [`$${p.remaining.toFixed(2)} to go`];
      if (sav.deadline && !sav.past) {
        const paydays = paydaysBetween(
          resolvePaySchedule(this.plugin.settings, ctx.allTx),
          todayLocal(),
          sav.deadline
        );
        if (paydays && paydays.length) {
          bits.push(
            `${paydays.length} paycheck${paydays.length === 1 ? "" : "s"} before ${sav.deadline}`,
            `$${(p.remaining / paydays.length).toFixed(2)} each`
          );
        } else if (pace && pace.perPeriod) {
          bits.push(`about $${pace.perPeriod.toFixed(2)} per paycheck`);
        }
      }
      meta.createSpan({ text: bits.join(" \u00b7 ") });
    }

    const btns = card.createDiv({ cls: "budget-goal-btns" });
    // Unpin from the card itself, so undoing it doesn't mean hunting for the
    // goal further down the page.
    const unpin = btns.createEl("button", { text: "Unpin", cls: "budget-btn" });
    unpin.setAttr("title", "Stop showing this goal at the top of the Overview");
    unpin.onclick = async () => {
      await setPinnedGoal(this.app, null);
      new Notice(`Unpinned ${goal.name}.`);
      await this.plugin.refreshAfterDataChange();
    };
    const fund = btns.createEl("button", { text: "Add Funds", cls: "budget-btn mod-cta" });
    fund.onclick = () => {
      new AddFundsModal(this.app, goal, this.lastResult ? this.lastResult.freeCash : null, async (amount, note) => {
        const updated = await addGoalFunds(this.app, goal.id, amount, note);
        if (updated) {
          new Notice(`$${Math.abs(amount).toFixed(2)} into ${updated.name}.`);
          await this.plugin.refreshAfterDataChange();
        }
      }).open();
    };
    const edit = btns.createEl("button", { text: "Edit", cls: "budget-btn" });
    edit.onclick = () => {
      new SavingsGoalModal(
        this.app,
        async (patch) => {
          const list = await readJSON(this.app, FILES.savingsGoals, []);
          const i = list.findIndex((x) => x.id === goal.id);
          if (i >= 0) {
            list[i] = tidyGoalPlacement(Object.assign({}, list[i], patch));
            await writeJSON(this.app, FILES.savingsGoals, list);
            this.render();
          }
        },
        goal
      ).open();
    };
  }

  // A loan's own lines under its terms: when it's paid off and what interest
  // is left, what an extra $50 a month would do, what it's worth against what's
  // owed, and where the balance comes from.
  renderLoanDetail(textCol, nameLine, loan) {
    const today = todayLocal();
    const st = loanState(loan, today);
    if (!st.started && loan.next_due_date && loan.next_due_date > today) {
      nameLine.createSpan({ text: `starts ${formatChartDate(loan.next_due_date)}`, cls: "budget-badge budget-badge-manual" });
    }
    const p = loanPayoff(loan, { todayStr: today });
    const month = (d) => {
      const [y, m] = String(d).split("-");
      return `${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(m) - 1]} ${y}`;
    };
    if (p.never) {
      textCol.createDiv({ text: "The payment doesn't cover the interest, so this never gets paid off. Check the payment and APR.", cls: "budget-debt-meta budget-debt-stale" });
    } else if (!p.done) {
      textCol.createDiv({
        text: `${p.payments} payment${p.payments === 1 ? "" : "s"} left \u00b7 paid off ${month(p.payoffDate)} \u00b7 $${p.interest.toFixed(2)} interest to go`,
        cls: "budget-debt-meta"
      });
      const faster = loanExtraSavings(loan, 50, today);
      if (faster && faster.months > 0) {
        textCol.createDiv({
          text: `$50 more a month: paid off ${faster.months} month${faster.months === 1 ? "" : "s"} sooner, $${faster.interest.toFixed(2)} less interest`,
          cls: "budget-debt-meta budget-loan-extra"
        });
      }
    }
    // What it's worth and where the balance comes from share one quiet line.
    const equity = loanEquity(loan, today);
    const worth =
      equity != null
        ? `Worth ~$${Number(loan.estimated_value).toFixed(2)} \u00b7 ${equity >= 0 ? `$${equity.toFixed(2)} equity` : `$${Math.abs(equity).toFixed(2)} underwater`}`
        : "";
    const a = loan.balance_anchor || {};
    const since = st.paymentsCounted ? `, less ${st.paymentsCounted} payment${st.paymentsCounted === 1 ? "" : "s"} since` : "";
    const source =
      a.source === "simplefin"
        ? `Balance from SimpleFIN on ${formatShortDate(a.date)}${since}`
        : loan.simplefin_id
          ? "Linked to SimpleFIN \u2014 the lender's balance comes in at the next sync"
          : st.paymentsCounted
            ? `Balance from $${(Number(a.amount) || 0).toFixed(2)} on ${formatShortDate(a.date || loan.loan_date || today)}${since}`
            : `Balance as entered ${formatShortDate(a.date || loan.loan_date || today)}`;
    textCol.createDiv({
      text: [worth, source].filter(Boolean).join(" \u00b7 "),
      cls: `budget-debt-meta budget-debt-seam${equity != null && equity < 0 ? " budget-debt-stale" : ""}`
    });
  }

  // The payments applied to a debt, in a list under its row. Each can be
  // corrected, moved to another debt of the same kind, or taken back.
  renderAppliedPayments(row, debt, kind, ctx) {
    const { allTx, rules } = ctx;
    const list = row.createDiv({ cls: "budget-debt-applied-list" });
    const byId = new Map((allTx || []).filter((t) => t && t.id).map((t) => [t.id, t]));
    const key = debtKey(debt);
    const others = (ctx.allDebts || []).filter((d) => d && debtKey(d) !== key && sameDebtKind(d, debt));
    (debt.applied_payments || [])
      .map((p, i) => ({ p, i }))
      .sort((a, b) => ((b.p.date || "") < (a.p.date || "") ? -1 : (b.p.date || "") > (a.p.date || "") ? 1 : b.i - a.i))
      .forEach(({ p, i }) => {
        const line = list.createDiv({ cls: "budget-apply-row budget-applied-row" });
        const tx = p.tx_id ? byId.get(p.tx_id) : null;
        const label = line.createDiv({ cls: "budget-apply-label" });
        label.createDiv({ text: tx ? displayMerchant(tx.merchant_raw, rules) : p.tx_id ? "(transaction deleted)" : "Typed in" });
        const meta = label.createDiv({ cls: "budget-apply-meta" });
        meta.createSpan({ text: p.date ? formatShortDate(p.date) : "no date" });
        if (p.extra) meta.createSpan({ text: "extra toward principal", cls: "budget-badge budget-badge-empty" });
        line.createSpan({ text: `$${Math.abs(Number(p.amount) || 0).toFixed(2)}`, cls: "budget-amount" });
        const btns = line.createDiv({ cls: "budget-applied-btns" });
        btns.createEl("button", { text: "Edit", cls: "budget-btn" }).onclick = () => {
          new EditAppliedPaymentModal(this.app, p, kind === "loan", (changes) => this.plugin.editPayment(key, kind, i, changes)).open();
        };
        if (others.length) {
          const move = btns.createEl("button", { text: "Move to\u2026", cls: "budget-btn" });
          move.setAttr("title", "Put this payment on another debt");
          move.onclick = (evt) => {
            const menu = new Menu();
            others.forEach((d) =>
              menu.addItem((item) => {
                item.setTitle(debtLabel(d));
                item.onClick(() => this.plugin.movePayment(key, kind, i, debtKey(d)));
              })
            );
            const rect = typeof move.getBoundingClientRect === "function" ? move.getBoundingClientRect() : null;
            if (rect) menu.showAtPosition({ x: rect.left, y: rect.bottom });
            else menu.showAtMouseEvent(evt);
          };
        }
        const undo = btns.createEl("button", { text: "Unapply", cls: "budget-btn" });
        undo.setAttr("title", "Take this payment back off the debt");
        undo.onclick = () => this.plugin.unapplyPayment(key, kind, i);
      });
  }

  async renderDebts(container, ctx) {
    const { allTx, revolvingDebts, installmentDebts, allDebts, categoryMetaList } = ctx;
    const accounts = ctx.accounts || [];
    // The render's single index. Without fixed expenses, goals and subscription
    // keys in it, this tab's Apply Payment list would still offer a transaction
    // already linked to a bill or a contribution — the exact cross-class leak
    // the ownership index exists to close.
    const ownership = ctx.ownership;
    // ---- Current debts + progress ----
    const debtCard = container.createDiv({ cls: "budget-card budget-debt-card" });
    const debtHead = debtCard.createDiv({ cls: "budget-debt-head" });
    debtHead.createEl("h4", { text: "Current debts" });
    const grandTotal = totalDebt(revolvingDebts, installmentDebts, allTx);
    debtHead.createSpan({ text: `$${grandTotal.toFixed(2)} total`, cls: "budget-debt-total" });
    const addLoan = debtHead.createEl("button", { text: "Add loan", cls: "budget-btn budget-debt-add" });
    addLoan.setAttr("title", "A car loan, mortgage, student or personal loan");
    addLoan.onclick = () => this.plugin.promptLoan();

    if (allDebts.length === 0) {
      debtCard.createEl("p", {
        text: "No debts tracked yet \u2014 add a loan here, or card terms and BNPL plans in Settings \u2192 Debts & plans.",
        cls: "budget-muted"
      });
    } else {
      const renderDebtRow = (debt, kind) => {
        // A card's balance is the anchor plus what has posted to it since. Both
        // halves get shown below, because the card and checking statements
        // import on different cadences and a single number hides which one is
        // behind.
        const cardState = kind === "cc" ? cardBalanceState(debt, allTx) : null;
        const bal = cardState ? cardState.balance : debtBalance(debt);
        const row = debtCard.createDiv({ cls: "budget-debt-row" });

        const textCol = row.createDiv({ cls: "budget-debt-text-col" });
        const nameLine = textCol.createDiv({ cls: "budget-debt-name" });
        nameLine.createSpan({ text: debtLabel(debt) });
        nameLine.createSpan({ text: kind === "cc" ? "credit card" : kind === "loan" ? LOAN_TYPES[loanType(debt)].label.toLowerCase() : "BNPL", cls: "budget-badge budget-badge-transfer" });
        const loanDetail = kind === "loan";
        if (debt.deferred_interest_risk && debt.deferred_interest_risk.applies) {
          nameLine.createSpan({
            text: `0% until ${debt.deferred_interest_risk.payoff_deadline}`,
            cls: "budget-badge budget-badge-warn"
          });
        }

        const bits = [];
        if ((kind === "cc" || kind === "loan") && debt.apr) bits.push(`${debt.apr}% APR`);
        if (kind === "loan") {
          const started = (debt.applied_payments || []).length > 0;
          const next = loanSchedule(debt).nextDue || debt.next_due_date;
          bits.push(`$${(debt.installment_amount || 0).toFixed(2)}/mo`);
          // Before the first payment, the "starts" badge says when. After, a due
          // date already past is a payment not applied yet.
          const soon = !started && next && next > todayLocal();
          if (next && !soon) bits.push(!started || next < todayLocal() ? `${formatChartDate(next)} payment not applied` : `next ${formatChartDate(next)}`);
        }
        if (kind === "bnpl") {
          const left = remainingInstallments(debt);
          bits.push(`${left} \u00d7 $${(debt.installment_amount || 0).toFixed(2)} left`);
          if (debt.next_due_date) bits.push(`next ${formatShortDate(debt.next_due_date)}`);
        }
        textCol.createDiv({ text: bits.join(" \u00b7 "), cls: "budget-debt-meta" });
        if (loanDetail) this.renderLoanDetail(textCol, nameLine, debt);

        // What's been applied to it, one tap away: each payment can be corrected,
        // moved to another debt, or taken back.
        const applied = (debt.applied_payments || []).length;
        const appliedKey = `applied-${debtKey(debt)}`;
        const appliedOpen = applied > 0 && !!this.sectionOpen[appliedKey];
        if (applied) {
          const toggle = textCol.createEl("button", { text: `${applied} payment${applied === 1 ? "" : "s"} applied`, cls: "budget-debt-applied-toggle" });
          toggle.setAttr("aria-expanded", appliedOpen ? "true" : "false");
          toggle.createSpan({ cls: `budget-debt-applied-chevron${appliedOpen ? " is-open" : ""}`, attr: { "aria-hidden": "true" } });
          toggle.onclick = () => {
            this.sectionOpen[appliedKey] = !appliedOpen;
            this.render();
          };
        }

        if (cardState) {
          // One quiet line: where the balance started, what has posted since,
          // and how recent the import is. The anchor and the ledger can be days
          // apart, and saying so beats a figure that silently stops at the last
          // import.
          const parts = [`from $${cardState.anchor.toFixed(2)}${cardState.since ? ` on ${formatShortDate(cardState.since)}` : ""}`];
          if (cardState.derived) {
            if (cardState.chargeCount) {
              parts.push(`+$${cardState.charges.toFixed(2)} in ${cardState.chargeCount} charge${cardState.chargeCount === 1 ? "" : "s"}`);
            }
            if (cardState.paymentCount) {
              parts.push(`\u2212$${cardState.payments.toFixed(2)} in ${cardState.paymentCount} payment${cardState.paymentCount === 1 ? "" : "s"}`);
            }
          } else {
            parts.push("nothing posted since");
          }
          const acct = accounts.find((a) => a.id === debt.account_id);
          const through = acct && acct.last_imported_through;
          let behind = 0;
          if (through) {
            behind = daysBetween(through, todayLocal());
            parts.push(
              behind > 0
                ? `imported through ${formatShortDate(through)} (${behind} day${behind === 1 ? "" : "s"} behind)`
                : `imported through ${formatShortDate(through)}`
            );
          }
          textCol.createDiv({
            text: parts.join(" \u00b7 "),
            cls: `budget-debt-meta budget-debt-seam${behind > 3 ? " budget-debt-stale" : ""}`
          });
        }

        const amtCol = row.createDiv({ cls: "budget-debt-amt-col" });
        amtCol.createSpan({ text: `$${bal.toFixed(2)}`, cls: "budget-amount" });

        const pending = candidatePayments(debt, allTx, allDebts, categoryMetaList, ownership);
        const btnCol = row.createDiv({ cls: "budget-debt-btn-col" });

        const applyBtn = btnCol.createEl("button", {
          text: pending.length ? `Apply payment (${pending.length})` : "Apply payment",
          cls: pending.length ? "budget-btn mod-cta" : "budget-btn"
        });
        applyBtn.onclick = () => {
          new ApplyPaymentModal(this.app, debt, pending, async (picked, opts = {}) => {
            const file = kind === "cc" ? FILES.revolvingDebts : FILES.installmentDebts;
            const list = await readJSON(this.app, file, []);
            const idx = list.findIndex((d) => debtKey(d) === debtKey(debt));
            if (idx < 0) return;
            // Once an installment is covered, the due date rolls forward. Without
            // this the Overview has to infer "is it still due?" from payment
            // dates, which disagrees with the Debts tab the moment a payment was
            // made outside the current pay period — e.g. prepaying before import.
            const advanced = applyPickedPayments(list[idx], picked, opts, kind);

            await writeJSON(this.app, file, list);
            const sum = picked.reduce((s, p) => s + Math.abs(p.amount), 0);
            new Notice(
              `Applied $${sum.toFixed(2)} to ${debtLabel(debt)}.` +
                (advanced ? ` Installment covered — next due ${advanced}.` : ""),
              9000
            );
            await this.plugin.snapshotDebt();
            await this.plugin.refreshAfterDataChange();
          }, ctx.rules, categoryMetaList, async () => {
            // The debt row captured its candidate list when it rendered. Refresh
            // after a review decision so reopening Apply Payment cannot reuse a
            // stale list that still contains the transaction we just dismissed.
            await this.plugin.refreshAfterDataChange();
          }, allTx, ownership).open();
        };

        // Everything that changes the debt itself sits behind one Edit menu, so
        // a row shows its balance and the one thing you do most: apply a payment.
        const deleteDebt = () => {
          new ConfirmModal(this.app, {
            title: `Delete “${debtLabel(debt)}”?`,
            body: [
              `Removes the debt, its $${bal.toFixed(2)} balance and its applied-payment history.`,
              "Transactions stay put — only the debt record goes. Use this when something is paid off or was added by mistake."
            ],
            onConfirm: async () => {
              const file = kind === "cc" ? FILES.revolvingDebts : FILES.installmentDebts;
              const list = await readJSON(this.app, file, []);
              await writeJSON(this.app, file, list.filter((d) => debtKey(d) !== debtKey(debt)));
              new Notice(`Deleted ${debtLabel(debt)}.`);
              await this.plugin.snapshotDebt();
              await this.plugin.refreshAfterDataChange();
            }
          }).open();
        };

        const editBalance = () => {
          new EditBalanceModal(this.app, debt, async (newBalance) => {
            const file = kind === "cc" ? FILES.revolvingDebts : FILES.installmentDebts;
            const list = await readJSON(this.app, file, []);
            const idx = list.findIndex((d) => debtKey(d) === debtKey(debt));
            if (idx < 0) return;
            const today = todayLocal();
            list[idx].balance_anchor = { amount: newBalance, date: today };
            if (kind === "cc") {
              // Keep the payment ledger: for a card it credits the cycle
              // minimum rather than the balance, and clearing it would make an
              // already-paid minimum look due again.
            } else {
              list[idx].applied_payments = [];
              if (list[idx].installment_amount > 0) {
                list[idx].remaining_installments = Math.ceil(newBalance / list[idx].installment_amount);
              }
            }
            await writeJSON(this.app, file, list);
            if (kind === "cc") await reanchorCardBalance(this.app, list[idx].account_id, newBalance);
            new Notice(`${debtLabel(debt)} balance set to $${newBalance.toFixed(2)}.`);
            await this.plugin.snapshotDebt();
            await this.plugin.refreshAfterDataChange();
          }, allTx).open();
        };

        // Payments applied to this debt, each of which can be taken back.
        const appliedEntry = (debt.applied_payments || []).length
          ? [{ title: "Applied payments\u2026", run: () => { this.sectionOpen[appliedKey] = true; this.render(); } }]
          : [];
        const entries =
          kind === "loan"
            ? [
                { title: "Edit loan", run: () => this.plugin.promptLoan(debt) },
                ...appliedEntry,
                { title: "Close loan\u2026", run: () => this.plugin.promptCloseLoan(debt), hint: "Sold, traded in, refinanced or paid off" },
                { separator: true },
                { title: "Delete\u2026", run: () => this.plugin.confirmDeleteLoan(debt), warn: true }
              ]
            : [
                ...(kind === "bnpl" ? [{ title: "Edit plan", run: () => this.plugin.promptEditBNPL(debt) }] : []),
                { title: kind === "bnpl" ? "Set balance" : "Edit balance", run: editBalance },
                ...appliedEntry,
                { separator: true },
                { title: "Delete\u2026", run: deleteDebt, warn: true }
              ];
        const editMenuBtn = btnCol.createEl("button", { text: "Edit", cls: "budget-btn budget-btn-menu" });
        editMenuBtn.setAttr("aria-haspopup", "menu");
        editMenuBtn.setAttr("title", entries.filter((e) => e.title).map((e) => e.title.replace("\u2026", "")).join(" · "));
        editMenuBtn.onclick = (evt) => {
          const menu = new Menu();
          entries.forEach((e) => {
            if (e.separator) {
              menu.addSeparator();
              return;
            }
            menu.addItem((item) => {
              item.setTitle(e.title);
              if (e.warn && typeof item.setWarning === "function") item.setWarning(true);
              item.onClick(e.run);
            });
          });
          const rect = typeof editMenuBtn.getBoundingClientRect === "function" ? editMenuBtn.getBoundingClientRect() : null;
          if (rect) menu.showAtPosition({ x: rect.left, y: rect.bottom });
          else menu.showAtMouseEvent(evt);
        };

        if (appliedOpen) this.renderAppliedPayments(row, debt, kind, ctx);
      };

      revolvingDebts.forEach((d) => renderDebtRow(d, "cc"));
      installmentDebts.forEach((d) => renderDebtRow(d, isLoan(d) ? "loan" : "bnpl"));
    }

    // Loans that have ended, with how, and a way back for one closed by mistake.
    const closedLoans = await readJSON(this.app, FILES.closedLoans, []);
    if (closedLoans.length) {
      const box = this.collapsible(debtCard, "closed-loans", "Closed loans", String(closedLoans.length), false);
      closedLoans
        .slice()
        .sort((a, b) => ((a.closed && a.closed.date) < (b.closed && b.closed.date) ? 1 : -1))
        .forEach((rec) => {
          const row = box.createDiv({ cls: "budget-debt-row budget-loan-closed" });
          const text = row.createDiv({ cls: "budget-debt-text-col" });
          text.createDiv({ text: debtLabel(rec), cls: "budget-debt-name" });
          text.createDiv({ text: closedLoanSummary(rec), cls: "budget-debt-meta" });
          const btns = row.createDiv({ cls: "budget-debt-btn-col" });
          const btn = btns.createEl("button", { text: "Reopen", cls: "budget-btn" });
          btn.setAttr("title", "Closed by mistake? Put it back as it was");
          btn.onclick = async () => {
            const back = await this.plugin.reopenLoan(rec.id);
            if (back) new Notice(`${debtLabel(back)} is open again.`);
            await this.plugin.snapshotDebt();
            await this.plugin.refreshAfterDataChange();
          };
          const gone = btns.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
          gone.setAttr("title", "Take this record out for good");
          gone.onclick = () => this.plugin.confirmDeleteClosedLoan(rec);
        });
    }

    // ---- Total debt progress ----
    const history = await readJSON(this.app, FILES.debtHistory, []);
    if (history.length > 0) {
      const progressCard = container.createDiv({ cls: "budget-card budget-progress-card" });
      // Which kinds of debt you have. With two or more, each can be charted on
      // its own, scaled to its own numbers.
      const present = [
        revolvingDebts.length ? "card" : null,
        installmentDebts.some((d) => !isLoan(d)) ? "plan" : null,
        installmentDebts.some(isLoan) ? "loan" : null
      ].filter(Boolean);
      const type = present.length >= 2 && present.includes(this.debtChartType) ? this.debtChartType : "all";
      progressCard.createEl("h4", { text: type === "all" ? "Total debt progress" : `${DEBT_TYPE_LABELS[type]} progress` });

      const controls = progressCard.createDiv({ cls: "budget-debt-chart-controls" });
      if (present.length >= 2) {
        const kinds = controls.createDiv({ cls: "budget-segmented" });
        [["all", "All debts"]].concat(present.map((k) => [k, DEBT_TYPE_LABELS[k]])).forEach(([key, label]) => {
          const b = kinds.createEl("button", { text: label, cls: `budget-segment${type === key ? " budget-segment-on" : ""}` });
          b.onclick = () => {
            if (type === key) return;
            this.debtChartType = key;
            this.render();
          };
        });
      }

      // The line out to debt-free is the whole portfolio's pace, so it's only
      // drawn for the total.
      const projection = type === "all" ? projectPayoff(grandTotal, this.lastResult) : null;
      // Two views of the same history. The payoff view runs the line out to
      // debt-free, which squeezes the weeks you have actually lived into a
      // sliver; progress shows just those, scaled to fit.
      const view = projection && this.debtChartView === "payoff" ? "payoff" : "progress";
      if (projection) {
        const toggle = controls.createDiv({ cls: "budget-segmented budget-debt-chart-toggle" });
        [["progress", "Progress"], ["payoff", "Payoff"]].forEach(([key, label]) => {
          const b = toggle.createEl("button", { text: label, cls: `budget-segment${view === key ? " budget-segment-on" : ""}` });
          b.setAttr("title", key === "progress" ? "Where your balance has gone so far" : "The line out to debt-free");
          b.onclick = () => {
            if (view === key) return;
            this.debtChartView = key;
            this.render();
          };
        });
      }
      const series = debtChartSeries(history, type);
      const svg = !series.length ? null : view === "payoff" ? buildDebtChart(series, projection) : buildDebtChart(series, null, { zoom: true });
      if (svg) {
        const chartWrap = progressCard.createDiv({ cls: "budget-chart-wrap budget-debt-chart-wrap" });
        setSvgContent(chartWrap, svg);
        enableChartHover(chartWrap);
      }

      if (!series.length) {
        progressCard.createEl("p", {
          text: "Nothing saved for this yet \u2014 it fills in as balances change.",
          cls: "budget-muted"
        });
      } else if (series.length === 1) {
        progressCard.createEl("p", {
          text: "Only one data point so far \u2014 the line fills in as balances change over time.",
          cls: "budget-muted"
        });
      } else if (view === "progress") {
        const first = series[0];
        const last = series[series.length - 1];
        const change = round2(first.total_debt - last.total_debt);
        progressCard.createEl("p", {
          text:
            (change > 0.005
              ? `Down $${change.toFixed(2)} since ${formatShortDate(first.date)}, from $${first.total_debt.toFixed(2)} to $${last.total_debt.toFixed(2)}.`
              : change < -0.005
                ? `Up $${Math.abs(change).toFixed(2)} since ${formatShortDate(first.date)}, from $${first.total_debt.toFixed(2)} to $${last.total_debt.toFixed(2)}.`
                : `No change since ${formatShortDate(first.date)}.`) +
            // Points saved before the balance was kept by kind can't be split.
            (type !== "all" && first.date > history[0].date ? " Kept by kind from then." : ""),
          cls: "budget-muted"
        });
      }
      if (projection) {
        const months = Math.round(projection.daysToZero / 30.4);
        progressCard.createEl("p", {
          text:
            `At this period's pace ($${projection.perPeriod.toFixed(2)} per period), debt-free around ${projection.zeroDate} \u2014 roughly ${months} month${months === 1 ? "" : "s"}.` +
            (view === "payoff" ? " Dotted line shows that projection." : ""),
          cls: "budget-muted"
        });
      } else if (type === "all" && grandTotal > 0) {
        progressCard.createEl("p", {
          text: "Run \u2018Enter Paycheck\u2019 to see a projected payoff date based on your current paydown rate.",
          cls: "budget-muted"
        });
      }

      // Every saved point, so a bad one can go. Today's comes back whenever the
      // numbers are recalculated, so it isn't offered.
      const todayStr = todayLocal();
      const pointsBox = this.collapsible(progressCard, "debt-points", "Saved points", String(history.length), false);
      const scroll = pointsBox.createDiv({ cls: "budget-debt-points" });
      history
        .slice()
        .reverse()
        .forEach((h) => {
          const r1 = scroll.createDiv({ cls: "budget-fixed-row" });
          r1.createSpan({ text: h.date === todayStr ? `${h.date} \u00b7 today` : h.date, cls: "budget-fixed-name" });
          r1.createSpan({ text: `$${round2(h.total_debt).toFixed(2)}`, cls: "budget-amount" });
          if (h.date !== todayStr) {
            const gone = r1.createEl("button", { text: "Remove", cls: "budget-btn budget-btn-danger" });
            gone.onclick = () => this.plugin.confirmRemoveDebtPoint(h);
          }
        });
    }

  }

  // Inbox zero. When something needs a label, a notification sits under the tabs
  // and opens a panel of just those transactions; when nothing does, neither is
  // drawn at all — no "all clear" card taking up the top of the screen. Recent
  // transactions is the tab's main content, full width, underneath.
  async renderTransactions(container, ctx) {
    // Possible transfers are asked about first, and their halves aren't also
    // asked for a label: say it's a transfer and neither needs one.
    const transfers = transferCandidates(ctx.allTx, ctx.accounts);
    const inReview = new Set(transfers.flatMap((c) => [c.out.id, c.in.id]));
    if (transfers.length) this.renderTransferInbox(container, transfers, ctx);
    else this.transferInboxOpen = false;

    // The bank's row of a possible duplicate waits for that question first.
    const duplicates = manualDuplicateCandidates(ctx.allTx);
    duplicates.forEach((d) => inReview.add(d.bank.id));
    if (duplicates.length) this.renderDuplicateInbox(container, duplicates, ctx);
    else this.duplicateInboxOpen = false;

    const uncategorized = ctx.allTx.filter((t) => t.resolved_category === "Uncategorized" && !inReview.has(t.id));

    if (uncategorized.length) {
      this.renderLabelInbox(container, uncategorized, ctx);
    } else {
      // The next batch — after an import, say — should arrive as a closed
      // notification, not already expanded because the last one was.
      this.inboxOpen = false;
    }

    this.renderRecentTransactions(container, ctx);
  }

  // The badge and the panel it opens. The panel sits in the page flow, so
  // opening it pushes Recent transactions down instead of floating over them.
  //
  // Labelling re-renders the whole view, so whether the panel is open is kept
  // on the view: clearing a queue one transaction at a time shouldn't mean
  // reopening it after every label. A panel drawn already open doesn't replay
  // the slide — CSS only animates a change, not an element's first paint. And
  // once the last one is labelled, the next render simply doesn't draw either.
  renderLabelInbox(container, uncategorized, ctx) {
    const { allTx, rules, existingLabels } = ctx;
    const n = uncategorized.length;
    // Per view, since the dashboard can be open in two panes at once.
    if (!this.inboxId) this.inboxId = `budget-inbox-${Math.random().toString(36).slice(2, 8)}`;

    const inbox = container.createDiv({ cls: "budget-inbox" });
    const badge = inbox.createEl("button", {
      cls: "budget-inbox-badge",
      attr: { type: "button", "aria-controls": this.inboxId }
    });
    badge.createSpan({ text: "!", cls: "budget-inbox-dot", attr: { "aria-hidden": "true" } });
    badge.createSpan({
      text: n === 1 ? "1 transaction needs a label" : `${n} transactions need labels`,
      cls: "budget-inbox-text"
    });
    const action = badge.createSpan({ cls: "budget-inbox-action" });
    badge.createSpan({ cls: "budget-inbox-chevron", attr: { "aria-hidden": "true" } });

    const panel = inbox.createDiv({
      cls: "budget-inbox-panel",
      attr: { id: this.inboxId, role: "region", "aria-label": "Transactions that need labels" }
    });
    const inner = panel.createDiv({ cls: "budget-inbox-panel-inner" });
    const list = inner.createDiv({ cls: "budget-card budget-inbox-list" });

    // Newest first, like any inbox.
    const queue = uncategorized
      .slice()
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const shown = queue.slice(0, isMobileApp() ? 10 : 20);
    shown.forEach((t) => {
      const row = list.createDiv({ cls: "budget-recent-row budget-inbox-row" });
      const main = row.createDiv({ cls: "budget-recent-main" });
      main.createSpan({ text: displayMerchant(t.merchant_raw, rules), cls: "budget-recent-name" }).setAttr("title", t.merchant_raw);
      main.createSpan({ text: t.date || "pending", cls: "budget-recent-date" });

      const meta = row.createDiv({ cls: "budget-recent-meta" });
      const isIncome = t.amount > 0;
      meta.createSpan({
        text: isIncome ? `+$${t.amount.toFixed(2)}` : `-$${Math.abs(t.amount).toFixed(2)}`,
        cls: isIncome ? "budget-positive budget-tx-amount" : "budget-negative budget-tx-amount"
      });
      const btn = meta.createEl("button", { text: "Label", cls: "budget-btn mod-cta budget-inbox-label-btn" });
      btn.onclick = () => this.openLabelModal(t, existingLabels, ctx);
    });
    if (n > shown.length) {
      list.createEl("p", {
        text: `${n - shown.length} more after these \u2014 they move up as you label.`,
        cls: "budget-muted budget-inbox-more"
      });
    }

    bindInboxToggle({ inbox, badge, action }, { open: !!this.inboxOpen, onChange: (open) => (this.inboxOpen = open) });
  }

  // The tab's main content: the latest transactions, full width, each with its
  // category and a way to change it.
  // A transaction you typed in next to the bank's row for it: the same account
  // and amount a few days apart. Same badge-and-panel as the transfer inbox.
  // Nothing merges until you say they're the same purchase.
  renderDuplicateInbox(container, candidates, ctx) {
    const { rules } = ctx;
    const n = candidates.length;
    if (!this.duplicateInboxId) this.duplicateInboxId = `budget-duplicate-inbox-${Math.random().toString(36).slice(2, 8)}`;
    const inbox = container.createDiv({ cls: "budget-inbox budget-transfer-inbox" });
    const badge = inbox.createEl("button", { cls: "budget-inbox-badge", attr: { type: "button", "aria-controls": this.duplicateInboxId } });
    badge.createSpan({ text: "!", cls: "budget-inbox-dot", attr: { "aria-hidden": "true" } });
    badge.createSpan({ text: n === 1 ? "1 possible duplicate to review" : `${n} possible duplicates to review`, cls: "budget-inbox-text" });
    const action = badge.createSpan({ cls: "budget-inbox-action" });
    badge.createSpan({ cls: "budget-inbox-chevron", attr: { "aria-hidden": "true" } });
    const panel = inbox.createDiv({ cls: "budget-inbox-panel", attr: { id: this.duplicateInboxId, role: "region", "aria-label": "Possible duplicates of transactions you added" } });
    const list = panel.createDiv({ cls: "budget-inbox-panel-inner" }).createDiv({ cls: "budget-card budget-inbox-list" });
    list.createEl("p", {
      text: "You added one by hand and the bank has one with the same amount. If it's the same purchase, merge them.",
      cls: "budget-muted budget-transfer-intro"
    });
    const accountName = (id) => {
      const a = (ctx.accounts || []).find((x) => x && x.id === id);
      return a ? accountLabel(a) : id;
    };
    candidates.slice(0, isMobileApp() ? 10 : 20).forEach((c) => {
      const row = list.createDiv({ cls: "budget-transfer-pair" });
      [[c.manual, "added by you"], [c.bank, "from the bank"]].forEach(([t, note]) => {
        const half = row.createDiv({ cls: "budget-recent-row budget-transfer-half" });
        const main = half.createDiv({ cls: "budget-recent-main" });
        main.createSpan({ text: displayMerchant(t.merchant_raw, rules), cls: "budget-recent-name" }).setAttr("title", t.merchant_raw || "");
        main.createSpan({ text: `${t.date} \u00b7 ${accountName(t.account_id)} \u00b7 ${note}`, cls: "budget-recent-date" });
        half.createDiv({ cls: "budget-recent-meta" }).createSpan({
          text: t.amount > 0 ? `+$${t.amount.toFixed(2)}` : `-$${Math.abs(t.amount).toFixed(2)}`,
          cls: t.amount > 0 ? "budget-positive budget-tx-amount" : "budget-negative budget-tx-amount"
        });
      });
      const btns = row.createDiv({ cls: "budget-goal-btns budget-transfer-btns" });
      const yes = btns.createEl("button", { text: "Same purchase", cls: "budget-btn mod-cta" });
      yes.setAttr("title", "Keep the bank's entry and drop the one you added. Your category carries over.");
      yes.onclick = async () => {
        await this.plugin.mergeManualDuplicate(c.manual.id, c.bank.id);
        new Notice("Merged into the bank's entry.");
        await this.plugin.refreshAfterDataChange();
      };
      const no = btns.createEl("button", { text: "Not the same", cls: "budget-btn" });
      no.setAttr("title", "Two separate purchases; don't suggest these two again");
      no.onclick = async () => {
        await this.plugin.dismissManualDuplicate(c.manual.id, c.bank.id);
        await this.plugin.refreshAfterDataChange();
      };
    });
    bindInboxToggle({ inbox, badge, action }, { open: !!this.duplicateInboxOpen, onChange: (open) => (this.duplicateInboxOpen = open) });
  }

  // Pairs that look like money moved between your own accounts, for you to
  // confirm. Same badge-and-panel as the label inbox. Each shows both halves;
  // Transfer files both and takes them off the list, Not a transfer stops the
  // pair being suggested. Pairs whose descriptions both read like a transfer
  // can be confirmed together, since a shop's charge never reads like one.
  renderTransferInbox(container, candidates, ctx) {
    const { rules } = ctx;
    const n = candidates.length;
    if (!this.transferInboxId) this.transferInboxId = `budget-transfer-inbox-${Math.random().toString(36).slice(2, 8)}`;
    const inbox = container.createDiv({ cls: "budget-inbox budget-transfer-inbox" });
    const badge = inbox.createEl("button", { cls: "budget-inbox-badge", attr: { type: "button", "aria-controls": this.transferInboxId } });
    badge.createSpan({ text: "!", cls: "budget-inbox-dot", attr: { "aria-hidden": "true" } });
    badge.createSpan({ text: n === 1 ? "1 possible transfer to review" : `${n} possible transfers to review`, cls: "budget-inbox-text" });
    const action = badge.createSpan({ cls: "budget-inbox-action" });
    badge.createSpan({ cls: "budget-inbox-chevron", attr: { "aria-hidden": "true" } });
    const panel = inbox.createDiv({ cls: "budget-inbox-panel", attr: { id: this.transferInboxId, role: "region", "aria-label": "Possible transfers between your accounts" } });
    const list = panel.createDiv({ cls: "budget-inbox-panel-inner" }).createDiv({ cls: "budget-card budget-inbox-list" });
    list.createEl("p", {
      text: "Same amount out of one account and into another. Confirm the ones that are you moving your own money; a purchase that happens to match isn't.",
      cls: "budget-muted budget-transfer-intro"
    });
    const likely = candidates.filter((c) => c.likely);
    if (likely.length > 1) {
      const all = list.createEl("button", { text: `Confirm all ${likely.length} that read like transfers`, cls: "budget-btn budget-transfer-all" });
      all.onclick = async () => {
        const done = await this.plugin.confirmTransfers(likely.map((c) => ({ outId: c.out.id, inId: c.in.id })));
        new Notice(`Filed ${done} transfer${done === 1 ? "" : "s"} and took ${done === 1 ? "it" : "them"} off the list.`);
        await this.plugin.refreshAfterDataChange();
      };
    }
    const accountName = (id) => {
      const a = (ctx.accounts || []).find((x) => x && x.id === id);
      return a ? accountLabel(a) : id;
    };
    const shown = candidates.slice(0, isMobileApp() ? 10 : 20);
    shown.forEach((c) => {
      const row = list.createDiv({ cls: "budget-transfer-pair" });
      [c.out, c.in].forEach((t) => {
        const half = row.createDiv({ cls: "budget-recent-row budget-transfer-half" });
        const main = half.createDiv({ cls: "budget-recent-main" });
        main.createSpan({ text: displayMerchant(t.merchant_raw, rules), cls: "budget-recent-name" }).setAttr("title", t.merchant_raw || "");
        main.createSpan({ text: `${t.date} \u00b7 ${accountName(t.account_id)}`, cls: "budget-recent-date" });
        const into = t.amount > 0;
        half.createDiv({ cls: "budget-recent-meta" }).createSpan({
          text: into ? `+$${t.amount.toFixed(2)}` : `-$${Math.abs(t.amount).toFixed(2)}`,
          cls: into ? "budget-positive budget-tx-amount" : "budget-negative budget-tx-amount"
        });
      });
      const btns = row.createDiv({ cls: "budget-goal-btns budget-transfer-btns" });
      const yes = btns.createEl("button", { text: "Transfer", cls: "budget-btn mod-cta" });
      yes.setAttr("title", "Both are you moving your own money: file them as a transfer and take them off the list");
      yes.onclick = async () => {
        await this.plugin.confirmTransfers([{ outId: c.out.id, inId: c.in.id }]);
        new Notice("Filed as a transfer and taken off the list.");
        await this.plugin.refreshAfterDataChange();
      };
      const no = btns.createEl("button", { text: "Not a transfer", cls: "budget-btn" });
      no.setAttr("title", "They just happen to match; don't suggest these two again");
      no.onclick = async () => {
        await this.plugin.dismissTransferPair(c.out.id, c.in.id);
        await this.plugin.refreshAfterDataChange();
      };
    });
    if (n > shown.length) list.createEl("p", { text: `${n - shown.length} more after these.`, cls: "budget-muted budget-inbox-more" });
    bindInboxToggle({ inbox, badge, action }, { open: !!this.transferInboxOpen, onChange: (open) => (this.transferInboxOpen = open) });
  }

  renderRecentTransactions(container, ctx) {
    const { allTx, rules } = ctx;
    const recentOuter = container.createDiv({ cls: "budget-card budget-recent-card" });
    const txById = new Map(allTx.filter((t) => t && t.id).map((t) => [t.id, t]));
    const mode = this.txMode === "all" ? "all" : "recent";
    const days = this.txDays || TX_RANGE_STEPS[0];
    const view = transactionListView(allTx, {
      mode,
      days,
      moneyIn: !!this.txMoneyIn,
      hideTransfers: !!this.txHideTransfers,
      showPairs: !!this.showTransfers,
      limit: isMobileApp() ? 8 : 15,
      categoryMeta: ctx.categoryMetaList || []
    });
    const recent = view.rows;
    const hiddenHere = view.hiddenPairs;
    const recentCard = this.collapsible(
      recentOuter,
      "recent-tx",
      mode === "all" ? "All transactions" : "Recent transactions",
      `${recent.length} shown`,
      true
    );

    // Which list, and how it's filtered. Recent is the default; All starts with
    // the last couple of weeks and goes back a step at a time.
    const bar = recentCard.createDiv({ cls: "budget-goal-btns budget-add-tx budget-tx-bar" });
    const toggle = bar.createDiv({ cls: "budget-segmented" });
    [["recent", "Recent"], ["all", "All transactions"]].forEach(([key, label]) => {
      const b = toggle.createEl("button", { text: label, cls: `budget-segment${mode === key ? " budget-segment-on" : ""}` });
      b.onclick = () => {
        if (mode === key) return;
        this.txMode = key;
        this.txDays = TX_RANGE_STEPS[0];
        this.render();
      };
    });
    const addTx = bar.createEl("button", { text: "Manual Add", cls: "budget-btn" });
    addTx.onclick = () => this.plugin.promptAddTransaction();
    const chips = recentCard.createDiv({ cls: "budget-goal-btns budget-tx-filters" });
    [
      ["txMoneyIn", "Money in", "Only money coming in"],
      ["txHideTransfers", "Hide transfers", "Leave out money moved between your own accounts, and anything filed as a transfer"]
    ].forEach(([key, label, tip]) => {
      const on = !!this[key];
      const chip = chips.createEl("button", { text: label, cls: `budget-btn budget-filter-chip${on ? " budget-filter-chip-on" : ""}` });
      chip.setAttr("aria-pressed", on ? "true" : "false");
      chip.setAttr("title", tip);
      chip.onclick = () => {
        this[key] = !on;
        this.render();
      };
    });

    if (allTx.length === 0) {
      recentCard.createEl("p", { text: "Nothing yet.", cls: "budget-muted" });
      return;
    }
    if (recent.length === 0 && !hiddenHere && !view.hasOlder) {
      recentCard.createEl("p", { text: this.txMoneyIn || this.txHideTransfers ? "Nothing matches." : "Nothing yet.", cls: "budget-muted" });
      return;
    }
    const allLabels = [...new Set(rules.map((r) => r.home_label).concat(allTx.map((t) => t.resolved_category).filter(Boolean)))]
      .filter((l) => l !== "Uncategorized")
      .sort();
    recent.forEach((t) => {
      const row = recentCard.createDiv({ cls: "budget-recent-row" });

      const main = row.createDiv({ cls: "budget-recent-main" });
      const nameEl = main.createSpan({ text: displayMerchant(t.merchant_raw, rules), cls: "budget-recent-name" });
      nameEl.setAttr("title", t.merchant_raw);
      main.createSpan({ text: t.date || "pending", cls: "budget-recent-date" });

      const meta = row.createDiv({ cls: "budget-recent-meta" });
      const cat = t.resolved_category || "Uncategorized";
      const badge = meta.createSpan({
        text: cat,
        cls: `budget-badge${cat === "Uncategorized" ? " budget-badge-empty" : ""}${t.override_label ? " budget-badge-override" : ""}`
      });
      if (t.override_label) badge.setAttr("title", "One-off override \u2014 not from a merchant rule");

      const isIncome = t.amount > 0;
      meta.createSpan({
        text: isIncome ? `+$${t.amount.toFixed(2)}` : `-$${Math.abs(t.amount).toFixed(2)}`,
        cls: isIncome ? "budget-positive budget-tx-amount" : "budget-negative budget-tx-amount"
      });

      if (isHiddenTransfer(t, txById)) {
        row.addClass("budget-recent-transfer");
        const undo = meta.createEl("button", { text: "Not a transfer", cls: "budget-btn" });
        undo.setAttr("title", "Put it back on the list, labelled as it was");
        undo.onclick = async () => {
          await this.plugin.undoTransferRow(t.id);
          new Notice("Back on the list.");
          await this.plugin.refreshAfterDataChange();
        };
        return;
      }
      const changeBtn = meta.createEl("button", { text: "Change", cls: "budget-btn" });
      changeBtn.onclick = () => this.openLabelModal(t, allLabels, ctx);
    });

    if (mode === "all") {
      const foot = recentCard.createDiv({ cls: "budget-recent-hidden budget-tx-range" });
      if (view.capped) {
        recentCard.createEl("p", {
          text: `${view.capped} more in this range. A shorter range, or a filter, narrows it.`,
          cls: "budget-muted"
        });
      }
      foot.createSpan({
        text: view.hasOlder ? `Since ${formatShortDate(view.cutoff)}.` : "That's everything.",
        cls: "budget-muted"
      });
      if (view.hasOlder) {
        const older = foot.createEl("button", { text: "Show older", cls: "budget-basis-btn" });
        older.onclick = () => {
          this.txDays = nextTxRange(days);
          this.render();
        };
      }
    }

    if (hiddenHere) {
      const foot = recentCard.createDiv({ cls: "budget-recent-hidden" });
      foot.createSpan({
        text: this.showTransfers
          ? `Showing ${hiddenHere} transfer${hiddenHere === 1 ? "" : "s"} between your accounts.`
          : `${hiddenHere} transfer${hiddenHere === 1 ? "" : "s"} between your accounts hidden.`,
        cls: "budget-muted"
      });
      const showBtn = foot.createEl("button", { text: this.showTransfers ? "Hide" : "Show", cls: "budget-basis-btn" });
      showBtn.onclick = () => {
        this.showTransfers = !this.showTransfers;
        this.render();
      };
    }
  }

  // The label window, with "It's a transfer between my accounts" as one of
  // its answers.
  openLabelModal(t, labels, ctx) {
    const { allTx, rules } = ctx;
    const hit = findMatchingRule(t.merchant_raw, rules);
    new LabelModal(
      this.app,
      t.merchant_raw,
      t.amount,
      labels,
      (payload) => this.handleLabelSubmit(t, payload, hit ? hit.rule : null),
      hit ? hit.rule : null,
      {
        transactions: allTx,
        rules,
        onTransfer: async () => {
          const cat = await this.plugin.markTransfer(t.id);
          if (cat) new Notice(`Filed as ${cat} and taken off the list. If its other half turns up, you'll be asked to confirm the pair.`, 7000);
          await this.plugin.refreshAfterDataChange();
        },
        onDelete: () => this.plugin.confirmDeleteTransaction(t)
      }
    ).open();
  }

  // Long-term / invested assets. Deliberately read-only and entirely separate
  // from the pay-period engine: nothing here feeds cash on hand, committed,
  // free cash, the buffer, savings or debt.
  async renderPortfolio(container) {
    const snapshots = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const accounts = await this.plugin.loadPortfolioAccounts();

    const latestFor = (id) =>
      snapshots
        .filter((s) => s.account_id === id)
        .sort((a, b) => (a.statement_end < b.statement_end ? -1 : 1))
        .slice(-1)[0] || null;

    const latest = accounts.map((a) => ({ account: a, snap: latestFor(a.id) }));
    const funded = latest.filter((x) => x.snap && Number.isFinite(x.snap.ending_value));
    const total = round2(funded.reduce((s, x) => s + x.snap.ending_value, 0));

    // Deliberately styled unlike the cash hero: this is money you cannot spend,
    // and it should never read as part of the pay-period numbers.
    const panel = container.createDiv({ cls: "budget-pf-hero" });

    const main = panel.createDiv({ cls: "budget-pf-hero-main" });
    const labelRow = main.createDiv({ cls: "budget-pf-hero-label" });
    labelRow.createSpan({ text: "Long-term invested assets" });
    labelRow.createSpan({ text: "not spendable", cls: "budget-badge budget-pf-badge" });
    main.createDiv({ text: `$${total.toFixed(2)}`, cls: "budget-pf-hero-value" });
    main.createDiv({
      text: funded.length
        ? `Across ${funded.length} account${funded.length === 1 ? "" : "s"}, latest statements`
        : accounts.length
          ? "No statements imported yet"
          : "No investment accounts yet",
      cls: "budget-pf-hero-sub"
    });

    // Split bar showing each account's share of the total.
    if (total > 0) {
      const split = main.createDiv({ cls: "budget-pf-split" });
      funded.forEach((x, i) => {
        const pct = Math.max(0, (x.snap.ending_value / total) * 100);
        const seg = split.createDiv({ cls: "budget-pf-split-seg" });
        seg.style.width = `${pct.toFixed(2)}%`;
        seg.style.backgroundColor = PIE_COLORS[i % PIE_COLORS.length];
        seg.setAttr("title", `${x.account.label}: $${round2(x.snap.ending_value).toFixed(2)} (${pct.toFixed(0)}%)`);
      });

      const legend = main.createDiv({ cls: "budget-pf-legend" });
      funded.forEach((x, i) => {
        const item = legend.createDiv({ cls: "budget-pf-legend-item" });
        item.createSpan({ cls: "budget-pf-legend-dot" }).style.backgroundColor =
          PIE_COLORS[i % PIE_COLORS.length];
        item.createSpan({ text: x.account.label, cls: "budget-pf-legend-name" });
        item.createSpan({
          text: `$${round2(x.snap.ending_value).toFixed(2)}`,
          cls: "budget-pf-legend-value"
        });
      });
    }

    const side = panel.createDiv({ cls: "budget-pf-hero-side" });
    const importBtn = side.createEl("button", { text: "Import statement", cls: "budget-pf-import mod-cta" });
    importBtn.onclick = () => this.plugin.promptPortfolioImport();
    side.createDiv({
      text: "Paste a retirement, HSA or brokerage statement",
      cls: "budget-pf-hero-sub"
    });
    const addBtn = side.createEl("button", { text: "Add account", cls: "budget-btn budget-pf-add" });
    addBtn.onclick = () => this.plugin.promptPortfolioAccount(null, null);
    if (accounts.length) {
      const balBtn = side.createEl("button", { text: "Manual Add", cls: "budget-btn budget-pf-add" });
      balBtn.setAttr("title", "Type in what an account is worth, without a statement");
      balBtn.onclick = () => this.plugin.promptAddInvestmentBalance();
    }

    // Reminders derive purely from stored snapshot coverage.
    const due = portfolioReminders(snapshots, accounts);
    due.forEach((r) => {
      const warn = container.createDiv({ cls: "budget-warning-soft budget-portfolio-reminder" });
      warn.createSpan({ text: portfolioReminderText(r) });
      const b = warn.createEl("button", { text: "Import", cls: "budget-btn mod-cta" });
      b.onclick = () => this.plugin.promptPortfolioImport();
    });

    if (!accounts.length) {
      container.createDiv({ cls: "budget-card" }).createEl("p", {
        text:
          "Import a statement and the account is set up from it, or add one first. Any company's statement " +
          "works; Fidelity, Vanguard, Empower and Schwab are recognised on sight.",
        cls: "budget-muted"
      });
      return;
    }

    const grid = container.createDiv({ cls: "budget-grid" });

    latest.forEach(({ account, snap }) => {
      const cadence = pfCadence(account);
      const card = grid.createDiv({ cls: "budget-card budget-portfolio-card" });
      const ch = card.createDiv({ cls: "budget-sub-head" });
      ch.createEl("h4", { text: account.label });
      const kind = [account.provider, PF_TYPES[account.type], cadence === "quarterly" ? "quarterly" : null]
        .filter(Boolean)
        .join(" · ");

      if (!snap) {
        ch.createSpan({ text: "no statements yet", cls: "budget-muted" });
        if (kind) card.createDiv({ text: kind, cls: "budget-muted budget-pf-kind" });
        card.createEl("p", {
          text: "Import a statement to start tracking this account.",
          cls: "budget-muted"
        });
        return;
      }

      const missing = due.find((r) => r.account.id === account.id);
      ch.createSpan({
        text: missing ? `${pfPeriodName(missing.monthKey, cadence)} statement missing` : `Updated through ${snap.statement_end}`,
        cls: `budget-muted${missing ? " budget-negative" : ""}`
      });
      if (kind) card.createDiv({ text: kind, cls: "budget-muted budget-pf-kind" });

      card.createDiv({ text: `$${round2(snap.ending_value).toFixed(2)}`, cls: "budget-portfolio-value" });
      card.createDiv({
        text: `Ending value · statement ${snap.statement_start} to ${snap.statement_end}`,
        cls: "budget-muted"
      });

      const rows = card.createEl("ul", { cls: "budget-list" });
      PF_FIELDS.forEach((f) => {
        if (f.key === "ending_value" || snap[f.key] == null || !Number.isFinite(snap[f.key])) return;
        const li = rows.createEl("li", { text: f.label });
        li.createSpan({ text: pfFormatField(f, snap[f.key]), cls: "budget-amount" });
      });

      if (snap.allocation) {
        card.createEl("h5", { text: "Allocation", cls: "budget-portfolio-sub" });
        const a = snap.allocation;
        const bar = card.createDiv({ cls: "budget-ribbon" });
        [
          ["Stocks", a.stocks_pct, PIE_COLORS[0]],
          ["Bonds", a.bonds_pct, PIE_COLORS[1]],
          ["Short-term/other", a.short_term_other_pct, PIE_COLORS[2]]
        ].forEach(([name, pct, color]) => {
          if (!pct) return;
          const seg = bar.createDiv({ cls: "budget-ribbon-seg" });
          seg.style.backgroundColor = color;
          seg.style.width = `${pct}%`;
          seg.setAttr("title", `${name}: ${pct}%`);
        });
        card.createDiv({
          text: `${a.stocks_pct}% stocks · ${a.bonds_pct}% bonds · ${a.short_term_other_pct}% short-term/other`,
          cls: "budget-muted"
        });
      }

      // Every statement and typed-in balance saved for this account, each one
      // removable: a wrong date or a bad import has no other way out.
      const saved = snapshots
        .filter((s) => s && s.account_id === account.id && s.statement_end)
        .sort((a, b) => (a.statement_end < b.statement_end ? 1 : a.statement_end > b.statement_end ? -1 : 0));
      if (saved.length) {
        const list = this.collapsible(card, `pf-saved-${account.id}`, "Saved statements", `${saved.length}`, false);
        saved.forEach((s) => {
          const r1 = list.createDiv({ cls: "budget-fixed-row" });
          r1.createSpan({ text: `${s.statement_end}${s.manual ? " \u00b7 typed in" : ""}`, cls: "budget-fixed-name" });
          r1.createSpan({ text: Number.isFinite(s.ending_value) ? `$${round2(s.ending_value).toFixed(2)}` : "\u2014", cls: "budget-amount" });
          const gone = r1.createEl("button", { text: "Remove", cls: "budget-btn budget-btn-danger" });
          gone.onclick = () => this.plugin.confirmRemoveSavedBalance(account, s);
        });
      }

      if (snap.holdings && snap.holdings.length) {
        const body = this.collapsible(card, `pf-holdings-${account.id}`, "Holdings", `${snap.holdings.length}`, false);
        snap.holdings.forEach((h) => {
          const r2 = body.createDiv({ cls: "budget-fixed-row" });
          r2.createSpan({ text: h.name, cls: "budget-fixed-name" });
          // A statement with several funds rarely breaks the ending value down
          // per fund, and inventing that split would be worse than not showing
          // it — so the parser leaves market_value unset and this says so
          // plainly rather than rendering $NaN.
          if (Number.isFinite(h.market_value)) {
            r2.createSpan({ text: `$${round2(h.market_value).toFixed(2)}`, cls: "budget-amount" });
          } else {
            r2.createSpan({ text: "value unavailable", cls: "budget-muted" });
          }
        });
      }
    });

    // What everything was worth, month by month. Each account carries its
    // latest statement forward, so a quarterly account doesn't drop out of the
    // total in the months between its statements.
    const history = portfolioHistory(snapshots, accounts);
    if (history.length >= 2) {
      const chart = container.createDiv({ cls: "budget-card" });
      chart.createEl("h4", { text: "Value over time" });
      const svg = buildPortfolioChart(history);
      if (svg) {
        // Same wrapper as the debt chart: it positions the readout.
        const wrap = chart.createDiv({ cls: "budget-chart-wrap budget-debt-chart-wrap" });
        setSvgContent(wrap, svg);
        enableChartHover(wrap);
      }
      chart.createEl("p", {
        text:
          "Combined value at the end of each month, from each account's latest statement. Informational only — " +
          "these balances never affect budgeting, free cash or debt recommendations.",
        cls: "budget-muted"
      });
    } else if (funded.length) {
      container.createDiv({ cls: "budget-card" }).createEl("p", {
        text: "Import another month's statement to see a trend.",
        cls: "budget-muted"
      });
    }
  }

  async renderInsights(container, ctx) {
    const { allTx, categoryMetaList } = ctx;

    const currentKey = todayLocal().slice(0, 7);
    const months = availableMonths(allTx, currentKey);
    if (months.length === 0) {
      container.createDiv({ cls: "budget-card" }).createEl("p", {
        text: "No transactions imported yet \u2014 import a bank export to see monthly insights.",
        cls: "budget-muted"
      });
      return;
    }

    const selected =
      this.insightsMonth && months.some((m) => m.key === this.insightsMonth)
        ? this.insightsMonth
        : months.some((m) => m.key === currentKey)
          ? currentKey
          : months[0].key;

    // ---- Target vs actual ----
    const targetCard = container.createDiv({ cls: "budget-card" });
    const head = targetCard.createDiv({ cls: "budget-sub-head" });
    head.createEl("h4", { text: "Budget targets" });
    const monthSelect = head.createEl("select", { cls: "budget-range-select" });
    months.forEach((m) => monthSelect.createEl("option", { text: m.label, value: m.key }));
    monthSelect.value = selected;
    monthSelect.onchange = (e) => {
      this.insightsMonth = e.target.value;
      this.render();
    };

    const monthTx = transactionsInMonth(allTx, selected);
    const { totals } = categorySpendTotals(monthTx, categoryMetaList);
    const targeted = (categoryMetaList || []).filter((c) => (c.monthly_target || 0) > 0);

    // Setting a target used to live in Settings, next to the rename and delete
    // buttons, which put a budgeting decision in a housekeeping screen and split
    // it from the chart showing whether the target was being met. It belongs
    // here, beside the thing it changes.
    //
    // Only categories a target can do anything for are offered. Rather than
    // hand-rolling that test, this asks the two things that already know:
    //
    //   isDiscretionaryCategory — the same predicate the spending allowance uses,
    //     so the picker and the chart agree on what counts as discretionary. It
    //     rules out transfers, variable necessities, categories flagged as
    //     scheduled bills, and ones named like a bill.
    //   ownership.isScheduledCategory — whether a debt or bill tracker already
    //     schedules payments in it. BNPL is budgeted by six installment plans and
    //     Phone Bill by a fixed expense; a monthly target on either would be a
    //     second opinion about money that is already accounted for.
    //
    // The last condition is the plain one: a spending target only means anything
    // for a category you actually spend in, which is what keeps Paycheck, Misc
    // Income and Refund out of a list of things to budget.
    const spentIn = new Set();
    (allTx || []).forEach((t) => {
      if (t && t.amount < 0 && t.resolved_category) spentIn.add(t.resolved_category);
    });
    const untargeted = collectCategories(ctx.rules || [], allTx, categoryMetaList || [])
      .filter(
        (c) =>
          spentIn.has(c.name) &&
          !(c.monthlyTarget > 0) &&
          isDiscretionaryCategory(c.name, categoryMetaList) &&
          !(ctx.ownership && ctx.ownership.isScheduledCategory(c.name))
      );
    const byUse = sortCategoriesByUse(untargeted.map((c) => c.name));
    untargeted.sort((a, b) => byUse.indexOf(a.name) - byUse.indexOf(b.name));

    if (untargeted.length) {
      const adder = targetCard.createDiv({ cls: "budget-goal-btns" });
      const pick = adder.createEl("select", { cls: "budget-range-select" });
      pick.createEl("option", { text: "Add a target…", value: "" });
      untargeted.forEach((c) => pick.createEl("option", { text: c.name, value: c.name }));

      const addBtn = adder.createEl("button", { text: "Set target", cls: "budget-btn" });
      addBtn.setAttr("title", `Set a monthly target, based on what you spent in ${monthLabel(priorMonthKey(selected))}`);
      addBtn.onclick = () => {
        const name = pick.value;
        if (!name) {
          new Notice("Pick a category first.");
          return;
        }
        // Same modal, same arguments as the Tune button on an existing row —
        // with 0 as the current target, because this one doesn't have one yet.
        const baseline = getPriorMonthCategorySpend(allTx, name, selected, categoryMetaList);
        new TargetTunerModal(
          this.app,
          name,
          baseline,
          priorMonthKey(selected),
          0,
          async (newTarget, pct) => {
            await setCategoryTarget(this.app, name, newTarget);
            new Notice(
              `${name} target set to $${newTarget.toFixed(2)}/mo` + (pct ? ` (-${pct}%).` : "."),
              7000
            );
            this.render();
          }
        ).open();
      };
    }

    if (targeted.length === 0) {
      targetCard.createEl("p", {
        text: untargeted.length
          ? "No monthly targets yet. Pick a category above to set one, and this card will track your spending against it."
          : "No categories are eligible for a monthly target yet — transfers, necessities and scheduled bills are budgeted elsewhere.",
        cls: "budget-muted"
      });
    } else {
      targeted
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .forEach((c) => {
          const actual = round2(totals[c.name] || 0);
          const target = round2(c.monthly_target);
          const pct = target > 0 ? (actual / target) * 100 : 0;
          const over = actual > target;

          // Four lines, each with one job. Top: what it is and where it
          // stands. Subtitle: what the target asks. Bar. Bottom: how this
          // month compares with the last, and how much room is left.
          const row = targetCard.createDiv({ cls: "budget-goal-row budget-target-row" });
          const top = row.createDiv({ cls: "budget-goal-top" });

          const nameCol = top.createDiv({ cls: "budget-goal-name" });
          nameCol.createSpan({ text: c.name });

          const baseline = getPriorMonthCategorySpend(allTx, c.name, selected, categoryMetaList);
          const priorKey = priorMonthKey(selected);
          const prior = targetMonthName(priorKey, selected);

          const tuneBtn = nameCol.createEl("button", { text: "Tune", cls: "budget-btn" });
          tuneBtn.setAttr(
            "title",
            baseline > 0
              ? `Set this target as a cut from ${monthLabel(priorMonthKey(selected))} spending ($${baseline.toFixed(2)})`
              : `No ${monthLabel(priorMonthKey(selected))} spending to base a cut on`
          );
          tuneBtn.onclick = () => {
            new TargetTunerModal(
              this.app,
              c.name,
              baseline,
              priorMonthKey(selected),
              target,
              async (newTarget, pct) => {
                await setCategoryTarget(this.app, c.name, newTarget);
                new Notice(
                  `${c.name} target set to $${newTarget.toFixed(2)}/mo` + (pct ? ` (-${pct}%).` : "."),
                  7000
                );
                this.render();
              },
              async () => {
                await setCategoryTarget(this.app, c.name, 0);
                new Notice(`${c.name} target removed.`);
                this.render();
              }
            ).open();
          };

          top.createSpan({
            text: `$${actual.toFixed(2)} / $${target.toFixed(2)}`,
            cls: `budget-amount budget-target-amount${over ? " budget-target-over" : ""}`
          });

          // What the target asks of you. A cut from last month reads as one;
          // anything else — no last month, or a target at or above it — is
          // just the figure.
          const cut = baseline > 0 ? ((baseline - target) / baseline) * 100 : 0;
          const aim = row.createDiv({
            text: cut >= 0.5 ? `Goal: ${Math.round(cut)}% reduction vs ${prior}` : `Target: $${target.toFixed(2)}/mo`,
            cls: "budget-target-aim"
          });
          if (baseline > 0) {
            aim.setAttr(
              "title",
              `${monthLabel(priorKey)}: $${baseline.toFixed(2)} → target $${target.toFixed(2)}` +
                (cut >= 0.5 ? ` · frees $${(baseline - target).toFixed(2)}/mo` : "")
            );
          }

          const track = row.createDiv({ cls: "budget-progress-track" });
          const fill = track.createDiv({
            cls: `budget-progress-fill${over ? " budget-progress-over" : ""}`
          });
          fill.style.width = `${Math.min(100, pct).toFixed(1)}%`;
          if (over) {
            // A second bar shows how far past the line it went.
            const spill = track.createDiv({ cls: "budget-progress-spill" });
            spill.style.width = `${Math.min(100, pct - 100).toFixed(1)}%`;
          }

          const status = row.createDiv({ cls: "budget-target-status" });
          const trend = status.createSpan({ cls: "budget-target-trend" });
          if (baseline > 0) {
            const delta = round2(actual - baseline);
            trend.setText(
              delta === 0 ? `same as ${prior}` : `${delta > 0 ? "+" : "-"}$${Math.abs(delta).toFixed(2)} vs ${prior}`
            );
            trend.addClass(delta > 0 ? "budget-target-up" : delta < 0 ? "budget-target-down" : "budget-target-flat");
          }
          status.createSpan({
            text: over
              ? `+$${(actual - target).toFixed(2)} over budget (${Math.round(pct)}%)`
              : `$${(target - actual).toFixed(2)} left (${Math.round(pct)}%)`,
            cls: `budget-target-room${over ? " budget-target-over" : ""}`
          });
        });
    }

    // ---- Month-over-month discretionary trend ----
    const trendCard = container.createDiv({ cls: "budget-card" });
    trendCard.createEl("h4", { text: "Discretionary spend by month" });
    trendCard.createEl("p", {
      text: "Excludes transfers and non-discretionary categories (rent, insurance, utilities, loans) so the trend reflects choices rather than fixed obligations.",
      cls: "budget-muted"
    });

    const series = discretionaryByMonth(allTx, categoryMetaList, isMobileApp() ? 4 : 6);
    if (series.length < 2) {
      trendCard.createEl("p", {
        text: "Need at least two months of imported data to show a trend.",
        cls: "budget-muted"
      });
    } else {
      const sel = this.trendMonth && series.some((s) => s.key === this.trendMonth) ? this.trendMonth : null;
      // On a desktop the month opens inside the chart (the sandwich). A phone,
      // or a pane narrower than a phone, hasn't the width, so it gets the list
      // below the chart instead.
      const narrow = () => {
        if (isMobileApp()) return true;
        const w = typeof window !== "undefined" ? window : null;
        return !!(w && w.matchMedia && w.matchMedia("(max-width: 700px)").matches);
      };
      const inChart = !narrow();
      const svg = buildTrendChart(series, inChart ? null : sel);
      const wrap = trendCard.createDiv({ cls: "budget-chart-wrap budget-trend-wrap" });
      if (svg) {
        setSvgContent(wrap, svg);
        const sandwich = enableTrendSandwich(wrap, {
          breakdown: (key) => Object.assign(discretionaryBreakdown(allTx, key, categoryMetaList), { title: monthLabel(key) }),
          onToggle: (key) => (this.trendMonth = key),
          narrow,
          onNarrow: (key) => {
            this.trendMonth = this.trendMonth === key ? null : key;
            this.render();
          }
        });
        // Re-rendered with a month open: it's shown open, without the animation.
        if (sandwich && inChart && sel) sandwich.open(sel, { instant: true });
      }

      if (sel && !inChart) {
        const { rows, total } = discretionaryBreakdown(allTx, sel, categoryMetaList);
        const panel = trendCard.createDiv({ cls: "budget-trend-panel" });

        const head = panel.createDiv({ cls: "budget-trend-panel-head" });
        head.createDiv({ text: monthLabel(sel), cls: "budget-trend-panel-title" });
        head.createSpan({ text: `$${total.toFixed(2)} discretionary`, cls: "budget-amount" });
        const close = head.createEl("button", { text: "Close", cls: "budget-btn" });
        close.onclick = () => {
          this.trendMonth = null;
          this.render();
        };

        if (!rows.length) {
          panel.createEl("p", { text: "No discretionary spending recorded that month.", cls: "budget-muted" });
        } else {
          // One stacked ribbon showing proportion at a glance…
          const ribbon = panel.createDiv({ cls: "budget-ribbon" });
          rows.forEach((r, i) => {
            const seg = ribbon.createDiv({ cls: "budget-ribbon-seg" });
            seg.style.backgroundColor = r.color;
            seg.style.width = `${r.pct.toFixed(2)}%`;
            seg.style.animationDelay = `${i * 40}ms`;
            seg.setAttr("title", `${r.name}: $${r.amount.toFixed(2)} (${r.pct.toFixed(0)}%)`);
          });

          // …then the itemised rows, each growing from zero on a stagger.
          const list = panel.createDiv({ cls: "budget-trend-rows" });
          rows.forEach((r, i) => {
            const row = list.createDiv({ cls: "budget-trend-row" });
            row.style.animationDelay = `${i * 45}ms`;

            const label = row.createDiv({ cls: "budget-trend-label" });
            label.createSpan({ cls: "budget-trend-swatch" }).style.backgroundColor = r.color;
            label.createSpan({ text: r.name });

            const track = row.createDiv({ cls: "budget-trend-track" });
            const fill = track.createDiv({ cls: "budget-trend-fill" });
            fill.style.backgroundColor = r.color;
            fill.style.width = `${Math.max(r.pct, 1).toFixed(2)}%`;
            fill.style.animationDelay = `${i * 45}ms`;

            row.createSpan({
              text: `$${r.amount.toFixed(2)}`,
              cls: "budget-amount budget-trend-amount"
            });
            row.createSpan({ text: `${r.pct.toFixed(0)}%`, cls: "budget-muted budget-trend-pct" });
          });

          panel.createEl("p", {
            text: "Tap another bar to compare, or the same one again to collapse.",
            cls: "budget-muted"
          });
        }
      }

      const last = series[series.length - 1];
      const prev = series[series.length - 2];
      const delta = round2(last.total - prev.total);
      const pctChange = prev.total > 0 ? (delta / prev.total) * 100 : 0;
      const avg = round2(series.reduce((s, x) => s + x.total, 0) / series.length);

      const summary = trendCard.createEl("p", { cls: "budget-muted" });
      if (delta < 0) {
        summary.createSpan({
          text: `Down $${Math.abs(delta).toFixed(2)} (${Math.abs(pctChange).toFixed(0)}%) from last month.`,
          cls: "budget-positive"
        });
      } else if (delta > 0) {
        summary.createSpan({
          text: `Up $${delta.toFixed(2)} (${pctChange.toFixed(0)}%) from last month.`,
          cls: "budget-negative"
        });
      } else {
        summary.createSpan({ text: "Flat versus last month." });
      }
      summary.createSpan({ text: `  Average across ${series.length} months: $${avg.toFixed(2)}.` });

      if (last.key === todayLocal().slice(0, 7)) {
        trendCard.createEl("p", {
          text: "The current month is still in progress, so its bar will keep growing.",
          cls: "budget-muted"
        });
      }
    }
  }

  async renderSubscriptions(container, ctx) {
    const { allTx, rules, accounts } = ctx;
    const subCard = container.createDiv({ cls: "budget-card" });
    const subHead = subCard.createDiv({ cls: "budget-sub-head" });
    subHead.createEl("h4", { text: "Subscription audit" });

    const reviews = await readJSON(this.app, FILES.subscriptionReviews, []);
    // This is the one screen that needs the retired groups as well — to say how
    // many there are — and the only one with the account data phase-out needs.
    const allRows = buildSubscriptionAudit(allTx, reviews, rules, undefined, {
      accounts: accounts || [],
      todayStr: todayLocal(),
      includePhasedOut: true
    });
    const gone = allRows.filter((s) => s.phasedOut);
    const subs = allRows.filter((s) => !s.phasedOut);

    if (subs.length === 0 && gone.length > 0) {
      subCard.createEl("p", {
        text: `Nothing left to review — ${gone.length === 1 ? "1 subscription is" : `${gone.length} subscriptions are`} confirmed gone.`,
        cls: "budget-muted"
      });
      this.renderGoneSubscriptions(subCard, gone);
    } else if (subs.length === 0) {
      subCard.createEl("p", {
        text: "No transactions categorized \u201cSubscription\u201d yet. Label a few recurring charges with that category and they'll show up here.",
        cls: "budget-muted"
      });
    } else {
      const active = subs.filter((s) => s.status !== "cancel");
      const flagged = subs.filter((s) => s.status === "cancel");
      const activeMonthly = round2(active.reduce((s, x) => s + x.monthlyEstimate, 0));
      const flaggedMonthly = round2(flagged.reduce((s, x) => s + x.monthlyEstimate, 0));

      subHead.createSpan({
        text: `$${activeMonthly.toFixed(2)}/mo across ${active.length} active`,
        cls: "budget-sub-total"
      });

      if (flaggedMonthly > 0) {
        subCard.createEl("p", {
          text: `$${flaggedMonthly.toFixed(2)}/mo flagged to cancel \u2014 that's $${(flaggedMonthly * 12).toFixed(2)}/year back if you follow through.`,
          cls: "budget-muted budget-sub-savings"
        });
      }

      const subList = this.collapsible(
        subCard,
        "sub-list",
        "All tracked subscriptions",
        `${subs.length} merchant${subs.length === 1 ? "" : "s"}`,
        true
      );
      subs.forEach((s) => {
        // A flagged row is dimmed because it's on its way out. One that can
        // finally be confirmed is the opposite — it's the row asking for a
        // click, so it comes back to full strength.
        const confirmable = !!(s.phaseOut && s.phaseOut.eligible);
        const row = subList.createDiv({
          cls: `budget-sub-row${s.status === "cancel" ? " budget-sub-cancel" : ""}${confirmable ? " budget-sub-confirmable" : ""}`
        });

        const textCol = row.createDiv({ cls: "budget-sub-text-col" });
        const nameLine = textCol.createDiv({ cls: "budget-sub-name" });
        nameLine.createSpan({ text: s.key });
        if (s.status === "keep") nameLine.createSpan({ text: "keep", cls: "budget-badge budget-badge-keep" });
        if (s.status === "cancel") nameLine.createSpan({ text: "cancel", cls: "budget-badge budget-badge-warn" });
        // Back after being confirmed gone. Saying so is the whole point of
        // resetting it to unreviewed \u2014 otherwise it just looks like a new row.
        if (s.resurfaced) {
          nameLine.createSpan({ text: "charged again", cls: "budget-badge budget-badge-warn" });
        }

        const metaLine = textCol.createDiv({ cls: "budget-sub-meta" });
        metaLine.createSpan({
          text: `last charged ${s.latestDate} \u00b7 ${s.chargeCount} charge${s.chargeCount === 1 ? "" : "s"}`
        });
        if (s.cadenceSource === "manual") {
          metaLine.createSpan({ text: "cadence set by you", cls: "budget-badge budget-badge-manual" });
        } else if (s.cadenceSource === "assumed") {
          metaLine.createSpan({ text: "cadence assumed monthly", cls: "budget-badge budget-badge-empty" });
        }

        if (s.resurfaced) {
          textCol.createDiv({
            text: `You confirmed this was gone on ${s.fadedOutAt}, but it charged again on ${s.latestDate}. Worth a second look.`,
            cls: "budget-sub-meta budget-sub-watch"
          });
        }

        // Why the confirm button is or isn't there. A flag with no visible
        // progress is the thing this feature was supposed to fix, so the row
        // says what it is still waiting on.
        const po = s.phaseOut;
        if (po && s.status === "cancel" && !s.resurfaced) {
          let note = null;
          if (po.eligible) {
            note = `Nothing since ${s.latestDate} — the next was due ${po.expectedDate} and never arrived.`;
          } else if (po.blockedBy === "not-due") {
            note = `Next charge expected ${po.expectedDate} \u2014 nothing to confirm until that passes.`;
          } else if (po.blockedBy === "cadence") {
            note = "Only one charge on record, so there's no billing pattern to measure against. Set a cadence above and this can be confirmed.";
          } else if (po.blockedBy === "charged") {
            note = `A charge from this merchant posted on or after ${po.expectedDate} \u2014 it may not have stopped.`;
          } else if (po.blockedBy === "stale") {
            const names = (po.staleAccounts || []).map((id) => {
              const acct = (accounts || []).find((a) => a.id === id);
              const label = acct ? acct.institution || acct.id : id;
              const through = acct && acct.last_imported_through;
              return through ? `${label} (through ${through})` : label;
            });
            note = names.length
              ? `Can't confirm yet \u2014 import ${names.join(" and ")} past ${po.expectedDate} first.`
              : "Can't confirm yet \u2014 these charges aren't tied to an imported account.";
          }
          if (note) {
            const noteLine = textCol.createDiv({
              cls: `budget-sub-meta${po.eligible ? " budget-sub-ready" : " budget-sub-watch"}`
            });
            noteLine.createSpan({ text: note });

            // The CTA belongs to the explanation, not to the Rename/Keep/Flag
            // cluster. Put it in that cluster and this row's buttons get wider
            // than every other row's, which drags the amount column out of
            // line with the rest of the list — measured at 120px adrift.
            if (po.eligible) {
              const goneBtn = noteLine.createEl("button", {
                text: "Confirm it's gone",
                cls: "budget-btn mod-cta budget-sub-cta"
              });
              goneBtn.setAttr(
                "title",
                `Hide this from the audit. Its ${s.cadenceLabel} charge was due ${po.expectedDate} and didn't post. It comes back on its own if it ever charges again.`
              );
              goneBtn.onclick = async () => {
                await confirmSubscriptionGone(this.app, s.key, s.latestDate);
                new Notice(`${s.key} confirmed gone — it'll come back if it charges again.`);
                this.render();
              };
            }
          }
        }

        const amtCol = row.createDiv({ cls: "budget-sub-amt-col" });
        amtCol.createDiv({ text: `$${s.monthlyEstimate.toFixed(2)}/mo`, cls: "budget-amount" });
        if (Math.abs(s.monthlyEstimate - s.latestAmount) > 0.01) {
          amtCol.createDiv({ text: `$${s.latestAmount.toFixed(2)} each`, cls: "budget-sub-meta" });
        }

        const btnCol = row.createDiv({ cls: "budget-sub-btn-col" });

        // Cadence is independent of keep/cancel — set either without touching the other.
        const cadenceSelect = btnCol.createEl("select", { cls: "budget-cadence-select" });
        // Kept short so the fixed-width control doesn't need to stretch.
        cadenceSelect.createEl("option", {
          text: s.intervalDays ? `Auto \u00b7 ${describeCadence(s.intervalDays)}` : "Auto \u00b7 guess",
          value: ""
        });
        Object.keys(CADENCE_LABELS).forEach((k) =>
          cadenceSelect.createEl("option", { text: CADENCE_LABELS[k], value: k })
        );
        cadenceSelect.value = s.cadenceOverride || "";
        cadenceSelect.setAttr("title", "Billing cadence — overrides what's inferred from charge history");
        cadenceSelect.onchange = async (e) => {
          await setSubscriptionCadence(this.app, s.key, e.target.value || null);
          new Notice(
            e.target.value
              ? `${s.key} set to ${CADENCE_LABELS[e.target.value]}.`
              : `${s.key} cadence back to auto-detect.`
          );
          this.render();
        };

        // No Delete button here. A subscription is a spending pattern the audit
        // detected, not a record to remove — it is managed with Keep/Cancel. The
        // button that used to sit here was wired to the CATEGORY delete flow and
        // referenced variables that exist only in Settings, so it threw the
        // moment it was clicked. Category deletion lives in Settings → Categories.
        const renameBtn = btnCol.createEl("button", { text: "Rename", cls: "budget-btn" });
        renameBtn.setAttr("title", "Give this a clean display name and consolidate its charges");
        renameBtn.onclick = () => {
          new RenameSubscriptionModal(this.app, s, allTx, async ({ nickname, pattern }) => {
            const currentRules = await readJSON(this.app, FILES.rules, []);
            const idx = s.matchedRule
              ? currentRules.findIndex(
                  (r) => r.merchant_pattern === s.matchedRule.merchant_pattern && r.home_label === s.matchedRule.home_label
                )
              : -1;

            if (idx >= 0) {
              currentRules[idx].merchant_pattern = pattern;
              currentRules[idx].display_name = nickname;
            } else {
              currentRules.push({ merchant_pattern: pattern, home_label: s.category, display_name: nickname });
            }
            await writeJSON(this.app, FILES.rules, currentRules);

            const txs = await readJSON(this.app, FILES.transactions, []);
            applyCategorization(txs, currentRules);
            await writeJSON(this.app, FILES.transactions, txs);

            // Carry any existing review state over to the new group key.
            if (s.key !== nickname) {
              const reviewList = await readJSON(this.app, FILES.subscriptionReviews, []);
              const old = reviewList.find((r) => r.merchant_key === s.key);
              if (old) {
                await patchSubscriptionReview(this.app, nickname, {
                  status: old.status,
                  cadence_override: old.cadence_override || null,
                  // Without these a rename would resurrect something already
                  // confirmed gone, under a new key and with no evidence trail.
                  faded_out_at: old.faded_out_at || null,
                  faded_out_after: old.faded_out_after || null
                });
              }
            }

            new Notice(`Now shown as "${nickname}".`);
            this.render();
          }, rules).open();
        };

        const keepBtn = btnCol.createEl("button", {
          text: "Keep",
          cls: `budget-btn${s.status === "keep" ? " mod-cta" : ""}`
        });
        keepBtn.onclick = async () => {
          await setSubscriptionStatus(this.app, s.key, s.status === "keep" ? "unreviewed" : "keep");
          this.render();
        };

        const cancelBtn = btnCol.createEl("button", {
          text: "Flag to cancel",
          cls: `budget-btn${s.status === "cancel" ? " budget-btn-danger-active" : " budget-btn-danger"}`
        });
        cancelBtn.onclick = async () => {
          await setSubscriptionStatus(this.app, s.key, s.status === "cancel" ? "unreviewed" : "cancel");
          this.render();
        };
      });

      this.renderGoneSubscriptions(subCard, gone);
    }
  }

  // Retired groups still get one line. A subscription that vanished with no
  // trace is indistinguishable from one the audit lost track of, and the
  // transactions behind it are untouched either way.
  renderGoneSubscriptions(subCard, gone) {
    if (!gone || gone.length === 0) return;
    const saved = round2(gone.reduce((s, x) => s + x.monthlyEstimate, 0));
    const note = subCard.createEl("p", { cls: "budget-muted budget-sub-gone" });
    note.createSpan({
      text: `Confirmed gone: ${gone.map((g) => g.key).join(", ")}.`
    });
    if (saved > 0) {
      note.createSpan({ text: ` That's $${(saved * 12).toFixed(2)}/year no longer going out.` });
    }
    note.createSpan({ text: " Any of them will reappear here if a new charge posts." });
  }
}

class BudgetSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  // Obsidian calls display() to build the settings tab, and twenty controls in
  // it call display() again after they change something. The body awaits the
  // vault twenty-six times and only empties the container at the very start, so
  // a second run that begins while the first is still awaiting empties the
  // container out from under it and both then append into the same element —
  // producing headers from one run interleaved with lists from the other.
  //
  // Serialising is the fix rather than a staleness check at every await: one
  // render at a time, and a request made during a render collapses into exactly
  // one follow-up no matter how many arrive.
  display() {
    if (this._rendering) {
      this._renderQueued = true;
      return;
    }
    this._rendering = true;
    this._renderQueued = false;
    return this.renderSettings()
      .catch((e) => {
        console.error("Budget Tracker: settings render failed", e);
      })
      .finally(() => {
        this._rendering = false;
        if (this._renderQueued) this.display();
      });
  }

  async renderSettings() {
    const { containerEl } = this;
    containerEl.empty();
    await this.renderSetupSettings(containerEl);
    await this.renderBufferSettings(containerEl);
    await this.renderSavingsSettings(containerEl);
    await this.renderPayScheduleSettings(containerEl);
    await this.renderBankSyncSettings(containerEl);
    await this.renderAccountSettings(containerEl);
    await this.renderPortfolioSettings(containerEl);
    await this.renderFixedExpenseSettings(containerEl);
    await this.renderDebtSettings(containerEl);
    await this.renderGoalSettings(containerEl);
    await this.renderCategorySettings(containerEl);
    await this.renderRuleSettings(containerEl);
    await this.renderDismissedSettings(containerEl);
  }

  // First-time setup: one button that lays out every folder and data file. It
  // leads the page while anything is missing, since nothing else in here has
  // anywhere to save until it's done; once everything's in place it shrinks to
  // one line with the same button, for putting back a file that was deleted.
  async renderSetupSettings(containerEl) {
    const st = await setupStatus(this.app);
    const missing = st.missingFiles.length + st.missingFolders.length + (st.readme ? 0 : 1);
    if (missing) {
      new Setting(containerEl).setName("Setup").setHeading();
      const fresh = st.present === 0;
      new Setting(containerEl)
        .setName(fresh ? "Set up Budget Tracker" : "Create missing files")
        .setDesc(
          fresh
            ? `Creates the Budget folder in this vault with data, imports and exports inside, every data file the plugin uses, a starter set of categories and a short README. Run this once after installing.`
            : `${st.missingFiles.length ? `${st.missingFiles.length} of the plugin's ${st.total} data files ${st.missingFiles.length === 1 ? "is" : "are"} missing` : "Some of its folders are missing"}. This creates only what's missing; your existing data isn't changed.`
        )
        .addButton((b) =>
          b
            .setButtonText(fresh ? "Set up" : "Create missing files")
            .setCta()
            .onClick(async () => {
              await this.plugin.setupFiles();
              this.display();
            })
        );
    } else {
      new Setting(containerEl)
        .setName("Data files")
        .setDesc(
          `All ${st.total} data files and the Budget, data, imports and exports folders are in place.` +
            (st.unreadable.length ? ` Can't be read: ${st.unreadable.join(", ")}.` : "")
        )
        .addButton((b) =>
          b.setButtonText("Check again").onClick(async () => {
            await this.plugin.setupFiles();
            this.display();
          })
        );
    }
  }

  // How much cash is held back for ordinary spending.

  // Settings grew from three knobs to eight sections, six of them lists that can
  // run to dozens of rows. Collapsing the lists keeps the settings you actually
  // tune — buffer, savings, pay schedule — visible without scrolling past every
  // category you have ever created. Open/closed state survives the re-render
  // that every control in here triggers.
  countLabel(n, singular, plural) {
    return `${n} ${n === 1 ? singular : plural || singular + "s"}`;
  }

  section(containerEl, id, title, count, defaultOpen = false) {
    if (!this._openSections) this._openSections = {};
    if (!(id in this._openSections)) this._openSections[id] = defaultOpen;
    const det = containerEl.createEl("details", { cls: "budget-collapsible budget-settings-section" });
    det.open = this._openSections[id];
    const sum = det.createEl("summary", { cls: "budget-collapsible-summary" });
    sum.createSpan({ text: title, cls: "budget-collapsible-title" });
    if (count) sum.createSpan({ text: count, cls: "budget-collapsible-sub" });
    det.addEventListener("toggle", () => {
      this._openSections[id] = det.open;
    });
    return det.createDiv({ cls: "budget-collapsible-body" });
  }

  async renderBufferSettings(containerEl) {
    containerEl.addClass("budget-settings");

    containerEl.createEl("h2", { text: "Budget Tracker" });

    new Setting(containerEl)
      .setName("Buffer mode")
      .setDesc(
        "How much cash to hold back for ordinary spending. Auto works it out from your " +
          "targets, last month's actuals and the days left in the period; manual is a flat figure."
      )
      .addDropdown((d) =>
        d
          .addOption("auto", "Smart auto-detect")
          .addOption("manual", "Manual flat amount")
          .setValue(this.plugin.settings.bufferMode || "auto")
          .onChange(async (v) => {
            this.plugin.settings.bufferMode = v;
            await writeJSON(this.app, FILES.settings, this.plugin.settings);
            await this.plugin.refreshAfterDataChange();
            this.display();
          })
      );

    if ((this.plugin.settings.bufferMode || "auto") === "manual") {
      const bufferSetting = new Setting(containerEl)
        .setName("Manual buffer")
        .setDesc(
          "Flat spending allowance for each pay period. Ordinary spending draws it down as it happens; " +
            "changing it here re-sets the current period's allowance."
        );
      bufferSetting.addText((t) =>
          bindMoneyInput(t, bufferSetting).setValue(String(this.plugin.settings.manualBuffer ?? 100)).onChange(async (v) => {
            // Saved as you type, so only a complete, valid figure is written;
            // anything else is flagged under the field and left unsaved.
            const r = parseMoneyInput(v);
            if (!r.ok || r.empty) return;
            if (round2(r.value) === this.plugin.settings.manualBuffer) return;
            const n = r.value;
            this.plugin.settings.manualBuffer = round2(n);
            await writeJSON(this.app, FILES.settings, this.plugin.settings);
            await this.plugin.refreshAfterDataChange();
          })
        );
    } else if (this.plugin.lastResult && this.plugin.lastResult.bufferCalc) {
      const lr = this.plugin.lastResult;
      const bc = lr.bufferCalc;
      const allocated = lr.allocatedBuffer != null ? lr.allocatedBuffer : bc.total;
      const remaining = lr.bufferRemaining != null ? lr.bufferRemaining : bc.total;
      containerEl.createEl("p", {
        text:
          `This period's allowance is $${allocated.toFixed(2)}, with $${remaining.toFixed(2)} still unspent. ` +
          `It was worked out across ${bc.detail.length} categor${bc.detail.length === 1 ? "y" : "ies"} at the start of the period ` +
          `and stays fixed until the next payday, so spending can be measured against it.`,
        cls: "budget-muted budget-apply-scope"
      });
    }

    // ---- Categories ----
    // ---- Savings Mode ----
  }

  // Savings Mode and its optional deadline.
  async renderSavingsSettings(containerEl) {
    containerEl.createEl("h3", { text: "Strategy" });
    containerEl.createEl("p", {
      text:
        "Where a surplus goes once obligations and your spending allowance are covered. " +
        "Minimum payments are treated as obligations either way — Savings Focus suspends " +
        "acceleration, it doesn't skip anything owed.",
      cls: "budget-muted"
    });

    // No toggle here any more. The strategy is the choice the whole allocation
    // turns on, so it lives above the numbers it changes rather than three
    // screens away from them; a second control here would be a second source of
    // truth for the same setting.
    if (!this.plugin.settings.savingsMode) {
      containerEl.createEl("p", {
        text:
          "You are currently in Debt Reduction mode. Extra surplus is recommended toward debt " +
          "principal. Switch to Savings Focus on the dashboard to set a savings deadline and pace goals.",
        cls: "budget-muted"
      });
      return;
    }

    new Setting(containerEl)
      .setName("Deadline (optional)")
      .setDesc("Shows a countdown to it. Goals are paced by their own target dates; a goal with none stays undated. Leave blank for open-ended saving.")
      .addText((t) => {
        bindDateInput(t, this.plugin.settings.savingsDeadline);
        t.inputEl.addEventListener("change", async () => {
          const raw = t.inputEl.value.trim();
          const norm = normalizeDate(raw);
          if (raw && !/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
            new Notice(`"${raw}" isn't a valid date.`, 7000);
            return;
          }
          this.plugin.settings.savingsDeadline = norm || null;
          await writeJSON(this.app, FILES.settings, this.plugin.settings);
          new Notice(norm ? `Savings Focus deadline set to ${norm}.` : "Savings Focus deadline cleared.");
          await this.plugin.refreshAfterDataChange();
          this.display();
        });
      });

    if (this.plugin.settings.savingsMode) {
      const st = savingsStatus(this.plugin.settings);
      if (st && st.days != null) {
        containerEl.createEl("p", {
          text: st.past
            ? `That date passed ${Math.abs(st.days)} days ago.`
            : `${st.days} days from today.`,
          cls: "budget-muted budget-apply-scope"
        });
      }
    }

  }

  // The cadence every pay-period date is derived from.
  async renderPayScheduleSettings(containerEl) {
    containerEl.createEl("h3", { text: "Pay schedule" });
    containerEl.createEl("p", {
      text:
        "Your payday follows a fixed cycle even though the amount varies, so set it once here " +
        "and the next payday is calculated for you \u2014 no more typing a date every period.",
      cls: "budget-muted"
    });

    const sched = this.plugin.settings.paySchedule || { cadence: "biweekly", anchor_date: "" };

    new Setting(containerEl)
      .setName("Pay cadence")
      .addDropdown((d) => {
        Object.keys(PAY_CADENCES).forEach((k) => d.addOption(k, PAY_CADENCES[k].label));
        d.setValue(sched.cadence || "biweekly");
        d.onChange(async (v) => {
          this.plugin.settings.paySchedule = Object.assign({}, this.plugin.settings.paySchedule, {
            cadence: v,
            // Twice a month runs off its two paydays, so any date will do as
            // the anchor; the rest are counted from the days themselves.
            anchor_date: (this.plugin.settings.paySchedule || {}).anchor_date || (v === "semimonthly" ? todayLocal() : "")
          });
          await writeJSON(this.app, FILES.settings, this.plugin.settings);
          this.display();
        });
      });

    if (sched.cadence === "semimonthly") {
      // Not always the 1st and 15th: pay on the 10th and 25th counts from those.
      const [first, second] = semimonthlyDays(sched);
      const typed = { a: String(first), b: String(second) };
      const save = async () => {
        const a = Number(typed.a);
        const b = Number(typed.b);
        const ok = (n) => Number.isInteger(n) && n >= 1 && n <= 31;
        if (!ok(a) || !ok(b)) {
          new Notice("Enter two days from 1 to 31.", 6000);
          return;
        }
        if (a === b) {
          new Notice("Enter two different days.", 6000);
          return;
        }
        this.plugin.settings.paySchedule = Object.assign({}, this.plugin.settings.paySchedule, {
          cadence: "semimonthly",
          anchor_date: (this.plugin.settings.paySchedule || {}).anchor_date || todayLocal(),
          days: [a, b].sort((x, y) => x - y)
        });
        await writeJSON(this.app, FILES.settings, this.plugin.settings);
        new Notice(`Pay schedule saved: ${payCadenceLabel(this.plugin.settings.paySchedule)}.`);
        this.plugin.refreshDashboard();
        this.display();
      };
      const daysRow = new Setting(containerEl).setName("Paydays each month");
      [["a", first], ["b", second]].forEach(([key, value]) =>
        daysRow.addText((t) => {
          t.inputEl.type = "number";
          t.inputEl.min = "1";
          t.inputEl.max = "31";
          t.setValue(String(value));
          t.onChange((v) => (typed[key] = v.trim()));
          t.inputEl.addEventListener("change", save);
        })
      );
    } else new Setting(containerEl)
      .setName("A known payday")
      .setDesc("Any past payday works as the anchor; everything else is counted from it.")
      .addText((t) => {
        bindDateInput(t, sched.anchor_date);
        // Save on blur/enter rather than per keystroke, so a half-typed date
        // isn't silently rejected and left looking saved.
        t.inputEl.addEventListener("change", async () => {
          const raw = t.inputEl.value.trim();
          if (!raw) {
            this.plugin.settings.paySchedule = null;
            await writeJSON(this.app, FILES.settings, this.plugin.settings);
            new Notice("Pay schedule cleared.");
            this.display();
            return;
          }
          const norm = normalizeDate(raw);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
            new Notice(`"${raw}" isn't a valid date.`, 7000);
            return;
          }
          this.plugin.settings.paySchedule = Object.assign({}, this.plugin.settings.paySchedule, { cadence: sched.cadence || "biweekly", anchor_date: norm });
          await writeJSON(this.app, FILES.settings, this.plugin.settings);
          new Notice(`Pay schedule saved: ${PAY_CADENCES[sched.cadence || "biweekly"].label.toLowerCase()} from ${norm}.`);
          this.plugin.refreshDashboard();
          this.display();
        });
      });

    const schedNow = this.plugin.settings.paySchedule;
    if (schedNow && schedNow.anchor_date) {
      const today = todayLocal();
      const upcoming = [];
      let cursor = today;
      for (let i = 0; i < 4; i++) {
        const n = nextPaydayFrom(schedNow, cursor);
        if (!n) break;
        upcoming.push(n);
        cursor = n;
      }
      if (upcoming.length) {
        containerEl.createEl("p", {
          text: `Next paydays: ${upcoming.join("  \u00b7  ")}`,
          cls: "budget-muted budget-apply-scope"
        });
      }
    }

    new Setting(containerEl)
      .setName("Detect from my transactions")
      .setDesc("Reads deposits categorized \u201cPaycheck\u201d and infers the cadence and anchor date.")
      .addButton((b) =>
        b.setButtonText("Detect").onClick(async () => {
          const txs = await readJSON(this.app, FILES.transactions, []);
          const found = detectPaySchedule(txs);
          if (!found) {
            new Notice(
              "Couldn't detect a schedule. Needs at least two deposits categorized \u201cPaycheck\u201d with a regular gap.",
              8000
            );
            return;
          }
          this.plugin.settings.paySchedule = Object.assign({ cadence: found.cadence, anchor_date: found.anchor_date }, found.days ? { days: found.days } : {});
          await writeJSON(this.app, FILES.settings, this.plugin.settings);
          new Notice(
            `Detected ${payCadenceLabel(this.plugin.settings.paySchedule)} pay (median ${found.medianGap} days across ${found.sampleSize} deposits), anchored to ${found.anchor_date}.`,
            9000
          );
          this.display();
        })
      );

    if (this.plugin.settings.paySchedule) {
      new Setting(containerEl)
        .setName("Clear pay schedule")
        .setDesc("Goes back to detecting it from your paychecks.")
        .addButton((b) =>
          b.setButtonText("Clear").onClick(async () => {
            this.plugin.settings.paySchedule = null;
            await writeJSON(this.app, FILES.settings, this.plugin.settings);
            new Notice("Pay schedule cleared.");
            this.plugin.refreshDashboard();
            this.display();
          })
        );
    }
  }

  // Checking and credit accounts.
  // Bank sync. Not collapsed like the lists below it: the dashboard's dimmed
  // Sync button deep-links here, and there has to be a visible field to land on.
  async renderBankSyncSettings(containerEl) {
    const wrap = containerEl.createDiv({ cls: "budget-sync-settings" });
    wrap.createEl("h3", { text: "Bank sync (SimpleFIN)" });
    wrap.createEl("p", {
      text:
        "Optional. Pulls posted transactions and balances straight from your bank through SimpleFIN Bridge, " +
        "in place of CSV exports. Accounts you don't link keep using Import CSV.",
      cls: "budget-muted"
    });
    // SimpleFIN is a third-party bridge and banks drop out of it now and then, so
    // say so up front rather than after someone wonders where a transaction went.
    wrap.createEl("p", {
      text: "(Unstable) Some transactions may not appear until you use Adjust on SimpleFIN Bridge's website.",
      cls: "budget-sync-unstable"
    });

    const focusRequested = this.plugin.settingsFocus === "simplefin";
    if (focusRequested) this.plugin.settingsFocus = null;
    const land = (el) => {
      if (!focusRequested || !el) return;
      wrap.addClass("budget-settings-flash");
      requestAnimationFrame(() => {
        if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "center", behavior: "smooth" });
        if (typeof el.focus === "function") el.focus();
      });
    };

    if (!this.plugin.hasSimpleFINConnection()) {
      let token = "";
      const tokenSetting = new Setting(wrap)
        .setName("SimpleFIN setup token")
        .setDesc(
          "Create one in SimpleFIN Bridge and paste it here. It's used once to connect, then thrown away. " +
            "The connection is kept in this device's secret storage, not in your vault, so each device connects on its own."
        );
      let input = null;
      tokenSetting.addText((t) => {
        input = t.inputEl;
        input.type = "password";
        input.setAttr("autocomplete", "off");
        input.setAttr("spellcheck", "false");
        input.addClass("budget-sync-token");
        t.setPlaceholder("Paste setup token").onChange((v) => (token = v));
      });
      tokenSetting.addButton((b) =>
        b
          .setButtonText("Connect")
          .setCta()
          .onClick(async () => {
            if (!token.trim()) {
              new Notice("Paste a SimpleFIN setup token first.");
              return;
            }
            b.setButtonText("Connecting…");
            if (b.setDisabled) b.setDisabled(true);
            try {
              const data = await this.plugin.connectSimpleFIN(token);
              const n = data.accounts.length;
              new Notice(
                data.warning
                  ? `Connected to SimpleFIN, but couldn't list your accounts yet: ${data.warning} Pressing Sync will try again.`
                  : n
                  ? `Connected to SimpleFIN — found ${n} account${n === 1 ? "" : "s"}. Link ${n === 1 ? "it" : "them"} under Accounts, then press Sync.`
                  : "Connected to SimpleFIN, but it didn't report any accounts yet. Add a bank connection in SimpleFIN Bridge.",
                10000
              );
            } catch (e) {
              const message = e instanceof SimpleFINError ? e.message : "Something unexpected went wrong.";
              console.error("Budget Tracker: SimpleFIN connect failed —", redactSimpleFIN(e && e.message ? e.message : e));
              new Notice(`Couldn't connect: ${message}`, 10000);
            }
            this.display();
          })
      );
      land(input);
      return;
    }

    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    const known = cache.accounts || [];
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const loanIds = (await readJSON(this.app, FILES.installmentDebts, [])).filter((d) => isLoan(d) && d.simplefin_id).map((d) => d.simplefin_id);
    const linkedIds = new Set(accounts.map((a) => a.simplefin_id).filter(Boolean).concat(loanIds));
    const last = cache.last_sync && cache.last_sync.at ? new Date(cache.last_sync.at) : null;
    const status = new Setting(wrap)
      .setName("Connected")
      .setDesc(
        `${known.length} SimpleFIN account${known.length === 1 ? "" : "s"} · ` +
          `${linkedIds.size} linked · ` +
          (last && !isNaN(last.getTime())
            ? `last synced ${formatChartDate(toLocalISO(last))} at ${last.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
            : "not synced yet")
      );
    status.addButton((b) =>
      b
        .setButtonText("Disconnect")
        .setWarning()
        .onClick(() => {
          new ConfirmModal(this.app, {
            title: "Disconnect SimpleFIN on this device?",
            body: [
              "Sync stops on this device. Transactions already imported stay, and account links are kept, so reconnecting picks up where it left off.",
              "To connect again you'll need a new setup token from SimpleFIN Bridge."
            ],
            confirmText: "Disconnect",
            onConfirm: async () => {
              await this.plugin.disconnectSimpleFIN();
              new Notice("SimpleFIN disconnected on this device.");
              this.display();
            }
          }).open();
        })
    );
    land(status.settingEl);

    const unlinked = known.filter((a) => !linkedIds.has(a.id));
    if (unlinked.length) {
      const note = wrap.createDiv({ cls: "budget-sync-unlinked" });
      note.createDiv({
        text: `Not linked yet — Edit an account below and choose it under “SimpleFIN account”:`,
        cls: "budget-muted"
      });
      const list = note.createEl("ul");
      unlinked.forEach((a) => list.createEl("li", { text: simplefinAccountLabel(a) }));
    }
  }

  async renderAccountSettings(containerEl) {
    containerEl = this.section(containerEl, "accounts", "Accounts", this.countLabel((await readJSON(this.app, FILES.accounts, [])).length, "account"));
    const accts = await readJSON(this.app, FILES.accounts, []);

    new Setting(containerEl).addButton((b) =>
      b
        .setButtonText("Add account")
        .setCta()
        .onClick(() => this.plugin.promptAddAccount(() => this.display()))
    );

    if (!accts.length) {
      containerEl.createEl("p", { text: "No accounts yet.", cls: "budget-muted" });
    } else {
      const ac = containerEl.createDiv({ cls: "budget-settings-cats" });
      const cashAcctHere = cashAccount(accts);
      accts.forEach((a) => {
        const row = ac.createDiv({ cls: "budget-cat-row" });
        const textCol = row.createDiv({ cls: "budget-cat-text-col" });
        textCol.createDiv({ text: `${a.institution || a.id}`, cls: "budget-cat-name" });
        textCol.createDiv({
          text: `${a.type} · $${(a.current_balance ?? 0).toFixed(2)}` +
            (a.credit_limit ? ` of $${a.credit_limit} limit` : "") +
            ` · id ${a.id}` +
            (a.simplefin_id ? " · syncs via SimpleFIN" : ""),
          cls: "budget-cat-usage"
        });
        // Where the balance came from, and which account the budget counts as
        // cash — the two things to check when a figure looks stuck.
        const from = balanceSourceText(a.balance_source, a.balance_updated_at);
        const isCash = cashAcctHere && cashAcctHere.id === a.id;
        const origin = from
          ? `Balance ${from}`
          : a.simplefin_id
            ? "Balance not yet dated by a sync"
            : a.balance_as_of
              ? `Balance as of ${formatChartDate(a.balance_as_of)}`
              : "";
        if (origin || isCash) {
          textCol.createDiv({
            text: [origin, isCash ? "the budget's cash on hand" : ""].filter(Boolean).join(" \u00b7 "),
            cls: "budget-cat-usage budget-account-source"
          });
        }
        const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });

        const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
        edit.onclick = async () => {
          const context = await this.plugin.simplefinLinkContext(a.id);
          new AddAccountModal(
            this.app,
            async (patch) => {
              const list = await readJSON(this.app, FILES.accounts, []);
              const i = list.findIndex((x) => x.id === a.id);
              if (i < 0) return;
              // A blank field saves as 0; on an account that had no balance, that
              // isn't a figure someone typed, so it isn't dated as one.
              const retyped =
                patch.current_balance != null &&
                patch.current_balance !== list[i].current_balance &&
                !(list[i].current_balance == null && patch.current_balance === 0);
              list[i] = Object.assign({}, list[i], patch);
              if (retyped) stampBalance(Object.assign(list[i], { balance_as_of: todayLocal() }), "manual");
              // A blank credit limit means "no limit", which has to remove the
              // field rather than store undefined.
              if (patch.credit_limit === undefined) delete list[i].credit_limit;
              if (!patch.simplefin_id) delete list[i].simplefin_id;
              await writeJSON(this.app, FILES.accounts, list);
              new Notice(`Updated ${patch.institution || a.id}.`);
              await this.plugin.refreshAfterDataChange();
              this.display();
            },
            a,
            context
          ).open();
        };

        const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
        del.onclick = async () => {
          const txs = await readJSON(this.app, FILES.transactions, []);
          const owned = txs.filter((t) => t.account_id === a.id).length;
          const debts = await readJSON(this.app, FILES.revolvingDebts, []);
          const linked = debts.filter((d) => d.account_id === a.id).length;
          const funds = cappedFunds(await readJSON(this.app, FILES.savingsGoals, [])).filter((f) => f.account_id === a.id);
          new ConfirmModal(this.app, {
            title: `Delete account “${a.id}”?`,
            body: [
              owned ? `${owned} imported transaction${owned === 1 ? "" : "s"} reference this account and will be left orphaned — they stay in your history but no longer belong to an account.` : "No transactions reference this account.",
              linked ? `${linked} credit card term record${linked === 1 ? "" : "s"} point here and will stop resolving. Delete those from the Debts tab too.` : null,
              funds.length
                ? `${funds.map((f) => f.name).join(" and ")} follow${funds.length === 1 ? "s" : ""} this account's balance and will show it as missing until pointed at another account.`
                : null
            ],
            onConfirm: async () => {
              const list = await readJSON(this.app, FILES.accounts, []);
              await writeJSON(this.app, FILES.accounts, list.filter((x) => x.id !== a.id));
              new Notice(`Deleted account ${a.id}.`);
              await this.plugin.refreshAfterDataChange();
              this.display();
            }
          }).open();
        };
      });
    }

  }

  // Investment accounts: kept apart from the bank accounts above because
  // nothing about them is cash. Their balances only come from statements.
  async renderPortfolioSettings(containerEl) {
    const accounts = await this.plugin.loadPortfolioAccounts();
    containerEl = this.section(containerEl, "portfolio", "Investment accounts", this.countLabel(accounts.length, "account"));
    containerEl.createEl("p", {
      text:
        "Retirement, HSA and brokerage accounts tracked on the Portfolio tab from pasted statements. " +
        "Read-only: they never count toward cash, Spendable, goals or debt.",
      cls: "budget-muted"
    });
    new Setting(containerEl).addButton((b) =>
      b
        .setButtonText("Add investment account")
        .setCta()
        .onClick(() => this.plugin.promptPortfolioAccount(null, () => this.display()))
    );
    if (!accounts.length) {
      containerEl.createEl("p", { text: "No investment accounts yet.", cls: "budget-muted" });
      return;
    }
    const snaps = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const list = containerEl.createDiv({ cls: "budget-settings-cats" });
    accounts.forEach((a) => {
      const count = snaps.filter((s) => s.account_id === a.id).length;
      const row = list.createDiv({ cls: "budget-cat-row" });
      const textCol = row.createDiv({ cls: "budget-cat-text-col" });
      textCol.createDiv({ text: a.label, cls: "budget-cat-name" });
      textCol.createDiv({
        text: [
          a.provider || null,
          PF_TYPES[a.type],
          pfCadence(a) === "none" ? "no reminders" : `${PF_CADENCES[pfCadence(a)].toLowerCase()} statements`,
          a.account_hint ? `ends ${a.account_hint}` : null,
          this.countLabel(count, "statement")
        ]
          .filter(Boolean)
          .join(" · "),
        cls: "budget-cat-usage"
      });
      const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });
      const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
      edit.onclick = () => this.plugin.promptPortfolioAccount(a, () => this.display());
      const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
      del.onclick = () => {
        new ConfirmModal(this.app, {
          title: `Delete ${a.label}?`,
          body: [
            count
              ? `Its ${this.countLabel(count, "imported statement")} will be deleted with it, and drop out of the Portfolio total and chart.`
              : "It has no imported statements."
          ],
          confirmText: "Delete",
          onConfirm: async () => {
            await this.plugin.deletePortfolioAccount(a);
            this.display();
          }
        }).open();
      };
    });
  }

  // Recurring bills, and the category each one's charges land in.

  // Debts, which are configuration in exactly the sense accounts are — they were
  // reachable only from the dashboard, so half the plugin's setup lived in one
  // place and half in another.
  async renderDebtSettings(containerEl) {
    containerEl = this.section(containerEl, "debts", "Debts & plans", this.countLabel((await readJSON(this.app, FILES.revolvingDebts, [])).length + (await readJSON(this.app, FILES.installmentDebts, [])).length, "debt"));
    containerEl.createEl("p", {
      text:
        "Credit card terms, BNPL plans and loans. Balances are derived from the ledger rather than typed, so editing " +
        "here changes the terms \u2014 use Edit Balance on the Debts tab to re-anchor what is actually owed.",
      cls: "budget-muted"
    });

    const revolving = await readJSON(this.app, FILES.revolvingDebts, []);
    const installment = await readJSON(this.app, FILES.installmentDebts, []);
    const transactions = await readJSON(this.app, FILES.transactions, []);

    const add = new Setting(containerEl);
    add.addButton((btn) =>
      btn.setButtonText("Add credit card terms").onClick(() => this.plugin.promptAddCreditCardTerms())
    );
    add.addButton((btn) => btn.setButtonText("Add BNPL plan").onClick(() => this.plugin.promptAddBNPL()));
    add.addButton((btn) => btn.setButtonText("Add loan").onClick(() => this.plugin.promptLoan()));

    if (!revolving.length && !installment.length) {
      containerEl.createEl("p", { text: "Nothing tracked yet.", cls: "budget-muted" });
      return;
    }

    const list = containerEl.createDiv({ cls: "budget-settings-cats" });
    const row = (d, kind) => {
      const el = list.createDiv({ cls: "budget-cat-row" });
      const textCol = el.createDiv({ cls: "budget-cat-text-col" });
      const nameLine = textCol.createDiv({ cls: "budget-cat-name" });
      nameLine.createSpan({ text: debtLabel(d) });
      nameLine.createSpan({
        text: kind === "cc" ? "credit card" : kind === "loan" ? LOAN_TYPES[loanType(d)].label.toLowerCase() : "BNPL",
        cls: "budget-badge budget-badge-transfer"
      });
      if (d.payment_category) {
        nameLine.createSpan({ text: d.payment_category, cls: "budget-badge budget-badge-empty" });
      }
      const bal = debtBalance(d, kind === "cc" ? transactions : null);
      const bits = [`$${bal.toFixed(2)} owed`];
      if (kind === "cc") {
        if (d.apr) bits.push(`${d.apr}% APR`);
        if (d.min_payment_due) bits.push(`$${d.min_payment_due.toFixed(2)} minimum`);
        if (d.due_date) bits.push(`due ${d.due_date}`);
      } else if (kind === "loan") {
        if (d.apr) bits.push(`${d.apr}% APR`);
        bits.push(`$${(d.installment_amount || 0).toFixed(2)}/mo`);
        if (d.next_due_date) bits.push(`${(d.applied_payments || []).length ? "next" : "first payment"} ${d.next_due_date}`);
        if (d.simplefin_id) bits.push("balance via SimpleFIN");
      } else {
        bits.push(`${remainingInstallments(d)} \u00d7 $${(d.installment_amount || 0).toFixed(2)}`);
        if (d.next_due_date) bits.push(`next ${d.next_due_date}`);
      }
      textCol.createDiv({ text: bits.join(" \u00b7 "), cls: "budget-cat-usage" });

      const btnCol = el.createDiv({ cls: "budget-cat-btn-col" });
      if (kind === "loan") {
        btnCol.createEl("button", { text: "Edit", cls: "budget-btn" }).onclick = () => this.plugin.promptLoan(d);
        btnCol.createEl("button", { text: "Close", cls: "budget-btn" }).onclick = () => this.plugin.promptCloseLoan(d);
        return;
      }
      if (kind === "bnpl") {
        const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
        edit.onclick = () => this.plugin.promptEditBNPL(d);
      }
      const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
      del.onclick = () => {
        const applied = (d.applied_payments || []).length;
        new ConfirmModal(this.app, {
          title: `Delete \u201c${debtLabel(d)}\u201d?`,
          body: [
            applied
              ? `${applied} applied payment${applied === 1 ? "" : "s"} recorded against it will be removed too, so its payment history is lost.`
              : "No payments have been applied to it yet.",
            "Transactions themselves are not deleted \u2014 only the debt and its links."
          ],
          onConfirm: async () => {
            const file = kind === "cc" ? FILES.revolvingDebts : FILES.installmentDebts;
            const all = await readJSON(this.app, file, []);
            await writeJSON(this.app, file, all.filter((x) => debtKey(x) !== debtKey(d)));
            new Notice(`Deleted ${debtLabel(d)}.`);
            await this.plugin.refreshAfterDataChange();
            this.display();
          }
        }).open();
      };
    };
    revolving.forEach((d) => row(d, "cc"));
    installment.forEach((d) => row(d, isLoan(d) ? "loan" : "bnpl"));
  }

  // Savings goals were dashboard-only for the same reason. Contributions stay on
  // the dashboard, where they belong; the goals themselves are configuration.
  async renderGoalSettings(containerEl) {
    containerEl = this.section(containerEl, "goals", "Savings goals", this.countLabel((await readJSON(this.app, FILES.savingsGoals, [])).length, "goal"));
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const accounts = await readJSON(this.app, FILES.accounts, []);

    new Setting(containerEl)
      .addButton((btn) =>
        btn.setButtonText("New goal").onClick(() => {
          new SavingsGoalModal(this.app, async (goal) => {
            goal.id = genId("goal");
            goal.contributions = [];
            tidyGoalPlacement(goal);
            const list = await readJSON(this.app, FILES.savingsGoals, []);
            list.push(goal);
            await writeJSON(this.app, FILES.savingsGoals, list);
            new Notice(`Created goal: ${goal.name}`);
            await this.plugin.refreshAfterDataChange();
            this.display();
          }, null, goalPlacementChoices(accounts, goals)).open();
        })
      )
      .addButton((btn) =>
        btn
          .setButtonText("New capped fund")
          .setTooltip("A fund that follows a savings account's balance, up to a ceiling")
          .onClick(() => this.plugin.promptCappedFund(null, () => this.display()))
      )
      .addButton((btn) =>
        btn
          .setButtonText("New sinking fund")
          .setTooltip("A bill like rent, set aside a little each paycheck")
          .onClick(() => this.plugin.promptSinkingFund(null, null, () => this.display()))
      );

    if (!goals.length) {
      containerEl.createEl("p", { text: "No goals yet.", cls: "budget-muted" });
      return;
    }

    const list = containerEl.createDiv({ cls: "budget-settings-cats" });
    goals.forEach((g) => {
      if (isCappedFund(g)) {
        this.renderFundSettingsRow(list, g, accounts);
        return;
      }
      if (isSinkingFund(g)) {
        this.renderSinkingSettingsRow(list, g, accounts);
        return;
      }
      const p = goalProgress(g);
      const row = list.createDiv({ cls: "budget-cat-row" });
      const textCol = row.createDiv({ cls: "budget-cat-text-col" });
      const nameLine = textCol.createDiv({ cls: "budget-cat-name" });
      nameLine.createSpan({ text: g.name });
      if (p.complete) nameLine.createSpan({ text: "funded", cls: "budget-badge budget-badge-pinned" });
      const bits = [`$${p.saved.toFixed(2)} of $${p.target.toFixed(2)}`];
      if (g.target_date) bits.push(`by ${g.target_date}`);
      const unlinked = isCheckingGoal(g) ? 0 : (g.contributions || []).filter((c) => !c.linked_tx_id && c.amount > 0).length;
      if (isCheckingGoal(g)) bits.push("set aside in checking");
      if (unlinked) bits.push(`${unlinked} contribution${unlinked === 1 ? "" : "s"} awaiting a transfer`);
      textCol.createDiv({ text: bits.join(" \u00b7 "), cls: "budget-cat-usage" });

      const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });
      const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
      edit.onclick = () => {
        new SavingsGoalModal(
          this.app,
          async (patch) => {
            const all = await readJSON(this.app, FILES.savingsGoals, []);
            const i = all.findIndex((x) => x.id === g.id);
            if (i < 0) return;
            all[i] = tidyGoalPlacement(Object.assign({}, all[i], patch, { id: g.id, contributions: all[i].contributions || [] }));
            await writeJSON(this.app, FILES.savingsGoals, all);
            new Notice(`Updated ${patch.name}.`);
            await this.plugin.refreshAfterDataChange();
            this.display();
          },
          g,
          goalPlacementChoices(accounts, goals, g)
        ).open();
      };
      const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
      del.onclick = () => {
        const contribs = (g.contributions || []).length;
        new ConfirmModal(this.app, {
          title: `Delete \u201c${g.name}\u201d?`,
          body: [
            contribs
              ? `${contribs} contribution${contribs === 1 ? "" : "s"} recorded against it will be removed, and any still unmatched will stop being held back from free cash.`
              : "No contributions have been recorded against it.",
            "Transactions themselves are not deleted."
          ],
          onConfirm: async () => {
            const all = await readJSON(this.app, FILES.savingsGoals, []);
            await writeJSON(this.app, FILES.savingsGoals, all.filter((x) => x.id !== g.id));
            new Notice(`Deleted goal: ${g.name}`);
            await this.plugin.refreshAfterDataChange();
            this.display();
          }
        }).open();
      };
    });
  }

  // A capped fund in the settings list: what it follows and where it shows,
  // with Edit and Delete. Moving it is on the Overview, where you can see it.
  renderSinkingSettingsRow(list, g, accounts) {
    const row = list.createDiv({ cls: "budget-cat-row" });
    const textCol = row.createDiv({ cls: "budget-cat-text-col" });
    const nameLine = textCol.createDiv({ cls: "budget-cat-name" });
    nameLine.createSpan({ text: g.name });
    nameLine.createSpan({ text: "sinking fund", cls: "budget-badge budget-badge-pinned" });
    const acct = g.account_id ? (accounts || []).find((a) => a && a.id === g.account_id) : null;
    const bits = [`$${(g.target_amount || 0).toFixed(2)} · monthly on day ${g.due_day_of_month}`];
    if (g.account_id) bits.push(`follows ${acct ? accountLabel(acct) : g.account_id}`);
    textCol.createDiv({ text: bits.join(" · "), cls: "budget-cat-usage" });
    const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });
    btnCol.createEl("button", { text: "Edit", cls: "budget-btn" }).onclick = () => this.plugin.promptSinkingFund(g, null, () => this.display());
    btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" }).onclick = () => this.plugin.confirmDeleteSinkingFund(g);
  }

  renderFundSettingsRow(list, fund, accounts) {
    const p = fundProgress(fund, accounts);
    const row = list.createDiv({ cls: "budget-cat-row" });
    const textCol = row.createDiv({ cls: "budget-cat-text-col" });
    const nameLine = textCol.createDiv({ cls: "budget-cat-name" });
    nameLine.createSpan({ text: fund.name });
    nameLine.createSpan({ text: "capped fund", cls: "budget-badge budget-badge-fund" });
    if (p.complete) nameLine.createSpan({ text: "at cap", cls: "budget-badge budget-badge-pinned" });
    const bits = [
      p.known ? `$${p.saved.toFixed(2)} of a $${p.target.toFixed(2)} ceiling` : `$${p.target.toFixed(2)} ceiling`,
      p.account ? `follows ${accountLabel(p.account)}` : "its account is gone",
      `shown ${FUND_PLACEMENT_LABELS[fundPlacement(fund)].toLowerCase()}`
    ];
    textCol.createDiv({ text: bits.join(" \u00b7 "), cls: "budget-cat-usage" });

    const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });
    const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
    edit.onclick = () => this.plugin.promptCappedFund(fund, () => this.display());
    const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
    del.onclick = () => {
      new ConfirmModal(this.app, {
        title: `Delete \u201c${fund.name}\u201d?`,
        body: [
          "It stops showing on the Overview and stops asking for surplus.",
          p.account
            ? `${accountLabel(p.account)} stays in your accounts and keeps syncing, and its balance and transactions aren't touched.`
            : null
        ],
        onConfirm: async () => {
          await this.plugin.deleteCappedFund(fund);
          this.display();
        }
      }).open();
    };
  }

  async renderFixedExpenseSettings(containerEl) {
    const allCategoryNames = (await readJSON(this.app, FILES.categories, []))
      .map((c) => c && c.name)
      .filter(Boolean);

    containerEl = this.section(
      containerEl,
      "fixed",
      "Fixed expenses",
      this.countLabel((await readJSON(this.app, FILES.fixedExpenses, [])).length, "bill")
    );
    containerEl.createEl("p", {
      text: "Every recurring bill, whether or not it's due this period. Rent, insurance, subscriptions — edit or remove them here.",
      cls: "budget-muted"
    });

    const fixedList = await readJSON(this.app, FILES.fixedExpenses, []);
    const sinkingNow = sinkingFunds(await readJSON(this.app, FILES.savingsGoals, []));
    if (!fixedList.length) {
      containerEl.createEl("p", { text: "None yet — add one from the dashboard.", cls: "budget-muted" });
    } else {
      const fx = containerEl.createDiv({ cls: "budget-settings-cats" });
      fixedList
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .forEach((f) => {
          const row = fx.createDiv({ cls: "budget-cat-row" });
          const textCol = row.createDiv({ cls: "budget-cat-text-col" });
          const nameLine = textCol.createDiv({ cls: "budget-cat-name" });
          nameLine.createSpan({ text: f.name });
          if (f.payment_category) {
            nameLine.createSpan({
              text: f.payment_category + (f.payment_category_learned ? " (learned)" : ""),
              cls: "budget-badge budget-badge-transfer"
            });
          } else {
            nameLine.createSpan({ text: "no payment category", cls: "budget-badge budget-badge-empty" });
          }
          if (f.flagged_for_review) {
            nameLine.createSpan({ text: "review", cls: "budget-badge budget-badge-empty" });
          }
          const takenBy = f.id ? sinkingNow.find((s) => s.replaces_bill_id === f.id) : null;
          if (takenBy) {
            const tag = nameLine.createSpan({ text: "set aside", cls: "budget-badge budget-badge-keep" });
            tag.setAttr("title", `${takenBy.name} holds this back a share at a time`);
          }
          textCol.createDiv({
            text: isRollingExpense(f)
              ? `$${(f.amount || 0).toFixed(2)} · every ${f.interval_days} days · next ${f.next_due_date}`
              : `$${(f.amount || 0).toFixed(2)} · monthly on day ${f.due_day_of_month}` +
                (f.last_paid_date ? ` · last paid ${f.last_paid_date}` : ""),
            cls: "budget-cat-usage"
          });

          const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });
          if (!takenBy && f.id && f.due_day_of_month && !isRollingExpense(f)) {
            const setAside = btnCol.createEl("button", { text: "Set aside", cls: "budget-btn" });
            setAside.setAttr("title", "Hold it back a little each paycheck instead of all at once");
            setAside.onclick = () => this.plugin.promptSinkingFund(null, f, () => this.display());
          }
          const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
          edit.onclick = () => {
            new AddFixedExpenseModal(
              this.app,
              async (patch) => {
                const list = await readJSON(this.app, FILES.fixedExpenses, []);
                const i = list.findIndex((x) => (f.id ? x.id === f.id : x.name === f.name));
                if (i < 0) return;
                // A monthly expense edited into a rolling one (or back) must not
                // keep the other shape's fields, or both would look valid.
                const merged = Object.assign({}, list[i], patch);
                if (patch.interval_days) delete merged.due_day_of_month;
                else {
                  delete merged.interval_days;
                  delete merged.next_due_date;
                }
                list[i] = merged;
                await writeJSON(this.app, FILES.fixedExpenses, list);
                new Notice(`Updated ${patch.name}.`);
                this.plugin.refreshAfterDataChange();
                this.display();
              },
              f,
              allCategoryNames
            ).open();
          };

          const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
          del.onclick = () => {
            new ConfirmModal(this.app, {
              title: `Delete “${f.name}”?`,
              body: [
                `$${(f.amount || 0).toFixed(2)} will stop being counted as an obligation in every future period.`,
                "Past periods already calculated aren't changed."
              ],
              onConfirm: async () => {
                const list = await readJSON(this.app, FILES.fixedExpenses, []);
                const next = list.filter((x) => (f.id ? x.id !== f.id : x.name !== f.name));
                await writeJSON(this.app, FILES.fixedExpenses, next);
                new Notice(`Deleted ${f.name}.`);
                await this.plugin.refreshAfterDataChange();
                this.display();
              }
            }).open();
          };
        });
    }

  }

  // Category names, targets and funding classification.
  async renderCategorySettings(containerEl) {
    containerEl = this.section(containerEl, "categories", "Categories", this.countLabel((await readJSON(this.app, FILES.categories, [])).length, "category", "categories"));
    containerEl.createEl("p", {
      text: "How each category counts. Open Settings to rename it or change how it's treated.",
      cls: "budget-muted"
    });

    const allRules = await readJSON(this.app, FILES.rules, []);
    const allTxs = await readJSON(this.app, FILES.transactions, []);
    const catMeta = await readJSON(this.app, FILES.categories, []);
    const categories = collectCategories(allRules, allTxs, catMeta);

    // Which bills and debts name each category as where their charges land, so
    // a delete can say what it is about to disconnect.
    const payers = [].concat(
      (await readJSON(this.app, FILES.fixedExpenses, [])).map((e) => ({ name: e.name, cat: e.payment_category })),
      (await readJSON(this.app, FILES.installmentDebts, [])).map((d) => ({ name: debtLabel(d), cat: d.payment_category })),
      (await readJSON(this.app, FILES.revolvingDebts, [])).map((d) => ({ name: debtLabel(d), cat: d.payment_category })),
      sinkingFunds(await readJSON(this.app, FILES.savingsGoals, [])).map((g) => ({ name: g.name, cat: g.payment_category }))
    );
    const dependentsOf = (name) => payers.filter((p) => p.cat === name).map((p) => p.name);

    if (categories.length === 0) {
      containerEl.createEl("p", { text: "No categories yet \u2014 label a transaction to create one.", cls: "budget-muted" });
    } else {
      const catList = containerEl.createDiv({ cls: "budget-settings-cats" });
      const allNames = categories.map((c) => c.name);

      categories.forEach((c) => {
        const row = catList.createDiv({ cls: "budget-cat-row" });

        const textCol = row.createDiv({ cls: "budget-cat-text-col" });
        const nameLine = textCol.createDiv({ cls: "budget-cat-name" });
        nameLine.createSpan({ text: c.name });
        if (c.isTransfer) nameLine.createSpan({ text: "transfer", cls: "budget-badge budget-badge-transfer" });
        if (c.isScheduled) nameLine.createSpan({ text: "scheduled bill", cls: "budget-badge budget-badge-pinned" });
        if (c.isVariableNecessity) nameLine.createSpan({ text: "necessity", cls: "budget-badge budget-badge-pinned" });
        if (c.isNecessaryExpense) nameLine.createSpan({ text: "necessary expense", cls: "budget-badge budget-badge-pinned" });

        const bits = [];
        if (c.ruleCount) bits.push(`${c.ruleCount} rule${c.ruleCount === 1 ? "" : "s"}`);
        if (c.txCount) bits.push(`${c.txCount} txn${c.txCount === 1 ? "" : "s"}`);
        if (c.overrideCount) bits.push(`${c.overrideCount} override${c.overrideCount === 1 ? "" : "s"}`);
        textCol.createDiv({ text: bits.join(" \u00b7 ") || "unused", cls: "budget-cat-usage" });

        const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });

        const settingsBtn = btnCol.createEl("button", { text: "Settings", cls: "budget-btn" });
        settingsBtn.onclick = () => {
          new CategorySettingsModal(this.app, c, allNames, async ({ name, kind, minAmount }) => {
            let renamed = "";
            if (name !== c.name) {
              const { rulesUpdated, overridesUpdated, paymentCategoriesUpdated } = await renameCategory(this.app, c.name, name);
              renamed =
                ` Renamed \u2014 ${rulesUpdated} rule(s), ${overridesUpdated} override(s)` +
                (paymentCategoriesUpdated ? `, ${paymentCategoriesUpdated} bill/debt still pointing at it` : "") +
                " updated.";
            }
            await setCategoryKind(this.app, name, kind, minAmount);
            new Notice(`Saved \u201c${name}\u201d.${renamed}`);
            this.plugin.refreshDashboard();
            this.display();
          }).open();
        };

        const deleteBtn = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
        deleteBtn.setAttr("title", "Remove this category, moving or clearing everything that uses it");
        deleteBtn.onclick = () => {
          new DeleteCategoryModal(this.app, c, categories, dependentsOf(c.name), async (reassignTo) => {
            const { rulesChanged, txChanged, paymentCategoriesChanged } = await deleteCategory(
              this.app,
              c.name,
              reassignTo
            );
            const moved = [];
            if (rulesChanged) moved.push(`${rulesChanged} rule${rulesChanged === 1 ? "" : "s"}`);
            if (txChanged) moved.push(`${txChanged} transaction${txChanged === 1 ? "" : "s"}`);
            if (paymentCategoriesChanged) {
              moved.push(`${paymentCategoriesChanged} bill/debt${paymentCategoriesChanged === 1 ? "" : "s"}`);
            }
            new Notice(
              `Deleted “${c.name}”` +
                (moved.length
                  ? reassignTo
                    ? ` — ${moved.join(", ")} moved to ${reassignTo}.`
                    : ` — ${moved.join(", ")} cleared.`
                  : "."),
              9000
            );
            this.plugin.refreshDashboard();
            this.display();
          }).open();
        };
      });
    }

  }

  // Merchant patterns that assign categories on import.
  // Suggestions you've said no to, with a way to take it back.
  async renderDismissedSettings(containerEl) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const n = dismissedSuggestions(ledger).length;
    new Setting(containerEl)
      .setName("Dismissed suggestions")
      .setDesc(n ? `${n} you said no to.` : "None.")
      .addButton((b) => b.setButtonText("Review").onClick(() => this.plugin.openDismissed()));
  }

  async renderRuleSettings(containerEl) {
    containerEl = this.section(containerEl, "rules", "Category rules", this.countLabel((await readJSON(this.app, FILES.rules, [])).length, "rule"));
    containerEl.createEl("p", {
      text:
        "Each rule maps a merchant pattern to a category. Any transaction whose description contains " +
        "the pattern gets that category automatically. Editing a rule relabels matching transactions " +
        "retroactively, except ones you've overridden individually.",
      cls: "budget-muted"
    });

    const rules = await readJSON(this.app, FILES.rules, []);

    if (rules.length === 0) {
      containerEl.createEl("p", {
        text: "No rules yet \u2014 label a transaction from the dashboard to create one.",
        cls: "budget-muted"
      });
      return;
    }

    const search = containerEl.createEl("input", {
      type: "text",
      cls: "budget-settings-search",
      attr: { placeholder: `Filter ${rules.length} rules\u2026` }
    });

    const listEl = containerEl.createDiv({ cls: "budget-settings-rules" });

    const renderRules = (filter = "") => {
      listEl.empty();
      const needle = filter.trim().toLowerCase();
      const shown = rules
        .map((rule, i) => ({ rule, i }))
        .filter(
          ({ rule }) =>
            !needle ||
            rule.merchant_pattern.toLowerCase().includes(needle) ||
            rule.home_label.toLowerCase().includes(needle)
        );

      if (shown.length === 0) {
        listEl.createEl("p", { text: "No rules match that filter.", cls: "budget-muted" });
        return;
      }

      shown.forEach(({ rule, i }) => {
        const row = listEl.createDiv({ cls: "budget-rule-row" });
        const textCol = row.createDiv({ cls: "budget-rule-text-col" });
        const patternEl = textCol.createDiv({ text: rule.merchant_pattern, cls: "budget-rule-pattern" });
        patternEl.setAttr("title", rule.merchant_pattern);
        textCol.createDiv({ text: rule.home_label, cls: "budget-rule-label" });

        const btnCol = row.createDiv({ cls: "budget-rule-btn-col" });
        const editBtn = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
        editBtn.onclick = async () => {
          // Read fresh so the live match line reflects what's actually stored now.
          const [ruleTxs, ruleList] = await Promise.all([
            readJSON(this.app, FILES.transactions, []),
            readJSON(this.app, FILES.rules, [])
          ]);
          new EditRuleModal(this.app, rule, async ({ pattern, label, nickname }) => {
            if (!label || !pattern) return;
            const currentRules = await readJSON(this.app, FILES.rules, []);
            currentRules[i].merchant_pattern = pattern;
            currentRules[i].home_label = label;
            if (nickname) currentRules[i].display_name = nickname;
            else delete currentRules[i].display_name;
            await writeJSON(this.app, FILES.rules, currentRules);
            const txs = await readJSON(this.app, FILES.transactions, []);
            applyCategorization(txs, currentRules);
            await writeJSON(this.app, FILES.transactions, txs);
            new Notice(`Updated: "${pattern}" -> ${label}`);
            this.plugin.refreshDashboard();
            this.display();
          }, { transactions: ruleTxs, rules: ruleList, index: i }).open();
        };

        const delBtn = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
        delBtn.onclick = async () => {
          const currentRules = await readJSON(this.app, FILES.rules, []);
          currentRules.splice(i, 1);
          await writeJSON(this.app, FILES.rules, currentRules);
          const txs = await readJSON(this.app, FILES.transactions, []);
          applyCategorization(txs, currentRules);
          await writeJSON(this.app, FILES.transactions, txs);
          new Notice(`Deleted rule for ${rule.merchant_pattern}`);
          this.plugin.refreshDashboard();
          this.display();
        };
      });
    };

    search.oninput = (e) => renderRules(e.target.value);
    renderRules();
  }

}

class BudgetTrackerPlugin extends Plugin {
  // Opens the tour; closing it either way means it won't open by itself again.
  showTour() {
    new IntroTourModal(this.app, async () => {
      if (this.settings && !this.settings.tourSeen) {
        this.settings.tourSeen = true;
        await writeJSON(this.app, FILES.settings, this.settings);
      }
    }).open();
  }

  async onload() {
    await ensureDataDir(this.app);
    await ensureIds(this.app, FILES.fixedExpenses, "fixed");
    await ensureIds(this.app, FILES.installmentDebts, "bnpl");
    await ensureIds(this.app, FILES.revolvingDebts, "cc");
    await ensureFixedExpenseLinks(this.app);
    await ensureDebtAnchors(this.app);

    const idRepair = await dedupeTransactionIds(this.app);
    if (idRepair.repaired || idRepair.missing) {
      new Notice(
        `Budget Tracker: repaired ${idRepair.repaired} duplicate and ${idRepair.missing} missing transaction id(s). ` +
          "Older imports could generate colliding ids, which made Move affect the wrong row. " +
          "Spot-check any applied debt payments or matched savings contributions.",
        15000
      );
    }

    // Bank holds that never got collapsed into the charge that replaced them.
    // Left alone they orphan payment links, which shows up as the budget asking
    // to match a payment that was already applied.
    const holdRepair = await repairSettledHolds(this.app);
    if (holdRepair.merged || holdRepair.deduped) {
      const parts = [];
      if (holdRepair.merged) {
        parts.push(
          `merged ${holdRepair.merged} bank hold${holdRepair.merged === 1 ? "" : "s"} into the charge that replaced ` +
            (holdRepair.merged === 1 ? "it" : "them")
        );
      }
      if (holdRepair.relinked) {
        parts.push(`moved ${holdRepair.relinked} payment link${holdRepair.relinked === 1 ? "" : "s"} onto it`);
      }
      // Worth calling out on its own: this one changes a balance, because the
      // obligation was recorded as paid twice by the same transaction.
      if (holdRepair.deduped) {
        parts.push(
          `removed ${holdRepair.deduped} payment${holdRepair.deduped === 1 ? "" : "s"} that had been applied twice ` +
            "(the balance it was applied to will go up by that amount, which is the correct figure)"
        );
      }
      new Notice(`Budget Tracker: ${parts.join("; ")}.`, 15000);
    }

    await loadCategoryUsageOrder(this.app);

    // Read the raw file first: once DEFAULT_SETTINGS is merged in, manualBuffer
    // always looks present, so there's no way to tell whether the saved file
    // actually had it. The distinction matters — a user who deliberately set
    // manualBuffer must not have it clobbered by a legacy safetyBuffer.
    const savedSettings = await readJSON(this.app, FILES.settings, {});
    const hadManualBuffer = Object.prototype.hasOwnProperty.call(savedSettings, "manualBuffer");

    this.settings = Object.assign({}, DEFAULT_SETTINGS, savedSettings);

    let settingsMigrated = false;

    // safetyBuffer became manualBuffer in 1.2.0. Idempotent: once the legacy key
    // is gone this block never runs again.
    if (Object.prototype.hasOwnProperty.call(savedSettings, "safetyBuffer")) {
      if (!hadManualBuffer) {
        const legacy = Number(savedSettings.safetyBuffer);
        this.settings.manualBuffer = isNaN(legacy) ? DEFAULT_SETTINGS.manualBuffer : legacy;
      }
      delete this.settings.safetyBuffer;
      settingsMigrated = true;
    }

    // Savings Mode migration: carry legacy Relocation Mode settings over.
    if (this.settings.relocationMode !== undefined) {
      this.settings.savingsMode = !!this.settings.relocationMode;
      this.settings.savingsDeadline = this.settings.relocationDeadline || null;
      delete this.settings.relocationMode;
      delete this.settings.relocationDeadline;
      settingsMigrated = true;
    }

    // Savings Mode is called Savings Mode. The setting that let it be renamed
    // bought one string and cost a lookup at every site that displayed it, so
    // the stored value is cleared rather than left to linger in the file.
    if (this.settings.savingsLabel !== undefined) {
      delete this.settings.savingsLabel;
      settingsMigrated = true;
    }

    if (settingsMigrated) await writeJSON(this.app, FILES.settings, this.settings);

    // Only a brand-new install gets the tour on its own: anyone with a saved
    // settings file already knows their way around. Everyone can reopen it.
    const showTourFirst = !savedSettings.tourSeen && Object.keys(savedSettings).length === 0;

    this.registerView(VIEW_TYPE, (leaf) => new BudgetDashboardView(leaf, this));

    this.addSettingTab(new BudgetSettingTab(this.app, this));

    // A ```budget``` code block turns any note into a launcher. On mobile this
    // is the reliable entry point: the note can be bookmarked or starred, and
    // bookmarks DO appear in the mobile sidebar.
    this.registerMarkdownCodeBlockProcessor("budget", (source, el) => {
      this.renderLauncherBlock(el);
    });

    const pfAccounts = await this.ensurePortfolioAccounts();

    // Restore an in-flight pay period so the dashboard survives reloads.
    await this.loadActivePeriod();

    // Nudge once on load if last month's statements are missing. Derived purely
    // from stored snapshot coverage.
    const pfSnaps = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const pfDue = portfolioReminders(pfSnaps, pfAccounts);
    if (pfDue.length) {
      new Notice(
        pfDue
          .map(portfolioReminderText)
          .join("\n"),
        12000
      );
    }

    this.addRibbonIcon("wallet", "Open Budget Tracker", () => this.activateView());
    if (showTourFirst) {
      const ws = this.app.workspace;
      if (ws && typeof ws.onLayoutReady === "function") ws.onLayoutReady(() => this.showTour());
    }

    this.addCommand({
      id: "open-budget-dashboard",
      name: "Open dashboard",
      callback: () => this.activateView()
    });

    this.addCommand({ id: "set-up-files", name: "Set up data files and folders", callback: () => this.setupFiles() });
    this.addCommand({ id: "show-tour", name: "Show tour", callback: () => this.showTour() });
    this.addCommand({ id: "add-sinking-fund", name: "Add sinking fund", callback: () => this.promptSinkingFund() });
    this.addCommand({ id: "enter-paycheck", name: "Enter paycheck", callback: () => this.promptEnterPaycheck() });
    this.addCommand({ id: "add-account", name: "Add account", callback: () => this.promptAddAccount() });
    this.addCommand({ id: "add-revolving-debt", name: "Add credit card terms", callback: () => this.promptAddCreditCardTerms() });
    this.addCommand({ id: "add-bnpl-plan", name: "Add BNPL plan", callback: () => this.promptAddBNPL() });
    this.addCommand({ id: "add-loan", name: "Add loan (car, mortgage, student, personal)", callback: () => this.promptLoan() });
    this.addCommand({ id: "add-fixed-expense", name: "Add fixed expense", callback: () => this.promptAddFixedExpense() });
    this.addCommand({ id: "mark-fixed-expense-paid", name: "Mark fixed expense as paid", callback: () => this.promptMarkFixedPaid() });
    this.addCommand({ id: "manage-transfer-categories", name: "Manage transfer categories", callback: () => this.promptManageTransfers() });
    this.addCommand({ id: "import-bank-csv", name: "Import bank CSV", callback: () => this.promptImportCSV() });
    this.addCommand({ id: "open-budget-settings", name: "Open settings and rules", callback: () => this.openSettings() });
    this.addCommand({ id: "sync-simplefin", name: "Sync transactions (SimpleFIN)", callback: () => this.syncSimpleFIN() });
    this.addCommand({ id: "export-data", name: "Export\u2026", callback: () => this.promptExport() });
    this.addCommand({ id: "add-transaction", name: "Manual Add transaction", callback: () => this.promptAddTransaction() });
    this.addCommand({ id: "add-investment-balance", name: "Manual Add investment balance", callback: () => this.promptAddInvestmentBalance() });
    this.addCommand({ id: "export-transaction-notes", name: "Export transactions to notes", callback: () => this.exportTransactionNotes() });
    this.addCommand({ id: "export-financial-snapshot", name: "Export financial snapshot", callback: () => this.exportSnapshot() });
    this.addCommand({
      id: "import-portfolio-statement",
      name: "Import portfolio statement",
      callback: () => this.promptPortfolioImport()
    });
    this.addCommand({
      id: "update-balances",
      name: "Update account balances",
      callback: () => this.promptQuickBalance()
    });
    this.addCommand({
      id: "toggle-relocation-mode",
      name: "Toggle strategy: debt reduction or savings focus",
      callback: () => this.toggleRelocationMode()
    });
    this.addCommand({
      id: "open-budget-dashboard-sidebar",
      name: "Open in sidebar",
      callback: () => this.activateView("sidebar")
    });
    this.addCommand({
      id: "create-budget-dashboard-note",
      name: "Create bookmarkable note",
      callback: () => this.createDashboardNote()
    });
  }

  // Re-runs the budget math when a period is active, otherwise just repaints.
  // Every data-changing action funnels through here so the dashboard is never stale.
  async refreshAfterDataChange() {
    if (this.lastPaycheckInputs) await this.recalculate();
    else this.refreshDashboard();
  }

  // `focus` names a field for the settings tab to scroll to and select once it
  // has drawn — the tab renders asynchronously, so it picks this up itself.
  openSettings({ focus = null } = {}) {
    this.settingsFocus = focus;
    const setting = this.app.setting;
    if (setting && typeof setting.open === "function") {
      setting.open();
      if (typeof setting.openTabById === "function") setting.openTabById(this.manifest.id);
    } else {
      new Notice("Open Settings \u2192 Community plugins \u2192 Budget Tracker.");
    }
  }

  // ---------- SimpleFIN ----------

  // The access URL is a password to every linked bank account, so it never goes
  // in the vault. Obsidian's secret storage (1.11.4+) keeps it outside the vault
  // files, per device; older versions fall back to Obsidian's vault-scoped local
  // storage, which is also kept out of the vault files.
  getSimpleFINAccess() {
    const ss = this.app && this.app.secretStorage;
    if (ss && typeof ss.getSecret === "function") {
      try {
        const v = ss.getSecret(SIMPLEFIN_SECRET_ID);
        if (v) return String(v);
      } catch (e) {
        /* fall through */
      }
    }
    if (this.app && typeof this.app.loadLocalStorage === "function") {
      const v = this.app.loadLocalStorage(SIMPLEFIN_SECRET_ID);
      if (v) return String(v);
    }
    return null;
  }

  setSimpleFINAccess(value) {
    const ss = this.app && this.app.secretStorage;
    let stored = false;
    if (ss && typeof ss.setSecret === "function") {
      try {
        ss.setSecret(SIMPLEFIN_SECRET_ID, value || "");
        stored = true;
      } catch (e) {
        /* fall back below */
      }
    }
    if (this.app && typeof this.app.saveLocalStorage === "function") {
      // Only a fallback: once the keychain holds it, any older copy is cleared.
      this.app.saveLocalStorage(SIMPLEFIN_SECRET_ID, stored ? null : value || null);
      if (value) stored = true;
    }
    if (value && !stored) {
      throw new SimpleFINError("storage", "This version of Obsidian has nowhere safe to keep the connection. Update Obsidian and try again.");
    }
  }

  hasSimpleFINConnection() {
    return !!this.getSimpleFINAccess();
  }

  // Checked before a setup token is claimed: a token works once, so claiming
  // one with nowhere to keep the result would simply waste it.
  canStoreSimpleFINAccess() {
    const ss = this.app && this.app.secretStorage;
    return !!((ss && typeof ss.setSecret === "function") || (this.app && typeof this.app.saveLocalStorage === "function"));
  }

  // requestUrl, with each request logged against the daily allowance as it
  // goes out — not before, so input rejected without a request costs nothing.
  simplefinRequest() {
    return async (req) => {
      await this.logSimpleFINRequest();
      return requestUrl(req);
    };
  }

  // Sync state shows on every open dashboard, not just the first.
  refreshAllDashboards() {
    const leaves = this.app && this.app.workspace ? this.app.workspace.getLeavesOfType(VIEW_TYPE) : [];
    if (!leaves.length) return this.refreshDashboard();
    leaves.forEach((l) => l.view && typeof l.view.render === "function" && l.view.render());
  }

  // Every request counts against the Bridge's daily allowance, whether or not it
  // succeeds, so it's logged before it goes out.
  async simplefinAllowance() {
    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    const now = Date.now();
    const recent = (cache.requests || []).filter((t) => Number.isFinite(t) && now - t < 86400000);
    return { cache, recent, ok: recent.length < SIMPLEFIN_DAILY_LIMIT };
  }

  async logSimpleFINRequest() {
    const { cache, recent } = await this.simplefinAllowance();
    await writeJSON(this.app, FILES.simplefinAccounts, Object.assign({}, cache, { requests: recent.concat(Date.now()) }));
  }

  async rememberSimpleFINAccounts(accounts, extra = {}) {
    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    await writeJSON(
      this.app,
      FILES.simplefinAccounts,
      Object.assign({}, cache, extra, {
        fetched_at: new Date().toISOString(),
        accounts: accounts.map((a) => ({
          id: a.id,
          name: a.name,
          org: a.org,
          currency: a.currency,
          balance: a.balance,
          balance_date: a.balanceDate
        }))
      })
    );
  }

  // Claims the token if it is one, stores the connection, and asks once for
  // balances only — which both proves the connection works and lists the
  // accounts, so they can be linked before the first real sync.
  async connectSimpleFIN(input) {
    if (!this.canStoreSimpleFINAccess()) {
      throw new SimpleFINError("storage", "This version of Obsidian has nowhere safe to keep the connection. Update Obsidian and try again.");
    }
    // Connecting takes two requests: the claim, then the account list.
    const { recent } = await this.simplefinAllowance();
    if (recent.length + 2 > SIMPLEFIN_DAILY_LIMIT) {
      throw new SimpleFINError("quota", `SimpleFIN has been asked ${recent.length} times in the last 24 hours. Try again later.`);
    }
    const request = this.simplefinRequest();
    const access = await claimSimpleFINToken(input, { request });
    // Stored before anything else can fail: a setup token can't be claimed twice.
    this.setSimpleFINAccess(access);
    this.refreshDashboard();
    // From here on it IS connected, so a failure listing accounts is reported as
    // that rather than as a failed connection. Sync lists them again.
    try {
      const data = await fetchSimpleFINData(access, { balancesOnly: true, request });
      await this.rememberSimpleFINAccounts(data.accounts);
      return data;
    } catch (e) {
      if (!(e instanceof SimpleFINError)) console.error("Budget Tracker: SimpleFIN account list failed —", redactSimpleFIN(e && e.message));
      return { accounts: [], errors: [], ambiguous: [], warning: e instanceof SimpleFINError ? e.message : "Something unexpected went wrong." };
    }
  }

  // Forgets the connection on this device. Account links stay, so reconnecting
  // picks up where it left off.
  async disconnectSimpleFIN() {
    this.setSimpleFINAccess(null);
    this.refreshDashboard();
  }

  async syncSimpleFIN() {
    if (this.syncing) return null;
    const access = this.getSimpleFINAccess();
    if (!access) {
      this.openSettings({ focus: "simplefin" });
      return null;
    }
    const allowance = await this.simplefinAllowance();
    if (!allowance.ok) {
      new Notice(
        `SimpleFIN has been asked ${allowance.recent.length} times in the last 24 hours. It allows about 24 a day ` +
          "and turns access off for going well past that, so this one is being skipped. Try again later.",
        10000
      );
      return null;
    }

    this.syncing = true;
    this.refreshAllDashboards();
    let wrote = false;
    try {
      const today = todayLocal();
      const accounts = await readJSON(this.app, FILES.accounts, []);
      const linked = accounts.filter((a) => a.simplefin_id);
      // Loans follow a SimpleFIN account for its balance only; their payments
      // are seen from checking, where they leave.
      const loanLinks = (await readJSON(this.app, FILES.installmentDebts, [])).filter((d) => isLoan(d) && d.simplefin_id);
      const startDate = simplefinStartDate(linked, today);

      const data = await fetchSimpleFINData(access, {
        startDate,
        balancesOnly: linked.length === 0,
        request: this.simplefinRequest()
      });

      const byId = new Map(data.accounts.map((a) => [a.id, a]));
      const issues = [];
      const notes = [];
      // Connection problems are summed up in a line per bank; anything else
      // SimpleFIN reports goes in the details as it said it.
      const problems = simplefinConnectionProblems(
        data.errors,
        linked
          .map((local) => ({ local, sf: byId.get(local.simplefin_id) || null }))
          .concat(loanLinks.map((l) => ({ local: { id: l.id, institution: debtLabel(l) }, sf: byId.get(l.simplefin_id) || null }))),
        today
      );
      data.errors.filter((e) => !problems.explained.has(e)).forEach((e) => issues.push(`From your bank via SimpleFIN: ${e.message}`));
      // An error names an account, a whole bank connection, or nothing. Whatever
      // it covers may have come back incomplete, so those accounts don't count
      // as imported through today — the next sync reaches back over the gap.
      // Advice about the request itself covers nothing.
      const errorCovers = (sf) =>
        data.errors.some((e) =>
          !SIMPLEFIN_ADVISORY.test(e.message) && (e.accountId ? e.accountId === sf.id : e.connId ? e.connId === sf.connId : true)
        );

      let ledger = await readJSON(this.app, FILES.transactions, []);
      const totals = { added: 0, claimed: 0, settled: 0, duplicates: 0 };
      const balances = {};
      const asOf = {}; // each account's balance is as of its own date
      const balanceAt = {}; // …and moment, which is what orders it against a typed one
      const syncStartedAt = new Date().toISOString();
      const clean = [];

      for (const local of linked) {
        const label = local.institution || local.id;
        const sf = byId.get(local.simplefin_id);
        if (data.ambiguous.includes(local.simplefin_id)) {
          issues.push(`${label}: two SimpleFIN connections use the same account id, so this link can't be followed. Nothing was imported for it.`);
          continue;
        }
        if (!sf) {
          issues.push(`${label}: SimpleFIN didn't include this account. It may have been removed from your SimpleFIN connection.`);
          continue;
        }
        if (sf.currency !== "USD") {
          issues.push(`${label}: SimpleFIN reports it in ${sf.currency}, and this plugin budgets in dollars. Nothing was imported for it.`);
          continue;
        }
        const rows = simplefinToLocalTransactions(sf, local);
        if (rows.invalid) {
          issues.push(
            `${label}: ${rows.invalid} transaction${rows.invalid === 1 ? "" : "s"} from SimpleFIN had no usable id, date or amount and ${rows.invalid === 1 ? "wasn't" : "weren't"} imported.`
          );
        }
        const live = withoutDeletedTransactions(rows.transactions, await readJSON(this.app, FILES.deletedTransactions, []));
        const r = mergeSimpleFINTransactions(ledger, live.kept, startDate);
        r.duplicates += live.dropped;
        ledger = r.merged;
        totals.added += r.added;
        totals.claimed += r.claimed;
        totals.settled += r.settled;
        totals.duplicates += r.duplicates;
        issues.push(...r.issues.map((x) => `${label}: ${x}`));

        const bal = simplefinLocalBalance(local, sf);
        if (bal != null) {
          balances[local.id] = bal;
          if (sf.balanceDate) asOf[local.id] = sf.balanceDate;
          // Never later than now: a bank clock ahead of this one mustn't make its
          // figure outrank one typed a minute ago.
          if (sf.balanceAt) balanceAt[local.id] = sf.balanceAt < syncStartedAt ? sf.balanceAt : syncStartedAt;
        }
        // The import marker only moves for an account that came through cleanly,
        // the same rule the CSV importer follows.
        if (!r.issues.length && !rows.invalid && !errorCovers(sf)) clean.push(local.id);
      }

      const linkedIds = new Set(linked.map((a) => a.simplefin_id).concat(loanLinks.map((l) => l.simplefin_id)));
      const unlinked = data.accounts.filter((a) => !linkedIds.has(a.id));

      // Nothing is written until everything above has succeeded.
      let fundTransfers = 0;
      let goalTransfers = 0;
      // A balance typed after the moment SimpleFIN's figure is from is newer
      // than it, and stays: a bank that hasn't refreshed SimpleFIN in five days
      // mustn't put a five-day-old balance over one entered this morning.
      const keptTyped = [];
      Object.keys(balances).forEach((id) => {
        const local = accounts.find((a) => a && a.id === id);
        if (local && balanceAt[id] && local.balance_source && local.balance_source !== "simplefin" && local.balance_updated_at && local.balance_updated_at > balanceAt[id]) {
          keptTyped.push(local);
          delete balances[id];
          delete asOf[id];
        }
      });
      const loanUpdates = simplefinLoanUpdates(loanLinks, byId, syncStartedAt, { ambiguous: data.ambiguous || [] });
      loanUpdates.refused.forEach((x) => issues.push(`${debtLabel(x.loan)}: ${x.why}. Its balance wasn't changed.`));
      loanUpdates.missing.forEach((l) => issues.push(`${debtLabel(l)}: SimpleFIN didn't include its account. It may have been removed from your SimpleFIN connection.`));
      loanUpdates.kept.forEach((l) => keptTyped.push({ id: l.id, institution: debtLabel(l) }));
      const loansChanged = loanUpdates.updates.filter((u) => Math.abs(u.amount - u.was) >= 0.005).length;
      const balancesChanged = loansChanged + Object.keys(balances).filter((id) => {
        const local = accounts.find((a) => a && a.id === id);
        return !local || local.current_balance == null || Math.abs(round2(Number(local.current_balance)) - balances[id]) >= 0.005;
      }).length;
      if (linked.length) {
        const rules = await readJSON(this.app, FILES.rules, []);
        applyCategorization(ledger, rules);
        wrote = true;
        // After categorising, so it can tell an uncategorised half from one the
        // rules have already filed; before writing, so it lands in this write.
        fundTransfers = await this.pairFundTransfersIn(ledger);
        goalTransfers = await this.assignGoalTransfersIn(ledger);
        await writeJSON(this.app, FILES.transactions, ledger);
        await refreshCategoryUsageOrder(this.app, ledger);
        if (Object.keys(balances).length) await this.applyBalancePatch(balances, { asOf, at: balanceAt, source: "simplefin" });
        if (clean.length) {
          const list = await readJSON(this.app, FILES.accounts, []);
          list.forEach((a) => {
            if (clean.includes(a.id)) a.last_imported_through = today;
          });
          await writeJSON(this.app, FILES.accounts, list);
        }
      }
      if (loanUpdates.updates.length) {
        const plans = await readJSON(this.app, FILES.installmentDebts, []);
        loanUpdates.updates.forEach((u) => {
          const loan = plans.find((d) => d && d.id === u.id);
          if (loan) loan.balance_anchor = { amount: u.amount, date: u.date, at: u.at, source: "simplefin" };
        });
        await writeJSON(this.app, FILES.installmentDebts, plans);
        wrote = true;
        await this.snapshotDebt();
      }
      await this.rememberSimpleFINAccounts(data.accounts, {
        last_sync: { at: new Date().toISOString(), added: totals.added, claimed: totals.claimed }
      });

      const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
      let msg;
      if (!linked.length && !loanLinks.length) {
        msg = data.accounts.length
          ? `Found ${plural(data.accounts.length, "SimpleFIN account", "SimpleFIN accounts")}, none linked yet. Link them in Settings → Accounts (Edit → SimpleFIN account), then sync again.`
          : "SimpleFIN didn't report any accounts. Add a bank connection in SimpleFIN Bridge first.";
      } else {
        // Short on purpose: what came in, then only what needs you. Matched CSV
        // rows and filed transfers are housekeeping and go in the details.
        const head = [totals.added ? `Synced ${plural(totals.added, "new transaction", "new transactions")}` : "Synced \u2014 nothing new"];
        if (balancesChanged) head.push(plural(balancesChanged, "balance updated", "balances updated"));
        const lines = [head.join(" \u00b7 ") + "."];
        lines.push(...problems.lines);
        if (keptTyped.length) lines.push(`Kept your newer typed balance for ${keptTyped.map((a) => accountLabel(a)).join(", ")}.`);
        if (unlinked.length) lines.push(`${plural(unlinked.length, "SimpleFIN account isn't", "SimpleFIN accounts aren't")} linked yet.`);
        if (issues.length) lines.push(`${plural(issues.length, "other issue", "other issues")} \u2014 see details.`);
        msg = lines.join("\n");
        if (totals.claimed) notes.push(`Matched ${plural(totals.claimed, "transaction", "transactions")} you'd already imported from CSV instead of adding ${totals.claimed === 1 ? "it" : "them"} again.`);
        if (fundTransfers) notes.push(`Filed ${plural(fundTransfers, "transfer", "transfers")} with a capped fund's account as ${fundTransfers === 1 ? "a transfer" : "transfers"}, so ${fundTransfers === 1 ? "it isn't" : "they aren't"} counted as spending or income.`);
        if (goalTransfers) notes.push(`Added ${plural(goalTransfers, "savings transfer", "savings transfers")} to ${goalTransfers === 1 ? "its goal" : "their goals"}.`);
      }
      new Notice(msg, issues.length || problems.lines.length ? 12000 : 6000);
      if (totals.settled) notes.push(`${plural(totals.settled, "pending charge", "pending charges")} from earlier imports settled into ${totals.settled === 1 ? "its" : "their"} posted form.`);
      if (issues.length) {
        new ImportResultModal(this.app, {
          title: "Sync finished \u2014 needs a look",
          status: "review",
          message: msg,
          notes,
          issues,
          sourceRemoved: false
        }).open();
      }

      await this.refreshAfterDataChange();
      return { ...totals, unlinked: unlinked.length, issues };
    } catch (e) {
      // Past the first write, some of the sync is saved. Running it again is
      // safe — ids stop anything coming in twice, and balances are simply set
      // again — so that's what the message says to do.
      const message = wrote
        ? "It stopped partway through saving. Sync again to finish — nothing will be imported twice."
        : e instanceof SimpleFINError
        ? e.message
        : "Something unexpected went wrong. Nothing was changed.";
      console.error("Budget Tracker: SimpleFIN sync failed —", redactSimpleFIN(e && e.message ? e.message : e));
      new Notice(`SimpleFIN sync failed: ${message}`, 10000);
      if (wrote) await this.refreshAfterDataChange().catch(() => {});
      return { error: message };
    } finally {
      this.syncing = false;
      // A fund saved while this sync ran skipped filing old transfers so as not
      // to race this write. Now it can.
      if (this.fundRelabelPending) {
        this.fundRelabelPending = false;
        try {
          if (await this.relabelFundTransfers()) await this.refreshAfterDataChange();
        } catch (e) {
          console.error("Budget Tracker: filing capped-fund transfers after sync failed \u2014", e && e.message);
        }
      }
      this.refreshAllDashboards();
    }
  }

  async toggleRelocationMode() {
    this.settings.savingsMode = !this.settings.savingsMode;
    await writeJSON(this.app, FILES.settings, this.settings);
    const st = savingsStatus(this.settings);
    new Notice(
      this.settings.savingsMode
        ? `Savings Focus${st && st.days != null ? ` — ${st.days} days to deadline` : ""}. Extra debt payoff paused; surplus routed to savings goals.`
        : "Debt Reduction — surplus goes to principal beyond the minimums.",
      9000
    );
    await this.activateView();
    await this.refreshAfterDataChange();
  }

  // Builds the snapshot, copies the Markdown to the clipboard, and saves it with
  // a CSV copy to Budget/exports (one of each per day; a later export that day
  // replaces them). The files are the fallback when the clipboard can't be
  // written — some mobile builds refuse.
  // Settings → Setup, and the command. Creates whatever's missing, says what it
  // did, and refreshes anything open so it reads the new files.
  async setupFiles() {
    let r;
    try {
      r = await setupBudgetVault(this.app, this.settings);
    } catch (e) {
      console.error("Budget Tracker: setup failed", e);
      new Notice(`Couldn't finish setting up: ${e && e.message ? e.message : e}. Anything already created stays.`, 10000);
      return null;
    }
    const n = r.files.length;
    let msg = n || r.folders.length
      ? `Budget Tracker is set up: created ${n} file${n === 1 ? "" : "s"}` +
        (r.folders.length ? ` and ${r.folders.length} folder${r.folders.length === 1 ? "" : "s"}` : "") +
        (r.kept ? `. ${r.kept} existing file${r.kept === 1 ? " was" : "s were"} left as ${r.kept === 1 ? "it was" : "they were"}.` : ".")
      : "Everything's already in place. Nothing was changed.";
    if (r.starterCategories) msg += " Added a starter set of categories.";
    if (r.unreadable.length) msg += ` ${r.unreadable.length === 1 ? "One file can't" : `${r.unreadable.length} files can't`} be read and ${r.unreadable.length === 1 ? "was" : "were"} left alone: ${r.unreadable.join(", ")}.`;
    new Notice(msg, r.unreadable.length ? 15000 : 7000);
    if (n && typeof this.refreshAfterDataChange === "function") await this.refreshAfterDataChange();
    return r;
  }

  // Opens the export dialog: snapshot, everything, or one kind of data.
  promptExport() {
    new ExportModal(this.app, {
      snapshot: () => this.exportSnapshot(),
      full: () => this.exportEverything(),
      kind: (key) => this.exportKind(key)
    }).open();
  }

  // Saves files under Budget/exports, making any folders they need.
  async writeExportFiles(files) {
    const adapter = this.app.vault.adapter;
    const made = new Set();
    for (const f of files) {
      const parts = `${EXPORT_DIR}/${f.path}`.split("/").slice(0, -1);
      let dir = "";
      for (const p of parts) {
        dir = dir ? `${dir}/${p}` : p;
        if (made.has(dir)) continue;
        if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
        made.add(dir);
      }
      await adapter.write(`${EXPORT_DIR}/${f.path}`, f.content);
    }
  }

  async exportKind(kind) {
    if (kind === "transactions") return this.exportTransactionNotes();
    const label = (EXPORT_KINDS.find((k) => k.key === kind) || {}).label || kind;
    try {
      const data = await readExportData(this.app);
      const files = buildDataNotes(kind, data, { settings: this.settings || {} });
      await this.writeExportFiles(files);
      new Notice(`Exported ${label.toLowerCase()} to ${EXPORT_DIR}.`, 6000);
      return files;
    } catch (e) {
      console.error("Budget Tracker: export failed", e);
      new Notice("Couldn't export \u2014 see the console for details.");
      return null;
    }
  }

  // The snapshot, plus a note for every kind of data.
  async exportEverything() {
    try {
      const snap = await this.exportSnapshot({ copy: false });
      if (!snap || !snap.saved) throw new Error("snapshot not saved");
      const data = await readExportData(this.app);
      const files = buildFullExportNotes(data, { settings: this.settings || {} });
      await this.writeExportFiles(files);
      new Notice(`Full export saved to ${EXPORT_DIR}.`, 6000);
      return files;
    } catch (e) {
      console.error("Budget Tracker: full export failed", e);
      new Notice("Couldn't finish the full export \u2014 see the console for details.");
      return null;
    }
  }

  // Add a transaction by hand, for anyone who'd rather not link or import.
  async promptAddTransaction() {
    const accounts = (await readJSON(this.app, FILES.accounts, [])).filter((a) => a && a.id);
    if (!accounts.length) {
      new Notice("Add an account first.");
      return;
    }
    const rules = await readJSON(this.app, FILES.rules, []);
    const all = await readJSON(this.app, FILES.transactions, []);
    const meta = await readJSON(this.app, FILES.categories, []);
    const categories = sortCategoriesByUse(collectCategories(rules, all, meta).map((c) => c.name));
    new ManualTransactionModal(this.app, { accounts, categories, rules }, async (tx) => {
      const fresh = await readJSON(this.app, FILES.transactions, []);
      fresh.push(tx);
      await writeJSON(this.app, FILES.transactions, fresh);
      const acct = accounts.find((a) => a.id === tx.account_id);
      new Notice(`Added ${snapshotMoney(tx.amount)} to ${accountLabel(acct) || "your account"}.`);
      await this.refreshAfterDataChange();
    }).open();
  }

  // Type in what an investment account is worth, without a statement.
  async promptAddInvestmentBalance() {
    const accounts = await this.loadPortfolioAccounts();
    if (!accounts.length) {
      new Notice("Add an investment account first.");
      return;
    }
    new ManualBalanceModal(this.app, { accounts }, async (snapshot) => {
      const list = await readJSON(this.app, FILES.portfolioSnapshots, []);
      const place = pfPlaceSnapshot(list, snapshot);
      const save = async () => {
        const fresh = await readJSON(this.app, FILES.portfolioSnapshots, []);
        const again = pfPlaceSnapshot(fresh, snapshot);
        if (again.index >= 0) fresh[again.index] = snapshot;
        else fresh.push(snapshot);
        fresh.sort((a, b) => (a.statement_end < b.statement_end ? -1 : 1));
        await writeJSON(this.app, FILES.portfolioSnapshots, fresh);
        new Notice("Balance saved.");
        this.refreshDashboard();
      };
      if (place.status === "same") {
        new Notice("That balance is already saved.");
        return;
      }
      if (place.status === "replace") {
        const old = list[place.index];
        new ConfirmModal(this.app, {
          title: "Replace the saved balance?",
          body: `There's already one for ${snapshot.statement_end}: $${round2(old.ending_value).toFixed(2)} \u2192 $${round2(snapshot.ending_value).toFixed(2)}.`,
          confirmText: "Replace",
          onConfirm: save
        }).open();
        return;
      }
      await save();
    }).open();
  }

  // Writes the transaction notes into Budget/exports/Transactions.
  async exportTransactionNotes() {
    try {
      const transactions = await readJSON(this.app, FILES.transactions, []);
      const accounts = await readJSON(this.app, FILES.accounts, []);
      const files = buildTransactionNotes(transactions, accounts, { categoryMeta: await readJSON(this.app, FILES.categories, []) });
      const adapter = this.app.vault.adapter;
      for (const dir of [EXPORT_DIR.split("/")[0], EXPORT_DIR, TX_NOTES_DIR]) {
        if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      }
      for (const f of files) await adapter.write(`${TX_NOTES_DIR}/${f.name}.md`, f.content);
      const months = files.filter((f) => /^Transactions \d{4}-\d{2}$/.test(f.name)).length;
      new Notice(`Exported ${transactions.length} transaction${transactions.length === 1 ? "" : "s"} to ${TX_NOTES_DIR} (${months} month${months === 1 ? "" : "s"}).`, 6000);
      return { files, months };
    } catch (e) {
      console.error("Budget Tracker: transaction export failed", e);
      new Notice("Couldn't export the transactions \u2014 see the console for details.");
      return null;
    }
  }

  // `copy: false` is for a full export, which only saves.
  async exportSnapshot({ copy = true } = {}) {
    let built;
    try {
      built = await generateFinancialSnapshot(this.app, this.settings || {});
    } catch (e) {
      console.error("Budget Tracker: snapshot failed", e);
      new Notice("Couldn't build the financial snapshot — see the console for details.");
      return null;
    }
    const base = `${EXPORT_DIR}/Snapshot - ${built.snapshot.date}`;
    let saved = false;
    try {
      const adapter = this.app.vault.adapter;
      const root = EXPORT_DIR.split("/")[0];
      if (!(await adapter.exists(root))) await adapter.mkdir(root);
      if (!(await adapter.exists(EXPORT_DIR))) await adapter.mkdir(EXPORT_DIR);
      await adapter.write(`${base}.md`, built.markdown);
      await adapter.write(`${base}.csv`, built.csv);
      saved = true;
    } catch (e) {
      console.error("Budget Tracker: couldn't save the snapshot files", e);
    }
    let copied = false;
    try {
      const clip = copy && typeof navigator !== "undefined" && navigator.clipboard;
      if (clip && typeof clip.writeText === "function") {
        await clip.writeText(built.markdown);
        copied = true;
      }
    } catch (e) {
      copied = false;
    }
    if (!copy) return Object.assign({ copied: false, saved, path: saved ? base : null }, built);
    new Notice(
      copied
        ? `Financial snapshot copied to clipboard!${saved ? ` Saved to ${base}.md and .csv.` : ""}`
        : saved
          ? `Couldn't reach the clipboard — the snapshot is saved to ${base}.md (and .csv).`
          : "Couldn't copy or save the snapshot.",
      5000
    );
    return Object.assign({ copied, saved, path: saved ? base : null }, built);
  }

  async promptPortfolioImport() {
    new PortfolioImportModal(this.app, this, () => this.refreshDashboard()).open();
  }

  // Investment accounts are the user's own, kept in portfolio_accounts.json and
  // deliberately separate from FILES.accounts — they are never reconciled
  // against cash balances. A missing file is rebuilt from what existing
  // snapshots point at (a vault from before accounts were editable); an empty
  // one stays empty, because that's someone who deleted them all.
  async loadPortfolioAccounts() {
    const stored = await readJSON(this.app, FILES.portfolioAccounts, null);
    if (Array.isArray(stored)) return normalizePortfolioAccounts(stored);
    const snapshots = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const seeded = seedPortfolioAccounts(snapshots);
    await writeJSON(this.app, FILES.portfolioAccounts, seeded);
    return normalizePortfolioAccounts(seeded);
  }

  async ensurePortfolioAccounts() {
    return this.loadPortfolioAccounts();
  }

  // Adds or replaces one account, by id.
  async savePortfolioAccount(account) {
    const list = await this.loadPortfolioAccounts();
    const i = list.findIndex((a) => a.id === account.id);
    if (i >= 0) list[i] = account;
    else list.push(account);
    await writeJSON(this.app, FILES.portfolioAccounts, list);
    return account;
  }

  async promptPortfolioAccount(existing, onDone, prefill = null, onCancel = null) {
    const others = await this.loadPortfolioAccounts();
    const modal = new PortfolioAccountModal(this.app, { existing, prefill, others, onCancel }, async (account) => {
      // Checked again against the file: two forms open at once each checked a
      // list read before the other saved.
      const now = await this.loadPortfolioAccounts();
      const clash = now.find((o) => o.id !== account.id && o.label.toLowerCase() === account.label.toLowerCase());
      if (clash) {
        new Notice(`There's already an account called ${clash.label}. Nothing was saved.`);
        if (onCancel) onCancel();
        return;
      }
      await this.savePortfolioAccount(account);
      new Notice(`${existing ? "Updated" : "Added"} ${account.label}.`);
      if (onDone) await onDone(account);
      await this.refreshDashboard();
    });
    modal.open();
  }

  // Removing an account removes its statements with it — they'd otherwise sit
  // in the file belonging to nothing, and come back if an account were ever
  // given the same id.
  async deletePortfolioAccount(account) {
    const list = await this.loadPortfolioAccounts();
    await writeJSON(this.app, FILES.portfolioAccounts, list.filter((a) => a.id !== account.id));
    const snaps = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const kept = snaps.filter((s) => s.account_id !== account.id);
    if (kept.length !== snaps.length) await writeJSON(this.app, FILES.portfolioSnapshots, kept);
    new Notice(`Deleted ${account.label}${kept.length !== snaps.length ? ` and its ${snaps.length - kept.length} statement(s)` : ""}.`);
    await this.refreshDashboard();
  }

  async promptQuickBalance() {
    const accounts = await readJSON(this.app, FILES.accounts, []);
    new QuickBalanceModal(this.app, accounts, async (patch) => {
      await this.applyBalancePatch(patch);
      new Notice("Balances updated.");
      await this.refreshAfterDataChange();
    }).open();
  }

  // One path for "these accounts now have these balances", whether typed into
  // the quick editor or reported by a bank feed. A card balance is the same fact
  // the Debts tab reports, so the card is re-anchored rather than left with two
  // figures; checking drives the period's cash on hand, so that moves too.
  // `asOf` is one date for every account, or a map of account id to date.
  // `source` is "simplefin" for a sync and "manual" for anything typed; each
  // account written is stamped with it and the moment the figure is from (see
  // stampBalance), which is how the pay period knows its own copy of checking
  // is out of date. `at` is that moment — SimpleFIN's balance time, one per
  // account — and is now for anything typed. Stamping a sync's figures with
  // the time of the sync let a bank's five-day-old balance pass for newer than
  // one typed that morning.
  async applyBalancePatch(patch, { asOf = null, at = null, source = "manual" } = {}) {
    const list = await readJSON(this.app, FILES.accounts, []);
    const dateFor = (id) => (asOf && typeof asOf === "object" ? asOf[id] || null : asOf) || todayLocal();
    const now = new Date().toISOString();
    const stampFor = (id) => (at && typeof at === "object" ? at[id] || null : at) || now;
    list.forEach((a) => {
      if (patch[a.id] != null) {
        a.current_balance = patch[a.id];
        // When the figure is from. A capped fund shows it, because it claims to
        // be the account's live balance and a stale one should look stale.
        a.balance_as_of = dateFor(a.id);
        stampBalance(a, source, stampFor(a.id));
      }
    });
    await writeJSON(this.app, FILES.accounts, list);

    for (const a of list) {
      if (a.type === "credit_card" && patch[a.id] != null) {
        await reanchorCardBalance(this.app, a.id, patch[a.id], asOf && typeof asOf === "object" ? asOf[a.id] || null : asOf);
      }
    }

    // The period's cash on hand follows at once; recalculate would catch it up
    // anyway, but callers that don't recalculate still see the new figure.
    if (this.lastPaycheckInputs) adoptCashBalance(this.lastPaycheckInputs, list, await readJSON(this.app, FILES.transactions, []));
    return list;
  }


  // Takes a payment that needs matching straight to the modal that can record
  // it, with the transaction already in the list rather than leaving the user to
  // find it again.
  //
  // `obligation` is the Overview's suggestion and is usually ABSENT: it only
  // exists when one open obligation happens to match the amount to the cent. The
  // ordinary case is six BNPL plans that all take payments in the same category,
  // where the category cannot possibly decide which one was paid.
  //
  // So the rule is: go straight through when there is exactly one thing this
  // could be, and otherwise ASK. What it must never do is give up. An earlier
  // version bounced the user to the Debts tab with a notice whenever the answer
  // was ambiguous, which is the normal case, and is why the whole match window
  // looked non-functional.
  async startMatchFlow(tx, obligation, periodObligations = []) {
    const kind = (obligation && obligation.source) || (tx && tx.class) || null;
    const category = (tx && (tx.resolved_category || tx.category)) || "";
    const amountOf = Math.abs(Number(tx && tx.amount) || 0);

    if (kind === "subscription") {
      new Notice(
        "Subscriptions settle themselves once the charge posts — there's nothing to match.",
        7000
      );
      return;
    }

    // ---- a bill ----------------------------------------------------------
    if (kind === "fixed_expense") {
      const expenses = await readJSON(this.app, FILES.fixedExpenses, []);
      const dueDateOf = (e) => {
        const hit = (periodObligations || []).find(
          (o) => o && o.source === "fixed_expense" && o.ref === (e.id || e.name)
        );
        return (
          (hit && hit.dueDate) || (obligation && obligation.dueDate) || (tx && tx.date) || todayLocal()
        );
      };

      let expense = obligation ? expenses.find((e) => (e.id || e.name) === obligation.ref) : null;
      if (!expense) {
        const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const byCategory = expenses.filter(
          (e) => e && (e.payment_category === category || (category && norm(e.name) === norm(category)))
        );
        const options = byCategory.length ? byCategory : expenses;
        if (options.length === 1) expense = options[0];
        else if (options.length > 1) {
          new PickObligationModal(
            this.app,
            {
              tx,
              rules: await readJSON(this.app, FILES.rules, []),
              title: "Which bill did this pay?",
              options: options
                .map((e) => ({
                  source: "fixed_expense",
                  ref: e.id || e.name,
                  label: e.name,
                  sublabel: `due ${dueDateOf(e)}`,
                  amount: e.amount != null ? e.amount : null,
                  _expense: e
                }))
                .sort((a, b) => {
                  const da = a.amount == null ? Infinity : Math.abs(Math.abs(a.amount) - amountOf);
                  const db = b.amount == null ? Infinity : Math.abs(Math.abs(b.amount) - amountOf);
                  return da - db;
                })
            },
            async (opt) => {
              await this.openMarkPaidFor(opt._expense, dueDateOf(opt._expense), tx);
            }
          ).open();
          return;
        }
      }

      if (expense) {
        await this.openMarkPaidFor(expense, dueDateOf(expense), tx);
        return;
      }
      new Notice(
        "There's no bill set up for this yet — add it under Fixed expenses and it'll match from then on.",
        9000
      );
      return;
    }

    // ---- a debt ----------------------------------------------------------
    const revolving = await readJSON(this.app, FILES.revolvingDebts, []);
    const installment = await readJSON(this.app, FILES.installmentDebts, []);
    const allDebts = revolving.concat(installment);

    let debt = obligation ? allDebts.find((d) => debtKey(d) === obligation.ref) : null;
    if (!debt) {
      const byCategory = allDebts.filter(
        (d) => d && d.payment_category && d.payment_category === category
      );
      const options = byCategory.length ? byCategory : allDebts;
      if (options.length === 1) debt = options[0];
      else if (options.length > 1) {
        const dueOf = (d) => d.next_due_date || d.due_date || "";
        const owedOf = (d) => {
          const v = isRevolvingDebt(d) ? d.minimum_payment : d.installment_amount;
          return v != null ? v : null;
        };
        new PickObligationModal(
          this.app,
          {
            tx,
            rules: await readJSON(this.app, FILES.rules, []),
            title: "Which debt did this pay?",
            options: options
              .map((d) => ({
                source: "debt",
                ref: debtKey(d),
                label: debtLabel(d),
                sublabel: dueOf(d) ? `next due ${dueOf(d)}` : "",
                amount: owedOf(d),
                _debt: d
              }))
              .sort((a, b) => {
                const da = a.amount == null ? Infinity : Math.abs(Math.abs(a.amount) - amountOf);
                const db = b.amount == null ? Infinity : Math.abs(Math.abs(b.amount) - amountOf);
                if (Math.abs(da - db) > 0.005) return da - db;
                return (a.sublabel || "") < (b.sublabel || "") ? -1 : 1;
              })
          },
          async (opt) => {
            await this.openApplyPaymentFor(opt._debt, tx);
          }
        ).open();
        return;
      }
    }

    if (!debt) {
      new Notice("There are no debts set up to apply this to yet.", 7000);
      return;
    }
    await this.openApplyPaymentFor(debt, tx);
  }

  // Mark Paid, opened on one specific bill with the transaction already chosen.
  async openMarkPaidFor(expense, dueDateStr, tx) {
    if (!expense) return;
    const ref = expense.id || expense.name;
    const rules = await readJSON(this.app, FILES.rules, []);
    new MarkPaidModal(
      this.app,
      expense,
      dueDateStr || (tx && tx.date) || todayLocal(),
      async (paidForDate, picked) => {
        const all = await readJSON(this.app, FILES.fixedExpenses, []);
        const idx = all.findIndex((e) => (e.id || e.name) === ref);
        if (idx < 0) return;
        recordFixedPayment(all[idx], paidForDate, picked || tx);
        await writeJSON(this.app, FILES.fixedExpenses, all);
        new Notice(`"${expense.name}" marked paid.`);
        await this.recalculate();
      },
      this,
      rules
    ).open();
  }

  // Apply Payment for the debt with this key, read fresh from the files.
  // An applied payment can be changed after the fact: taken back, corrected, or
  // moved to another debt of the same kind. Cards are in one file, plans and
  // loans in another, so a move stays inside a single read and write.
  async changeAppliedPayment(kind, change) {
    const file = kind === "cc" ? FILES.revolvingDebts : FILES.installmentDebts;
    const list = await readJSON(this.app, file, []);
    const result = change(list);
    if (!result || !result.ok) return result || { ok: false };
    await writeJSON(this.app, file, list);
    await this.snapshotDebt();
    await this.refreshAfterDataChange();
    return result;
  }

  async unapplyPayment(key, kind, index) {
    const r = await this.changeAppliedPayment(kind, (list) => {
      const at = list.findIndex((d) => debtKey(d) === key);
      return at < 0 ? { ok: false, why: "missing" } : undoAppliedPayment(list[at], index, kind);
    });
    if (r.ok) new Notice(`Took the $${Math.abs(Number(r.entry.amount) || 0).toFixed(2)} payment off.` + (r.restoredDue ? ` Next due ${r.restoredDue}.` : ""), 7000);
    return r;
  }

  async movePayment(key, kind, index, toKey) {
    let toName = "";
    const r = await this.changeAppliedPayment(kind, (list) => {
      const from = list.find((d) => debtKey(d) === key);
      const to = list.find((d) => debtKey(d) === toKey);
      if (!from || !to) return { ok: false, why: "missing" };
      toName = debtLabel(to);
      return moveAppliedPayment(from, index, to, kind);
    });
    if (r.ok) new Notice(`Moved $${Math.abs(Number(r.entry.amount) || 0).toFixed(2)} to ${toName}.` + (r.advanced ? ` Next due ${r.advanced}.` : ""), 7000);
    else if (r.why === "already") new Notice(`${toName} already has that payment.`);
    else if (r.why === "kind") new Notice("A payment can only move to a debt of the same kind.");
    return r;
  }

  async editPayment(key, kind, index, changes) {
    const r = await this.changeAppliedPayment(kind, (list) => {
      const at = list.findIndex((d) => debtKey(d) === key);
      return at < 0 ? { ok: false, why: "missing" } : editAppliedPayment(list[at], index, changes, kind);
    });
    if (r.ok) new Notice(`Payment updated.` + (r.advanced ? ` Next due ${r.advanced}.` : ""), 7000);
    return r;
  }

  async openApplyPaymentForKey(key) {
    const revolving = await readJSON(this.app, FILES.revolvingDebts, []);
    const installment = await readJSON(this.app, FILES.installmentDebts, []);
    const debt = revolving.concat(installment).find((d) => d && debtKey(d) === key);
    if (debt) await this.openApplyPaymentFor(debt, null);
  }

  // Apply Payment, opened on one specific debt, with the transaction the user
  // came here to match guaranteed to be in the list even when it falls outside
  // the window the list normally uses.
  async openApplyPaymentFor(debt, tx) {
    if (!debt) return;
    const isCard = isRevolvingDebt(debt);
    const kind = isCard ? "cc" : "bnpl";
    const transactions = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const categoryMeta = await readJSON(this.app, FILES.categories, []);
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const fixedExpenses = await readJSON(this.app, FILES.fixedExpenses, []);
    const revolving = await readJSON(this.app, FILES.revolvingDebts, []);
    const installment = await readJSON(this.app, FILES.installmentDebts, []);
    const allDebts = revolving.concat(installment);

    // Built through completeOwnership so this list can't be weaker than the one
    // the Debts tab shows. Without rules and subscription keys, a kept
    // subscription charge isn't recognised as subscription money here, reads as
    // ordinary spending, and ordinary spending is the one class every obligation
    // accepts — so it turns up as a candidate for paying down a debt.
    const ownership = completeOwnership({
      fixedExpenses,
      installmentDebts: installment,
      revolvingDebts: revolving,
      goals,
      categoryMeta,
      rules,
      subscriptionKeys: await this.keptSubscriptionKeys(transactions, rules)
    });

    const candidates = candidatePayments(debt, transactions, allDebts, categoryMeta, ownership);
    if (tx && tx.id && !candidates.some((c) => c.id === tx.id)) {
      const full = transactions.find((t) => t && t.id === tx.id);
      if (full) candidates.unshift(full);
    }

    new ApplyPaymentModal(
      this.app,
      debt,
      candidates,
      async (picked, opts = {}) => {
        const file = isCard ? FILES.revolvingDebts : FILES.installmentDebts;
        const list = await readJSON(this.app, file, []);
        const idx = list.findIndex((d) => debtKey(d) === debtKey(debt));
        if (idx < 0) return;
        const advanced = applyPickedPayments(list[idx], picked, opts, kind);
        await writeJSON(this.app, file, list);
        const sum = picked.reduce((acc, p) => acc + Math.abs(p.amount), 0);
        new Notice(
          `Applied $${sum.toFixed(2)} to ${debtLabel(debt)}.` +
            (advanced ? ` Installment covered — next due ${advanced}.` : ""),
          9000
        );
        await this.snapshotDebt();
        await this.refreshAfterDataChange();
      },
      rules,
      categoryMeta,
      async () => {
        await this.refreshAfterDataChange();
      },
      transactions,
      ownership
    ).open();
  }

  async promptEnterPaycheck() {
    const txs = await readJSON(this.app, FILES.transactions, []);
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const checkingAcct = cashAccount(accounts);
    const today = todayLocal();
    const schedule = resolvePaySchedule(this.settings, txs);
    const cadence = schedule && PAY_CADENCES[schedule.cadence];
    const prefill = {
      detectedPaycheck: findLatestPaycheck(txs),
      checkingBalance: checkingAcct ? checkingAcct.current_balance : null,
      recentDeposits: paycheckDepositCandidates(txs, accounts, { schedule, todayStr: today }),
      rules,
      scheduledNextPayday: schedule ? nextPaydayFrom(schedule, today) : null,
      scheduleLabel: cadence ? `${payCadenceLabel(schedule)}${schedule.inferred ? ", detected from your paychecks" : ""}` : ""
    };

    new PaycheckModal(
      this.app,
      async ({ paycheckAmount, checkingBalance, alreadyDeposited, nextPaydayStr, deposit }) => {
        // Filed before anything reads the ledger: pay-schedule detection and
        // the income figures both go by Paycheck-labelled deposits.
        const ledger = (deposit && (await this.labelPaycheckDeposit(deposit))) || txs;
        // The period runs payday → payday, not entry-date → payday. Using the
        // day the paycheck happened to be entered orphans everything that
        // landed earlier in the period, including the paycheck itself.
        const sched = resolvePaySchedule(this.settings, ledger);
        const periodStartStr = (sched && currentPeriodStart(sched, todayLocal())) || todayLocal();
        // Grab the outgoing period before it's replaced — its unspent allowance
        // is the sweep candidate, and it's unreachable once this is overwritten.
        const closingPeriod = this.lastPaycheckInputs;
        // Left at the prefilled figure, it's still the account's balance, with
        // the account's own stamp; typed over, it's newer than that, until the
        // next sync or balance update is newer still.
        const kept = checkingAcct && checkingAcct.current_balance != null && round2(Number(checkingAcct.current_balance)) === round2(Number(checkingBalance));
        this.lastPaycheckInputs = {
          paycheckAmount,
          checkingBalance,
          alreadyDeposited,
          nextPaydayStr,
          periodStartStr,
          enteredOn: todayLocal(),
          checkingAccountId: checkingAcct ? checkingAcct.id : null,
          checkingBalanceAt: kept && checkingAcct.balance_updated_at ? checkingAcct.balance_updated_at : new Date().toISOString(),
          checkingBalanceSource: kept ? checkingAcct.balance_source || null : "paycheck"
        };

        // A period's paycheck entered again replaces its line, not adds a copy.
        const history = recordPaycheckEntry(await readJSON(this.app, FILES.paycheckHistory, []), { date: periodStartStr, amount: paycheckAmount, alreadyDeposited, nextPaydayStr });
        await writeJSON(this.app, FILES.paycheckHistory, history);

        await this.activateView();
        const result = await this.recalculate();
        if (result) new Notice(`Free cash this period: $${result.freeCash.toFixed(2)}`);
        await this.offerBufferSweep(closingPeriod, periodStartStr);
      },
      prefill
    ).open();
  }

  // The deposit picked in Enter Paycheck is the paycheck, so it's filed as one —
  // for that transaction only, the same as labelling it by hand. Returns the
  // updated ledger, or null if nothing changed.
  async labelPaycheckDeposit(tx) {
    const all = await readJSON(this.app, FILES.transactions, []);
    const idx = findTxIndex(all, tx);
    if (idx < 0) {
      new Notice("Couldn't find that deposit any more, so it wasn't labelled. The paycheck was still entered.", 8000);
      return null;
    }
    if (all[idx].resolved_category === "Paycheck") return null;
    all[idx].override_label = "Paycheck";
    applyCategorization(all, await readJSON(this.app, FILES.rules, []));
    await writeJSON(this.app, FILES.transactions, all);
    new Notice(`Filed the $${all[idx].amount.toFixed(2)} deposit on ${all[idx].date} as Paycheck.`);
    return all;
  }

  // Works out what the just-closed period actually had left of its spending
  // allowance. Recomputed from that period's own boundaries rather than read off
  // the last dashboard result, so transactions that imported after the dashboard
  // was last open are included.
  async closingBufferState(inputs) {
    if (!inputs) return null;
    const periodStart = inputs.periodStartStr || inputs.todayStr;
    const periodEnd = inputs.nextPaydayStr;
    const allocation = inputs.bufferAllocation;
    if (!periodStart || !periodEnd) return null;
    // No snapshot means the period ran entirely before this feature existed.
    // Inventing an allowance retroactively would be guesswork, so it's skipped.
    if (!allocation || typeof allocation.amount !== "number" || !isFinite(allocation.amount)) return null;

    const transactions = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const reviews = await readJSON(this.app, FILES.subscriptionReviews, []);
    const auditRows = buildSubscriptionAudit(transactions, reviews, rules);
    const goalsNow = await readJSON(this.app, FILES.savingsGoals, []);

    const spending = classifyBufferSpending({
      transactions,
      outsideAllowance: fundAccountIds(goalsNow),
      periodStartStr: periodStart,
      nextPaydayStr: periodEnd,
      categoryMeta: await readJSON(this.app, FILES.categories, []),
      fixedExpenses: await readJSON(this.app, FILES.fixedExpenses, []),
      installmentDebts: await readJSON(this.app, FILES.installmentDebts, []),
      revolvingDebts: await readJSON(this.app, FILES.revolvingDebts, []),
      subscriptionKeys: auditRows.filter((s) => s.status === "keep").map((s) => s.key),
      rules,
      goals: await readJSON(this.app, FILES.savingsGoals, [])
    });

    const allocated = round2(allocation.amount);
    const spent = spending.spent;
    return {
      periodStart,
      periodEnd,
      allocated,
      spent,
      remaining: round2(Math.max(0, allocated - spent)),
      overrun: round2(Math.max(0, spent - allocated))
    };
  }

  // How many paychecks each dated goal has left before its deadline. Shared by
  // recalculate and the sweep so both pace goals identically.
  async goalPaychecksMap(goals, fromDateStr, transactions) {
    const schedule = resolvePaySchedule(this.settings, transactions || []);
    const out = {};
    // Only a goal's own date paces it; the global deadline is a countdown, and a
    // capped fund has no date at all.
    regularGoals(goals).forEach((g) => {
      const target = g.target_date;
      if (!target) return;
      const list = paydaysBetween(schedule, fromDateStr, target);
      if (list) out[g.id] = list.length;
    });
    return out;
  }

  // ---------- capped funds ----------

  // Pairs and files transfers with capped funds' accounts, in a ledger that is
  // about to be written. The caller writes it; this only changes it. Returns how
  // many transfers were filed.
  async pairFundTransfersIn(ledger) {
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    if (!cappedFunds(goals).length) return 0;
    const categories = await readJSON(this.app, FILES.categories, []);
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const debts = (await readJSON(this.app, FILES.revolvingDebts, [])).concat(await readJSON(this.app, FILES.installmentDebts, []));
    const debtCategories = debts.map((d) => d && d.payment_category).filter(Boolean);
    const pairs = pairFundTransfers(ledger, goals, categories, { accounts, debtCategories });
    if (!pairs.length) return 0;
    // The category has to count as a transfer before anything is filed under
    // it. Done first, so a write that fails after it leaves an unused transfer
    // category rather than transfers filed under one that counts as spending.
    const cat = fundTransferCategory(categories);
    if (cat.create && pairs.some((p) => p.category === cat.name)) await setCategoryTransfer(this.app, cat.name, true);
    return applyFundTransferPairs(ledger, pairs);
  }

  // ---------- transfers between your own accounts ----------

  // Confirms suggested pairs ([{ outId, inId }]): both halves filed as a
  // transfer and paired. Returns how many.
  async confirmTransfers(pairs) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const revolvingDebts = await readJSON(this.app, FILES.revolvingDebts, []);
    const categoryMeta = await readJSON(this.app, FILES.categories, []);
    const byId = new Map(ledger.filter((t) => t && t.id).map((t) => [t.id, t]));
    const created = new Set();
    let n = 0;
    for (const { outId, inId } of pairs || []) {
      const rows = [byId.get(outId), byId.get(inId)];
      if (rows.some((t) => !t)) continue;
      const cat = transferCategoryFor(rows, { accounts, revolvingDebts, categoryMeta });
      if (cat.create && !created.has(cat.name)) {
        // The category counts as a transfer before anything is filed under it.
        await setCategoryTransfer(this.app, cat.name, true);
        categoryMeta.push({ name: cat.name, is_transfer: true });
        created.add(cat.name);
      }
      if (confirmTransferPair(ledger, outId, inId, cat.name)) n++;
    }
    if (n) await writeJSON(this.app, FILES.transactions, ledger);
    return n;
  }

  // Merges a typed-in transaction into the bank's row for the same purchase,
  // and points anything that was linked to the typed one at the bank's.
  async mergeManualDuplicate(manualId, bankId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const result = mergeManualIntoBank(ledger, manualId, bankId);
    if (!result.ok) return false;
    const files = [
      [FILES.installmentDebts, "applied_payments"],
      [FILES.revolvingDebts, "applied_payments"],
      [FILES.fixedExpenses, "linked_payments"],
      [FILES.savingsGoals, "contributions"],
      [FILES.savingsGoals, "linked_payments"]
    ];
    for (const [file, field] of files) {
      const records = await readJSON(this.app, file, []);
      const r = applyTransactionRelinks(records, result.relink, field);
      if (r.moved || r.deduped) await writeJSON(this.app, file, records);
    }
    await writeJSON(this.app, FILES.transactions, result.transactions);
    return true;
  }

  // "Not the same": these two are never suggested together again.
  async dismissManualDuplicate(manualId, bankId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const a = ledger.find((t) => t && t.id === manualId);
    const b = ledger.find((t) => t && t.id === bankId);
    if (!a || !b) return false;
    a.not_duplicate_with = [...new Set((a.not_duplicate_with || []).concat(b.id))];
    b.not_duplicate_with = [...new Set((b.not_duplicate_with || []).concat(a.id))];
    await writeJSON(this.app, FILES.transactions, ledger);
    return true;
  }

  // "Not a transfer": these two are never suggested together again.
  async dismissTransferPair(outId, inId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const o = ledger.find((t) => t && t.id === outId);
    const i = ledger.find((t) => t && t.id === inId);
    if (!o || !i) return false;
    o.not_transfer_with = [...new Set((o.not_transfer_with || []).concat(i.id))];
    i.not_transfer_with = [...new Set((i.not_transfer_with || []).concat(o.id))];
    await writeJSON(this.app, FILES.transactions, ledger);
    return true;
  }

  // One row you say is a transfer, from the label window. Its other half may
  // not be in the plugin at all (an account that doesn't sync), so it's filed
  // and kept off the list on its own; if a matching half is here or turns up,
  // the pair is suggested for you to confirm like any other.
  async markTransfer(txId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const t = ledger.find((x) => x && x.id === txId);
    if (!t) return null;
    const cat = transferCategoryFor([t], {
      accounts: await readJSON(this.app, FILES.accounts, []),
      revolvingDebts: await readJSON(this.app, FILES.revolvingDebts, []),
      categoryMeta: await readJSON(this.app, FILES.categories, [])
    });
    if (cat.create) await setCategoryTransfer(this.app, cat.name, true);
    fileAsTransfer(t, cat.name);
    t.transfer_single = true;
    await writeJSON(this.app, FILES.transactions, ledger);
    return cat.name;
  }

  // "Not a transfer" on a confirmed one: back on the list as it was.
  async undoTransferRow(txId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const rows = undoTransfer(ledger, txId);
    if (!rows.length) return 0;
    applyCategorization(ledger, await readJSON(this.app, FILES.rules, []));
    await writeJSON(this.app, FILES.transactions, ledger);
    return rows.length;
  }

  // ---------- goals linked to a savings account ----------

  // Puts the transfers the rules settle (goalTransferQueue's `auto`) on their
  // goals, in a ledger that is about to be written; the caller writes it. The
  // goals are written here, first: a contribution linked to a row that then
  // fails to save is found again by id at the next import, while a row filed
  // without its contribution would just look handled. Returns how many.
  async assignGoalTransfersIn(ledger) {
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    if (!accountGoals(goals).length) return 0;
    const { auto } = goalTransferQueue(ledger, goals);
    if (!auto.length) return 0;
    const categories = await readJSON(this.app, FILES.categories, []);
    const cat = fundTransferCategory(categories);
    let n = 0;
    auto.forEach((a) => {
      if (assignGoalTransfer(goals, a.tx, a.goalId, a.contributionId)) {
        fileGoalTransferRow(a.tx, cat.name);
        n++;
      }
    });
    if (!n) return 0;
    if (cat.create) await setCategoryTransfer(this.app, cat.name, true);
    await writeJSON(this.app, FILES.savingsGoals, goals);
    return n;
  }

  // The same over the whole ledger — when a goal is linked to an account, or
  // starts counting from an earlier date, so transfers already imported count.
  async assignGoalTransfersNow() {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const n = await this.assignGoalTransfersIn(ledger);
    if (n) await writeJSON(this.app, FILES.transactions, ledger);
    return n;
  }

  // Your answer for one transfer: a goal's id, or null for "not for a goal".
  async answerGoalTransfer(txId, goalId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const tx = ledger.find((t) => t && t.id === txId);
    if (!tx) return null;
    if (!goalId) {
      tx.goal_skip = true;
      delete tx.goal_review;
      await writeJSON(this.app, FILES.transactions, ledger);
      return { skipped: true };
    }
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const done = assignGoalTransfer(goals, tx, goalId);
    if (!done) return null;
    const categories = await readJSON(this.app, FILES.categories, []);
    const cat = fundTransferCategory(categories);
    if (cat.create) await setCategoryTransfer(this.app, cat.name, true);
    await writeJSON(this.app, FILES.savingsGoals, goals);
    fileGoalTransferRow(tx, cat.name);
    await writeJSON(this.app, FILES.transactions, ledger);
    return done;
  }

  // Undoing an assignment puts the row back in front of you, flagged so the
  // next sync asks rather than quietly assigning it again. `skip` instead marks
  // rows as not for any goal (a deleted goal's transfers). Rows outside the
  // goal-linked accounts are left alone.
  async releaseGoalTransfers(txIds, { skip = false } = {}) {
    const ids = new Set((txIds || []).filter(Boolean));
    if (!ids.size) return 0;
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const accountIds = new Set(accountGoals(goals).map((g) => g.account_id));
    const ledger = await readJSON(this.app, FILES.transactions, []);
    let n = 0;
    ledger.forEach((t) => {
      if (!t || !ids.has(t.id) || !accountIds.has(t.account_id)) return;
      if (skip) {
        t.goal_skip = true;
        delete t.goal_review;
      } else {
        t.goal_review = true;
        delete t.goal_skip;
      }
      n++;
    });
    if (n) await writeJSON(this.app, FILES.transactions, ledger);
    return n;
  }

  // The same, over the whole ledger as it stands — for when a fund is created
  // or pointed at another account, and transfers already imported should be
  // filed without waiting for the next import.
  async relabelFundTransfers() {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const n = await this.pairFundTransfersIn(ledger);
    if (n) await writeJSON(this.app, FILES.transactions, ledger);
    return n;
  }

  // What a capped fund can be bound to. Its balance has to follow the account,
  // so only accounts that sync through SimpleFIN qualify, plus SimpleFIN
  // accounts not yet added here (choosing one adds it). Checking and cards are
  // left out: checking is the cash the budget already counts, and a card
  // balance is debt, not savings.
  async fundAccountChoices(fund = null) {
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    const connected = this.hasSimpleFINConnection();
    const takenBy = new Map(
      cappedFunds(goals)
        .filter((f) => !fund || f.id !== fund.id)
        .map((f) => [f.account_id, f.name])
    );
    const money = (v) => (v != null && Number.isFinite(Number(v)) ? ` \u00b7 $${formatMoneyInput(Number(v))}` : "");
    const choices = [];
    const linked = new Set();
    const unlinkedLocal = [];
    accounts.forEach((a) => {
      if (a.simplefin_id) linked.add(a.simplefin_id);
      const current = !!fund && fund.account_id === a.id;
      const spendable = a.type === "checking" || a.type === "credit_card";
      if (!spendable && !a.simplefin_id && !current) unlinkedLocal.push(accountLabel(a));
      if (!current && (spendable || !a.simplefin_id)) return;
      const taken = takenBy.get(a.id) || null;
      choices.push({
        value: `local:${a.id}`,
        label:
          `${accountLabel(a)}${money(a.current_balance)}` +
          (a.simplefin_id ? "" : " (doesn't sync)") +
          (taken ? ` (used by ${taken})` : ""),
        takenBy: taken
      });
    });
    // Adding a SimpleFIN account here is only offered when nothing already in
    // your accounts could be the same one. A savings account kept by CSV and
    // not linked yet may well be it, and adding it again would import its whole
    // history a second time under a new name. Linking it (Settings → Accounts)
    // is the path that recognises what's already imported.
    if (connected && !unlinkedLocal.length) {
      (cache.accounts || []).forEach((sf) => {
        if (!sf || !sf.id || linked.has(sf.id)) return;
        if (sf.currency && sf.currency !== "USD") return;
        // A savings account below zero is almost certainly a card reported the
        // usual way; it can't back a fund.
        if (sf.balance != null && Number(sf.balance) < 0) return;
        choices.push({ value: `sf:${sf.id}`, label: `${simplefinAccountLabel(sf)} \u2014 adds it to your accounts`, simplefin: sf });
      });
    }
    // An edit whose account was deleted still has to show something selected.
    if (fund && fund.account_id && !choices.some((c) => c.value === `local:${fund.account_id}`)) {
      choices.unshift({ value: `local:${fund.account_id}`, label: `${fund.account_id} (no longer in your accounts)`, missing: true });
    }
    return { choices, connected, unlinkedLocal: connected ? unlinkedLocal : [] };
  }


  async promptCappedFund(existing = null, onDone = null) {
    const { choices, connected, unlinkedLocal } = await this.fundAccountChoices(existing);
    new CappedFundModal(
      this.app,
      {
        existing,
        choices,
        connected,
        unlinkedLocal,
        openBankSync: () => this.openSettings({ focus: "simplefin" })
      },
      async (data) => {
        const saved = await this.saveCappedFund(existing, data, choices);
        if (saved && onDone) await onDone(saved);
      }
    ).open();
  }

  // Creates or updates a capped fund. Choosing a SimpleFIN account that isn't
  // in the plugin yet adds it as a savings account first, linked to that feed.
  async saveCappedFund(existing, data, choices = []) {
    const choice = String(data.choice || "");
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const accounts = await readJSON(this.app, FILES.accounts, []);
    let accountId = null;
    let added = null;
    if (choice.startsWith("local:")) {
      accountId = choice.slice("local:".length);
    } else if (choice.startsWith("sf:")) {
      const sfId = choice.slice("sf:".length);
      const offered = choices.find((c) => c.value === choice);
      const sf = offered && offered.simplefin;
      // Linked meanwhile (another device, another modal): use that account
      // rather than linking the same feed twice, which imports everything twice.
      const already = accounts.find((a) => a.simplefin_id === sfId);
      if (already) {
        accountId = already.id;
      } else {
        if (!sf) {
          new Notice("That SimpleFIN account isn't in the last report any more. Sync, then try again.");
          return null;
        }
        // A fresh id: not another account's, not one a fund still points at,
        // and not one old transactions still carry — the new account would
        // quietly inherit either.
        const inUse = new Set(accounts.map((a) => a.id));
        goals.forEach((g) => g && g.account_id && inUse.add(g.account_id));
        (await readJSON(this.app, FILES.transactions, [])).forEach((t) => t && t.account_id && inUse.add(t.account_id));
        const base = String(sf.name || "Savings").trim() || "Savings";
        let id = base;
        for (let n = 2; inUse.has(id); n++) id = `${base} ${n}`;
        added = {
          id,
          type: "savings",
          institution: sf.org ? `${sf.org} \u2014 ${base}` : base,
          current_balance: sf.balance != null && Number.isFinite(Number(sf.balance)) ? round2(Number(sf.balance)) : null,
          csv_source: "mainbank",
          invert_positive_charges: false,
          simplefin_id: sfId,
          last_imported_through: null
        };
        // Dated only when SimpleFIN dated it. An undated balance asks for
        // nothing until the first sync dates it.
        if (added.current_balance != null && sf.balance_date) added.balance_as_of = sf.balance_date;
        if (added.current_balance != null) stampBalance(added, "simplefin");
        accountId = id;
      }
    }
    if (!accountId) {
      new Notice("Choose the account this fund follows.");
      return null;
    }

    // Checked before anything is written, so a refusal leaves nothing behind.
    const clash = cappedFunds(goals).find((f) => f.account_id === accountId && (!existing || f.id !== existing.id));
    if (clash) {
      // Two funds on one account would each count the same dollars.
      new Notice(`${clash.name} already follows that account. One account can back one fund.`);
      return null;
    }
    const i = existing ? goals.findIndex((g) => g.id === existing.id) : -1;
    if (existing && i < 0) {
      new Notice(`Couldn't find ${existing.name} any more, so nothing was saved.`);
      return null;
    }

    if (added) {
      accounts.push(added);
      await writeJSON(this.app, FILES.accounts, accounts);
    }
    const fields = {
      name: data.name,
      target_amount: data.target_amount,
      account_id: accountId,
      placement: FUND_PLACEMENTS.includes(data.placement) ? data.placement : "cards"
    };
    let fund;
    if (existing) {
      goals[i] = Object.assign({}, goals[i], fields, { kind: "capped" });
      fund = goals[i];
    } else {
      fund = Object.assign({ id: genId("fund"), kind: "capped" }, fields);
      goals.push(fund);
    }
    await writeJSON(this.app, FILES.savingsGoals, goals);

    // A sync in flight is about to rewrite the ledger and pairs transfers as it
    // does; relabelling now would race it for the same file.
    // Remembered, and run when the sync finishes.
    if (this.syncing) this.fundRelabelPending = true;
    const filed = this.syncing ? 0 : await this.relabelFundTransfers();
    const account = added || accounts.find((a) => a.id === accountId);
    const bits = [
      existing ? `Updated ${fund.name}.` : `Created ${fund.name}, following ${accountLabel(account) || accountId}.`
    ];
    if (added) bits.push("It was added to your accounts; its transactions come in with the next sync.");
    if (filed) bits.push(`${filed} transfer${filed === 1 ? "" : "s"} with it ${filed === 1 ? "was" : "were"} filed as ${filed === 1 ? "a transfer" : "transfers"}.`);
    new Notice(bits.join(" "), 8000);
    await this.refreshAfterDataChange();
    return fund;
  }

  async moveCappedFund(fundId, placement) {
    if (!FUND_PLACEMENTS.includes(placement)) return false;
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const i = goals.findIndex((g) => g.id === fundId && isCappedFund(g));
    if (i < 0 || fundPlacement(goals[i]) === placement) return false;
    goals[i].placement = placement;
    await writeJSON(this.app, FILES.savingsGoals, goals);
    new Notice(`${goals[i].name} moved to ${FUND_PLACEMENT_PLACES[placement]}.`);
    // Where it shows changes nothing the allocator reads, so a repaint will do.
    this.refreshAllDashboards();
    return true;
  }

  async deleteCappedFund(fund) {
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    await writeJSON(this.app, FILES.savingsGoals, goals.filter((g) => g.id !== fund.id));
    new Notice(`Deleted ${fund.name}. Its account and transactions are untouched.`);
    await this.refreshAfterDataChange();
  }

  async upsertSweepRecord(patch) {
    const all = await readJSON(this.app, FILES.bufferSweeps, []);
    const idx = all.findIndex((s) => s && s.period_start === patch.period_start);
    if (idx >= 0) all[idx] = Object.assign({}, all[idx], patch);
    else all.push(patch);
    await writeJSON(this.app, FILES.bufferSweeps, all);
    return all;
  }

  // A period that closed with allowance left over and no decision recorded yet.
  // The remaining figure is recomputed from source every time rather than read
  // back, so transactions that imported after the period closed are picked up.
  async pendingSweep() {
    const all = await readJSON(this.app, FILES.bufferSweeps, []);
    const pending = all.filter((s) => s && s.status === "pending");
    for (const rec of pending) {
      const state = await this.closingBufferState({
        periodStartStr: rec.period_start,
        nextPaydayStr: rec.period_end,
        bufferAllocation: { amount: rec.allocated }
      });
      if (!state) continue;
      if (state.remaining > 0.005) return Object.assign({}, rec, state);
      // Late imports consumed the rest of it; there's nothing to sweep.
      await this.upsertSweepRecord({
        period_start: rec.period_start,
        status: "dismissed",
        remaining: 0,
        spent: state.spent,
        decided_on: todayLocal(),
        resolved_reason: "allowance fully spent by later imports"
      });
    }
    return null;
  }

  async offerBufferSweep(closingInputs, newPeriodStart) {
    const state = await this.closingBufferState(closingInputs);
    if (!state || state.remaining <= 0.005) return;
    if (state.periodStart === newPeriodStart) return; // same period re-entered

    // One decision per period, keyed by period start. "pending" is a real state:
    // it survives a closed modal, a crash or a reload, and the dashboard can
    // surface it again. Only swept/dismissed are final.
    const sweeps = await readJSON(this.app, FILES.bufferSweeps, []);
    const existing = sweeps.find((s) => s && s.period_start === state.periodStart);
    if (existing && (existing.status === "swept" || existing.status === "dismissed")) return;

    await this.upsertSweepRecord({
      period_start: state.periodStart,
      period_end: state.periodEnd,
      allocated: state.allocated,
      spent: state.spent,
      remaining: state.remaining,
      status: "pending",
      noticed_on: (existing && existing.noticed_on) || todayLocal()
    });

    await this.openSweepModal(state);
  }

  async openSweepModal(state) {
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    // Sweeps record contributions; a capped fund takes none.
    const fundable = regularGoals(goals).filter((g) => goalProgress(g).remaining > 0.005);
    if (!fundable.length) {
      // offerBufferSweep has already written a pending record by this point, so
      // returning quietly leaves a "Move it to savings" button on the dashboard
      // that does nothing when pressed. Resolve it instead of stranding it.
      await this.upsertSweepRecord({
        period_start: state.periodStart,
        status: "dismissed",
        decided_on: todayLocal(),
        resolved_reason: "no open goals available"
      });
      new Notice("No open savings goals have room for this allowance. Sweep dismissed.");
      await this.refreshAfterDataChange();
      return;
    }

    const transactions = await readJSON(this.app, FILES.transactions, []);
    const paychecksFor = await this.goalPaychecksMap(fundable, state.periodEnd, transactions);
    const savingsDeadline = this.settings.savingsMode ? this.settings.savingsDeadline || null : null;

    // The split comes from the same allocator that distributes ordinary surplus,
    // so pacing, deadlines and priority all apply — and give() already caps each
    // goal at its own remaining target, so nothing can be overfunded.
    const plan = (amount) => recommendSavings(fundable, amount, paychecksFor, state.periodEnd, savingsDeadline);

    new BufferSweepModal(
      this.app,
      {
        remaining: state.remaining,
        allocated: state.allocated,
        spent: state.spent,
        periodStart: state.periodStart,
        periodEnd: state.periodEnd,
        plan
      },
      async ({ action, breakdown, amount }) => {
        if (action !== "sweep") {
          await this.upsertSweepRecord({
            period_start: state.periodStart,
            status: "dismissed",
            decided_on: todayLocal()
          });
          await this.refreshAfterDataChange();
          return;
        }

        const note = `Unspent allowance, ${state.periodStart} → ${state.periodEnd}`;
        const applied = [];
        for (const b of breakdown) {
          const goal = await addGoalFunds(this.app, b.id, b.amount, note);
          if (goal) applied.push({ goal_id: b.id, goal_name: goal.name, amount: b.amount });
        }

        if (!applied.length) {
          new Notice("Couldn't find those goals — nothing was moved.");
          return;
        }

        const moved = round2(applied.reduce((s, a) => s + a.amount, 0));
        await this.upsertSweepRecord({
          period_start: state.periodStart,
          status: "swept",
          decided_on: todayLocal(),
          amount: moved,
          distribution: applied
        });
        new Notice(
          applied.length === 1
            ? `$${moved.toFixed(2)} added to ${applied[0].goal_name}. Match it to the real transfer once it posts.`
            : `$${moved.toFixed(2)} split across ${applied.length} goals. Match each to its real transfer once it posts.`
        );
        await this.refreshAfterDataChange();
      }
    ).open();
  }

  // `onDone` runs only after an account is actually saved. The modal returns as
  // soon as it opens, so a caller that needs to re-render its own list can't do
  // it by awaiting this call.
  // What the account modal needs to offer SimpleFIN links.
  async simplefinLinkContext(exceptId = null) {
    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const linkedBy = {};
    accounts.forEach((a) => {
      if (a.simplefin_id && a.id !== exceptId) linkedBy[a.simplefin_id] = a.institution || a.id;
    });
    // A loan following one for its balance has it too.
    (await readJSON(this.app, FILES.installmentDebts, [])).forEach((d) => {
      if (isLoan(d) && d.simplefin_id) linkedBy[d.simplefin_id] = debtLabel(d);
    });
    return { simplefinAccounts: this.hasSimpleFINConnection() ? cache.accounts || [] : [], linkedBy };
  }

  async promptAddAccount(onDone = null) {
    const context = await this.simplefinLinkContext();
    new AddAccountModal(this.app, async (account) => {
      if (!account.id) {
        new Notice("Account ID is required.");
        return;
      }
      const accounts = await readJSON(this.app, FILES.accounts, []);
      if (accounts.some((a) => a.id === account.id)) {
        new Notice(`An account with ID "${account.id}" already exists.`);
        return;
      }
      if (!account.simplefin_id) delete account.simplefin_id;
      // A typed balance is as of today. A synced account's balance comes from
      // its first sync, and a blank field saves as 0, so dating that 0 today
      // would pass it off as a real, fresh balance.
      if (!account.simplefin_id && account.current_balance != null) stampBalance(Object.assign(account, { balance_as_of: todayLocal() }), "manual");
      accounts.push(account);
      await writeJSON(this.app, FILES.accounts, accounts);
      new Notice(`Added account: ${account.id}`);
      await this.refreshAfterDataChange();
      if (onDone) await onDone(account);
    }, null, context).open();
  }

  async promptAddCreditCardTerms() {
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const creditCardAccounts = accounts.filter((a) => a.type === "credit_card");
    new AddRevolvingDebtModal(this.app, creditCardAccounts, async (debt) => {
      const today = todayLocal();
      const typedBalance = Number.isFinite(debt.current_balance) ? round2(debt.current_balance) : null;
      // The balance typed here is a point-in-time anchor, not a stored field.
      delete debt.current_balance;
      if (!debt.payment_category) debt.payment_category = "Credit Card Payment";

      const debts = await readJSON(this.app, FILES.revolvingDebts, []);
      const idx = debts.findIndex((d) => d.account_id === debt.account_id);
      if (idx >= 0) {
        // Editing terms must not wipe the payment ledger or re-anchor at $0.
        // Only a balance actually typed re-anchors; everything else merges.
        const prev = debts[idx];
        debts[idx] = Object.assign({}, prev, debt, {
          id: prev.id || genId("cc"),
          applied_payments: prev.applied_payments || [],
          balance_anchor:
            typedBalance != null ? { amount: typedBalance, date: today } : prev.balance_anchor || { amount: 0, date: today }
        });
        if (typedBalance != null) await reanchorCardBalance(this.app, debt.account_id, typedBalance);
      } else {
        debt.id = genId("cc");
        debt.balance_anchor = { amount: typedBalance != null ? typedBalance : 0, date: today };
        debt.applied_payments = [];
        debts.push(debt);
      }
      await writeJSON(this.app, FILES.revolvingDebts, debts);
      new Notice(`Saved credit card terms for: ${debt.account_id}`);
      await this.snapshotDebt();
      await this.refreshAfterDataChange();
    }).open();
  }

  async promptAddBNPL() {
    new BNPLModal(this.app, async (plan, balance) => {
      const today = todayLocal();
      plan.id = genId("bnpl");
      plan.balance_anchor = { amount: balance, date: today };
      plan.applied_payments = [];
      plan.payment_category = "BNPL";
      const plans = await readJSON(this.app, FILES.installmentDebts, []);
      plans.push(plan);
      await writeJSON(this.app, FILES.installmentDebts, plans);
      new Notice(`Added BNPL plan: ${plan.provider}`);
      await this.snapshotDebt();
      await this.refreshAfterDataChange();
    }).open();
  }

  // ---------- loans ----------

  // SimpleFIN accounts a loan can take its balance from: every account in the
  // last sync that isn't already an account here or another loan's.
  async loanSimplefinChoices(loan = null) {
    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const plans = await readJSON(this.app, FILES.installmentDebts, []);
    const taken = new Set(
      accounts.map((a) => a.simplefin_id).filter(Boolean).concat(plans.filter((d) => isLoan(d) && d.simplefin_id && (!loan || d.id !== loan.id)).map((d) => d.simplefin_id))
    );
    return (cache.accounts || [])
      .filter((sf) => sf && sf.id && !taken.has(sf.id))
      .map((sf) => ({ id: sf.id, label: simplefinAccountLabel(sf) }));
  }

  async promptLoan(existing = null, prefill = null) {
    const sfChoices = await this.loanSimplefinChoices(existing);
    new LoanModal(this.app, { existing, prefill, sfChoices }, async (data) => {
      const saved = await this.saveLoan(existing, data);
      if (saved) {
        new Notice(`${existing ? "Updated" : "Added"} ${saved.provider}.`);
        await this.snapshotDebt();
        await this.refreshAfterDataChange();
      }
    }).open();
  }

  // Adds a loan or updates one. A balance you change becomes its new anchor,
  // as of the date given; its payments are kept, because they're what says this
  // month is paid.
  async saveLoan(existing, data) {
    const plans = await readJSON(this.app, FILES.installmentDebts, []);
    const idx = existing ? plans.findIndex((d) => debtKey(d) === debtKey(existing)) : -1;
    if (existing && idx < 0) return null;
    const loan = idx >= 0 ? plans[idx] : { id: genId("loan"), kind: "loan", frequency: "monthly", applied_payments: [] };
    // The due dates run monthly from the first payment. Before it's made,
    // changing it just moves them; after, a changed next payment date starts
    // them again from there, and the payments before it are left to the months
    // they already paid.
    const started = (loan.applied_payments || []).length > 0;
    const prevDue = started ? loanSchedule(loan).nextDue || loan.next_due_date : null;
    if (!started) {
      loan.first_payment_date = data.due;
      delete loan.coverage_from;
      delete loan.due_history;
    } else if (data.due !== prevDue) {
      // The dates it ran on until now stay for the interest charged at them;
      // payments count toward the new ones from the new first one's window.
      const oldFirst = loanFirstDue(loan);
      if (oldFirst && prevDue && prevDue > oldFirst) loan.due_history = (loan.due_history || []).concat([{ first: oldFirst, until: prevDue }]);
      loan.first_payment_date = data.due;
      loan.coverage_from = addDays(data.due, -LOAN_EARLY_DAYS);
    }
    if (!loan.first_payment_date) loan.first_payment_date = data.due;
    Object.assign(loan, {
      loan_type: data.loan_type,
      provider: data.name,
      apr: data.apr,
      installment_amount: data.payment,
      next_due_date: data.due,
      payment_category: data.category,
      frequency: "monthly"
    });
    if (data.loan_type === "mortgage" && data.escrow > 0) loan.escrow = data.escrow;
    else delete loan.escrow;
    if (data.value > 0) loan.estimated_value = data.value;
    else delete loan.estimated_value;
    if (data.simplefin_id) loan.simplefin_id = data.simplefin_id;
    else delete loan.simplefin_id;
    if (typeof data.extra === "boolean") loan.extra_payments = data.extra;
    if (!existing || data.balanceChanged) {
      loan.balance_anchor = { amount: data.balance, date: data.asOf, at: new Date().toISOString(), source: "manual" };
      if (!existing) loan.loan_date = data.asOf;
    }
    if (idx >= 0) plans[idx] = loan;
    else plans.push(loan);
    await writeJSON(this.app, FILES.installmentDebts, plans);
    return loan;
  }

  async promptCloseLoan(loan) {
    const transactions = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const byId = new Map(transactions.filter((t) => t && t.id).map((t) => [t.id, t]));
    // The money a sale moved: within a month of it, the right direction,
    // closest in amount first.
    const candidates = (sign, amount, date) =>
      transactions
        .filter(
          (t) =>
            t && t.date && !t.pending && Math.sign(t.amount) === sign && !isHiddenTransfer(t, byId) &&
            t.resolved_category !== "Paycheck" && Math.abs(daysBetween(date, t.date)) <= 30
        )
        .sort((a, b) => Math.abs(Math.abs(a.amount) - amount) - Math.abs(Math.abs(b.amount) - amount))
        .slice(0, 5);
    new CloseLoanModal(
      this.app,
      loan,
      { candidates, rules },
      async (info) => {
        const rec = await this.closeLoan(loan, info);
        if (!rec) return;
        new Notice(`Closed ${debtLabel(loan)}. ${closedLoanSummary(rec)}.`, 9000);
        await this.snapshotDebt();
        await this.refreshAfterDataChange();
        // The next loan starts where this one ended.
        if (info.reason === "refinanced") {
          await this.promptLoan(null, {
            loan_type: loan.loan_type,
            provider: loan.provider,
            balance_anchor: { amount: info.payoff, date: info.date }
          });
        } else if (info.reason === "traded") {
          await this.promptLoan(null, { loan_type: loan.loan_type, balance_anchor: { date: info.date } });
        }
      },
      () => this.confirmDeleteLoan(loan)
    ).open();
  }

  // Moves a loan to the closed list, with how it ended, and files the money a
  // sale moved: proceeds as an Asset Sale (not income), a shortfall you
  // covered as a payment on the loan.
  async closeLoan(loan, info) {
    const plans = await readJSON(this.app, FILES.installmentDebts, []);
    const idx = plans.findIndex((d) => debtKey(d) === debtKey(loan));
    if (idx < 0) return null;
    const live = plans[idx];
    const rec = Object.assign({}, live, {
      closed: {
        reason: info.reason,
        date: info.date,
        price: info.price,
        payoff: info.payoff,
        fees: info.fees || 0,
        result: info.result,
        balance: loanState(live).balance,
        paid: round2((live.applied_payments || []).reduce((s, p) => s + Math.abs(Number(p.amount) || 0), 0)),
        tx_id: info.txId || null
      }
    });
    if (info.txId) {
      const ledger = await readJSON(this.app, FILES.transactions, []);
      const t = ledger.find((x) => x && x.id === info.txId);
      if (t) {
        let cat = live.payment_category || LOAN_TYPES[loanType(live)].category;
        if (t.amount > 0) {
          const meta = await readJSON(this.app, FILES.categories, []);
          const c = assetSaleCategory(meta);
          if (c.create) await setCategoryTransfer(this.app, c.name, true);
          cat = c.name;
        }
        if (!("transfer_prev_label" in t)) t.transfer_prev_label = t.override_label || null;
        t.override_label = cat;
        t.resolved_category = cat;
        await writeJSON(this.app, FILES.transactions, ledger);
      }
    }
    // Its payments stay a bill, not spending, once it's no longer tracked: a
    // category named like one (Car Loan, Mortgage) already is; another is
    // marked so.
    const payCat = live.payment_category;
    if (payCat && !NON_DISCRETIONARY_PATTERN.test(payCat)) await setCategoryScheduled(this.app, payCat, true);
    const closed = await readJSON(this.app, FILES.closedLoans, []);
    closed.push(rec);
    await writeJSON(this.app, FILES.closedLoans, closed);
    plans.splice(idx, 1);
    await writeJSON(this.app, FILES.installmentDebts, plans);
    return rec;
  }

  // Back from the closed list, as it was.
  async reopenLoan(id) {
    const closed = await readJSON(this.app, FILES.closedLoans, []);
    const idx = closed.findIndex((d) => d && d.id === id);
    if (idx < 0) return null;
    const rec = Object.assign({}, closed[idx]);
    // The money the close filed goes back to how it was labelled.
    const txId = rec.closed && rec.closed.tx_id;
    if (txId) {
      const ledger = await readJSON(this.app, FILES.transactions, []);
      const t = ledger.find((x) => x && x.id === txId);
      if (t && "transfer_prev_label" in t) {
        if (t.transfer_prev_label) t.override_label = t.transfer_prev_label;
        else delete t.override_label;
        delete t.transfer_prev_label;
        applyCategorization(ledger, await readJSON(this.app, FILES.rules, []));
        await writeJSON(this.app, FILES.transactions, ledger);
      }
    }
    delete rec.closed;
    const plans = await readJSON(this.app, FILES.installmentDebts, []);
    plans.push(rec);
    await writeJSON(this.app, FILES.installmentDebts, plans);
    closed.splice(idx, 1);
    await writeJSON(this.app, FILES.closedLoans, closed);
    return rec;
  }

  // Who counts a transaction: the debts, bills and goals that point at it.
  async linksForTransaction(txId) {
    return transactionLinks(txId, {
      installmentDebts: await readJSON(this.app, FILES.installmentDebts, []),
      revolvingDebts: await readJSON(this.app, FILES.revolvingDebts, []),
      fixedExpenses: await readJSON(this.app, FILES.fixedExpenses, []),
      goals: await readJSON(this.app, FILES.savingsGoals, [])
    });
  }

  // Deletes a transaction. Not while a debt, bill or goal counts it: take it off
  // there first. A row from the bank is remembered, so the next import or sync
  // doesn't bring it back.
  async deleteTransaction(txId) {
    const links = await this.linksForTransaction(txId);
    if (links.length) return { ok: false, reason: `Counted toward ${[...new Set(links.map((l) => l.name))].join(", ")}. Undo that first.` };
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const r = ledgerWithout(ledger, txId);
    if (!r.ok) return { ok: false, reason: "Couldn't find that transaction." };
    await writeJSON(this.app, FILES.transactions, r.transactions);
    if (!r.removed.manual) {
      const deleted = await readJSON(this.app, FILES.deletedTransactions, []);
      deleted.push({ keys: transactionDeleteKeys(r.removed), deleted_on: todayLocal() });
      await writeJSON(this.app, FILES.deletedTransactions, deleted);
    }
    return { ok: true, tx: r.removed };
  }

  async confirmDeleteTransaction(t) {
    const links = await this.linksForTransaction(t.id);
    if (links.length) {
      new Notice(`Counted toward ${[...new Set(links.map((l) => l.name))].join(", ")}. Undo that first.`, 8000);
      return;
    }
    new ConfirmModal(this.app, {
      title: "Delete this transaction?",
      body: [
        `${t.merchant_raw || "(no description)"} \u00b7 ${t.date || "no date"} \u00b7 ${snapshotMoney(t.amount)}`,
        t.manual ? "You added it by hand." : "A later import or sync will skip it."
      ],
      onConfirm: async () => {
        const r = await this.deleteTransaction(t.id);
        new Notice(r.ok ? "Transaction deleted." : r.reason, 7000);
        await this.refreshAfterDataChange();
      }
    }).open();
  }

  // New or edited sinking fund. `bill` starts it from a recurring bill, which
  // it then takes over.
  async promptSinkingFund(existing = null, bill = null, onDone = null) {
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const fixed = await readJSON(this.app, FILES.fixedExpenses, []);
    const taken = new Set(sinkingFunds(goals).filter((g) => !existing || g.id !== existing.id).map((g) => g.replaces_bill_id).filter(Boolean));
    const bills = fixed.filter((f) => f && f.id && f.due_day_of_month && !isRollingExpense(f) && !taken.has(f.id));
    new SinkingFundModal(
      this.app,
      async (data) => {
        const list = await readJSON(this.app, FILES.savingsGoals, []);
        if (existing && existing.id) {
          const i = list.findIndex((g) => g && g.id === existing.id);
          if (i < 0) return;
          const prev = list[i];
          list[i] = Object.assign({}, prev, data);
          // What the old account held for it isn't there to count any more: its
          // transfers go back to being asked about, and what they added comes off.
          if ((prev.account_id || null) !== (data.account_id || null)) {
            const fromAccount = (prev.contributions || []).filter((c) => c && c.source === "account");
            await this.releaseGoalTransfers(fromAccount.map((c) => c.linked_tx_id));
            list[i].contributions = (prev.contributions || []).filter((c) => !(c && c.source === "account"));
            list[i].saved_amount = round2(list[i].contributions.reduce((s, c) => s + (Number(c && c.amount) || 0), 0));
          }
          if (!list[i].account_id) {
            delete list[i].account_id;
            delete list[i].track_from;
          }
          if (!list[i].replaces_bill_id) delete list[i].replaces_bill_id;
        } else {
          const today = todayLocal();
          const fund = Object.assign(
            { id: genId("sink"), kind: "sinking", contributions: [], saved_amount: 0, linked_payments: [], created: today },
            data,
            // What's already come due is behind it: it starts on the next due date.
            { paid_through: sinkingDueBefore(data.due_day_of_month, addDays(today, 1)) }
          );
          if (!fund.account_id) {
            delete fund.account_id;
            delete fund.track_from;
          }
          if (!fund.replaces_bill_id) delete fund.replaces_bill_id;
          list.push(fund);
        }
        await writeJSON(this.app, FILES.savingsGoals, list);
        const added = data.account_id ? await this.assignGoalTransfersNow() : 0;
        new Notice(`${existing ? "Updated" : "Created"} ${data.name}.` + goalTransfersAddedText(added));
        await this.refreshAfterDataChange();
        if (onDone) onDone();
      },
      existing,
      { accountChoices: goalAccountChoices(accounts, goals, existing), bills, prefill: bill }
    ).open();
  }

  // Pay a fund's due date: pick the transaction that paid it, and it starts on
  // the next one. A payment out of the savings account it follows also comes off
  // what that account holds for it.
  async markSinkingPaid(fundId) {
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const fund = goals.find((g) => g && g.id === fundId && isSinkingFund(g));
    if (!fund) return;
    const transactions = await readJSON(this.app, FILES.transactions, []);
    const row = sinkingHold(fund, { schedule: resolvePaySchedule(this.settings, transactions), todayStr: todayLocal() });
    if (!row) return;
    const rules = await readJSON(this.app, FILES.rules, []);
    new MarkPaidModal(
      this.app,
      { id: fund.id, name: fund.name, amount: fund.target_amount, fundId: fund.id },
      row.due,
      async (paidFor, tx) => {
        const list = await readJSON(this.app, FILES.savingsGoals, []);
        const f = list.find((g) => g && g.id === fundId);
        if (!f) return;
        const fromFollowed = !!(tx && f.account_id && tx.account_id === f.account_id && tx.amount < 0);
        // Out of the account it follows, a payment is often filed as a transfer:
        // that isn't what the bill is called.
        const transferCats = new Set((await readJSON(this.app, FILES.categories, [])).filter((c) => c && c.is_transfer).map((c) => c.name));
        recordSinkingPayment(f, paidFor, tx, { learnCategory: !(tx && transferCats.has(tx.resolved_category)) });
        if (fromFollowed) {
          const claimed = list.some((g) => (g.contributions || []).some((c) => c && c.linked_tx_id === tx.id));
          if (!claimed) {
            const ledger = await readJSON(this.app, FILES.transactions, []);
            const t = ledger.find((x) => x && x.id === tx.id);
            assignGoalTransfer(list, tx, f.id);
            if (t) {
              delete t.goal_skip;
              delete t.goal_review;
              await writeJSON(this.app, FILES.transactions, ledger);
            }
          }
        }
        await writeJSON(this.app, FILES.savingsGoals, list);
        new Notice(`${f.name} paid. Next due ${sinkingDueAfter(Number(f.due_day_of_month), paidFor) || ""}.`.trim());
        await this.refreshAfterDataChange();
      },
      this,
      rules
    ).open();
  }

  async undoSinkingPaid(fundId) {
    const list = await readJSON(this.app, FILES.savingsGoals, []);
    const f = list.find((g) => g && g.id === fundId && isSinkingFund(g));
    if (!f) return;
    const gone = undoSinkingPayment(f);
    if (!gone) return;
    await writeJSON(this.app, FILES.savingsGoals, list);
    new Notice(`Took back the ${f.name} payment.`);
    await this.refreshAfterDataChange();
  }

  confirmDeleteSinkingFund(g) {
    const paid = (g.linked_payments || []).filter((p) => p && p.tx_id).length;
    new ConfirmModal(this.app, {
      title: `Delete “${g.name}”?`,
      body: [
        "It stops holding money back for this. Nothing moves.",
        g.replaces_bill_id ? "The bill it took over goes back to being due in full." : null,
        paid ? `${paid} payment${paid === 1 ? "" : "s"} you linked will count as spending again.` : null
      ],
      onConfirm: async () => {
        const list = await readJSON(this.app, FILES.savingsGoals, []);
        // Its account's transfers stay out of the queue rather than landing on
        // whichever goal is left on the account at the next sync.
        await this.releaseGoalTransfers((g.contributions || []).map((c) => c && c.linked_tx_id), { skip: true });
        await writeJSON(this.app, FILES.savingsGoals, list.filter((x) => x.id !== g.id));
        new Notice(`Deleted ${g.name}.`);
        await this.refreshAfterDataChange();
      }
    }).open();
  }

  // Opens the list of dismissed suggestions.
  async openDismissed() {
    const rules = await readJSON(this.app, FILES.rules, []);
    const ledger = await readJSON(this.app, FILES.transactions, []);
    new DismissedModal(this.app, dismissedSuggestions(ledger), rules, async (item) => {
      const fresh = await readJSON(this.app, FILES.transactions, []);
      const next = bringBackDismissed(fresh, item);
      await writeJSON(this.app, FILES.transactions, next);
      new Notice("It can be suggested again.");
      await this.refreshAfterDataChange();
      return dismissedSuggestions(next);
    }).open();
  }

  // One day's point on the debt chart.
  confirmRemoveDebtPoint(point) {
    new ConfirmModal(this.app, {
      title: "Remove this point?",
      body: [`${point.date} \u00b7 $${round2(point.total_debt).toFixed(2)}`, "The chart redraws without it."],
      confirmText: "Remove",
      onConfirm: async () => {
        const history = await readJSON(this.app, FILES.debtHistory, []);
        const r = removeDebtHistoryPoint(history, point.date);
        if (r.removed) await writeJSON(this.app, FILES.debtHistory, r.history);
        new Notice("Point removed.");
        await this.refreshAfterDataChange();
      }
    }).open();
  }

  // One saved statement or typed-in balance.
  confirmRemoveSavedBalance(account, snap) {
    new ConfirmModal(this.app, {
      title: "Remove this balance?",
      body: [`${account.label} \u00b7 ${snap.statement_end} \u00b7 $${round2(snap.ending_value || 0).toFixed(2)}`],
      confirmText: "Remove",
      onConfirm: async () => {
        const list = await readJSON(this.app, FILES.portfolioSnapshots, []);
        const r = removePortfolioSnapshot(list, account.id, snap.statement_end);
        if (r.removed) await writeJSON(this.app, FILES.portfolioSnapshots, r.snapshots);
        new Notice("Balance removed.");
        this.refreshDashboard();
      }
    }).open();
  }

  // A closed-loan record, taken out for good. Its transactions stay put.
  confirmDeleteClosedLoan(rec) {
    new ConfirmModal(this.app, {
      title: `Delete \u201c${debtLabel(rec)}\u201d?`,
      body: ["Takes this record out of Closed loans for good. Its transactions stay put."],
      onConfirm: async () => {
        const closed = await readJSON(this.app, FILES.closedLoans, []);
        await writeJSON(this.app, FILES.closedLoans, closed.filter((d) => !(d && d.id === rec.id)));
        new Notice(`Deleted ${debtLabel(rec)}.`);
        await this.refreshAfterDataChange();
      }
    }).open();
  }

  confirmDeleteLoan(loan) {
    new ConfirmModal(this.app, {
      title: `Delete “${debtLabel(loan)}”?`,
      body: [
        "For a loan added by mistake. It's removed with its payment history, and isn't kept in Closed loans.",
        "Transactions stay put. To record a loan that ended, close it instead."
      ],
      onConfirm: async () => {
        const plans = await readJSON(this.app, FILES.installmentDebts, []);
        await writeJSON(this.app, FILES.installmentDebts, plans.filter((d) => debtKey(d) !== debtKey(loan)));
        new Notice(`Deleted ${debtLabel(loan)}.`);
        await this.snapshotDebt();
        await this.refreshAfterDataChange();
      }
    }).open();
  }

  async promptEditBNPL(existing) {
    new BNPLModal(
      this.app,
      async (plan, balance, balanceChanged) => {
        const plans = await readJSON(this.app, FILES.installmentDebts, []);
        const idx = plans.findIndex((p) => debtKey(p) === debtKey(existing));
        if (idx < 0) return;
        const prev = plans[idx];
        const merged = Object.assign({}, prev, plan);
        merged.payment_category = prev.payment_category || "BNPL";
        if (!plan.deferred_interest_risk) delete merged.deferred_interest_risk;
        if (balanceChanged) {
          // New baseline: the applied-payment ledger is already reflected in
          // the number the user just typed, so start it over.
          merged.balance_anchor = { amount: balance, date: todayLocal() };
          merged.applied_payments = [];
        }
        plans[idx] = merged;
        await writeJSON(this.app, FILES.installmentDebts, plans);
        new Notice(`Updated ${merged.provider}.`);
        await this.snapshotDebt();
        await this.refreshAfterDataChange();
      },
      existing
    ).open();
  }

  async promptAddFixedExpense() {
    const categoryNames = (await readJSON(this.app, FILES.categories, []))
      .map((c) => c && c.name)
      .filter(Boolean);
    new AddFixedExpenseModal(this.app, async (expense) => {
      expense.id = genId("fixed");
      expense.last_paid_date = null;
      const expenses = await readJSON(this.app, FILES.fixedExpenses, []);
      expenses.push(expense);
      await writeJSON(this.app, FILES.fixedExpenses, expenses);
      new Notice(`Added fixed expense: ${expense.name}`);
      await this.refreshAfterDataChange();
    }, null, categoryNames).open();
  }

  async promptMarkFixedPaid() {
    const expenses = await readJSON(this.app, FILES.fixedExpenses, []);
    if (expenses.length === 0) {
      new Notice("No fixed expenses yet \u2014 add one first.");
      return;
    }
    new FixedExpensePickerModal(this.app, expenses, async (expense) => {
      const todayStr = todayLocal();
      const defaultDue = isRollingExpense(expense)
        ? expense.next_due_date
        : nextDueDateOnOrAfter(expense.due_day_of_month, todayStr);
      const rules = await readJSON(this.app, FILES.rules, []);
      new MarkPaidModal(
        this.app,
        expense,
        defaultDue,
        async (paidForDate, tx) => {
          const all = await readJSON(this.app, FILES.fixedExpenses, []);
          const idx = all.findIndex((e) => e.id === expense.id);
          if (idx >= 0) {
            recordFixedPayment(all[idx], paidForDate, tx);
            await writeJSON(this.app, FILES.fixedExpenses, all);
            new Notice(
              isRollingExpense(all[idx])
                ? `"${expense.name}" paid \u2014 next due ${all[idx].next_due_date}`
                : `Marked "${expense.name}" as paid through ${paidForDate}`
            );
            await this.refreshAfterDataChange();
          }
        },
        this,
        rules
      ).open();
    }).open();
  }

  // Shared by both Mark Paid entry points, so the two can't drift apart.
  async fixedPaymentCandidates(expense, dueDateStr) {
    const transactions = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const list = fixedExpenseCandidates(
      expense,
      transactions,
      await readJSON(this.app, FILES.fixedExpenses, []),
      goals,
      await readJSON(this.app, FILES.installmentDebts, []),
      await readJSON(this.app, FILES.revolvingDebts, []),
      dueDateStr,
      null,
      {
        categoryMeta: await readJSON(this.app, FILES.categories, []),
        rules,
        subscriptionKeys: await this.keptSubscriptionKeys(transactions, rules)
      }
    );
    // A sinking fund paid straight out of the savings account it follows: that
    // withdrawal was already filed against the fund as money out of it, which
    // keeps it out of the list above, but it's the payment.
    const fund = expense && expense.fundId ? goals.find((g) => g && g.id === expense.fundId && isSinkingFund(g)) : null;
    if (!fund || !fund.account_id || !dueDateStr) return list;
    const mine = new Set((fund.contributions || []).filter((c) => c && c.linked_tx_id && Number(c.amount) < 0).map((c) => c.linked_tx_id));
    const paid = new Set((fund.linked_payments || []).map((p) => p && p.tx_id).filter(Boolean));
    const have = new Set(list.map((t) => t.id));
    const from = addDays(dueDateStr, -12);
    const to = addDays(dueDateStr, 12);
    const own = transactions.filter((t) => t && mine.has(t.id) && !paid.has(t.id) && !have.has(t.id) && t.amount < 0 && t.date && t.date >= from && t.date <= to);
    return own.concat(list);
  }

  // The subscriptions the audit is still keeping. Needed wherever an ownership
  // index is built outside runAllocation, so a recurring charge is recognised as
  // subscription money there too rather than reading as ordinary spending.
  async keptSubscriptionKeys(transactions = null, rules = null) {
    const txs = transactions || (await readJSON(this.app, FILES.transactions, []));
    const rls = rules || (await readJSON(this.app, FILES.rules, []));
    const reviews = await readJSON(this.app, FILES.subscriptionReviews, []);
    return buildSubscriptionAudit(txs, reviews, rls)
      .filter((s) => s.status === "keep")
      .map((s) => s.key);
  }

  async promptManageTransfers() {
    const allTx = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const categories = await readJSON(this.app, FILES.categories, []);
    const names = new Set();
    allTx.forEach((t) => names.add(t.resolved_category || "Uncategorized"));
    rules.forEach((r) => names.add(r.home_label));
    categories.forEach((c) => names.add(c.name));
    names.delete("Uncategorized");

    const categoryMeta = {};
    categories.forEach((c) => (categoryMeta[c.name] = c.is_transfer));

    new ManageTransfersModal(this.app, [...names].sort(), categoryMeta, async (state) => {
      const prior = await readJSON(this.app, FILES.categories, []);
      const newCategories = Object.entries(state).map(([name, is_transfer]) => {
        const existing = prior.find((c) => c.name === name) || {};
        // Keep any target already set — this modal only edits transfer flags.
        return Object.assign({}, existing, { name, is_transfer });
      });
      await writeJSON(this.app, FILES.categories, newCategories);
      new Notice("Updated transfer categories.");
      await this.refreshAfterDataChange();
    }).open();
  }

  async promptImportCSV() {
    const showResult = (summary) => new ImportResultModal(this.app, summary).open();
    const files = this.app.vault.getFiles().filter((f) => f.path.startsWith(IMPORT_DIR) && f.extension === "csv");

    if (files.length === 0) {
      showResult({
        status: "failed",
        message: `No CSV files were found in ${IMPORT_DIR}.`,
        issues: [`Drop a bank export into ${IMPORT_DIR} and try again.`],
        sourceRemoved: false
      });
      return;
    }

    const accounts = await readJSON(this.app, FILES.accounts, []);
    if (accounts.length === 0) {
      showResult({
        status: "failed",
        message: "The import cannot start because there are no accounts configured.",
        issues: ["Add an account first so the plugin knows which account owns the CSV transactions."],
        sourceRemoved: false
      });
      return;
    }

    new ImportSourceModal(this.app, files, async (file) => {
      new AccountPickerModal(this.app, accounts, async (account) => {
        const filePath = file.path;
        const accountId = account.id;
        let transactionsWritten = false;

        // One source per account. A CSV for an account that also syncs would
        // bring its transactions in a second time under different descriptions.
        if (account.simplefin_id) {
          showResult({
            status: "failed",
            filePath,
            accountId,
            message: "This account syncs through SimpleFIN, so the CSV wasn't imported.",
            issues: [
              `${account.institution || accountId} gets its transactions from Sync Transactions. Importing a CSV for it as well would bring the same transactions in twice.`,
              "To import a CSV for it anyway — older history, say — unlink it first under Settings → Accounts. Rows SimpleFIN already brought in are recognised and skipped, and if you link it again, the next sync recognises the CSV's rows the same way."
            ],
            sourceRemoved: false
          });
          return;
        }

        try {
          const source = account.csv_source || "mainbank";
          const adapter = ADAPTERS[source];
          if (!adapter) {
            showResult({
              status: "failed",
              filePath,
              accountId,
              message: "The CSV was not imported.",
              issues: [`No adapter found for csv_source "${source}" on account ${accountId}.`],
              sourceRemoved: false
            });
            return;
          }

          const csvText = await this.app.vault.read(file);
          const parsed = adapter(csvText, accountId, {
            invertPositiveCharges: !!account.invert_positive_charges
          });
          const newTx = parsed.transactions || [];
          const notes = [];
          const issues = [];

          // Pending rows are normal bank-export behavior, not an import failure.
          // Other parser warnings are review-worthy and keep the source file.
          (parsed.warnings || []).forEach((w) => {
            if (/^\d+ pending transaction\(s\) imported, dated from the bank's expected posting date\.$/.test(w)) {
              notes.push(w);
            } else {
              issues.push(w);
            }
          });

          if (newTx.length === 0) {
            if (!issues.length) issues.push("The parser produced zero transactions.");
            showResult({
              status: "failed",
              filePath,
              accountId,
              message: "Nothing was imported.",
              notes,
              issues,
              sourceRemoved: false
            });
            return;
          }

          const rules = await readJSON(this.app, FILES.rules, []);
          const existing = await readJSON(this.app, FILES.transactions, []);
          // Anything SimpleFIN already brought in for this account (it was synced
          // before being unlinked) is already here under the feed's description,
          // which an exact-duplicate check would never recognise.
          // Rows you deleted stay deleted.
          const gone = withoutDeletedTransactions(newTx, await readJSON(this.app, FILES.deletedTransactions, []));
          const incoming = gone.kept;
          const synced = matchCSVToSimpleFIN(existing, incoming);
          const reconciliation = reconcileImport(existing, synced.size ? incoming.filter((_, k) => !synced.has(k)) : incoming);
          const { merged, added, updated, unresolved } = reconciliation;
          const skipped = reconciliation.skipped + synced.size + gone.dropped;
          issues.push(...(reconciliation.issues || []));
          if (synced.size) {
            notes.push(
              `${synced.size} row${synced.size === 1 ? " was" : "s were"} already imported by SimpleFIN sync and ${synced.size === 1 ? "was" : "were"} skipped.`
            );
            // Listed, so a skip that was wrong can be seen rather than assumed.
            const shown = [...synced.keys()].sort((a, b) => a - b);
            shown.slice(0, 20).forEach((k) => {
              const t = incoming[k];
              notes.push(`Skipped as already synced: ${t.date} · ${t.merchant_raw} · $${Math.abs(t.amount).toFixed(2)}`);
            });
            if (shown.length > 20) notes.push(`…and ${shown.length - 20} more.`);
          }

          const handled = added + updated + skipped + unresolved;
          if (handled !== newTx.length) {
            issues.push(
              `Reconciliation count mismatch: parsed ${newTx.length} row(s) but accounted for ${handled}.`
            );
          }

          applyCategorization(merged, rules);
          const fundTransfers = await this.pairFundTransfersIn(merged);
          if (fundTransfers) {
            notes.push(
              `${fundTransfers} transfer${fundTransfers === 1 ? "" : "s"} with a capped fund's account ${fundTransfers === 1 ? "was" : "were"} filed as ${fundTransfers === 1 ? "a transfer" : "transfers"}, so ${fundTransfers === 1 ? "it isn't" : "they aren't"} counted as spending or income.`
            );
          }
          const goalTransfers = await this.assignGoalTransfersIn(merged);
          if (goalTransfers) {
            notes.push(`${goalTransfers} savings transfer${goalTransfers === 1 ? " was" : "s were"} added to ${goalTransfers === 1 ? "its goal" : "their goals"}.`);
          }
          await writeJSON(this.app, FILES.transactions, merged);
          transactionsWritten = true;
          // Category dropdowns re-rank here and only here, so their order holds
          // still between imports instead of shifting with every relabel.
          await refreshCategoryUsageOrder(this.app, merged);

          // Only claim the account is fully imported through today when every row
          // parsed/reconciled cleanly. Review-needed imports still keep the good
          // rows that were safe to merge, but they do not advance this marker.
          if (issues.length === 0) {
            account.last_imported_through = todayLocal();
            const updatedAccounts = accounts.map((a) => (a.id === accountId ? account : a));
            await writeJSON(this.app, FILES.accounts, updatedAccounts);
          }

          await this.refreshAfterDataChange();

          let sourceRemoved = false;
          if (issues.length === 0) {
            try {
              const liveFile = this.app.vault.getAbstractFileByPath(filePath);
              if (liveFile) {
                if (!this.app.fileManager || typeof this.app.fileManager.trashFile !== "function") {
                  throw new Error("Obsidian's safe trash API is unavailable.");
                }
                await this.app.fileManager.trashFile(liveFile);
              }
              sourceRemoved = true;
            } catch (cleanupError) {
              issues.push(`Import was clean, but the source CSV could not be removed: ${cleanupError.message || cleanupError}`);
            }
          }

          showResult({
            status: issues.length ? "review" : "success",
            filePath,
            accountId,
            counts: { added, updated, skipped, unresolved },
            notes,
            issues,
            sourceRemoved,
            message: issues.length
              ? "Safe rows were imported, but at least one issue needs review."
              : "All parsed rows reconciled cleanly."
          });
        } catch (error) {
          console.error("Budget Tracker CSV import failed:", error);
          showResult({
            status: "failed",
            filePath,
            accountId,
            message: transactionsWritten
              ? "The import failed after transaction data may already have been written. Re-running the same CSV is safe because duplicates are reconciled."
              : "The CSV was not imported.",
            issues: [error && error.message ? error.message : String(error)],
            sourceRemoved: false
          });
        }
      }).open();
    }).open();
  }

  async snapshotDebt() {
    const revolving = await readJSON(this.app, FILES.revolvingDebts, []);
    const installment = await readJSON(this.app, FILES.installmentDebts, []);
    const transactions = await readJSON(this.app, FILES.transactions, []);
    return logDebtSnapshot(this.app, revolving, installment, transactions);
  }

  async renderLauncherBlock(el) {
    el.empty();
    el.addClass("budget-launcher");

    const btn = el.createEl("button", { text: "Open Budget Tracker", cls: "budget-launcher-btn mod-cta" });
    btn.onclick = () => this.activateView();

    const summary = el.createDiv({ cls: "budget-launcher-summary" });
    try {
      const result = this.lastPaycheckInputs ? await this.recalculate() : null;
      if (result) {
        const cash = summary.createDiv({ cls: "budget-launcher-stat" });
        cash.createDiv({ text: "Free cash", cls: "budget-launcher-label" });
        cash.createDiv({
          text: `$${result.freeCash.toFixed(2)}`,
          cls: `budget-launcher-value ${result.freeCash < 0 ? "budget-negative" : "budget-positive"}`
        });

        const period = summary.createDiv({ cls: "budget-launcher-stat" });
        period.createDiv({ text: "Next payday", cls: "budget-launcher-label" });
        period.createDiv({ text: result.nextPaydayStr || "\u2014", cls: "budget-launcher-value-sm" });

        const revolving = await readJSON(this.app, FILES.revolvingDebts, []);
        const installment = await readJSON(this.app, FILES.installmentDebts, []);
        const debt = totalDebt(revolving, installment);
        if (debt > 0) {
          const debtEl = summary.createDiv({ cls: "budget-launcher-stat" });
          debtEl.createDiv({ text: "Total debt", cls: "budget-launcher-label" });
          debtEl.createDiv({ text: `$${debt.toFixed(2)}`, cls: "budget-launcher-value-sm" });
        }
      } else {
        summary.createDiv({
          text: "No active pay period \u2014 open the dashboard and run Enter Paycheck.",
          cls: "budget-muted"
        });
      }
    } catch (e) {
      summary.createDiv({ text: "Couldn't load budget data.", cls: "budget-muted" });
      console.error("Budget Tracker launcher block:", e);
    }
  }

  // Creates (or opens) a note containing the launcher block, so there's
  // something concrete to bookmark on mobile.
  async createDashboardNote() {
    // Notes made before the rename keep their old name, so they're reused, not duplicated.
    const legacyPath = "Budget/Budget Dashboard.md";
    const path = this.app.vault.getAbstractFileByPath(legacyPath) ? legacyPath : "Budget/Budget Tracker.md";
    const body = [
      "# Budget Tracker",
      "",
      "```budget",
      "```",
      "",
      "Bookmark this note (long-press it in the file list) so the dashboard is",
      "one tap away from the mobile sidebar.",
      ""
    ].join("\n");

    let file = this.app.vault.getAbstractFileByPath(path);
    if (!file) {
      if (!(await this.app.vault.adapter.exists(DATA_DIR))) await ensureDataDir(this.app);
      file = await this.app.vault.create(path, body);
      new Notice("Created \u201cBudget/Budget Tracker\u201d \u2014 bookmark it for quick access.", 9000);
    }
    const leaf = this.app.workspace.getLeaf(isMobileApp() ? false : "tab");
    await leaf.openFile(file);
  }

  refreshDashboard() {
    this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach((l) => l && l.view && typeof l.view.render === "function" && l.view.render());
  }

  async recalculate() {
    if (!this.lastPaycheckInputs) return null;
    // Cash on hand is the checking account's balance whenever that's newer than
    // the period's copy — a sync here, or one on another device that reached
    // this vault since the period was loaded. Done first, so everything below
    // works from the current figure, and it's what gets saved with the period.
    adoptCashBalance(
      this.lastPaycheckInputs,
      await readJSON(this.app, FILES.accounts, []),
      await readJSON(this.app, FILES.transactions, [])
    );
    const { paycheckAmount, checkingBalance, alreadyDeposited, nextPaydayStr } = this.lastPaycheckInputs;
    // The period START stays fixed at whenever the paycheck was entered — it does
    // NOT advance to today. Moving it forward would silently drop fixed expenses
    // that came due earlier in the period but haven't been paid yet.
    let todayStr = this.lastPaycheckInputs.periodStartStr || this.lastPaycheckInputs.todayStr;

    // Repair periods stored before the start was derived from the schedule.
    // Without this an existing period keeps its entry-date start forever.
    const schedForStart = resolvePaySchedule(
      this.settings,
      await readJSON(this.app, FILES.transactions, [])
    );
    if (schedForStart) {
      const trueStart = currentPeriodStart(schedForStart, todayLocal());
      if (trueStart && trueStart !== todayStr && trueStart <= todayLocal()) {
        todayStr = trueStart;
        this.lastPaycheckInputs.periodStartStr = trueStart;
      }
    }

    const fixedExpenses = await readJSON(this.app, FILES.fixedExpenses, []);
    const installmentDebts = await readJSON(this.app, FILES.installmentDebts, []);
    const revolvingDebts = await readJSON(this.app, FILES.revolvingDebts, []);

    const allTxForSubs = await readJSON(this.app, FILES.transactions, []);
    await logDebtSnapshot(this.app, revolvingDebts, installmentDebts, allTxForSubs);

    const subRules = await readJSON(this.app, FILES.rules, []);
    const subReviews = await readJSON(this.app, FILES.subscriptionReviews, []);
    const auditRows = buildSubscriptionAudit(allTxForSubs, subReviews, subRules);
    const upcomingSubs = upcomingSubscriptions(auditRows, allTxForSubs, subRules, todayStr, nextPaydayStr);
    // Every kept subscription, not just the ones still upcoming. One that has
    // already billed this period is deliberately absent from upcomingSubs, and
    // that is exactly the charge the buffer must not also be asked to fund.
    const subscriptionKeys = auditRows.filter((s) => s.status === "keep").map((s) => s.key);
    const goalsForEarmark = await readJSON(this.app, FILES.savingsGoals, []);
    const earmarked = earmarkedSavings(goalsForEarmark);

    // How many paychecks each dated goal has left, so the allocator can pace it.
    const paychecksFor = await this.goalPaychecksMap(goalsForEarmark, todayStr, allTxForSubs);

    // If the paycheck already landed, checking balance already includes it —
    // don't add it again. If it hasn't landed yet, add it to the balance.
    const cashOnHand = alreadyDeposited ? checkingBalance : checkingBalance + paycheckAmount;

    const categoryMeta = await readJSON(this.app, FILES.categories, []);
    // Read before allocating: a capped fund's balance is its account's.
    const accounts = await readJSON(this.app, FILES.accounts, []);

    // Capture the period's spending allowance if it hasn't been captured yet, or
    // if the user deliberately changed it. Periods created before this feature
    // existed get a snapshot on their first recalculation, which is why an
    // in-flight period keeps working without a migration step.
    const bufferModeNow = this.settings.bufferMode || "auto";
    const manualBufferNow = this.settings.manualBuffer ?? 100;
    if (bufferAllocationStale(this.lastPaycheckInputs.bufferAllocation, bufferModeNow, manualBufferNow, todayStr)) {
      this.lastPaycheckInputs.bufferAllocation = captureBufferAllocation({
        transactions: withoutFundAccountRows(allTxForSubs, goalsForEarmark),
        categoryMeta,
        periodStartStr: todayStr,
        nextPaydayStr,
        bufferMode: bufferModeNow,
        manualBuffer: manualBufferNow
      });
    }

    const result = runAllocation({
      cashOnHand,
      todayStr,
      nextPaydayStr,
      fixedExpenses,
      installmentDebts,
      revolvingDebts,
      upcomingSubs,
      earmarked,
      savingsMode: !!this.settings.savingsMode,
      goals: goalsForEarmark,
      paychecksFor,
      transactions: allTxForSubs,
      categoryMeta,
      bufferMode: bufferModeNow,
      manualBuffer: manualBufferNow,
      // todayStr above is the pay-period start; this is the real date.
      currentDateStr: todayLocal(),
      savingsDeadline: this.settings.savingsMode ? this.settings.savingsDeadline || null : null,
      bufferAllocation: this.lastPaycheckInputs.bufferAllocation,
      subscriptionKeys,
      rules: subRules,
      accounts,
      sinkingRows: sinkingHolds(goalsForEarmark, {
        schedule: resolvePaySchedule(this.settings, allTxForSubs),
        todayStr: todayLocal(),
        periodDays: Math.max(1, daysBetween(todayStr, nextPaydayStr))
      }).rows
    });

    const totalAvailableCredit = accounts
      .filter((a) => a.type === "credit_card")
      .reduce((s, a) => s + (a.credit_limit - a.current_balance), 0);

    // Spendable cash is the buffer plus any true surplus; adding credit on top
    // gives the "if I really had to" figure. Using freeCash alone reported just
    // the credit line, since freeCash is normally zero.
    result.totalFlexibility = round2(result.freeCash + (result.effectiveBuffer || 0) + totalAvailableCredit);
    result.todayStr = todayStr;
    result.nextPaydayStr = nextPaydayStr;
    result.autoRolled = !!this.lastPaycheckInputs.autoRolled;
    const cashAcct = accounts.find((a) => a && a.id === this.lastPaycheckInputs.checkingAccountId) || cashAccount(accounts);
    result.cashSource = {
      account: cashAcct ? accountLabel(cashAcct) : null,
      balance: round2(Number(checkingBalance) || 0),
      at: this.lastPaycheckInputs.checkingBalanceAt || null,
      source: this.lastPaycheckInputs.checkingBalanceSource || null,
      paycheckPending: !alreadyDeposited && (Number(paycheckAmount) || 0) > 0 ? round2(Number(paycheckAmount)) : 0
    };

    await writeJSON(this.app, FILES.activePeriod, {
      inputs: this.lastPaycheckInputs,
      savedAt: todayLocal(),
      result
    });

    this.lastResult = result;
    // Every open dashboard, not just the first: a second one (a sidebar and a
    // tab, say) otherwise kept showing the figures from before.
    this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach((l) => l && l.view && typeof l.view.setResult === "function" && l.view.setResult(result));

    // Flush a sweep left over from an auto-rolled period, once the dashboard has
    // something to show behind the modal. Cleared first so a re-entrant
    // recalculation can't open it twice.
    if (this.pendingSweepClosing) {
      const pending = this.pendingSweepClosing;
      this.pendingSweepClosing = null;
      await this.offerBufferSweep(pending, todayStr);
    }
    return result;
  }

  // Restores an in-flight pay period after a reload. Returns true if a still-valid
  // period was loaded. Results are recomputed rather than replayed from disk, so
  // anything that changed since (payments marked, imports, edited debts) is picked up.
  async loadActivePeriod() {
    const saved = await readJSON(this.app, FILES.activePeriod, null);
    if (!saved || !saved.inputs) return false;

    const todayStr = todayLocal();
    const { nextPaydayStr } = saved.inputs;

    if (!nextPaydayStr || todayStr >= nextPaydayStr) {
      // The period lapsed. With a pay schedule we know exactly when the new one
      // started and ends, so roll it forward rather than blanking the dashboard.
      const schedule = this.settings.paySchedule;
      const rolledNext = schedule ? nextPaydayFrom(schedule, todayStr) : null;
      const rolledStart = schedule ? currentPeriodStart(schedule, todayStr) : null;

      if (rolledNext && rolledStart) {
        const accounts = await readJSON(this.app, FILES.accounts, []);
        const checking = cashAccount(accounts);
        // A period can also close by simply lapsing, without Enter Paycheck ever
        // being run. Hold onto it so its unspent allowance still gets offered,
        // rather than disappearing when the roll overwrites it.
        if (rolledStart !== (saved.inputs.periodStartStr || saved.inputs.todayStr)) {
          this.pendingSweepClosing = saved.inputs;
        }
        this.lastPaycheckInputs = {
          paycheckAmount: 0,
          checkingBalance: checking ? checking.current_balance : saved.inputs.checkingBalance,
          alreadyDeposited: true,
          nextPaydayStr: rolledNext,
          periodStartStr: rolledStart,
          autoRolled: true,
          checkingAccountId: checking ? checking.id : null,
          checkingBalanceAt: checking ? checking.balance_updated_at || null : saved.inputs.checkingBalanceAt || null,
          checkingBalanceSource: checking ? checking.balance_source || null : saved.inputs.checkingBalanceSource || null
        };
        this.expiredPeriod = null;
        return true;
      }

      this.expiredPeriod = { nextPaydayStr };
      return false;
    }

    this.lastPaycheckInputs = saved.inputs;
    this.expiredPeriod = null;
    return true;
  }

  // target: "auto" (main area) or "sidebar". The sidebar option matters on
  // mobile, because a view living in the left drawer shows up in the drawer's
  // view switcher — which is where people actually look for it on a phone.
  async activateView(target = "auto") {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE);
    if (existing.length > 0 && target !== "sidebar") {
      this.app.workspace.revealLeaf(existing[0]);
      return existing[0];
    }

    let leaf = null;
    if (target === "sidebar") {
      // Reuse an existing sidebar leaf if the view is already docked there.
      const docked = existing.find((l) => this.app.workspace.getLeftLeaf && l.getRoot() !== this.app.workspace.rootSplit);
      if (docked) {
        this.app.workspace.revealLeaf(docked);
        return docked;
      }
      leaf = this.app.workspace.getLeftLeaf(false);
    } else {
      // Phones don't really use tabs; opening in place is less disorienting.
      leaf = this.app.workspace.getLeaf(isMobileApp() ? false : "tab");
    }

    if (!leaf) leaf = this.app.workspace.getLeaf(true);
    if (!leaf) {
      new Notice("Couldn't open Budget Tracker \u2014 no available pane.");
      return null;
    }

    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
    return leaf;
  }

  onunload() {}
}

export {
  AccountPickerModal, AddAccountModal, AddFixedExpenseModal, AddFundsModal, AddRevolvingDebtModal,
  ApplyPaymentModal, bindDateInput, bindInboxToggle, bindMoneyInput, bindPatternReach, BNPLModal,
  BudgetDashboardView, BudgetSettingTab, BudgetTrackerPlugin, BufferSweepModal, buildDebtChart,
  buildPortfolioChart, buildTrendChart, CappedFundModal, CategorySettingsModal,
  claimSimpleFINToken, closedLoanSummary, CloseLoanModal, ConfirmModal, csvToSyncedGap,
  DeleteCategoryModal, DismissedModal, EditAppliedPaymentModal, EditBalanceModal, EditRuleModal,
  enableChartHover, enableTrendSandwich, escapeAttr, ExportModal, fetchSimpleFINData, fieldNote,
  fieldNoteHost, formatChartMoney, ImportResultModal, ImportSourceModal, IntroTourModal,
  KIND_LABELS, LabelModal, LoanModal, looksLikeSimpleFINCredential, ManualBalanceModal,
  ManualTransactionModal, MarkPaidModal, matchCSVToSimpleFIN, MatchPaymentsModal,
  matchSimpleFINToLedger, mergeSimpleFINTransactions, nearestIndexByX, normalizeSimpleFINPayload,
  OverrideModal, pairAcrossSources, parseSimpleFINAccessUrl, PaycheckModal, PickObligationModal,
  PortfolioAccountModal, PortfolioImportModal, QuickBalanceModal, redactSimpleFIN,
  RenameSubscriptionModal, requireMoney, SavingsGoalModal, setSvgContent, SIMPLEFIN_ADVISORY,
  SIMPLEFIN_DAILY_LIMIT, SIMPLEFIN_MAX_DAYS, SIMPLEFIN_OVERLAP_DAYS, SIMPLEFIN_POSTING_LAG_DAYS,
  SIMPLEFIN_SECRET_ID, simplefinAccountLabel, simplefinConnectionProblems, simplefinDate,
  simplefinEpoch, SimpleFINError, simplefinLoanUpdates, simplefinLocalBalance, simplefinRowDates,
  simplefinStartDate, simplefinToLocalTransactions, SinkingFundModal, TargetTunerModal, TOUR_PAGES,
  tourSegments, TREND_H, TREND_PAD, TREND_SANDWICH, TREND_W, trendSandwichLayout,
  withSimpleFINTimeout
};
