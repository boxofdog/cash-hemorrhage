// The dashboard view: tabs, the sync button, and loading what every tab draws
// from. Each tab's drawing is in its own module.

import { ItemView } from "obsidian";
import { EXPORT_DIR, FILES, IMPORT_DIR, VIEW_TYPE } from "../../core/constants.js";
import { addMethods } from "../../core/mixins.js";
import { readJSON } from "../../core/storage.js";
import { buildSubscriptionAudit } from "../../subscriptions/detection.js";
import { completeOwnership } from "../../transactions/ownership.js";
import { DebtsTab } from "./debts.js";
import { FundCards } from "./funds.js";
import { GoalCards } from "./goals.js";
import { InsightsTab } from "./insights.js";
import { OverviewTab } from "./overview.js";
import { PortfolioTab } from "./portfolio.js";
import { SubscriptionsTab } from "./subscriptions.js";
import { TransactionsTab } from "./transactions.js";
import { isMobileApp } from "../platform.js";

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
}

// The tabs' methods, from the modules they're drawn in.
addMethods(BudgetDashboardView,
  OverviewTab, FundCards, GoalCards, DebtsTab, TransactionsTab, PortfolioTab, InsightsTab,
  SubscriptionsTab
);

export { BudgetDashboardView };
