// The six-month spending trend, and the month that opens inside it.

// Geometry shared by the trend chart and its sandwich drilldown.
const TREND_W = 640;

const TREND_H = 200;

const TREND_PAD = { top: 14, right: 14, bottom: 28, left: 58 };

function buildTrendChart(series, selectedKey = null) {
  if (!series || series.length === 0) return null;
  const W = TREND_W;
  const H = TREND_H;
  const PAD = TREND_PAD;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const maxY = Math.max(...series.map((s) => s.total), 1);

  const slot = plotW / series.length;
  const barW = Math.min(slot * 0.62, 70);

  // Each month is its own group — bar, figure, label — so the drilldown can
  // fade the others out and move this one without redrawing the chart.
  const bars = series
    .map((s, i) => {
      const h = (s.total / maxY) * plotH;
      const x = PAD.left + slot * i + (slot - barW) / 2;
      const y = PAD.top + plotH - h;
      const isLast = i === series.length - 1;
      const isSel = selectedKey && s.key === selectedKey;
      const fill = isSel
        ? "var(--text-accent, #7b6cd9)"
        : isLast
          ? "var(--text-accent, #7b6cd9)"
          : "var(--background-modifier-border)";
      return (
        `<g class="budget-trend-month" data-month="${s.key}">` +
        `<rect class="budget-trend-bar${isSel ? " budget-trend-bar-sel" : ""}" data-month="${s.key}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(h, 1).toFixed(1)}" rx="3" fill="${fill}" tabindex="0" role="button" aria-label="${s.label}: $${s.total.toFixed(2)}. Show what it was spent on.">` +
        `<title>${s.label}: $${s.total.toFixed(2)}</title></rect>` +
        `<text class="budget-trend-figure" x="${(x + barW / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="var(--text-muted)">$${Math.round(s.total)}</text>` +
        `<text class="budget-trend-month-label" x="${(x + barW / 2).toFixed(1)}" y="${H - 9}" text-anchor="middle" font-size="8.5" fill="var(--text-muted)">${s.label}</text>` +
        `</g>`
      );
    })
    .join("");

  const grid = [0, maxY / 2, maxY]
    .map((v) => {
      const y = PAD.top + plotH - (v / maxY) * plotH;
      return (
        `<line x1="${PAD.left}" y1="${y.toFixed(1)}" x2="${W - PAD.right}" y2="${y.toFixed(1)}" stroke="var(--background-modifier-border)" stroke-width="1"/>` +
        `<text x="${PAD.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="8.5" fill="var(--text-muted)">$${Math.round(v)}</text>`
      );
    })
    .join("");

  return (
    `<svg class="budget-trend-chart" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet">` +
    `<g class="budget-trend-grid">${grid}</g>${bars}<g class="budget-trend-stage"></g></svg>`
  );
}

// ---- the sandwich: one month's discretionary spend, drilled down in place ----
//
// The clicked month's bar slides to the left of the chart and grows to its full
// height, and splits into a layer per category, stacked biggest first — the
// sandwich. Each layer's label sits in a column to its right, joined to it by a
// leader line: the category, then what it cost and its share. When there are
// more categories than rows fit, the chart grows taller rather than squeezing
// them, so every layer keeps a label.

const TREND_SANDWICH = {
  left: 14,
  // The pillar: about twice a month's bar, so it still reads as that bar,
  // with the bar's rounded ends scaled to match.
  barW: 120,
  rx: 6,
  right: TREND_W - 14,
  // Rough glyph width of a bold 12px category name, for placing the amounts.
  // (The chart is drawn 640 wide and scaled to the panel, so its text scales
  // too: sizes here are about two-thirds of what they render at on a desktop.)
  nameCharW: 5.3,
  // Where the label column starts, past the bar and the leaders' elbows.
  labelGap: 44,
  // A callout row, and how tight rows may get before the chart grows instead.
  rowH: 18,
  minRowH: 14,
  top: TREND_PAD.top,
  // Room below for the heading, in the row the month labels used.
  bottomPad: TREND_PAD.bottom
};

