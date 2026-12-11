// Screenshot of the question Enter Paycheck asks when a paycheck comes early,
// rendered from the plugin's own IrregularPaycheckModal in Obsidian's setting DOM.
const P = require("../../tests/paths.js");
const fs = require("fs");
const path = require("path");
const H = require(P.TESTS + "/harness.js");
const OUT = P.OUT + "/shots-irregular";
fs.mkdirSync(OUT, { recursive: true });
const css = fs.readFileSync(P.STYLES, "utf8");
const PREVIEW = fs.readFileSync(P.PREVIEWS + "/preview.js", "utf8");
const THEME = PREVIEW.slice(PREVIEW.indexOf("const THEME = `") + 15, PREVIEW.indexOf("`;\n\nfunction makeView"));
const SYNC = fs.readFileSync(P.PREVIEWS + "/preview-sync.js", "utf8");
const grab = (name) => { const a = SYNC.indexOf(`const ${name} = \``) + name.length + 10; return SYNC.slice(a, SYNC.indexOf("`;", a)); };
const OBSIDIAN_CSS = grab("OBSIDIAN_CSS");
const OBSIDIAN_JS = grab("OBSIDIAN_JS");
const fns = ["formatShortDate", "formatChartDate", "todayLocal", "toLocalISO"].map((n) => (H[n] ? H[n].toString() : `/* ${n} missing */`)).join("\n");
// Built, the class prints unnamed and with esbuild's import prefix; from src/,
// as written. Either works once it's named and the prefix dropped.
const MODAL = `const IrregularPaycheckModal = ${H.IrregularPaycheckModal.toString().replace(/import_obsidian\d*\./g, "")};`;
// Paid every 2 weeks on Mondays; this one came the Friday before.
const B = { cadence: "biweekly", anchor_date: "2026-11-30" };
const choices = H.irregularPaycheck({ schedule: B, running: { paycheckAmount: 1600, periodStartStr: "2026-11-30", nextPaydayStr: "2026-12-14", enteredOn: "2026-11-30" }, todayStr: "2026-12-11" });
const body = `<div class="modal" id="modal"></div>
<script>${OBSIDIAN_JS}
${fns}
${MODAL}
const m = new IrregularPaycheckModal({}, ${JSON.stringify(choices)}, () => {});
m.onOpen();
</script>`;

(async () => {
  const { chromium } = require("playwright");
  const browser = await chromium.launch(P.browserLaunchOptions());
  for (const [name, width, scheme] of [["dark", 1000, "dark"], ["light", 1000, "light"], ["mobile", 390, "dark"]]) {
    const page = await browser.newPage({ viewport: { width, height: 700 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${THEME}\n${css}\n${OBSIDIAN_CSS}</style></head><body class="theme-${scheme}">${body}</body></html>`);
    await page.waitForTimeout(200);
    const file = path.join(OUT, `irregular-${name}.png`);
    await page.screenshot({ path: file, fullPage: true });
    const m = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      buttons: [...document.querySelectorAll("#modal button")].map((b) => {
        const r = b.getBoundingClientRect();
        return { text: b.textContent, inside: r.right <= window.innerWidth + 0.5 && r.left >= 0 };
      })
    }));
    console.log(path.basename(file), errors.length ? "ERRORS " + JSON.stringify(errors) : "", JSON.stringify(m));
    await page.close();
  }
  await browser.close();
})();
