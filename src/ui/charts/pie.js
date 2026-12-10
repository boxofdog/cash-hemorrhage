// The spend-by-category pie.

import { PIE_COLORS } from "../../core/palette.js";

function buildPieSlices(totals) {
  const entries = Object.entries(totals)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, v]) => s + v, 0);
  if (total === 0) return { slices: [], total: 0 };

  const cx = 100, cy = 100, r = 90;
  let angle = -90; // start at 12 o'clock
  const slices = entries.map(([cat, val], i) => {
    const fraction = val / total;
    const startAngle = angle;
    const endAngle = angle + fraction * 360;
    angle = endAngle;
    const large = endAngle - startAngle > 180 ? 1 : 0;
    const rad = (deg) => (Math.PI / 180) * deg;
    const x1 = cx + r * Math.cos(rad(startAngle));
    const y1 = cy + r * Math.sin(rad(startAngle));
    const x2 = cx + r * Math.cos(rad(endAngle));
    const y2 = cy + r * Math.sin(rad(endAngle));
    // A near-full-circle single-category case needs two arcs to render correctly
    const path =
      fraction >= 0.9999
        ? `M ${cx - r} ${cy} A ${r} ${r} 0 1 1 ${cx + r} ${cy} A ${r} ${r} 0 1 1 ${cx - r} ${cy} Z`
        : `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
    return { path, color: PIE_COLORS[i % PIE_COLORS.length], category: cat, amount: val, pct: fraction * 100 };
  });
  return { slices, total };
}

export { buildPieSlices };