// Where the bar, each layer and each label goes. Pure: the chart's DOM code
// draws it. rows: [{ name, amount, pct, color }] (discretionaryBreakdown's).
function trendSandwichLayout(rows, geom = {}) {
  const g = Object.assign({}, TREND_SANDWICH, geom);
  const kept = (rows || []).filter((r) => r && r.amount > 0).slice().sort((a, b) => b.amount - a.amount);
  const total = kept.reduce((s, r) => s + r.amount, 0);
  const baseH = TREND_H - g.top - g.bottomPad;
  // A row per callout: rows tighten a little to fit the chart as it is, and
  // only past that does the chart grow.
  const rowH = kept.length ? Math.min(g.rowH, Math.max(g.minRowH, baseH / kept.length)) : g.rowH;
  const plotH = Math.max(baseH, kept.length * rowH);
  const height = g.top + plotH + g.bottomPad;
  const bar = { x: g.left, y: g.top, w: g.barW, h: plotH };

  const slices = [];
  let y = g.top;
  kept.forEach((r) => {
    const h = total > 0 ? (r.amount / total) * plotH : 0;
    slices.push({ i: (rows || []).indexOf(r), name: r.name, amount: r.amount, pct: r.pct != null ? r.pct : (r.amount / total) * 100, color: r.color, x: g.left, y, w: g.barW, h, cy: y + h / 2 });
    y += h;
  });

  // Each label wants to sit level with its layer. Where layers are thinner
  // than a row, labels are pushed apart — down first, then back up if the last
  // ran off the bottom — keeping their order, so no two leaders cross.
  const want = slices.map((sl) => sl.cy);
  const pos = want.slice();
  const first = g.top + rowH / 2;
  const last = g.top + plotH - rowH / 2;
  for (let i = 0; i < pos.length; i++) pos[i] = Math.max(pos[i], i === 0 ? first : pos[i - 1] + rowH);
  for (let i = pos.length - 1; i >= 0; i--) pos[i] = Math.min(pos[i], i === pos.length - 1 ? last : pos[i + 1] - rowH);

  const edge = g.left + g.barW;
  const labelX = edge + g.labelGap;
  // Amounts line up in a column just past the longest name, not at the far
  // edge, so each reads as one line: "Eating Out   $402.20 · 33%".
  const longest = slices.reduce((m, sl) => Math.max(m, String(sl.name).length), 0);
  const figureX = Math.min(labelX + 8 + longest * g.nameCharW + 24, g.right - 120);
  const labels = slices.map((sl, k) => {
    const mid = pos[k];
    return {
      i: sl.i,
      name: sl.name,
      figure: `$${sl.amount.toFixed(2)} · ${Math.round(sl.pct)}%`,
      nameX: labelX,
      figureX,
      baseline: mid + 3.2,
      mid,
      // Out from the layer, across to the label's row, into the label.
      leader: [[edge, sl.cy], [edge + 12, sl.cy], [labelX - 14, mid], [labelX - 6, mid]]
    };
  });
  return { bar, slices, labels, height, rowH, total: Math.round(total * 100) / 100 };
}

