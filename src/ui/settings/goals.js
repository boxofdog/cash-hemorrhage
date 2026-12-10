// Settings: savings goals, sinking funds and capped funds.

import { Notice, Setting } from "obsidian";
import { accountLabel } from "../../budget/balance-source.js";
import { FILES } from "../../core/constants.js";
import { genId } from "../../core/ids.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import { FUND_PLACEMENT_LABELS, fundPlacement, fundProgress } from "../../savings/capped-funds.js";
import { goalPlacementChoices, tidyGoalPlacement } from "../../savings/checking-goals.js";
import { isCappedFund, isCheckingGoal, isSinkingFund } from "../../savings/goal-kinds.js";
import { goalProgress } from "../../savings/goals.js";
import { ConfirmModal } from "../modals/confirm.js";
import { SavingsGoalModal } from "../modals/goals.js";

class GoalSettings {
  // Savings goals were dashboard-only for the same reason. Contributions stay on
  // the dashboard, where they belong; the goals themselves are configuration.
  async renderGoalSettings(containerEl) {
    containerEl = this.section(containerEl, "goals", "Savings goals", this.countLabel((await readJSON(this.app, FILES.savingsGoals, [])).length, "goal"));
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const accounts = await readJSON(this.app, FILES.accounts, []);

    new Setting(containerEl)
      .addButton((btn) =>
        btn.setButtonText("New goal").onClick(() => {
          new SavingsGoalModal(this.app, async (goal) => {
            goal.id = genId("goal");
            goal.contributions = [];
            tidyGoalPlacement(goal);
            const list = await readJSON(this.app, FILES.savingsGoals, []);
            list.push(goal);
            await writeJSON(this.app, FILES.savingsGoals, list);
            new Notice(`Created goal: ${goal.name}`);
            await this.plugin.refreshAfterDataChange();
            this.display();
          }, null, goalPlacementChoices(accounts, goals)).open();
        })
      )
      .addButton((btn) =>
        btn
          .setButtonText("New capped fund")
          .setTooltip("A fund that follows a savings account's balance, up to a ceiling")
          .onClick(() => this.plugin.promptCappedFund(null, () => this.display()))
      )
      .addButton((btn) =>
        btn
          .setButtonText("New sinking fund")
          .setTooltip("A bill like rent, set aside a little each paycheck")
          .onClick(() => this.plugin.promptSinkingFund(null, null, () => this.display()))
      );

    if (!goals.length) {
      containerEl.createEl("p", { text: "No goals yet.", cls: "budget-muted" });
      return;
    }

    const list = containerEl.createDiv({ cls: "budget-settings-cats" });
    goals.forEach((g) => {
      if (isCappedFund(g)) {
        this.renderFundSettingsRow(list, g, accounts);
        return;
      }
      if (isSinkingFund(g)) {
        this.renderSinkingSettingsRow(list, g, accounts);
        return;
      }
      const p = goalProgress(g);
      const row = list.createDiv({ cls: "budget-cat-row" });
      const textCol = row.createDiv({ cls: "budget-cat-text-col" });
      const nameLine = textCol.createDiv({ cls: "budget-cat-name" });
      nameLine.createSpan({ text: g.name });
      if (p.complete) nameLine.createSpan({ text: "funded", cls: "budget-badge budget-badge-pinned" });
      const bits = [`$${p.saved.toFixed(2)} of $${p.target.toFixed(2)}`];
      if (g.target_date) bits.push(`by ${g.target_date}`);
      const unlinked = isCheckingGoal(g) ? 0 : (g.contributions || []).filter((c) => !c.linked_tx_id && c.amount > 0).length;
      if (isCheckingGoal(g)) bits.push("set aside in checking");
      if (unlinked) bits.push(`${unlinked} contribution${unlinked === 1 ? "" : "s"} awaiting a transfer`);
      textCol.createDiv({ text: bits.join(" \u00b7 "), cls: "budget-cat-usage" });

      const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });
      const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
      edit.onclick = () => {
        new SavingsGoalModal(
          this.app,
          async (patch) => {
            const all = await readJSON(this.app, FILES.savingsGoals, []);
            const i = all.findIndex((x) => x.id === g.id);
            if (i < 0) return;
            all[i] = tidyGoalPlacement(Object.assign({}, all[i], patch, { id: g.id, contributions: all[i].contributions || [] }));
            await writeJSON(this.app, FILES.savingsGoals, all);
            new Notice(`Updated ${patch.name}.`);
            await this.plugin.refreshAfterDataChange();
            this.display();
          },
          g,
          goalPlacementChoices(accounts, goals, g)
        ).open();
      };
      const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
      del.onclick = () => {
        const contribs = (g.contributions || []).length;
        new ConfirmModal(this.app, {
          title: `Delete \u201c${g.name}\u201d?`,
          body: [
            contribs
              ? `${contribs} contribution${contribs === 1 ? "" : "s"} recorded against it will be removed, and any still unmatched will stop being held back from free cash.`
              : "No contributions have been recorded against it.",
            "Transactions themselves are not deleted."
          ],
          onConfirm: async () => {
            const all = await readJSON(this.app, FILES.savingsGoals, []);
            await writeJSON(this.app, FILES.savingsGoals, all.filter((x) => x.id !== g.id));
            new Notice(`Deleted goal: ${g.name}`);
            await this.plugin.refreshAfterDataChange();
            this.display();
          }
        }).open();
      };
    });
  }

  // A capped fund in the settings list: what it follows and where it shows,
  // with Edit and Delete. Moving it is on the Overview, where you can see it.
  renderSinkingSettingsRow(list, g, accounts) {
    const row = list.createDiv({ cls: "budget-cat-row" });
    const textCol = row.createDiv({ cls: "budget-cat-text-col" });
    const nameLine = textCol.createDiv({ cls: "budget-cat-name" });
    nameLine.createSpan({ text: g.name });
    nameLine.createSpan({ text: "sinking fund", cls: "budget-badge budget-badge-pinned" });
    const acct = g.account_id ? (accounts || []).find((a) => a && a.id === g.account_id) : null;
    const bits = [`$${(g.target_amount || 0).toFixed(2)} · monthly on day ${g.due_day_of_month}`];
    if (g.account_id) bits.push(`follows ${acct ? accountLabel(acct) : g.account_id}`);
    textCol.createDiv({ text: bits.join(" · "), cls: "budget-cat-usage" });
    const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });
    btnCol.createEl("button", { text: "Edit", cls: "budget-btn" }).onclick = () => this.plugin.promptSinkingFund(g, null, () => this.display());
    btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" }).onclick = () => this.plugin.confirmDeleteSinkingFund(g);
  }

  renderFundSettingsRow(list, fund, accounts) {
    const p = fundProgress(fund, accounts);
    const row = list.createDiv({ cls: "budget-cat-row" });
    const textCol = row.createDiv({ cls: "budget-cat-text-col" });
    const nameLine = textCol.createDiv({ cls: "budget-cat-name" });
    nameLine.createSpan({ text: fund.name });
    nameLine.createSpan({ text: "capped fund", cls: "budget-badge budget-badge-fund" });
    if (p.complete) nameLine.createSpan({ text: "at cap", cls: "budget-badge budget-badge-pinned" });
    const bits = [
      p.known ? `$${p.saved.toFixed(2)} of a $${p.target.toFixed(2)} ceiling` : `$${p.target.toFixed(2)} ceiling`,
      p.account ? `follows ${accountLabel(p.account)}` : "its account is gone",
      `shown ${FUND_PLACEMENT_LABELS[fundPlacement(fund)].toLowerCase()}`
    ];
    textCol.createDiv({ text: bits.join(" \u00b7 "), cls: "budget-cat-usage" });

    const btnCol = row.createDiv({ cls: "budget-cat-btn-col" });
    const edit = btnCol.createEl("button", { text: "Edit", cls: "budget-btn" });
    edit.onclick = () => this.plugin.promptCappedFund(fund, () => this.display());
    const del = btnCol.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
    del.onclick = () => {
      new ConfirmModal(this.app, {
        title: `Delete \u201c${fund.name}\u201d?`,
        body: [
          "It stops showing on the Overview and stops asking for surplus.",
          p.account
            ? `${accountLabel(p.account)} stays in your accounts and keeps syncing, and its balance and transactions aren't touched.`
            : null
        ],
        onConfirm: async () => {
          await this.plugin.deleteCappedFund(fund);
          this.display();
        }
      }).open();
    };
  }
}

export { GoalSettings };
