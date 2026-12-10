// Renaming a subscription.

import { Modal, Notice, Setting } from "obsidian";
import { commonBaseName, ruleIndexOf } from "../../transactions/categorization.js";
import { bindPatternReach } from "../components/inputs.js";

class RenameSubscriptionModal extends Modal {
  constructor(app, group, allTx, onSubmit, rules = []) {
    super(app);
    this.group = group;
    this.allTx = allTx;
    this.onSubmit = onSubmit;
    this.rules = rules || [];
  }
  onOpen() {
    const { contentEl } = this;
    const g = this.group;
    contentEl.createEl("h2", { text: `Rename: ${g.key}` });

    let nickname = g.matchedRule && g.matchedRule.display_name ? g.matchedRule.display_name : g.key;
    let pattern = g.matchedRule ? g.matchedRule.merchant_pattern : commonBaseName(g.rawSamples) || g.key;

    if (g.rawSamples.length > 1) {
      const det = contentEl.createEl("details", { cls: "budget-raw-samples" });
      det.createEl("summary", { text: `${g.rawSamples.length} raw descriptions in this group` });
      g.rawSamples.slice(0, 12).forEach((r) => det.createEl("div", { text: r, cls: "budget-sub-meta" }));
    }

    new Setting(contentEl)
      .setName("Display nickname")
      .setDesc("Clean name shown everywhere, e.g. \u201cKindle Unlimited\u201d or \u201cGoogle \u2014 Relay for Reddit\u201d.")
      .addText((t) => t.setValue(nickname).onChange((v) => (nickname = v)));

    const patternSetting = new Setting(contentEl)
      .setName("Pattern to match")
      .setDesc("Widen this to pull in charges that are currently splitting into separate groups.");
    const refreshReach = bindPatternReach(patternSetting, {
      transactions: this.allTx,
      rules: this.rules,
      selfIndex: ruleIndexOf(this.rules, g.matchedRule)
    });
    patternSetting.addText((t) =>
      t.setValue(pattern).onChange((v) => {
        pattern = v;
        refreshReach(pattern);
      })
    );
    refreshReach(pattern);

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Save nickname")
        .setCta()
        .onClick(() => {
          if (!nickname.trim()) {
            new Notice("Give it a display name.");
            return;
          }
          if (!pattern.trim()) {
            new Notice("A pattern is required so future charges match too.");
            return;
          }
          this.close();
          this.onSubmit({ nickname: nickname.trim(), pattern: pattern.trim() });
        })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

export { RenameSubscriptionModal };
