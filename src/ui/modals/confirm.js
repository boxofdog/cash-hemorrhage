// A yes/no question.

import { Modal, Setting } from "obsidian";

class ConfirmModal extends Modal {
  constructor(app, { title, body, confirmText = "Delete", onConfirm }) {
    super(app);
    this.opts = { title, body, confirmText, onConfirm };
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: this.opts.title });
    (Array.isArray(this.opts.body) ? this.opts.body : [this.opts.body])
      .filter(Boolean)
      .forEach((line) => contentEl.createEl("p", { text: line, cls: "budget-muted" }));
    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText(this.opts.confirmText)
          .setWarning()
          .onClick(() => {
            this.close();
            this.opts.onConfirm();
          })
      );
  }
  onClose() {
    this.contentEl.empty();
  }
}

export { ConfirmModal };
