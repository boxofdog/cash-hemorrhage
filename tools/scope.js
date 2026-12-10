// Scope analysis: which names a piece of code reads that it doesn't declare
// itself, and which of those reads run at load time. Used by the migration
// tools, by tests/test-build.js (the bundle may read no global the old single
// file didn't) and by tools/mutate.py (a mutation may not introduce a name its
// module doesn't have).
const acorn = require("acorn");

function parse(src, { module = false } = {}) {
  return acorn.parse(src, { ecmaVersion: "latest", sourceType: module ? "module" : "script", locations: true, allowHashBang: true });
}

// Names a pattern binds.
function patternNames(p, out = []) {
  if (!p) return out;
  switch (p.type) {
    case "Identifier": out.push(p.name); break;
    case "ObjectPattern": p.properties.forEach((q) => patternNames(q.type === "RestElement" ? q.argument : q.value, out)); break;
    case "ArrayPattern": p.elements.forEach((e) => e && patternNames(e, out)); break;
    case "RestElement": patternNames(p.argument, out); break;
    case "AssignmentPattern": patternNames(p.left, out); break;
  }
  return out;
}

function topNames(stmt) {
  if (stmt.type === "FunctionDeclaration" || stmt.type === "ClassDeclaration") return [stmt.id.name];
  if (stmt.type === "VariableDeclaration") return stmt.declarations.flatMap((d) => patternNames(d.id));
  return [];
}

