// Labels and hit-testing shared by the charts.

import { formatMoneyInput } from "../../core/money.js";

function escapeAttr(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// "$4,213.07" — the full figure, to the cent. The axis rounds; this is the one
// place a reader goes for the exact number.
function formatChartMoney(value) {
  return `$${formatMoneyInput(Number(value) || 0)}`;
}

// The point closest to x, ties to the earlier one.
function nearestIndexByX(points, x) {
  let best = -1;
  let bestDist = Infinity;
  (points || []).forEach((p, i) => {
    const d = Math.abs(p.x - x);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}

export { escapeAttr, formatChartMoney, nearestIndexByX };
