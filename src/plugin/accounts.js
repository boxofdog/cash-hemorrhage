// Accounts: adding one, and updating a balance.

import { Notice } from "obsidian";
import { adoptCashBalance, stampBalance } from "../budget/balance-source.js";
import { FILES } from "../core/constants.js";
import { todayLocal } from "../core/dates.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { debtLabel } from "../debts/common.js";
import { reanchorCardBalance } from "../debts/credit-cards.js";
import { isLoan } from "../debts/loans.js";
import { AddAccountModal, QuickBalanceModal } from "../ui/modals/accounts.js";

class AccountCommands {
  async promptQuickBalance() {
    const accounts = await readJSON(this.app, FILES.accounts, []);
    new QuickBalanceModal(this.app, accounts, async (patch) => {
      await this.applyBalancePatch(patch);
      new Notice("Balances updated.");
      await this.refreshAfterDataChange();
    }).open();
  }

  // One path for "these accounts now have these balances", whether typed into
  // the quick editor or reported by a bank feed. A card balance is the same fact
  // the Debts tab reports, so the card is re-anchored rather than left with two
  // figures; checking drives the period's cash on hand, so that moves too.
  // `asOf` is one date for every account, or a map of account id to date.
  // `source` is "simplefin" for a sync and "manual" for anything typed; each
  // account written is stamped with it and the moment the figure is from (see
  // stampBalance), which is how the pay period knows its own copy of checking
  // is out of date. `at` is that moment — SimpleFIN's balance time, one per
  // account — and is now for anything typed. Stamping a sync's figures with
  // the time of the sync let a bank's five-day-old balance pass for newer than
  // one typed that morning.
  async applyBalancePatch(patch, { asOf = null, at = null, source = "manual" } = {}) {
    const list = await readJSON(this.app, FILES.accounts, []);
    const dateFor = (id) => (asOf && typeof asOf === "object" ? asOf[id] || null : asOf) || todayLocal();
    const now = new Date().toISOString();
    const stampFor = (id) => (at && typeof at === "object" ? at[id] || null : at) || now;
    list.forEach((a) => {
      if (patch[a.id] != null) {
        a.current_balance = patch[a.id];
        // When the figure is from. A capped fund shows it, because it claims to
        // be the account's live balance and a stale one should look stale.
        a.balance_as_of = dateFor(a.id);
        stampBalance(a, source, stampFor(a.id));
      }
    });
    await writeJSON(this.app, FILES.accounts, list);

    for (const a of list) {
      if (a.type === "credit_card" && patch[a.id] != null) {
        await reanchorCardBalance(this.app, a.id, patch[a.id], asOf && typeof asOf === "object" ? asOf[a.id] || null : asOf);
      }
    }

    // The period's cash on hand follows at once; recalculate would catch it up
    // anyway, but callers that don't recalculate still see the new figure.
    if (this.lastPaycheckInputs) adoptCashBalance(this.lastPaycheckInputs, list, await readJSON(this.app, FILES.transactions, []));
    return list;
  }

  // `onDone` runs only after an account is actually saved. The modal returns as
  // soon as it opens, so a caller that needs to re-render its own list can't do
  // it by awaiting this call.
  // What the account modal needs to offer SimpleFIN links.
  async simplefinLinkContext(exceptId = null) {
    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const linkedBy = {};
    accounts.forEach((a) => {
      if (a.simplefin_id && a.id !== exceptId) linkedBy[a.simplefin_id] = a.institution || a.id;
    });
    // A loan following one for its balance has it too.
    (await readJSON(this.app, FILES.installmentDebts, [])).forEach((d) => {
      if (isLoan(d) && d.simplefin_id) linkedBy[d.simplefin_id] = debtLabel(d);
    });
    return { simplefinAccounts: this.hasSimpleFINConnection() ? cache.accounts || [] : [], linkedBy };
  }

  async promptAddAccount(onDone = null) {
    const context = await this.simplefinLinkContext();
    new AddAccountModal(this.app, async (account) => {
      if (!account.id) {
        new Notice("Account ID is required.");
        return;
      }
      const accounts = await readJSON(this.app, FILES.accounts, []);
      if (accounts.some((a) => a.id === account.id)) {
        new Notice(`An account with ID "${account.id}" already exists.`);
        return;
      }
      if (!account.simplefin_id) delete account.simplefin_id;
      // A typed balance is as of today. A synced account's balance comes from
      // its first sync, and a blank field saves as 0, so dating that 0 today
      // would pass it off as a real, fresh balance.
      if (!account.simplefin_id && account.current_balance != null) stampBalance(Object.assign(account, { balance_as_of: todayLocal() }), "manual");
      accounts.push(account);
      await writeJSON(this.app, FILES.accounts, accounts);
      new Notice(`Added account: ${account.id}`);
      await this.refreshAfterDataChange();
      if (onDone) await onDone(account);
    }, null, context).open();
  }
}

export { AccountCommands };
