// The end-of-period buffer sweep into a goal.

import { Notice } from "obsidian";
import { FILES } from "../core/constants.js";
import { todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { regularGoals } from "../savings/goal-kinds.js";
import { addGoalFunds, goalProgress } from "../savings/goals.js";
import { recommendSavings } from "../savings/savings-strategy.js";
import { BufferSweepModal } from "../ui/modals/buffer-sweep.js";

class SweepCommands {
  async upsertSweepRecord(patch) {
    const all = await readJSON(this.app, FILES.bufferSweeps, []);
    const idx = all.findIndex((s) => s && s.period_start === patch.period_start);
    if (idx >= 0) all[idx] = Object.assign({}, all[idx], patch);
    else all.push(patch);
    await writeJSON(this.app, FILES.bufferSweeps, all);
    return all;
  }

  // A period that closed with allowance left over and no decision recorded yet.
  // The remaining figure is recomputed from source every time rather than read
  // back, so transactions that imported after the period closed are picked up.
  async pendingSweep() {
    const all = await readJSON(this.app, FILES.bufferSweeps, []);
    const pending = all.filter((s) => s && s.status === "pending");
    for (const rec of pending) {
      const state = await this.closingBufferState({
        periodStartStr: rec.period_start,
        nextPaydayStr: rec.period_end,
        bufferAllocation: { amount: rec.allocated }
      });
      if (!state) continue;
      if (state.remaining > 0.005) return Object.assign({}, rec, state);
      // Late imports consumed the rest of it; there's nothing to sweep.
      await this.upsertSweepRecord({
        period_start: rec.period_start,
        status: "dismissed",
        remaining: 0,
        spent: state.spent,
        decided_on: todayLocal(),
        resolved_reason: "allowance fully spent by later imports"
      });
    }
    return null;
  }

  async offerBufferSweep(closingInputs, newPeriodStart) {
    const state = await this.closingBufferState(closingInputs);
    if (!state || state.remaining <= 0.005) return;
    if (state.periodStart === newPeriodStart) return; // same period re-entered

    // One decision per period, keyed by period start. "pending" is a real state:
    // it survives a closed modal, a crash or a reload, and the dashboard can
    // surface it again. Only swept/dismissed are final.
    const sweeps = await readJSON(this.app, FILES.bufferSweeps, []);
    const existing = sweeps.find((s) => s && s.period_start === state.periodStart);
    if (existing && (existing.status === "swept" || existing.status === "dismissed")) return;

    await this.upsertSweepRecord({
      period_start: state.periodStart,
      period_end: state.periodEnd,
      allocated: state.allocated,
      spent: state.spent,
      remaining: state.remaining,
      status: "pending",
      noticed_on: (existing && existing.noticed_on) || todayLocal()
    });

    await this.openSweepModal(state);
  }

  async openSweepModal(state) {
    const goals = await readJSON(this.app, FILES.savingsGoals, []);
    // Sweeps record contributions; a capped fund takes none.
    const fundable = regularGoals(goals).filter((g) => goalProgress(g).remaining > 0.005);
    if (!fundable.length) {
      // offerBufferSweep has already written a pending record by this point, so
      // returning quietly leaves a "Move it to savings" button on the dashboard
      // that does nothing when pressed. Resolve it instead of stranding it.
      await this.upsertSweepRecord({
        period_start: state.periodStart,
        status: "dismissed",
        decided_on: todayLocal(),
        resolved_reason: "no open goals available"
      });
      new Notice("No open savings goals have room for this allowance. Sweep dismissed.");
      await this.refreshAfterDataChange();
      return;
    }

    const transactions = await readJSON(this.app, FILES.transactions, []);
    const paychecksFor = await this.goalPaychecksMap(fundable, state.periodEnd, transactions);
    const savingsDeadline = this.settings.savingsMode ? this.settings.savingsDeadline || null : null;

    // The split comes from the same allocator that distributes ordinary surplus,
    // so pacing, deadlines and priority all apply — and give() already caps each
    // goal at its own remaining target, so nothing can be overfunded.
    const plan = (amount) => recommendSavings(fundable, amount, paychecksFor, state.periodEnd, savingsDeadline);

    new BufferSweepModal(
      this.app,
      {
        remaining: state.remaining,
        allocated: state.allocated,
        spent: state.spent,
        periodStart: state.periodStart,
        periodEnd: state.periodEnd,
        plan
      },
      async ({ action, breakdown, amount }) => {
        if (action !== "sweep") {
          await this.upsertSweepRecord({
            period_start: state.periodStart,
            status: "dismissed",
            decided_on: todayLocal()
          });
          await this.refreshAfterDataChange();
          return;
        }

        const note = `Unspent allowance, ${state.periodStart} → ${state.periodEnd}`;
        const applied = [];
        for (const b of breakdown) {
          const goal = await addGoalFunds(this.app, b.id, b.amount, note);
          if (goal) applied.push({ goal_id: b.id, goal_name: goal.name, amount: b.amount });
        }

        if (!applied.length) {
          new Notice("Couldn't find those goals — nothing was moved.");
          return;
        }

        const moved = round2(applied.reduce((s, a) => s + a.amount, 0));
        await this.upsertSweepRecord({
          period_start: state.periodStart,
          status: "swept",
          decided_on: todayLocal(),
          amount: moved,
          distribution: applied
        });
        new Notice(
          applied.length === 1
            ? `$${moved.toFixed(2)} added to ${applied[0].goal_name}. Match it to the real transfer once it posts.`
            : `$${moved.toFixed(2)} split across ${applied.length} goals. Match each to its real transfer once it posts.`
        );
        await this.refreshAfterDataChange();
      }
    ).open();
  }
}

export { SweepCommands };
