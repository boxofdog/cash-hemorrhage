// One-time migration tool, kept so the refactor can be reviewed.
//
//   node tools/migration/split-styles.js <styles.css> <out-dir>
//
// Cuts the old single stylesheet into parts at its section comments, in the
// order they were written. The build joins src/styles/*.css in file-name
// order, so the result is the same stylesheet byte for byte and no rule moves
// relative to another (the cascade depends on that order). Each cut must fall
// between top-level rules, outside any block or comment.
"use strict";
const fs = require("fs");
const path = require("path");

const [cssPath, outDir] = process.argv.slice(2);
const css = fs.readFileSync(cssPath, "utf8");
const lines = css.split("\n");

// First line of each part, and its name.
const PARTS = [
  [1, "01-dashboard.css"],
  [564, "02-recent-transactions.css"],
  [624, "03-modals.css"],
  [691, "04-settings.css"],
  [832, "05-action-bar.css"],
  [865, "06-debts.css"],
  [1071, "07-apply-payment.css"],
  [1106, "08-subscriptions.css"],
  [1255, "09-tabs-and-sections.css"],
  [1465, "10-progress-bars.css"],
  [1552, "11-hover.css"],
  [1603, "12-chart-polish.css"],
  [1696, "13-refinements.css"],
  [1767, "14-goal-contributions.css"],
  [1818, "15-target-tuner.css"],
  [1879, "16-pie-sizing.css"],
  [1892, "17-narrow-layouts.css"],
  [2034, "18-touch.css"],
  [2118, "19-launcher.css"],
  [2172, "20-relocation-mode.css"],
  [2385, "21-trend-chart.css"],
  [2624, "22-portfolio.css"],
  [2865, "23-settings-lists-and-matching.css"],
  [2938, "24-layout-primitives.css"],
  [3061, "25-form-inputs.css"],
  [3108, "26-debt-chart.css"],
  [3158, "27-transactions-tab.css"],
  [3340, "28-bank-sync.css"],
  [3410, "29-paycheck-deposits.css"],
  [3434, "30-capped-funds.css"],
  [3623, "31-later-additions.css"]
];

// Brace depth and comment state at the start of every line.
const atLine = [];
let depth = 0, inComment = false, quote = null;
for (let i = 0; i < lines.length; i++) {
  atLine.push({ depth, inComment, quote });
  const l = lines[i] + "\n";
  for (let j = 0; j < l.length; j++) {
    const c = l[j], n = l[j + 1];
    if (inComment) { if (c === "*" && n === "/") { inComment = false; j++; } continue; }
    if (quote) { if (c === "\\") j++; else if (c === quote) quote = null; continue; }
    if (c === "/" && n === "*") { inComment = true; j++; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === "{") depth++;
    if (c === "}") depth--;
  }
}
const problems = [];
PARTS.forEach(([line, name]) => {
  const s = atLine[line - 1];
  if (s.depth !== 0 || s.inComment || s.quote) problems.push(`${name}: line ${line} is inside a block or comment`);
  if (!/^\/\*/.test(lines[line - 1]) && line !== 1) problems.push(`${name}: line ${line} doesn't start a section comment`);
});
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }

const texts = PARTS.map(([line], i) => {
  const end = i + 1 < PARTS.length ? PARTS[i + 1][0] - 1 : lines.length;
  return lines.slice(line - 1, end).join("\n") + (i + 1 < PARTS.length ? "\n" : "");
});
if (texts.join("") !== css) { console.error("the parts don't join back into the original"); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });
PARTS.forEach(([, name], i) => fs.writeFileSync(path.join(outDir, name), texts[i]));
console.log(`${PARTS.length} parts; joined in file-name order they are the original stylesheet, byte for byte.`);
