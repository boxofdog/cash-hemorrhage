// One reader per bank format, turning CSV rows into transactions.

import { normalizeDate } from "../../core/dates.js";
import { genId } from "../../core/ids.js";
import {
  AMOUNT_COLS, cell, DATE_COLS, dateFromTxId, DESC_COLS, EFFECTIVE_DATE_COLS, findCol, parseCSV,
  STATUS_COLS, toNumber, TXID_COLS, TYPE_COLS
} from "./parse.js";

// Capital One exports come in more than one shape. Older/most common:
//   Transaction Date, Posted Date, Card No., Description, Category, Debit, Credit
// Others use a single signed Amount column, sometimes paired with a
// Transaction Type (Debit/Credit) that carries the sign instead.
// This parser handles all of those and reports when it cannot find an amount
// at all, rather than silently writing every transaction as $0.00.
function parseCapitalOne(csvText, accountId) {
  const rows = parseCSV(csvText);
  if (rows.length < 2) return { transactions: [], warnings: ["The file has no data rows."] };

  const header = rows[0].map((h) => h.toLowerCase().trim());
  const idx = {
    date: findCol(header, DATE_COLS),
    desc: findCol(header, DESC_COLS),
    amount: findCol(header, AMOUNT_COLS),
    debit: findCol(header, ["debit"]),
    credit: findCol(header, ["credit"]),
    type: findCol(header, TYPE_COLS)
  };

  const warnings = [];
  const hasSignedAmount = idx.amount >= 0;
  const hasDebitCredit = idx.debit >= 0 || idx.credit >= 0;

  if (!hasSignedAmount && !hasDebitCredit) {
    warnings.push(
      `Couldn't find an amount column. Headers seen: ${rows[0].join(", ")}. ` +
        "Expected either an \u201cAmount\u201d column or \u201cDebit\u201d/\u201cCredit\u201d columns."
    );
    return { transactions: [], warnings };
  }
  if (idx.date < 0) warnings.push("Couldn't find a date column; dates will be blank.");
  if (idx.desc < 0) warnings.push("Couldn't find a description column; merchant names will be blank.");

  const out = [];
  let zeroCount = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r.length < 2) continue;

    let amount;
    if (hasSignedAmount) {
      const raw = toNumber(cell(r, idx.amount));
      const typeVal = cell(r, idx.type).toLowerCase();
      // When a type column is present it, not the sign in the file, is authoritative.
      if (typeVal.includes("debit") || typeVal.includes("purchase") || typeVal.includes("withdrawal")) {
        amount = -Math.abs(raw);
      } else if (typeVal.includes("credit") || typeVal.includes("payment") || typeVal.includes("refund") || typeVal.includes("deposit")) {
        amount = Math.abs(raw);
      } else {
        amount = raw; // already signed
      }
    } else {
      const debit = toNumber(cell(r, idx.debit));
      const credit = toNumber(cell(r, idx.credit));
      amount = credit > 0 ? credit : -debit; // spend is negative
    }

    if (amount === 0) zeroCount++;

    out.push({
      id: genId("tx"),
      date: normalizeDate(cell(r, idx.date)),
      merchant_raw: cell(r, idx.desc),
      amount,
      account_id: accountId,
      resolved_category: null,
      override_label: null
    });
  }

  if (out.length > 0 && zeroCount === out.length) {
    warnings.push(
      `Every row parsed as $0.00 \u2014 the amount column was found but held no readable numbers. ` +
        `Headers seen: ${rows[0].join(", ")}.`
    );
  } else if (zeroCount > 0) {
    warnings.push(`${zeroCount} of ${out.length} rows had a $0.00 amount.`);
  }

  return { transactions: out, warnings };
}

