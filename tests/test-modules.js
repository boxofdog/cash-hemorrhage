// The module structure of src/, and the source loaded as plain modules.
//
// 1. Every import resolves to a module that exports the name.
// 2. No import cycles.
// 3. Layers: core/ depends on nothing else; the money engine on core/ and
//    itself; only integrations/, ui/ and plugin/ may touch Obsidian; the
//    engine never imports them.
// 4. The parts of the big classes are plain method holders (no constructor,
//    no super), each attached exactly once.
// 5. The engine loads in plain Node with no Obsidian at all, and its
//    functions, imported straight from their modules, compute what the
//    harness computes.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const acorn = require("acorn");
const P = require("./paths.js");
const { unboundNames } = require("../tools/scope.js");

let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
}

// The money engine: pure logic and data, no screens, no Obsidian.
const ENGINE = ["budget", "transactions", "debts", "savings", "subscriptions", "insights", "export", "portfolio"];
const layerOf = (rel) => {
  const top = rel.split("/")[0];
  if (top === "core") return 0;
  if (ENGINE.includes(top)) return 1;
  if (top === "integrations") return 2;
  if (top === "ui") return 3;
  if (top === "plugin") return 4;
  return 5; // main.js
};
// What each layer may import from (by layer), and whether it may import obsidian.
const MAY_IMPORT = { 0: [0], 1: [0, 1], 2: [0, 1, 2], 3: [0, 1, 2, 3], 4: [0, 1, 2, 3, 4], 5: [4] };
const OBSIDIAN_OK = (rel) => layerOf(rel) >= 2;

const rel = (f) => path.relative(P.SRC, f).split(path.sep).join("/");
const files = P.sourceModules().concat([path.join(P.SRC, "main.js")]);
const mods = new Map();
files.forEach((file) => {
  const text = fs.readFileSync(file, "utf8");
  const ast = acorn.parse(text, { ecmaVersion: "latest", sourceType: "module" });
  const imports = [];
  const exports = new Set();
  ast.body.forEach((s) => {
    if (s.type === "ImportDeclaration") imports.push({ from: s.source.value, names: s.specifiers.map((x) => x.imported && x.imported.name) });
    if (s.type === "ExportNamedDeclaration") s.specifiers.forEach((x) => exports.add(x.exported.name));
  });
  mods.set(rel(file), { file, text, ast, imports, exports });
});

