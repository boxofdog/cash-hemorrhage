// Settings: categories, dismissed suggestions, and naming rules.

import { Notice, Setting } from "obsidian";
import { FILES } from "../../core/constants.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import { debtLabel } from "../../debts/common.js";
import { sinkingFunds } from "../../savings/goal-kinds.js";
import {
  collectCategories, deleteCategory, renameCategory, setCategoryKind
} from "../../transactions/categories.js";
import { applyCategorization } from "../../transactions/categorization.js";
import { dismissedSuggestions } from "../../transactions/deletion.js";
import { CategorySettingsModal, DeleteCategoryModal } from "../modals/categories.js";
import { EditRuleModal } from "../modals/label.js";

class CategorySettings {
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

export { CategorySettings };
