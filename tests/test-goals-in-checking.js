// Goals kept in checking: set aside by hand inside the account the budget
// counts, held back from what you can spend, with nothing to match to a
// transfer, and a dashed red line when checking holds less than that.
global.document = { body: { classList: { contains: () => false } } };
const H = require("./harness.js");
const { el, allText, SettingStub } = H;

let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
}
const find = (n, pred, out = []) => { if (pred(n)) out.push(n); (n.children || []).forEach((c) => find(c, pred, out)); return out; };
const byCls = (n, c) => find(n, (x) => x.classes && x.classes.has(c));
const buttons = (n) => find(n, (x) => x.tag === "button");
const button = (n, label) => buttons(n).find((b) => b._text === label);
const text = (n) => allText(n).replace(/\s+/g, " ").trim();
const clone = (x) => JSON.parse(JSON.stringify(x));
const F = H.FILES;
const T = H.todayLocal();

const goal = (extra = {}) => Object.assign({ id: "g1", name: "Trip", target_amount: 1000, saved_amount: 0, contributions: [] }, extra);
const inChk = (extra = {}) => goal(Object.assign({ in_checking: true }, extra));
const CHK = { id: "Main", type: "checking", institution: "Credit Union", current_balance: 700 };
const SAV = { id: "Sav", type: "savings", institution: "Savings" };

