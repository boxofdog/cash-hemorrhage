// Investment accounts: adding, editing, deleting, and importing statements.

import { Notice } from "obsidian";
import { FILES } from "../core/constants.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { normalizePortfolioAccounts, seedPortfolioAccounts } from "../portfolio/accounts.js";
import { pfPlaceSnapshot, removePortfolioSnapshot } from "../portfolio/snapshots.js";
import { ConfirmModal } from "../ui/modals/confirm.js";
import { ManualBalanceModal } from "../ui/modals/manual-entry.js";
import { PortfolioAccountModal, PortfolioImportModal } from "../ui/modals/portfolio.js";

class PortfolioCommands {
  // Type in what an investment account is worth, without a statement.
  async promptAddInvestmentBalance() {
    const accounts = await this.loadPortfolioAccounts();
    if (!accounts.length) {
      new Notice("Add an investment account first.");
      return;
    }
    new ManualBalanceModal(this.app, { accounts }, async (snapshot) => {
      const list = await readJSON(this.app, FILES.portfolioSnapshots, []);
      const place = pfPlaceSnapshot(list, snapshot);
      const save = async () => {
        const fresh = await readJSON(this.app, FILES.portfolioSnapshots, []);
        const again = pfPlaceSnapshot(fresh, snapshot);
        if (again.index >= 0) fresh[again.index] = snapshot;
        else fresh.push(snapshot);
        fresh.sort((a, b) => (a.statement_end < b.statement_end ? -1 : 1));
        await writeJSON(this.app, FILES.portfolioSnapshots, fresh);
        new Notice("Balance saved.");
        this.refreshDashboard();
      };
      if (place.status === "same") {
        new Notice("That balance is already saved.");
        return;
      }
      if (place.status === "replace") {
        const old = list[place.index];
        new ConfirmModal(this.app, {
          title: "Replace the saved balance?",
          body: `There's already one for ${snapshot.statement_end}: $${round2(old.ending_value).toFixed(2)} \u2192 $${round2(snapshot.ending_value).toFixed(2)}.`,
          confirmText: "Replace",
          onConfirm: save
        }).open();
        return;
      }
      await save();
    }).open();
  }

  async promptPortfolioImport() {
    new PortfolioImportModal(this.app, this, () => this.refreshDashboard()).open();
  }

  // Investment accounts are the user's own, kept in portfolio_accounts.json and
  // deliberately separate from FILES.accounts — they are never reconciled
  // against cash balances. A missing file is rebuilt from what existing
  // snapshots point at (a vault from before accounts were editable); an empty
  // one stays empty, because that's someone who deleted them all.
  async loadPortfolioAccounts() {
    const stored = await readJSON(this.app, FILES.portfolioAccounts, null);
    if (Array.isArray(stored)) return normalizePortfolioAccounts(stored);
    const snapshots = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const seeded = seedPortfolioAccounts(snapshots);
    await writeJSON(this.app, FILES.portfolioAccounts, seeded);
    return normalizePortfolioAccounts(seeded);
  }

  async ensurePortfolioAccounts() {
    return this.loadPortfolioAccounts();
  }

  // Adds or replaces one account, by id.
  async savePortfolioAccount(account) {
    const list = await this.loadPortfolioAccounts();
    const i = list.findIndex((a) => a.id === account.id);
    if (i >= 0) list[i] = account;
    else list.push(account);
    await writeJSON(this.app, FILES.portfolioAccounts, list);
    return account;
  }

  async promptPortfolioAccount(existing, onDone, prefill = null, onCancel = null) {
    const others = await this.loadPortfolioAccounts();
    const modal = new PortfolioAccountModal(this.app, { existing, prefill, others, onCancel }, async (account) => {
      // Checked again against the file: two forms open at once each checked a
      // list read before the other saved.
      const now = await this.loadPortfolioAccounts();
      const clash = now.find((o) => o.id !== account.id && o.label.toLowerCase() === account.label.toLowerCase());
      if (clash) {
        new Notice(`There's already an account called ${clash.label}. Nothing was saved.`);
        if (onCancel) onCancel();
        return;
      }
      await this.savePortfolioAccount(account);
      new Notice(`${existing ? "Updated" : "Added"} ${account.label}.`);
      if (onDone) await onDone(account);
      await this.refreshDashboard();
    });
    modal.open();
  }

  // Removing an account removes its statements with it — they'd otherwise sit
  // in the file belonging to nothing, and come back if an account were ever
  // given the same id.
  async deletePortfolioAccount(account) {
    const list = await this.loadPortfolioAccounts();
    await writeJSON(this.app, FILES.portfolioAccounts, list.filter((a) => a.id !== account.id));
    const snaps = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const kept = snaps.filter((s) => s.account_id !== account.id);
    if (kept.length !== snaps.length) await writeJSON(this.app, FILES.portfolioSnapshots, kept);
    new Notice(`Deleted ${account.label}${kept.length !== snaps.length ? ` and its ${snaps.length - kept.length} statement(s)` : ""}.`);
    await this.refreshDashboard();
  }

  // One saved statement or typed-in balance.
  confirmRemoveSavedBalance(account, snap) {
    new ConfirmModal(this.app, {
      title: "Remove this balance?",
      body: [`${account.label} \u00b7 ${snap.statement_end} \u00b7 $${round2(snap.ending_value || 0).toFixed(2)}`],
      confirmText: "Remove",
      onConfirm: async () => {
        const list = await readJSON(this.app, FILES.portfolioSnapshots, []);
        const r = removePortfolioSnapshot(list, account.id, snap.statement_end);
        if (r.removed) await writeJSON(this.app, FILES.portfolioSnapshots, r.snapshots);
        new Notice("Balance removed.");
        this.refreshDashboard();
      }
    }).open();
  }
}

export { PortfolioCommands };
