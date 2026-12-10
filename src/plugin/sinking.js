// Sinking funds: adding, marking the bill paid, undoing, deleting.

import { Notice } from "obsidian";
import { isRollingExpense } from "../budget/fixed-expenses.js";
import { resolvePaySchedule } from "../budget/pay-schedule.js";
import { FILES } from "../core/constants.js";
import { addDays, todayLocal } from "../core/dates.js";
import { genId } from "../core/ids.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import {
  assignGoalTransfer, goalAccountChoices, goalTransfersAddedText
} from "../savings/account-linking.js";
import { isSinkingFund, sinkingFunds } from "../savings/goal-kinds.js";
import {
  recordSinkingPayment, sinkingDueAfter, sinkingDueBefore, sinkingHold, undoSinkingPayment
} from "../savings/sinking-funds.js";
import { MarkPaidModal } from "../ui/modals/bills.js";
import { ConfirmModal } from "../ui/modals/confirm.js";
import { SinkingFundModal } from "../ui/modals/sinking-fund.js";

class SinkingCommands {
  // New or edited sinking fund. `bill` starts it from a recurring bill, which
  // it then takes over.
  async promptSinkingFund(existing = null, bill = null, onDone = null) {
    const accounts = await readJSON(this.app, FILES.accounts, []);
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const fixed = await readJSON(this.app, FILES.fixedExpenses, []);
    const taken = new Set(sinkingFunds(goals).filter((g) => !existing || g.id !== existing.id).map((g) => g.replaces_bill_id).filter(Boolean));
    const bills = fixed.filter((f) => f && f.id && f.due_day_of_month && !isRollingExpense(f) && !taken.has(f.id));
    new SinkingFundModal(
      this.app,
      async (data) => {
        const list = await readJSON(this.app, FILES.savingsGoals, []);
        if (existing && existing.id) {
          const i = list.findIndex((g) => g && g.id === existing.id);
          if (i < 0) return;
          const prev = list[i];
          list[i] = Object.assign({}, prev, data);
          // What the old account held for it isn't there to count any more: its
          // transfers go back to being asked about, and what they added comes off.
          if ((prev.account_id || null) !== (data.account_id || null)) {
            const fromAccount = (prev.contributions || []).filter((c) => c && c.source === "account");
            await this.releaseGoalTransfers(fromAccount.map((c) => c.linked_tx_id));
            list[i].contributions = (prev.contributions || []).filter((c) => !(c && c.source === "account"));
            list[i].saved_amount = round2(list[i].contributions.reduce((s, c) => s + (Number(c && c.amount) || 0), 0));
          }
          if (!list[i].account_id) {
            delete list[i].account_id;
            delete list[i].track_from;
          }
          if (!list[i].replaces_bill_id) delete list[i].replaces_bill_id;
        } else {
          const today = todayLocal();
          const fund = Object.assign(
            { id: genId("sink"), kind: "sinking", contributions: [], saved_amount: 0, linked_payments: [], created: today },
            data,
            // What's already come due is behind it: it starts on the next due date.
            { paid_through: sinkingDueBefore(data.due_day_of_month, addDays(today, 1)) }
          );
          if (!fund.account_id) {
            delete fund.account_id;
            delete fund.track_from;
          }
          if (!fund.replaces_bill_id) delete fund.replaces_bill_id;
          list.push(fund);
        }
        await writeJSON(this.app, FILES.savingsGoals, list);
        const added = data.account_id ? await this.assignGoalTransfersNow() : 0;
        new Notice(`${existing ? "Updated" : "Created"} ${data.name}.` + goalTransfersAddedText(added));
        await this.refreshAfterDataChange();
        if (onDone) onDone();
      },
      existing,
      { accountChoices: goalAccountChoices(accounts, goals, existing), bills, prefill: bill }
    ).open();
  }

  // Pay a fund's due date: pick the transaction that paid it, and it starts on
  // the next one. A payment out of the savings account it follows also comes off
  // what that account holds for it.
  async markSinkingPaid(fundId) {
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    const fund = goals.find((g) => g && g.id === fundId && isSinkingFund(g));
    if (!fund) return;
    const transactions = await readJSON(this.app, FILES.transactions, []);
    const row = sinkingHold(fund, { schedule: resolvePaySchedule(this.settings, transactions), todayStr: todayLocal() });
    if (!row) return;
    const rules = await readJSON(this.app, FILES.rules, []);
    new MarkPaidModal(
      this.app,
      { id: fund.id, name: fund.name, amount: fund.target_amount, fundId: fund.id },
      row.due,
      async (paidFor, tx) => {
        const list = await readJSON(this.app, FILES.savingsGoals, []);
        const f = list.find((g) => g && g.id === fundId);
        if (!f) return;
        const fromFollowed = !!(tx && f.account_id && tx.account_id === f.account_id && tx.amount < 0);
        // Out of the account it follows, a payment is often filed as a transfer:
        // that isn't what the bill is called.
        const transferCats = new Set((await readJSON(this.app, FILES.categories, [])).filter((c) => c && c.is_transfer).map((c) => c.name));
        recordSinkingPayment(f, paidFor, tx, { learnCategory: !(tx && transferCats.has(tx.resolved_category)) });
        if (fromFollowed) {
          const claimed = list.some((g) => (g.contributions || []).some((c) => c && c.linked_tx_id === tx.id));
          if (!claimed) {
            const ledger = await readJSON(this.app, FILES.transactions, []);
            const t = ledger.find((x) => x && x.id === tx.id);
            assignGoalTransfer(list, tx, f.id);
            if (t) {
              delete t.goal_skip;
              delete t.goal_review;
              await writeJSON(this.app, FILES.transactions, ledger);
            }
          }
        }
        await writeJSON(this.app, FILES.savingsGoals, list);
        new Notice(`${f.name} paid. Next due ${sinkingDueAfter(Number(f.due_day_of_month), paidFor) || ""}.`.trim());
        await this.refreshAfterDataChange();
      },
      this,
      rules
    ).open();
  }

  async undoSinkingPaid(fundId) {
    const list = await readJSON(this.app, FILES.savingsGoals, []);
    const f = list.find((g) => g && g.id === fundId && isSinkingFund(g));
    if (!f) return;
    const gone = undoSinkingPayment(f);
    if (!gone) return;
    await writeJSON(this.app, FILES.savingsGoals, list);
    new Notice(`Took back the ${f.name} payment.`);
    await this.refreshAfterDataChange();
  }

  confirmDeleteSinkingFund(g) {
    const paid = (g.linked_payments || []).filter((p) => p && p.tx_id).length;
    new ConfirmModal(this.app, {
      title: `Delete “${g.name}”?`,
      body: [
        "It stops holding money back for this. Nothing moves.",
        g.replaces_bill_id ? "The bill it took over goes back to being due in full." : null,
        paid ? `${paid} payment${paid === 1 ? "" : "s"} you linked will count as spending again.` : null
      ],
      onConfirm: async () => {
        const list = await readJSON(this.app, FILES.savingsGoals, []);
        // Its account's transfers stay out of the queue rather than landing on
        // whichever goal is left on the account at the next sync.
        await this.releaseGoalTransfers((g.contributions || []).map((c) => c && c.linked_tx_id), { skip: true });
        await writeJSON(this.app, FILES.savingsGoals, list.filter((x) => x.id !== g.id));
        new Notice(`Deleted ${g.name}.`);
        await this.refreshAfterDataChange();
      }
    }).open();
  }
}

export { SinkingCommands };
