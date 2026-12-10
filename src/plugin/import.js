// Importing a bank's CSV export.

import { FILES, IMPORT_DIR } from "../core/constants.js";
import { todayLocal } from "../core/dates.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { ADAPTERS } from "../integrations/csv/adapters.js";
import { matchCSVToSimpleFIN } from "../integrations/simplefin/merge.js";
import { applyCategorization } from "../transactions/categorization.js";
import { refreshCategoryUsageOrder } from "../transactions/category-order.js";
import { withoutDeletedTransactions } from "../transactions/deletion.js";
import { reconcileImport } from "../transactions/ledger.js";
import { AccountPickerModal } from "../ui/modals/accounts.js";
import { ImportResultModal, ImportSourceModal } from "../ui/modals/import.js";

class CSVImport {
  async promptImportCSV() {
    const showResult = (summary) => new ImportResultModal(this.app, summary).open();
    const files = this.app.vault.getFiles().filter((f) => f.path.startsWith(IMPORT_DIR) && f.extension === "csv");

    if (files.length === 0) {
      showResult({
        status: "failed",
        message: `No CSV files were found in ${IMPORT_DIR}.`,
        issues: [`Drop a bank export into ${IMPORT_DIR} and try again.`],
        sourceRemoved: false
      });
      return;
    }

    const accounts = await readJSON(this.app, FILES.accounts, []);
    if (accounts.length === 0) {
      showResult({
        status: "failed",
        message: "The import cannot start because there are no accounts configured.",
        issues: ["Add an account first so the plugin knows which account owns the CSV transactions."],
        sourceRemoved: false
      });
      return;
    }

    new ImportSourceModal(this.app, files, async (file) => {
      new AccountPickerModal(this.app, accounts, async (account) => {
        const filePath = file.path;
        const accountId = account.id;
        let transactionsWritten = false;

        // One source per account. A CSV for an account that also syncs would
        // bring its transactions in a second time under different descriptions.
        if (account.simplefin_id) {
          showResult({
            status: "failed",
            filePath,
            accountId,
            message: "This account syncs through SimpleFIN, so the CSV wasn't imported.",
            issues: [
              `${account.institution || accountId} gets its transactions from Sync Transactions. Importing a CSV for it as well would bring the same transactions in twice.`,
              "To import a CSV for it anyway — older history, say — unlink it first under Settings → Accounts. Rows SimpleFIN already brought in are recognised and skipped, and if you link it again, the next sync recognises the CSV's rows the same way."
            ],
            sourceRemoved: false
          });
          return;
        }

        try {
          const source = account.csv_source || "mainbank";
          const adapter = ADAPTERS[source];
          if (!adapter) {
            showResult({
              status: "failed",
              filePath,
              accountId,
              message: "The CSV was not imported.",
              issues: [`No adapter found for csv_source "${source}" on account ${accountId}.`],
              sourceRemoved: false
            });
            return;
          }

          const csvText = await this.app.vault.read(file);
          const parsed = adapter(csvText, accountId, {
            invertPositiveCharges: !!account.invert_positive_charges
          });
          const newTx = parsed.transactions || [];
          const notes = [];
          const issues = [];

          // Pending rows are normal bank-export behavior, not an import failure.
          // Other parser warnings are review-worthy and keep the source file.
          (parsed.warnings || []).forEach((w) => {
            if (/^\d+ pending transaction\(s\) imported, dated from the bank's expected posting date\.$/.test(w)) {
              notes.push(w);
            } else {
              issues.push(w);
            }
          });

          if (newTx.length === 0) {
            if (!issues.length) issues.push("The parser produced zero transactions.");
            showResult({
              status: "failed",
              filePath,
              accountId,
              message: "Nothing was imported.",
              notes,
              issues,
              sourceRemoved: false
            });
            return;
          }

          const rules = await readJSON(this.app, FILES.rules, []);
          const existing = await readJSON(this.app, FILES.transactions, []);
          // Anything SimpleFIN already brought in for this account (it was synced
          // before being unlinked) is already here under the feed's description,
          // which an exact-duplicate check would never recognise.
          // Rows you deleted stay deleted.
          const gone = withoutDeletedTransactions(newTx, await readJSON(this.app, FILES.deletedTransactions, []));
          const incoming = gone.kept;
          const synced = matchCSVToSimpleFIN(existing, incoming);
          const reconciliation = reconcileImport(existing, synced.size ? incoming.filter((_, k) => !synced.has(k)) : incoming);
          const { merged, added, updated, unresolved } = reconciliation;
          const skipped = reconciliation.skipped + synced.size + gone.dropped;
          issues.push(...(reconciliation.issues || []));
          if (synced.size) {
            notes.push(
              `${synced.size} row${synced.size === 1 ? " was" : "s were"} already imported by SimpleFIN sync and ${synced.size === 1 ? "was" : "were"} skipped.`
            );
            // Listed, so a skip that was wrong can be seen rather than assumed.
            const shown = [...synced.keys()].sort((a, b) => a - b);
            shown.slice(0, 20).forEach((k) => {
              const t = incoming[k];
              notes.push(`Skipped as already synced: ${t.date} · ${t.merchant_raw} · $${Math.abs(t.amount).toFixed(2)}`);
            });
            if (shown.length > 20) notes.push(`…and ${shown.length - 20} more.`);
          }

          const handled = added + updated + skipped + unresolved;
          if (handled !== newTx.length) {
            issues.push(
              `Reconciliation count mismatch: parsed ${newTx.length} row(s) but accounted for ${handled}.`
            );
          }

          applyCategorization(merged, rules);
          const fundTransfers = await this.pairFundTransfersIn(merged);
          if (fundTransfers) {
            notes.push(
              `${fundTransfers} transfer${fundTransfers === 1 ? "" : "s"} with a capped fund's account ${fundTransfers === 1 ? "was" : "were"} filed as ${fundTransfers === 1 ? "a transfer" : "transfers"}, so ${fundTransfers === 1 ? "it isn't" : "they aren't"} counted as spending or income.`
            );
          }
          const goalTransfers = await this.assignGoalTransfersIn(merged);
          if (goalTransfers) {
            notes.push(`${goalTransfers} savings transfer${goalTransfers === 1 ? " was" : "s were"} added to ${goalTransfers === 1 ? "its goal" : "their goals"}.`);
          }
          await writeJSON(this.app, FILES.transactions, merged);
          transactionsWritten = true;
          // Category dropdowns re-rank here and only here, so their order holds
          // still between imports instead of shifting with every relabel.
          await refreshCategoryUsageOrder(this.app, merged);

          // Only claim the account is fully imported through today when every row
          // parsed/reconciled cleanly. Review-needed imports still keep the good
          // rows that were safe to merge, but they do not advance this marker.
          if (issues.length === 0) {
            account.last_imported_through = todayLocal();
            const updatedAccounts = accounts.map((a) => (a.id === accountId ? account : a));
            await writeJSON(this.app, FILES.accounts, updatedAccounts);
          }

          await this.refreshAfterDataChange();

          let sourceRemoved = false;
          if (issues.length === 0) {
            try {
              const liveFile = this.app.vault.getAbstractFileByPath(filePath);
              if (liveFile) {
                if (!this.app.fileManager || typeof this.app.fileManager.trashFile !== "function") {
                  throw new Error("Obsidian's safe trash API is unavailable.");
                }
                await this.app.fileManager.trashFile(liveFile);
              }
              sourceRemoved = true;
            } catch (cleanupError) {
              issues.push(`Import was clean, but the source CSV could not be removed: ${cleanupError.message || cleanupError}`);
            }
          }

          showResult({
            status: issues.length ? "review" : "success",
            filePath,
            accountId,
            counts: { added, updated, skipped, unresolved },
            notes,
            issues,
            sourceRemoved,
            message: issues.length
              ? "Safe rows were imported, but at least one issue needs review."
              : "All parsed rows reconciled cleanly."
          });
        } catch (error) {
          console.error("Budget Tracker CSV import failed:", error);
          showResult({
            status: "failed",
            filePath,
            accountId,
            message: transactionsWritten
              ? "The import failed after transaction data may already have been written. Re-running the same CSV is safe because duplicates are reconciled."
              : "The CSV was not imported.",
            issues: [error && error.message ? error.message : String(error)],
            sourceRemoved: false
          });
        }
      }).open();
    }).open();
  }
}

export { CSVImport };
