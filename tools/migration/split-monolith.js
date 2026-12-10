// One-time migration tool, kept so the refactor can be reviewed and re-run.
//
//   node tools/migration/split-monolith.js <monolith.js> <module-map.js> <out-dir> [--report]
//
// Splits the single-file plugin into ES modules under <out-dir> without
// changing a line of code: every top-level declaration, and every method of
// the classes the map splits, is copied byte for byte into the module the map
// names. The tool only writes what joins the pieces back together: import and
// export lists, the wrapper class around a group of methods, and the one
// addMethods() call that puts those methods back on their class.
//
// Anything the map doesn't place stays in src/monolith.js, so the migration can
// go one group of modules at a time with a working plugin after each step.
//
// --report prints the module graph checks (cycles, load-time order, layering)
// without writing anything.
//
// tools/migration/verify-equivalence.js checks the result against the
// monolith it came from.
"use strict";
const fs = require("fs");
const path = require("path");
const { parse, topNames, freeRefs } = require("../scope.js");

const [monolithPath, mapPath, outDir] = process.argv.slice(2);
const reportOnly = process.argv.includes("--report");
if (!monolithPath || !mapPath || !outDir) {
  console.error("usage: split-monolith.js <monolith.js> <module-map.js> <out-dir> [--report]");
  process.exit(2);
}
const FULL_MAP = require(path.resolve(mapPath));
// --phase N moves only what the map tags with phase N or earlier.
const phaseArg = process.argv.find((a) => a.startsWith("--phase="));
const PHASE = phaseArg ? Number(phaseArg.split("=")[1]) : Infinity;
const MAP = Object.assign({}, FULL_MAP, {
  modules: Object.fromEntries(Object.entries(FULL_MAP.modules).filter(([, m]) => m.phase <= PHASE)),
  classes: Object.fromEntries(Object.entries(FULL_MAP.classes || {}).filter(([, c]) => c.phase <= PHASE))
});
const REST = "monolith.js";
const src = fs.readFileSync(monolithPath, "utf8");
const lines = src.split("\n");
const ast = parse(src);

