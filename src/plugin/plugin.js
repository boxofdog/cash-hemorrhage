// The plugin: loading, commands, views. Its other methods are grouped by what
// they do in the modules next to this one.

import { Plugin, Notice } from "obsidian";
import { ensureFixedExpenseLinks } from "../budget/fixed-expenses.js";
import { DATA_DIR, DEFAULT_SETTINGS, FILES, VIEW_TYPE } from "../core/constants.js";
import { addMethods } from "../core/mixins.js";
import { setupBudgetVault } from "../core/setup.js";
import { ensureDataDir, readJSON, writeJSON } from "../core/storage.js";
import { ensureDebtAnchors, totalDebt } from "../debts/common.js";
import { AccountCommands } from "./accounts.js";
import { BillCommands } from "./bills.js";
import { DebtCommands } from "./debts.js";
import { ExportCommands } from "./export.js";
import { FundCommands } from "./funds.js";
import { CSVImport } from "./import.js";
import { PaycheckCommands } from "./paychecks.js";
import { PaymentCommands } from "./payments.js";
import { PortfolioCommands } from "./portfolio.js";
import { Recalculation } from "./recalculate.js";
import { SimpleFINSync } from "./simplefin.js";
import { SinkingCommands } from "./sinking.js";
import { SweepCommands } from "./sweeps.js";
import { TransactionCommands } from "./transactions.js";
import { TransferCommands } from "./transfers.js";
import { portfolioReminders, portfolioReminderText } from "../portfolio/reminders.js";
import { savingsStatus } from "../savings/savings-strategy.js";
import { loadCategoryUsageOrder } from "../transactions/category-order.js";
import { dedupeTransactionIds, ensureIds, repairSettledHolds } from "../transactions/ledger.js";
import { BudgetDashboardView } from "../ui/dashboard/view.js";
import { IntroTourModal } from "../ui/modals/tour.js";
import { isMobileApp } from "../ui/platform.js";
import { BudgetSettingTab } from "../ui/settings/tab.js";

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

  // Sync state shows on every open dashboard, not just the first.
  refreshAllDashboards() {
    const leaves = this.app && this.app.workspace ? this.app.workspace.getLeavesOfType(VIEW_TYPE) : [];
    if (!leaves.length) return this.refreshDashboard();
    leaves.forEach((l) => l.view && typeof l.view.render === "function" && l.view.render());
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

// The rest of the plugin's methods, grouped by what they do.
addMethods(BudgetTrackerPlugin,
  Recalculation, SimpleFINSync, CSVImport, ExportCommands, PortfolioCommands, AccountCommands,
  PaymentCommands, PaycheckCommands, TransferCommands, TransactionCommands, FundCommands,
  SweepCommands, DebtCommands, SinkingCommands, BillCommands
);

export { BudgetTrackerPlugin };
