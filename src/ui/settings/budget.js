// Settings: the buffer, the savings strategy and the pay schedule.

import { Notice, Setting } from "obsidian";
import {
  detectPaySchedule, nextPaydayFrom, PAY_CADENCES, payCadenceLabel, semimonthlyDays
} from "../../budget/pay-schedule.js";
import { FILES } from "../../core/constants.js";
import { normalizeDate, todayLocal } from "../../core/dates.js";
import { parseMoneyInput, round2 } from "../../core/money.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import { savingsStatus } from "../../savings/savings-strategy.js";
import { bindDateInput, bindMoneyInput } from "../components/inputs.js";

class BudgetSettings {
  async renderBufferSettings(containerEl) {
    containerEl.addClass("budget-settings");

    containerEl.createEl("h2", { text: "Budget Tracker" });

    new Setting(containerEl)
      .setName("Buffer mode")
      .setDesc(
        "How much cash to hold back for ordinary spending. Auto works it out from your " +
          "targets, last month's actuals and the days left in the period; manual is a flat figure."
      )
      .addDropdown((d) =>
        d
          .addOption("auto", "Smart auto-detect")
          .addOption("manual", "Manual flat amount")
          .setValue(this.plugin.settings.bufferMode || "auto")
          .onChange(async (v) => {
            this.plugin.settings.bufferMode = v;
            await writeJSON(this.app, FILES.settings, this.plugin.settings);
            await this.plugin.refreshAfterDataChange();
            this.display();
          })
      );

    if ((this.plugin.settings.bufferMode || "auto") === "manual") {
      const bufferSetting = new Setting(containerEl)
        .setName("Manual buffer")
        .setDesc(
          "Flat spending allowance for each pay period. Ordinary spending draws it down as it happens; " +
            "changing it here re-sets the current period's allowance."
        );
      bufferSetting.addText((t) =>
          bindMoneyInput(t, bufferSetting).setValue(String(this.plugin.settings.manualBuffer ?? 100)).onChange(async (v) => {
            // Saved as you type, so only a complete, valid figure is written;
            // anything else is flagged under the field and left unsaved.
            const r = parseMoneyInput(v);
            if (!r.ok || r.empty) return;
            if (round2(r.value) === this.plugin.settings.manualBuffer) return;
            const n = r.value;
            this.plugin.settings.manualBuffer = round2(n);
            await writeJSON(this.app, FILES.settings, this.plugin.settings);
            await this.plugin.refreshAfterDataChange();
          })
        );
    } else if (this.plugin.lastResult && this.plugin.lastResult.bufferCalc) {
      const lr = this.plugin.lastResult;
      const bc = lr.bufferCalc;
      const allocated = lr.allocatedBuffer != null ? lr.allocatedBuffer : bc.total;
      const remaining = lr.bufferRemaining != null ? lr.bufferRemaining : bc.total;
      containerEl.createEl("p", {
        text:
          `This period's allowance is $${allocated.toFixed(2)}, with $${remaining.toFixed(2)} still unspent. ` +
          `It was worked out across ${bc.detail.length} categor${bc.detail.length === 1 ? "y" : "ies"} at the start of the period ` +
          `and stays fixed until the next payday, so spending can be measured against it.`,
        cls: "budget-muted budget-apply-scope"
      });
    }

    // ---- Categories ----
    // ---- Savings Mode ----
  }

