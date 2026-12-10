// Typing in a transaction, or an investment balance.

import { Modal, Setting } from "obsidian";
import { accountLabel } from "../../budget/balance-source.js";
import { todayLocal } from "../../core/dates.js";
import { buildManualBalance } from "../../portfolio/snapshots.js";
import { buildManualTransaction } from "../../transactions/manual-entry.js";
import { bindDateInput, bindMoneyInput } from "../components/inputs.js";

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

export { ManualBalanceModal, ManualTransactionModal };
