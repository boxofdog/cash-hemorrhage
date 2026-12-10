// The chart palette: the UI's own colours, used by the pie and the spending
// breakdown alike.

// Obsidian's own palette, so the chart follows the user's theme and light/dark
// instead of fighting it. These resolve in an SVG `fill` attribute as well as in
// an inline style, so both the slices and the legend swatches track the theme.
//
// Each carries a fallback. A custom theme that doesn't define one of these would
// otherwise leave `fill` with an unresolvable value, and an unresolvable paint
// renders BLACK — one missing variable would mean an invisible slice on a dark
// background rather than a slightly wrong colour. The fallbacks are Obsidian's
// own defaults, so they only ever show up when the theme has nothing to say.
// Category colours, in the fixed order they're handed out. Built from the UI's
// own colours so charts sit in the same register as the rest of the dashboard:
// the accent lavender (#A28AF6, the title and progress bars) and the Oopsie
// Fund's cyan (#4ECCCC) lead, then hues at their brightness — a bright tier at
// the glow colours' lightness and a soft tier of pastels — with Spendable's
// green (#42CC6C) and the dashboard's red (#F64848) in among them. Eighteen
// before any repeats.
// Order checked with the dataviz palette validator on the dark card (#262626):
// every neighbouring pair — stacked slices, adjacent pie wedges, including
// the wrap from last to first — stays apart for colour-blind and normal vision
// (adjacent ΔE ≥ 8.8 CVD, ≥ 15.5 normal), and every colour clears 3:1
// against the card.
const PIE_COLORS = [
  "#A28AF6", // lavender — the UI accent
  "#4ECCCC", // cyan — the Oopsie Fund
  "#F08E55", // apricot
  "#E4D098", // sand
  "#E287CB", // orchid
  "#42CC6C", // green — Spendable's
  "#A1DAFC", // sky
  "#F64848", // red — the dashboard's
  "#DF9C32", // amber
  "#87A7FD", // periwinkle
  "#F183A5", // rose
  "#BCDDAB", // pistachio
  "#1BBDE2", // cerulean
  "#9CB84B", // olive-lime
  "#98E2D7", // seafoam
  "#C98FEA", // violet
  "#20C79E", // jade
  "#EBC1EC" // pink mist
];

export { PIE_COLORS };
