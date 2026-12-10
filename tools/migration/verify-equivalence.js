// Proves the modular src/ is the old single-file main.js rearranged, nothing more.
//
//   node tools/migration/verify-equivalence.js tests/baselines/main.modular-before.js src
//
// Every top-level function, constant and variable of the old file must appear
// in exactly one module, character for character. Every class must keep its
// name and superclass, and every one of its methods must appear exactly once,
// character for character, either in its body or in a part attached to it with
// addMethods(). Anything else in src/ must be glue: import and export lists, the
// part classes themselves, the addMethods() calls and their helper, and the
// entry point's module.exports line.
//
// It holds for the refactor commit. Once the code changes after that, it no
// longer will, and isn't meant to.
"use strict";
const fs = require("fs");
const path = require("path");
const acorn = require("acorn");

const [oldPath, srcDir] = process.argv.slice(2);
if (!oldPath || !srcDir) {
  console.error("usage: verify-equivalence.js <old-main.js> <src-dir>");
  process.exit(2);
}
const problems = [];
const text = (src, n) => src.slice(n.start, n.end);

// ---- the old file
const oldSrc = fs.readFileSync(oldPath, "utf8");
const oldAst = acorn.parse(oldSrc, { ecmaVersion: "latest", sourceType: "script" });
const want = { decls: new Map(), classes: new Map() };
let obsidianNames = null;
oldAst.body.forEach((s, i) => {
  if (i === 0 && /require\("obsidian"\)/.test(text(oldSrc, s))) {
    obsidianNames = s.declarations[0].id.properties.map((p) => p.key.name);
    return;
  }
  let cls = s.type === "ClassDeclaration" ? s : null;
  if (s.type === "ExpressionStatement" && s.expression.type === "AssignmentExpression" && s.expression.right.type === "ClassExpression") {
    cls = s.expression.right;
  }
  if (cls) {
    want.classes.set(cls.id.name, {
      superClass: cls.superClass ? text(oldSrc, cls.superClass) : null,
      members: new Map(cls.body.body.map((m) => [m.key.name, text(oldSrc, m)]))
    });
    return;
  }
  const names = s.type === "FunctionDeclaration" ? [s.id.name] : s.declarations.map((d) => d.id.name);
  want.decls.set(names.join(","), text(oldSrc, s));
});

// ---- the new modules
const files = [];
(function walk(dir) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".js")) files.push(p);
  });
})(srcDir);

const got = { decls: new Map(), classes: new Map(), parts: new Map() };
const attach = []; // [className, partNames]
const glue = { imports: 0, exportLists: 0, addMethods: 0, entry: 0, helper: 0 };
files.forEach((file) => {
  const src = fs.readFileSync(file, "utf8");
  const rel = path.relative(srcDir, file);
  let ast;
  try {
    ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "module", allowReturnOutsideFunction: false });
  } catch (e) {
    problems.push(`${rel}: doesn't parse: ${e.message}`);
    return;
  }
  ast.body.forEach((s) => {
    const t = text(src, s);
    if (s.type === "ImportDeclaration") {
      glue.imports++;
      if (s.source.value === "obsidian") {
        s.specifiers.forEach((sp) => {
          if (!obsidianNames.includes(sp.imported.name) || sp.local.name !== sp.imported.name) problems.push(`${rel}: unexpected obsidian import ${sp.imported.name}`);
        });
      }
      s.specifiers.forEach((sp) => { if (sp.type !== "ImportSpecifier" || sp.local.name !== sp.imported.name) problems.push(`${rel}: renamed or namespace import`); });
      return;
    }
    if (s.type === "ExportNamedDeclaration" && !s.declaration && !s.source) {
      glue.exportLists++;
      s.specifiers.forEach((sp) => { if (sp.local.name !== sp.exported.name) problems.push(`${rel}: renamed export ${sp.local.name}`); });
      return;
    }
    if (s.type === "ExpressionStatement" && s.expression.type === "CallExpression" && s.expression.callee.name === "addMethods") {
      glue.addMethods++;
      const [target, ...parts] = s.expression.arguments.map((a) => a.name);
      attach.push([target, parts, rel]);
      return;
    }
    if (rel === "main.js" && /^module\.exports = \w+;$/.test(t)) { glue.entry++; return; }
    if (rel === path.join("core", "mixins.js") && s.type === "FunctionDeclaration" && s.id.name === "addMethods") { glue.helper++; return; }
    if (s.type === "ClassDeclaration") {
      const entry = { file: rel, superClass: s.superClass ? text(src, s.superClass) : null, members: new Map() };
      s.body.body.forEach((m) => {
        if (entry.members.has(m.key.name)) problems.push(`${rel}: ${s.id.name}.${m.key.name} twice`);
        entry.members.set(m.key.name, text(src, m));
      });
      if (want.classes.has(s.id.name)) {
        if (got.classes.has(s.id.name)) problems.push(`class ${s.id.name} declared twice`);
        got.classes.set(s.id.name, entry);
      } else {
        if (entry.superClass) problems.push(`${rel}: part class ${s.id.name} extends something`);
        got.parts.set(s.id.name, entry);
      }
      return;
    }
    if (s.type === "FunctionDeclaration" || s.type === "VariableDeclaration") {
      const names = s.type === "FunctionDeclaration" ? [s.id.name] : s.declarations.map((d) => d.id.name);
      const key = names.join(",");
      if (got.decls.has(key)) problems.push(`${key} declared twice (${got.decls.get(key).file}, ${rel})`);
      got.decls.set(key, { file: rel, text: t });
      return;
    }
    problems.push(`${rel}: unexpected statement: ${t.slice(0, 80)}`);
  });
});

