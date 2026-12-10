// Settings: debts.

import { Notice, Setting } from "obsidian";
import { FILES } from "../../core/constants.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import { debtBalance, debtKey, debtLabel } from "../../debts/common.js";
import { remainingInstallments } from "../../debts/installment-debts.js";
import { isLoan, LOAN_TYPES, loanType } from "../../debts/loans.js";
import { ConfirmModal } from "../modals/confirm.js";

class DebtSettings {
  // Recurring bills, and the category each one's charges land in.

  // Debts, which are configuration in exactly the sense accounts are — they were
  // reachable only from the dashboard, so half the plugin's setup lived in one
  // place and half in another.
  async renderDebtSettings(containerEl) {
    containerEl = this.section(containerEl, "debts", "Debts & plans", this.countLabel((await readJSON(this.app, FILES.revolvingDebts, [])).length + (await readJSON(this.app, FILES.installmentDebts, [])).length, "debt"));
    containerEl.createEl("p", {
      text:
        "Credit card terms, BNPL plans and loans. Balances are derived from the ledger rather than typed, so editing " +
        "here changes the terms \u2014 use Edit Balance on the Debts tab to re-anchor what is actually owed.",
      cls: "budget-muted"
    });

    const revolving = await readJSON(this.app, FILES.revolvingDebts, []);
    const installment = await readJSON(this.app, FILES.installmentDebts, []);
    const transactions = await readJSON(this.app, FILES.transactions, []);

    const add = new Setting(containerEl);
    add.addButton((btn) =>
      btn.setButtonText("Add credit card terms").onClick(() => this.plugin.promptAddCreditCardTerms())
    );
    add.addButton((btn) => btn.setButtonText("Add BNPL plan").onClick(() => this.plugin.promptAddBNPL()));
    add.addButton((btn) => btn.setButtonText("Add loan").onClick(() => this.plugin.promptLoan()));

    if (!revolving.length && !installment.length) {
      containerEl.createEl("p", { text: "Nothing tracked yet.", cls: "budget-muted" });
      return;
    }

    const list = containerEl.createDiv({ cls: "budget-settings-cats" });
    const row = (d, kind) => {
      const el = list.createDiv({ cls: "budget-cat-row" });
      const textCol = el.createDiv({ cls: "budget-cat-text-col" });
      const nameLine = textCol.createDiv({ cls: "budget-cat-name" });
      nameLine.createSpan({ text: debtLabel(d) });
      nameLine.createSpan({
        text: kind === "cc" ? "credit card" : kind === "loan" ? LOAN_TYPES[loanType(d)].label.toLowerCase() : "BNPL",
        cls: "budget-badge budget-badge-transfer"
      });
      if (d.payment_category) {
        nameLine.createSpan({ text: d.payment_category, cls: "budget-badge budget-badge-empty" });
      }
      const bal = debtBalance(d, kind === "cc" ? transactions : null);
      const bits = [`$${bal.toFixed(2)} owed`];
      if (kind === "cc") {
        if (d.apr) bits.push(`${d.apr}% APR`);
        if (d.min_payment_due) bits.push(`$${d.min_payment_due.toFixed(2)} minimum`);
        if (d.due_date) bits.push(`due ${d.due_date}`);
      } else if (kind === "loan") {
        if (d.apr) bits.push(`${d.apr}% APR`);
        bits.push(`$${(d.installment_amount || 0).toFixed(2)}/mo`);
        if (d.next_due_date) bits.push(`${(d.applied_payments || []).length ? "next" : "first payment"} ${d.next_due_date}`);
        if (d.simplefin_id) bits.push("balance via SimpleFIN");
      } else {
        bits.push(`${remainingInstallments(d)} \u00d7 $${(d.installment_amount || 0).toFixed(2)}`);
        if (d.next_due_date) bits.push(`next ${d.next_due_date}`);
      }
      textCol.createDiv({ text: bits.join(" \u00b7 "), cls: "budget-cat-usage" });

      const btnCol = el.createDiv({ cls: "budget-cat-btn-col" });
      if (kind === "loan") {
        btnCol.createEl("button", { text: "Edit", cls: "budget-btn" }).onclick = () => this.plugin.promptLoan(d);
        btnCol.createEl("button", { text: "Close", cls: "budget-btn" }).onclick = () => this.plugin.promptCloseLoan(d);
        return;
      }
      if (kind === "bnpl") {
        const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
        edit.onclick = () => this.plugin.promptEditBNPL(d);
      }
      const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
      del.onclick = () => {
        const applied = (d.applied_payments || []).length;
        new ConfirmModal(this.app, {
          title: `Delete \u201c${debtLabel(d)}\u201d?`,
          body: [
            applied
              ? `${applied} applied payment${applied === 1 ? "" : "s"} recorded against it will be removed too, so its payment history is lost.`
              : "No payments have been applied to it yet.",
            "Transactions themselves are not deleted \u2014 only the debt and its links."
          ],
          onConfirm: async () => {
            const file = kind === "cc" ? FILES.revolvingDebts : FILES.installmentDebts;
            const all = await readJSON(this.app, file, []);
            await writeJSON(this.app, file, all.filter((x) => debtKey(x) !== debtKey(d)));
            new Notice(`Deleted ${debtLabel(d)}.`);
            await this.plugin.refreshAfterDataChange();
            this.display();
          }
        }).open();
      };
    };
    revolving.forEach((d) => row(d, "cc"));
    installment.forEach((d) => row(d, isLoan(d) ? "loan" : "bnpl"));
  }
}

export { DebtSettings };
