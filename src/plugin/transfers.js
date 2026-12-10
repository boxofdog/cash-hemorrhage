// Transfers: confirming pairs, and assigning savings transfers to goals.

import { Notice } from "obsidian";
import { FILES } from "../core/constants.js";
import { readJSON, writeJSON } from "../core/storage.js";
import {
  accountGoals, assignGoalTransfer, fileGoalTransferRow, goalTransferQueue
} from "../savings/account-linking.js";
import {
  applyFundTransferPairs, fundTransferCategory, pairFundTransfers
} from "../savings/capped-funds.js";
import { cappedFunds } from "../savings/goal-kinds.js";
import { setCategoryTransfer } from "../transactions/categories.js";
import { applyCategorization } from "../transactions/categorization.js";
import {
  confirmTransferPair, fileAsTransfer, transferCategoryFor, undoTransfer
} from "../transactions/transfers.js";
import { ManageTransfersModal } from "../ui/modals/transfers.js";

class TransferCommands {
  // ---------- capped funds ----------

  // Pairs and files transfers with capped funds' accounts, in a ledger that is
  // about to be written. The caller writes it; this only changes it. Returns how
  // many transfers were filed.
  async pairFundTransfersIn(ledger) {
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    if (!cappedFunds(goals).length) return 0;
    const categories = await readJSON(this.app, FILES.categories, []);
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const debts = (await readJSON(this.app, FILES.revolvingDebts, [])).concat(await readJSON(this.app, FILES.installmentDebts, []));
    const debtCategories = debts.map((d) => d && d.payment_category).filter(Boolean);
    const pairs = pairFundTransfers(ledger, goals, categories, { accounts, debtCategories });
    if (!pairs.length) return 0;
    // The category has to count as a transfer before anything is filed under
    // it. Done first, so a write that fails after it leaves an unused transfer
    // category rather than transfers filed under one that counts as spending.
    const cat = fundTransferCategory(categories);
    if (cat.create && pairs.some((p) => p.category === cat.name)) await setCategoryTransfer(this.app, cat.name, true);
    return applyFundTransferPairs(ledger, pairs);
  }

  // ---------- transfers between your own accounts ----------

