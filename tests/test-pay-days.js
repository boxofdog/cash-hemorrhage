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
      // History lines are never moved to follow a corrected start (doing that was
      // tried, and lost real paychecks); the cost here is a second line.
      check("and both entries stay on record", read(app, F.paycheckHistory).map((h) => [h.date, h.amount]), [["2026-03-03", 1600], ["2026-02-28", 1650]]);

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
      check("a schedule changed mid-period moves the start at the next recalculation", p.lastPaycheckInputs.periodStartStr, "2026-04-01");
      p.settings.paySchedule = { cadence: "weekly", anchor_date: "2026-04-03" };
      await p.recalculate();
      check("to today's payday on the new schedule", p.lastPaycheckInputs.periodStartStr, "2026-04-10");

      // No schedule in Settings, one detected from Paycheck deposits: loading
      // puts a stale start right too.
      pin("2026-04-08");
      const pay = (id, date) => ({ id, date, amount: 1600, account_id: "Checking", resolved_category: "Paycheck", merchant_raw: "ACME PAYROLL" });
      app = makeApp({
        [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
        [F.activePeriod]: { inputs: { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, periodStartStr: "2026-04-05", nextPaydayStr: "2026-04-17" }, savedAt: "2026-04-05" },
        [F.transactions]: [pay("p1", "2026-03-06"), pay("p2", "2026-03-20"), pay("p3", "2026-04-03")]
      });
      p = makePlugin(app, null);
      await p.loadActivePeriod();
      check("a detected schedule: the start is put right on load", p.lastPaycheckInputs.periodStartStr, "2026-04-03");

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

  // =========================================================================
  console.log("\n13. A paycheck that comes early: reset the schedule, or keep the pay periods");
  {
    // Paid every 2 weeks on Mondays: Nov 30, Dec 14, Dec 28, Jan 11. Dec 11 is the Friday before.
    const B = { cadence: "biweekly", anchor_date: "2026-11-30" };
    const running = { paycheckAmount: 1600, periodStartStr: "2026-11-30", nextPaydayStr: "2026-12-14", enteredOn: "2026-11-30" };
    const movedB = (to) => Object.assign({}, B, { moved: { "2026-12-14": to } });
    const ask = (o) => H.irregularPaycheck(Object.assign({ schedule: B, running, todayStr: "2026-12-11" }, o));
    const shape = (q) => q && [q.payDate, q.upcoming, q.reset.paydays, q.keep.paydays];
    const fri = ask({});
    check("paid the Friday before a Monday payday: asked, with the next two paydays each way",
      shape(fri), ["2026-12-11", "2026-12-14", ["2026-12-25", "2027-01-08"], ["2026-12-28", "2027-01-11"]]);
    check("reset counts every 2 weeks from that day; keep records the Dec 14 payday as paid Dec 11", [fri.reset.schedule, fri.keep.schedule],
      [{ cadence: "biweekly", anchor_date: "2026-12-11" }, movedB("2026-12-11")]);
    check("the deposit picked says when it came", shape(ask({ deposit: { date: "2026-12-10" } })),
      ["2026-12-10", "2026-12-14", ["2026-12-24", "2027-01-07"], ["2026-12-28", "2027-01-11"]]);
    check("a deposit dated after today counts as today", ask({ deposit: { date: "2026-12-12" } }).payDate, "2026-12-11");
    check("picking this period's own deposit: its paycheck again, not asked", ask({ deposit: { date: "2026-11-30" } }), null);
    check("nearer the period's start: its paycheck again, not asked", ask({ todayStr: "2026-12-03" }), null);
    check("halfway is still this period's", ask({ todayStr: "2026-12-07" }), null);
    check("past halfway, asked", ask({ todayStr: "2026-12-08" }).payDate, "2026-12-08");
    check("on payday the period has ended: not asked", ask({ todayStr: "2026-12-14" }), null);
    check("nor after it", ask({ todayStr: "2026-12-16" }), null);
    check("an early deposit entered after payday: the period has ended, not asked", ask({ todayStr: "2026-12-15", deposit: { date: "2026-12-11" } }), null);
    check("a deposit from before the period: not asked", ask({ deposit: { date: "2026-11-27" } }), null);
    check("a period that rolled on without its paycheck: this is its paycheck, not asked",
      ask({ running: Object.assign({}, running, { autoRolled: true, paycheckAmount: 0 }) }), null);
    // A newer balance (every sync) clears the roll mark; no paycheck was entered all the same.
    check("nor once a balance update has cleared its roll mark", ask({ running: { periodStartStr: "2026-11-30", nextPaydayStr: "2026-12-14", paycheckAmount: 0, autoRolled: false } }), null);
    check("unless the deposit picked came late in it", shape(ask({ running: Object.assign({}, running, { autoRolled: true }), deposit: { date: "2026-12-11" } }))[0], "2026-12-11");
    check("paid on a payday, past halfway through a longer period you typed: not asked",
      ask({ running: Object.assign({}, running, { nextPaydayStr: "2026-12-24" }), todayStr: "2026-12-14" }), null);
    check("no schedule, or no period running: not asked", [ask({ schedule: null }), ask({ running: null })], [null, null]);
    const found = ask({ schedule: Object.assign({}, B, { inferred: true }) });
    check("a schedule found from your paychecks is kept as a saved one", found.keep.schedule, movedB("2026-12-11"));
    const old = ask({ schedule: Object.assign({}, B, { moved: { "2025-06-09": "2025-06-06", "2026-11-16": "2026-11-13" } }) });
    check("keeping adds to the moves already recorded, and drops those over a year old", old.keep.schedule.moved, { "2026-11-16": "2026-11-13", "2026-12-14": "2026-12-11" });

    const W = { cadence: "weekly", anchor_date: "2026-12-04" };
    check("weekly, paid Thursday for Friday", shape(H.irregularPaycheck({ schedule: W, running: { periodStartStr: "2026-12-04", nextPaydayStr: "2026-12-11", enteredOn: "2026-12-04" }, todayStr: "2026-12-10" })),
      ["2026-12-10", "2026-12-11", ["2026-12-17", "2026-12-24"], ["2026-12-18", "2026-12-25"]]);
    // Aug 15, 2026 is a Saturday.
    const S115 = { cadence: "semimonthly", anchor_date: "2026-01-01", days: [1, 15] };
    const semi = H.irregularPaycheck({ schedule: S115, running: { periodStartStr: "2026-08-01", nextPaydayStr: "2026-08-15", enteredOn: "2026-08-01" }, todayStr: "2026-08-14" });
    check("twice a month, paid the 14th for the 15th: reset moves that payday only", [semi.reset.schedule.days, semi.reset.paydays, semi.keep.paydays],
      [[1, 14], ["2026-09-01", "2026-09-14"], ["2026-09-01", "2026-09-15"]]);
    const S1531 = { cadence: "semimonthly", anchor_date: "2026-01-01", days: [15, 31] };
    const semiEnd = H.irregularPaycheck({ schedule: S1531, running: { periodStartStr: "2026-11-15", nextPaydayStr: "2026-11-30", enteredOn: "2026-11-15" }, todayStr: "2026-11-27" });
    check("paid the 27th for the 31st held to Nov 30: it's the 31st that moves", [semiEnd.reset.schedule.days, semiEnd.reset.paydays, semiEnd.keep.paydays],
      [[15, 27], ["2026-12-15", "2026-12-27"], ["2026-12-15", "2026-12-31"]]);
    const semiNext = H.irregularPaycheck({ schedule: S115, running: { periodStartStr: "2026-12-15", nextPaydayStr: "2027-01-01", enteredOn: "2026-12-15" }, todayStr: "2026-12-31" });
    check("paid Dec 31 for Jan 1: the 1st moves to the 31st", [semiNext.reset.schedule.days, semiNext.reset.paydays], [[15, 31], ["2027-01-15", "2027-01-31"]]);
    // Jan 31, 2027 is a Sunday.
    const M31 = { cadence: "monthly", anchor_date: "2026-01-31" };
    const mon = H.irregularPaycheck({ schedule: M31, running: { periodStartStr: "2026-12-31", nextPaydayStr: "2027-01-31", enteredOn: "2026-12-31" }, todayStr: "2027-01-29" });
    check("monthly on the 31st, paid the 29th: both next paydays are Feb 28, the one after shows the difference",
      [mon.reset.schedule, mon.reset.paydays, mon.keep.paydays], [{ cadence: "monthly", anchor_date: "2027-01-29" }, ["2027-02-28", "2027-03-29"], ["2027-02-28", "2027-03-31"]]);

    // Every schedule, every day for two years: whenever it asks, reset makes
    // that day a payday, and keep ends the period on the schedule's payday after
    // the one it beat.
    let asked = 0, bad = [];
    for (const sched of [B, W, S115, S1531, M31, { cadence: "monthly", anchor_date: "2026-01-29" }, { cadence: "semimonthly", anchor_date: "2026-01-01", days: [10, 25] }]) {
      for (let d = "2026-01-01"; d <= "2027-12-31"; d = H.addDays(d, 1)) {
        const r = { periodStartStr: H.currentPeriodStart(sched, d), nextPaydayStr: H.nextPaydayFrom(sched, d), enteredOn: H.currentPeriodStart(sched, d) };
        const q = H.irregularPaycheck({ schedule: sched, running: r, todayStr: d });
        const second = H.daysBetween(r.periodStartStr, d) > H.daysBetween(d, r.nextPaydayStr);
        if (!!q !== (second && r.periodStartStr !== d)) { bad.push(`${sched.cadence} ${d} asked=${!!q}`); continue; }
        if (!q) continue;
        asked++;
        const up = H.nextPaydayFrom(sched, d);
        if (H.currentPeriodStart(q.reset.schedule, d) !== d || H.nextPaydayFrom(q.reset.schedule, d) !== q.reset.paydays[0] ||
          H.currentPeriodStart(q.keep.schedule, d) !== d || H.nextPaydayFrom(q.keep.schedule, d) !== q.keep.paydays[0] ||
          H.currentPeriodStart(q.keep.schedule, H.addDays(q.keep.paydays[0], -1)) !== d ||
          q.upcoming !== r.nextPaydayStr || q.keep.paydays[0] !== H.nextPaydayFrom(sched, up) || q.keep.paydays[0] <= up ||
          !(q.reset.paydays[1] > q.reset.paydays[0]) || !(q.keep.paydays[1] > q.keep.paydays[0])) bad.push(`${sched.cadence} ${d}`);
      }
    }
    check(`every schedule over two years: asked only past halfway, and both answers line up (${asked} asked)`, [asked > 500, bad.slice(0, 3)], [true, []]);

    // A payday paid early, with the schedule kept, is on the day it was paid.
    const K = movedB("2026-12-10");
    check("kept: the next payday after Dec 9 is Dec 10, and after Dec 10 it's Dec 28", [H.nextPaydayFrom(K, "2026-12-09"), H.nextPaydayFrom(K, "2026-12-10"), H.nextPaydayFrom(K, "2026-12-14")], ["2026-12-10", "2026-12-28", "2026-12-28"]);
    check("kept: the period from Dec 10 holds through Dec 27, Dec 14 included", [H.currentPeriodStart(K, "2026-12-09"), H.currentPeriodStart(K, "2026-12-10"), H.currentPeriodStart(K, "2026-12-14"), H.currentPeriodStart(K, "2026-12-27"), H.currentPeriodStart(K, "2026-12-28")],
      ["2026-11-30", "2026-12-10", "2026-12-10", "2026-12-10", "2026-12-28"]);
    check("kept: paychecks before Dec 30 from Dec 10 are just Dec 28's", H.paydaysBetween(K, "2026-12-10", "2026-12-30"), ["2026-12-28"]);
    check("a move from a day that isn't a payday, or to one that isn't a date, does nothing", [
      H.movedPaydays(Object.assign({}, B, { moved: { "2026-12-13": "2026-12-10" } })),
      H.movedPaydays(Object.assign({}, B, { moved: { "2026-12-14": "2026-12-1" } }))
    ], [null, null]);
    check("a move that isn't onto a payday, out of order, or later than the payday does nothing", [
      H.movedPaydays(Object.assign({}, B, { moved: { "2026-12-15": "2026-12-10" } })),
      H.movedPaydays(Object.assign({}, B, { moved: { "2026-12-14": "2026-11-30" } })),
      H.movedPaydays(Object.assign({}, B, { moved: { "2026-12-14": "2026-12-16" } })),
      H.movedPaydays(Object.assign({}, B, { moved: { "2026-12-14": "Dec 10" } })),
      H.nextPaydayFrom(Object.assign({}, B, { moved: { "2026-12-14": "2026-11-30" } }), "2026-12-01")
    ], [null, null, null, null, "2026-12-14"]);
    // Two paydays three days apart (15th and 18th): Jan 15 was paid Jan 3,
    // kept; then Jan 18's pay comes Jan 11, after Jan 3 though before Jan 15.
    const S1518 = { cadence: "semimonthly", anchor_date: "2026-01-01", days: [15, 18], moved: { "2027-01-15": "2027-01-03" } };
    const chain = H.irregularPaycheck({ schedule: S1518, running: { periodStartStr: "2027-01-03", nextPaydayStr: "2027-01-18", enteredOn: "2027-01-03" }, todayStr: "2027-01-11" });
    check("a payday paid early after one already paid early: asked, and kept, both moves hold",
      chain && [chain.keep.schedule.moved, chain.keep.paydays], [{ "2027-01-15": "2027-01-03", "2027-01-18": "2027-01-11" }, ["2027-02-15", "2027-02-18"]]);
    const both = Object.assign({}, S1518, { moved: { "2027-01-18": "2027-01-11", "2027-01-15": "2027-01-03" } });
    check("in whatever order they were saved", [H.paydaysBetween(both, "2027-01-01", "2027-02-20"), H.currentPeriodStart(both, "2027-01-12"), H.currentPeriodStart(both, "2027-01-10")],
      [["2027-01-03", "2027-01-11", "2027-02-15", "2027-02-18"], "2027-01-11", "2027-01-03"]);
    // Paid the 1st for the 11th, the 1st itself paid early: no reset can make
    // both days the 1st, so it asks with keeping only.
    const S111 = { cadence: "semimonthly", anchor_date: "2026-06-11", days: [1, 11], moved: { "2026-08-11": "2026-07-31", "2026-09-01": "2026-08-19" } };
    const onlyKeep = H.irregularPaycheck({ schedule: S111, running: { periodStartStr: "2026-08-19", nextPaydayStr: "2026-09-11", enteredOn: "2026-08-19" }, todayStr: "2026-09-01" });
    check("paid on the other payday's day of the month: asked, with keeping only", onlyKeep && [onlyKeep.reset, onlyKeep.keep.paydays], [null, ["2026-10-01", "2026-10-11"]]);
    {
      SettingStub.buttons = [];
      const m = new H.IrregularPaycheckModal({}, onlyKeep, () => {});
      m.contentEl = el();
      m.onOpen();
      check("and the question shows just that answer", SettingStub.buttons.map((b) => b.label), ["Keep pay periods"]);
    }
    const shared = { "2026-12-14": "2026-12-10" };
    check("a move is checked against the schedule it's on now, even the same move object", [
      H.movedPaydays(Object.assign({}, B, { moved: shared })),
      H.movedPaydays({ cadence: "weekly", anchor_date: "2026-12-04", moved: shared })
    ], [shared, null]);
    // Changed since to paydays on the 12th and 14th: Dec 12 now falls between.
    check("a move the schedule has since outgrown does nothing", H.movedPaydays({ cadence: "semimonthly", anchor_date: "2026-01-01", days: [12, 14], moved: { "2026-12-14": "2026-12-10" } }), null);
    check("one it still fits keeps working", H.movedPaydays({ cadence: "weekly", anchor_date: "2026-12-07", moved: { "2026-12-14": "2026-12-10" } }), { "2026-12-14": "2026-12-10" });

    // A kept monthly period can run past 35 days: Enter Paycheck takes the
    // schedule's own payday that far out, but not a typed one.
    check("a payday 38 days out is refused, unless it's allowed 62", [!!H.validateNextPayday("2027-02-28", "2027-01-21"), H.validateNextPayday("2027-02-28", "2027-01-21", 62), !!H.validateNextPayday("2027-03-25", "2027-01-21", 62)], [true, null, true]);
    {
      const RealDateV = Date;
      const nowV = new RealDateV("2027-01-21T12:00:00").getTime();
      global.Date = class extends RealDateV {
        constructor(...a) { if (a.length === 0) super(nowV); else super(...a); }
        static now() { return nowV; }
      };
      try {
        const open = (typed) => {
          const sent = [];
          SettingStub.buttons = []; SettingStub.texts = [];
          const m = new H.PaycheckModal({}, (v) => sent.push(v.nextPaydayStr), { scheduledNextPayday: "2027-02-28", checkingBalance: 100, scheduleLabel: "monthly" });
          m.contentEl = el();
          m.close = () => {};
          m.onOpen();
          if (typed) SettingStub.lastChange(typed);
          SettingStub.buttons.find((b) => b.label === "Calculate").cb();
          return sent;
        };
        check("Enter Paycheck takes the schedule's payday 38 days out", open(null), ["2027-02-28"]);
        check("but a payday typed 39 days out is still taken for a typo", open("2027-03-01"), []);
      } finally {
        global.Date = RealDateV;
      }
    }

    // The question itself.
    const RealDateQ = Date;
    global.Date = class extends RealDateQ {
      constructor(...a) { if (a.length === 0) super(new RealDateQ("2026-12-11T12:00:00").getTime()); else super(...a); }
      static now() { return new RealDateQ("2026-12-11T12:00:00").getTime(); }
    };
    try {
      const picked = [];
      SettingStub.buttons.length = 0;
      const m = new H.IrregularPaycheckModal({}, fri, (c) => picked.push(c));
      m.contentEl = el();
      m.close = () => picked.push("closed");
      m.onOpen();
      const text = allText(m.contentEl);
      check("the question names the day and the payday it beat", /Irregular paycheck/.test(text) && /Paid Dec 11, before your Dec 14 payday\./.test(text), true);
      check("each answer shows its next two paydays", [/Next paydays Dec 25 and Jan 8, 2027/.test(text), /Next paydays Dec 28 and Jan 11, 2027/.test(text)], [true, true]);
      const buttons = SettingStub.buttons.slice(-2);
      check("two buttons: reset, then keep", buttons.map((b) => b.label), ["Reset schedule", "Keep pay periods"]);
      buttons[1].cb();
      check("choosing one closes it and answers once", picked, ["closed", "keep"]);
    } finally {
      global.Date = RealDateQ;
    }

    // Through the plugin.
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
    const makePlugin = (app, paySchedule) => {
      const p = Object.create(H.__PluginClass.prototype);
      Object.assign(p, { app, manifest: { id: "budget-tracker" }, syncing: false, openSettings() {}, activateView: async () => {},
        settings: Object.assign({}, H.DEFAULT_SETTINGS, { paySchedule, bufferMode: "manual", manualBuffer: 300 }) });
      return p;
    };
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
    // Enter Paycheck; `answer` is what to say if it asks (null: close it).
    const questions = [];
    const realAskOpen = H.IrregularPaycheckModal.prototype.open;
    const enterPaycheck = async (p, submit, answer) => {
      let opened = null;
      const realOpen = H.PaycheckModal.prototype.open;
      H.PaycheckModal.prototype.open = function () { opened = this; };
      H.IrregularPaycheckModal.prototype.open = function () {
        questions.push(this.choices);
        if (answer) pending.push(this.onChoose(answer));
      };
      try { await p.promptEnterPaycheck(); } finally { H.PaycheckModal.prototype.open = realOpen; }
      await opened.onSubmit(submit);
      await settle();
      return opened;
    };
    const spend = (id, date, amount) => ({ id, date, amount: -amount, account_id: "Checking", resolved_category: "Dining", merchant_raw: "CAFE" });
    const early = { id: "dep", date: "2026-12-10", amount: 1700, account_id: "Checking", resolved_category: "Uncategorized", merchant_raw: "ACME PAYROLL" };
    const vault = (extra = {}) => Object.assign({
      [F.accounts]: [{ id: "Checking", type: "checking", current_balance: 2000 }],
      [F.activePeriod]: { inputs: { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, periodStartStr: "2026-11-30", nextPaydayStr: "2026-12-14",
        bufferAllocation: { amount: 300, mode: "manual", manualBuffer: 300, capturedAt: "2026-11-30", capturedFor: "2026-11-30", detail: [], daysLeft: 14 } }, savedAt: "2026-11-30" },
      [F.savingsGoals]: [{ id: "g1", name: "Emergency", target_amount: 5000, saved_amount: 0 }],
      [F.paycheckHistory]: [{ date: "2026-11-30", amount: 1600, alreadyDeposited: true, nextPaydayStr: "2026-12-14" }],
      [F.transactions]: [spend("s1", "2026-12-05", 100), spend("s2", "2026-12-10", 50), early]
    }, extra);
    const entry = { paycheckAmount: 1700, checkingBalance: 2000, alreadyDeposited: true, nextPaydayStr: "2026-12-14" };
    const period = (p) => [p.lastPaycheckInputs.periodStartStr, p.lastPaycheckInputs.nextPaydayStr];
    const saved = (app) => read(app, F.settings).paySchedule;
    const KEPT = Object.assign({}, B, { moved: { "2026-12-14": "2026-12-10" } });
    try {
      // Closing the question enters nothing.
      pin("2026-12-11");
      let app = makeApp(vault());
      const before = JSON.stringify(app._store);
      let p = makePlugin(app, B);
      await p.loadActivePeriod();
      await enterPaycheck(p, Object.assign({ deposit: early }, entry), null);
      check("asked once, about the deposit's day", questions.map((q) => q.payDate), ["2026-12-10"]);
      check("closed, nothing is saved, filed or offered", [JSON.stringify(app._store) === before, period(p), offers.length], [true, ["2026-11-30", "2026-12-14"], 0]);

      // Keep.
      questions.length = 0;
      await enterPaycheck(p, Object.assign({ deposit: early }, entry), "keep");
      check("keep: the new period starts the day it came and ends on the schedule's payday after", period(p), ["2026-12-10", "2026-12-28"]);
      check("keep: the schedule is as it was, with Dec 14's payday recorded as paid Dec 10", [p.settings.paySchedule, saved(app)], [KEPT, KEPT]);
      check("keep: both paychecks stay on record", read(app, F.paycheckHistory).map((h) => [h.date, h.amount, h.nextPaydayStr]),
        [["2026-11-30", 1600, "2026-12-14"], ["2026-12-10", 1700, "2026-12-28"]]);
      check("keep: the deposit is filed as Paycheck", read(app, F.transactions).find((t) => t.id === "dep").resolved_category, "Paycheck");
      check("keep: the cut-short period's leftover is offered once, up to the day the new one started",
        [offers, read(app, F.bufferSweeps).map((r) => [r.period_start, r.period_end, r.spent])],
        [["2026-11-30→2026-12-10 $200"], [["2026-11-30", "2026-12-10", 100]]]);
      offers.length = 0;
      pin("2026-12-12");
      await p.recalculate();
      check("keep: a recalculation leaves it where it is", period(p), ["2026-12-10", "2026-12-28"]);
      check("keep: goals count one paycheck before Dec 30, not the Dec 14 one already paid",
        await p.goalPaychecksMap([{ id: "t", name: "Trip", target_amount: 1000, saved_amount: 0, target_date: "2026-12-30" }], "2026-12-10", read(app, F.transactions)), { t: 1 });
      {
        let opened = null;
        const realOpen = H.PaycheckModal.prototype.open;
        H.PaycheckModal.prototype.open = function () { opened = this; };
        try { await p.promptEnterPaycheck(); } finally { H.PaycheckModal.prototype.open = realOpen; }
        check("keep: Enter Paycheck fills in its end, not the schedule's Dec 14", opened.prefill.scheduledNextPayday, "2026-12-28");
      }
      pin("2026-12-14");
      await p.recalculate();
      p = makePlugin(app, saved(app));
      await p.loadActivePeriod();
      await p.recalculate();
      check("keep: on the payday it beat, a recalculation and a reload leave it too", [period(p), offers.length], [["2026-12-10", "2026-12-28"], 0]);
      // Past halfway: its deposit is still there to pick, and picked, it isn't asked.
      pin("2026-12-21");
      const own = read(app, F.transactions).find((t) => t.id === "dep");
      const reopened = await enterPaycheck(p, Object.assign({}, entry, { paycheckAmount: 1750, nextPaydayStr: "2026-12-28", deposit: own }), "reset");
      check("keep: past halfway, its own deposit is listed, and Enter Paycheck fills in its end",
        [reopened.prefill.recentDeposits.map((t) => t.id).includes("dep"), reopened.prefill.scheduledNextPayday], [true, "2026-12-28"]);
      check("keep: entering its paycheck again with its deposit isn't asked, and corrects that period", [questions.length, period(p), offers.length], [1, ["2026-12-10", "2026-12-28"], 0]);
      check("keep: and replaces its line", read(app, F.paycheckHistory).map((h) => [h.date, h.amount]), [["2026-11-30", 1600], ["2026-12-10", 1750]]);
      pin("2026-12-28");
      p = makePlugin(app, saved(app));
      await p.loadActivePeriod();
      await p.recalculate();
      await settle();
      // The $50 spent on Dec 10 is the new period's, not the old one's: counted once.
      check("keep: on Dec 28 it rolls to the schedule, and its own leftover is offered, counting the Dec 10 spending",
        [period(p), offers], [["2026-12-28", "2027-01-11"], ["2026-12-10→2026-12-28 $250"]]);

      // Reset.
      offers.length = 0;
      questions.length = 0;
      pin("2026-12-11");
      app = makeApp(vault());
      p = makePlugin(app, B);
      await p.loadActivePeriod();
      await enterPaycheck(p, Object.assign({ deposit: early }, entry), "reset");
      const moved = { cadence: "biweekly", anchor_date: "2026-12-10" };
      check("reset: the schedule counts from the day it came, and is saved", [p.settings.paySchedule, read(app, F.settings).paySchedule], [moved, moved]);
      check("reset: the new period runs to the reset schedule's next payday", period(p), ["2026-12-10", "2026-12-24"]);
      check("reset: both paychecks stay on record", read(app, F.paycheckHistory).map((h) => h.date), ["2026-11-30", "2026-12-10"]);
      check("reset: the cut-short period's leftover is offered once", offers, ["2026-11-30→2026-12-10 $200"]);
      offers.length = 0;
      pin("2026-12-20");
      p = makePlugin(app, read(app, F.settings).paySchedule);
      await p.loadActivePeriod();
      await p.recalculate();
      check("reset: a reload and a recalculation leave it", [period(p), offers.length], [["2026-12-10", "2026-12-24"], 0]);
      pin("2026-12-24");
      p = makePlugin(app, read(app, F.settings).paySchedule);
      await p.loadActivePeriod();
      await p.recalculate();
      await settle();
      check("reset: it rolls on its own payday", [period(p), offers], [["2026-12-24", "2027-01-07"], ["2026-12-10→2026-12-24 $250"]]);

      // Paid early with the schedule only found from your paychecks: kept, it's saved.
      offers.length = 0;
      questions.length = 0;
      pin("2026-12-11");
      const pay = (id, date) => ({ id, date, amount: 1600, account_id: "Checking", resolved_category: "Paycheck", merchant_raw: "ACME PAYROLL" });
      app = makeApp(vault({ [F.transactions]: [pay("p1", "2026-11-02"), pay("p2", "2026-11-16"), pay("p3", "2026-11-30"), early] }));
      p = makePlugin(app, null);
      await p.loadActivePeriod();
      await enterPaycheck(p, Object.assign({ deposit: early }, entry), "keep");
      check("found from your paychecks and kept: saved as it was found, with the move", saved(app), KEPT);
      pin("2026-12-12");
      p = makePlugin(app, read(app, F.settings).paySchedule);
      await p.loadActivePeriod();
      await p.recalculate();
      check("and the period stays, though the early deposit is now a Paycheck", period(p), ["2026-12-10", "2026-12-28"]);

      // Not asked: this period's paycheck again, early in it.
      questions.length = 0;
      offers.length = 0;
      pin("2026-12-03");
      app = makeApp(vault({ [F.transactions]: [] }));
      p = makePlugin(app, B);
      await p.loadActivePeriod();
      await enterPaycheck(p, entry, "keep");
      check("this period's paycheck entered again, early in it: not asked, same period, no sweep",
        [questions.length, period(p), offers.length, read(app, F.paycheckHistory).length], [0, ["2026-11-30", "2026-12-14"], 0, 1]);

      // Kept, then the schedule changed in Settings to count from Dec 10: the
      // Dec 24 paycheck on the new payday starts a period of its own.
      questions.length = 0;
      offers.length = 0;
      pin("2026-12-11");
      app = makeApp(vault());
      p = makePlugin(app, B);
      await p.loadActivePeriod();
      await enterPaycheck(p, Object.assign({ deposit: early }, entry), "keep");
      offers.length = 0;
      questions.length = 0;
      p.settings.paySchedule = Object.assign({}, p.settings.paySchedule, { anchor_date: "2026-12-10" });
      pin("2026-12-18");
      await p.recalculate();
      check("kept, then the schedule changed to match: the period stays", period(p), ["2026-12-10", "2026-12-28"]);
      pin("2026-12-24");
      const dec24 = { id: "dep24", date: "2026-12-24", amount: 1650, account_id: "Checking", resolved_category: "Uncategorized", merchant_raw: "ACME PAYROLL" };
      await enterPaycheck(p, Object.assign({}, entry, { paycheckAmount: 1650, nextPaydayStr: "2027-01-07", deposit: dec24 }), "keep");
      check("and the paycheck on the new payday starts its own period, with its own line", [questions.length, period(p), read(app, F.paycheckHistory).map((h) => h.date)],
        [0, ["2026-12-24", "2027-01-07"], ["2026-11-30", "2026-12-10", "2026-12-24"]]);

      // A period that rolled on by itself, after a sync: its late paycheck isn't asked about.
      questions.length = 0;
      offers.length = 0;
      pin("2026-12-01");
      app = makeApp(vault({ [F.activePeriod]: { inputs: { paycheckAmount: 1600, checkingBalance: 2000, alreadyDeposited: true, periodStartStr: "2026-11-16", nextPaydayStr: "2026-11-30", enteredOn: "2026-11-16" }, savedAt: "2026-11-16" }, [F.transactions]: [] }));
      p = makePlugin(app, B);
      await p.loadActivePeriod();
      app._store[F.accounts] = JSON.stringify([{ id: "Checking", type: "checking", current_balance: 2100, balance_updated_at: "2026-12-08T09:00:00Z", balance_source: "simplefin" }]);
      pin("2026-12-09");
      await p.recalculate();
      await settle();
      offers.length = 0;
      await enterPaycheck(p, entry, "keep");
      check("rolled on, then synced: its paycheck entered late isn't asked about, and fills that period", [questions.length, period(p), read(app, F.paycheckHistory).map((h) => h.date)],
        [0, ["2026-11-30", "2026-12-14"], ["2026-11-30"]]);
    } finally {
      global.Date = RealDate;
      H.BufferSweepModal.prototype.open = realSweepOpen;
      H.IrregularPaycheckModal.prototype.open = realAskOpen;
    }
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
