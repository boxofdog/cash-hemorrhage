// Fixed bills: adding one, picking one, and marking it paid.

import { Modal, Notice, Setting, FuzzySuggestModal } from "obsidian";
import { isRollingExpense } from "../../budget/fixed-expenses.js";
import { isISODateString, normalizeDate } from "../../core/dates.js";
import { round2 } from "../../core/money.js";
import { displayMerchant } from "../../transactions/categorization.js";
import { sortCategoriesByUse } from "../../transactions/category-order.js";
import { bindDateInput, bindMoneyInput, requireMoney } from "../components/inputs.js";

class AddFixedExpenseModal extends Modal {
  constructor(app, onSubmit, existing = null, categoryNames = []) {
    super(app);
    this.onSubmit = onSubmit;
    this.existing = existing;
    this.categoryNames = categoryNames;
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.existing;
    contentEl.createEl("h2", { text: e ? `Edit: ${e.name}` : "Add Fixed Expense" });
    const data = e
      ? {
          name: e.name || "",
          amount: String(e.amount ?? ""),
          expense_type: isRollingExpense(e) ? "rolling" : "monthly",
          due_day_of_month: e.due_day_of_month ? String(e.due_day_of_month) : "",
          next_due_date: e.next_due_date || "",
          interval_days: e.interval_days ? String(e.interval_days) : "",
          payment_category: e.payment_category || "",
          payment_category_learned: !!e.payment_category_learned,
          flagged: !!e.flagged_for_review
        }
      : {
      name: "",
      amount: "",
      expense_type: "monthly",
      due_day_of_month: "",
      next_due_date: "",
      interval_days: "",
      payment_category: "",
      payment_category_learned: false,
      flagged: false
    };

    new Setting(contentEl).setName("Name").addText((t) => t.setValue(data.name).onChange((v) => (data.name = v)));
    const amountSetting = new Setting(contentEl).setName("Amount");
    amountSetting.addText((t) =>
      bindMoneyInput(t, amountSetting).setValue(data.amount).onChange((v) => (data.amount = v))
    );

    // The same field debts carry. An expense's NAME rarely matches the category
    // its charges land in — "Phone Co" against "Phone Bill" — so without this
    // the plugin has no way to know they are the same thing, and every charge
    // reads as ordinary spending.
    new Setting(contentEl)
      .setName("Payment category")
      .setDesc(
        "Transactions in this category are treated as payments toward this bill, even when the merchant name " +
          "doesn't match the bill's name. Leave it blank and it's filled in the first time you link a payment." +
          (e && e.payment_category_learned && e.payment_category
            ? "  \u2014 Learned from a linked payment."
            : "")
      )
      .addDropdown((d) => {
        d.addOption("", "\u2014 none \u2014");
        sortCategoriesByUse(this.categoryNames).forEach((n) => d.addOption(n, n));
        if (data.payment_category && !this.categoryNames.includes(data.payment_category)) {
          d.addOption(data.payment_category, data.payment_category);
        }
        d.setValue(data.payment_category || "");
        d.onChange((v) => {
          data.payment_category = v;
          data.payment_category_learned = false;
        });
      });

    const monthlyFields = contentEl.createDiv();
    const rollingFields = contentEl.createDiv();
    const syncFields = () => {
      monthlyFields.style.display = data.expense_type === "monthly" ? "" : "none";
      rollingFields.style.display = data.expense_type === "rolling" ? "" : "none";
    };

    new Setting(contentEl)
      .setName("Expense type")
      .setDesc("Rent and subscriptions land on a set day. Things like dog food come due every so many days instead.")
      .addDropdown((d) =>
        d
          .addOption("monthly", "Monthly on a specific day")
          .addOption("rolling", "Rolling interval (every X days)")
          .setValue(data.expense_type)
          .onChange((v) => {
            data.expense_type = v;
            syncFields();
          })
      );

    contentEl.appendChild(monthlyFields);
    contentEl.appendChild(rollingFields);

    new Setting(monthlyFields)
      .setName("Due day of month")
      .setDesc("1\u201331. Months that are too short fall back to the last day.")
      .addText((t) => t.setValue(data.due_day_of_month).onChange((v) => (data.due_day_of_month = v)));

    new Setting(rollingFields)
      .setName("Next expected date")
      .setDesc("When you next expect to pay it.")
      .addText((t) => bindDateInput(t, data.next_due_date).onChange((v) => (data.next_due_date = v)));
    new Setting(rollingFields)
      .setName("Cadence in days")
      .setDesc("e.g. 35 for roughly every five weeks. Marking it paid advances this automatically.")
      .addText((t) => t.setValue(data.interval_days).onChange((v) => (data.interval_days = v)));

    syncFields();

    new Setting(contentEl)
      .setName("Flag for subscription review")
      .addToggle((tg) => tg.setValue(data.flagged).onChange((v) => (data.flagged = v)));

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(e ? "Save changes" : "Save")
        .setCta()
        .onClick(() => {
          if (!data.name.trim()) {
            new Notice("Give the expense a name.");
            return;
          }
          const amount = requireMoney(data.amount, "Amount");
          if (amount == null) return;
          if (amount <= 0) {
            new Notice("Enter an amount greater than 0.");
            return;
          }

          const expense = {
            name: data.name.trim(),
            amount: round2(amount),
            payment_category: (data.payment_category || "").trim() || null,
            payment_category_learned: !!data.payment_category_learned,
            flagged_for_review: data.flagged
          };

          if (data.expense_type === "rolling") {
            const interval = parseInt(data.interval_days);
            if (!interval || interval < 1) {
              new Notice("Cadence must be at least 1 day.");
              return;
            }
            const next = normalizeDate((data.next_due_date || "").trim());
            if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) {
              new Notice("Pick the next expected date.");
              return;
            }
            expense.interval_days = interval;
            expense.next_due_date = next;
          } else {
            const day = parseInt(data.due_day_of_month);
            if (!day || day < 1 || day > 31) {
              new Notice("Due day must be between 1 and 31.");
              return;
            }
            expense.due_day_of_month = day;
          }

          this.close();
          this.onSubmit(expense);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class FixedExpensePickerModal extends FuzzySuggestModal {
  constructor(app, expenses, onChoose) {
    super(app);
    this.expenses = expenses;
    this.onChoose = onChoose;
  }
  getItems() {
    return this.expenses;
  }
  getItemText(item) {
    return `${item.name} — $${item.amount.toFixed(2)} (due day ${item.due_day_of_month})`;
  }
  onChooseItem(item) {
    this.onChoose(item);
  }
}

class MarkPaidModal extends Modal {
  constructor(app, expense, defaultDate, onSubmit, plugin, rules = []) {
    super(app);
    this.expense = expense;
    this.defaultDate = defaultDate;
    this.onSubmit = onSubmit;
    // The candidate list depends on the due date, and the due date is editable,
    // so the modal loads candidates itself rather than being handed a snapshot
    // that goes stale the moment the user retypes the date.
    this.plugin = plugin;
    this.rules = rules;
    this.candidates = [];
    this.chosenTx = null;
    this.paidForDate = defaultDate;
    this.loadToken = 0;
    this.reloadTimer = null;
  }

  static get DATE_HINT() {
    return "Pick the due date this payment covers.";
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: `Mark Paid: ${this.expense.name}` });

    new Setting(contentEl)
      .setName("This payment covers the due date of")
      .setDesc(
        "Defaults to the next upcoming due date for this expense. Change it if you're " +
          "catching up a different cycle — the transaction list below follows it."
      )
      .addText((t) =>
        bindDateInput(t, this.defaultDate).onChange((v) => {
          this.paidForDate = v;
          // Invalidate SYNCHRONOUSLY with the edit. Only the lookup is worth
          // debouncing; the stale state is not. Deferring this too left the
          // previous cycle's list on screen and still selected during the wait,
          // so pressing Mark Paid inside that window filed the newly typed date
          // against the old cycle's transaction.
          this.loadToken++;
          this.chosenTx = null;
          this.candidates = [];

          const valid = isISODateString(v);
          this.renderCandidates(
            valid ? "Loading transactions…" : MarkPaidModal.DATE_HINT
          );

          if (this.reloadTimer) clearTimeout(this.reloadTimer);
          // The field fires on every keystroke, so a half-typed date would
          // otherwise hit the vault repeatedly.
          if (valid) this.reloadTimer = setTimeout(() => this.reloadCandidates(), 250);
        })
      );

    contentEl.createEl("h3", { text: "Which transaction was it?" });
    contentEl.createEl("p", {
      text:
        "Linking the real transaction is what stops it being counted twice — once as this bill, " +
        "and again out of your spending allowance. Closest amounts are listed first. " +
        "You can skip this, but then the payment will come out of your allowance.",
      cls: "budget-muted budget-apply-scope"
    });

    this.listEl = contentEl.createDiv({ cls: "budget-apply-list" });
    this.renderCandidates(
      isISODateString(this.paidForDate) ? "Loading transactions…" : MarkPaidModal.DATE_HINT
    );

    new Setting(contentEl)
      .addButton((b) =>
        b
          .setButtonText("Mark Paid")
          .setCta()
          .onClick(() => {
            // Submitting a blank or impossible date used to write it straight to
            // last_paid_date, which either did nothing or set a due date that no
            // cycle could ever match.
            if (!isISODateString(this.paidForDate)) {
              new Notice(MarkPaidModal.DATE_HINT);
              return;
            }
            this.close();
            this.onSubmit(this.paidForDate, this.chosenTx);
          })
      )
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));