// ---------------------------------------------------------------------------
// The test surface: names the harness exposes. Their modules export them so the
// tests can reach them without the plugin exposing anything more in production.
const harness = fs.readFileSync(path.join(__dirname, "../../tests/harness.js"), "utf8");
const listOf = (name) => {
  const m = harness.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\n\\];`));
  return m ? [...m[1].matchAll(/"([A-Za-z_$][\w$]*)"/g)].map((x) => x[1]) : [];
};
const TEST_SURFACE = new Set([...listOf("EXPORTS"), ...listOf("OPTIONAL_EXPORTS"), "BudgetDashboardView"]);

// ---------------------------------------------------------------------------
// Statements → units. A unit is one top-level declaration, or one method of a
// class the map splits, with the lines it owns: everything after the previous
// unit's last line through its own last line, so the comments above a
// declaration travel with it.
const SECTION_MARKER = /^\/\/ -{5,} .* -{5,}\s*$/;
const OBSIDIAN = [];
let pluginClassName = null;
const units = [];
let prevEnd = 0; // last line (1-based) already owned
const owner = new Map(); // top-level name -> module

function chunk(fromLine, toLine) {
  return fromLine > toLine ? "" : lines.slice(fromLine - 1, toLine).join("\n");
}
// A unit's text is its gap (the comments and blank lines above it, where the
// old section markers are dropped) and then its own lines, untouched.
function unitText(gapFrom, start, end, rewrite) {
  const gap = chunk(gapFrom, start - 1).split("\n").filter((l) => !SECTION_MARKER.test(l)).join("\n");
  const body = rewrite ? rewrite(chunk(start, end)) : chunk(start, end);
  // Blank lines count too: they separate one method from the next.
  return start > gapFrom ? `${gap}\n${body}` : body;
}
// The plugin was `module.exports = class BudgetTrackerPlugin extends Plugin {…};`.
// As a module it's a class declaration; src/main.js does the module.exports.
const PLUGIN_HEAD = /^module\.exports = (class \w+ extends \w+ \{)/;
const rewriteHead = (t) => t.replace(PLUGIN_HEAD, "$1");
const rewriteTail = (t) => t.replace(/\};$/, "}");

ast.body.forEach((stmt, i) => {
  const startLine = stmt.loc.start.line;
  const endLine = stmt.loc.end.line;
  // The require("obsidian") destructure becomes an import in each module.
  if (i === 0 && stmt.type === "VariableDeclaration" && /require\("obsidian"\)/.test(src.slice(stmt.start, stmt.end))) {
    stmt.declarations[0].id.properties.forEach((p) => OBSIDIAN.push(p.key.name));
    prevEnd = endLine;
    return;
  }
  let cls = null;
  let names = topNames(stmt);
  let isPluginExpr = false;
  if (stmt.type === "ClassDeclaration") cls = stmt;
  if (stmt.type === "ExpressionStatement" && stmt.expression.type === "AssignmentExpression" &&
      src.slice(stmt.expression.left.start, stmt.expression.left.end) === "module.exports" &&
      stmt.expression.right.type === "ClassExpression") {
    cls = stmt.expression.right;
    names = [cls.id.name];
    pluginClassName = cls.id.name;
    isPluginExpr = true;
  }
  if (!names.length) throw new Error(`unexpected top-level statement at line ${startLine}`);
  const name = names[0];
  const split = cls && MAP.classes && MAP.classes[name];
  if (!split) {
    const text = unitText(prevEnd + 1, startLine, endLine, isPluginExpr ? (t) => rewriteTail(rewriteHead(t)) : null);
    units.push({ kind: "decl", names, node: stmt, text, start: startLine });
    prevEnd = endLine;
    return;
  }
  // A split class: header, members, footer.
  const bodyOpen = cls.body.loc.start.line;
  units.push({ kind: "class-head", names, cls: name, node: cls, start: startLine, superClass: cls.superClass,
    text: unitText(prevEnd + 1, startLine, bodyOpen, isPluginExpr ? rewriteHead : null) });
  let memberPrev = bodyOpen;
  cls.body.body.forEach((m) => {
    if (m.type !== "MethodDefinition") throw new Error(`${name}: only methods can be split (line ${m.loc.start.line})`);
    if (m.static || m.kind === "get" || m.kind === "set") throw new Error(`${name}.${m.key.name}: static/accessor members aren't split`);
    if (m.loc.start.line <= memberPrev) throw new Error(`${name}.${m.key.name} shares a line with the member before it`);
    units.push({ kind: "member", cls: name, method: m.key.name, node: m, start: m.loc.start.line,
      text: unitText(memberPrev + 1, m.loc.start.line, m.loc.end.line) });
    memberPrev = m.loc.end.line;
  });
  units.push({ kind: "class-tail", cls: name, start: endLine,
    text: unitText(memberPrev + 1, endLine, endLine, isPluginExpr ? rewriteTail : null) });
  prevEnd = endLine;
});
if (prevEnd < lines.length && lines.slice(prevEnd).join("").trim()) throw new Error("text after the last statement");

// ---------------------------------------------------------------------------
// Where each unit goes.
const assigned = new Map(); // name -> module
for (const [mod, spec] of Object.entries(MAP.modules || {})) {
  for (const n of spec.names || []) {
    if (assigned.has(n)) throw new Error(`${n} is placed twice (${assigned.get(n)}, ${mod})`);
    assigned.set(n, mod);
  }
}
const partOf = new Map(); // "Class.method" -> { module, part }
for (const [cls, spec] of Object.entries(MAP.classes || {})) {
  for (const [mod, part] of Object.entries(spec.parts)) {
    part.methods.forEach((m) => {
      const k = `${cls}.${m}`;
      if (partOf.has(k)) throw new Error(`${k} is placed twice`);
      partOf.set(k, { module: mod, part: part.name });
    });
  }
}
const allTop = new Set(units.filter((u) => u.kind === "decl" || u.kind === "class-head").flatMap((u) => u.names));
for (const n of assigned.keys()) if (!allTop.has(n)) throw new Error(`the map places ${n}, which main.js doesn't declare`);
const allMembers = new Set(units.filter((u) => u.kind === "member").map((u) => `${u.cls}.${u.method}`));
for (const k of partOf.keys()) if (!allMembers.has(k)) throw new Error(`the map places ${k}, which doesn't exist`);
// A part's class name must not clash with anything main.js declares.
const partNames = new Map();
for (const spec of Object.values(MAP.classes || {})) for (const [mod, part] of Object.entries(spec.parts)) {
  if (allTop.has(part.name) || partNames.has(part.name)) throw new Error(`part name ${part.name} is taken`);
  partNames.set(part.name, mod);
}

