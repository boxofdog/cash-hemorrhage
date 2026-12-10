// Form fields: money and date inputs, and the one-line note under a field.

import { Notice } from "obsidian";
import { isISODateString, normalizeDate } from "../../core/dates.js";
import { formatMoneyInput, parseMoneyInput } from "../../core/money.js";
import { describePatternReach, patternReach } from "../../transactions/categorization.js";

// Where a live message about a field goes: under the field's description, so it
// reads as part of the setting rather than a stray line beside the input.
function fieldNoteHost(setting, input) {
  return (setting && (setting.descEl || setting.settingEl)) || (input && input.parentElement) || null;
}

// One message line under a field, created on first use and reused after, so
// repeated keystrokes update it in place rather than stacking lines.
function fieldNote(host, cls) {
  let el = null;
  return (text, { warn = false } = {}) => {
    if (!host) return;
    if (!text) {
      if (el) {
        el.remove();
        el = null;
      }
      return;
    }
    if (!el) el = host.createDiv({ cls });
    el.setText(text);
    el.toggleClass("budget-field-note-warn", !!warn);
  };
}

// A calendar picker instead of a typed YYYY-MM-DD field. A native date input
// always reports YYYY-MM-DD, or "" when cleared, so validation and storage are
// untouched — only how the date gets chosen changes. `month` gives a YYYY-MM
// month picker instead.
function bindDateInput(text, value, { month = false } = {}) {
  const input = text.inputEl;
  input.type = month ? "month" : "date";
  input.addClass("budget-date-input");
  const raw = String(value == null ? "" : value).trim();
  const clean = month ? raw : normalizeDate(raw) || "";
  const ok = month ? /^\d{4}-\d{2}$/.test(clean) : isISODateString(clean);
  text.setValue(ok ? clean : "");
  return text;
}

// The save-side gate that pairs with bindMoneyInput. It runs the same parser, so
// a field that showed no error can't then be refused at save, and one that did
// can't slip through. Returns the number, or null after saying what's wrong.
// An empty optional field comes back as `fallback`.
function requireMoney(raw, label, opts = {}) {
  const { allowNegative = false, percent = false, optional = false } = opts;
  // Not a destructuring default: `fallback: undefined` is a real request (an
  // unset credit limit), and a default would quietly turn it into 0.
  const fallback = Object.prototype.hasOwnProperty.call(opts, "fallback") ? opts.fallback : 0;
  const r = parseMoneyInput(raw, { allowNegative, percent });
  if (!r.ok) {
    new Notice(`${label}: ${r.message}`);
    return null;
  }
  if (r.empty) {
    if (optional) return fallback;
    new Notice(`Enter the ${label.toLowerCase()}.`);
    return null;
  }
  return r.value;
}

// Live checking for a money field. It deliberately doesn't filter keystrokes —
// rewriting a field under the caret while you type fights you. It checks every
// keystroke, says what's wrong under the field for as long as it's wrong, and
// tidies the number into its canonical form once you leave. The tidied value is
// sent through the field's own change handler so the owner's copy agrees.
//
// Returns the text component for chaining; `text.moneyCheck()` re-runs the check
// for code that writes the field programmatically.
function bindMoneyInput(text, setting, opts = {}) {
  const input = text.inputEl;
  // The iOS decimal pad has no minus key, so fields that may go negative keep
  // the full keyboard.
  if (!opts.allowNegative) input.setAttr("inputmode", "decimal");
  input.setAttr("autocomplete", "off");
  input.setAttr("spellcheck", "false");
  input.addClass("budget-money-input");

  const note = fieldNote(fieldNoteHost(setting, input), "budget-field-note budget-field-error");
  const check = () => {
    const r = parseMoneyInput(input.value, opts);
    note(r.ok ? null : r.message, { warn: true });
    input.toggleClass("budget-input-invalid", !r.ok);
    input.setAttr("aria-invalid", r.ok ? "false" : "true");
    return r;
  };
  input.addEventListener("input", check);
  input.addEventListener("blur", () => {
    const r = check();
    if (!r.ok || r.empty) return;
    const tidy = formatMoneyInput(r.value, opts);
    if (tidy === input.value) return;
    input.value = tidy;
    if (typeof input.dispatchEvent === "function" && typeof Event === "function") {
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  text.moneyCheck = check;
  return text;
}

// The live "what would this pattern catch" line under a merchant-pattern field.
// Returns a refresh function to call with the current pattern.
function bindPatternReach(setting, { transactions, rules, selfIndex = null, sample = null }) {
  const note = fieldNote(fieldNoteHost(setting, null), "budget-field-note budget-match-count");
  return (pattern) => {
    const d = describePatternReach(patternReach(pattern, transactions, rules, selfIndex), sample, pattern);
    note(d.text, { warn: d.warn });
  };
}

export { bindDateInput, bindMoneyInput, bindPatternReach, fieldNote, fieldNoteHost, requireMoney };