  // Confirms suggested pairs ([{ outId, inId }]): both halves filed as a
  // transfer and paired. Returns how many.
  async confirmTransfers(pairs) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const revolvingDebts = await readJSON(this.app, FILES.revolvingDebts, []);
    const categoryMeta = await readJSON(this.app, FILES.categories, []);
    const byId = new Map(ledger.filter((t) => t && t.id).map((t) => [t.id, t]));
    const created = new Set();
    let n = 0;
    for (const { outId, inId } of pairs || []) {
      const rows = [byId.get(outId), byId.get(inId)];
      if (rows.some((t) => !t)) continue;
      const cat = transferCategoryFor(rows, { accounts, revolvingDebts, categoryMeta });
      if (cat.create && !created.has(cat.name)) {
        // The category counts as a transfer before anything is filed under it.
        await setCategoryTransfer(this.app, cat.name, true);
        categoryMeta.push({ name: cat.name, is_transfer: true });
        created.add(cat.name);
      }
      if (confirmTransferPair(ledger, outId, inId, cat.name)) n++;
    }
    if (n) await writeJSON(this.app, FILES.transactions, ledger);
    return n;
  }

  // "Not a transfer": these two are never suggested together again.
  async dismissTransferPair(outId, inId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const o = ledger.find((t) => t && t.id === outId);
    const i = ledger.find((t) => t && t.id === inId);
    if (!o || !i) return false;
    o.not_transfer_with = [...new Set((o.not_transfer_with || []).concat(i.id))];
    i.not_transfer_with = [...new Set((i.not_transfer_with || []).concat(o.id))];
    await writeJSON(this.app, FILES.transactions, ledger);
    return true;
  }

  // One row you say is a transfer, from the label window. Its other half may
  // not be in the plugin at all (an account that doesn't sync), so it's filed
  // and kept off the list on its own; if a matching half is here or turns up,
  // the pair is suggested for you to confirm like any other.
  async markTransfer(txId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const t = ledger.find((x) => x && x.id === txId);
    if (!t) return null;
    const cat = transferCategoryFor([t], {
      accounts: await readJSON(this.app, FILES.accounts, []),
      revolvingDebts: await readJSON(this.app, FILES.revolvingDebts, []),
      categoryMeta: await readJSON(this.app, FILES.categories, [])
    });
    if (cat.create) await setCategoryTransfer(this.app, cat.name, true);
    fileAsTransfer(t, cat.name);
    t.transfer_single = true;
    await writeJSON(this.app, FILES.transactions, ledger);
    return cat.name;
  }

  // "Not a transfer" on a confirmed one: back on the list as it was.
  async undoTransferRow(txId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const rows = undoTransfer(ledger, txId);
    if (!rows.length) return 0;
    applyCategorization(ledger, await readJSON(this.app, FILES.rules, []));
    await writeJSON(this.app, FILES.transactions, ledger);
    return rows.length;
  }

  // ---------- goals linked to a savings account ----------

  // Puts the transfers the rules settle (goalTransferQueue's `auto`) on their
  // goals, in a ledger that is about to be written; the caller writes it. The
  // goals are written here, first: a contribution linked to a row that then
  // fails to save is found again by id at the next import, while a row filed
  // without its contribution would just look handled. Returns how many.
  async assignGoalTransfersIn(ledger) {
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    if (!accountGoals(goals).length) return 0;
    const { auto } = goalTransferQueue(ledger, goals);
    if (!auto.length) return 0;
    const categories = await readJSON(this.app, FILES.categories, []);
    const cat = fundTransferCategory(categories);
    let n = 0;
    auto.forEach((a) => {
      if (assignGoalTransfer(goals, a.tx, a.goalId, a.contributionId)) {
        fileGoalTransferRow(a.tx, cat.name);
        n++;
      }
    });
    if (!n) return 0;
    if (cat.create) await setCategoryTransfer(this.app, cat.name, true);
    await writeJSON(this.app, FILES.savingsGoals, goals);
    return n;
  }

  // The same over the whole ledger — when a goal is linked to an account, or
  // starts counting from an earlier date, so transfers already imported count.
  async assignGoalTransfersNow() {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const n = await this.assignGoalTransfersIn(ledger);
    if (n) await writeJSON(this.app, FILES.transactions, ledger);
    return n;
  }

  // Your answer for one transfer: a goal's id, or null for "not for a goal".
  async answerGoalTransfer(txId, goalId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const tx = ledger.find((t) => t && t.id === txId);
    if (!tx) return null;
    if (!goalId) {
      tx.goal_skip = true;
      delete tx.goal_review;
      await writeJSON(this.app, FILES.transactions, ledger);
      return { skipped: true };
    }
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const done = assignGoalTransfer(goals, tx, goalId);
    if (!done) return null;
    const categories = await readJSON(this.app, FILES.categories, []);
    const cat = fundTransferCategory(categories);
    if (cat.create) await setCategoryTransfer(this.app, cat.name, true);
    await writeJSON(this.app, FILES.savingsGoals, goals);
    fileGoalTransferRow(tx, cat.name);
    await writeJSON(this.app, FILES.transactions, ledger);
    return done;
  }

  // Undoing an assignment puts the row back in front of you, flagged so the
  // next sync asks rather than quietly assigning it again. `skip` instead marks
  // rows as not for any goal (a deleted goal's transfers). Rows outside the
  // goal-linked accounts are left alone.
  async releaseGoalTransfers(txIds, { skip = false } = {}) {
    const ids = new Set((txIds || []).filter(Boolean));
    if (!ids.size) return 0;
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const accountIds = new Set(accountGoals(goals).map((g) => g.account_id));
    const ledger = await readJSON(this.app, FILES.transactions, []);
    let n = 0;
    ledger.forEach((t) => {
      if (!t || !ids.has(t.id) || !accountIds.has(t.account_id)) return;
      if (skip) {
        t.goal_skip = true;
        delete t.goal_review;
      } else {
        t.goal_review = true;
        delete t.goal_skip;
      }
      n++;
    });
    if (n) await writeJSON(this.app, FILES.transactions, ledger);
    return n;
  }

  // The same, over the whole ledger as it stands — for when a fund is created
  // or pointed at another account, and transfers already imported should be
  // filed without waiting for the next import.
  async relabelFundTransfers() {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const n = await this.pairFundTransfersIn(ledger);
    if (n) await writeJSON(this.app, FILES.transactions, ledger);
    return n;
  }

  async promptManageTransfers() {
    const allTx = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);
    const categories = await readJSON(this.app, FILES.categories, []);
    const names = new Set();
    allTx.forEach((t) => names.add(t.resolved_category || "Uncategorized"));
    rules.forEach((r) => names.add(r.home_label));
    categories.forEach((c) => names.add(c.name));
    names.delete("Uncategorized");

    const categoryMeta = {};
    categories.forEach((c) => (categoryMeta[c.name] = c.is_transfer));

    new ManageTransfersModal(this.app, [...names].sort(), categoryMeta, async (state) => {
      const prior = await readJSON(this.app, FILES.categories, []);
      const newCategories = Object.entries(state).map(([name, is_transfer]) => {
        const existing = prior.find((c) => c.name === name) || {};
        // Keep any target already set — this modal only edits transfer flags.
        return Object.assign({}, existing, { name, is_transfer });
      });
      await writeJSON(this.app, FILES.categories, newCategories);
      new Notice("Updated transfer categories.");
      await this.refreshAfterDataChange();
    }).open();
  }
}

export { TransferCommands };
