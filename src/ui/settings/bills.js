// Settings: fixed bills.

import { Notice } from "obsidian";
import { isRollingExpense } from "../../budget/fixed-expenses.js";
import { FILES } from "../../core/constants.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import { sinkingFunds } from "../../savings/goal-kinds.js";
import { AddFixedExpenseModal } from "../modals/bills.js";
import { ConfirmModal } from "../modals/confirm.js";

class BillSettings {
  async renderFixedExpenseSettings(containerEl) {
    const allCategoryNames = (await readJSON(this.app, FILES.categories, []))
      .map((c) => c && c.name)
      .filter(Boolean);

    containerEl = this.section(
      containerEl,
      "fixed",
      "Fixed expenses",
      this.countLabel((await readJSON(this.app, FILES.fixedExpenses, [])).length, "bill")
    );
    containerEl.createEl("p", {
      text: "Every recurring bill, whether or not it's due this period. Rent, insurance, subscriptions — edit or remove them here.",
      cls: "budget-muted"
    });

    const fixedList = await readJSON(this.app, FILES.fixedExpenses, []);
    const sinkingNow = sinkingFunds(await readJSON(this.app, FILES.savingsGoals, []));
    if (!fixedList.length) {
      containerEl.createEl("p", { text: "None yet — add one from the dashboard.", cls: "budget-muted" });
    } else {
      const fx = containerEl.createDiv({ cls: "budget-settings-cats" });
      fixedList
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .forEach((f) => {
          const row = fx.createDiv({ cls: "budget-cat-row" });
          const textCol = row.createDiv({ cls: "budget-cat-text-col" });
          const nameLine = textCol.createDiv({ cls: "budget-cat-name" });
          nameLine.createSpan({ text: f.name });
          if (f.payment_category) {
            nameLine.createSpan({
              text: f.payment_category + (f.payment_category_learned ? " (learned)" : ""),
              cls: "budget-badge budget-badge-transfer"
            });
          } else {
            nameLine.createSpan({ text: "no payment category", cls: "budget-badge budget-badge-empty" });
          }
          if (f.flagged_for_review) {
            nameLine.createSpan({ text: "review", cls: "budget-badge budget-badge-empty" });
          }
          const takenBy = f.id ? sinkingNow.find((s) => s.replaces_bill_id === f.id) : null;
          if (takenBy) {
            const tag = nameLine.createSpan({ text: "set aside", cls: "budget-badge budget-badge-keep" });
            tag.setAttr("title", `${takenBy.name} holds this back a share at a time`);
          }
          textCol.createDiv({
            text: isRollingExpense(f)
              ? `$${(f.amount || 0).toFixed(2)} · every ${f.interval_days} days · next ${f.next_due_date}`
              : `$${(f.amount || 0).toFixed(2)} · monthly on day ${f.due_day_of_month}` +
                (f.last_paid_date ? ` · last paid ${f.last_paid_date}` : ""),
            cls: "budget-cat-usage"
          });

          const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });
          if (!takenBy && f.id && f.due_day_of_month && !isRollingExpense(f)) {
            const setAside = btnCol.createEl("button", { text: "Set aside", cls: "budget-btn" });
            setAside.setAttr("title", "Hold it back a little each paycheck instead of all at once");
            setAside.onclick = () => this.plugin.promptSinkingFund(null, f, () => this.display());
          }
          const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
          edit.onclick = () => {
            new AddFixedExpenseModal(
              this.app,
              async (patch) => {
                const list = await readJSON(this.app, FILES.fixedExpenses, []);
                const i = list.findIndex((x) => (f.id ? x.id === f.id : x.name === f.name));
                if (i < 0) return;
                // A monthly expense edited into a rolling one (or back) must not
                // keep the other shape's fields, or both would look valid.
                const merged = Object.assign({}, list[i], patch);
                if (patch.interval_days) delete merged.due_day_of_month;
                else {
                  delete merged.interval_days;
                  delete merged.next_due_date;
                }
                list[i] = merged;
                await writeJSON(this.app, FILES.fixedExpenses, list);
                new Notice(`Updated ${patch.name}.`);
                this.plugin.refreshAfterDataChange();
                this.display();
              },
              f,
              allCategoryNames
            ).open();
          };

          const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
          del.onclick = () => {
            new ConfirmModal(this.app, {
              title: `Delete “${f.name}”?`,
              body: [
                `$${(f.amount || 0).toFixed(2)} will stop being counted as an obligation in every future period.`,
                "Past periods already calculated aren't changed."
              ],
              onConfirm: async () => {
                const list = await readJSON(this.app, FILES.fixedExpenses, []);
                const next = list.filter((x) => (f.id ? x.id !== f.id : x.name !== f.name));
                await writeJSON(this.app, FILES.fixedExpenses, next);
                new Notice(`Deleted ${f.name}.`);
                await this.plugin.refreshAfterDataChange();
                this.display();
              }
            }).open();
          };
        });
    }

  }
}

export { BillSettings };
