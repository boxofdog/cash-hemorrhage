// Accounts: adding one, picking one, and a quick balance update.

import { Modal, Notice, Setting, FuzzySuggestModal } from "obsidian";
import { round2 } from "../../core/money.js";
import { simplefinAccountLabel } from "../../integrations/simplefin/accounts.js";
import { looksLikeSimpleFINCredential } from "../../integrations/simplefin/client.js";
import { bindMoneyInput, requireMoney } from "../components/inputs.js";

class AddAccountModal extends Modal {
  // `existing` switches this to an edit, mirroring AddFixedExpenseModal. The id
  // is shown but not editable: every transaction, credit-card term and import
  // marker refers to an account BY id, so changing it here would silently
  // orphan all of them. Renaming the display name is what people actually want,
  // and that is what Institution is.
  // `context.simplefinAccounts` is what SimpleFIN last reported, for the link
  // dropdown; `context.linkedBy` maps a SimpleFIN id to the local account that
  // already has it, so one bank account can't be linked twice.
  constructor(app, onSubmit, existing = null, context = {}) {
    super(app);
    this.onSubmit = onSubmit;
    this.existing = existing;
    this.simplefinAccounts = context.simplefinAccounts || [];
    this.linkedBy = context.linkedBy || {};
  }
  onOpen() {
    const { contentEl } = this;
    const e = this.existing;
    contentEl.createEl("h2", { text: e ? `Edit: ${e.institution || e.id}` : "Add Account" });

    const data = e
      ? {
          id: e.id || "",
          type: e.type || "checking",
          institution: e.institution || "",
          current_balance: e.current_balance != null ? String(e.current_balance) : "",
          credit_limit: e.credit_limit != null ? String(e.credit_limit) : "",
          csv_source: e.csv_source || "mainbank",
          invert_positive_charges: !!e.invert_positive_charges,
          simplefin_id: e.simplefin_id || ""
        }
      : {
          id: "",
          type: "checking",
          institution: "",
          current_balance: "",
          credit_limit: "",
          csv_source: "mainbank",
          invert_positive_charges: false,
          simplefin_id: ""
        };

    const idSetting = new Setting(contentEl).setName("Account ID");
    if (e) {
      idSetting
        .setDesc(
          "Fixed once the account exists — transactions, card terms and import markers all refer to it. " +
            "Change Institution below to rename what you see."
        )
        .addText((t) => {
          t.setValue(data.id);
          if (t.inputEl) {
            t.inputEl.disabled = true;
            t.inputEl.setAttr("title", "An account's ID can't change after it's created");
          }
        });
    } else {
      idSetting
        .setDesc("A short unique name you'll recognize, e.g. 'checking-mainbank'")
        .addText((t) => t.setValue(data.id).onChange((v) => (data.id = v)));
    }

    new Setting(contentEl).setName("Type").addDropdown((d) =>
      d
        .addOption("checking", "Checking")
        .addOption("savings", "Savings")
        .addOption("credit_card", "Credit Card")
        .setValue(data.type)
        .onChange((v) => (data.type = v))
    );

    new Setting(contentEl)
      .setName("Institution")
      .addText((t) => t.setValue(data.institution).onChange((v) => (data.institution = v)));

    const balanceSetting = new Setting(contentEl)
      .setName("Current balance")
      .setDesc("For checking/savings: what's in it. For credit cards: what you owe right now.");
    balanceSetting.addText((t) =>
      bindMoneyInput(t, balanceSetting, { allowNegative: true })
        .setValue(data.current_balance)
        .onChange((v) => (data.current_balance = v))
    );

    const limitSetting = new Setting(contentEl)
      .setName("Credit limit")
      .setDesc("Only needed for credit cards — leave blank otherwise");
    limitSetting.addText((t) =>
      bindMoneyInput(t, limitSetting).setValue(data.credit_limit).onChange((v) => (data.credit_limit = v))
    );

    new Setting(contentEl)
      .setName("CSV source")
      .setDesc("Which adapter should parse this account's CSV exports")
      .addDropdown((d) =>
        d
          .addOption("capital_one", "Capital One")
          .addOption("mainbank", "Universal / Auto-detect (Chase, Amex, BofA, etc.)")
          .setValue(data.csv_source)
          .onChange((v) => (data.csv_source = v))
      );

    // Most exports write spending as a negative number. Some cards bill the
    // other way round, and nothing in the file says so — there is no header and
    // no type column to read it from, so it has to be told.
    new Setting(contentEl)
      .setName("Exports purchases as positive numbers")
      .setDesc("Turn this on for Amex or Apple Card exports where spending is listed as positive numbers.")
      .addToggle((tg) =>
        tg.setValue(!!data.invert_positive_charges).onChange((v) => (data.invert_positive_charges = v))
      );

    // Which SimpleFIN account feeds this one. SimpleFIN's ids are opaque, so it's
    // chosen from what SimpleFIN last reported rather than typed; before a
    // connection there's nothing to choose from, and a plain field stands in.
    // linkedBy never includes the account being edited, so any hit is another one.
    const others = (id) => !!this.linkedBy[id];
    const sfSetting = new Setting(contentEl)
      .setName("SimpleFIN account")
      .setDesc(
        this.simplefinAccounts.length
          ? "Linking it means Sync Transactions brings in its transactions and balance, and Import CSV stops being used for it."
          : "Connect SimpleFIN under Settings → Bank sync to pick this from a list."
      );
    if (this.simplefinAccounts.length) {
      sfSetting.addDropdown((d) => {
        d.addOption("", "Not linked");
        this.simplefinAccounts.forEach((a) =>
          d.addOption(a.id, `${simplefinAccountLabel(a)}${others(a.id) ? ` (linked to ${this.linkedBy[a.id]})` : ""}`)
        );
        if (data.simplefin_id && !this.simplefinAccounts.some((a) => a.id === data.simplefin_id)) {
          d.addOption(data.simplefin_id, `Linked to ${data.simplefin_id} (not in SimpleFIN's last report)`);
        }
        d.setValue(data.simplefin_id).onChange((v) => (data.simplefin_id = v));
      });
    } else {
      sfSetting.addText((t) =>
        t.setPlaceholder("SimpleFIN account id").setValue(data.simplefin_id).onChange((v) => (data.simplefin_id = v))
      );
    }

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(e ? "Save changes" : "Save")
        .setCta()
        .onClick(() => {
          const currentBalance = requireMoney(data.current_balance, "Current balance", {
            allowNegative: true,
            optional: true
          });
          if (currentBalance == null) return;
          const creditLimit = requireMoney(data.credit_limit, "Credit limit", { optional: true, fallback: undefined });
          if (creditLimit === null) return;
          const simplefinId = String(data.simplefin_id || "").trim();
          if (looksLikeSimpleFINCredential(simplefinId)) {
            new Notice(
              "That's a SimpleFIN setup token or connection, not an account id — it wasn't saved. Paste it under Settings → Bank sync instead."
            );
            return;
          }
          if (simplefinId && others(simplefinId)) {
            new Notice(
              `That SimpleFIN account is already linked to ${this.linkedBy[simplefinId]}. Linking it twice would import every transaction twice.`
            );
            return;
          }
          this.close();
          const patch = {
            id: e ? e.id : data.id,
            type: data.type,
            institution: data.institution,
            current_balance: currentBalance,
            credit_limit: creditLimit || undefined,
            csv_source: data.csv_source,
            invert_positive_charges: !!data.invert_positive_charges,
            simplefin_id: simplefinId || null
          };
          // An edit must not reset how far the account has been imported, or the
          // next import would re-offer everything already in the ledger.
          patch.last_imported_through = e ? e.last_imported_through || null : null;
          this.onSubmit(patch);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class AccountPickerModal extends FuzzySuggestModal {
  constructor(app, accounts, onChoose) {
    super(app);
    this.accounts = accounts;
    this.onChoose = onChoose;
  }
  getItems() {
    return this.accounts;
  }
  getItemText(item) {
    return `${item.institution} — ${item.id} (${item.type})`;
  }
  onChooseItem(item) {
    this.onChoose(item);
  }
}

// Free cash is only as good as the balance it's derived from, and an
// auto-rolled period reuses the last known figure. This makes correcting it a
// single step instead of a full Enter Paycheck round trip.
class QuickBalanceModal extends Modal {
  constructor(app, accounts, onSubmit) {
    super(app);
    this.accounts = accounts;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Update balances" });
    contentEl.createEl("p", {
      text: "Everything on the dashboard is calculated from these. If free cash looks wrong, it's almost always because one of these is stale.",
      cls: "budget-muted"
    });

    if (!this.accounts.length) {
      contentEl.createEl("p", { text: "No accounts yet — add one first.", cls: "budget-muted" });
      return;
    }

    const values = {};
    this.accounts.forEach((a) => {
      values[a.id] = String(a.current_balance ?? 0);
      const setting = new Setting(contentEl)
        .setName(`${a.institution || a.id}`)
        .setDesc(
          a.type === "credit_card"
            ? `Credit card — what you owe right now${a.credit_limit ? ` (limit $${a.credit_limit})` : ""}`
            : `${a.type} — what's in it right now`
        );
      setting.addText((t) =>
        bindMoneyInput(t, setting, { allowNegative: true }).setValue(values[a.id]).onChange((v) => (values[a.id] = v))
      );
    });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save balances")
        .setCta()
        .onClick(() => {
          const patch = {};
          for (const a of this.accounts) {
            const n = requireMoney(values[a.id], a.institution || a.id, { allowNegative: true });
            if (n == null) return;
            patch[a.id] = round2(n);
          }
          this.close();
          this.onSubmit(patch);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

export { AccountPickerModal, AddAccountModal, QuickBalanceModal };
