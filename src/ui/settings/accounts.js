// Settings: bank sync, accounts, and investment accounts.

import { Notice, Setting } from "obsidian";
import { balanceSourceText, cashAccount, stampBalance } from "../../budget/balance-source.js";
import { FILES } from "../../core/constants.js";
import { formatChartDate, todayLocal, toLocalISO } from "../../core/dates.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import { isLoan } from "../../debts/loans.js";
import { simplefinAccountLabel } from "../../integrations/simplefin/accounts.js";
import { redactSimpleFIN } from "../../integrations/simplefin/client.js";
import { SimpleFINError } from "../../integrations/simplefin/errors.js";
import { PF_CADENCES, PF_TYPES, pfCadence } from "../../portfolio/account-types.js";
import { cappedFunds } from "../../savings/goal-kinds.js";
import { AddAccountModal } from "../modals/accounts.js";
import { ConfirmModal } from "../modals/confirm.js";

class AccountSettings {
  // Checking and credit accounts.
  // Bank sync. Not collapsed like the lists below it: the dashboard's dimmed
  // Sync button deep-links here, and there has to be a visible field to land on.
  async renderBankSyncSettings(containerEl) {
    const wrap = containerEl.createDiv({ cls: "budget-sync-settings" });
    wrap.createEl("h3", { text: "Bank sync (SimpleFIN)" });
    wrap.createEl("p", {
      text:
        "Optional. Pulls posted transactions and balances straight from your bank through SimpleFIN Bridge, " +
        "in place of CSV exports. Accounts you don't link keep using Import CSV.",
      cls: "budget-muted"
    });
    // SimpleFIN is a third-party bridge and banks drop out of it now and then, so
    // say so up front rather than after someone wonders where a transaction went.
    wrap.createEl("p", {
      text: "(Unstable) Some transactions may not appear until you use Adjust on SimpleFIN Bridge's website.",
      cls: "budget-sync-unstable"
    });

    const focusRequested = this.plugin.settingsFocus === "simplefin";
    if (focusRequested) this.plugin.settingsFocus = null;
    const land = (el) => {
      if (!focusRequested || !el) return;
      wrap.addClass("budget-settings-flash");
      requestAnimationFrame(() => {
        if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "center", behavior: "smooth" });
        if (typeof el.focus === "function") el.focus();
      });
    };

    if (!this.plugin.hasSimpleFINConnection()) {
      let token = "";
      const tokenSetting = new Setting(wrap)
        .setName("SimpleFIN setup token")
        .setDesc(
          "Create one in SimpleFIN Bridge and paste it here. It's used once to connect, then thrown away. " +
            "The connection is kept in this device's secret storage, not in your vault, so each device connects on its own."
        );
      let input = null;
      tokenSetting.addText((t) => {
        input = t.inputEl;
        input.type = "password";
        input.setAttr("autocomplete", "off");
        input.setAttr("spellcheck", "false");
        input.addClass("budget-sync-token");
        t.setPlaceholder("Paste setup token").onChange((v) => (token = v));
      });
      tokenSetting.addButton((b) =>
        b
          .setButtonText("Connect")
          .setCta()
          .onClick(async () => {
            if (!token.trim()) {
              new Notice("Paste a SimpleFIN setup token first.");
              return;
            }
            b.setButtonText("Connecting…");
            if (b.setDisabled) b.setDisabled(true);
            try {
              const data = await this.plugin.connectSimpleFIN(token);
              const n = data.accounts.length;
              new Notice(
                data.warning
                  ? `Connected to SimpleFIN, but couldn't list your accounts yet: ${data.warning} Pressing Sync will try again.`
                  : n
                  ? `Connected to SimpleFIN — found ${n} account${n === 1 ? "" : "s"}. Link ${n === 1 ? "it" : "them"} under Accounts, then press Sync.`
                  : "Connected to SimpleFIN, but it didn't report any accounts yet. Add a bank connection in SimpleFIN Bridge.",
                10000
              );
            } catch (e) {
              const message = e instanceof SimpleFINError ? e.message : "Something unexpected went wrong.";
              console.error("Budget Tracker: SimpleFIN connect failed —", redactSimpleFIN(e && e.message ? e.message : e));
              new Notice(`Couldn't connect: ${message}`, 10000);
            }
            this.display();
          })
      );
      land(input);
      return;
    }

    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    const known = cache.accounts || [];
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const loanIds = (await readJSON(this.app, FILES.installmentDebts, [])).filter((d) => isLoan(d) && d.simplefin_id).map((d) => d.simplefin_id);
    const linkedIds = new Set(accounts.map((a) => a.simplefin_id).filter(Boolean).concat(loanIds));
    const last = cache.last_sync && cache.last_sync.at ? new Date(cache.last_sync.at) : null;
    const status = new Setting(wrap)
      .setName("Connected")
      .setDesc(
        `${known.length} SimpleFIN account${known.length === 1 ? "" : "s"} · ` +
          `${linkedIds.size} linked · ` +
          (last && !isNaN(last.getTime())
            ? `last synced ${formatChartDate(toLocalISO(last))} at ${last.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
            : "not synced yet")
      );
    status.addButton((b) =>
      b
        .setButtonText("Disconnect")
        .setWarning()
        .onClick(() => {
          new ConfirmModal(this.app, {
            title: "Disconnect SimpleFIN on this device?",
            body: [
              "Sync stops on this device. Transactions already imported stay, and account links are kept, so reconnecting picks up where it left off.",
              "To connect again you'll need a new setup token from SimpleFIN Bridge."
            ],
            confirmText: "Disconnect",
            onConfirm: async () => {
              await this.plugin.disconnectSimpleFIN();
              new Notice("SimpleFIN disconnected on this device.");
              this.display();
            }
          }).open();
        })
    );
    land(status.settingEl);

    const unlinked = known.filter((a) => !linkedIds.has(a.id));
    if (unlinked.length) {
      const note = wrap.createDiv({ cls: "budget-sync-unlinked" });
      note.createDiv({
        text: `Not linked yet — Edit an account below and choose it under “SimpleFIN account”:`,
        cls: "budget-muted"
      });
      const list = note.createEl("ul");
      unlinked.forEach((a) => list.createEl("li", { text: simplefinAccountLabel(a) }));
    }
  }

  async renderAccountSettings(containerEl) {
    containerEl = this.section(containerEl, "accounts", "Accounts", this.countLabel((await readJSON(this.app, FILES.accounts, [])).length, "account"));
    const accts = await readJSON(this.app, FILES.accounts, []);

    new Setting(containerEl).addButton((b) =>
      b
        .setButtonText("Add account")
        .setCta()
        .onClick(() => this.plugin.promptAddAccount(() => this.display()))
    );

    if (!accts.length) {
      containerEl.createEl("p", { text: "No accounts yet.", cls: "budget-muted" });
    } else {
      const ac = containerEl.createDiv({ cls: "budget-settings-cats" });
      const cashAcctHere = cashAccount(accts);
      accts.forEach((a) => {
        const row = ac.createDiv({ cls: "budget-cat-row" });
        const textCol = row.createDiv({ cls: "budget-cat-text-col" });
        textCol.createDiv({ text: `${a.institution || a.id}`, cls: "budget-cat-name" });
        textCol.createDiv({
          text: `${a.type} · $${(a.current_balance ?? 0).toFixed(2)}` +
            (a.credit_limit ? ` of $${a.credit_limit} limit` : "") +
            ` · id ${a.id}` +
            (a.simplefin_id ? " · syncs via SimpleFIN" : ""),
          cls: "budget-cat-usage"
        });
        // Where the balance came from, and which account the budget counts as
        // cash — the two things to check when a figure looks stuck.
        const from = balanceSourceText(a.balance_source, a.balance_updated_at);
        const isCash = cashAcctHere && cashAcctHere.id === a.id;
        const origin = from
          ? `Balance ${from}`
          : a.simplefin_id
            ? "Balance not yet dated by a sync"
            : a.balance_as_of
              ? `Balance as of ${formatChartDate(a.balance_as_of)}`
              : "";
        if (origin || isCash) {
          textCol.createDiv({
            text: [origin, isCash ? "the budget's cash on hand" : ""].filter(Boolean).join(" \u00b7 "),
            cls: "budget-cat-usage budget-account-source"
          });
        }
        const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });

        const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
        edit.onclick = async () => {
          const context = await this.plugin.simplefinLinkContext(a.id);
          new AddAccountModal(
            this.app,
            async (patch) => {
              const list = await readJSON(this.app, FILES.accounts, []);
              const i = list.findIndex((x) => x.id === a.id);
              if (i < 0) return;
              // A blank field saves as 0; on an account that had no balance, that
              // isn't a figure someone typed, so it isn't dated as one.
              const retyped =
                patch.current_balance != null &&
                patch.current_balance !== list[i].current_balance &&
                !(list[i].current_balance == null && patch.current_balance === 0);
              list[i] = Object.assign({}, list[i], patch);
              if (retyped) stampBalance(Object.assign(list[i], { balance_as_of: todayLocal() }), "manual");
              // A blank credit limit means "no limit", which has to remove the
              // field rather than store undefined.
              if (patch.credit_limit === undefined) delete list[i].credit_limit;
              if (!patch.simplefin_id) delete list[i].simplefin_id;
              await writeJSON(this.app, FILES.accounts, list);
              new Notice(`Updated ${patch.institution || a.id}.`);
              await this.plugin.refreshAfterDataChange();
              this.display();
            },
            a,
            context
          ).open();
        };

        const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
        del.onclick = async () => {
          const txs = await readJSON(this.app, FILES.transactions, []);
          const owned = txs.filter((t) => t.account_id === a.id).length;
          const debts = await readJSON(this.app, FILES.revolvingDebts, []);
          const linked = debts.filter((d) => d.account_id === a.id).length;
          const funds = cappedFunds(await readJSON(this.app, FILES.savingsGoals, [])).filter((f) => f.account_id === a.id);
          new ConfirmModal(this.app, {
            title: `Delete account “${a.id}”?`,
            body: [
              owned ? `${owned} imported transaction${owned === 1 ? "" : "s"} reference this account and will be left orphaned — they stay in your history but no longer belong to an account.` : "No transactions reference this account.",
              linked ? `${linked} credit card term record${linked === 1 ? "" : "s"} point here and will stop resolving. Delete those from the Debts tab too.` : null,
              funds.length
                ? `${funds.map((f) => f.name).join(" and ")} follow${funds.length === 1 ? "s" : ""} this account's balance and will show it as missing until pointed at another account.`
                : null
            ],
            onConfirm: async () => {
              const list = await readJSON(this.app, FILES.accounts, []);
              await writeJSON(this.app, FILES.accounts, list.filter((x) => x.id !== a.id));
              new Notice(`Deleted account ${a.id}.`);
              await this.plugin.refreshAfterDataChange();
              this.display();
            }
          }).open();
        };
      });
    }

  }

  // Investment accounts: kept apart from the bank accounts above because
  // nothing about them is cash. Their balances only come from statements.
  async renderPortfolioSettings(containerEl) {
    const accounts = await this.plugin.loadPortfolioAccounts();
    containerEl = this.section(containerEl, "portfolio", "Investment accounts", this.countLabel(accounts.length, "account"));
    containerEl.createEl("p", {
      text:
        "Retirement, HSA and brokerage accounts tracked on the Portfolio tab from pasted statements. " +
        "Read-only: they never count toward cash, Spendable, goals or debt.",
      cls: "budget-muted"
    });
    new Setting(containerEl).addButton((b) =>
      b
        .setButtonText("Add investment account")
        .setCta()
        .onClick(() => this.plugin.promptPortfolioAccount(null, () => this.display()))
    );
    if (!accounts.length) {
      containerEl.createEl("p", { text: "No investment accounts yet.", cls: "budget-muted" });
      return;
    }
    const snaps = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const list = containerEl.createDiv({ cls: "budget-settings-cats" });
    accounts.forEach((a) => {
      const count = snaps.filter((s) => s.account_id === a.id).length;
      const row = list.createDiv({ cls: "budget-cat-row" });
      const textCol = row.createDiv({ cls: "budget-cat-text-col" });
      textCol.createDiv({ text: a.label, cls: "budget-cat-name" });
      textCol.createDiv({
        text: [
          a.provider || null,
          PF_TYPES[a.type],
          pfCadence(a) === "none" ? "no reminders" : `${PF_CADENCES[pfCadence(a)].toLowerCase()} statements`,
          a.account_hint ? `ends ${a.account_hint}` : null,
          this.countLabel(count, "statement")
        ]
          .filter(Boolean)
          .join(" · "),
        cls: "budget-cat-usage"
      });
      const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });
      const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
      edit.onclick = () => this.plugin.promptPortfolioAccount(a, () => this.display());
      const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
      del.onclick = () => {
        new ConfirmModal(this.app, {
          title: `Delete ${a.label}?`,
          body: [
            count
              ? `Its ${this.countLabel(count, "imported statement")} will be deleted with it, and drop out of the Portfolio total and chart.`
              : "It has no imported statements."
          ],
          confirmText: "Delete",
          onConfirm: async () => {
            await this.plugin.deletePortfolioAccount(a);
            this.display();
          }
        }).open();
      };
    });
  }
}

export { AccountSettings };
