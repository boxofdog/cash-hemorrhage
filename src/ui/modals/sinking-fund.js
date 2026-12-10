// Adding or editing a sinking fund.

import { Modal, Notice, Setting } from "obsidian";
import { todayLocal } from "../../core/dates.js";
import { round2 } from "../../core/money.js";
import { bindMoneyInput, requireMoney } from "../components/inputs.js";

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

export { SinkingFundModal };