units.forEach((u) => {
  if (u.kind === "decl" || u.kind === "class-head" || u.kind === "class-tail") {
    const n = u.kind === "class-tail" ? u.cls : u.names[0];
    u.module = assigned.get(n) || REST;
  } else {
    const p = partOf.get(`${u.cls}.${u.method}`);
    u.module = p ? p.module : assigned.get(u.cls) || REST;
    u.part = p ? p.part : null;
  }
});
units.filter((u) => u.kind === "decl" || u.kind === "class-head").forEach((u) => u.names.forEach((n) => owner.set(n, u.module)));
partNames.forEach((mod, name) => owner.set(name, mod));
const MIXINS = "core/mixins.js";
owner.set("addMethods", MIXINS);

// ---------------------------------------------------------------------------
// What each unit reads: top-level names (resolved to their module) and Obsidian
// names (imported from "obsidian"), split into load-time and call-time.
const OB = new Set(OBSIDIAN);
units.forEach((u) => {
  u.deps = new Set();
  u.loadDeps = new Set();
  u.obsidian = new Set();
  if (u.kind === "class-tail") return;
  let refs;
  if (u.kind === "member") refs = freeRefs(u.node.value).map((r) => Object.assign(r, { loadTime: false }));
  else if (u.kind === "class-head") refs = u.superClass ? freeRefs(u.superClass) : [];
  else refs = freeRefs(u.node);
  const own = new Set(u.names || []);
  refs.forEach((r) => {
    if (own.has(r.name)) return;
    if (OB.has(r.name)) { u.obsidian.add(r.name); return; }
    if (owner.has(r.name)) {
      u.deps.add(r.name);
      if (r.loadTime) u.loadDeps.add(r.name);
    }
  });
});

// ---------------------------------------------------------------------------
// Modules.
const modules = new Map(); // path -> { units, imports: Map(mod -> Set), obsidian: Set, defines: Set, parts: Map }
const mod = (p) => {
  if (!modules.has(p)) modules.set(p, { path: p, units: [], imports: new Map(), obsidian: new Set(), defines: new Set(), parts: new Map(), loadImports: new Set() });
  return modules.get(p);
};
units.forEach((u) => {
  const m = mod(u.module);
  m.units.push(u);
  (u.names || []).forEach((n) => m.defines.add(n));
  if (u.part) { if (!m.parts.has(u.part)) m.parts.set(u.part, []); m.parts.get(u.part).push(u); m.defines.add(u.part); }
  u.obsidian.forEach((n) => m.obsidian.add(n));
  u.deps.forEach((n) => {
    const from = owner.get(n);
    if (from === u.module) return;
    if (!m.imports.has(from)) m.imports.set(from, new Set());
    m.imports.get(from).add(n);
    if (u.loadDeps.has(n)) m.loadImports.add(from);
  });
});
// A split class's home module imports its parts and addMethods, at load time.
for (const [cls, spec] of Object.entries(MAP.classes || {})) {
  const home = assigned.get(cls) || REST;
  const m = mod(home);
  for (const [pmod, part] of Object.entries(spec.parts)) {
    if (pmod === home) throw new Error(`${cls}: a part can't live in the class's own module`);
    if (!m.imports.has(pmod)) m.imports.set(pmod, new Set());
    m.imports.get(pmod).add(part.name);
    m.loadImports.add(pmod);
  }
  if (!m.imports.has(MIXINS)) m.imports.set(MIXINS, new Set());
  m.imports.get(MIXINS).add("addMethods");
  m.loadImports.add(MIXINS);
}
if (MAP.classes && Object.keys(MAP.classes).length) {
  const m = mod(MIXINS);
  m.mixinsModule = true;
  m.defines.add("addMethods");
}

// Exports: whatever another module imports, the test surface, and the plugin.
const importedFrom = new Map();
modules.forEach((m) => m.imports.forEach((names, from) => {
  if (!importedFrom.has(from)) importedFrom.set(from, new Set());
  names.forEach((n) => importedFrom.get(from).add(n));
}));
modules.forEach((m) => {
  const ex = new Set(importedFrom.get(m.path) || []);
  m.defines.forEach((n) => { if (TEST_SURFACE.has(n) || n === pluginClassName) ex.add(n); });
  m.exports = ex;
});

