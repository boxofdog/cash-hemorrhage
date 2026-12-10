// The settings tab. Each section's drawing is in its own module.

import { Setting, PluginSettingTab } from "obsidian";
import { addMethods } from "../../core/mixins.js";
import { setupStatus } from "../../core/setup.js";
import { AccountSettings } from "./accounts.js";
import { BillSettings } from "./bills.js";
import { BudgetSettings } from "./budget.js";
import { CategorySettings } from "./categories.js";
import { DebtSettings } from "./debts.js";
import { GoalSettings } from "./goals.js";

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

}

// Each section's methods, from the module that draws it.
addMethods(BudgetSettingTab,
  BudgetSettings, AccountSettings, DebtSettings, GoalSettings, BillSettings, CategorySettings
);

export { BudgetSettingTab };