(async () => {
// ===========================================================================
console.log("\n1. What's held back");
{
  check("a goal kept in checking holds back what it has saved", H.earmarkedSavings([inChk({ saved_amount: 300 })]), 300);
  check("whether or not its contributions are matched to anything", H.earmarkedSavings([inChk({ saved_amount: 300, contributions: [{ amount: 300, linked_tx_id: "t1" }] })]), 300);
  check("and not for a contribution too: counted once, as what it has saved", H.earmarkedSavings([inChk({ saved_amount: 300, contributions: [{ amount: 300, linked_tx_id: null }] })]), 300);
  check("below nothing is nothing", H.earmarkedSavings([inChk({ saved_amount: -50 })]), 0);
  check("a goal that isn't kept in checking is as it was: unmatched contributions only", H.earmarkedSavings([goal({ saved_amount: 500, contributions: [{ amount: 200, linked_tx_id: null }, { amount: 300, linked_tx_id: "t" }] })]), 200);
  check("a goal's saved amount alone, with no contribution, holds nothing back", H.earmarkedSavings([goal({ saved_amount: 500 })]), 0);
  check("together", H.earmarkedSavings([inChk({ saved_amount: 300 }), goal({ id: "g2", contributions: [{ amount: 200, linked_tx_id: null }] })]), 500);
  check("only goals with in_checking true are kept there", [H.isCheckingGoal(inChk()), H.isCheckingGoal(goal()), H.isCheckingGoal(goal({ in_checking: "yes" })), H.isCheckingGoal(null)], [true, false, false, false]);
  check("a capped fund or a sinking fund isn't", [H.isCheckingGoal({ kind: "capped", in_checking: true }), H.isCheckingGoal({ kind: "sinking", in_checking: true })], [false, false]);
  check("what's set aside in checking is just those goals' saved amounts", H.checkingGoalsHeld([inChk({ saved_amount: 300 }), inChk({ id: "g2", saved_amount: 200 }), goal({ id: "g3", saved_amount: 900 }), inChk({ id: "g4", saved_amount: -5 })]), 500);

  const tidy = (g) => JSON.parse(JSON.stringify(H.tidyGoalPlacement(g)));
  check("a goal is in one place: kept in checking drops any account", tidy(goal({ in_checking: true, account_id: "Sav", track_from: "2026-10-01" })), goal({ in_checking: true }));
  check("following an account drops the checking flag", tidy(goal({ in_checking: false, account_id: "Sav", track_from: "2026-10-01" })), goal({ account_id: "Sav", track_from: "2026-10-01" }));
  check("neither leaves neither", tidy(goal({ in_checking: false, account_id: null, track_from: null })), goal());
}

// ===========================================================================
console.log("\n2. When checking holds less than that");
{
  const short = (goals, accounts) => H.checkingShortfall(goals, accounts);
  const goals = [inChk({ saved_amount: 500 }), inChk({ id: "g2", saved_amount: 500 })];
  check("checking at $700 against $1,000 set aside: $300 short", short(goals, [CHK]), 300);
  check("exactly enough isn't short", short(goals, [Object.assign({}, CHK, { current_balance: 1000 })]), 0);
  check("a cent under is", short(goals, [Object.assign({}, CHK, { current_balance: 999.99 })]), 0.01);
  check("more than enough isn't", short(goals, [Object.assign({}, CHK, { current_balance: 5000 })]), 0);
  check("nothing set aside: nothing to be short of", short([inChk()], [CHK]), 0);
  check("nothing set aside isn't short even if checking is overdrawn", short([inChk()], [Object.assign({}, CHK, { current_balance: -50 })]), 0);
  check("an unknown balance isn't a shortfall", [short(goals, [{ id: "Main", type: "checking" }]), short(goals, []), short(goals, [Object.assign({}, CHK, { current_balance: null })])], [0, 0, 0]);
  check("money held back for unmatched contributions counts too, since it's in the same account", short([inChk({ saved_amount: 400 }), goal({ id: "g2", contributions: [{ amount: 400, linked_tx_id: null }] })], [CHK]), 100);
  check("it's the cash account the budget counts, the synced one first", short(goals, [{ id: "Old", type: "checking", current_balance: 5000 }, Object.assign({}, CHK, { simplefin_id: "S1" })]), 300);
  check("a savings account's balance isn't it", short(goals, [CHK, Object.assign({}, SAV, { current_balance: 9999 })]), 300);

  // The money goes to goals from the top; only what it can't cover goes red.
  const cover = (goals, balance) => [...H.checkingCover(goals, [Object.assign({}, CHK, { current_balance: balance })])];
  const A = inChk({ id: "a", saved_amount: 400 });
  const B = inChk({ id: "b", saved_amount: 1200 });
  check("a $400 goal and a $1,200 goal with $500 on hand: the first is covered, the second is $1,100 short", cover([A, B], 500), [["a", 0], ["b", 1100]]);
  check("in the other order, the $1,200 one takes it first and the $400 one gets nothing", cover([B, A], 500), [["b", 700], ["a", 400]]);
  check("with enough for both, neither is short", cover([A, B], 1600), [["a", 0], ["b", 0]]);
  check("a cent less than both, and it's the last one", cover([A, B], 1599.99), [["a", 0], ["b", 0.01]]);
  check("nothing in checking leaves both uncovered", cover([A, B], 0), [["a", 400], ["b", 1200]]);
  check("overdrawn is the same as nothing, not less", cover([A, B], -80), [["a", 400], ["b", 1200]]);
  check("a goal with nothing set aside isn't listed", cover([inChk({ id: "z" }), A], 500), [["a", 0]]);
  check("older-way money held back in checking is covered first, ahead of the goals kept there", cover([A, goal({ id: "old", contributions: [{ amount: 300, linked_tx_id: null }] })], 500), [["old", 0], ["a", 200]]);
  check("a matched contribution holds nothing in checking", cover([goal({ id: "old", contributions: [{ amount: 300, linked_tx_id: "t" }] }), A], 500), [["a", 0]]);
  check("a capped fund and a sinking fund aren't in it", cover([{ id: "c", kind: "capped", in_checking: true, saved_amount: 900 }, { id: "s", kind: "sinking", in_checking: true, saved_amount: 900 }, A], 500), [["a", 0]]);
  check("with an unknown balance there's nothing to say", [...H.checkingCover([A, B], [{ id: "Main", type: "checking" }])], []);
  check("it's the cash account the budget counts, the synced one first", [...H.checkingCover([A, B], [{ id: "Old", type: "checking", current_balance: 5000 }, Object.assign({}, CHK, { simplefin_id: "S1", current_balance: 500 })])], [["a", 0], ["b", 1100]]);
  check("its shortfall is what the goals together are short", [H.checkingShortfall([A, B], [Object.assign({}, CHK, { current_balance: 500 })]), cover([A, B], 500).reduce((t, [, n]) => t + n, 0)], [1100, 1100]);

  const place = H.goalPlacementChoices([SAV, CHK], [goal()]);
  check("the places a goal can be kept: the savings accounts, and the checking account", [place.accountChoices.map((c) => c.id), place.checkingChoice], [["Sav"], { label: "Credit Union" }]);
  check("with no checking account, there's no such place", H.goalPlacementChoices([SAV], []).checkingChoice, null);
}

// ===========================================================================
console.log("\n3. It comes off what you can spend");
{
  const base = { cashOnHand: 2000, todayStr: "2026-11-27", nextPaydayStr: "2026-12-05", fixedExpenses: [], installmentDebts: [], revolvingDebts: [], transactions: [], categoryMeta: [] };
  const none = H.runAllocation(Object.assign({}, base, { earmarked: 0 }));
  const kept = H.runAllocation(Object.assign({}, base, { earmarked: H.earmarkedSavings([inChk({ saved_amount: 300 })]) }));
  check("the allocation holds it back like any other earmark", [none.earmarked, kept.earmarked, none.committed - kept.committed], [0, 300, -300]);
  check("so free cash is that much lower", Math.round((none.freeCash - kept.freeCash) * 100) / 100, 300);

  // End to end: the plugin reads the goal and passes it in.
  const files = { [F.accounts]: [CHK], [F.savingsGoals]: [inChk({ saved_amount: 300 })], [F.activePeriod]: { inputs: { paycheckAmount: 1600, checkingBalance: 700, alreadyDeposited: true, nextPaydayStr: H.addDays(T, 12), periodStartStr: H.addDays(T, -2) }, savedAt: H.addDays(T, -2) } };
  const store = {};
  Object.entries(files).forEach(([k, v]) => (store[k] = JSON.stringify(v)));
  const app = { vault: { adapter: { exists: async (p) => p in store, read: async (p) => store[p], write: async (p, d) => { store[p] = d; }, mkdir: async () => {}, list: async () => ({ files: [], folders: [] }) }, getFiles: () => [] }, workspace: { _leaves: [], getLeavesOfType() { return this._leaves; } } };
  const p = Object.create(H.__PluginClass.prototype);
  Object.assign(p, { app, manifest: { id: "budget-tracker" }, settings: { paySchedule: { cadence: "biweekly", anchor_date: H.addDays(T, -2) } }, syncing: false, openSettings() {} });
  await p.loadActivePeriod();
  await p.recalculate();
  check("recalculating counts it", p.lastResult.earmarked, 300);
}

// ===========================================================================
console.log("\n4. The goal dialog");
{
  const open = (existing, opts) => {
    SettingStub.buttons = []; SettingStub.dropdowns = []; SettingStub.texts = [];
    const got = [];
    const m = new H.SavingsGoalModal({}, (x) => got.push(x), existing, opts);
    m.close = () => {};
    m.onOpen();
    return { m, got, dd: SettingStub.dropdowns[0], save: () => SettingStub.buttons.find((b) => b.label === "Create goal" || b.label === "Save changes").cb() };
  };
  const place = H.goalPlacementChoices([SAV, CHK], []);
  let o = open(null, place);
  check("a checking account is an option beside the savings accounts", o.dd.options.map((x) => x.label), ["None — I'll log contributions myself", "Credit Union — set aside here", "Savings"]);
  const hint = byCls(o.m.contentEl, "budget-muted").find((x) => text(x).startsWith("Held back"));
  check("with a line saying what it means, shown only when chosen", [!!hint, hint && hint.classes.has("budget-hidden")], [true, true]);
  SettingStub.texts[0].inputEl.value = "Trip"; SettingStub.texts[0].inputEl.dispatchEvent({ type: "input" });
  SettingStub.texts[1].inputEl.value = "1000"; SettingStub.texts[1].inputEl.dispatchEvent({ type: "input" });
  o.dd.choose("__checking__");
  check("choosing it shows the line", hint.classes.has("budget-hidden"), false);
  o.save();
  check("it's saved as kept in checking, with no account to follow", o.got.pop(), { name: "Trip", target_amount: 1000, saved_amount: 0, target_date: null, account_id: null, track_from: null, in_checking: true });
  o.dd.choose("");
  check("choosing none again hides it", hint.classes.has("budget-hidden"), true);

  o = open(null, place);
  SettingStub.texts[0].inputEl.value = "Trip"; SettingStub.texts[0].inputEl.dispatchEvent({ type: "input" });
  SettingStub.texts[1].inputEl.value = "1000"; SettingStub.texts[1].inputEl.dispatchEvent({ type: "input" });
  o.save();
  check("left alone, nothing about checking is saved", "in_checking" in o.got.pop(), false);

  const saved = inChk({ saved_amount: 200 });
  o = open(saved, place);
  check("a goal kept in checking opens on it", o.dd.value, "__checking__");
  o.save();
  check("saved as it was, still kept there", o.got.pop().in_checking, true);
  o.dd.choose("Sav");
  o.save();
  const moved = o.got.pop();
  check("moved to a savings account: not kept in checking, counting transfers from today", [moved.in_checking, moved.account_id, moved.track_from], [false, "Sav", T]);
  o = open(saved, place);
  o.dd.choose("");
  o.save();
  check("or to neither: said so, so it can be turned off", [o.got.pop().in_checking], [false]);

  o = open(goal({ account_id: "Sav", track_from: "2026-10-01" }), H.goalPlacementChoices([SAV, CHK], [goal({ account_id: "Sav" })], goal({ account_id: "Sav" })));
  o.dd.choose("__checking__");
  o.save();
  const toChecking = o.got.pop();
  check("a goal that followed an account, moved to checking: no account, no start date", [toChecking.in_checking, toChecking.account_id, toChecking.track_from], [true, null, null]);

  o = open(inChk(), { accountChoices: [], checkingChoice: null });
  check("a goal kept in checking can still be edited if the account has gone", [o.dd && o.dd.value, o.dd && o.dd.options.map((x) => x.label)[1]], ["__checking__", "Your checking account — set aside here"]);
  o = open(null, { accountChoices: [], checkingChoice: null });
  check("with no savings account and no checking account, no choice at all", o.dd, undefined);
}

// ===========================================================================
console.log("\n5. On the Savings goals card");
{
  const calls = [];
  const confirms = [];
  const realConfirm = H.ConfirmModal.prototype.open;
  H.ConfirmModal.prototype.open = function () { confirms.push(this.opts); };
  const v = Object.create(H.BudgetDashboardView.prototype);
  Object.assign(v, { app: {}, sectionOpen: { "goal-contribs-g1": true, "goal-contribs-g3": true }, scrollMemory: {}, lastResult: null, plugin: { settings: {}, refreshAfterDataChange: async () => calls.push("refresh") } });
  v.render = () => {};
  const goals = (balance) => ({
    goals: [
      inChk({ id: "g1", name: "Trip", saved_amount: 500, contributions: [{ id: "c1", amount: 500, date: "2026-11-01", linked_tx_id: null }] }),
      inChk({ id: "g2", name: "Car", saved_amount: 500 }),
      inChk({ id: "g5", name: "Empty", saved_amount: 0 }),
      goal({ id: "g3", name: "Old way", saved_amount: 100, contributions: [{ id: "c3", amount: 100, date: "2026-11-02", linked_tx_id: null }] }),
      goal({ id: "g4", name: "Follows", saved_amount: 50, account_id: "Sav", track_from: "2026-10-01" })
    ],
    accounts: [Object.assign({}, CHK, { current_balance: balance }), SAV]
  });
  const draw = (balance) => {
    const g = goals(balance);
    const root = el("div");
    v.renderGoalsCard(root, { allTx: [], rules: [], accounts: g.accounts, savingsGoals: g.goals, ownership: null });
    return root;
  };
  let root = draw(700);
  const rows = byCls(root, "budget-goal-row");
  const rowOf = (name) => rows.find((r) => text(byCls(r, "budget-goal-name")[0]) === name);
  const short = (name) => byCls(rowOf(name), "budget-progress-track")[0].classes.has("budget-progress-short");
  check("checking at $700 against $1,100 set aside: it covers the older-way $100, then Trip's $500; Car's $500 is only $100 covered, so only Car is dashed red", ["Trip", "Car", "Old way", "Follows"].map(short), [false, true, false, false]);
  check("one with nothing set aside has nothing to be short of", short("Empty"), false);
  check("with a tooltip saying how much of it isn't there; a covered one has none", [byCls(rowOf("Car"), "budget-progress-track")[0].attrs.title, byCls(rowOf("Trip"), "budget-progress-track")[0].attrs.title], ["$400.00 of this isn't in Credit Union", undefined]);
  check("a goal kept in checking says so under its bar, not that it follows an account", [text(byCls(rowOf("Trip"), "budget-goal-meta")[0]).includes("set aside in Credit Union"), text(byCls(rowOf("Trip"), "budget-goal-meta")[0]).includes("follows")], [true, false]);
  check("the one that follows an account still says so", text(byCls(rowOf("Follows"), "budget-goal-meta")[0]).includes("follows Savings"), true);
  const notes = byCls(root, "budget-apply-scope").map((n) => text(n));
  check("under the goals: what's set aside in checking and that it's short", notes.find((n) => n.includes("set aside in")), "$1000.00 is set aside in Credit Union. It's $400.00 short.");
  check("the older note is about the older way only, $100 not $1,100", notes.find((n) => n.includes("held back from free cash")).startsWith("$100.00 is held back"), true);
  check("and the short one is red", byCls(root, "budget-short-note").length, 1);

  {
    const two = el("div");
    v.renderGoalsCard(two, { allTx: [], rules: [], accounts: [Object.assign({}, CHK, { current_balance: 500 })], savingsGoals: [inChk({ id: "a", name: "Small", saved_amount: 400 }), inChk({ id: "b", name: "Big", saved_amount: 1200 })], ownership: null });
    const redOf = (n) => byCls(byCls(two, "budget-goal-row").find((r) => text(byCls(r, "budget-goal-name")[0]).startsWith(n)), "budget-progress-track")[0].classes.has("budget-progress-short");
    check("a $400 goal and a $1,200 goal with $500 on hand: only the $1,200 one is red", [redOf("Small"), redOf("Big")], [false, true]);
  }
  const redIn = (r) => ["Trip", "Car", "Old way", "Follows"].map((n) => byCls(byCls(r, "budget-goal-row").find((x) => text(byCls(x, "budget-goal-name")[0]).startsWith(n)), "budget-progress-track")[0].classes.has("budget-progress-short"));
  check("with next to nothing in checking, the older-way goal is the first to be short but isn't marked: only goals kept in checking are", redIn(draw(50)), [true, true, false, false]);
  root = draw(1100);
  check("with enough in checking, no line is dashed, and the note doesn't say short", [["Trip", "Car", "Old way", "Follows"].map((n) => byCls(byCls(root, "budget-goal-row").find((r) => text(byCls(r, "budget-goal-name")[0]) === n), "budget-progress-track")[0].classes.has("budget-progress-short")), byCls(root, "budget-short-note").length, byCls(root, "budget-apply-scope").map((n) => text(n)).find((n) => n.includes("set aside in"))], [[false, false, false, false], 0, "$1000.00 is set aside in Credit Union."]);
  root = draw(1099.99);
  check("a cent short is short, for the goal that cent comes off", [byCls(root, "budget-progress-short").length, redIn(root)], [1, [false, true, false, false]]);

  root = draw(700);
  const contribRows = (name) => byCls(rowOf(name), "budget-contrib-row");
  check("a contribution to a goal kept in checking is just set aside: nothing to match", [text(contribRows("Trip")[0]).includes("set aside"), !!button(contribRows("Trip")[0], "Match transaction"), !!button(contribRows("Trip")[0], "Remove")], [true, false, true]);
  check("the ledger's heading is just the count for a goal kept in checking, and says how much is held back for an older-way one", [text(byCls(rowOf("Trip"), "budget-collapsible-sub")[0]), text(byCls(rowOf("Old way"), "budget-collapsible-sub")[0])], ["1", "1 · $100.00 held back from free cash"]);
  check("an older-way contribution still asks to be matched", [text(contribRows("Old way")[0]).includes("held back from free cash"), !!button(contribRows("Old way")[0], "Match transaction")], [true, true]);

  button(rowOf("Trip"), "Delete").onclick();
  const delBody = confirms.pop().body.filter(Boolean);
  check("deleting one says its money is spendable again, and doesn't talk about unmatched contributions", [delBody.includes("The $500.00 set aside in checking becomes spendable again."), delBody.some((l) => l.includes("unmatched"))], [true, false]);
  button(rowOf("Old way"), "Delete").onclick();
  check("an older-way one says what it did", confirms.pop().body.filter(Boolean).some((l) => l.includes("unmatched contribution")), true);
  H.ConfirmModal.prototype.open = realConfirm;

  // The dialogs get the checking account to offer.
  let opened = null;
  const realOpen = H.SavingsGoalModal.prototype.open;
  H.SavingsGoalModal.prototype.open = function () { opened = this; };
  button(root, "New goal").onclick();
  check("New goal offers it", opened.checkingChoice, { label: "Credit Union" });
  {
    const nst = { [F.savingsGoals]: "[]" };
    v.app = { vault: { adapter: { exists: async (p) => p in nst, read: async (p) => nst[p], write: async (p, d) => { nst[p] = d; } } } };
    v.plugin.assignGoalTransfersNow = async () => 0;
    await opened.onSubmit({ name: "New", target_amount: 100, saved_amount: 0, target_date: null, account_id: null, track_from: null, in_checking: true });
    const made = JSON.parse(nst[F.savingsGoals])[0];
    check("a new goal kept in checking is saved that way, with no account fields", [made.in_checking, "account_id" in made, "track_from" in made], [true, false, false]);
  }
  button(rowOf("Trip"), "Edit").onclick();
  check("so does Edit, which opens on the goal", [opened.checkingChoice, opened.existing.id], [{ label: "Credit Union" }, "g1"]);

  // Adding funds by hand to a goal kept in checking.
  {
    const st = { [F.savingsGoals]: JSON.stringify([inChk({ id: "g1", name: "Trip" }), goal({ id: "g9", name: "Other" })]) };
    v.app = { vault: { adapter: { exists: async (p) => p in st, read: async (p) => st[p], write: async (p, d) => { st[p] = d; } } } };
    const r = el("div");
    v.renderGoalsCard(r, { allTx: [], rules: [], accounts: [CHK, SAV], savingsGoals: JSON.parse(st[F.savingsGoals]), ownership: null });
    let adding = null;
    const realAdd = H.AddFundsModal.prototype.open;
    H.AddFundsModal.prototype.open = function () { adding = this; };
    const rowFor = (n) => byCls(r, "budget-goal-row").find((x) => text(byCls(x, "budget-goal-name")[0]) === n);
    global.__notices = [];
    button(rowFor("Trip"), "Add Funds").onclick();
    await adding.onSubmit(100, "");
    check("adding funds to one says it's set aside in checking", [global.__notices.pop(), JSON.parse(st[F.savingsGoals])[0].saved_amount], ["$100.00 added to Trip. Set aside in checking.", 100]);
    button(rowFor("Other"), "Add Funds").onclick();
    await adding.onSubmit(100, "");
    check("an older-way one still says it's held back until matched", global.__notices.pop(), "$100.00 added to Other. Held back from free cash until matched to a transfer.");
    H.AddFundsModal.prototype.open = realAdd;
  }

  // Saving from Edit: moving a goal to checking, and back.
  const store = { [F.savingsGoals]: JSON.stringify([goal({ id: "g1", account_id: "Sav", track_from: "2026-10-01" })]) };
  v.app = { vault: { adapter: { exists: async (p) => p in store, read: async (p) => store[p], write: async (p, d) => { store[p] = d; } } } };
  v.plugin.assignGoalTransfersNow = async () => 0;
  const g1 = JSON.parse(store[F.savingsGoals])[0];
  const root2 = el("div");
  v.renderGoalsCard(root2, { allTx: [], rules: [], accounts: [CHK, SAV], savingsGoals: [g1], ownership: null });
  button(root2, "Edit").onclick();
  await opened.onSubmit({ name: "Trip", target_amount: 1000, saved_amount: 0, target_date: null, account_id: null, track_from: null, in_checking: true });
  let after = JSON.parse(store[F.savingsGoals])[0];
  check("edited into checking: flagged, and the account and its start date are gone", [after.in_checking, "account_id" in after, "track_from" in after], [true, false, false]);
  await opened.onSubmit({ name: "Trip", target_amount: 1000, saved_amount: 0, target_date: null, account_id: null, track_from: null, in_checking: false });
  after = JSON.parse(store[F.savingsGoals])[0];
  check("edited out of it: the flag is gone, not left false", "in_checking" in after, false);
  H.SavingsGoalModal.prototype.open = realOpen;
}

// ===========================================================================
console.log("\n6. Pinned to the Overview, and in Settings");
{
  const v = Object.create(H.BudgetDashboardView.prototype);
  Object.assign(v, { app: {}, sectionOpen: {}, scrollMemory: {}, lastResult: null, plugin: { settings: {} } });
  v.render = () => {};
  const pinned = (balance, extra = {}) => inChk(Object.assign({ id: "gp", name: "Pinned trip", saved_amount: 800, pinned: true }, extra));
  const draw = async (balance, g) => {
    const root = el("div");
    await v.renderPinnedGoal(root, { allTx: [], rules: [], accounts: [Object.assign({}, CHK, { current_balance: balance })], savingsGoals: [g] }, { deadline: null, past: false });
    return root;
  };
  check("a pinned goal kept in checking is dashed red when checking is short", byCls(await draw(500, pinned()), "budget-progress-short").length, 1);
  check("and isn't when checking covers it", byCls(await draw(900, pinned()), "budget-progress-short").length, 0);
  {
    const root = el("div");
    await v.renderPinnedGoal(root, { allTx: [], rules: [], accounts: [Object.assign({}, CHK, { current_balance: 500 })], savingsGoals: [inChk({ id: "gp", name: "Pinned trip", saved_amount: 300, pinned: true }), inChk({ id: "go", name: "Other", saved_amount: 800 })] }, { deadline: null, past: false });
    check("a pinned goal that checking covers isn't red even when another goal is short", byCls(root, "budget-progress-short").length, 0);
  }
  check("nor is one that isn't kept there, even with money held back in the same account", byCls(await draw(500, goal({ id: "gp", saved_amount: 800, pinned: true, contributions: [{ amount: 800, linked_tx_id: null }] })), "budget-progress-short").length, 0);
  {
    const pst = { [F.savingsGoals]: JSON.stringify([pinned(500, { account_id: "Sav" })]) };
    v.app = { vault: { adapter: { exists: async (p) => p in pst, read: async (p) => pst[p], write: async (p, d) => { pst[p] = d; } } } };
    const card = await draw(500, inChk({ id: "gp", name: "Pinned trip", saved_amount: 800, pinned: true }));
    let edit = null;
    const realEdit = H.SavingsGoalModal.prototype.open;
    H.SavingsGoalModal.prototype.open = function () { edit = this; };
    button(card, "Edit").onclick();
    await edit.onSubmit({ name: "Pinned trip", target_amount: 1000, saved_amount: 800, target_date: null, account_id: null, track_from: null, in_checking: false });
    check("editing a pinned goal out of checking removes the flag", "in_checking" in JSON.parse(pst[F.savingsGoals])[0], false);
    H.SavingsGoalModal.prototype.open = realEdit;
  }

  // Settings
  const store = { [F.savingsGoals]: JSON.stringify([inChk({ saved_amount: 300, contributions: [{ amount: 300, linked_tx_id: null }] }), goal({ id: "g2", name: "Old", contributions: [{ amount: 50, linked_tx_id: null }] })]), [F.accounts]: JSON.stringify([CHK, SAV]) };
  const app = { vault: { adapter: { exists: async (p) => p in store, read: async (p) => store[p], write: async (p, d) => { store[p] = d; } } } };
  const tab = Object.create(H.BudgetSettingTab.prototype);
  Object.assign(tab, { app, plugin: { settings: {}, refreshAfterDataChange: async () => {} }, display: () => {}, section: (c) => c, countLabel: () => "" });
  SettingStub.buttons = [];
  const root = el("div");
  await tab.renderGoalSettings(root);
  const rows = byCls(root, "budget-cat-row");
  check("Settings says a goal is set aside in checking, and doesn't say it's awaiting a transfer", [text(rows[0]).includes("set aside in checking"), text(rows[0]).includes("awaiting a transfer")], [true, false]);
  check("an older one still does", text(rows[1]).includes("1 contribution awaiting a transfer"), true);
  let opened = null;
  const realOpen = H.SavingsGoalModal.prototype.open;
  H.SavingsGoalModal.prototype.open = function () { opened = this; };
  button(rows[0], "Edit").onclick();
  check("Edit there offers checking too", opened.checkingChoice, { label: "Credit Union" });
  await opened.onSubmit({ name: "Trip", target_amount: 1000, saved_amount: 300, target_date: null, account_id: null, track_from: null, in_checking: false });
  check("and turning it off removes the flag", "in_checking" in JSON.parse(store[F.savingsGoals])[0], false);
  SettingStub.buttons.find((b) => b.label === "New goal").cb();
  check("New goal there offers it", opened.checkingChoice, { label: "Credit Union" });
  await opened.onSubmit({ name: "New", target_amount: 100, saved_amount: 0, target_date: null, account_id: null, track_from: null, in_checking: true });
  const created = JSON.parse(store[F.savingsGoals]).find((g) => g.name === "New");
  check("a new goal kept in checking is saved that way", [created.in_checking, "account_id" in created], [true, false]);
  H.SavingsGoalModal.prototype.open = realOpen;
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
