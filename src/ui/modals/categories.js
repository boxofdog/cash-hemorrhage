// Categories: settings, renaming, deleting, targets, and a one-off override.

import { Modal, Notice, Setting } from "obsidian";
import { monthLabel } from "../../core/dates.js";
import { parseMoneyInput, round2 } from "../../core/money.js";
import { categoryKindOf } from "../../transactions/categories.js";
import { displayMerchant } from "../../transactions/categorization.js";
import { sortCategoriesByUse } from "../../transactions/category-order.js";
import { bindMoneyInput } from "../components/inputs.js";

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

export { CategorySettingsModal, DeleteCategoryModal, OverrideModal, TargetTunerModal };