(async () => {
// ===========================================================================
console.log("\n1. Every import resolves");
{
  const bad = [];
  mods.forEach((m, name) => m.imports.forEach((imp) => {
    if (imp.from === "obsidian") return;
    if (!imp.from.startsWith(".")) { bad.push(`${name}: imports a package, ${imp.from}`); return; }
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(name), imp.from));
    const t = mods.get(target);
    if (!t) { bad.push(`${name}: ${imp.from} doesn't exist`); return; }
    imp.target = target;
    imp.names.forEach((n) => { if (!t.exports.has(n)) bad.push(`${name}: ${target} doesn't export ${n}`); });
  }));
  check(`${mods.size} modules, every import found and exported`, bad, []);
  const cjs = [...mods].filter(([name, m]) => name !== "main.js" && /\b(module\.exports|require\()/.test(m.text.replace(/\/\/.*$/gm, "")));
  check("only the entry point uses CommonJS", cjs.map(([n]) => n), []);
  // A name a module reads but neither declares nor imports is a bug waiting
  // for its line to run (a ReferenceError in strict code). The only names
  // allowed loose are the globals the old single file read too.
  const globals = unboundNames(fs.readFileSync(P.BASELINES + "/main.modular-before.js", "utf8"));
  const loose = [];
  mods.forEach((m, name) => unboundNames(m.text, { module: true }).forEach((n) => {
    if (!globals.has(n) && !(name === "main.js" && n === "module")) loose.push(`${name}: ${n}`);
  }));
  check("no module reads a name it neither declares nor imports", loose, []);
  const unheaded = [...mods].filter(([, m]) => !/^\/\/ \S/.test(m.text));
  check("every module opens with a line saying what it holds", unheaded.map(([n]) => n), []);
}

// ===========================================================================
console.log("\n2. No import cycles");
{
  const index = new Map(), low = new Map(), stack = [], on = new Set(), cycles = [];
  let i = 0;
  const visit = (v) => {
    index.set(v, i); low.set(v, i); i++; stack.push(v); on.add(v);
    mods.get(v).imports.forEach((imp) => {
      const w = imp.target;
      if (!w) return;
      if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    });
    if (low.get(v) === index.get(v)) {
      const c = [];
      let w;
      do { w = stack.pop(); on.delete(w); c.push(w); } while (w !== v);
      if (c.length > 1) cycles.push(c);
    }
  };
  [...mods.keys()].forEach((v) => { if (!index.has(v)) visit(v); });
  check("none", cycles, []);
}

// ===========================================================================
console.log("\n3. Layers");
{
  const bad = [];
  mods.forEach((m, name) => m.imports.forEach((imp) => {
    if (imp.from === "obsidian") {
      if (!OBSIDIAN_OK(name)) bad.push(`${name} imports obsidian`);
      return;
    }
    if (imp.target && !MAY_IMPORT[layerOf(name)].includes(layerOf(imp.target))) bad.push(`${name} imports ${imp.target}`);
  }));
  check("core → core; engine → core, engine; Obsidian only in integrations, ui, plugin", bad, []);
  // Nothing in the engine reaches for the page either.
  const dom = [...mods].filter(([name, m]) => layerOf(name) <= 1 && /\b(document|window|DOMParser|requestAnimationFrame)\b/.test(m.text.replace(/\/\/.*$/gm, "")));
  check("and nothing in core or the engine uses the DOM", dom.map(([n]) => n), []);
}

// ===========================================================================
console.log("\n4. The big classes' parts");
{
  const attached = new Map();
  mods.forEach((m, name) => m.ast.body.forEach((s) => {
    if (s.type === "ExpressionStatement" && s.expression.type === "CallExpression" && s.expression.callee.name === "addMethods") {
      const [target, ...parts] = s.expression.arguments.map((a) => a.name);
      parts.forEach((p) => attached.set(p, (attached.get(p) || []).concat([`${target} in ${name}`])));
    }
  }));
  const problems = [];
  let parts = 0;
  mods.forEach((m, name) => m.ast.body.forEach((s) => {
    if (s.type !== "ClassDeclaration" || !attached.has(s.id.name)) return;
    parts++;
    if (s.superClass) problems.push(`${s.id.name} extends something`);
    s.body.body.forEach((mem) => {
      if (mem.kind === "constructor") problems.push(`${s.id.name} has a constructor`);
      if (mem.type !== "MethodDefinition" || mem.static) problems.push(`${s.id.name}.${mem.key.name} isn't a plain method`);
      if (/\bsuper\b/.test(m.text.slice(mem.start, mem.end))) problems.push(`${s.id.name}.${mem.key.name} uses super`);
    });
  }));
  attached.forEach((where, p) => { if (where.length !== 1) problems.push(`${p} attached ${where.length} times`); });
  check("each part is attached once, and holds only plain methods without super", problems, []);
  check("there are parts at all", parts > 0 || attached.size === 0, true);

  // On the real classes, a part's methods behave like methods written in the body.
  const H = require("./harness.js");
  const proto = H.BudgetDashboardView.prototype;
  const d = Object.getOwnPropertyDescriptor(proto, "renderOverview");
  check("an attached method is the class's own, non-enumerable, writable", [!!d, d && d.enumerable, d && d.writable, d && d.configurable], [true, false, true, true]);
  check("like one written in the body", (() => { const b = Object.getOwnPropertyDescriptor(proto, "render"); return [b.enumerable, b.writable, b.configurable]; })(), [false, true, true]);
  check("and keeps its name", proto.renderOverview.name, "renderOverview");
}

// ===========================================================================
console.log("\n5. The engine on its own, imported straight from its modules");
{
  // A fresh Node with no harness and no Obsidian: if anything in core or the
  // engine needed Obsidian (or the DOM, at load time), this would throw.
  const engine = [...mods.keys()].filter((n) => layerOf(n) <= 1).concat(
    [...mods.keys()].filter((n) => n.startsWith("integrations/csv/")));
  const script = `
    const path = require("path");
    const src = ${JSON.stringify(P.SRC)};
    const loaded = [];
    for (const m of ${JSON.stringify(engine)}) { require(path.join(src, m)); loaded.push(m); }
    const { runAllocation } = require(path.join(src, "budget/allocation.js"));
    const { loanState } = require(path.join(src, "debts/loans.js"));
    const { round2 } = require(path.join(src, "core/money.js"));
    const { buildSubscriptionAudit } = require(path.join(src, "subscriptions/detection.js"));
    const ctx = JSON.parse(require("fs").readFileSync(${JSON.stringify(P.FIXTURES + "/fixture-ctx.json")}, "utf8"));
    const car = ${JSON.stringify({ id: "loan-car", kind: "loan", loan_type: "car", apr: 7.49, installment_amount: 432.13, frequency: "monthly", next_due_date: "2026-11-09", loan_date: "2026-09-28", balance_anchor: { amount: 25000, date: "2026-09-28" }, applied_payments: [{ amount: 432.13, date: "2026-11-07" }] })};
    const out = {
      loaded: loaded.length,
      obsidianFree: typeof globalThis.__btObsidianStub === "undefined",
      allocation: runAllocation({ cashOnHand: 1500, todayStr: "2026-09-15", nextPaydayStr: "2026-09-30", currentDateStr: "2026-09-29",
        fixedExpenses: [], installmentDebts: ctx.installmentDebts, revolvingDebts: ctx.revolvingDebts, goals: ctx.savingsGoals,
        transactions: ctx.allTx, categoryMeta: ctx.categoryMetaList, rules: ctx.rules, accounts: ctx.accounts }),
      loan: loanState(car, "2026-12-01"),
      round: [round2(1.005), round2(-2.675)],
      audit: buildSubscriptionAudit(ctx.allTx, [], ctx.rules)
    };
    process.stdout.write(JSON.stringify(out));
  `;
  const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", cwd: P.ROOT, env: Object.assign({}, process.env, { BT_DIST: "" }) });
  check("loads and runs with no Obsidian stub", r.status, 0);
  if (r.status !== 0) console.log(r.stderr.split("\n").slice(0, 8).join("\n"));
  const direct = r.status === 0 ? JSON.parse(r.stdout) : {};
  check(`all ${engine.length} core, engine and CSV modules loaded`, direct.loaded, engine.length);
  check("without anything Obsidian-shaped in sight", direct.obsidianFree, true);

  const H = require("./harness.js");
  const ctx = JSON.parse(fs.readFileSync(P.FIXTURES + "/fixture-ctx.json", "utf8"));
  const car = { id: "loan-car", kind: "loan", loan_type: "car", apr: 7.49, installment_amount: 432.13, frequency: "monthly", next_due_date: "2026-11-09", loan_date: "2026-09-28", balance_anchor: { amount: 25000, date: "2026-09-28" }, applied_payments: [{ amount: 432.13, date: "2026-11-07" }] };
  const viaHarness = {
    allocation: H.runAllocation({ cashOnHand: 1500, todayStr: "2026-09-15", nextPaydayStr: "2026-09-30", currentDateStr: "2026-09-29",
      fixedExpenses: [], installmentDebts: ctx.installmentDebts, revolvingDebts: ctx.revolvingDebts, goals: ctx.savingsGoals,
      transactions: ctx.allTx, categoryMeta: ctx.categoryMetaList, rules: ctx.rules, accounts: ctx.accounts }),
    loan: H.loanState(car, "2026-12-01"),
    round: [H.round2(1.005), H.round2(-2.675)],
    audit: H.buildSubscriptionAudit(ctx.allTx, [], ctx.rules)
  };
  ["allocation", "loan", "round", "audit"].forEach((k) => {
    check(`${k}: imported directly = through the harness (${P.fromSource() ? "source" : "built main.js"})`, JSON.stringify(direct[k]) === JSON.stringify(viaHarness[k]), true);
  });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
