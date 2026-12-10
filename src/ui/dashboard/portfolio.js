// The Portfolio tab: investment accounts and their history.

import { FILES } from "../../core/constants.js";
import { round2 } from "../../core/money.js";
import { PIE_COLORS } from "../../core/palette.js";
import { readJSON } from "../../core/storage.js";
import { PF_TYPES, pfCadence } from "../../portfolio/account-types.js";
import { pfFormatField } from "../../portfolio/accounts.js";
import { PF_FIELDS } from "../../portfolio/providers/profiles.js";
import {
  pfPeriodName, portfolioReminders, portfolioReminderText
} from "../../portfolio/reminders.js";
import { portfolioHistory } from "../../portfolio/snapshots.js";
import { buildPortfolioChart, enableChartHover } from "../charts/line-charts.js";
import { setSvgContent } from "../charts/svg.js";

class PortfolioTab {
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
}

export { PortfolioTab };
