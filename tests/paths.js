// Every path the tests and tools use, relative to the repo root. Set BT_MAIN to
// point the harness at a different main.js (a branch copy, a baseline).
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "src");

// Every .js module under src/, in a fixed order. src/main.js is the build's
// entry point (its one line of CommonJS is for the bundle), so it's left out.
function sourceModules() {
  const out = [];
  (function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).forEach((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".js") && p !== path.join(SRC, "main.js")) out.push(p);
    });
  })(SRC);
  return out;
}

module.exports = {
  ROOT,
  // The built plugin, or another single-file copy when BT_MAIN says so.
  MAIN: process.env.BT_MAIN ? path.resolve(process.env.BT_MAIN) : path.join(ROOT, "main.js"),
  STYLES: path.join(ROOT, "styles.css"),
  SRC,
  TESTS: __dirname,
  FIXTURES: path.join(__dirname, "fixtures"),
  BASELINES: path.join(__dirname, "baselines"),
  TOOLS: path.join(ROOT, "tools"),
  PREVIEWS: path.join(ROOT, "tools", "previews"),
  // Screenshots and other throwaway output. Git-ignored.
  OUT: path.join(ROOT, ".preview"),
  // Set by run-tests.js when there's no Playwright/Chromium to drive.
  noBrowser: () => !!process.env.BT_NO_BROWSER,
  // Playwright's launch options. PW_EXECUTABLE points at a Chromium to use when
  // Playwright's own download isn't installed (e.g. a preinstalled browser).
  browserLaunchOptions: () => (process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : {}),
  // Whether "the current code" means the modules in src/ (the default) or a
  // built file: BT_DIST=1 tests the built main.js, BT_MAIN another copy.
  fromSource: () => !process.env.BT_DIST && !process.env.BT_MAIN,
  sourceModules,
  // The source as one text, for the tests that check what the code says (a
  // comment, a guard, a method's body). The built main.js has no comments and
  // esbuild's own layout, so those checks always read src/.
  sourceText: () => sourceModules().map((f) => fs.readFileSync(f, "utf8")).join("\n")
};
