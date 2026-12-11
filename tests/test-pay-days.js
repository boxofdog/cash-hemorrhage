// Twice a month on any two days (10th and 25th, not just the 1st and 15th).
const H = require("./harness.js");
const { el, allText, SettingStub } = H;

let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
}
const S = (days) => Object.assign({ cadence: "semimonthly", anchor_date: "2026-01-10" }, days ? { days } : {});

console.log("\n1. The next payday and the period's start");
check("10th and 25th: from the 1st, the 10th", H.nextPaydayFrom(S([10, 25]), "2026-10-01"), "2026-10-10");
check("strictly after: on the 10th, the 25th", H.nextPaydayFrom(S([10, 25]), "2026-10-10"), "2026-10-25");
check("after the 25th, the 10th of next month", H.nextPaydayFrom(S([10, 25]), "2026-10-25"), "2026-11-10");
check("across the new year", H.nextPaydayFrom(S([10, 25]), "2026-12-26"), "2027-01-10");
check("the order they were typed doesn't matter", H.nextPaydayFrom(S([25, 10]), "2026-10-01"), "2026-10-10");
check("the period began on the last payday: mid-period", H.currentPeriodStart(S([10, 25]), "2026-10-15"), "2026-10-10");
check("on a payday, it began that day", H.currentPeriodStart(S([10, 25]), "2026-10-25"), "2026-10-25");
check("before the first payday of the month, it began last month's second", H.currentPeriodStart(S([10, 25]), "2026-10-03"), "2026-09-25");
check("early January reaches back into December", H.currentPeriodStart(S([10, 25]), "2027-01-05"), "2026-12-25");

console.log("\n2. Schedules saved before this setting");
check("no days: the 1st and 15th, as before", [H.nextPaydayFrom(S(), "2026-10-01"), H.nextPaydayFrom(S(), "2026-10-15"), H.nextPaydayFrom(S(), "2026-10-20")], ["2026-10-15", "2026-11-01", "2026-11-01"]);
check("the period start is unchanged too", [H.currentPeriodStart(S(), "2026-10-20"), H.currentPeriodStart(S(), "2026-10-05")], ["2026-10-15", "2026-10-01"]);
check("nonsense days fall back to the 1st and 15th", [H.semimonthlyDays(S([0, 40])), H.semimonthlyDays(S([5])), H.semimonthlyDays(S([5, 5])), H.semimonthlyDays(S(["x", "y"]))], [[1, 15], [1, 15], [1, 15], [1, 15]]);

console.log("\n3. Short months");
check("the 30th is February's last day", H.nextPaydayFrom(S([15, 30]), "2027-02-16"), "2027-02-28");
check("and a leap February's", H.nextPaydayFrom(S([15, 30]), "2028-02-16"), "2028-02-29");
check("the 31st in a 30-day month", H.nextPaydayFrom(S([15, 31]), "2026-11-16"), "2026-11-30");
check("a month with the day keeps it", H.nextPaydayFrom(S([15, 30]), "2026-10-16"), "2026-10-30");

console.log("\n4. Counting paychecks before a goal date");
check("10th and 25th between Oct 1 and Nov 30: four", H.paydaysBetween(S([10, 25]), "2026-10-01", "2026-11-30"), ["2026-10-10", "2026-10-25", "2026-11-10", "2026-11-25"]);
check("goal pace counts them", H.goalPace({ target_date: "2026-11-30", target_amount: 400, saved_amount: 0 }, "2026-10-01", 15, S([10, 25])).paychecks, 4);

console.log("\n5. Wording");
check("it names the days", [H.payCadenceLabel(S([10, 25])), H.payCadenceLabel(S()), H.payCadenceLabel({ cadence: "biweekly" })], ["twice a month (10th & 25th)", "twice a month (1st & 15th)", "every 2 weeks"]);
check("days typed out of order are read in order", [H.semimonthlyDays(S([25, 10])), H.payCadenceLabel(S([25, 10]))], [[10, 25], "twice a month (10th & 25th)"]);
check("ordinals", [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 30, 31].map(H.dayOrdinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "30th", "31st"]);

console.log("\n6. Detecting it");
const pays = (dates) => dates.map((d, i) => ({ id: `p${i}`, date: d, amount: 1500, resolved_category: "Paycheck" }));
const d1 = H.detectPaySchedule(pays(["2026-08-10", "2026-08-25", "2026-09-10", "2026-09-25", "2026-10-10"]));
check("paychecks on the 10th and 25th are read as those days", [d1.cadence, d1.days], ["semimonthly", [10, 25]]);
const d2 = H.detectPaySchedule(pays(["2026-08-01", "2026-08-15", "2026-09-01", "2026-09-15"]));
check("the 1st and 15th too", [d2.cadence, d2.days], ["semimonthly", [1, 15]]);
const d3 = H.detectPaySchedule(pays(["2026-08-07", "2026-08-21", "2026-09-04", "2026-09-18"]));
check("every 14 days is still every two weeks, with no days", [d3.cadence, d3.days], ["biweekly", null]);
check("a detected schedule carries the days into use", H.resolvePaySchedule({}, pays(["2026-08-10", "2026-08-25", "2026-09-10", "2026-09-25"])).days, [10, 25]);
check("a saved schedule wins over detection", H.resolvePaySchedule({ paySchedule: S([5, 20]) }, pays(["2026-08-10", "2026-08-25", "2026-09-10", "2026-09-25"])).days, [5, 20]);