  // Savings Mode and its optional deadline.
  async renderSavingsSettings(containerEl) {
    containerEl.createEl("h3", { text: "Strategy" });
    containerEl.createEl("p", {
      text:
        "Where a surplus goes once obligations and your spending allowance are covered. " +
        "Minimum payments are treated as obligations either way — Savings Focus suspends " +
        "acceleration, it doesn't skip anything owed.",
      cls: "budget-muted"
    });

    // No toggle here any more. The strategy is the choice the whole allocation
    // turns on, so it lives above the numbers it changes rather than three
    // screens away from them; a second control here would be a second source of
    // truth for the same setting.
    if (!this.plugin.settings.savingsMode) {
      containerEl.createEl("p", {
        text:
          "You are currently in Debt Reduction mode. Extra surplus is recommended toward debt " +
          "principal. Switch to Savings Focus on the dashboard to set a savings deadline and pace goals.",
        cls: "budget-muted"
      });
      return;
    }

    new Setting(containerEl)
      .setName("Deadline (optional)")
      .setDesc("Shows a countdown to it. Goals are paced by their own target dates; a goal with none stays undated. Leave blank for open-ended saving.")
      .addText((t) => {
        bindDateInput(t, this.plugin.settings.savingsDeadline);
        t.inputEl.addEventListener("change", async () => {
          const raw = t.inputEl.value.trim();
          const norm = normalizeDate(raw);
          if (raw && !/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
            new Notice(`"${raw}" isn't a valid date.`, 7000);
            return;
          }
          this.plugin.settings.savingsDeadline = norm || null;
          await writeJSON(this.app, FILES.settings, this.plugin.settings);
          new Notice(norm ? `Savings Focus deadline set to ${norm}.` : "Savings Focus deadline cleared.");
          await this.plugin.refreshAfterDataChange();
          this.display();
        });
      });

    if (this.plugin.settings.savingsMode) {
      const st = savingsStatus(this.plugin.settings);
      if (st && st.days != null) {
        containerEl.createEl("p", {
          text: st.past
            ? `That date passed ${Math.abs(st.days)} days ago.`
            : `${st.days} days from today.`,
          cls: "budget-muted budget-apply-scope"
        });
      }
    }

  }

  // The cadence every pay-period date is derived from.
  async renderPayScheduleSettings(containerEl) {
    containerEl.createEl("h3", { text: "Pay schedule" });
    containerEl.createEl("p", {
      text:
        "Your payday follows a fixed cycle even though the amount varies, so set it once here " +
        "and the next payday is calculated for you \u2014 no more typing a date every period.",
      cls: "budget-muted"
    });

    const sched = this.plugin.settings.paySchedule || { cadence: "biweekly", anchor_date: "" };

    new Setting(containerEl)
      .setName("Pay cadence")
      .addDropdown((d) => {
        Object.keys(PAY_CADENCES).forEach((k) => d.addOption(k, PAY_CADENCES[k].label));
        d.setValue(sched.cadence || "biweekly");
        d.onChange(async (v) => {
          this.plugin.settings.paySchedule = Object.assign({}, this.plugin.settings.paySchedule, {
            cadence: v,
            // Twice a month runs off its two paydays, so any date will do as
            // the anchor; the rest are counted from the days themselves.
            anchor_date: (this.plugin.settings.paySchedule || {}).anchor_date || (v === "semimonthly" ? todayLocal() : "")
          });
          await writeJSON(this.app, FILES.settings, this.plugin.settings);
          this.display();
        });
      });

    if (sched.cadence === "semimonthly") {
      // Not always the 1st and 15th: pay on the 10th and 25th counts from those.
      const [first, second] = semimonthlyDays(sched);
      const typed = { a: String(first), b: String(second) };
      const save = async () => {
        const a = Number(typed.a);
        const b = Number(typed.b);
        const ok = (n) => Number.isInteger(n) && n >= 1 && n <= 31;
        if (!ok(a) || !ok(b)) {
          new Notice("Enter two days from 1 to 31.", 6000);
          return;
        }
        if (a === b) {
          new Notice("Enter two different days.", 6000);
          return;
        }
        this.plugin.settings.paySchedule = Object.assign({}, this.plugin.settings.paySchedule, {
          cadence: "semimonthly",
          anchor_date: (this.plugin.settings.paySchedule || {}).anchor_date || todayLocal(),
          days: [a, b].sort((x, y) => x - y)
        });
        await writeJSON(this.app, FILES.settings, this.plugin.settings);
        new Notice(`Pay schedule saved: ${payCadenceLabel(this.plugin.settings.paySchedule)}.`);
        this.plugin.refreshDashboard();
        this.display();
      };
      const daysRow = new Setting(containerEl).setName("Paydays each month");
      [["a", first], ["b", second]].forEach(([key, value]) =>
        daysRow.addText((t) => {
          t.inputEl.type = "number";
          t.inputEl.min = "1";
          t.inputEl.max = "31";
          t.setValue(String(value));
          t.onChange((v) => (typed[key] = v.trim()));
          t.inputEl.addEventListener("change", save);
        })
      );
    } else new Setting(containerEl)
      .setName("A known payday")
      .setDesc("Any past payday works as the anchor; everything else is counted from it.")
      .addText((t) => {
        bindDateInput(t, sched.anchor_date);
        // Save on blur/enter rather than per keystroke, so a half-typed date
        // isn't silently rejected and left looking saved.
        t.inputEl.addEventListener("change", async () => {
          const raw = t.inputEl.value.trim();
          if (!raw) {
            this.plugin.settings.paySchedule = null;
            await writeJSON(this.app, FILES.settings, this.plugin.settings);
            new Notice("Pay schedule cleared.");
            this.display();
            return;
          }
          const norm = normalizeDate(raw);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
            new Notice(`"${raw}" isn't a valid date.`, 7000);
            return;
          }
          this.plugin.settings.paySchedule = Object.assign({}, this.plugin.settings.paySchedule, { cadence: sched.cadence || "biweekly", anchor_date: norm });
          await writeJSON(this.app, FILES.settings, this.plugin.settings);
          new Notice(`Pay schedule saved: ${PAY_CADENCES[sched.cadence || "biweekly"].label.toLowerCase()} from ${norm}.`);
          this.plugin.refreshDashboard();
          this.display();
        });
      });

