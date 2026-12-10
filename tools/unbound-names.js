// Prints, as JSON, the names a module reads without declaring or importing
// them (its globals, and any name it forgot to import). tools/mutate.py runs
// it before and after each mutation: a mutation that adds such a name is
// INVALID, since its line would only die of a ReferenceError.
//
//   node tools/unbound-names.js src/core/money.js
const fs = require("fs");
const { unboundNames } = require("./scope.js");
const file = process.argv[2];
const isModule = !/\.cjs$/.test(file) && /(^|[\\/])src[\\/]/.test(file);
process.stdout.write(JSON.stringify([...unboundNames(fs.readFileSync(file, "utf8"), { module: isModule })].sort()));
