// Prints, as JSON, the names a module reads that exist nowhere: not declared
// or imported by the module, not a JavaScript global, and not a global the
// old single-file plugin already read (document, window, …). tools/mutate.py
// runs it before and after each mutation: a mutation that adds such a name is
// INVALID, since its line would only die of a ReferenceError.
//
//   node tools/unbound-names.js src/core/money.js
const fs = require("fs");
const path = require("path");
const { unboundNames } = require("./scope.js");
const file = process.argv[2];
const isModule = /(^|[\\/])src[\\/]/.test(file) && !/\.cjs$/.test(file);
const OLD = path.join(__dirname, "..", "tests", "baselines", "main.modular-before.js");
const known = unboundNames(fs.readFileSync(OLD, "utf8"));
const missing = [...unboundNames(fs.readFileSync(file, "utf8"), { module: isModule })]
  .filter((n) => !(n in globalThis) && !known.has(n));
process.stdout.write(JSON.stringify(missing.sort()));
