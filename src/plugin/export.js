// Export: the snapshot, transaction notes, and data notes.

import { Notice } from "obsidian";
import { EXPORT_DIR, FILES, TX_NOTES_DIR } from "../core/constants.js";
import { readJSON } from "../core/storage.js";
import { buildDataNotes, buildFullExportNotes, EXPORT_KINDS } from "../export/data-notes.js";
import { generateFinancialSnapshot, readExportData } from "../export/files.js";
import { buildTransactionNotes } from "../export/transaction-notes.js";
import { ExportModal } from "../ui/modals/export.js";

class ExportCommands {
  // Opens the export dialog: snapshot, everything, or one kind of data.
  promptExport() {
    new ExportModal(this.app, {
      snapshot: () => this.exportSnapshot(),
      full: () => this.exportEverything(),
      kind: (key) => this.exportKind(key)
    }).open();
  }

  // Saves files under Budget/exports, making any folders they need.
  async writeExportFiles(files) {
    const adapter = this.app.vault.adapter;
    const made = new Set();
    for (const f of files) {
      const parts = `${EXPORT_DIR}/${f.path}`.split("/").slice(0, -1);
      let dir = "";
      for (const p of parts) {
        dir = dir ? `${dir}/${p}` : p;
        if (made.has(dir)) continue;
        if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
        made.add(dir);
      }
      await adapter.write(`${EXPORT_DIR}/${f.path}`, f.content);
    }
  }

  async exportKind(kind) {
    if (kind === "transactions") return this.exportTransactionNotes();
    const label = (EXPORT_KINDS.find((k) => k.key === kind) || {}).label || kind;
    try {
      const data = await readExportData(this.app);
      const files = buildDataNotes(kind, data, { settings: this.settings || {} });
      await this.writeExportFiles(files);
      new Notice(`Exported ${label.toLowerCase()} to ${EXPORT_DIR}.`, 6000);
      return files;
    } catch (e) {
      console.error("Budget Tracker: export failed", e);
      new Notice("Couldn't export \u2014 see the console for details.");
      return null;
    }
  }

  // The snapshot, plus a note for every kind of data.
  async exportEverything() {
    try {
      const snap = await this.exportSnapshot({ copy: false });
      if (!snap || !snap.saved) throw new Error("snapshot not saved");
      const data = await readExportData(this.app);
      const files = buildFullExportNotes(data, { settings: this.settings || {} });
      await this.writeExportFiles(files);
      new Notice(`Full export saved to ${EXPORT_DIR}.`, 6000);
      return files;
    } catch (e) {
      console.error("Budget Tracker: full export failed", e);
      new Notice("Couldn't finish the full export \u2014 see the console for details.");
      return null;
    }
  }

  // Writes the transaction notes into Budget/exports/Transactions.
  async exportTransactionNotes() {
    try {
      const transactions = await readJSON(this.app, FILES.transactions, []);
      const accounts = await readJSON(this.app, FILES.accounts, []);
      const files = buildTransactionNotes(transactions, accounts, { categoryMeta: await readJSON(this.app, FILES.categories, []) });
      const adapter = this.app.vault.adapter;
      for (const dir of [EXPORT_DIR.split("/")[0], EXPORT_DIR, TX_NOTES_DIR]) {
        if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      }
      for (const f of files) await adapter.write(`${TX_NOTES_DIR}/${f.name}.md`, f.content);
      const months = files.filter((f) => /^Transactions \d{4}-\d{2}$/.test(f.name)).length;
      new Notice(`Exported ${transactions.length} transaction${transactions.length === 1 ? "" : "s"} to ${TX_NOTES_DIR} (${months} month${months === 1 ? "" : "s"}).`, 6000);
      return { files, months };
    } catch (e) {
      console.error("Budget Tracker: transaction export failed", e);
      new Notice("Couldn't export the transactions \u2014 see the console for details.");
      return null;
    }
  }

  // `copy: false` is for a full export, which only saves.
  async exportSnapshot({ copy = true } = {}) {
    let built;
    try {
      built = await generateFinancialSnapshot(this.app, this.settings || {});
    } catch (e) {
      console.error("Budget Tracker: snapshot failed", e);
      new Notice("Couldn't build the financial snapshot — see the console for details.");
      return null;
    }
    const base = `${EXPORT_DIR}/Snapshot - ${built.snapshot.date}`;
    let saved = false;
    try {
      const adapter = this.app.vault.adapter;
      const root = EXPORT_DIR.split("/")[0];
      if (!(await adapter.exists(root))) await adapter.mkdir(root);
      if (!(await adapter.exists(EXPORT_DIR))) await adapter.mkdir(EXPORT_DIR);
      await adapter.write(`${base}.md`, built.markdown);
      await adapter.write(`${base}.csv`, built.csv);
      saved = true;
    } catch (e) {
      console.error("Budget Tracker: couldn't save the snapshot files", e);
    }
    let copied = false;
    try {
      const clip = copy && typeof navigator !== "undefined" && navigator.clipboard;
      if (clip && typeof clip.writeText === "function") {
        await clip.writeText(built.markdown);
        copied = true;
      }
    } catch (e) {
      copied = false;
    }
    if (!copy) return Object.assign({ copied: false, saved, path: saved ? base : null }, built);
    new Notice(
      copied
        ? `Financial snapshot copied to clipboard!${saved ? ` Saved to ${base}.md and .csv.` : ""}`
        : saved
          ? `Couldn't reach the clipboard — the snapshot is saved to ${base}.md (and .csv).`
          : "Couldn't copy or save the snapshot.",
      5000
    );
    return Object.assign({ copied, saved, path: saved ? base : null }, built);
  }
}

export { ExportCommands };