console.log("\n7. The setting");
(async () => {
  const written = [];
  const app = { vault: { adapter: { exists: async () => false, read: async () => "{}", write: async (p, d) => written.push(d) } } };
  const notices = (global.__notices = []);
  const mk = (paySchedule) => {
    const tab = Object.create(H.BudgetSettingTab.prototype);
    tab.app = app;
    tab.plugin = { settings: { paySchedule }, refreshDashboard() {} };
    tab.display = () => {};
    return tab;
  };
  const run = async (paySchedule) => {
    SettingStub.texts = []; SettingStub.dropdowns = []; SettingStub.buttons = [];
    const tab = mk(paySchedule);
    const root = el("div");
    await tab.renderPayScheduleSettings(root);
    return { tab, root };
  };
  let r = await run(S([10, 25]));
  const names = (root) => allText(root).replace(/\s+/g, " ");
  check("twice a month shows the two days, not a known payday", [names(r.root).includes("Paydays each month"), names(r.root).includes("A known payday")], [true, false]);
  check("the inputs hold the saved days", SettingStub.texts.map((t) => t.inputEl.value), ["10", "25"]);
  check("and the next paydays use them", /Next paydays: \d{4}-\d{2}-(10|25)/.test(names(r.root)), true);
  const typeDays = async (a, b) => {
    const [ta, tb] = SettingStub.texts;
    ta.inputEl.value = a; ta.inputEl.dispatchEvent({ type: "input" });
    tb.inputEl.value = b; tb.inputEl.dispatchEvent({ type: "input" });
    notices.length = 0;
    ta.inputEl.dispatchEvent({ type: "change" });
    await new Promise((res) => setTimeout(res, 5));
  };
  await typeDays("5", "20");
  check("typing two days saves them, in order, and says so", [r.tab.plugin.settings.paySchedule.days, r.tab.plugin.settings.paySchedule.cadence, notices.pop()], [[5, 20], "semimonthly", "Pay schedule saved: twice a month (5th & 20th)."]);
  await typeDays("20", "5");
  check("typed the other way round, still in order", r.tab.plugin.settings.paySchedule.days, [5, 20]);
  const before = JSON.stringify(r.tab.plugin.settings.paySchedule);
  await typeDays("0", "20");
  check("a day outside 1 to 31 is refused and nothing changes", [notices.pop(), JSON.stringify(r.tab.plugin.settings.paySchedule)], ["Enter two days from 1 to 31.", before]);
  await typeDays("12", "12");
  check("the same day twice is refused", [notices.pop(), JSON.stringify(r.tab.plugin.settings.paySchedule)], ["Enter two different days.", before]);
  await typeDays("", "20");
  check("a blank is refused", notices.pop(), "Enter two days from 1 to 31.");
  r = await run(S());
  check("a schedule with no days shows the 1st and 15th", SettingStub.texts.map((t) => t.inputEl.value), ["1", "15"]);
  r = await run({ cadence: "biweekly", anchor_date: "2026-09-04" });
  check("other cadences keep the known-payday field", [names(r.root).includes("A known payday"), names(r.root).includes("Paydays each month")], [true, false]);
  // Saving a payday while on another cadence keeps the twice-a-month days for when you switch back.
  r = await run({ cadence: "biweekly", anchor_date: "2026-09-04", days: [10, 25] });
  const anchorBox = SettingStub.texts[0];
  anchorBox.inputEl.value = "2026-09-18";
  anchorBox.inputEl.dispatchEvent({ type: "change" });
  await new Promise((res) => setTimeout(res, 5));
  check("changing the known payday keeps the saved days", [r.tab.plugin.settings.paySchedule.anchor_date, r.tab.plugin.settings.paySchedule.days], ["2026-09-18", [10, 25]]);
  r = await run(null);
  check("no schedule yet: the usual fields", names(r.root).includes("A known payday"), true);

  // =========================================================================
  console.log("\n8. Paid monthly on the 29th, 30th or 31st: when the period began");
  {
    const M = (anchor) => ({ cadence: "monthly", anchor_date: anchor });
    const start = (anchor, on) => H.currentPeriodStart(M(anchor), on);
    // Stepping back a month with Date.setMonth(-1) from the 31st reached
    // "April 31", which is May 1: the start landed after the day asked about.
    check("paid on the 31st, on Apr 30 (that month's payday): it began that day, not May 1", start("2026-01-31", "2026-04-30"), "2026-04-30");
    check("on Feb 28 (February's payday): it began that day, not Mar 3", start("2026-01-31", "2026-02-28"), "2026-02-28");
    check("on Mar 5: it began Feb 28, not Mar 3", start("2026-01-31", "2026-03-05"), "2026-02-28");
    check("on Mar 31: it began that day", start("2026-01-31", "2026-03-31"), "2026-03-31");
    check("in a leap year, Feb 29", [start("2028-01-31", "2028-02-29"), start("2028-01-31", "2028-03-15")], ["2028-02-29", "2028-02-29"]);
    check("across the new year: Dec 31", start("2026-01-31", "2027-01-15"), "2026-12-31");
    check("paid on the 30th: Feb 28, then Mar 30", [start("2026-01-30", "2026-03-01"), start("2026-01-30", "2026-03-30")], ["2026-02-28", "2026-03-30"]);
    check("paid on the 29th: Feb 28 in a short year", start("2026-01-29", "2026-03-01"), "2026-02-28");
    check("paid on the 15th: unchanged", [start("2026-01-15", "2026-03-10"), start("2026-01-15", "2026-03-15"), start("2026-01-15", "2026-01-02")], ["2026-02-15", "2026-03-15", "2025-12-15"]);

    // Every payday of the month, every day of three years: the start is a
    // payday (the anchor's day, or the month's last day if it's shorter), on
    // or before the date, and the next payday after it is the one after the date.
    const bad = [];
    let n = 0;
    for (let day = 1; day <= 31; day++) {
      const sched = M(`2026-01-${String(day).padStart(2, "0")}`);
      for (let d = "2026-01-01"; d <= "2028-12-31"; d = H.addDays(d, 1)) {
        n++;
        const s0 = H.currentPeriodStart(sched, d);
        const next = H.nextPaydayFrom(sched, d);
        const [y, m, dd] = s0.split("-").map(Number);
        const payday = Math.min(day, new Date(y, m, 0).getDate());
        if (!(s0 <= d) || dd !== payday || H.nextPaydayFrom(sched, s0) !== next) bad.push(`${day}: ${d} → ${s0} (next ${next})`);
      }
    }
    check(`all ${n} (payday, date) pairs: the start is the payday right before the next`, bad.slice(0, 5), []);
  }

  // =========================================================================
  console.log("\n9. The plugin uses it: rolling a lapsed period, and repairing a saved start");
  {
    const RealDate = Date;
    const pin = (iso) => {
      const now = new RealDate(`${iso}T12:00:00`).getTime();
      global.Date = class extends RealDate {
        constructor(...a) { if (a.length === 0) super(now); else super(...a); }
        static now() { return now; }
      };
    };
    const F = H.FILES;
    const makeApp = (files) => {
      const store = {};
      Object.entries(files).forEach(([k, v]) => (store[k] = JSON.stringify(v)));
      return {
        _store: store,
        vault: { adapter: { exists: async (p) => p in store, read: async (p) => store[p], write: async (p, d) => { store[p] = d; }, mkdir: async () => {}, list: async () => ({ files: [], folders: [] }) }, getFiles: () => [] },
        secretStorage: { getSecret: () => null, setSecret: () => {} },
        workspace: { _leaves: [], getLeavesOfType() { return this._leaves; } }
      };
    };
    const makePlugin = (app) => {
      const p = Object.create(H.__PluginClass.prototype);
      Object.assign(p, { app, manifest: { id: "budget-tracker" }, syncing: false, openSettings() {},
        settings: Object.assign({}, H.DEFAULT_SETTINGS, { paySchedule: M31 }) });
      return p;
    };
    const M31 = { cadence: "monthly", anchor_date: "2026-01-31" };
    const accounts = [{ id: "Checking", type: "checking", current_balance: 1000 }];
    try {
      // The period that ended on Apr 30's payday rolls on that day.
      pin("2026-04-30");
      let app = makeApp({ [F.accounts]: accounts, [F.activePeriod]: { inputs: { paycheckAmount: 1600, checkingBalance: 1000, alreadyDeposited: true, periodStartStr: "2026-03-31", nextPaydayStr: "2026-04-30" }, savedAt: "2026-03-31" } });
      let p = makePlugin(app);
      await p.loadActivePeriod();
      const rolled = p.lastPaycheckInputs || {};
      check("on Apr 30, a lapsed monthly period rolls to start Apr 30 and end May 31", [rolled.periodStartStr, rolled.nextPaydayStr], ["2026-04-30", "2026-05-31"]);

      // A start saved by the old arithmetic (Mar 3 for a Feb 28 payday) is put right.
      pin("2026-03-05");
      app = makeApp({ [F.accounts]: accounts, [F.activePeriod]: { inputs: { paycheckAmount: 1600, checkingBalance: 1000, alreadyDeposited: true, periodStartStr: "2026-03-03", nextPaydayStr: "2026-03-31" }, savedAt: "2026-03-03" } });
      p = makePlugin(app);
      await p.loadActivePeriod();
      await p.recalculate();
      check("a period saved with the wrong start (Mar 3) is repaired to Feb 28", p.lastPaycheckInputs && p.lastPaycheckInputs.periodStartStr, "2026-02-28");
    } finally {
      global.Date = RealDate;
    }
  }

  // =========================================================================
  console.log("\n10. Repairing a saved start: when, and when not");
  {
    const R = (sched, saved, next, today) => H.repairedPeriodStart(sched, saved, next, today);
    const M31 = { cadence: "monthly", anchor_date: "2026-01-31" };
    const B = { cadence: "biweekly", anchor_date: "2026-04-03" };
    check("a start saved by the old arithmetic is put right", R(M31, "2026-03-03", "2026-03-31", "2026-03-10"), "2026-02-28");
    check("a right one stays", R(M31, "2026-02-28", "2026-03-31", "2026-03-10"), "2026-02-28");
    check("an entry-date start is moved back to payday", R(B, "2026-03-25", "2026-04-03", "2026-03-27"), "2026-03-20");
    check("no schedule: the saved start stands", R(null, "2026-03-25", "2026-04-03", "2026-03-27"), "2026-03-25");
    check("an early start (Mar 30 for a Mar 31 payday) is moved forward too", R(M31, "2026-03-30", "2026-04-30", "2026-04-10"), "2026-03-31");
    // A start that is a real payday is right. A later payday inside the period
    // means a later next payday was given on purpose.
    const SM = { cadence: "semimonthly", anchor_date: "2026-01-15", days: [15, 31] };
    check("a typed later payday (Aug 17 for a Saturday Aug 15): not split at the 15th", R(SM, "2026-07-31", "2026-08-17", "2026-08-15"), "2026-07-31");
    check("a skipped check typed (next payday May 22): not split at May 8", R({ cadence: "biweekly", anchor_date: "2026-04-24" }, "2026-04-24", "2026-05-22", "2026-05-08"), "2026-04-24");
    check("a period that has ended keeps its start", R(B, "2026-04-08", "2026-04-17", "2026-04-20"), "2026-04-08");
    check("a period that doesn't end on the schedule's next payday keeps its start", R(B, "2026-04-16", "2026-05-01", "2026-04-16"), "2026-04-16");
    check("never back into another period on record", [
      H.repairedPeriodStart(B, "2026-04-10", "2026-04-17", "2026-04-12", [["2026-04-03", "2026-04-10"]]),
      H.repairedPeriodStart(B, "2026-04-08", "2026-04-17", "2026-04-12", [["2026-03-25", "2026-04-05"]]),
      H.repairedPeriodStart(B, "2026-04-08", "2026-04-17", "2026-04-12", [["2026-03-20", "2026-04-03"]])
    ], ["2026-04-10", "2026-04-08", "2026-04-03"]);
    // None of the old arithmetic's wrong starts is a payday, so all still get put right.
    let oldWrong = 0, unrepaired = 0;
    const OLD = require("./harness-for.js")(require("./paths.js").BASELINES + "/main.modular-before.js");
    for (const day of [29, 30, 31]) {
      const sched = { cadence: "monthly", anchor_date: `2026-01-${day}` };
      for (let d = "2026-01-01"; d <= "2028-12-31"; d = H.addDays(d, 1)) {
        const o = OLD.currentPeriodStart(sched, d);
        const n = H.currentPeriodStart(sched, d);
        if (o === n) continue;
        oldWrong++;
        if (R(sched, o, H.nextPaydayFrom(sched, d), d) !== n) unrepaired++;
      }
    }
    check(`every one of the old arithmetic's ${oldWrong} wrong starts is put right`, [oldWrong > 1000, unrepaired], [true, 0]);
    // On payday the schedule's start is today, the next period's: taking it
    // would empty the period that's ending, and its sweep with it.
    check("on payday the ending period keeps its start", [R(B, "2026-03-20", "2026-04-17", "2026-04-17"), R(M31, "2026-03-31", "2026-04-30", "2026-04-30")], ["2026-03-20", "2026-03-31"]);
  }

  // =========================================================================
  console.log("\n11. Upgrading with a start the old arithmetic saved, and staying open across payday");
  {
    const RealDate = Date;
    const pin = (iso) => {
      const now = new RealDate(`${iso}T12:00:00`).getTime();
      global.Date = class extends RealDate {
        constructor(...a) { if (a.length === 0) super(now); else super(...a); }
        static now() { return now; }
      };
    };
    const F = H.FILES;
    const makeApp = (files) => {
      const store = {};
      Object.entries(files).forEach(([k, v]) => (store[k] = JSON.stringify(v)));
      return {
        _store: store,
        vault: { adapter: { exists: async (p) => p in store, read: async (p) => store[p], write: async (p, d) => { store[p] = d; }, mkdir: async () => {}, list: async () => ({ files: [], folders: [] }) }, getFiles: () => [] },
        secretStorage: { getSecret: () => null, setSecret: () => {} },
        workspace: { _leaves: [], getLeavesOfType() { return this._leaves; } }
      };
    };
    const read = (app, f) => (f in app._store ? JSON.parse(app._store[f]) : undefined);
    const makePlugin = (app, paySchedule, extra = {}) => {
      const p = Object.create(H.__PluginClass.prototype);
      Object.assign(p, { app, manifest: { id: "budget-tracker" }, syncing: false, openSettings() {}, activateView: async () => {},
        settings: Object.assign({}, H.DEFAULT_SETTINGS, { paySchedule, bufferMode: "manual", manualBuffer: 300 }, extra) });
      return p;
    };
    // Every sweep offered is recorded and accepted in full.
    const offers = [];
    const pending = [];
    const realSweepOpen = H.BufferSweepModal.prototype.open;
    H.BufferSweepModal.prototype.open = function () {
      offers.push(`${this.periodStart}→${this.periodEnd} $${this.remaining}`);
      const plan = this.plan ? this.plan(this.remaining) : null;
      const cb = this.onSubmit || this.onDone || this.cb;
      if (typeof cb === "function") pending.push(cb({ action: "sweep", breakdown: plan && plan.breakdown ? plan.breakdown : [], amount: this.remaining }));
    };
    const settle = async () => { while (pending.length) await pending.shift(); };
    const enterPaycheck = async (p, submit) => {
      let opened = null;
      const realOpen = H.PaycheckModal.prototype.open;
      H.PaycheckModal.prototype.open = function () { opened = this; };
      try { await p.promptEnterPaycheck(); } finally { H.PaycheckModal.prototype.open = realOpen; }
      await opened.onSubmit(submit);
      await settle();
    };
    const M31 = { cadence: "monthly", anchor_date: "2026-01-31" };
    const pay = (id, date) => ({ id, date, amount: 1600, account_id: "Checking", resolved_category: "Paycheck", merchant_raw: "ACME PAYROLL" });
    // What the old code left on Feb 28's payday: "Mar 31 minus a month" = Mar 3.
    const oldVault = () => ({
      [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
      [F.activePeriod]: { inputs: { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, periodStartStr: "2026-03-03", nextPaydayStr: "2026-03-31",
        bufferAllocation: { amount: 300, mode: "manual", manualBuffer: 300, capturedAt: "2026-02-28", capturedFor: "2026-03-03", detail: [], daysLeft: 28 } }, savedAt: "2026-03-03" },
      [F.savingsGoals]: [{ id: "g1", name: "Emergency", target_amount: 5000, saved_amount: 0 }],
      [F.paycheckHistory]: [{ date: "2026-03-03", amount: 1600, alreadyDeposited: true, nextPaydayStr: "2026-03-31" }],
      [F.transactions]: []
    });
    try {
      // Loading alone puts the start right, before any recalculation.
      pin("2026-03-10");
      let app = makeApp(oldVault());
      let p = makePlugin(app, M31);
      await p.loadActivePeriod();
      check("loading the period puts its saved start right", p.lastPaycheckInputs.periodStartStr, "2026-02-28");

      // Enter Paycheck from the command palette, before the dashboard has run:
      // the running period isn't mistaken for a closed one.
      await enterPaycheck(p, { paycheckAmount: 1650, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-03-31" });
      check("re-entering this period's paycheck offers no sweep", offers.length, 0);
      // Records are never moved to follow a corrected start (moving them is how
      // paychecks got lost). The cost is a second line here, which loses nothing.
      check("and keeps both entries on record", read(app, F.paycheckHistory).map((h) => [h.date, h.amount]), [["2026-03-03", 1600], ["2026-02-28", 1650]]);

      // The period ends on Mar 31: one sweep, for the whole period.
      pin("2026-03-31");
      p = makePlugin(app, M31);
      await p.loadActivePeriod();
      await p.recalculate();
      await settle();
      check("when it ends, its allowance is offered once", offers, ["2026-02-28→2026-03-31 $300"]);
      check("and the goal gets it once", read(app, F.savingsGoals)[0].saved_amount, 300);

      // A schedule changed in Settings mid-period moves the start at the next
      // recalculation, with no reload.
      pin("2026-04-10");
      app = makeApp({
        [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
        [F.activePeriod]: { inputs: { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, periodStartStr: "2026-04-03", nextPaydayStr: "2026-04-17" }, savedAt: "2026-04-03" },
        [F.transactions]: []
      });
      p = makePlugin(app, { cadence: "biweekly", anchor_date: "2026-04-03" });
      await p.loadActivePeriod();
      p.settings.paySchedule = { cadence: "semimonthly", anchor_date: "2026-04-01", days: [1, 15] };
      await p.recalculate();
      check("a schedule changed mid-period leaves the running period as entered", p.lastPaycheckInputs.periodStartStr, "2026-04-03");
      p.settings.paySchedule = { cadence: "weekly", anchor_date: "2026-04-03" };
      await p.recalculate();
      check("whatever the new schedule (the change starts with the next paycheck)", p.lastPaycheckInputs.periodStartStr, "2026-04-03");

      // But a start entered before any schedule existed (the entry date) is put
      // right when one is set, at the next recalculation.
      pin("2026-04-08");
      app = makeApp({ [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }], [F.transactions]: [] });
      p = makePlugin(app, null);
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-04-17" });
      p.settings.paySchedule = { cadence: "biweekly", anchor_date: "2026-04-03" };
      await p.recalculate();
      check("an entry-date start is put right when a schedule is set", p.lastPaycheckInputs.periodStartStr, "2026-04-03");

      // A schedule set in Settings mid-period (no recalculation follows), then
      // the paycheck entered again: still the same period, not a closed one.
      offers.length = 0;
      pin("2026-04-08");
      app = makeApp({
        [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
        [F.savingsGoals]: [{ id: "g1", name: "Emergency", target_amount: 5000, saved_amount: 0 }],
        [F.transactions]: []
      });
      p = makePlugin(app, null);
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-04-17" });
      const BI = { cadence: "biweekly", anchor_date: "2026-04-03" };
      p.settings.paySchedule = BI;
      await enterPaycheck(p, { paycheckAmount: 1650, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-04-17" });
      check("a schedule set mid-session, then the paycheck entered again: no sweep", offers, []);
      check("and both entries stay on record", read(app, F.paycheckHistory).map((h) => [h.date, h.amount]), [["2026-04-08", 1600], ["2026-04-03", 1650]]);
      pin("2026-04-17");
      p = makePlugin(app, BI);
      await p.loadActivePeriod();
      await p.recalculate();
      await settle();
      check("when it ends, its allowance is offered once", offers, ["2026-04-03→2026-04-17 $300"]);

      // No schedule in Settings, one detected from Paycheck deposits: loading
      // still puts a stale start right, and moves its history line with it.
      pin("2026-04-08");
      app = makeApp({
        [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
        [F.activePeriod]: { inputs: { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, periodStartStr: "2026-04-05", nextPaydayStr: "2026-04-17" }, savedAt: "2026-04-05" },
        [F.paycheckHistory]: [{ date: "2026-04-05", amount: 1600, alreadyDeposited: true, nextPaydayStr: "2026-04-17" }],
        [F.transactions]: [pay("p1", "2026-03-06"), pay("p2", "2026-03-20"), pay("p3", "2026-04-03")]
      });
      p = makePlugin(app, null);
      await p.loadActivePeriod();
      check("a detected schedule: the start is put right on load", p.lastPaycheckInputs.periodStartStr, "2026-04-03");
      // A detected schedule is a guess that can shift as deposits arrive; a line
      // moved on a wrong guess can be replaced by the next paycheck's.
      check("but no history line is moved on a detected schedule's say-so", read(app, F.paycheckHistory).map((h) => h.date), ["2026-04-05"]);

      // A start that isn't a payday (entered before any schedule was set, so the
      // entry date) still keeps the ending period on payday and the day after.
      offers.length = 0;
      pin("2026-04-08");
      app = makeApp({
        [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
        [F.savingsGoals]: [{ id: "g1", name: "Emergency", target_amount: 5000, saved_amount: 0 }],
        [F.transactions]: []
      });
      p = makePlugin(app, null);
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-04-17" });
      pin("2026-04-17");
      p.settings.paySchedule = BI;
      await p.recalculate();
      check("an entry-date start, schedule set on payday: the ending period stays", p.lastPaycheckInputs.periodStartStr, "2026-04-08");
      pin("2026-04-18");
      await p.recalculate();
      check("and the day after", p.lastPaycheckInputs.periodStartStr, "2026-04-08");
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 3600, alreadyDeposited: true, nextPaydayStr: "2026-05-01" });
      check("then Enter Paycheck offers its leftover", offers, ["2026-04-08→2026-04-17 $300"]);

      // A skipped check typed on Apr 24 (next payday May 22), then paid on
      // May 8 after all: two paychecks, and the first stretch's leftover offered.
      offers.length = 0;
      const BI24 = { cadence: "biweekly", anchor_date: "2026-04-24" };
      pin("2026-04-24");
      app = makeApp({
        [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
        [F.savingsGoals]: [{ id: "g1", name: "Emergency", target_amount: 5000, saved_amount: 0 }],
        [F.transactions]: []
      });
      p = makePlugin(app, BI24);
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-05-22" });
      pin("2026-05-08");
      await p.recalculate();
      check("a skipped check typed: May 8 doesn't split the period", p.lastPaycheckInputs.periodStartStr, "2026-04-24");
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 3600, alreadyDeposited: true, nextPaydayStr: "2026-05-22" });
      check("paid on May 8 after all: both paychecks on record", read(app, F.paycheckHistory).map((h) => [h.date, h.amount]), [["2026-04-24", 1600], ["2026-05-08", 1600]]);
      // Labelled with the period's own recorded end, as a closing period always is.
      check("and the period it closed is offered", offers, ["2026-04-24→2026-05-22 $300"]);

      // Enter Paycheck doesn't let a detected schedule (a guess) fold a period
      // you entered into the running one: its leftover is still offered.
      offers.length = 0;
      pin("2026-03-27");
      app = makeApp({
        [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
        [F.savingsGoals]: [{ id: "g1", name: "Emergency", target_amount: 5000, saved_amount: 0 }],
        [F.transactions]: []
      });
      p = makePlugin(app, null);
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-04-10" });
      app._store[F.transactions] = JSON.stringify([pay("d1", "2026-03-06"), pay("d2", "2026-03-20"), pay("d3", "2026-04-03")]);
      pin("2026-04-05");
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 3600, alreadyDeposited: true, nextPaydayStr: "2026-04-17" });
      check("a detected schedule doesn't fold your Mar 27 period into the running one", offers, ["2026-03-27→2026-04-10 $300"]);
      check("and both paychecks stay on record", read(app, F.paycheckHistory).map((h) => h.date), ["2026-03-27", "2026-04-03"]);

      // Changing the schedule in Settings never loses a paycheck or a leftover.
      // Weekly to every two weeks mid-period, then a recalculation:
      pin("2026-04-10");
      app = makeApp({
        [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
        [F.savingsGoals]: [{ id: "g1", name: "Emergency", target_amount: 5000, saved_amount: 0 }],
        [F.transactions]: []
      });
      p = makePlugin(app, { cadence: "weekly", anchor_date: "2026-04-03" });
      app._store[F.paycheckHistory] = JSON.stringify([{ date: "2026-04-03", amount: 800, alreadyDeposited: true, nextPaydayStr: "2026-04-10" }]);
      await enterPaycheck(p, { paycheckAmount: 810, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-04-17" });
      pin("2026-04-12");
      p.settings.paySchedule = { cadence: "biweekly", anchor_date: "2026-04-03" };
      await p.recalculate();
      check("weekly to every two weeks: the running period and both paychecks stay", [p.lastPaycheckInputs.periodStartStr, read(app, F.paycheckHistory).map((h) => [h.date, h.amount])], ["2026-04-10", [["2026-04-03", 800], ["2026-04-10", 810]]]);

      // Every two weeks to the 15th and last day, then the next paycheck:
      // the period that closes is offered, and its paycheck stays.
      offers.length = 0;
      pin("2026-04-03");
      app = makeApp({
        [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
        [F.savingsGoals]: [{ id: "g1", name: "Emergency", target_amount: 5000, saved_amount: 0 }],
        [F.transactions]: []
      });
      p = makePlugin(app, { cadence: "biweekly", anchor_date: "2026-04-03" });
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-04-17" });
      pin("2026-04-14");
      p.settings.paySchedule = { cadence: "semimonthly", anchor_date: "2026-01-15", days: [15, 31] };
      pin("2026-04-15");
      await enterPaycheck(p, { paycheckAmount: 2000, checkingBalance: 3600, alreadyDeposited: true, nextPaydayStr: "2026-04-30" });
      check("after a schedule change, the closing period's leftover is offered", offers, ["2026-04-03→2026-04-17 $300"]);
      check("and both paychecks stay on record", read(app, F.paycheckHistory).map((h) => [h.date, h.amount]), [["2026-04-03", 1600], ["2026-04-15", 2000]]);

      // A period that has already ended isn't folded into the new one, even
      // when the schedule changed just before the next paycheck.
      offers.length = 0;
      pin("2026-04-10");
      app = makeApp({
        [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
        [F.savingsGoals]: [{ id: "g1", name: "Emergency", target_amount: 5000, saved_amount: 0 }],
        [F.transactions]: []
      });
      p = makePlugin(app, { cadence: "semimonthly", anchor_date: "2026-01-10", days: [10, 25] });
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-04-25" });
      pin("2026-04-27");
      p.settings.paySchedule = { cadence: "biweekly", anchor_date: "2026-04-24" };
      pin("2026-04-28");
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 3600, alreadyDeposited: true, nextPaydayStr: "2026-05-08" });
      check("an ended period still closes, with its leftover offered", offers, ["2026-04-10→2026-04-25 $300"]);
      check("and its paycheck stays", read(app, F.paycheckHistory).map((h) => h.date), ["2026-04-10", "2026-04-24"]);

      // A period that lapses after a change of schedule rolls into one that
      // starts where it ended, not back where the new schedule's period began.
      offers.length = 0;
      pin("2026-05-22");
      app = makeApp({
        [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
        [F.savingsGoals]: [{ id: "g1", name: "Emergency", target_amount: 5000, saved_amount: 0 }],
        [F.transactions]: []
      });
      const SEMI = { cadence: "semimonthly", anchor_date: "2026-01-01" };
      p = makePlugin(app, { cadence: "weekly", anchor_date: "2026-01-02" });
      await enterPaycheck(p, { paycheckAmount: 800, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-05-29" });
      pin("2026-05-31");
      p = makePlugin(app, SEMI);
      await p.loadActivePeriod();
      check("after a change of schedule, the lapsed period rolls on from where it ended", [p.lastPaycheckInputs.periodStartStr, p.lastPaycheckInputs.nextPaydayStr], ["2026-05-29", "2026-06-01"]);
      await p.recalculate();
      await settle();
      pin("2026-06-02");
      p = makePlugin(app, SEMI);
      await p.loadActivePeriod();
      await p.recalculate();
      await settle();
      check("so the two periods' leftovers don't cover the same days", offers, ["2026-05-22→2026-05-29 $300", "2026-05-29→2026-06-01 $300"]);

      // A paycheck that landed early (entered Apr 16 for Apr 17, next payday
      // May 1), then a schedule saved: the new period isn't dragged back over
      // the one that just closed.
      pin("2026-04-16");
      app = makeApp({ [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }], [F.transactions]: [] });
      p = makePlugin(app, null);
      await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-05-01" });
      p.settings.paySchedule = { cadence: "biweekly", anchor_date: "2026-04-03" };
      await p.recalculate();
      check("an early paycheck's period isn't moved back when a schedule is saved", p.lastPaycheckInputs.periodStartStr, "2026-04-16");
      pin("2026-04-17");
      await p.recalculate();
      check("on the payday it moves to the payday itself, never back over the period that closed", p.lastPaycheckInputs.periodStartStr, "2026-04-17");

      // Open overnight into payday, then a sync or an edit recalculates: the
      // ending period keeps its start and allowance, and Enter Paycheck then
      // offers its sweep. (Every schedule did lose it this way.)
      for (const [label, sched, start, payday, next] of [
        ["biweekly", { cadence: "biweekly", anchor_date: "2026-04-03" }, "2026-04-03", "2026-04-17", "2026-05-01"],
        ["paid on the 31st", M31, "2026-03-31", "2026-04-30", "2026-05-31"]
      ]) {
        offers.length = 0;
        pin(H.addDays(payday, -1));
        app = makeApp({
          [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
          [F.activePeriod]: { inputs: { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, periodStartStr: start, nextPaydayStr: payday }, savedAt: start },
          [F.savingsGoals]: [{ id: "g1", name: "Emergency", target_amount: 5000, saved_amount: 0 }],
          [F.transactions]: []
        });
        p = makePlugin(app, sched);
        await p.loadActivePeriod();
        await p.recalculate();
        pin(payday);
        await p.recalculate();
        check(`${label}: a recalculation on payday keeps the ending period and its allowance`, [p.lastPaycheckInputs.periodStartStr, p.lastResult && p.lastResult.effectiveBuffer], [start, 300]);
        pin(H.addDays(payday, 1));
        await p.recalculate();
        check(`${label}: and so does one the day after, still in the same session`, p.lastPaycheckInputs.periodStartStr, start);
        await enterPaycheck(p, { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: next });
        check(`${label}: and Enter Paycheck then offers its sweep`, offers, [`${start}→${payday} $300`]);
      }
    } finally {
      global.Date = RealDate;
      H.BufferSweepModal.prototype.open = realSweepOpen;
    }
  }

  // =========================================================================
  console.log("\n12. The same in time zones far from here");
  {
    // A date taken as UTC instead of local passes in New York but not east of
    // UTC, so section 8's sweep runs again under other clocks.
    const { spawnSync } = require("child_process");
    const script = `
      const H = require(${JSON.stringify(require("path").join(__dirname, "harness.js"))});
      let bad = 0, n = 0;
      for (let day = 28; day <= 31; day++) {
        const sched = { cadence: "monthly", anchor_date: "2026-01-" + day };
        for (let d = "2027-12-01"; d <= "2028-04-01"; d = H.addDays(d, 1)) {
          n++;
          const s0 = H.currentPeriodStart(sched, d), next = H.nextPaydayFrom(sched, d);
          const [y, m, dd] = s0.split("-").map(Number);
          if (!(s0 <= d) || dd !== Math.min(day, new Date(y, m, 0).getDate()) || H.nextPaydayFrom(sched, s0) !== next) bad++;
        }
      }
      process.stdout.write(JSON.stringify([n, bad]));`;
    for (const tz of ["Pacific/Chatham", "Australia/Sydney", "America/Sao_Paulo"]) {
      const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", env: Object.assign({}, process.env, { TZ: tz }) });
      const [n, bad] = r.status === 0 ? JSON.parse(r.stdout) : [0, -1];
      check(`${tz}: every period start right (${n} checked)`, [n > 0, bad], [true, 0]);
    }
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
