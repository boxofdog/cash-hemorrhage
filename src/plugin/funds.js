// Capped funds: adding, editing, moving and deleting.

import { Notice } from "obsidian";
import { accountLabel, stampBalance } from "../budget/balance-source.js";
import { FILES } from "../core/constants.js";
import { genId } from "../core/ids.js";
import { formatMoneyInput, round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { simplefinAccountLabel } from "../integrations/simplefin/accounts.js";
import { FUND_PLACEMENT_PLACES, FUND_PLACEMENTS, fundPlacement } from "../savings/capped-funds.js";
import { cappedFunds, isCappedFund } from "../savings/goal-kinds.js";
import { CappedFundModal } from "../ui/modals/goals.js";

class FundCommands {
  // What a capped fund can be bound to. Its balance has to follow the account,
  // so only accounts that sync through SimpleFIN qualify, plus SimpleFIN
  // accounts not yet added here (choosing one adds it). Checking and cards are
  // left out: checking is the cash the budget already counts, and a card
  // balance is debt, not savings.
  async fundAccountChoices(fund = null) {
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    const connected = this.hasSimpleFINConnection();
    const takenBy = new Map(
      cappedFunds(goals)
        .filter((f) => !fund || f.id !== fund.id)
        .map((f) => [f.account_id, f.name])
    );
    const money = (v) => (v != null && Number.isFinite(Number(v)) ? ` \u00b7 $${formatMoneyInput(Number(v))}` : "");
    const choices = [];
    const linked = new Set();
    const unlinkedLocal = [];
    accounts.forEach((a) => {
      if (a.simplefin_id) linked.add(a.simplefin_id);
      const current = !!fund && fund.account_id === a.id;
      const spendable = a.type === "checking" || a.type === "credit_card";
      if (!spendable && !a.simplefin_id && !current) unlinkedLocal.push(accountLabel(a));
      if (!current && (spendable || !a.simplefin_id)) return;
      const taken = takenBy.get(a.id) || null;
      choices.push({
        value: `local:${a.id}`,
        label:
          `${accountLabel(a)}${money(a.current_balance)}` +
          (a.simplefin_id ? "" : " (doesn't sync)") +
          (taken ? ` (used by ${taken})` : ""),
        takenBy: taken
      });
    });
    // Adding a SimpleFIN account here is only offered when nothing already in
    // your accounts could be the same one. A savings account kept by CSV and
    // not linked yet may well be it, and adding it again would import its whole
    // history a second time under a new name. Linking it (Settings → Accounts)
    // is the path that recognises what's already imported.
    if (connected && !unlinkedLocal.length) {
      (cache.accounts || []).forEach((sf) => {
        if (!sf || !sf.id || linked.has(sf.id)) return;
        if (sf.currency && sf.currency !== "USD") return;
        // A savings account below zero is almost certainly a card reported the
        // usual way; it can't back a fund.
        if (sf.balance != null && Number(sf.balance) < 0) return;
        choices.push({ value: `sf:${sf.id}`, label: `${simplefinAccountLabel(sf)} \u2014 adds it to your accounts`, simplefin: sf });
      });
    }
    // An edit whose account was deleted still has to show something selected.
    if (fund && fund.account_id && !choices.some((c) => c.value === `local:${fund.account_id}`)) {
      choices.unshift({ value: `local:${fund.account_id}`, label: `${fund.account_id} (no longer in your accounts)`, missing: true });
    }
    return { choices, connected, unlinkedLocal: connected ? unlinkedLocal : [] };
  }


  async promptCappedFund(existing = null, onDone = null) {
    const { choices, connected, unlinkedLocal } = await this.fundAccountChoices(existing);
    new CappedFundModal(
      this.app,
      {
        existing,
        choices,
        connected,
        unlinkedLocal,
        openBankSync: () => this.openSettings({ focus: "simplefin" })
      },
      async (data) => {
        const saved = await this.saveCappedFund(existing, data, choices);
        if (saved && onDone) await onDone(saved);
      }
    ).open();
  }

  // Creates or updates a capped fund. Choosing a SimpleFIN account that isn't
  // in the plugin yet adds it as a savings account first, linked to that feed.
  async saveCappedFund(existing, data, choices = []) {
    const choice = String(data.choice || "");
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const accounts = await readJSON(this.app, FILES.accounts, []);
    let accountId = null;
    let added = null;
    if (choice.startsWith("local:")) {
      accountId = choice.slice("local:".length);
    } else if (choice.startsWith("sf:")) {
      const sfId = choice.slice("sf:".length);
      const offered = choices.find((c) => c.value === choice);
      const sf = offered && offered.simplefin;
      // Linked meanwhile (another device, another modal): use that account
      // rather than linking the same feed twice, which imports everything twice.
      const already = accounts.find((a) => a.simplefin_id === sfId);
      if (already) {
        accountId = already.id;
      } else {
        if (!sf) {
          new Notice("That SimpleFIN account isn't in the last report any more. Sync, then try again.");
          return null;
        }
        // A fresh id: not another account's, not one a fund still points at,
        // and not one old transactions still carry — the new account would
        // quietly inherit either.
        const inUse = new Set(accounts.map((a) => a.id));
        goals.forEach((g) => g && g.account_id && inUse.add(g.account_id));
        (await readJSON(this.app, FILES.transactions, [])).forEach((t) => t && t.account_id && inUse.add(t.account_id));
        const base = String(sf.name || "Savings").trim() || "Savings";
        let id = base;
        for (let n = 2; inUse.has(id); n++) id = `${base} ${n}`;
        added = {
          id,
          type: "savings",
          institution: sf.org ? `${sf.org} \u2014 ${base}` : base,
          current_balance: sf.balance != null && Number.isFinite(Number(sf.balance)) ? round2(Number(sf.balance)) : null,
          csv_source: "mainbank",
          invert_positive_charges: false,
          simplefin_id: sfId,
          last_imported_through: null
        };
        // Dated only when SimpleFIN dated it. An undated balance asks for
        // nothing until the first sync dates it.
        if (added.current_balance != null && sf.balance_date) added.balance_as_of = sf.balance_date;
        if (added.current_balance != null) stampBalance(added, "simplefin");
        accountId = id;
      }
    }
    if (!accountId) {
      new Notice("Choose the account this fund follows.");
      return null;
    }

    // Checked before anything is written, so a refusal leaves nothing behind.
    const clash = cappedFunds(goals).find((f) => f.account_id === accountId && (!existing || f.id !== existing.id));
    if (clash) {
      // Two funds on one account would each count the same dollars.
      new Notice(`${clash.name} already follows that account. One account can back one fund.`);
      return null;
    }
    const i = existing ? goals.findIndex((g) => g.id === existing.id) : -1;
    if (existing && i < 0) {
      new Notice(`Couldn't find ${existing.name} any more, so nothing was saved.`);
      return null;
    }

    if (added) {
      accounts.push(added);
      await writeJSON(this.app, FILES.accounts, accounts);
    }
    const fields = {
      name: data.name,
      target_amount: data.target_amount,
      account_id: accountId,
      placement: FUND_PLACEMENTS.includes(data.placement) ? data.placement : "cards"
    };
    let fund;
    if (existing) {
      goals[i] = Object.assign({}, goals[i], fields, { kind: "capped" });
      fund = goals[i];
    } else {
      fund = Object.assign({ id: genId("fund"), kind: "capped" }, fields);
      goals.push(fund);
    }
    await writeJSON(this.app, FILES.savingsGoals, goals);

    // A sync in flight is about to rewrite the ledger and pairs transfers as it
    // does; relabelling now would race it for the same file.
    // Remembered, and run when the sync finishes.
    if (this.syncing) this.fundRelabelPending = true;
    const filed = this.syncing ? 0 : await this.relabelFundTransfers();
    const account = added || accounts.find((a) => a.id === accountId);
    const bits = [
      existing ? `Updated ${fund.name}.` : `Created ${fund.name}, following ${accountLabel(account) || accountId}.`
    ];
    if (added) bits.push("It was added to your accounts; its transactions come in with the next sync.");
    if (filed) bits.push(`${filed} transfer${filed === 1 ? "" : "s"} with it ${filed === 1 ? "was" : "were"} filed as ${filed === 1 ? "a transfer" : "transfers"}.`);
    new Notice(bits.join(" "), 8000);
    await this.refreshAfterDataChange();
    return fund;
  }

  async moveCappedFund(fundId, placement) {
    if (!FUND_PLACEMENTS.includes(placement)) return false;
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const i = goals.findIndex((g) => g.id === fundId && isCappedFund(g));
    if (i < 0 || fundPlacement(goals[i]) === placement) return false;
    goals[i].placement = placement;
    await writeJSON(this.app, FILES.savingsGoals, goals);
    new Notice(`${goals[i].name} moved to ${FUND_PLACEMENT_PLACES[placement]}.`);
    // Where it shows changes nothing the allocator reads, so a repaint will do.
    this.refreshAllDashboards();
    return true;
  }

  async deleteCappedFund(fund) {
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    await writeJSON(this.app, FILES.savingsGoals, goals.filter((g) => g.id !== fund.id));
    new Notice(`Deleted ${fund.name}. Its account and transactions are untouched.`);
    await this.refreshAfterDataChange();
  }
}

export { FundCommands };
