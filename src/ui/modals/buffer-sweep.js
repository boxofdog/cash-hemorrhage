// Sweeping what's left of the buffer into a goal.

import { Modal, Notice, Setting } from "obsidian";
import { parseMoneyInput, round2 } from "../../core/money.js";
import { bindMoneyInput } from "../components/inputs.js";

class BufferSweepModal extends Modal {
  constructor(app, { remaining, allocated, spent, periodStart, periodEnd, plan }, onSubmit) {
    super(app);
    this.remaining = remaining;
    this.allocated = allocated;
    this.spent = spent;
    this.periodStart = periodStart;
    this.periodEnd = periodEnd;
    // plan(amount) -> { breakdown, total }, supplied by the caller so the split
    // comes from recommendSavings rather than a second allocator living here.
    this.plan = plan;
    this.onSubmit = onSubmit;
    this.amount = remaining;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("budget-sweep-modal");
    contentEl.createEl("h2", { text: "Unspent allowance" });
    contentEl.createEl("p", {
      text:
        `You finished ${this.periodStart} → ${this.periodEnd} with $${this.remaining.toFixed(2)} of your ` +
        `$${this.allocated.toFixed(2)} spending allowance unused ($${this.spent.toFixed(2)} spent).`
    });
    contentEl.createEl("p", {
      text:
        "It's split across your goals the same way any surplus would be — dated goals at the pace they " +
        "need first, then top-ups. Each contribution is held back from free cash until you match it to the " +
        "real transfer.",
      cls: "budget-muted budget-apply-scope"
    });

    const planBox = contentEl.createDiv({ cls: "budget-apply-list" });
    const totalEl = contentEl.createEl("p", { cls: "budget-muted budget-apply-total" });

    const renderPlan = () => {
      planBox.empty();
      const { breakdown, total } = this.plan(this.amount);
      breakdown.forEach((b) => {
        const row = planBox.createDiv({ cls: "budget-apply-row" });
        const label = row.createDiv({ cls: "budget-apply-label" });
        label.createDiv({ text: b.target });
        label.createDiv({ text: b.reason, cls: "budget-apply-meta" });
        row.createSpan({ text: `$${b.amount.toFixed(2)}`, cls: "budget-amount" });
      });
      if (!breakdown.length) {
        planBox.createEl("p", { text: "No goal has room for this right now.", cls: "budget-muted" });
      }
      const leftover = round2(this.amount - total);
      totalEl.setText(
        leftover > 0.005
          ? `$${total.toFixed(2)} to goals. $${leftover.toFixed(2)} won't fit — every goal it could reach is already at its target, so that stays as free cash.`
          : `$${total.toFixed(2)} to goals.`
      );
      return total;
    };
    renderPlan();

    const sweepSetting = new Setting(contentEl)
      .setName("Amount")
      .setDesc("Defaults to the whole unspent allowance. Lower it if some of that money is already spoken for.");
    sweepSetting.addText((t) =>
      bindMoneyInput(t, sweepSetting)
        .setValue(this.remaining.toFixed(2))
        .onChange((v) => {
          const r = parseMoneyInput(v);
          this.amount = r.ok && !r.empty ? round2(Math.min(Math.max(0, r.value), this.remaining)) : 0;
          renderPlan();
        })
    );

    new Setting(contentEl)
      .addButton((b) =>
        b
          .setButtonText("Add to savings")
          .setCta()
          .onClick(() => {
            if (this.amount <= 0) {
              new Notice("Enter an amount.");
              return;
            }
            const { breakdown, total } = this.plan(this.amount);
            if (!breakdown.length || total <= 0) {
              new Notice("No goal has room for this right now.");
              return;
            }
            this.close();
            this.onSubmit({ action: "sweep", breakdown, amount: total });
          })
      )
      .addButton((b) =>
        b.setButtonText("Not this time").onClick(() => {
          this.close();
          this.onSubmit({ action: "dismiss" });
        })
      );
  }
  onClose() {
    this.contentEl.empty();
    // Closing without choosing leaves the sweep PENDING, not dismissed. The
    // offer only appears at a period boundary, so treating a stray close as a
    // permanent decline destroyed the opportunity and stranded the money.
  }
}

export { BufferSweepModal };
