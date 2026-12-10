// Adding, editing and closing a loan.

import { Modal, Notice, Setting } from "obsidian";
import { formatChartDate, normalizeDate, todayLocal } from "../../core/dates.js";
import { parseMoneyInput, round2 } from "../../core/money.js";
import { debtLabel } from "../../debts/common.js";
import { LOAN_TYPES, loanState } from "../../debts/loans.js";
import { displayMerchant } from "../../transactions/categorization.js";
import { bindDateInput, bindMoneyInput, requireMoney } from "../components/inputs.js";

// Handles both creating and editing a BNPL plan. Installment amount, count and
// total balance are kept in sync live: editing any two updates the third.
// A loan: what it is, what's owed and since when, the rate, the payment and
// when it's due, and — optionally — the lender's SimpleFIN account for its
// balance. The things most loans never change (what it's worth, the category
// its payments are filed under, whether spare cash goes toward it) are folded
// under More. `sfChoices` are SimpleFIN accounts from the last sync.
class LoanModal extends Modal {
  constructor(app, { existing = null, prefill = null, sfChoices = [] } = {}, onSubmit) {
    super(app);
    this.existing = existing;
    this.prefill = prefill;
    this.sfChoices = sfChoices || [];
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.existing || this.prefill || {};
    const isEdit = !!(this.existing && this.existing.id);
    const started = isEdit && (this.existing.applied_payments || []).length > 0;
    contentEl.createEl("h2", { text: isEdit ? `Edit ${debtLabel(this.existing)}` : "Add a loan" });
    const anchor = e.balance_anchor || {};
    const d = {
      type: LOAN_TYPES[e.loan_type] ? e.loan_type : "car",
      name: e.provider || "",
      balance: isEdit ? String(loanState(this.existing).balance) : anchor.amount != null ? String(anchor.amount) : "",
      asOf: isEdit ? todayLocal() : anchor.date || todayLocal(),
      apr: e.apr != null ? String(e.apr) : "",
      payment: e.installment_amount != null ? String(e.installment_amount) : "",
      escrow: e.escrow ? String(e.escrow) : "",
      due: e.next_due_date || "",
      category: e.payment_category || "",
      value: e.estimated_value ? String(e.estimated_value) : "",
      sf: e.simplefin_id || "",
      extra: typeof e.extra_payments === "boolean" ? e.extra_payments : null
    };
    // Compared as numbers: the field tidies "24788.47" to "24,788.47" when you
    // leave it, and that isn't a change.
    const startBalance = parseMoneyInput(d.balance, {}).ok ? round2(parseMoneyInput(d.balance, {}).value || 0) : null;
    let escrowSetting = null;
    let categoryText = null;
    let extraToggle = null;

    new Setting(contentEl).setName("Type").addDropdown((dd) => {
      Object.entries(LOAN_TYPES).forEach(([k, v]) => dd.addOption(k, v.label));
      dd.setValue(d.type).onChange((v) => {
        const before = LOAN_TYPES[d.type];
        d.type = v;
        if (escrowSetting) escrowSetting.settingEl.toggleClass("budget-hidden", v !== "mortgage");
        // Defaults follow the type until you've changed them yourself.
        if (!d.category || d.category === before.category) {
          d.category = LOAN_TYPES[v].category;
          if (categoryText) categoryText.setValue(d.category);
        }
        if (d.extra === null && extraToggle) extraToggle.setValue(LOAN_TYPES[v].extra);
      });
    });
    new Setting(contentEl)
      .setName("Name")
      .addText((t) => t.setPlaceholder("e.g. Credit union auto loan").setValue(d.name).onChange((v) => (d.name = v)));
    const balSetting = new Setting(contentEl)
      .setName("Balance")
      .setDesc(isEdit ? "What you owe now. Change it only to correct it." : "What you owe. For a new loan, the amount financed.");
    balSetting.addText((t) => bindMoneyInput(t, balSetting).setValue(d.balance).onChange((v) => (d.balance = v)));
    new Setting(contentEl)
      .setName("As of")
      .setDesc(isEdit ? "Only used if you change the balance." : "The funding date, or your last payment date if you're already paying it. Interest counts from here.")
      .addText((t) => bindDateInput(t, d.asOf).onChange((v) => (d.asOf = v)));
    const aprSetting = new Setting(contentEl).setName("APR (%)");
    aprSetting.addText((t) => bindMoneyInput(t, aprSetting, { percent: true }).setValue(d.apr).onChange((v) => (d.apr = v)));
    const paySetting = new Setting(contentEl).setName("Monthly payment");
    paySetting.addText((t) => bindMoneyInput(t, paySetting).setValue(d.payment).onChange((v) => (d.payment = v)));
    escrowSetting = new Setting(contentEl)
      .setName("Escrow in that payment")
      .setDesc("Taxes and insurance collected with the payment. They don't lower the balance.");
    escrowSetting.addText((t) => bindMoneyInput(t, escrowSetting).setValue(d.escrow).onChange((v) => (d.escrow = v)));
    escrowSetting.settingEl.toggleClass("budget-hidden", d.type !== "mortgage");
    new Setting(contentEl)
      .setName(started ? "Next payment" : "First payment")
      .setDesc(started ? "" : "Nothing is set aside for it until the pay period this falls in.")
      .addText((t) => bindDateInput(t, d.due).onChange((v) => (d.due = v)));

    const choices = this.sfChoices.slice();
    if (d.sf && !choices.some((c) => c.id === d.sf)) choices.unshift({ id: d.sf, label: `${d.sf} (not in the last sync)` });
    new Setting(contentEl)
      .setName("Balance from SimpleFIN")
      .setDesc(
        choices.length
          ? "The lender's own balance at each sync. Not linked, the balance is worked out from your payments."
          : "No SimpleFIN accounts yet. To use the lender's balance, add the lender in SimpleFIN Bridge, sync, then edit the loan."
      )
      .addDropdown((dd) => {
        dd.addOption("", "Not linked — calculate it");
        choices.forEach((c) => dd.addOption(c.id, c.label));
        dd.setValue(d.sf).onChange((v) => (d.sf = v));
      });

    const more = contentEl.createEl("details", { cls: "budget-loan-more" });
    more.createEl("summary", { text: "More" });
    const valueSetting = new Setting(more).setName("What it's worth (optional)").setDesc("For equity: worth less owed. Update it now and then.");
    valueSetting.addText((t) => bindMoneyInput(t, valueSetting).setValue(d.value).onChange((v) => (d.value = v)));
    new Setting(more)
      .setName("Payment category")
      .setDesc("Its payments are filed under this, so Apply Payment can find them.")
      .addText((t) => {
        categoryText = t;
        t.setValue(d.category || LOAN_TYPES[d.type].category).onChange((v) => (d.category = v));
      });
    if (!d.category) d.category = LOAN_TYPES[d.type].category;
    new Setting(more)
      .setName("Put spare cash toward it")
      .setDesc("In Debt Reduction, ranked by APR after higher-rate debts.")
      .addToggle((tg) => {
        extraToggle = tg;
        tg.setValue(d.extra === null ? LOAN_TYPES[d.type].extra : d.extra).onChange((v) => (d.extra = v));
      });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(isEdit ? "Save" : "Add loan")
        .setCta()
        .onClick(() => {
          if (!d.name.trim()) {
            new Notice("Give the loan a name.");
            return;
          }
          const balance = requireMoney(d.balance, "Balance");
          if (balance == null) return;
          const apr = requireMoney(d.apr, "APR", { percent: true, optional: true });
          if (apr == null) return;
          const payment = requireMoney(d.payment, "Monthly payment");
          if (payment == null) return;
          if (!(payment > 0)) {
            new Notice("The monthly payment has to be more than $0.");
            return;
          }
          const escrow = d.type === "mortgage" ? requireMoney(d.escrow, "Escrow", { optional: true }) : 0;
          if (escrow == null) return;
          if (escrow >= payment) {
            new Notice("Escrow has to be less than the whole payment.");
            return;
          }
          const value = requireMoney(d.value, "What it's worth", { optional: true });
          if (value == null) return;
          const due = normalizeDate(String(d.due || "").trim());
          if (!/^\d{4}-\d{2}-\d{2}$/.test(due || "")) {
            new Notice(`Pick the ${started ? "next" : "first"} payment date.`);
            return;
          }
          const asOf = normalizeDate(String(d.asOf || "").trim()) || todayLocal();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
            new Notice("Pick the date the balance is from.");
            return;
          }
          this.close();
          this.onSubmit({
            loan_type: d.type,
            name: d.name.trim(),
            balance: round2(balance),
            balanceChanged: !isEdit || round2(balance) !== startBalance,
            asOf,
            apr: round2(apr),
            payment: round2(payment),
            escrow: round2(escrow || 0),
            due,
            category: (d.category || LOAN_TYPES[d.type].category).trim(),
            value: value > 0 ? round2(value) : null,
            simplefin_id: d.sf || null,
            extra: d.extra
          });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// How a loan ends. Sold: what it sold for, the payoff and costs, and what came
// to you (or what you covered). Traded in: its trade-in value against the
// payoff, carried into the next loan. Refinanced: the payoff the new loan
// starts from. Paid off: just the date. For a sale, the money that moved can be
// picked out so it's filed right — proceeds aren't income, a shortfall is a
// payment on the loan. `candidates(sign, amount, date)` supplies the choices.
class CloseLoanModal extends Modal {
  constructor(app, loan, { candidates = () => [], rules = [] } = {}, onSubmit, onDelete = null) {
    super(app);
    this.loan = loan;
    this.candidates = candidates;
    this.rules = rules;
    this.onSubmit = onSubmit;
    this.onDelete = onDelete;
  }
  onOpen() {
    const { contentEl } = this;
    const this_ = this;
    const loan = this.loan;
    const balance = loanState(loan).balance;
    contentEl.createEl("h2", { text: `Close ${debtLabel(loan)}` });
    const d = { reason: "sold", date: todayLocal(), price: "", payoff: balance ? String(balance) : "", fees: "", tx: null };
    const shown = { price: ["sold", "traded"], payoff: ["sold", "traded", "refinanced"], fees: ["sold"] };
    const settings = {};
    const refresh = () => {
      Object.entries(shown).forEach(([k, reasons]) => settings[k] && settings[k].settingEl.toggleClass("budget-hidden", !reasons.includes(d.reason)));
      if (settings.price) settings.price.nameEl && settings.price.setName(d.reason === "traded" ? "Trade-in value" : "Sold for");
      drawResult();
    };
    new Setting(contentEl).setName("What happened").addDropdown((dd) => {
      [["sold", "Sold it"], ["traded", "Traded it in"], ["refinanced", "Refinanced"], ["paid", "Paid it off"]].forEach(([k, v]) => dd.addOption(k, v));
      dd.setValue(d.reason).onChange((v) => {
        d.reason = v;
        d.tx = null;
        refresh();
      });
    });
    new Setting(contentEl).setName("Date").addText((t) => bindDateInput(t, d.date).onChange((v) => ((d.date = v), drawResult())));
    settings.price = new Setting(contentEl).setName("Sold for");
    settings.price.addText((t) => bindMoneyInput(t, settings.price).onChange((v) => ((d.price = v), drawResult())));
    settings.payoff = new Setting(contentEl).setName("Payoff amount").setDesc("What the lender needed to close it, from their payoff quote.");
    settings.payoff.addText((t) => bindMoneyInput(t, settings.payoff).setValue(d.payoff).onChange((v) => ((d.payoff = v), drawResult())));
    settings.fees = new Setting(contentEl).setName("Selling costs (optional)");
    settings.fees.addText((t) => bindMoneyInput(t, settings.fees).onChange((v) => ((d.fees = v), drawResult())));

    const resultEl = contentEl.createDiv({ cls: "budget-loan-result" });
    const pickEl = contentEl.createDiv({ cls: "budget-loan-pick" });
    const num = (v) => {
      const r = parseMoneyInput(v, {});
      return r.ok && !r.empty ? r.value : null;
    };
    const outcome = () => {
      const price = num(d.price);
      const payoff = num(d.payoff);
      const fees = num(d.fees) || 0;
      if (d.reason === "sold" && price != null && payoff != null) return round2(price - payoff - fees);
      if (d.reason === "traded" && price != null && payoff != null) return round2(price - payoff);
      return null;
    };
    const money = (v) => `$${Math.abs(v).toFixed(2)}`;
    function drawResult() {
      resultEl.empty();
      pickEl.empty();
      const r = outcome();
      if (d.reason !== "sold") d.tx = null;
      if (r == null) {
        d.tx = null;
        return;
      }
      resultEl.setText(
        d.reason === "sold"
          ? r >= 0
            ? `${money(r)} to you.`
            : `You covered ${money(r)} — it sold for less than was owed.`
          : r >= 0
            ? `${money(r)} toward the next one.`
            : `${money(r)} owed on it carries into the next loan.`
      );
      if (d.reason !== "sold" || Math.abs(r) < 0.005) {
        d.tx = null;
        return;
      }
      // The money that moved, so it's filed as what it is.
      const list = this_.candidates(r > 0 ? 1 : -1, Math.abs(r), d.date);
      // A pick that's no longer on the list (the result changed sign) isn't a pick.
      if (d.tx && !list.some((t) => t.id === d.tx)) d.tx = null;
      if (!list.length) return;
      pickEl.createDiv({ text: r > 0 ? "Which deposit was it?" : "Which payment covered it?", cls: "budget-loan-pick-title" });
      const none = pickEl.createEl("label", { cls: "budget-loan-pick-row" });
      const noneInput = none.createEl("input", { attr: { type: "radio", name: "budget-loan-pick" } });
      noneInput.checked = !d.tx;
      noneInput.onchange = () => (d.tx = null);
      none.createSpan({ text: "None of these / not yet" });
      list.forEach((t) => {
        const row = pickEl.createEl("label", { cls: "budget-loan-pick-row" });
        const input = row.createEl("input", { attr: { type: "radio", name: "budget-loan-pick" } });
        input.checked = d.tx === t.id;
        input.onchange = () => (d.tx = t.id);
        row.createSpan({ text: `${t.date} · ${displayMerchant(t.merchant_raw, this_.rules)} · ${t.amount > 0 ? "+" : "-"}$${Math.abs(t.amount).toFixed(2)}` });
      });
    }
    refresh();

    const btnRow = contentEl.createDiv({ cls: "budget-modal-btn-row" });
    if (this.onDelete) {
      const del = btnRow.createEl("button", { text: "Added by mistake? Delete it", cls: "budget-link-btn budget-loan-delete" });
      del.onclick = () => {
        this.close();
        this.onDelete();
      };
    }
    const go = btnRow.createEl("button", { text: "Close loan", cls: "mod-cta" });
    go.onclick = () => {
      const date = normalizeDate(String(d.date || "").trim());
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
        new Notice("Pick the date.");
        return;
      }
      const price = d.reason === "sold" || d.reason === "traded" ? requireMoney(d.price, d.reason === "traded" ? "Trade-in value" : "Sold for") : null;
      if ((d.reason === "sold" || d.reason === "traded") && price == null) return;
      const payoff = d.reason !== "paid" ? requireMoney(d.payoff, "Payoff amount") : null;
      if (d.reason !== "paid" && payoff == null) return;
      const fees = d.reason === "sold" ? requireMoney(d.fees, "Selling costs", { optional: true }) : 0;
      if (fees == null) return;
      this.close();
      this.onSubmit({
        reason: d.reason,
        date,
        price: price != null ? round2(price) : null,
        payoff: payoff != null ? round2(payoff) : null,
        fees: round2(fees || 0),
        result: d.reason === "sold" ? round2(price - payoff - (fees || 0)) : d.reason === "traded" ? round2(price - payoff) : null,
        txId: d.reason === "sold" ? d.tx : null
      });
    };
  }
  onClose() {
    this.contentEl.empty();
  }
}

// One line for a closed loan, from how it ended.
function closedLoanSummary(rec) {
  const c = (rec && rec.closed) || {};
  const m = (v) => `$${Math.abs(Number(v) || 0).toFixed(2)}`;
  const when = c.date ? formatChartDate(c.date) : "";
  if (c.reason === "sold") {
    return [`Sold ${when} for ${m(c.price)}`, `paid off ${m(c.payoff)}`, c.fees ? `${m(c.fees)} in costs` : null, c.result >= 0 ? `${m(c.result)} to you` : `you covered ${m(c.result)}`]
      .filter(Boolean)
      .join(" · ");
  }
  if (c.reason === "traded") {
    return [`Traded in ${when} for ${m(c.price)}`, `paid off ${m(c.payoff)}`, c.result >= 0 ? `${m(c.result)} toward the next one` : `${m(c.result)} rolled into the next loan`].join(" · ");
  }
  if (c.reason === "refinanced") return `Refinanced ${when} · paid off ${m(c.payoff)}`;
  return `Paid off ${when}`;
}

export { closedLoanSummary, CloseLoanModal, LoanModal };
