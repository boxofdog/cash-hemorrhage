// Savings goals and capped funds: adding, editing, adding funds, linking a
// contribution.

import { Modal, Notice, Setting } from "obsidian";
import { daysBetween, normalizeDate, todayLocal } from "../../core/dates.js";
import { round2 } from "../../core/money.js";
import {
  FUND_PLACEMENT_LABELS, FUND_PLACEMENTS, fundPlacement
} from "../../savings/capped-funds.js";
import { goalProgress } from "../../savings/goals.js";
import { displayMerchant } from "../../transactions/categorization.js";
import { bindDateInput, bindMoneyInput, requireMoney } from "../components/inputs.js";

class SavingsGoalModal extends Modal {
  // `accountChoices` is goalAccountChoices(...): the savings accounts this goal
  // may follow. With none, the account setting isn't shown at all.
  constructor(app, onSubmit, existing = null, { accountChoices = [], checkingChoice = null } = {}) {
    super(app);
    this.onSubmit = onSubmit;
    this.existing = existing;
    this.accountChoices = accountChoices || [];
    // The checking account, as somewhere to set money aside by hand.
    this.checkingChoice = checkingChoice;
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.existing;
    const isEdit = !!(e && e.id);
    contentEl.createEl("h2", { text: isEdit ? `Edit goal: ${e.name}` : "New savings goal" });
    const d = {
      name: e ? e.name : "",
      target_amount: e ? String(e.target_amount || "") : "",
      saved_amount: e ? String(e.saved_amount || 0) : "0",
      target_date: e ? e.target_date || "" : "",
      account_id: e ? e.account_id || "" : "",
      track_from: e ? e.track_from || "" : "",
      in_checking: !!(e && e.in_checking === true)
    };

    new Setting(contentEl)
      .setName("Goal name")
      .setDesc("e.g. Emergency Fund, Car Repairs, Vet Bill")
      .addText((t) => t.setValue(d.name).onChange((v) => (d.name = v)));
    const targetSetting = new Setting(contentEl).setName("Target amount");
    targetSetting.addText((t) =>
      bindMoneyInput(t, targetSetting).setValue(d.target_amount).onChange((v) => (d.target_amount = v))
    );
    const savedSetting = new Setting(contentEl).setName("Already saved").setDesc("What's set aside for this today.");
    savedSetting.addText((t) =>
      bindMoneyInput(t, savedSetting).setValue(d.saved_amount).onChange((v) => (d.saved_amount = v))
    );
    new Setting(contentEl)
      .setName("Target date (optional)")
      .setDesc("Used to suggest a per-paycheck pace.")
      .addText((t) => bindDateInput(t, d.target_date).onChange((v) => (d.target_date = v)));

    // Optional: the savings account the goal's money lives in. Its transfers
    // then count toward the goal without logging each one by hand.
    const choices = this.accountChoices.slice();
    if (d.account_id && !choices.some((c) => c.id === d.account_id)) {
      choices.unshift({ id: d.account_id, label: `${d.account_id} (no longer in your accounts)`, others: [] });
    }
    let fromSetting = null;
    let fromInput = null;
    let hint = null;
    const IN_CHECKING = "__checking__";
    // A goal already kept in checking stays choosable even if the account is gone.
    const checking = this.checkingChoice || (d.in_checking ? { label: "Your checking account" } : null);
    const showFrom = () => fromSetting && fromSetting.settingEl.toggleClass("budget-hidden", !d.account_id);
    const showHint = () => hint && hint.toggleClass("budget-hidden", !d.in_checking);
    if (choices.length || checking) {
      new Setting(contentEl)
        .setName("Savings account (optional)")
        .setDesc(
          "Transfers into and out of this account count toward the goal. If other goals use the same account, you'll pick the goal for each transfer."
        )
        .addDropdown((dd) => {
          dd.addOption("", "None — I'll log contributions myself");
          if (checking) dd.addOption(IN_CHECKING, `${checking.label} — set aside here`);
          choices.forEach((c) => dd.addOption(c.id, c.label + (c.others.length ? ` (also ${c.others.join(", ")})` : "")));
          dd.setValue(d.in_checking ? IN_CHECKING : d.account_id).onChange((v) => {
            if (v === IN_CHECKING) {
              d.in_checking = true;
              d.account_id = "";
              d.track_from = "";
            } else {
              d.in_checking = false;
              // A new account starts counting today unless you say otherwise:
              // its older history is money that was there before this goal.
              if (v && v !== (e && e.account_id)) d.track_from = todayLocal();
              if (!v) d.track_from = "";
              d.account_id = v;
            }
            if (fromInput) fromInput.setValue(d.track_from);
            showFrom();
            showHint();
          });
        });
      hint = contentEl.createEl("p", { text: "Held back from what you can spend. You add and take out funds yourself.", cls: "budget-muted" });
      showHint();
      fromSetting = new Setting(contentEl)
        .setName("Count transfers from")
        .setDesc("Transfers on or after this date count toward the goal. Set it earlier to include ones already imported.")
        .addText((t) => {
          fromInput = bindDateInput(t, d.track_from).onChange((v) => (d.track_from = v));
        });
      showFrom();
    }

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(isEdit ? "Save changes" : "Create goal")
        .setCta()
        .onClick(() => {
          if (!d.name.trim()) {
            new Notice("Give the goal a name.");
            return;
          }
          const target = requireMoney(d.target_amount, "Target amount");
          if (target == null) return;
          if (target <= 0) {
            new Notice("Target amount must be greater than 0.");
            return;
          }
          const saved = requireMoney(d.saved_amount, "Already saved", { optional: true });
          if (saved == null) return;
          const date = d.target_date.trim() ? normalizeDate(d.target_date.trim()) : "";
          if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            new Notice("Pick a target date, or leave it blank.");
            return;
          }
          let from = null;
          if (d.account_id) {
            from = String(d.track_from || "").trim() ? normalizeDate(String(d.track_from).trim()) : todayLocal();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) {
              new Notice("Pick the date to count transfers from.");
              return;
            }
          }
          this.close();
          const payload = {
            name: d.name.trim(),
            target_amount: round2(target),
            saved_amount: round2(saved),
            target_date: date || null,
            account_id: d.account_id || null,
            track_from: from
          };
          // Said when it's on, and when it's being turned off.
          if (d.in_checking || (e && e.in_checking)) payload.in_checking = !!d.in_checking;
          this.onSubmit(payload);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

// Creates or edits a capped fund: a name, a ceiling, the account it follows and
// where it sits on the Overview. There's no "already saved" and no date — the
// account's balance is what's saved, and a buffer has no finish line.
//
// `choices` come from the plugin (fundAccountChoices) so this modal never reads
// the vault itself; `openBankSync` is how it sends someone to set sync up when
// there is nothing to choose yet.
class CappedFundModal extends Modal {
  constructor(app, { existing = null, choices = [], connected = false, unlinkedLocal = [], openBankSync = null } = {}, onSubmit) {
    super(app);
    this.existing = existing;
    this.choices = choices || [];
    this.unlinkedLocal = unlinkedLocal || [];
    this.connected = connected;
    this.openBankSync = openBankSync;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("budget-fund-modal");
    const e = this.existing;
    contentEl.createEl("h2", { text: e ? `Edit ${e.name}` : "New capped fund" });
    contentEl.createEl("p", {
      text:
        "A fund that follows a savings account. Its balance is the account's balance at each sync, so there's " +
        "nothing to log by hand. It asks for a share of your surplus until it reaches its ceiling, and less the " +
        "closer it gets.",
      cls: "budget-muted"
    });

    const d = {
      name: e ? e.name : "Oopsie Fund",
      target_amount: e && e.target_amount != null ? String(e.target_amount) : "",
      choice: e && e.account_id ? `local:${e.account_id}` : "",
      placement: e ? fundPlacement(e) : "cards"
    };

    new Setting(contentEl)
      .setName("Name")
      .setDesc("Oopsie Fund, Bullshit Balance — whatever you'll recognise.")
      .addText((t) => t.setValue(d.name).onChange((v) => (d.name = v)));

    const capSetting = new Setting(contentEl)
      .setName("Ceiling")
      .setDesc("Where it stops asking for surplus. The account can hold more; the fund just won't ask for it.");
    capSetting.addText((t) => bindMoneyInput(t, capSetting).setValue(d.target_amount).onChange((v) => (d.target_amount = v)));

    const acct = new Setting(contentEl).setName("Account");
    // A savings account already here but not linked may be the one they want.
    // Adding it again from SimpleFIN would import its history twice, so those
    // aren't offered, and this says how to get it listed.
    const waiting = this.unlinkedLocal.length
      ? `${this.unlinkedLocal.join(", ")} ${this.unlinkedLocal.length === 1 ? "is" : "are"} in your accounts but not linked to ` +
        "SimpleFIN, so SimpleFIN accounts aren't offered here \u2014 adding one could import the same history twice. " +
        "Link it under Settings \u2192 Accounts (Edit \u2192 SimpleFIN account) and it will be listed."
      : "";
    if (this.choices.length) {
      acct.setDesc("Use an account that holds only this fund \u2014 all of its balance counts toward the ceiling.");
      acct.addDropdown((dd) => {
        dd.addOption("", "Choose an account\u2026");
        this.choices.forEach((c) => dd.addOption(c.value, c.label));
        dd.setValue(d.choice).onChange((v) => (d.choice = v));
      });
      if (waiting) contentEl.createEl("p", { text: waiting, cls: "budget-muted budget-fund-waiting" });
    } else {
      acct.setDesc(
        waiting ||
          (this.connected
            ? "SimpleFIN hasn't reported an account to use yet. Sync once, then try again."
            : "The balance comes from bank sync, so connect SimpleFIN first.")
      );
      if (!this.connected && this.openBankSync) {
        acct.addButton((b) =>
          b.setButtonText("Set up bank sync").onClick(() => {
            this.close();
            this.openBankSync();
          })
        );
      }
    }

    new Setting(contentEl)
      .setName("Show it")
      .setDesc("Where it sits on the Overview. Move it any time.")
      .addDropdown((dd) => {
        FUND_PLACEMENTS.forEach((p) => dd.addOption(p, FUND_PLACEMENT_LABELS[p]));
        dd.setValue(d.placement).onChange((v) => (d.placement = v));
      });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(e ? "Save changes" : "Create fund")
        .setCta()
        .onClick(() => {
          const name = String(d.name || "").trim();
          if (!name) {
            new Notice("Give the fund a name.");
            return;
          }
          const cap = requireMoney(d.target_amount, "Ceiling");
          if (cap == null) return;
          if (cap <= 0) {
            new Notice("The ceiling has to be more than $0.");
            return;
          }
          const chosen = this.choices.find((c) => c.value === d.choice);
          if (!chosen) {
            new Notice(
              this.choices.length
                ? "Choose the account this fund follows."
                : "There's no account for it to follow yet. Set up bank sync first."
            );
            return;
          }
          if (chosen.missing) {
            new Notice("That account is gone. Choose another one.");
            return;
          }
          if (chosen.takenBy) {
            new Notice(`${chosen.takenBy} already follows that account. One account can back one fund.`);
            return;
          }
          this.close();
          this.onSubmit({
            name,
            target_amount: round2(cap),
            choice: d.choice,
            placement: FUND_PLACEMENTS.includes(d.placement) ? d.placement : "cards"
          });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class AddFundsModal extends Modal {
  constructor(app, goal, freeCash, onSubmit) {
    super(app);
    this.goal = goal;
    this.freeCash = freeCash;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    const g = this.goal;
    const p = goalProgress(g);
    contentEl.createEl("h2", { text: `Add funds: ${g.name}` });
    contentEl.createEl("p", {
      text: `$${p.saved.toFixed(2)} of $${p.target.toFixed(2)} saved \u2014 $${p.remaining.toFixed(2)} to go.`,
      cls: "budget-muted"
    });
    if (this.freeCash != null) {
      contentEl.createEl("p", {
        text:
          `Free cash this period: $${this.freeCash.toFixed(2)}. This amount is held back from free cash right away, ` +
          "even before the transfer actually posts \u2014 match it to the real transaction later and it stops being held back.",
        cls: "budget-muted budget-apply-scope"
      });
    }

    let amount = "";
    let note = "";
    const moveSetting = new Setting(contentEl)
      .setName("Amount to move")
      .setDesc("Negative takes money back out of the goal.");
    moveSetting.addText((t) => bindMoneyInput(t, moveSetting, { allowNegative: true }).onChange((v) => (amount = v)));
    new Setting(contentEl).setName("Note (optional)").addText((t) => t.onChange((v) => (note = v)));

    if (p.remaining > 0) {
      new Setting(contentEl).addButton((b) =>
        b.setButtonText(`Fill remaining ($${p.remaining.toFixed(2)})`).onClick(() => {
          this.close();
          this.onSubmit(p.remaining, note);
        })
      );
    }

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Add funds")
        .setCta()
        .onClick(() => {
          const n = requireMoney(amount, "Amount to move", { allowNegative: true });
          if (n == null) return;
          if (n === 0) {
            new Notice("Enter an amount.");
            return;
          }
          this.close();
          this.onSubmit(round2(n), note);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class LinkContributionModal extends Modal {
  constructor(app, goal, contribution, candidates, onSubmit, rules = []) {
    super(app);
    this.goal = goal;
    this.contribution = contribution;
    this.candidates = candidates;
    this.onSubmit = onSubmit;
    this.rules = rules;
  }
  onOpen() {
    const { contentEl } = this;
    const c = this.contribution;
    contentEl.createEl("h2", { text: "Match this contribution to a transaction" });
    contentEl.createEl("p", {
      text: `$${c.amount.toFixed(2)} recorded on ${c.date} for ${this.goal.name}.`,
      cls: "budget-muted"
    });
    contentEl.createEl("p", {
      text:
        "Linking doesn't move any more money. It marks the transfer as this contribution, categorizes " +
        "it as Savings (a transfer, so it won't count as spending), and stops the amount being held " +
        "back from free cash \u2014 your balance already reflects it.",
      cls: "budget-muted budget-apply-scope"
    });

    if (this.candidates.length === 0) {
      contentEl.createEl("p", {
        text: `No unclaimed outgoing transaction for exactly $${Math.abs(c.amount).toFixed(2)} found. Import the export containing the transfer, then try again.`,
        cls: "budget-muted"
      });
      return;
    }

    const list = contentEl.createDiv({ cls: "budget-apply-list" });
    this.candidates.slice(0, 25).forEach((t) => {
      const row = list.createDiv({ cls: "budget-apply-row" });
      const label = row.createDiv({ cls: "budget-apply-label" });
      label.createDiv({ text: displayMerchant(t.merchant_raw, this.rules) }).setAttr("title", t.merchant_raw);
      const gap = Math.abs(daysBetween(c.date, t.date || c.date));
      label.createDiv({
        text: `${t.date} \u00b7 ${t.resolved_category || "Uncategorized"}${gap ? ` \u00b7 ${gap} day${gap === 1 ? "" : "s"} from the contribution` : " \u00b7 same day"}`,
        cls: "budget-apply-meta"
      });
      row.createSpan({ text: `$${Math.abs(t.amount).toFixed(2)}`, cls: "budget-amount" });
      const pick = row.createEl("button", { text: "Link", cls: "budget-btn mod-cta" });
      pick.onclick = () => {
        this.close();
        this.onSubmit(t);
      };
    });
  }
  onClose() {
    this.contentEl.empty();
  }
}

export { AddFundsModal, CappedFundModal, LinkContributionModal, SavingsGoalModal };
