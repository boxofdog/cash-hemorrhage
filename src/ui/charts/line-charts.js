// The debt and portfolio line charts, and pointing at a point on them.

import { formatChartDate, monthLabel, toLocalISO } from "../../core/dates.js";
import { detectLevelShift } from "../../debts/history.js";
import { escapeAttr, formatChartMoney, nearestIndexByX } from "./format.js";

function buildDebtChart(history, projection, opts = {}) {
  const W = 640;
  const H = 220;
  const PAD = { top: 16, right: 16, bottom: 30, left: 58 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  if (!history || history.length === 0) return null;

  const toDays = (d) => Math.round(new Date(`${d}T00:00:00`).getTime() / 86400000);
  const pts = history.map((h) => ({ x: toDays(h.date), y: h.total_debt, date: h.date }));

  let projPts = [];
  if (projection && projection.zeroDate && projection.perDay > 0) {
    const last = pts[pts.length - 1];
    projPts = [
      { x: last.x, y: last.y, date: last.date },
      { x: toDays(projection.zeroDate), y: 0, date: projection.zeroDate }
    ];
  }

  const allX = pts.concat(projPts).map((p) => p.x);
  const allY = pts.concat(projPts).map((p) => p.y);
  const minX = Math.min(...allX);
  const maxX = Math.max(...allX);
  const dataMax = Math.max(...allY, 1);
  // Zoomed, the axis fits the line (with a little air) instead of running down
  // to $0, which is what makes a few weeks of paydown visible. Not the default:
  // a chart that doesn't start at zero should be asked for.
  let minY = 0;
  let maxY = dataMax;
  // With a big step in the line, the axis fits the longer side of it and the
  // other side is drawn on the edge (hollow, with its real figure), so one new
  // debt doesn't shrink everything before it.
  let shift = null;
  if (opts.zoom) {
    shift = projPts.length ? null : detectLevelShift(pts.map((p) => p.y));
    const core = shift ? (shift.coreBefore ? pts.slice(0, shift.index) : pts.slice(shift.index)).map((p) => p.y) : allY;
    const coreHi = Math.max(...core);
    const lo = Math.min(...core);
    const pad = (coreHi - lo) * 0.12 || coreHi * 0.1 || 1;
    minY = Math.max(0, lo - pad);
    maxY = coreHi + pad;
  }
  const isClipped = (p) => !!shift && (p.y > maxY || p.y < minY);

  const spanX = maxX - minX || 1;
  const sx = (x) => PAD.left + ((x - minX) / spanX) * plotW;
  const sy = (y) => PAD.top + plotH - ((Math.min(Math.max(y, minY), maxY) - minY) / (maxY - minY || 1)) * plotH;

  const line = (arr) => arr.map((p, i) => `${i === 0 ? "M" : "L"} ${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(" ");

  // y gridlines at 0 / 50% / 100%
  const yTicks = [minY, (minY + maxY) / 2, maxY];
  const grid = yTicks
    .map(
      (v) =>
        `<line x1="${PAD.left}" y1="${sy(v).toFixed(1)}" x2="${W - PAD.right}" y2="${sy(v).toFixed(1)}" stroke="var(--background-modifier-border)" stroke-width="1"/>` +
        `<text x="${PAD.left - 8}" y="${(sy(v) + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--text-muted)">$${Math.round(v).toLocaleString()}</text>`
    )
    .join("");

  const fmtDate = opts.xLabel || ((d) => d.slice(5)); // MM-DD
  const xLabels =
    `<text x="${PAD.left}" y="${H - 10}" font-size="10" fill="var(--text-muted)">${fmtDate(history[0].date)}</text>` +
    (projPts.length
      ? `<text x="${W - PAD.right}" y="${H - 10}" text-anchor="end" font-size="10" fill="var(--text-muted)">${fmtDate(projPts[1].date)} (proj.)</text>`
      : `<text x="${W - PAD.right}" y="${H - 10}" text-anchor="end" font-size="10" fill="var(--text-muted)">${fmtDate(history[history.length - 1].date)}</text>`);

  const projPath = projPts.length
    ? `<path d="${line(projPts)}" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-dasharray="5 4" opacity="0.8"/>`
    : "";

  const solid =
    pts.length > 1
      ? `<path d="${line(pts)}" fill="none" stroke="var(--text-accent, #7b6cd9)" stroke-width="2.5" stroke-linejoin="round"/>`
      : "";

  // Each point carries its own date and exact value for the hover layer
  // (enableChartHover). The projected payoff gets an unpainted marker so the
  // crosshair can land on it too.
  const dots = pts
    .map(
      (p) =>
        `<circle class="budget-chart-pt${isClipped(p) ? " budget-chart-pt-off" : ""}" cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="3" ` +
        (isClipped(p) ? `fill="var(--background-primary)" stroke="var(--text-accent, #7b6cd9)" stroke-width="2"` : `fill="var(--text-accent, #7b6cd9)"`) +
        ` data-date="${p.date}" data-value="${p.y.toFixed(2)}"` +
        (opts.pointLabel ? ` data-label="${escapeAttr(opts.pointLabel(p.date))}"` : "") +
        "/>"
    )
    .join("");
  // The off-scale side says where it really is, once: the latest such point.
  const off = pts.filter(isClipped);
  const offNote = off.length
    ? (() => {
        const p = off[off.length - 1];
        const up = p.y > maxY;
        const x = Math.min(Math.max(sx(p.x) - 8, PAD.left + 40), W - PAD.right);
        const y = up ? PAD.top + 14 : PAD.top + plotH - 8;
        return `<text class="budget-chart-off" x="${x.toFixed(1)}" y="${y}" text-anchor="end" font-size="10" fill="var(--text-muted)">${up ? "\u2191" : "\u2193"} $${Math.round(p.y).toLocaleString()}</text>`;
      })()
    : "";
  const projMark = projPts.length
    ? `<circle class="budget-chart-pt" cx="${sx(projPts[1].x).toFixed(1)}" cy="${sy(0).toFixed(1)}" r="0" data-date="${projPts[1].date}" data-value="0.00" data-projected="1"/>`
    : "";

  // Drawn last so it sits over everything and takes the pointer; padded a little
  // past the plot so the first and last points are easy to reach.
  const focusLayer =
    `<g class="budget-chart-focus" visibility="hidden" pointer-events="none">` +
    `<line class="budget-chart-guide" x1="0" x2="0" y1="${PAD.top}" y2="${(PAD.top + plotH).toFixed(1)}" stroke="var(--text-faint, var(--text-muted))" stroke-width="1"/>` +
    `<circle class="budget-chart-ring" cx="0" cy="0" r="5.5" fill="var(--background-primary)" stroke="var(--text-accent, #7b6cd9)" stroke-width="2.5"/>` +
    `</g>`;
  const hit = `<rect class="budget-chart-hit" x="${PAD.left - 10}" y="${PAD.top}" width="${plotW + 20}" height="${plotH}" fill="transparent" pointer-events="all"/>`;

  const first = pts[0];
  const last = pts[pts.length - 1];
  const label =
    (opts.ariaLabel
      ? opts.ariaLabel(first, last)
      : `Total debt, ${first.date} to ${last.date}: $${first.y.toFixed(2)} to $${last.y.toFixed(2)}.`) +
    " Use the arrow keys to read each point.";

  return (
    `<svg class="budget-debt-chart${opts.cls ? " " + opts.cls : ""}" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet" tabindex="0" role="img" aria-label="${label}">` +
    `${grid}${projPath}${solid}${dots}${offNote}${projMark}${xLabels}${focusLayer}${hit}</svg>`
  );
}

// The Portfolio tab's value over time: the debt chart's line, crosshair and
// readout, with each point at the end of its month — the value is each
// account's latest statement as of then — and read out as the month.
function buildPortfolioChart(history) {
  if (!history || !history.length) return null;
  const monthEnd = (mk) => {
    const [y, m] = mk.split("-").map(Number);
    return toLocalISO(new Date(y, m, 0));
  };
  const short = (iso) => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${months[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
  };
  return buildDebtChart(
    history.map((p) => ({ date: monthEnd(p.month), total_debt: p.value })),
    null,
    {
      cls: "budget-pf-chart",
      xLabel: short,
      pointLabel: (d) => `End of ${monthLabel(d.slice(0, 7))}`,
      ariaLabel: (first, last) =>
        `Combined investment value, ${monthLabel(first.date.slice(0, 7))} to ${monthLabel(last.date.slice(0, 7))}: ` +
        `$${first.y.toFixed(2)} to $${last.y.toFixed(2)}.`
    }
  );
}

// Crosshair and readout for the debt chart. Hover anywhere over the plot and it
// snaps to the nearest date; nobody should have to land a cursor on a 6px dot
// and wait for the browser's own tooltip to read a number. A tap or drag works
// the same on touch, and the chart takes keyboard focus — arrow keys step
// through the points, Home/End jump to the ends, Escape clears.
//
// Standard DOM only, no Obsidian helpers, so it runs unchanged in a plain
// browser. Returns null when there's nothing to attach to.
function enableChartHover(wrap) {
  const svg = wrap && typeof wrap.querySelector === "function" ? wrap.querySelector("svg") : null;
  if (!svg) return null;
  const focus = svg.querySelector(".budget-chart-focus");
  const guide = svg.querySelector(".budget-chart-guide");
  const ring = svg.querySelector(".budget-chart-ring");
  const hit = svg.querySelector(".budget-chart-hit");
  const marks = Array.from(svg.querySelectorAll(".budget-chart-pt"));
  if (!focus || !guide || !ring || !hit || marks.length === 0) return null;

  const pts = marks.map((m) => ({
    x: Number(m.getAttribute("cx")),
    y: Number(m.getAttribute("cy")),
    date: m.getAttribute("data-date"),
    label: m.getAttribute("data-label"),
    value: Number(m.getAttribute("data-value")),
    projected: m.getAttribute("data-projected") === "1"
  }));
  const lastActual = pts.reduce((k, p, i) => (p.projected ? k : i), 0);

  const doc = wrap.ownerDocument;
  const tip = doc.createElement("div");
  tip.className = "budget-chart-tip";
  tip.setAttribute("aria-live", "polite");
  const valueEl = doc.createElement("div");
  valueEl.className = "budget-chart-tip-value";
  const dateEl = doc.createElement("div");
  dateEl.className = "budget-chart-tip-date";
  tip.appendChild(valueEl);
  tip.appendChild(dateEl);
  tip.hidden = true;
  wrap.appendChild(tip);

  const toScreen = (x, y, inverse) => {
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const p = svg.createSVGPoint();
    p.x = x;
    p.y = y;
    return p.matrixTransform(inverse ? ctm.inverse() : ctm);
  };

  let current = -1;
  const show = (i) => {
    if (i < 0 || i >= pts.length) return;
    current = i;
    const p = pts[i];
    guide.setAttribute("x1", p.x);
    guide.setAttribute("x2", p.x);
    ring.setAttribute("cx", p.x);
    ring.setAttribute("cy", p.y);
    focus.setAttribute("visibility", "visible");

    valueEl.textContent = formatChartMoney(p.value);
    dateEl.textContent = p.projected
      ? `Projected payoff \u00b7 ${formatChartDate(p.date)}`
      : p.label || formatChartDate(p.date);
    tip.hidden = false;

    // Centred over the point and kept inside the card; drops below the point
    // when there's no room above it.
    const at = toScreen(p.x, p.y, false);
    if (!at) return;
    const box = wrap.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const left = Math.min(Math.max(at.x - box.left - w / 2, 0), Math.max(wrap.clientWidth - w, 0));
    let top = at.y - box.top - h - 12;
    if (top < 0) top = at.y - box.top + 14;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  };
  const hide = () => {
    current = -1;
    focus.setAttribute("visibility", "hidden");
    tip.hidden = true;
  };
  const track = (e) => {
    const v = toScreen(e.clientX, e.clientY, true);
    if (v) show(nearestIndexByX(pts, v.x));
  };

  hit.addEventListener("pointermove", track);
  hit.addEventListener("pointerdown", track);
  // A finger lifting off counts as leaving; on touch the readout stays until a
  // tap somewhere else, or it would vanish the instant it appeared.
  hit.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "touch") hide();
  });
  const outside = (e) => {
    if (!wrap.isConnected) {
      doc.removeEventListener("pointerdown", outside, true);
      return;
    }
    if (!wrap.contains(e.target)) hide();
  };
  doc.addEventListener("pointerdown", outside, true);

  svg.addEventListener("focus", () => show(current >= 0 ? current : lastActual));
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", (e) => {
    const from = current >= 0 ? current : lastActual;
    let next = null;
    if (e.key === "ArrowLeft") next = Math.max(0, from - 1);
    else if (e.key === "ArrowRight") next = Math.min(pts.length - 1, from + 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = pts.length - 1;
    else if (e.key === "Escape") {
      hide();
      return;
    }
    if (next == null) return;
    e.preventDefault();
    show(next);
  });

  return { show, hide, points: pts };
}

export { buildDebtChart, buildPortfolioChart, enableChartHover };
