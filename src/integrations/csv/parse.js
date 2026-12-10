// Reading a bank's CSV export: rows, columns found by their header names, and
// the numbers and dates in them.

// Proper quote-aware CSV parser — handles commas and newlines inside quoted
// fields, and escaped quotes ("" inside a quoted field means a literal ").
function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const len = text.length;

  while (i < len) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += char;
      i++;
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (char === ",") {
      row.push(field);
      field = "";
      i++;
      continue;
    }
    if (char === "\r") {
      i++;
      continue;
    }
    if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
      continue;
    }
    field += char;
    i++;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ""));
}

function toNumber(str) {
  if (!str) return 0;
  return parseFloat(String(str).replace(/[$,]/g, "")) || 0;
}

// Locates a column by header name: exact matches first, then substring, so a
// header of "Amount" wins over "Transaction Amount Type" when both exist.
function findCol(header, candidates) {
  for (const c of candidates) {
    const i = header.findIndex((h) => h === c);
    if (i >= 0) return i;
  }
  for (const c of candidates) {
    const i = header.findIndex((h) => h.includes(c));
    if (i >= 0) return i;
  }
  return -1;
}

function cell(row, idx) {
  return idx >= 0 && idx < row.length ? row[idx] : "";
}

// Header aliases, widened to cover the exports people actually have. Order is
// load-bearing: findCol tries an EXACT match against every candidate first, then
// falls back to a substring pass in this same order. So the specific names lead
// and the loose catch-alls trail, which is why "date" can sit in the same list
// as "posting date" without swallowing it.
const DATE_COLS = ["transaction date", "posting date", "posted date", "post date", "trans. date", "clearing date", "date"];

const DESC_COLS = ["description", "payee", "merchant", "extended description", "memo", "name", "title"];

const AMOUNT_COLS = ["amount", "transaction amount", "amount (usd)", "billed amount", "transaction amount (usd)"];

// "category" trails deliberately. It is a last resort for exports that have no
// type column at all, and it only ever decides a SIGN — see the sign-enforcement
// block in parseGenericBank, which falls through to trusting the file whenever
// the value doesn't name a direction.
const TYPE_COLS = ["transaction type", "type", "category"];

const EFFECTIVE_DATE_COLS = ["effective date"];

const STATUS_COLS = ["posting status", "status"];

const TXID_COLS = ["transaction id", "reference number", "reference"];

// Pending holds have no posting date — the bank leaves both date columns empty
// until they settle. The Transaction ID still begins with the expected posting
// date ("20260918 65013 6,750 0"), which is the only date the row carries.
function dateFromTxId(v) {
  const m = String(v || "").trim().match(/^(\d{4})(\d{2})(\d{2})/);
  if (!m) return "";
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  return isNaN(new Date(`${iso}T00:00:00`).getTime()) ? "" : iso;
}

export {
  AMOUNT_COLS, cell, DATE_COLS, dateFromTxId, DESC_COLS, EFFECTIVE_DATE_COLS, findCol, parseCSV,
  STATUS_COLS, toNumber, TXID_COLS, TYPE_COLS
};