// Makes a trend chart's bars open into the sandwich and close again, in place.
// Standard DOM only, like enableChartHover, so it runs unchanged in a browser.
//
//   breakdown(key) -> { rows, total, title }   what a month was spent on
//   onToggle(key|null)                          told what's open, to remember it
//   narrow() -> bool                            true where there's no room for the
//                                               sandwich: onNarrow(key) is called
//                                               instead, for the list below the chart
//   reducedMotion                               skip the animation (defaults to
//                                               the system setting)
//
// Opening: the bar slides to the left and widens as the other months fade; it
// grows to the chart's full height; it splits into a layer per category; the
// leaders and labels come in. Closing runs the same steps backwards.
function enableTrendSandwich(wrap, { breakdown, onToggle = null, narrow = () => false, onNarrow = null, reducedMotion = null } = {}) {
  const svg = wrap && typeof wrap.querySelector === "function" ? wrap.querySelector("svg.budget-trend-chart") : null;
  if (!svg || typeof breakdown !== "function") return null;
  const stage = svg.querySelector(".budget-trend-stage");
  const grid = svg.querySelector(".budget-trend-grid");
  const months = Array.from(svg.querySelectorAll(".budget-trend-month"));
  if (!stage || !months.length) return null;
  const NS = "http://www.w3.org/2000/svg";
  const doc = svg.ownerDocument;
  const win = doc.defaultView || {};
  const reduce =
    reducedMotion != null
      ? !!reducedMotion
      : !!(win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const raf = win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : (f) => setTimeout(f, 16);
  const clock = () => (win.performance && win.performance.now ? win.performance.now() : Date.now());
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const lerp = (a, b, t) => a + (b - a) * t;
  const tween = (ms, step, instant) =>
    new Promise((done) => {
      if (instant || reduce || ms <= 0) {
        step(1);
        done();
        return;
      }
      const t0 = clock();
      const frame = () => {
        const t = Math.min(1, (clock() - t0) / ms);
        step(ease(t));
        if (t < 1) raf(frame);
        else done();
      };
      raf(frame);
    });
  const make = (tag, attrs, parent, text) => {
    const n = doc.createElementNS(NS, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, String(v)));
    if (text != null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  };
  const fade = (nodes, v) => nodes.forEach((n) => n && (n.style.opacity = String(v)));
  const num = (n, a) => Number(n.getAttribute(a));

  const state = { open: null, busy: false, bar: null, orig: null, parts: null };

  async function open(key, { instant = false } = {}) {
    if (state.busy || state.open) return false;
    const g = months.find((m) => m.getAttribute("data-month") === key);
    if (!g) return false;
    const bar = g.querySelector(".budget-trend-bar");
    const info = breakdown(key) || {};
    const L = trendSandwichLayout(info.rows || []);
    state.busy = true;
    state.open = key;
    state.bar = bar;
    state.orig = { x: num(bar, "x"), y: num(bar, "y"), w: num(bar, "width"), h: num(bar, "height"), rx: num(bar, "rx") || 3, fill: bar.getAttribute("fill") };
    // An older month's bar is drawn in the border grey; opened, it takes the
    // accent a selected bar has, so it's the month — not a grey slab — that
    // stretches across the chart.
    bar.setAttribute("fill", "var(--text-accent, #7b6cd9)");
    svg.classList.add("budget-trend-open");
    g.classList.add("is-open");
    bar.setAttribute("aria-expanded", "true");

    // Everything the sandwich brings, drawn now and faded in later.
    stage.textContent = "";
    const heading = `${info.title || key} · $${(Number(info.total) || 0).toFixed(2)} discretionary`;
    const group = make("g", { class: "budget-trend-sandwich", tabindex: "0", role: "button", "aria-label": `${heading}. ${L.slices.map((r) => `${r.name} $${r.amount.toFixed(2)}`).join(", ")}. Close.` }, stage);
    const slices = [];
    const extras = [];
    // The slices sit inside the expanded bar's own silhouette — rounded ends
    // and all — so the stack reads as the bar, cut into layers, not as a pile
    // of boxes. The clip is the bar at its final size.
    const clipId = `budget-trend-clip-${Math.random().toString(36).slice(2, 10)}`;
    const defs = make("defs", {}, group);
    const clip = make("clipPath", { id: clipId }, defs);
    make("rect", { x: L.bar.x, y: L.bar.y, width: L.bar.w, height: L.bar.h, rx: TREND_SANDWICH.rx }, clip);
    const sliceGroup = make("g", { class: "budget-trend-slices", "clip-path": `url(#${clipId})` }, group);
    L.slices.forEach((sl, k) => {
      const lb = L.labels[k];
      // A layer and its label are one thing: pointing at either lights both.
      // The slice lives in the clipped group, so it's lit alongside the layer.
      const layer = make("g", { class: "budget-trend-layer", "data-category": sl.name }, group);
      const r = make("rect", {
        class: "budget-trend-slice",
        "data-category": sl.name,
        x: sl.x,
        y: sl.y.toFixed(2),
        width: sl.w,
        // A 1px cut between layers, so each reads as its own block.
        height: Math.max(sl.h - (k < L.slices.length - 1 ? 1 : 0), 0.75).toFixed(2),
        fill: sl.color || "var(--text-accent, #7b6cd9)"
      }, sliceGroup);
      make("title", {}, r, `${sl.name}: $${sl.amount.toFixed(2)} (${Math.round(sl.pct)}%)`);
      const leader = make("polyline", {
        class: "budget-trend-tick",
        points: lb.leader.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
        fill: "none",
        stroke: sl.color || "var(--text-faint, var(--text-muted))",
        "stroke-width": "1.25"
      }, layer);
      // The row behind a label takes the pointer too, so a thin layer can be
      // pointed at by its label.
      const hot = make("rect", { class: "budget-trend-label-hit", x: lb.nameX - 6, y: (lb.mid - L.rowH / 2).toFixed(1), width: TREND_SANDWICH.right - lb.nameX + 6, height: L.rowH.toFixed(2), rx: 4, fill: "transparent" }, layer);
      make("title", {}, hot, `${sl.name}: $${sl.amount.toFixed(2)} (${Math.round(sl.pct)}%)`);
      const swatch = make("rect", { class: "budget-trend-swatch-mark", x: lb.nameX - 2, y: (lb.mid - 4).toFixed(1), width: 2.5, height: 8, rx: 1.25, fill: sl.color || "var(--text-accent, #7b6cd9)" }, layer);
      // Light type: the name in the normal ink, the figure muted, and that
      // contrast carries the hierarchy rather than weight.
      const name = make("text", { class: "budget-trend-slice-name", x: lb.nameX + 8, y: lb.baseline.toFixed(1), "font-size": "9.5", "font-weight": "400", fill: "var(--text-normal)" }, layer, lb.name);
      const fig = make("text", { class: "budget-trend-slice-figure", x: lb.figureX.toFixed(1), y: lb.baseline.toFixed(1), "font-size": "9", "font-weight": "400", fill: "var(--text-muted)" }, layer, lb.figure);
      const light = (on) => {
        layer.classList.toggle("is-hot", on);
        r.classList.toggle("is-hot", on);
        // CSS can't ask "does this contain a lit layer" without :has, which is
        // slow to invalidate, so the group says so itself.
        group.classList.toggle("has-hot", !!group.querySelector(".is-hot"));
      };
      [r, hot].forEach((n) => {
        n.addEventListener("pointerenter", () => light(true));
        n.addEventListener("pointerleave", () => light(false));
      });
      slices.push(r);
      extras.push(leader, hot, swatch, name, fig);
    });
    const head = make("text", {
      class: "budget-trend-heading",
      x: TREND_W / 2,
      y: (L.height - 9).toFixed(1),
      "text-anchor": "middle",
      "font-size": "9",
      fill: "var(--text-muted)"
    }, group, L.slices.length ? `${heading} · click to close` : `${info.title || key}: no discretionary spending · click to close`);
    extras.push(head);
    fade([...slices, ...extras], 0);
    state.parts = { g, slices, extras, group, L, fading: [...months.filter((m) => m !== g), grid, g.querySelector(".budget-trend-figure"), g.querySelector(".budget-trend-month-label")] };

    const o = state.orig;
    const B = L.bar;
    const H0 = TREND_H;
    const setHeight = (h) => svg.setAttribute("viewBox", `0 0 ${TREND_W} ${h.toFixed(2)}`);
    // One motion, as the others fade: the bar stretches up to the ceiling
    // while it widens and moves to the left (the chart grows, if it must).
    await tween(460, (t) => {
      fade(state.parts.fading, 1 - t);
      setHeight(lerp(H0, L.height, t));
      bar.setAttribute("x", lerp(o.x, B.x, t).toFixed(2));
      bar.setAttribute("width", lerp(o.w, B.w, t).toFixed(2));
      bar.setAttribute("y", lerp(o.y, B.y, t).toFixed(2));
      bar.setAttribute("height", lerp(o.h, B.h, t).toFixed(2));
      bar.setAttribute("rx", lerp(o.rx, TREND_SANDWICH.rx, t).toFixed(2));
    }, instant);
    // Split into layers.
    await tween(260, (t) => {
      fade(slices, t);
      if (slices.length) bar.style.opacity = String(1 - t);
    }, instant);
    // The leaders and labels.
    await tween(220, (t) => fade(extras, t), instant);
    // Settled: the stylesheet takes over, so a hovered layer can dim.
    [...slices, ...extras].forEach((n) => (n.style.opacity = ""));
    state.busy = false;
    if (onToggle) onToggle(key);
    return true;
  }

  async function close({ instant = false } = {}) {
    if (state.busy || !state.open) return false;
    state.busy = true;
    const { g, slices, extras, fading, L } = state.parts;
    const bar = state.bar;
    const o = state.orig;
    const now = { x: num(bar, "x"), y: num(bar, "y"), w: num(bar, "width"), h: num(bar, "height"), rx: num(bar, "rx") };
    const setHeight = (h) => svg.setAttribute("viewBox", `0 0 ${TREND_W} ${h.toFixed(2)}`);
    fade([...slices, ...extras], 1);
    await tween(160, (t) => fade(extras, 1 - t), instant);
    await tween(220, (t) => {
      fade(slices, 1 - t);
      bar.style.opacity = String(Math.max(Number(bar.style.opacity === "" ? 1 : bar.style.opacity), t));
    }, instant);
    bar.style.opacity = "";
    // The same motion backwards: down from the ceiling and back into its slot.
    await tween(460, (t) => {
      setHeight(lerp(L.height, TREND_H, t));
      bar.setAttribute("x", lerp(now.x, o.x, t).toFixed(2));
      bar.setAttribute("width", lerp(now.w, o.w, t).toFixed(2));
      bar.setAttribute("y", lerp(now.y, o.y, t).toFixed(2));
      bar.setAttribute("height", lerp(now.h, o.h, t).toFixed(2));
      bar.setAttribute("rx", lerp(now.rx, o.rx, t).toFixed(2));
      fade(fading, t);
    }, instant);
    fading.forEach((n) => n && (n.style.opacity = ""));
    if (o.fill != null) bar.setAttribute("fill", o.fill);
    setHeight(TREND_H);
    stage.textContent = "";
    svg.classList.remove("budget-trend-open");
    g.classList.remove("is-open");
    bar.setAttribute("aria-expanded", "false");
    state.open = null;
    state.parts = null;
    state.busy = false;
    if (onToggle) onToggle(null);
    return true;
  }

  const activate = (key, viaKeyboard) => {
    if (narrow()) {
      if (onNarrow) onNarrow(key);
      return;
    }
    if (state.open) {
      close();
      return;
    }
    open(key).then((ok) => {
      if (ok && viaKeyboard && state.parts) state.parts.group.focus();
    });
  };
  months.forEach((m) => {
    const bar = m.querySelector(".budget-trend-bar");
    if (!bar) return;
    bar.setAttribute("aria-expanded", "false");
    bar.addEventListener("click", () => activate(m.getAttribute("data-month"), false));
    bar.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      activate(m.getAttribute("data-month"), true);
    });
  });
  stage.addEventListener("click", () => close());
  stage.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " " && e.key !== "Escape") return;
    e.preventDefault();
    const bar = state.bar;
    close().then(() => bar && bar.focus());
  });

  return { open, close, get openKey() { return state.open; }, get busy() { return state.busy; } };
}

export {
  buildTrendChart, enableTrendSandwich, TREND_H, TREND_PAD, TREND_SANDWICH, TREND_W,
  trendSandwichLayout
};
