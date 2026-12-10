// Rounding money, and reading and writing amounts the way people type them.

function round2(n) {
  return Math.round(n * 100) / 100;
}

// Reads money the way a person types it: "$1,234.50", " 1234.5 ", "-40", "-$40"
// and "(40)" all mean what they look like. Anything else is refused with a
// reason. parseFloat reads "12abc" as 12 and "1,234" as 1, and a trailing
// "|| 0" turned every typo into a silent $0 — this is what replaces both.
//
// `percent` reads an APR instead: a trailing % is allowed, up to three decimals.
function parseMoneyInput(raw, { allowNegative = false, percent = false } = {}) {
  const fail = (message) => ({ ok: false, empty: false, value: null, message });
  let s = String(raw == null ? "" : raw).trim();
  if (!s) return { ok: true, empty: true, value: null, message: null };

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/\s+/g, "");
  if (percent) s = s.replace(/%$/, "");
  else s = s.replace(/^\$/, "");
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!percent) s = s.replace(/^\$/, "");

  if (!/\d/.test(s) || !/^[\d,]*\.?\d*$/.test(s)) {
    return fail(percent ? "Not a percentage — digits only, like 24.99." : "Not an amount — digits only, like 1250.00.");
  }
  const [whole, frac = ""] = s.split(".");
  if (whole.includes(",") && !/^\d{1,3}(,\d{3})+$/.test(whole)) {
    return fail("Commas only go between thousands, like 1,250.00.");
  }
  const maxDecimals = percent ? 3 : 2;
  if (frac.length > maxDecimals) {
    return fail(percent ? "Three decimal places at most." : "Cents only go two places, like 12.50.");
  }
  const magnitude = Number(`${whole.replace(/,/g, "") || "0"}.${frac || "0"}`);
  if (negative && magnitude !== 0 && !allowNegative) return fail("Can’t be negative here.");
  return { ok: true, empty: false, value: negative ? -magnitude : magnitude, message: null };
}

// The canonical form a money field settles into once you leave it: two places
// and thousands separators. Percentages keep only the precision they had.
function formatMoneyInput(value, { percent = false } = {}) {
  if (typeof value !== "number" || !isFinite(value)) return "";
  if (percent) return String(Math.round(value * 1000) / 1000);
  const fixed = Math.abs(value).toFixed(2);
  const [whole, cents] = fixed.split(".");
  return `${value < 0 ? "-" : ""}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${cents}`;
}

export { formatMoneyInput, parseMoneyInput, round2 };
