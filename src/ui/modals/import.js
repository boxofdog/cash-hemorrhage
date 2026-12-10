// Importing: picking the source, and what the import did.

import { Modal, Setting, FuzzySuggestModal } from "obsidian";

class ImportResultModal extends Modal {
  constructor(app, summary) {
    super(app);
    this.summary = summary || {};
  }

  onOpen() {
    const { contentEl } = this;
    const s = this.summary;
    const status = s.status || "failed";
    const title = s.title || (
      status === "success"
        ? "Import succeeded"
        : status === "review"
          ? "Import succeeded — review needed"
          : "Import failed");

    contentEl.createEl("h2", { text: title });

    if (s.filePath) {
      contentEl.createEl("p", {
        text: `Source: ${s.filePath}${s.accountId ? ` → ${s.accountId}` : ""}`,
        cls: "budget-muted"
      });
    }

    if (s.counts) {
      const c = s.counts;
      contentEl.createEl("p", {
        text:
          `${c.added || 0} new · ${c.updated || 0} pending→settled · ` +
          `${c.skipped || 0} duplicate${(c.skipped || 0) === 1 ? "" : "s"} skipped` +
          ((c.unresolved || 0) ? ` · ${c.unresolved} unresolved` : ""),
        cls: "budget-amount-hint"
      });
    }

    if (s.message) contentEl.createEl("p", { text: s.message });

    if (s.notes && s.notes.length) {
      contentEl.createEl("h3", { text: "Notes" });
      const list = contentEl.createEl("ul");
      s.notes.forEach((msg) => list.createEl("li", { text: msg }));
    }

    if (s.issues && s.issues.length) {
      contentEl.createEl("h3", { text: "Review these issues" });
      const list = contentEl.createEl("ul");
      s.issues.forEach((msg) => list.createEl("li", { text: msg }));
    }

    const disposition =
      s.sourceRemoved
        ? "The source CSV was removed from Budget/imports after the clean import."
        : s.filePath
          ? "The source CSV was kept in Budget/imports so you can review or retry it."
          : null;
    if (disposition) contentEl.createEl("p", { text: disposition, cls: "budget-muted" });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Close")
        .setCta()
        .onClick(() => this.close())
    );
  }

  onClose() {
    this.contentEl.empty();
  }
}

class ImportSourceModal extends FuzzySuggestModal {
  constructor(app, files, onChoose) {
    super(app);
    this.files = files;
    this.onChoose = onChoose;
  }
  getItems() {
    return this.files;
  }
  getItemText(item) {
    return item.path;
  }
  onChooseItem(item) {
    this.onChoose(item);
  }
}

export { ImportResultModal, ImportSourceModal };
