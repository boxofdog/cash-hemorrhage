// Buy-now-pay-later plans, credit card terms, and a debt's balance.

import { Modal, Notice, Setting } from "obsidian";
import { parseMoneyInput, round2 } from "../../core/money.js";
import { debtBalance, debtLabel } from "../../debts/common.js";
import { cardBalanceState } from "../../debts/credit-cards.js";
import { remainingInstallments } from "../../debts/installment-debts.js";
import { bindDateInput, bindMoneyInput, requireMoney } from "../components/inputs.js";

class BNPLModal extends Modal {
  constructor(app, onSubmit, existing = null) {
    super(app);
    this.onSubmit = onSubmit;
    this.existing = existing;
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.existing;
    const isEdit = !!e;
    contentEl.createEl("h2", { text: isEdit ? `Edit BNPL plan: ${e.provider}` : "Add BNPL Plan" });

    const currentBalance = isEdit ? debtBalance(e) : 0;
    const appliedCount = isEdit ? (e.applied_payments || []).length : 0;

    const d = {
      provider: isEdit ? e.provider || "" : "",
      installment_amount: isEdit ? String(e.installment_amount || "") : "",
      remaining_installments: isEdit ? String(remainingInstallments(e)) : "",
      balance: isEdit ? currentBalance.toFixed(2) : "",
      frequency: isEdit ? e.frequency || "monthly" : "monthly",
      next_due_date: isEdit ? e.next_due_date || "" : "",
      hasDeferredRisk: isEdit ? !!(e.deferred_interest_risk && e.deferred_interest_risk.applies) : false,
      retroactive_apr: isEdit && e.deferred_interest_risk ? String(e.deferred_interest_risk.retroactive_apr || "") : "",
      payoff_deadline: isEdit && e.deferred_interest_risk ? e.deferred_interest_risk.payoff_deadline || "" : "",
      original_principal: isEdit && e.deferred_interest_risk ? String(e.deferred_interest_risk.original_principal || "") : ""
    };

    new Setting(contentEl)
      .setName("Provider / item")
      .setDesc("e.g. \u201cAffirm \u2014 Sofa\u201d or \u201cKlarna \u2014 TikTok Shop\u201d")
      .addText((t) => t.setValue(d.provider).onChange((v) => (d.provider = v)));

    contentEl.createEl("h3", { text: "Balance", cls: "budget-modal-section" });
    contentEl.createEl("p", {
      text: "Change the installment amount or count and the total updates. Or type the true total directly and the count is recalculated.",
      cls: "budget-muted"
    });

    let amtInput, cntInput, balInput, balText;
    let editingBalanceDirectly = false;

    // Only for the live installment/total arithmetic while typing, where a half-
    // typed figure should count as zero. Saving goes through requireMoney.
    const num = (v) => {
      const r = parseMoneyInput(v);
      return r.ok && !r.empty ? r.value : 0;
    };

    const syncFromParts = () => {
      if (editingBalanceDirectly) return;
      const total = num(d.installment_amount) * num(d.remaining_installments);
      d.balance = total.toFixed(2);
      if (balInput) {
        balInput.value = d.balance;
        if (balText) balText.moneyCheck();
      }
    };
    const syncFromBalance = () => {
      const amt = num(d.installment_amount);
      if (amt <= 0) return;
      const cnt = Math.ceil(num(d.balance) / amt);
      d.remaining_installments = String(cnt);
      if (cntInput) cntInput.value = d.remaining_installments;
    };

    const amtSetting = new Setting(contentEl).setName("Installment amount");
    amtSetting.addText((t) => {
      amtInput = t.inputEl;
      bindMoneyInput(t, amtSetting);
      t.setValue(d.installment_amount).onChange((v) => {
        d.installment_amount = v;
        syncFromParts();
      });
    });

    new Setting(contentEl)
      .setName("Remaining installments")
      .addText((t) => {
        cntInput = t.inputEl;
        t.setValue(d.remaining_installments).onChange((v) => {
          d.remaining_installments = v;
          syncFromParts();
        });
      });

    const balSetting = new Setting(contentEl)
      .setName("Total balance owed")
      .setDesc(
        isEdit && appliedCount
          ? `Tracker shows $${currentBalance.toFixed(2)} (anchor minus ${appliedCount} applied payment${appliedCount === 1 ? "" : "s"}). Changing this sets a new baseline and clears that history.`
          : "The exact amount still owed on this plan right now."
      );
    // Added after the Setting exists: the field's live message needs the Setting
    // itself, and inside its own constructor chain it isn't assigned yet.
    balSetting.addText((t) => {
      balInput = t.inputEl;
      balText = bindMoneyInput(t, balSetting);
      t.setValue(d.balance).onChange((v) => {
        editingBalanceDirectly = true;
        d.balance = v;
        syncFromBalance();
        editingBalanceDirectly = false;
      });
    });

    contentEl.createEl("h3", { text: "Schedule", cls: "budget-modal-section" });

    new Setting(contentEl).setName("Frequency").addDropdown((dd) =>
      dd
        .addOption("monthly", "Monthly")
        .addOption("biweekly", "Biweekly")
        .setValue(d.frequency)
        .onChange((v) => (d.frequency = v))
    );

    new Setting(contentEl)
      .setName("Next due date")
      .addText((t) => bindDateInput(t, d.next_due_date).onChange((v) => (d.next_due_date = v)));

    contentEl.createEl("h3", { text: "Deferred interest", cls: "budget-modal-section" });

    const riskFields = contentEl.createDiv();
    const toggleRiskFields = () => {
      riskFields.style.display = d.hasDeferredRisk ? "" : "none";
    };

    new Setting(contentEl)
      .setName("Has a deferred-interest cliff?")
      .setDesc("0% only if paid off by a deadline \u2014 miss it and interest applies retroactively to the original amount.")
      .addToggle((tg) =>
        tg.setValue(d.hasDeferredRisk).onChange((v) => {
          d.hasDeferredRisk = v;
          toggleRiskFields();
        })
      );
    contentEl.appendChild(riskFields);

    const aprSetting = new Setting(riskFields).setName("Retroactive APR (%)");
    aprSetting.addText((t) =>
      bindMoneyInput(t, aprSetting, { percent: true }).setValue(d.retroactive_apr).onChange((v) => (d.retroactive_apr = v))
    );
    new Setting(riskFields)
      .setName("Payoff deadline")
      .addText((t) => bindDateInput(t, d.payoff_deadline).onChange((v) => (d.payoff_deadline = v)));
    const principalSetting = new Setting(riskFields)
      .setName("Original principal")
      .setDesc("What interest would be charged on if the deadline is missed.");
    principalSetting.addText((t) =>
      bindMoneyInput(t, principalSetting).setValue(d.original_principal).onChange((v) => (d.original_principal = v))
    );
    toggleRiskFields();

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(isEdit ? "Save changes" : "Add plan")
        .setCta()
        .onClick(() => {
          if (!d.provider.trim()) {
            new Notice("Give the plan a provider / item name.");
            return;
          }
          const amt = requireMoney(d.installment_amount, "Installment amount");
          if (amt == null) return;
          if (amt <= 0) {
            new Notice("Installment amount must be greater than 0.");
            return;
          }
          const bal = requireMoney(d.balance, "Total balance owed", { optional: true });
          if (bal == null) return;
          if (d.hasDeferredRisk && !d.payoff_deadline.trim()) {
            new Notice("A deferred-interest plan needs a payoff deadline.");
            return;
          }

          const plan = {
            provider: d.provider.trim(),
            installment_amount: round2(amt),
            frequency: d.frequency,
            remaining_installments: parseInt(d.remaining_installments) || 0,
            next_due_date: d.next_due_date.trim()
          };
          if (d.hasDeferredRisk) {
            const apr = requireMoney(d.retroactive_apr, "Retroactive APR", { percent: true, optional: true });
            if (apr == null) return;
            const principal = requireMoney(d.original_principal, "Original principal", { optional: true });
            if (principal == null) return;
            plan.deferred_interest_risk = {
              applies: true,
              retroactive_apr: apr,
              payoff_deadline: d.payoff_deadline.trim(),
              original_principal: principal
            };
          }
          this.close();
          // balanceChanged tells the caller whether to reset the anchor/ledger
          this.onSubmit(plan, round2(bal), isEdit ? Math.abs(bal - currentBalance) > 0.005 : true);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class AddRevolvingDebtModal extends Modal {
  constructor(app, creditCardAccounts, onSubmit) {
    super(app);
    this.creditCardAccounts = creditCardAccounts;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Add Credit Card Terms" });

    if (this.creditCardAccounts.length === 0) {
      contentEl.createEl("p", {
        text: "No credit card accounts found yet — run 'Add Account' first and set its type to Credit Card."
      });
      return;
    }

    const data = {
      account_id: this.creditCardAccounts[0].id,
      current_balance: "",
      statement_balance: "",
      apr: "",
      min_payment_due: "",
      due_date: ""
    };

    new Setting(contentEl).setName("Which credit card").addDropdown((d) => {
      this.creditCardAccounts.forEach((a) => d.addOption(a.id, `${a.institution} (${a.id})`));
      d.onChange((v) => (data.account_id = v));
    });
    const moneySetting = (name, key, opts = {}, desc = null) => {
      const setting = new Setting(contentEl).setName(name);
      if (desc) setting.setDesc(desc);
      setting.addText((t) => bindMoneyInput(t, setting, opts).onChange((v) => (data[key] = v)));
    };
    moneySetting("Current balance", "current_balance");
    moneySetting(
      "Statement balance",
      "statement_balance",
      {},
      "What was owed as of the last statement — this is what your minimum payment is based on"
    );
    moneySetting("APR (%)", "apr", { percent: true });
    moneySetting("Minimum payment due", "min_payment_due");
    new Setting(contentEl)
      .setName("Due date")
      .addText((t) => bindDateInput(t, data.due_date).onChange((v) => (data.due_date = v)));

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save")
        .setCta()
        .onClick(() => {
          const current = requireMoney(data.current_balance, "Current balance", { optional: true });
          if (current == null) return;
          const statement = requireMoney(data.statement_balance, "Statement balance", { optional: true });
          if (statement == null) return;
          const apr = requireMoney(data.apr, "APR", { percent: true, optional: true });
          if (apr == null) return;
          const minimum = requireMoney(data.min_payment_due, "Minimum payment due", { optional: true });
          if (minimum == null) return;
          this.close();
          this.onSubmit({
            account_id: data.account_id,
            current_balance: current,
            statement_balance: statement,
            apr,
            min_payment_due: minimum,
            due_date: data.due_date
          });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class EditBalanceModal extends Modal {
  constructor(app, debt, onSubmit, transactions = null) {
    super(app);
    this.debt = debt;
    this.onSubmit = onSubmit;
    this.transactions = transactions;
  }
  onOpen() {
    const { contentEl } = this;
    const d = this.debt;
    const isInstallment = !!d.provider;
    contentEl.createEl("h2", { text: `Edit balance: ${debtLabel(d)}` });

    const appliedCount = (d.applied_payments || []).length;
    const cardState = !isInstallment && this.transactions ? cardBalanceState(d, this.transactions) : null;
    const shown = cardState ? cardState.balance : debtBalance(d);

    contentEl.createEl("p", {
      text:
        `Tracker currently shows $${shown.toFixed(2)}` +
        (cardState && cardState.derived
          ? ` (anchor $${cardState.anchor.toFixed(2)} from ${cardState.since}, plus $${cardState.charges.toFixed(2)} charged and less $${cardState.payments.toFixed(2)} paid since).`
          : appliedCount
            ? ` (anchor $${d.balance_anchor.amount.toFixed(2)} minus ${appliedCount} applied payment${appliedCount === 1 ? "" : "s"}).`
            : ".") +
        " Saving here resets the baseline to whatever you enter and clears the applied-payment history, so the tracker matches reality again.",
      cls: "budget-muted"
    });

    if (cardState) {
      contentEl.createEl("p", {
        text:
          "Enter the balance your card shows right now. It re-anchors to today, so only activity imported " +
          "after today counts toward it \u2014 anything already in that figure won't be added again.",
        cls: "budget-muted budget-apply-scope"
      });
    }

    let value = String(shown.toFixed(2));
    let installments = String(remainingInstallments(d));
    let balanceText = null;

    if (isInstallment) {
      new Setting(contentEl)
        .setName("Remaining installments")
        .setDesc(`At $${(d.installment_amount || 0).toFixed(2)} each.`)
        .addText((t) =>
          t.setValue(installments).onChange((v) => {
            installments = v;
            const n = parseInt(v);
            if (!isNaN(n)) {
              value = String((n * (d.installment_amount || 0)).toFixed(2));
              // The balance field shows what Save will store. It used to keep
              // showing the old figure while Save quietly used the new one.
              if (balanceText) {
                balanceText.setValue(value);
                balanceText.moneyCheck();
              }
            }
          })
        );
    }

    const balanceSetting = new Setting(contentEl).setName(
      isInstallment ? "Or set the remaining balance directly" : "Current balance owed"
    );
    balanceSetting.addText((t) => {
      balanceText = bindMoneyInput(t, balanceSetting).setValue(value).onChange((v) => (value = v));
    });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save balance")
        .setCta()
        .onClick(() => {
          const n = requireMoney(value, "Balance");
          if (n == null) return;
          this.close();
          this.onSubmit(round2(n));
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

export { AddRevolvingDebtModal, BNPLModal, EditBalanceModal };