    const schedNow = this.plugin.settings.paySchedule;
    if (schedNow && schedNow.anchor_date) {
      const today = todayLocal();
      const upcoming = [];
      let cursor = today;
      for (let i = 0; i < 4; i++) {
        const n = nextPaydayFrom(schedNow, cursor);
        if (!n) break;
        upcoming.push(n);
        cursor = n;
      }
      if (upcoming.length) {
        containerEl.createEl("p", {
          text: `Next paydays: ${upcoming.join("  \u00b7  ")}`,
          cls: "budget-muted budget-apply-scope"
        });
      }
    }

    new Setting(containerEl)
      .setName("Detect from my transactions")
      .setDesc("Reads deposits categorized \u201cPaycheck\u201d and infers the cadence and anchor date.")
      .addButton((b) =>
        b.setButtonText("Detect").onClick(async () => {
          const txs = await readJSON(this.app, FILES.transactions, []);
          const found = detectPaySchedule(txs);
          if (!found) {
            new Notice(
              "Couldn't detect a schedule. Needs at least two deposits categorized \u201cPaycheck\u201d with a regular gap.",
              8000
            );
            return;
          }
          this.plugin.settings.paySchedule = Object.assign({ cadence: found.cadence, anchor_date: found.anchor_date }, found.days ? { days: found.days } : {});
          await writeJSON(this.app, FILES.settings, this.plugin.settings);
          new Notice(
            `Detected ${payCadenceLabel(this.plugin.settings.paySchedule)} pay (median ${found.medianGap} days across ${found.sampleSize} deposits), anchored to ${found.anchor_date}.`,
            9000
          );
          this.display();
        })
      );

    if (this.plugin.settings.paySchedule) {
      new Setting(containerEl)
        .setName("Clear pay schedule")
        .setDesc("Goes back to detecting it from your paychecks.")
        .addButton((b) =>
          b.setButtonText("Clear").onClick(async () => {
            this.plugin.settings.paySchedule = null;
            await writeJSON(this.app, FILES.settings, this.plugin.settings);
            new Notice("Pay schedule cleared.");
            this.plugin.refreshDashboard();
            this.display();
          })
        );
    }
  }
}

export { BudgetSettings };
