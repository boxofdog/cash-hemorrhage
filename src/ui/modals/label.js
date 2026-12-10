// Labelling a transaction, and editing a rule.

import { Modal, Notice, Setting } from "obsidian";
import { ruleIndexOf } from "../../transactions/categorization.js";
import { sortCategoriesByUse } from "../../transactions/category-order.js";
import { guessMerchantKey } from "../../transactions/merchants.js";
import { bindPatternReach } from "../components/inputs.js";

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

export { EditRuleModal, LabelModal };