// Generic bank adapter: a single signed Amount column, a posting date, and a
// description. Confirmed against an export with columns: Transaction ID,
// Posting Date, Effective Date, Transaction Type, Posting Status, Amount,
// Check Number, Reference Number, Description, Transaction Category, Type,
// Balance, Memo, Extended Description
function parseGenericBank(csvText, accountId, options = {}) {
  const rows = parseCSV(csvText);
  if (rows.length < 2) return { transactions: [], warnings: ["The file has no data rows."] };

  const header = rows[0].map((h) => h.toLowerCase().trim());
  const idx = {
    date: findCol(header, DATE_COLS),
    effective: findCol(header, EFFECTIVE_DATE_COLS),
    status: findCol(header, STATUS_COLS),
    txid: findCol(header, TXID_COLS),
    desc: findCol(header, DESC_COLS),
    amount: findCol(header, AMOUNT_COLS),
    type: findCol(header, TYPE_COLS),
    debit: findCol(header, ["debit"]),
    credit: findCol(header, ["credit"])
  };

  const warnings = [];
  if (idx.amount < 0 && idx.debit < 0 && idx.credit < 0) {
    warnings.push(`Couldn't find an amount column. Headers seen: ${rows[0].join(", ")}.`);
    return { transactions: [], warnings };
  }
  if (idx.date < 0) warnings.push("Couldn't find a date column; dates will be blank.");
  if (idx.desc < 0) warnings.push("Couldn't find a description column; merchant names will be blank.");

  const out = [];
  let zeroCount = 0;
  let undated = 0;
  let pendingCount = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r.length < 2) continue;

    // Two steps, in this order, and the order is the whole trick.
    //
    // FIRST normalise the file's sign convention. The account flag says "in this
    // export, a positive number means money went OUT" — a statement about the
    // amount column, not about anything else in the row. Flipping it here means
    // everything downstream reasons in one convention: negative is spending.
    //
    // THEN let a type column settle what the sign could not. It only gets a say
    // when the figure is positive, because a negative number is a sign the file
    // has already committed to, and overruling it is how a row categorised
    // "Credit Card Payment" turned a real payment into an inflow.
    //
    // Doing it the other way round double-negates an Apple Card export, which
    // has BOTH positive purchases and a Type column saying "Purchase": the type
    // would force negative, then the flag would flip it straight back.
    let amount;
    if (idx.amount >= 0) {
      let raw = toNumber(cell(r, idx.amount));
      if (options.invertPositiveCharges) raw = -raw;

      if (idx.type >= 0 && raw > 0) {
        const typeVal = cell(r, idx.type).toLowerCase();
        if (
          typeVal.includes("debit") ||
          typeVal.includes("purchase") ||
          typeVal.includes("withdrawal") ||
          typeVal.includes("sale")
        ) {
          amount = -Math.abs(raw);
        } else if (
          typeVal.includes("credit") ||
          typeVal.includes("payment") ||
          typeVal.includes("refund") ||
          typeVal.includes("deposit")
        ) {
          amount = Math.abs(raw);
        } else {
          amount = raw; // ambiguous type — the file's sign is the better guess
        }
      } else {
        // Either no type column, or the file already committed to a sign.
        amount = raw;
      }
    } else {
      // Debit/Credit columns name the direction outright, so there is no sign
      // convention to normalise and the flag deliberately does not apply here.
      // Inverting a column literally labelled "Debit" would only ever be wrong.
      const debit = toNumber(cell(r, idx.debit));
      const credit = toNumber(cell(r, idx.credit));
      amount = credit > 0 ? credit : -debit;
    }
    if (amount === 0) zeroCount++;

    const pending = cell(r, idx.status).toLowerCase().includes("pending");
    if (pending) pendingCount++;

    // Posting Date, then Effective Date, then the date embedded in the
    // Transaction ID — pending holds have both date columns empty.
    const resolvedDate =
      normalizeDate(cell(r, idx.date)) ||
      normalizeDate(cell(r, idx.effective)) ||
      dateFromTxId(cell(r, idx.txid));
    if (!resolvedDate) undated++;

    out.push({
      id: genId("tx"),
      date: resolvedDate,
      merchant_raw: cell(r, idx.desc),
      amount,
      account_id: accountId,
      resolved_category: null,
      override_label: null,
      pending: pending || undefined
    });
  }

  if (out.length > 0 && zeroCount === out.length) {
    warnings.push(`Every row parsed as $0.00. Headers seen: ${rows[0].join(", ")}.`);
  } else if (zeroCount > 0) {
    warnings.push(`${zeroCount} of ${out.length} rows had a $0.00 amount.`);
  }
  if (pendingCount) warnings.push(`${pendingCount} pending transaction(s) imported, dated from the bank's expected posting date.`);
  if (undated) warnings.push(`${undated} row(s) had no usable date at all.`);

  return { transactions: out, warnings };
}

const ADAPTERS = { capital_one: parseCapitalOne, mainbank: parseGenericBank };

export { ADAPTERS, parseCapitalOne, parseGenericBank };
