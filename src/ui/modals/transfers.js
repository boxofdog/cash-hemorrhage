// Confirmed transfers, to review or undo.

import { Modal, Setting } from "obsidian";

class ManageTransfersModal extends Modal {
  constructor(app, categoryNames, categoryMeta, onSubmit) {
    super(app);
    this.categoryNames = categoryNames;
    this.categoryMeta = categoryMeta;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Manage Transfer Categories" });
    contentEl.createEl("p", {
      text:
        "Turn on any category that's really money moving between your own accounts \u2014 like paying your " +
        "credit card bill from checking \u2014 rather than actual spending. Transfer categories are excluded " +
        "from the spending pie chart.",
      cls: "budget-muted"
    });
    const state = { ...this.categoryMeta };
    if (this.categoryNames.length === 0) {
      contentEl.createEl("p", { text: "No categories yet \u2014 label some transactions first." });
    }
    this.categoryNames.forEach((name) => {
      new Setting(contentEl).setName(name).addToggle((tg) => tg.setValue(!!state[name]).onChange((v) => (state[name] = v)));
    });
    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save")
        .setCta()
        .onClick(() => {
          this.close();
          this.onSubmit(state);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

export { ManageTransfersModal };