// ---- compare
want.decls.forEach((t, key) => {
  const g = got.decls.get(key);
  if (!g) problems.push(`missing: ${key}`);
  else if (g.text !== t) problems.push(`changed: ${key} (${g.file})`);
});
got.decls.forEach((g, key) => { if (!want.decls.has(key)) problems.push(`new declaration: ${key} (${g.file})`); });

const partsOf = new Map();
attach.forEach(([target, parts, rel]) => {
  if (!want.classes.has(target)) problems.push(`${rel}: addMethods on ${target}, which isn't an original class`);
  parts.forEach((p) => {
    if (!got.parts.has(p)) problems.push(`${rel}: addMethods part ${p} isn't a part class`);
    if (partsOf.has(p)) problems.push(`part ${p} attached twice`);
    partsOf.set(p, target);
  });
});
got.parts.forEach((_, p) => { if (!partsOf.has(p)) problems.push(`part class ${p} is never attached`); });

let methods = 0;
want.classes.forEach((w, name) => {
  const g = got.classes.get(name);
  if (!g) { problems.push(`missing class: ${name}`); return; }
  if (g.superClass !== w.superClass) problems.push(`class ${name}: superclass ${g.superClass} vs ${w.superClass}`);
  const have = new Map(g.members);
  got.parts.forEach((p, pname) => {
    if (partsOf.get(pname) !== name) return;
    p.members.forEach((t, m) => {
      if (m === "constructor") problems.push(`part ${pname} has a constructor`);
      if (have.has(m)) problems.push(`${name}.${m} defined twice`);
      have.set(m, t);
    });
  });
  w.members.forEach((t, m) => {
    methods++;
    if (!have.has(m)) problems.push(`missing method: ${name}.${m}`);
    else if (have.get(m) !== t) problems.push(`changed method: ${name}.${m}`);
  });
  have.forEach((_, m) => { if (!w.members.has(m)) problems.push(`new method: ${name}.${m}`); });
});
got.classes.forEach((_, n) => { if (!want.classes.has(n)) problems.push(`new class: ${n}`); });
if (glue.entry !== 1) problems.push(`expected one module.exports line in main.js, found ${glue.entry}`);

console.log(`${files.length} modules; ${want.decls.size} declarations and ${want.classes.size} classes (${methods} methods) in the old file`);
console.log(`glue: ${glue.imports} import lists, ${glue.exportLists} export lists, ${got.parts.size} part classes, ${glue.addMethods} addMethods calls, ${glue.helper} helper, ${glue.entry} module.exports line`);
if (problems.length) {
  console.log(`\n${problems.length} problem(s):\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("Identical: every declaration and method is present once, unchanged, and nothing else was added.");
