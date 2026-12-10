// Applying a payment to a debt, editing one, and matching payments to what's due.

import { Modal, Notice, Setting } from "obsidian";
import { FILES } from "../../core/constants.js";
import { formatShortDate, isISODateString, normalizeDate, todayLocal } from "../../core/dates.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import { debtBalance, debtKey, debtLabel, debtPaymentCategories } from "../../debts/common.js";
import { cardBalanceState, isRevolvingDebt } from "../../debts/credit-cards.js";
import { isLoan, loanExtraSuggested, loanState } from "../../debts/loans.js";
import { searchDebits } from "../../transactions/candidates.js";
import { displayMerchant } from "../../transactions/categorization.js";
import { findTxIndex } from "../../transactions/transaction-list.js";
import { bindDateInput, bindMoneyInput, requireMoney } from "../components/inputs.js";

// What's been applied to one debt, newest first, each with Undo.
// One applied payment's amount and date, and for a loan whether it was extra
// toward principal.
class EditAppliedPaymentModal extends Modal {
  constructor(app, entry, isLoanDebt, onSubmit) {
    super(app);
    this.entry = entry || {};
    this.isLoanDebt = !!isLoanDebt;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.entry;
    contentEl.createEl("h2", { text: "Edit payment" });
    const d = { amount: String(Math.abs(Number(e.amount) || 0).toFixed(2)), date: e.date || "", extra: !!e.extra };
    const amountSetting = new Setting(contentEl).setName("Amount");
    amountSetting.addText((t) => bindMoneyInput(t, amountSetting).setValue(d.amount).onChange((v) => (d.amount = v)));
    new Setting(contentEl).setName("Date").addText((t) => bindDateInput(t, d.date).onChange((v) => (d.date = v)));
    if (this.isLoanDebt) {
      new Setting(contentEl).setName("Extra toward principal").addToggle((tg) => tg.setValue(d.extra).onChange((v) => (d.extra = v)));
    }
    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save")
        .setCta()
        .onClick(() => {
          const amount = requireMoney(d.amount, "Amount");
          if (amount == null) return;
          if (!(amount > 0)) {
            new Notice("Amount must be above 0.");
            return;
          }
          const date = normalizeDate(d.date || "");
          if (!isISODateString(date)) {
            new Notice("Enter a date.");
            return;
          }
          this.close();
          this.onSubmit(Object.assign({ amount, date }, this.isLoanDebt ? { extra: d.extra } : {}));
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class ApplyPaymentModal extends Modal {
  constructor(app, debt, candidates, onSubmit, rules = [], categoryMeta = [], onReviewChange = null, transactions = null, ownership = null) {
    super(app);
    this.transactions = transactions;
    this.ownership = ownership;
    this.debt = debt;
    this.candidates = candidates.slice();
    this.onSubmit = onSubmit;
    this.rules = rules;
    this.categoryMeta = categoryMeta;
    this.onReviewChange = onReviewChange;
  }
  onOpen() {
    const { contentEl } = this;
    const d = this.debt;
    contentEl.createEl("h2", { text: `Apply payments: ${debtLabel(d)}` });
    const cardMode = isRevolvingDebt(d) && this.transactions;
    const liveBalance = cardMode ? cardBalanceState(d, this.transactions).balance : debtBalance(d);

    contentEl.createEl("p", {
      text: cardMode
        ? `Current balance $${liveBalance.toFixed(2)}, taken from this card's own imported activity. ` +
          `Applying a payment here credits it against this cycle's minimum \u2014 it does not reduce the balance, because the card's ledger already records the payment as a credit. Counting both would subtract it twice.`
        : `Current balance $${liveBalance.toFixed(2)}. Tick payments that still need to reduce this balance. ` +
          `Applied transactions are normally hidden by transaction id; if an older or reconciled import reappears even though the balance already reflects it, use \u201cAlready applied\u201d instead of applying it again.`,
      cls: "budget-muted"
    });

    const catList = [...debtPaymentCategories(d, this.categoryMeta)].join(", ");
    contentEl.createEl("p", {
      text: `Showing transactions categorized as: ${catList}. Uncategorized ones are included in case a real payment hasn't been labeled yet \u2014 they're marked and listed last. Routine spending (groceries, gas, retail) is never shown.`,
      cls: "budget-muted budget-apply-scope"
    });

    if (this.candidates.length === 0) {
      const hidden = this.candidates.accountedElsewhere || 0;
      contentEl.createEl("p", {
        text: hidden
          ? `No unmatched payments found. ${hidden} nearby transaction${hidden === 1 ? " is" : "s are"} already accounted for elsewhere \u2014 as a bill, a subscription, or something you'll need to buy.`
          : "No unapplied payments found in those categories since this balance was set.",
        cls: "budget-muted"
      });
    }

    const chosen = new Set();
    const totalEl = contentEl.createEl("p", { cls: "budget-muted budget-apply-total" });
    // For a loan: whether what's picked is extra toward principal (so next
    // month is still due) or the payment itself. Suggested — this month already
    // paid, and an amount that isn't an installment — until you set it.
    const loan = isLoan(d);
    const extraState = { value: false, touched: false, toggle: null };
    const pickedNow = () => this.candidates.filter((c) => chosen.has(c.id));
    const suggestExtra = () => loanExtraSuggested(d, pickedNow());
    const refreshTotal = () => {
      const picked = pickedNow();
      const sum = picked.reduce((s, c) => s + Math.abs(c.amount), 0);
      if (loan && !extraState.touched) {
        extraState.value = suggestExtra();
        if (extraState.toggle) extraState.toggle.setValue(extraState.value);
      }
      // A loan's balance falls by the principal part only; the rest is interest.
      const after = loan
        ? loanState(Object.assign({}, d, { applied_payments: (d.applied_payments || []).concat(picked.map((c) => ({ amount: Math.abs(c.amount), date: c.date, extra: extraState.value || undefined }))) })).balance
        : debtBalance(Object.assign({}, d, { applied_payments: (d.applied_payments || []).concat(picked.map((c) => ({ amount: Math.abs(c.amount), date: c.date }))) }));
      totalEl.setText(
        sum <= 0
          ? "Nothing selected yet."
          : cardMode
            ? `Crediting $${sum.toFixed(2)} against this cycle's minimum.`
            : `Applying $${sum.toFixed(2)} \u2192 new balance $${after.toFixed(2)}`
      );
    };
    refreshTotal();

    const list = contentEl.createDiv({ cls: "budget-apply-list" });

    const renderRow = (t, startChecked = false) => {
      const row = list.createDiv({ cls: "budget-apply-row" });
      const cb = row.createEl("input", { type: "checkbox" });
      if (startChecked) cb.checked = true;
      cb.onchange = () => {
        if (cb.checked) chosen.add(t.id);
        else chosen.delete(t.id);
        refreshTotal();
      };
      const isUnknown = (t.resolved_category || "Uncategorized") === "Uncategorized";
      if (isUnknown) row.addClass("budget-apply-unknown");

      const label = row.createDiv({ cls: "budget-apply-label" });
      label.createDiv({ text: displayMerchant(t.merchant_raw, this.rules) }).setAttr("title", t.merchant_raw);
      const meta = label.createDiv({ cls: "budget-apply-meta" });
      meta.createSpan({ text: t.date });
      if (isUnknown) {
        meta.createSpan({ text: "uncategorized", cls: "budget-badge budget-badge-empty" });
      } else {
        meta.createSpan({ text: t.resolved_category });
      }
      row.createSpan({ text: `$${Math.abs(t.amount).toFixed(2)}`, cls: "budget-amount" });

      const appliedBtn = row.createEl("button", { text: "Already applied", cls: "budget-btn" });
      appliedBtn.setAttr(
        "title",
        "This really was a debt payment, but the current balance already reflects it. Hide it from future suggestions without reducing the balance again."
      );
      appliedBtn.onclick = async () => {
        const all = await readJSON(this.app, FILES.transactions, []);
        const idx = findTxIndex(all, t);
        if (idx < 0) {
          new Notice("Couldn’t find that transaction in the saved ledger, so nothing was changed. Refresh and try again.", 9000);
          return;
        }

        // Keep this distinct from `excluded_from_debt_payments`: the latter
        // means it was never a debt payment. This status means it WAS a payment
        // but must not be applied again because the balance already includes it.
        all[idx].debt_payment_review_status = "already_applied";
        all[idx].debt_payment_debt_key = debtKey(this.debt);
        all[idx].debt_payment_reviewed_at = todayLocal();
        delete all[idx].excluded_from_debt_payments;
        await writeJSON(this.app, FILES.transactions, all);

        chosen.delete(t.id);
        this.candidates = this.candidates.filter((c) => c.id !== t.id);
        row.remove();
        refreshTotal();
        if (this.onReviewChange) await this.onReviewChange();
        new Notice(
          `Marked as already applied to ${debtLabel(this.debt)} without changing the balance: ${displayMerchant(t.merchant_raw, this.rules)}`
        );
        if (this.candidates.length === 0) {
          list.createEl("p", { text: "Nothing left to review.", cls: "budget-muted" });
        }
      };

      const dismissBtn = row.createEl("button", { text: "Not a payment", cls: "budget-btn budget-btn-dismiss" });
      dismissBtn.setAttr("title", "Hide this from debt payment suggestions permanently");
      dismissBtn.onclick = async () => {
        const all = await readJSON(this.app, FILES.transactions, []);
        const idx = findTxIndex(all, t);
        if (idx < 0) {
          new Notice("Couldn’t find that transaction in the saved ledger, so nothing was changed. Refresh and try again.", 9000);
          return;
        }
        all[idx].excluded_from_debt_payments = true;
        await writeJSON(this.app, FILES.transactions, all);

        chosen.delete(t.id);
        this.candidates = this.candidates.filter((c) => c.id !== t.id);
        row.remove();
        refreshTotal();
        if (this.onReviewChange) await this.onReviewChange();
        new Notice(`Hidden from debt payment suggestions: ${displayMerchant(t.merchant_raw, this.rules)}`);
        if (this.candidates.length === 0) {
          list.createEl("p", { text: "Nothing left to review.", cls: "budget-muted" });
        }
      };
    };

    this.candidates.slice(0, 40).forEach((t) => renderRow(t));

    // Not everything that paid this debt is labelled, or labelled the way this
    // list looks for. Search every outgoing transaction and add the one you
    // mean; nothing here goes by its category or its amount.
    if (this.transactions) {
      const finder = contentEl.createEl("details", { cls: "budget-apply-find" });
      finder.createEl("summary", { text: "Not listed? Search all transactions" });
      const box = finder.createEl("input", { type: "text", cls: "budget-apply-search" });
      box.setAttr("placeholder", "Merchant, category or amount");
      const results = finder.createDiv({ cls: "budget-apply-results" });
      // Payments from before the balance was set are fine to apply: they count
      // toward the installment they paid, not the balance, which has them.
      const floor = d.balance_anchor && d.balance_anchor.date ? d.balance_anchor.date : null;
      const appliedHere = new Set((d.applied_payments || []).map((p) => p && p.tx_id).filter(Boolean));
      const drawResults = () => {
        results.empty();
        const listed = new Set(this.candidates.map((c) => c.id));
        const found = searchDebits(this.transactions, { query: box.value, excludeIds: new Set([...appliedHere, ...listed]), rules: this.rules });
        if (!found.length) {
          results.createEl("p", { text: "Nothing matches.", cls: "budget-muted" });
          return;
        }
        found.forEach((t) => {
          const row = results.createDiv({ cls: "budget-apply-row" });
          const label = row.createDiv({ cls: "budget-apply-label" });
          label.createDiv({ text: displayMerchant(t.merchant_raw, this.rules) }).setAttr("title", t.merchant_raw || "");
          const meta = label.createDiv({ cls: "budget-apply-meta" });
          meta.createSpan({ text: t.date || "pending" });
          meta.createSpan({ text: t.resolved_category || "Uncategorized" });
          if (floor && t.date && t.date < floor) meta.createSpan({ text: "already in the balance", cls: "budget-badge budget-badge-empty" });
          row.createSpan({ text: `$${Math.abs(t.amount).toFixed(2)}`, cls: "budget-amount" });
          const settled = this.ownership ? this.ownership.settlementOf(t) : null;
          if (settled) {
            row.createSpan({ text: `counts toward ${settled.label || "something else"}`, cls: "budget-muted" });
            return;
          }
          const add = row.createEl("button", { text: "Add", cls: "budget-btn" });
          add.onclick = () => {
            this.candidates.push(t);
            chosen.add(t.id);
            renderRow(t, true);
            refreshTotal();
            drawResults();
          };
        });
      };
      box.addEventListener("input", drawResults);
      finder.addEventListener("toggle", () => {
        if (finder.open) drawResults();
      });
      if (floor) finder.createEl("p", { text: `Before ${formatShortDate(floor)} it counts toward the installment, not the balance.`, cls: "budget-muted budget-apply-scope" });
      // With nothing suggested, the search is the way in.
      if (!this.candidates.length) {
        finder.open = true;
        drawResults();
      }
    }

    if (loan) {
      new Setting(contentEl)
        .setName("Extra toward principal")
        .setDesc("Next month's payment is still due. Leave it off for a regular payment, early or not.")
        .addToggle((tg) => {
          extraState.toggle = tg;
          tg.setValue(extraState.value).onChange((v) => {
            extraState.value = v;
            extraState.touched = true;
            refreshTotal();
          });
        });
    }

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Apply selected")
        .setCta()
        .onClick(() => {
          const picked = this.candidates.filter((c) => chosen.has(c.id));
          if (picked.length === 0) {
            new Notice("Select at least one payment.");
            return;
          }
          this.close();
          this.onSubmit(picked, { extra: loan && extraState.value });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// Offered once, when a pay period closes with part of its spending allowance
// unspent. The leftover is real money the user already decided they could live
// without, so it's the cleanest sweep candidate there is — but nothing moves
// until they say so, and declining is recorded so it is never asked again.
// The "still need matching" list, one place to clear them from.
//
// Deliberately plain: a payment, what it probably paid, and one button. The
// suggestion comes from the same amount-and-class pairing the Overview uses, and
// is never applied without the user choosing it.
// Plain-language names for the kinds of money the match list can contain. The
// resolver's own vocabulary never reaches the screen.
const KIND_LABELS = {
  debt: "debt payment",
  fixed_expense: "bill",
  subscription: "subscription"
};

// "Which of these did it pay?" — asked when more than one thing could be the
// answer, which is the normal case rather than an edge case: six BNPL plans all
// take payments in the same category, so the category alone can never decide.
//
// Before this existed the flow gave up at exactly that point and dropped the
// user on the Debts tab with a notice, which made the whole match window look
// broken. Nothing is inferred here; the list is shown and the user picks.
class PickObligationModal extends Modal {
  constructor(app, { tx, options = [], rules = [], title = "What did this pay?" }, onPick) {
    super(app);
    this.tx = tx;
    this.options = options;
    this.rules = rules;
    this.title = title;
    this.onPick = onPick;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("budget-match-modal");
    contentEl.createEl("h2", { text: this.title });

    const amount = Math.abs(Number(this.tx && this.tx.amount) || 0);
    contentEl.createEl("p", {
      text:
        `${displayMerchant(this.tx && this.tx.merchant_raw, this.rules)} — ` +
        `$${amount.toFixed(2)}${this.tx && this.tx.date ? ` on ${this.tx.date}` : ""}.`,
      cls: "budget-muted"
    });

    const list = contentEl.createDiv({ cls: "budget-apply-list" });
    this.options.forEach((opt) => {
      const row = list.createDiv({ cls: "budget-apply-row" });
      const label = row.createDiv({ cls: "budget-apply-label" });
      label.createDiv({ text: opt.label });
      const meta = label.createDiv({ cls: "budget-apply-meta" });
      if (opt.sublabel) meta.createSpan({ text: opt.sublabel });
      // An exact amount match is a strong hint but never an instruction — this
      // is the same amount-matching that once let a $50 dinner stand in for a
      // $50 insurance bill, so it is shown and not acted on.
      if (opt.amount != null && Math.abs(Math.abs(opt.amount) - amount) < 0.005) {
        meta.createSpan({ text: "same amount", cls: "budget-badge budget-badge-pinned" });
      }
      if (opt.amount != null) {
        row.createSpan({ text: `$${Math.abs(opt.amount).toFixed(2)}`, cls: "budget-amount" });
      }
      const btn = row.createEl("button", { text: "This one", cls: "budget-btn budget-review-btn" });
      btn.onclick = async () => {
        this.close();
        await this.onPick(opt);
      };
    });

    new Setting(contentEl).addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
  }
  onClose() {
    this.contentEl.empty();
  }
}

class MatchPaymentsModal extends Modal {
  constructor(app, plugin, { payments = [], pairs = [], obligations = [], rules = [] }) {
    super(app);
    this.plugin = plugin;
    this.payments = payments;
    this.pairs = pairs;
    this.obligations = obligations;
    this.rules = rules;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("budget-match-modal");
    contentEl.createEl("h2", { text: "Payments to match" });
    contentEl.createEl("p", {
      text:
        "Each of these is already treated as a bill or debt payment rather than spending. " +
        "Matching one tells the budget which obligation it paid, so the money still being held " +
        "back for that obligation is released.",
      cls: "budget-muted"
    });

    const suggestionFor = (tx) => {
      const hit = this.pairs.find((p) => p.candidate && p.candidate.id === tx.id);
      return hit ? hit.obligation : null;
    };

    const list = contentEl.createDiv({ cls: "budget-apply-list" });
    this.payments.forEach((tx) => {
      const row = list.createDiv({ cls: "budget-apply-row" });
      const label = row.createDiv({ cls: "budget-apply-label" });
      label
        .createDiv({ text: displayMerchant(tx.merchant_raw, this.rules) })
        .setAttr("title", tx.merchant_raw || "");
      const meta = label.createDiv({ cls: "budget-apply-meta" });
      meta.createSpan({ text: tx.date });
      if (tx.category) meta.createSpan({ text: tx.category });
      const sug = suggestionFor(tx);
      if (sug) meta.createSpan({ text: `probably ${sug.label}`, cls: "budget-badge budget-badge-pinned" });
      else if (KIND_LABELS[tx.class]) meta.createSpan({ text: KIND_LABELS[tx.class] });
      row.createSpan({ text: `$${tx.amount.toFixed(2)}`, cls: "budget-amount" });

      const btn = row.createEl("button", { text: "Match", cls: "budget-btn budget-review-btn" });
      btn.onclick = async () => {
        this.close();
        await this.plugin.startMatchFlow(tx, sug, this.obligations);
      };
    });

    new Setting(contentEl).addButton((b) => b.setButtonText("Done").setCta().onClick(() => this.close()));
  }
  onClose() {
    this.contentEl.empty();
  }
}

export {
  ApplyPaymentModal, EditAppliedPaymentModal, KIND_LABELS, MatchPaymentsModal, PickObligationModal
};
