// Transactions: adding one by hand, duplicates, and deleting.

import { Notice } from "obsidian";
import { accountLabel } from "../budget/balance-source.js";
import { FILES } from "../core/constants.js";
import { todayLocal } from "../core/dates.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { snapshotMoney } from "../export/snapshot.js";
import { collectCategories } from "../transactions/categories.js";
import { sortCategoriesByUse } from "../transactions/category-order.js";
import {
  bringBackDismissed, dismissedSuggestions, ledgerWithout, transactionDeleteKeys, transactionLinks
} from "../transactions/deletion.js";
import { applyTransactionRelinks } from "../transactions/ledger.js";
import { mergeManualIntoBank } from "../transactions/manual-entry.js";
import { ConfirmModal } from "../ui/modals/confirm.js";
import { DismissedModal } from "../ui/modals/dismissed.js";
import { ManualTransactionModal } from "../ui/modals/manual-entry.js";

class TransactionCommands {
  // Add a transaction by hand, for anyone who'd rather not link or import.
  async promptAddTransaction() {
    const accounts = (await readJSON(this.app, FILES.accounts, [])).filter((a) => a && a.id);
    if (!accounts.length) {
      new Notice("Add an account first.");
      return;
    }
    const rules = await readJSON(this.app, FILES.rules, []);
    const all = await readJSON(this.app, FILES.transactions, []);
    const meta = await readJSON(this.app, FILES.categories, []);
    const categories = sortCategoriesByUse(collectCategories(rules, all, meta).map((c) => c.name));
    new ManualTransactionModal(this.app, { accounts, categories, rules }, async (tx) => {
      const fresh = await readJSON(this.app, FILES.transactions, []);
      fresh.push(tx);
      await writeJSON(this.app, FILES.transactions, fresh);
      const acct = accounts.find((a) => a.id === tx.account_id);
      new Notice(`Added ${snapshotMoney(tx.amount)} to ${accountLabel(acct) || "your account"}.`);
      await this.refreshAfterDataChange();
    }).open();
  }

  // Merges a typed-in transaction into the bank's row for the same purchase,
  // and points anything that was linked to the typed one at the bank's.
  async mergeManualDuplicate(manualId, bankId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const result = mergeManualIntoBank(ledger, manualId, bankId);
    if (!result.ok) return false;
    const files = [
      [FILES.installmentDebts, "applied_payments"],
      [FILES.revolvingDebts, "applied_payments"],
      [FILES.fixedExpenses, "linked_payments"],
      [FILES.savingsGoals, "contributions"],
      [FILES.savingsGoals, "linked_payments"]
    ];
    for (const [file, field] of files) {
      const records = await readJSON(this.app, file, []);
      const r = applyTransactionRelinks(records, result.relink, field);
      if (r.moved || r.deduped) await writeJSON(this.app, file, records);
    }
    await writeJSON(this.app, FILES.transactions, result.transactions);
    return true;
  }

  // "Not the same": these two are never suggested together again.
  async dismissManualDuplicate(manualId, bankId) {
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const a = ledger.find((t) => t && t.id === manualId);
    const b = ledger.find((t) => t && t.id === bankId);
    if (!a || !b) return false;
    a.not_duplicate_with = [...new Set((a.not_duplicate_with || []).concat(b.id))];
    b.not_duplicate_with = [...new Set((b.not_duplicate_with || []).concat(a.id))];
    await writeJSON(this.app, FILES.transactions, ledger);
    return true;
  }

  // Who counts a transaction: the debts, bills and goals that point at it.
  async linksForTransaction(txId) {
    return transactionLinks(txId, {
      installmentDebts: await readJSON(this.app, FILES.installmentDebts, []),
      revolvingDebts: await readJSON(this.app, FILES.revolvingDebts, []),
      fixedExpenses: await readJSON(this.app, FILES.fixedExpenses, []),
      goals: await readJSON(this.app, FILES.savingsGoals, [])
    });
  }

  // Deletes a transaction. Not while a debt, bill or goal counts it: take it off
  // there first. A row from the bank is remembered, so the next import or sync
  // doesn't bring it back.
  async deleteTransaction(txId) {
    const links = await this.linksForTransaction(txId);
    if (links.length) return { ok: false, reason: `Counted toward ${[...new Set(links.map((l) => l.name))].join(", ")}. Undo that first.` };
    const ledger = await readJSON(this.app, FILES.transactions, []);
    const r = ledgerWithout(ledger, txId);
    if (!r.ok) return { ok: false, reason: "Couldn't find that transaction." };
    await writeJSON(this.app, FILES.transactions, r.transactions);
    if (!r.removed.manual) {
      const deleted = await readJSON(this.app, FILES.deletedTransactions, []);
      deleted.push({ keys: transactionDeleteKeys(r.removed), deleted_on: todayLocal() });
      await writeJSON(this.app, FILES.deletedTransactions, deleted);
    }
    return { ok: true, tx: r.removed };
  }

  async confirmDeleteTransaction(t) {
    const links = await this.linksForTransaction(t.id);
    if (links.length) {
      new Notice(`Counted toward ${[...new Set(links.map((l) => l.name))].join(", ")}. Undo that first.`, 8000);
      return;
    }
    new ConfirmModal(this.app, {
      title: "Delete this transaction?",
      body: [
        `${t.merchant_raw || "(no description)"} \u00b7 ${t.date || "no date"} \u00b7 ${snapshotMoney(t.amount)}`,
        t.manual ? "You added it by hand." : "A later import or sync will skip it."
      ],
      onConfirm: async () => {
        const r = await this.deleteTransaction(t.id);
        new Notice(r.ok ? "Transaction deleted." : r.reason, 7000);
        await this.refreshAfterDataChange();
      }
    }).open();
  }

  // Opens the list of dismissed suggestions.
  async openDismissed() {
    const rules = await readJSON(this.app, FILES.rules, []);
    const ledger = await readJSON(this.app, FILES.transactions, []);
    new DismissedModal(this.app, dismissedSuggestions(ledger), rules, async (item) => {
      const fresh = await readJSON(this.app, FILES.transactions, []);
      const next = bringBackDismissed(fresh, item);
      await writeJSON(this.app, FILES.transactions, next);
      new Notice("It can be suggested again.");
      await this.refreshAfterDataChange();
      return dismissedSuggestions(next);
    }).open();
  }
}

export { TransactionCommands };