// ---------------------------------------------------------------------------
// Graph checks.
function sccs() {
  let index = 0;
  const stack = [], on = new Set(), idx = new Map(), low = new Map(), out = [];
  const strong = (v) => {
    idx.set(v, index); low.set(v, index); index++; stack.push(v); on.add(v);
    for (const w of modules.get(v).imports.keys()) {
      if (!idx.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const c = [];
      let w;
      do { w = stack.pop(); on.delete(w); c.push(w); } while (w !== v);
      out.push(c);
    }
  };
  for (const v of modules.keys()) if (!idx.has(v)) strong(v);
  return out;
}
const LAYER = (p) => {
  if (p === REST) return 9;
  if (p.startsWith("core/")) return 0;
  if (p.startsWith("integrations/")) return 2;
  if (p.startsWith("ui/")) return 3;
  if (p.startsWith("plugin/") || p === "main.js") return 4;
  return 1; // the money engine and its data: budget, transactions, debts, savings, …
};
const problems = [];
const cycles = sccs().filter((c) => c.length > 1);
cycles.forEach((c) => {
  const set = new Set(c);
  c.forEach((p) => modules.get(p).loadImports.forEach((q) => {
    if (set.has(q)) problems.push(`load-time import inside a cycle: ${p} needs ${q} while loading`);
  }));
});
modules.forEach((m) => {
  m.imports.forEach((names, from) => {
    if (m.path === REST || from === REST) return;
    if (LAYER(from) > LAYER(m.path)) problems.push(`layering: ${m.path} imports ${[...names].join(", ")} from ${from}`);
  });
  if (m.obsidian.size && LAYER(m.path) < 2 && m.path !== REST) problems.push(`obsidian in a pure module: ${m.path} uses ${[...m.obsidian].join(", ")}`);
});

function report() {
  const list = [...modules.values()].sort((a, b) => a.path.localeCompare(b.path));
  console.log(`${list.length} modules`);
  list.forEach((m) => {
    const n = m.units.filter((u) => u.kind !== "class-tail").length;
    const ln = m.units.reduce((s, u) => s + u.text.split("\n").length, 0);
    console.log(`  ${m.path.padEnd(44)} ${String(n).padStart(4)} units ${String(ln).padStart(6)} lines  imports ${m.imports.size}`);
  });
  console.log(`\ncycles: ${cycles.length}`);
  cycles.forEach((c) => {
    console.log(`  ${c.join("  ")}`);
    const set = new Set(c);
    c.forEach((p) => modules.get(p).imports.forEach((names, from) => {
      if (set.has(from)) console.log(`      ${p} -> ${from}: ${[...names].join(", ")}`);
    }));
  });
  console.log(`\nproblems: ${problems.length}`);
  problems.forEach((p) => console.log(`  ${p}`));
}
if (reportOnly) { report(); process.exit(problems.length ? 1 : 0); }

// ---------------------------------------------------------------------------
// Writing.
const rel = (from, to) => {
  let r = path.posix.relative(path.posix.dirname(from), to);
  if (!r.startsWith(".")) r = "./" + r;
  return r;
};
function nameList(keyword, names, tail) {
  const one = `${keyword} { ${names.join(", ")} }${tail};`;
  if (one.length <= 100) return one;
  const rows = [];
  let row = "";
  names.forEach((n) => {
    const next = row ? `${row}, ${n}` : n;
    if (next.length > 96) { rows.push(row + ","); row = n; } else row = next;
  });
  if (row) rows.push(row);
  return `${keyword} {\n${rows.map((r) => "  " + r).join("\n")}\n}${tail};`;
}
const order = (a, b) => a.localeCompare(b);
function callList(head, names, tail) {
  const one = head + names.join(", ") + tail;
  if (one.length <= 100) return one;
  const rows = [];
  let row = "";
  names.forEach((n) => {
    const next = row ? `${row}, ${n}` : n;
    if (next.length > 96) { rows.push(row + ","); row = n; } else row = next;
  });
  rows.push(row);
  return `${head.trimEnd()}\n${rows.map((r) => "  " + r).join("\n")}\n${tail}`;
}
// Only ever trims whole blank lines at a block's edges, never inside one: a
// template literal can hold blank lines that matter.
function trimLead(text) { return text.replace(/^([ \t]*\n)+/, ""); }
function trimTail(text) { return text.replace(/(\n[ \t]*)+$/, ""); }

function moduleText(m) {
  const out = [];
  const blocksBefore = [];
  const partSpec = Object.values(MAP.classes || {}).map((c) => c.parts[m.path]).find(Boolean);
  const desc = (MAP.modules[m.path] && MAP.modules[m.path].about) || (partSpec && partSpec.about) || (m.path === REST ? MAP.restAbout : null);
  if (desc) out.push(desc.trim().split("\n").map((l) => (l ? "// " + l : "//")).join("\n"), "");
  const imp = [];
  if (m.obsidian.size) imp.push(nameList("import", OBSIDIAN.filter((n) => m.obsidian.has(n)), ' from "obsidian"'));
  [...m.imports.keys()].sort(order).forEach((from) => {
    imp.push(nameList("import", [...m.imports.get(from)].sort(order), ` from "${rel(m.path, from)}"`));
  });
  if (imp.length) out.push(imp.join("\n"), "");
  if (m.mixinsModule) blocksBefore.push(MIXIN_SOURCE.trim());

  // Blocks in original order: plain units, and each part class at its first method.
  const blocks = blocksBefore;
  const seenPart = new Set();
  const comment = (t) => t.trim().split("\n").map((l) => (l ? "// " + l : "//")).join("\n");
  m.units.forEach((u) => {
    if (u.part) {
      if (seenPart.has(u.part)) return;
      seenPart.add(u.part);
      const members = m.parts.get(u.part);
      const doc = MAP.partDocs && MAP.partDocs[u.part];
      const head = (doc ? comment(doc) + "\n" : "") + `class ${u.part} {`;
      const body = members.map((x, i) => (i === 0 ? trimLead(x.text) : x.text)).join("\n");
      blocks.push(`${head}\n${body}\n}`);
      return;
    }
    if (u.kind === "class-tail") {
      blocks[blocks.length - 1] += "\n" + u.text;
      const spec = MAP.classes && MAP.classes[u.cls];
      if (spec) {
        const parts = Object.values(spec.parts).map((p) => p.name);
        blocks[blocks.length - 1] += `\n\n${spec.wire ? comment(spec.wire) + "\n" : ""}${callList(`addMethods(${u.cls}, `, parts, ");")}`;
      }
      return;
    }
    if (u.kind === "member") { blocks[blocks.length - 1] += "\n" + u.text; return; }
    blocks.push(u.text);
  });
  out.push(blocks.map((b) => trimTail(trimLead(b))).join("\n\n"));
  out.push("");
  const ex = [...m.exports].sort(order);
  if (ex.length) out.push(nameList("export", ex, ""));
  return out.join("\n") + "\n";
}

const MIXIN_SOURCE = `
// A class too big for one file keeps groups of its methods in other modules,
// each written as a plain class of methods. This copies them onto the real
// class, as non-enumerable properties, exactly as if they had been written in
// its body. None of these methods use super, which would bind differently.
function addMethods(target, ...parts) {
  for (const part of parts) {
    const methods = Object.getOwnPropertyDescriptors(part.prototype);
    delete methods.constructor;
    for (const name of Object.keys(methods)) {
      if (Object.prototype.hasOwnProperty.call(target.prototype, name)) {
        throw new Error(\`\${target.name}.\${name} is defined twice\`);
      }
    }
    Object.defineProperties(target.prototype, methods);
  }
  return target;
}
`;

fs.mkdirSync(outDir, { recursive: true });
modules.forEach((m) => {
  const file = path.join(outDir, m.path);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, moduleText(m));
});
// The entry point.
const pluginModule = owner.get(pluginClassName);
fs.writeFileSync(path.join(outDir, "main.js"), `${MAP.entryAbout.trim().split("\n").map((l) => (l ? "// " + l : "//")).join("\n")}
import { ${pluginClassName} } from "${rel("main.js", pluginModule)}";

module.exports = ${pluginClassName};
`);
fs.writeFileSync(path.join(outDir, "package.json"), '{\n  "type": "module"\n}\n');
report();
