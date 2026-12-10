// Suggestions you dismissed, to bring back.

import { Modal } from "obsidian";
import { displayMerchant } from "../../transactions/categorization.js";

// Everything you've told it to stop suggesting, each with a way to bring it back.
class DismissedModal extends Modal {
  constructor(app, items, rules, onBringBack) {
    super(app);
    this.items = items;
    this.rules = rules || [];
    this.onBringBack = onBringBack;
  }
  onOpen() {
    this.draw();
  }
  draw() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "Dismissed suggestions" });
    if (!this.items.length) {
      contentEl.createEl("p", { text: "Nothing dismissed.", cls: "budget-muted" });
      return;
    }
    const money = (t) => (t.amount > 0 ? `+$${t.amount.toFixed(2)}` : `-$${Math.abs(t.amount).toFixed(2)}`);
    const name = (t) => displayMerchant(t.merchant_raw, this.rules);
    const groups = [
      ["transfer", "Not transfers"],
      ["duplicate", "Not duplicates"],
      ["payment", "Kept out of debt payments"]
    ];
    groups.forEach(([kind, title]) => {
      const mine = this.items.filter((i) => i.kind === kind);
      if (!mine.length) return;
      contentEl.createEl("h4", { text: title });
      mine.forEach((item) => {
        const row = contentEl.createDiv({ cls: "budget-apply-row" });
        const label = row.createDiv({ cls: "budget-apply-label" });
        item.rows.forEach((t) => {
          label.createDiv({ text: `${name(t)} \u00b7 ${money(t)}` });
        });
        const meta = label.createDiv({ cls: "budget-apply-meta" });
        meta.createSpan({ text: item.rows.map((t) => t.date || "pending").join(" \u00b7 ") });
        if (item.why) meta.createSpan({ text: item.why, cls: "budget-badge budget-badge-empty" });
        const back = row.createEl("button", { text: "Bring back", cls: "budget-btn" });
        back.setAttr("title", "Let it be suggested again");
        back.onclick = async () => {
          const next = await this.onBringBack(item);
          if (!next) return;
          this.items = next;
          this.draw();
        };
      });
    });
  }
  onClose() {
    this.contentEl.empty();
  }
}

export { DismissedModal };
