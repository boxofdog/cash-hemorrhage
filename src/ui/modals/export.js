// Export: what to export.

import { Modal, Setting } from "obsidian";
import { EXPORT_KINDS } from "../../export/data-notes.js";

// The export dialog. Each row does its job and closes the dialog.
class ExportModal extends Modal {
  constructor(app, actions) {
    super(app);
    this.actions = actions;
    this.kind = EXPORT_KINDS[0].key;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Export" });
    const go = (fn) => () => {
      this.close();
      return fn();
    };
    new Setting(contentEl)
      .setName("Snapshot")
      .setDesc("Where you stand today, in one note and a CSV. Also copied.")
      .addButton((b) => b.setButtonText("Export").setCta().onClick(go(() => this.actions.snapshot())));
    new Setting(contentEl)
      .setName("Full export")
      .setDesc("The snapshot, plus a note for each kind of data.")
      .addButton((b) => b.setButtonText("Export").onClick(go(() => this.actions.full())));
    new Setting(contentEl)
      .setName("One kind of data")
      .addDropdown((dd) => {
        EXPORT_KINDS.forEach((k) => dd.addOption(k.key, k.label));
        dd.setValue(this.kind).onChange((v) => (this.kind = v));
      })
      .addButton((b) => b.setButtonText("Export").onClick(go(() => this.actions.kind(this.kind))));
  }
  onClose() {
    this.contentEl.empty();
  }
}

export { ExportModal };
