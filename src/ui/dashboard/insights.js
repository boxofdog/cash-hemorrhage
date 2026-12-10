// The Insights tab: the spending trend, a month's breakdown, and targets.

import { Notice } from "obsidian";
import { monthLabel, todayLocal } from "../../core/dates.js";
import { round2 } from "../../core/money.js";
import {
  availableMonths, categorySpendTotals, discretionaryBreakdown, discretionaryByMonth,
  transactionsInMonth
} from "../../insights/spending.js";
import {
  getPriorMonthCategorySpend, priorMonthKey, setCategoryTarget, targetMonthName
} from "../../insights/targets.js";
import { collectCategories, isDiscretionaryCategory } from "../../transactions/categories.js";
import { sortCategoriesByUse } from "../../transactions/category-order.js";
import { setSvgContent } from "../charts/svg.js";
import { buildTrendChart, enableTrendSandwich } from "../charts/trend.js";
import { TargetTunerModal } from "../modals/categories.js";
import { isMobileApp } from "../platform.js";

class InsightsTab {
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
}

export { InsightsTab };
