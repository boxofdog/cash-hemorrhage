// Bank sync through SimpleFIN Bridge: connecting, the daily request allowance,
// and syncing.

import { Notice, requestUrl } from "obsidian";
import { accountLabel } from "../budget/balance-source.js";
import { FILES } from "../core/constants.js";
import { todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { debtLabel } from "../debts/common.js";
import { isLoan } from "../debts/loans.js";
import { simplefinLoanUpdates, simplefinLocalBalance } from "../integrations/simplefin/accounts.js";
import {
  claimSimpleFINToken, fetchSimpleFINData, redactSimpleFIN, simplefinConnectionProblems,
  simplefinStartDate
} from "../integrations/simplefin/client.js";
import {
  SIMPLEFIN_ADVISORY, SIMPLEFIN_DAILY_LIMIT, SIMPLEFIN_SECRET_ID
} from "../integrations/simplefin/constants.js";
import { SimpleFINError } from "../integrations/simplefin/errors.js";
import { mergeSimpleFINTransactions } from "../integrations/simplefin/merge.js";
import { simplefinToLocalTransactions } from "../integrations/simplefin/normalize.js";
import { applyCategorization } from "../transactions/categorization.js";
import { refreshCategoryUsageOrder } from "../transactions/category-order.js";
import { withoutDeletedTransactions } from "../transactions/deletion.js";
import { ImportResultModal } from "../ui/modals/import.js";

class SimpleFINSync {
  // ---------- SimpleFIN ----------

  // The access URL is a password to every linked bank account, so it never goes
  // in the vault. Obsidian's secret storage (1.11.4+) keeps it outside the vault
  // files, per device; older versions fall back to Obsidian's vault-scoped local
  // storage, which is also kept out of the vault files.
  getSimpleFINAccess() {
    const ss = this.app && this.app.secretStorage;
    if (ss && typeof ss.getSecret === "function") {
      try {
        const v = ss.getSecret(SIMPLEFIN_SECRET_ID);
        if (v) return String(v);
      } catch (e) {
        /* fall through */
      }
    }
    if (this.app && typeof this.app.loadLocalStorage === "function") {
      const v = this.app.loadLocalStorage(SIMPLEFIN_SECRET_ID);
      if (v) return String(v);
    }
    return null;
  }

  setSimpleFINAccess(value) {
    const ss = this.app && this.app.secretStorage;
    let stored = false;
    if (ss && typeof ss.setSecret === "function") {
      try {
        ss.setSecret(SIMPLEFIN_SECRET_ID, value || "");
        stored = true;
      } catch (e) {
        /* fall back below */
      }
    }
    if (this.app && typeof this.app.saveLocalStorage === "function") {
      // Only a fallback: once the keychain holds it, any older copy is cleared.
      this.app.saveLocalStorage(SIMPLEFIN_SECRET_ID, stored ? null : value || null);
      if (value) stored = true;
    }
    if (value && !stored) {
      throw new SimpleFINError("storage", "This version of Obsidian has nowhere safe to keep the connection. Update Obsidian and try again.");
    }
  }

  hasSimpleFINConnection() {
    return !!this.getSimpleFINAccess();
  }

  // Checked before a setup token is claimed: a token works once, so claiming
  // one with nowhere to keep the result would simply waste it.
  canStoreSimpleFINAccess() {
    const ss = this.app && this.app.secretStorage;
    return !!((ss && typeof ss.setSecret === "function") || (this.app && typeof this.app.saveLocalStorage === "function"));
  }

  // requestUrl, with each request logged against the daily allowance as it
  // goes out — not before, so input rejected without a request costs nothing.
  simplefinRequest() {
    return async (req) => {
      await this.logSimpleFINRequest();
      return requestUrl(req);
    };
  }

  // Every request counts against the Bridge's daily allowance, whether or not it
  // succeeds, so it's logged before it goes out.
  async simplefinAllowance() {
    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    const now = Date.now();
    const recent = (cache.requests || []).filter((t) => Number.isFinite(t) && now - t < 86400000);
    return { cache, recent, ok: recent.length < SIMPLEFIN_DAILY_LIMIT };
  }

  async logSimpleFINRequest() {
    const { cache, recent } = await this.simplefinAllowance();
    await writeJSON(this.app, FILES.simplefinAccounts, Object.assign({}, cache, { requests: recent.concat(Date.now()) }));
  }

  async rememberSimpleFINAccounts(accounts, extra = {}) {
    const cache = await readJSON(this.app, FILES.simplefinAccounts, {});
    await writeJSON(
      this.app,
      FILES.simplefinAccounts,
      Object.assign({}, cache, extra, {
        fetched_at: new Date().toISOString(),
        accounts: accounts.map((a) => ({
          id: a.id,
          name: a.name,
          org: a.org,
          currency: a.currency,
          balance: a.balance,
          balance_date: a.balanceDate
        }))
      })
    );
  }

  // Claims the token if it is one, stores the connection, and asks once for
  // balances only — which both proves the connection works and lists the
  // accounts, so they can be linked before the first real sync.
  async connectSimpleFIN(input) {
    if (!this.canStoreSimpleFINAccess()) {
      throw new SimpleFINError("storage", "This version of Obsidian has nowhere safe to keep the connection. Update Obsidian and try again.");
    }
    // Connecting takes two requests: the claim, then the account list.
    const { recent } = await this.simplefinAllowance();
    if (recent.length + 2 > SIMPLEFIN_DAILY_LIMIT) {
      throw new SimpleFINError("quota", `SimpleFIN has been asked ${recent.length} times in the last 24 hours. Try again later.`);
    }
    const request = this.simplefinRequest();
    const access = await claimSimpleFINToken(input, { request });
    // Stored before anything else can fail: a setup token can't be claimed twice.
    this.setSimpleFINAccess(access);
    this.refreshDashboard();
    // From here on it IS connected, so a failure listing accounts is reported as
    // that rather than as a failed connection. Sync lists them again.
    try {
      const data = await fetchSimpleFINData(access, { balancesOnly: true, request });
      await this.rememberSimpleFINAccounts(data.accounts);
      return data;
    } catch (e) {
      if (!(e instanceof SimpleFINError)) console.error("Budget Tracker: SimpleFIN account list failed —", redactSimpleFIN(e && e.message));
      return { accounts: [], errors: [], ambiguous: [], warning: e instanceof SimpleFINError ? e.message : "Something unexpected went wrong." };
    }
  }

  // Forgets the connection on this device. Account links stay, so reconnecting
  // picks up where it left off.
  async disconnectSimpleFIN() {
    this.setSimpleFINAccess(null);
    this.refreshDashboard();
  }

  async syncSimpleFIN() {
    if (this.syncing) return null;
    const access = this.getSimpleFINAccess();
    if (!access) {
      this.openSettings({ focus: "simplefin" });
      return null;
    }
    const allowance = await this.simplefinAllowance();
    if (!allowance.ok) {
      new Notice(
        `SimpleFIN has been asked ${allowance.recent.length} times in the last 24 hours. It allows about 24 a day ` +
          "and turns access off for going well past that, so this one is being skipped. Try again later.",
        10000
      );
      return null;
    }

    this.syncing = true;
    this.refreshAllDashboards();
    let wrote = false;
    try {
      const today = todayLocal();
      const accounts = await readJSON(this.app, FILES.accounts, []);
      const linked = accounts.filter((a) => a.simplefin_id);
      // Loans follow a SimpleFIN account for its balance only; their payments
      // are seen from checking, where they leave.
      const loanLinks = (await readJSON(this.app, FILES.installmentDebts, [])).filter((d) => isLoan(d) && d.simplefin_id);
      const startDate = simplefinStartDate(linked, today);

      const data = await fetchSimpleFINData(access, {
        startDate,
        balancesOnly: linked.length === 0,
        request: this.simplefinRequest()
      });

      const byId = new Map(data.accounts.map((a) => [a.id, a]));
      const issues = [];
      const notes = [];
      // Connection problems are summed up in a line per bank; anything else
      // SimpleFIN reports goes in the details as it said it.
      const problems = simplefinConnectionProblems(
        data.errors,
        linked
          .map((local) => ({ local, sf: byId.get(local.simplefin_id) || null }))
          .concat(loanLinks.map((l) => ({ local: { id: l.id, institution: debtLabel(l) }, sf: byId.get(l.simplefin_id) || null }))),
        today
      );
      data.errors.filter((e) => !problems.explained.has(e)).forEach((e) => issues.push(`From your bank via SimpleFIN: ${e.message}`));
      // An error names an account, a whole bank connection, or nothing. Whatever
      // it covers may have come back incomplete, so those accounts don't count
      // as imported through today — the next sync reaches back over the gap.
      // Advice about the request itself covers nothing.
      const errorCovers = (sf) =>
        data.errors.some((e) =>
          !SIMPLEFIN_ADVISORY.test(e.message) && (e.accountId ? e.accountId === sf.id : e.connId ? e.connId === sf.connId : true)
        );

      let ledger = await readJSON(this.app, FILES.transactions, []);
      const totals = { added: 0, claimed: 0, settled: 0, duplicates: 0 };
      const balances = {};
      const asOf = {}; // each account's balance is as of its own date
      const balanceAt = {}; // …and moment, which is what orders it against a typed one
      const syncStartedAt = new Date().toISOString();
      const clean = [];

      for (const local of linked) {
        const label = local.institution || local.id;
        const sf = byId.get(local.simplefin_id);
        if (data.ambiguous.includes(local.simplefin_id)) {
          issues.push(`${label}: two SimpleFIN connections use the same account id, so this link can't be followed. Nothing was imported for it.`);
          continue;
        }
        if (!sf) {
          issues.push(`${label}: SimpleFIN didn't include this account. It may have been removed from your SimpleFIN connection.`);
          continue;
        }
        if (sf.currency !== "USD") {
          issues.push(`${label}: SimpleFIN reports it in ${sf.currency}, and this plugin budgets in dollars. Nothing was imported for it.`);
          continue;
        }
        const rows = simplefinToLocalTransactions(sf, local);
        if (rows.invalid) {
          issues.push(
            `${label}: ${rows.invalid} transaction${rows.invalid === 1 ? "" : "s"} from SimpleFIN had no usable id, date or amount and ${rows.invalid === 1 ? "wasn't" : "weren't"} imported.`
          );
        }
        const live = withoutDeletedTransactions(rows.transactions, await readJSON(this.app, FILES.deletedTransactions, []));
        const r = mergeSimpleFINTransactions(ledger, live.kept, startDate);
        r.duplicates += live.dropped;
        ledger = r.merged;
        totals.added += r.added;
        totals.claimed += r.claimed;
        totals.settled += r.settled;
        totals.duplicates += r.duplicates;
        issues.push(...r.issues.map((x) => `${label}: ${x}`));

        const bal = simplefinLocalBalance(local, sf);
        if (bal != null) {
          balances[local.id] = bal;
          if (sf.balanceDate) asOf[local.id] = sf.balanceDate;
          // Never later than now: a bank clock ahead of this one mustn't make its
          // figure outrank one typed a minute ago.
          if (sf.balanceAt) balanceAt[local.id] = sf.balanceAt < syncStartedAt ? sf.balanceAt : syncStartedAt;
        }
        // The import marker only moves for an account that came through cleanly,
        // the same rule the CSV importer follows.
        if (!r.issues.length && !rows.invalid && !errorCovers(sf)) clean.push(local.id);
      }

      const linkedIds = new Set(linked.map((a) => a.simplefin_id).concat(loanLinks.map((l) => l.simplefin_id)));
      const unlinked = data.accounts.filter((a) => !linkedIds.has(a.id));

      // Nothing is written until everything above has succeeded.
      let fundTransfers = 0;
      let goalTransfers = 0;
      // A balance typed after the moment SimpleFIN's figure is from is newer
      // than it, and stays: a bank that hasn't refreshed SimpleFIN in five days
      // mustn't put a five-day-old balance over one entered this morning.
      const keptTyped = [];
      Object.keys(balances).forEach((id) => {
        const local = accounts.find((a) => a && a.id === id);
        if (local && balanceAt[id] && local.balance_source && local.balance_source !== "simplefin" && local.balance_updated_at && local.balance_updated_at > balanceAt[id]) {
          keptTyped.push(local);
          delete balances[id];
          delete asOf[id];
        }
      });
      const loanUpdates = simplefinLoanUpdates(loanLinks, byId, syncStartedAt, { ambiguous: data.ambiguous || [] });
      loanUpdates.refused.forEach((x) => issues.push(`${debtLabel(x.loan)}: ${x.why}. Its balance wasn't changed.`));
      loanUpdates.missing.forEach((l) => issues.push(`${debtLabel(l)}: SimpleFIN didn't include its account. It may have been removed from your SimpleFIN connection.`));
      loanUpdates.kept.forEach((l) => keptTyped.push({ id: l.id, institution: debtLabel(l) }));
      const loansChanged = loanUpdates.updates.filter((u) => Math.abs(u.amount - u.was) >= 0.005).length;
      const balancesChanged = loansChanged + Object.keys(balances).filter((id) => {
        const local = accounts.find((a) => a && a.id === id);
        return !local || local.current_balance == null || Math.abs(round2(Number(local.current_balance)) - balances[id]) >= 0.005;
      }).length;
      if (linked.length) {
        const rules = await readJSON(this.app, FILES.rules, []);
        applyCategorization(ledger, rules);
        wrote = true;
        // After categorising, so it can tell an uncategorised half from one the
        // rules have already filed; before writing, so it lands in this write.
        fundTransfers = await this.pairFundTransfersIn(ledger);
        goalTransfers = await this.assignGoalTransfersIn(ledger);
        await writeJSON(this.app, FILES.transactions, ledger);
        await refreshCategoryUsageOrder(this.app, ledger);
        if (Object.keys(balances).length) await this.applyBalancePatch(balances, { asOf, at: balanceAt, source: "simplefin" });
        if (clean.length) {
          const list = await readJSON(this.app, FILES.accounts, []);
          list.forEach((a) => {
            if (clean.includes(a.id)) a.last_imported_through = today;
          });
          await writeJSON(this.app, FILES.accounts, list);
        }
      }
      if (loanUpdates.updates.length) {
        const plans = await readJSON(this.app, FILES.installmentDebts, []);
        loanUpdates.updates.forEach((u) => {
          const loan = plans.find((d) => d && d.id === u.id);
          if (loan) loan.balance_anchor = { amount: u.amount, date: u.date, at: u.at, source: "simplefin" };
        });
        await writeJSON(this.app, FILES.installmentDebts, plans);
        wrote = true;
        await this.snapshotDebt();
      }
      await this.rememberSimpleFINAccounts(data.accounts, {
        last_sync: { at: new Date().toISOString(), added: totals.added, claimed: totals.claimed }
      });

      const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
      let msg;
      if (!linked.length && !loanLinks.length) {
        msg = data.accounts.length
          ? `Found ${plural(data.accounts.length, "SimpleFIN account", "SimpleFIN accounts")}, none linked yet. Link them in Settings → Accounts (Edit → SimpleFIN account), then sync again.`
          : "SimpleFIN didn't report any accounts. Add a bank connection in SimpleFIN Bridge first.";
      } else {
        // Short on purpose: what came in, then only what needs you. Matched CSV
        // rows and filed transfers are housekeeping and go in the details.
        const head = [totals.added ? `Synced ${plural(totals.added, "new transaction", "new transactions")}` : "Synced \u2014 nothing new"];
        if (balancesChanged) head.push(plural(balancesChanged, "balance updated", "balances updated"));
        const lines = [head.join(" \u00b7 ") + "."];
        lines.push(...problems.lines);
        if (keptTyped.length) lines.push(`Kept your newer typed balance for ${keptTyped.map((a) => accountLabel(a)).join(", ")}.`);
        if (unlinked.length) lines.push(`${plural(unlinked.length, "SimpleFIN account isn't", "SimpleFIN accounts aren't")} linked yet.`);
        if (issues.length) lines.push(`${plural(issues.length, "other issue", "other issues")} \u2014 see details.`);
        msg = lines.join("\n");
        if (totals.claimed) notes.push(`Matched ${plural(totals.claimed, "transaction", "transactions")} you'd already imported from CSV instead of adding ${totals.claimed === 1 ? "it" : "them"} again.`);
        if (fundTransfers) notes.push(`Filed ${plural(fundTransfers, "transfer", "transfers")} with a capped fund's account as ${fundTransfers === 1 ? "a transfer" : "transfers"}, so ${fundTransfers === 1 ? "it isn't" : "they aren't"} counted as spending or income.`);
        if (goalTransfers) notes.push(`Added ${plural(goalTransfers, "savings transfer", "savings transfers")} to ${goalTransfers === 1 ? "its goal" : "their goals"}.`);
      }
      new Notice(msg, issues.length || problems.lines.length ? 12000 : 6000);
      if (totals.settled) notes.push(`${plural(totals.settled, "pending charge", "pending charges")} from earlier imports settled into ${totals.settled === 1 ? "its" : "their"} posted form.`);
      if (issues.length) {
        new ImportResultModal(this.app, {
          title: "Sync finished \u2014 needs a look",
          status: "review",
          message: msg,
          notes,
          issues,
          sourceRemoved: false
        }).open();
      }

      await this.refreshAfterDataChange();
      return { ...totals, unlinked: unlinked.length, issues };
    } catch (e) {
      // Past the first write, some of the sync is saved. Running it again is
      // safe — ids stop anything coming in twice, and balances are simply set
      // again — so that's what the message says to do.
      const message = wrote
        ? "It stopped partway through saving. Sync again to finish — nothing will be imported twice."
        : e instanceof SimpleFINError
        ? e.message
        : "Something unexpected went wrong. Nothing was changed.";
      console.error("Budget Tracker: SimpleFIN sync failed —", redactSimpleFIN(e && e.message ? e.message : e));
      new Notice(`SimpleFIN sync failed: ${message}`, 10000);
      if (wrote) await this.refreshAfterDataChange().catch(() => {});
      return { error: message };
    } finally {
      this.syncing = false;
      // A fund saved while this sync ran skipped filing old transfers so as not
      // to race this write. Now it can.
      if (this.fundRelabelPending) {
        this.fundRelabelPending = false;
        try {
          if (await this.relabelFundTransfers()) await this.refreshAfterDataChange();
        } catch (e) {
          console.error("Budget Tracker: filing capped-fund transfers after sync failed \u2014", e && e.message);
        }
      }
      this.refreshAllDashboards();
    }
  }
}

export { SimpleFINSync };