    this.reloadCandidates();
  }

  async reloadCandidates() {
    const date = this.paidForDate;
    if (!isISODateString(date)) {
      this.loadToken++;
      this.candidates = [];
      this.chosenTx = null;
      this.renderCandidates(MarkPaidModal.DATE_HINT);
      return;
    }
    // Out-of-order responses: a slow load for an earlier date must not overwrite
    // the list for the date the user has since typed.
    const token = ++this.loadToken;
    const list = await this.plugin.fixedPaymentCandidates(this.expense, date);
    if (token !== this.loadToken || !this.listEl) return;
    this.candidates = list;
    // A transaction picked for one cycle shouldn't stay selected for another.
    if (this.chosenTx && !list.some((c) => c.id === this.chosenTx.id)) this.chosenTx = null;
    this.renderCandidates();
  }

  renderCandidates(emptyMessage) {
    if (!this.listEl) return;
    this.listEl.empty();

    if (!this.candidates.length) {
      const hidden = this.candidates.accountedElsewhere || 0;
      this.listEl.createEl("p", {
        text:
          emptyMessage ||
          (hidden
            ? `No matching payment found in this date range. ${hidden} nearby transaction${hidden === 1 ? " is" : "s are"} already accounted for elsewhere \u2014 as a debt payment, a subscription, or something you'll need to buy.`
            : "No matching payment found in this date range. Import the statement first, or mark it paid without linking."),
        cls: "budget-muted"
      });
      return;
    }

    const rows = [];
    this.candidates.forEach((t) => {
      const row = this.listEl.createDiv({ cls: "budget-apply-row" });
      const cb = row.createEl("input", { type: "radio" });
      cb.name = "budget-fixed-link";
      if (this.chosenTx && this.chosenTx.id === t.id) {
        cb.checked = true;
        row.addClass("budget-apply-chosen");
      }
      cb.onchange = () => {
        if (cb.checked) this.chosenTx = t;
        rows.forEach((r) => r.row.toggleClass("budget-apply-chosen", r.cb === cb));
      };
      rows.push({ row, cb });

      const exact = Math.abs(Math.abs(t.amount) - Math.abs(this.expense.amount || 0)) < 0.005;
      const label = row.createDiv({ cls: "budget-apply-label" });
      label.createDiv({ text: displayMerchant(t.merchant_raw, this.rules) }).setAttr("title", t.merchant_raw);
      const meta = label.createDiv({ cls: "budget-apply-meta" });
      meta.createSpan({ text: t.date });
      meta.createSpan({ text: t.resolved_category || "Uncategorized" });
      if (exact) meta.createSpan({ text: "exact amount", cls: "budget-badge budget-badge-pinned" });
      row.createSpan({ text: `$${Math.abs(t.amount).toFixed(2)}`, cls: "budget-amount" });
    });
  }

  onClose() {
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    // Invalidate any load still in flight so it can't touch a torn-down DOM.
    this.loadToken++;
    this.listEl = null;
    this.contentEl.empty();
  }
}

export { AddFixedExpenseModal, FixedExpensePickerModal, MarkPaidModal };