// Walks a node, reporting every free identifier reference relative to the
// given top-level names: { name, node, loadTime, write }.
function freeRefs(node, isTop) {
  const refs = [];
  // scope: { names:Set, parent, fn:bool }
  function hoistVars(body, scope) {
    // var declarations and function declarations inside a function body hoist.
    (function walk(n, inNestedFn) {
      if (!n || typeof n.type !== "string") return;
      if (n.type === "VariableDeclaration" && n.kind === "var") n.declarations.forEach((d) => patternNames(d.id).forEach((x) => scope.names.add(x)));
      if (n.type === "FunctionDeclaration" || n.type === "FunctionExpression" || n.type === "ArrowFunctionExpression" || n.type === "ClassDeclaration" || n.type === "ClassExpression") {
        return;
      }
      for (const k of Object.keys(n)) {
        if (k === "loc" || k === "start" || k === "end") continue;
        const v = n[k];
        if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === "string" && walk(c));
        else if (v && typeof v.type === "string") walk(v);
      }
    })(body);
  }
  function blockDecls(stmts, scope) {
    stmts.forEach((s) => {
      if (s.type === "VariableDeclaration" && s.kind !== "var") s.declarations.forEach((d) => patternNames(d.id).forEach((x) => scope.names.add(x)));
      if (s.type === "ClassDeclaration") scope.names.add(s.id.name);
      if (s.type === "FunctionDeclaration") scope.names.add(s.id.name);
    });
  }
  function declared(name, scope) {
    for (let s = scope; s; s = s.parent) if (s.names.has(name)) return true;
    return false;
  }
  function ref(id, scope, loadTime, write) {
    if (!declared(id.name, scope)) refs.push({ name: id.name, node: id, loadTime, write });
  }
  function fn(n, scope) {
    const s = { names: new Set(), parent: scope };
    if (n.type === "FunctionExpression" && n.id) s.names.add(n.id.name);
    n.params.forEach((p) => patternNames(p).forEach((x) => s.names.add(x)));
    if (n.body.type === "BlockStatement") {
      hoistVars(n.body, s);
      blockDecls(n.body.body, s);
    }
    n.params.forEach((p) => visitPattern(p, s, false, true));
    if (n.body.type === "BlockStatement") n.body.body.forEach((x) => visit(x, s, false));
    else visit(n.body, s, false);
  }
  // Defaults and computed keys inside a binding pattern are expressions.
  function visitPattern(p, scope, lt, binding) {
    if (!p) return;
    switch (p.type) {
      case "Identifier": if (!binding) ref(p, scope, lt, true); break;
      case "ObjectPattern": p.properties.forEach((q) => {
        if (q.type === "RestElement") visitPattern(q.argument, scope, lt, binding);
        else { if (q.computed) visit(q.key, scope, lt); visitPattern(q.value, scope, lt, binding); }
      }); break;
      case "ArrayPattern": p.elements.forEach((e) => e && visitPattern(e, scope, lt, binding)); break;
      case "RestElement": visitPattern(p.argument, scope, lt, binding); break;
      case "AssignmentPattern": visitPattern(p.left, scope, lt, binding); visit(p.right, scope, lt); break;
      case "MemberExpression": visit(p, scope, lt); break;
    }
  }
  function cls(n, scope, lt) {
    const s = { names: new Set(), parent: scope };
    if (n.id) s.names.add(n.id.name);
    if (n.superClass) visit(n.superClass, s, lt);
    n.body.body.forEach((m) => {
      if (m.computed) visit(m.key, s, lt);
      if (m.type === "MethodDefinition") fn(m.value, s);
      else if (m.type === "PropertyDefinition") { if (m.value) visit(m.value, { names: new Set(), parent: s }, m.static ? lt : false); }
      else if (m.type === "StaticBlock") { const b = { names: new Set(), parent: s }; blockDecls(m.body, b); m.body.forEach((x) => visit(x, b, lt)); }
    });
  }
  function visit(n, scope, lt) {
    if (!n) return;
    switch (n.type) {
      case "Identifier": ref(n, scope, lt, false); return;
      case "FunctionDeclaration": fn(n, scope); return;
      case "FunctionExpression": case "ArrowFunctionExpression": fn(n, scope); return;
      case "ClassDeclaration": case "ClassExpression": cls(n, scope, lt); return;
      case "VariableDeclaration": n.declarations.forEach((d) => { visitPattern(d.id, scope, lt, true); if (d.init) visit(d.init, scope, lt); }); return;
      case "BlockStatement": case "StaticBlock": { const s = { names: new Set(), parent: scope }; blockDecls(n.body, s); n.body.forEach((x) => visit(x, s, lt)); return; }
      case "ForStatement": case "ForInStatement": case "ForOfStatement": {
        const s = { names: new Set(), parent: scope };
        const init = n.init || n.left;
        if (init && init.type === "VariableDeclaration" && init.kind !== "var") init.declarations.forEach((d) => patternNames(d.id).forEach((x) => s.names.add(x)));
        if (n.type === "ForStatement") { visit(n.init, s, lt); visit(n.test, s, lt); visit(n.update, s, lt); }
        else { if (n.left.type === "VariableDeclaration") visit(n.left, s, lt); else visitPattern(n.left, s, lt, false); visit(n.right, s, lt); }
        visit(n.body, s, lt);
        return;
      }
      case "CatchClause": { const s = { names: new Set(), parent: scope }; if (n.param) patternNames(n.param).forEach((x) => s.names.add(x)); visit(n.body, s, lt); return; }
      case "SwitchStatement": { visit(n.discriminant, scope, lt); const s = { names: new Set(), parent: scope }; n.cases.forEach((c) => blockDecls(c.consequent, s)); n.cases.forEach((c) => { visit(c.test, s, lt); c.consequent.forEach((x) => visit(x, s, lt)); }); return; }
      case "MemberExpression": visit(n.object, scope, lt); if (n.computed) visit(n.property, scope, lt); return;
      case "Property": if (n.computed) visit(n.key, scope, lt); if (n.shorthand) visit(n.value, scope, lt); else visit(n.value, scope, lt); return;
      case "MethodDefinition": case "PropertyDefinition": return; // handled in cls
      case "LabeledStatement": visit(n.body, scope, lt); return;
      case "BreakStatement": case "ContinueStatement": return;
      case "AssignmentExpression": if (n.left.type === "Identifier") ref(n.left, scope, lt, true); else visitPattern(n.left, scope, lt, false); visit(n.right, scope, lt); return;
      case "UpdateExpression": if (n.argument.type === "Identifier") ref(n.argument, scope, lt, true); else visit(n.argument, scope, lt); return;
      case "MetaProperty": return;
      case "ExportNamedDeclaration": case "ImportDeclaration": return;
    }
    for (const k of Object.keys(n)) {
      if (k === "loc" || k === "start" || k === "end" || k === "type") continue;
      const v = n[k];
      if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === "string" && visit(c, scope, lt));
      else if (v && typeof v.type === "string") visit(v, scope, lt);
    }
  }
  const top = { names: new Set(), parent: null };
  visit(node, top, true);
  return refs;
}

// The names a whole script or module reads without declaring or importing
// them: its globals, plus any name it forgot to import.
function unboundNames(src, { module = false } = {}) {
  const ast = parse(src, { module });
  const bound = new Set();
  ast.body.forEach((s) => {
    topNames(s).forEach((n) => bound.add(n));
    if (s.type === "ImportDeclaration") s.specifiers.forEach((sp) => bound.add(sp.local.name));
    // module.exports = class Name {…}: Name is bound inside, not here.
  });
  return new Set(freeRefs(ast).map((r) => r.name).filter((n) => !bound.has(n)));
}

module.exports = { parse, topNames, freeRefs, patternNames, unboundNames };
