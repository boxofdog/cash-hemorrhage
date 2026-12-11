// Entering a paycheck, and what to do when one comes early.

import { Modal, Notice, Setting } from "obsidian";
import { validateNextPayday } from "../../budget/pay-schedule.js";
import { formatShortDate, todayLocal } from "../../core/dates.js";
import { parseMoneyInput } from "../../core/money.js";
import { displayMerchant } from "../../transactions/categorization.js";
import { guessMerchantKey } from "../../transactions/merchants.js";
import { bindDateInput, bindMoneyInput, requireMoney } from "../components/inputs.js";

class PaycheckModal extends Modal {
  constructor(app, onSubmit, prefill = {}) {
    super(app);
    this.onSubmit = onSubmit;
    this.prefill = prefill;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Enter Paycheck" });

    const detected = this.prefill.detectedPaycheck || null;
    const scheduled = this.prefill.scheduledNextPayday || null;
    const deposits = this.prefill.recentDeposits || [];
    const rules = this.prefill.rules || [];
    // A deposit already filed as a paycheck in this period is this paycheck.
    // An unfiled one is only picked by the user: choosing it files it as
    // Paycheck, and that shouldn't happen to a refund because it was newest.
    let chosen = deposits.find((t) => t.resolved_category === "Paycheck") || null;
    let amount = chosen ? chosen.amount.toFixed(2) : detected ? detected.amount.toFixed(2) : "";
    let nextPayday = scheduled || "";
    let checking = this.prefill.checkingBalance != null ? String(this.prefill.checkingBalance) : "";
    let alreadyDeposited = true;
    let amountText = null;
    let hint = null;
    const radios = [];

    const choose = (t, { fill = true } = {}) => {
      chosen = t;
      radios.forEach((r) => {
        r.input.checked = r.tx === t;
        r.row.toggleClass("budget-apply-chosen", r.tx === t && !!t);
      });
      // The last-paycheck hint describes an amount a picked deposit replaces.
      if (hint) hint.style.display = t ? "none" : "";
      if (t && fill) {
        amount = t.amount.toFixed(2);
        if (amountText) {
          amountText.setValue(amount);
          amountText.moneyCheck();
        }
      }
    };

    if (deposits.length) {
      contentEl.createEl("p", {
        text: "Recent deposits to checking. Pick the one that's this paycheck and it's filed as Paycheck:",
        cls: "budget-muted budget-apply-scope"
      });
      const list = contentEl.createDiv({ cls: "budget-apply-list budget-deposit-list" });
      const addRow = (t) => {
        const row = list.createEl("label", { cls: "budget-apply-row budget-deposit-row" });
        const input = row.createEl("input", { type: "radio" });
        input.name = "budget-paycheck-deposit";
        input.onchange = () => {
          if (input.checked) choose(t);
        };
        radios.push({ tx: t, input, row });
        const label = row.createDiv({ cls: "budget-apply-label" });
        if (t) {
          label.createDiv({ text: displayMerchant(t.merchant_raw, rules) || "Deposit" }).setAttr("title", t.merchant_raw || "");
          const meta = label.createDiv({ cls: "budget-apply-meta" });
          meta.createSpan({ text: t.date });
          meta.createSpan({ text: t.resolved_category || "Uncategorized" });
          if (t.pending) meta.createSpan({ text: "pending" });
          row.createSpan({ text: `+$${t.amount.toFixed(2)}`, cls: "budget-amount budget-positive" });
        } else {
          label.createDiv({ text: "None of these" });
        }
      };
      deposits.forEach(addRow);
      addRow(null);
      choose(chosen, { fill: false });
    }

    if (detected) {
      hint = contentEl.createEl("p", {
        text: `Auto-filled from your most recent Paycheck transaction: $${detected.amount.toFixed(2)} on ${detected.date} (${guessMerchantKey(detected.merchant_raw)}). Change it if this check differs.`,
        cls: "budget-muted budget-autodetect-hint"
      });
      if (chosen) hint.style.display = "none";
    }

    const amountSetting = new Setting(contentEl).setName("Paycheck amount");
    amountSetting.addText((t) => {
      amountText = bindMoneyInput(t, amountSetting)
        .setValue(amount)
        .onChange((v) => {
          amount = v;
          // A typed amount that isn't the chosen deposit's means it isn't that
          // deposit. (The field tidies to "1,748.95" on leaving, which still is.)
          if (!chosen) return;
          const r = parseMoneyInput(v);
          if (!r.ok || r.empty || Math.abs(r.value - chosen.amount) > 0.005) choose(null, { fill: false });
        });
    });
    if (detected) {
      amountSetting.addExtraButton((b) =>
        b
          .setIcon("rotate-ccw")
          .setTooltip("Reset to detected amount")
          .onClick(() => {
            amount = detected.amount.toFixed(2);
            if (chosen && Math.abs(chosen.amount - detected.amount) > 0.005) choose(null, { fill: false });
            if (amountText) {
              amountText.setValue(amount);
              amountText.moneyCheck();
            }
          })
      );
    }

    new Setting(contentEl)
      .setName("Has this paycheck already hit your checking account?")
      .setDesc(
        "On = your checking balance below already includes it, so it won't be added twice. " +
          "Off = you're entering it ahead of time and your balance below doesn't include it yet."
      )
      .addToggle((tg) => tg.setValue(true).onChange((v) => (alreadyDeposited = v)));

    const checkingSetting = new Setting(contentEl)
      .setName("Current checking balance")
      .setDesc("Your actual balance right now, whatever the account says today.");
    checkingSetting.addText((t) =>
      bindMoneyInput(t, checkingSetting, { allowNegative: true }).setValue(checking).onChange((v) => (checking = v))
    );

    const paydaySetting = new Setting(contentEl).setName("Next expected payday");
    if (scheduled) {
      paydaySetting.setDesc(
        `Filled in from your pay schedule (${this.prefill.scheduleLabel}). Only change this for an off-cycle check.`
      );
    } else {
      paydaySetting.setDesc("Set a pay schedule in Settings and this fills itself in from now on.");
    }
    paydaySetting.addText((t) => bindDateInput(t, nextPayday).onChange((v) => (nextPayday = v)));
    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Calculate")
        .setCta()
        .onClick(() => {
          // Your schedule's own payday is never a typo, however far off.
          const error = validateNextPayday(nextPayday, todayLocal(), nextPayday === scheduled ? 62 : 35);
          if (error) {
            new Notice(error, 6000);
            return; // keep the modal open so the value can be corrected
          }
          // Blank still means zero, as it always has. A typo no longer does.
          const paycheckAmount = requireMoney(amount, "Paycheck amount", { optional: true });
          if (paycheckAmount == null) return;
          const checkingBalance = requireMoney(checking, "Checking balance", { allowNegative: true, optional: true });
          if (checkingBalance == null) return;
          this.close();
          this.onSubmit({
            paycheckAmount,
            checkingBalance,
            alreadyDeposited,
            nextPaydayStr: nextPayday,
            deposit: chosen
          });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// Asked when a paycheck comes before its payday: move your pay schedule to that
// day, or keep the paydays you have. Each answer shows the paydays it leads to.
// Closing it enters nothing.
class IrregularPaycheckModal extends Modal {
  constructor(app, choices, onChoose) {
    super(app);
    this.choices = choices;
    this.onChoose = onChoose;
  }
  onOpen() {
    const { contentEl } = this;
    const { payDate, upcoming, reset, keep } = this.choices;
    contentEl.createEl("h2", { text: "Irregular paycheck" });
    contentEl.createEl("p", { text: `Paid ${formatShortDate(payDate)}, before your ${formatShortDate(upcoming)} payday.`, cls: "budget-muted" });
    [["reset", reset, "Reset schedule"], ["keep", keep, "Keep pay periods"]].filter(([, choice]) => choice).forEach(([key, choice, label]) =>
      new Setting(contentEl)
        .setName(`Next paydays ${choice.paydays.filter(Boolean).map(formatShortDate).join(" and ")}`)
        .addButton((b) =>
          b.setButtonText(label).onClick(() => {
            this.close();
            this.onChoose(key);
          })
        )
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

export { IrregularPaycheckModal, PaycheckModal };
