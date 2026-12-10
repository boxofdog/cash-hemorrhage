// The original Fidelity NetBenefits (401(k)) and Fidelity HSA statement readers.

import {
  pfFindAmount, pfFindPercent, pfFindPeriod, pfMoney, pfNormalizeText, pfPercent,
  pfPeriodFromMonth
} from "../text.js";

function detectPortfolioStatementType(rawText) {
  const text = pfNormalizeText(rawText);
  const hay = text.toLowerCase();

  const hsaSignals = [
    "fidelity health savings account",
    "health savings account",
    "beginning account value",
    "ending account value"
  ].filter((s) => hay.includes(s)).length;

  const k401Signals = [
    "netbenefits",
    "retirement savings statement",
    "401k plan",
    "401(k) plan",
    "vested balance",
    "your personal rate of return",
    "change in market value",
    "market value of your account"
  ].filter((s) => hay.includes(s)).length;

  // HSA wins ties: an HSA statement can mention retirement wording in
  // boilerplate, but a 401(k) statement does not say "health savings account".
  if (hay.includes("health savings account") && hsaSignals >= 2) return "hsa";
  if (k401Signals >= 2) return "401k";
  if (hsaSignals >= 2) return "hsa";
  return null;
}

// Holdings are read from the specific section that lists them, not scraped
// from anywhere a name happens to precede a number. A loose scraper picked up
// contribution rows ("Employer Contributions $175.66") as if they were funds,
// and wrong holdings are worse than none.
function pfSection(text, startLabels, endLabels) {
  const lower = text.toLowerCase();
  let from = -1;
  for (const l of startLabels) {
    const i = lower.indexOf(l.toLowerCase());
    if (i >= 0 && (from < 0 || i < from)) from = i;
  }
  if (from < 0) return "";
  let to = text.length;
  for (const l of endLabels) {
    const i = lower.indexOf(l.toLowerCase(), from + 1);
    if (i >= 0 && i < to) to = i;
  }
  return text.slice(from, to);
}

// 401(k): the Additional Fund Information table gives the fund name alongside
// its stocks/bonds/other split — the most reliable place to read the name.
function pf401Holdings(text, endingValue) {
  const sec = pfSection(
    text,
    ["Additional Fund Information"],
    ["Blended investments generally", "Your Account Information", "Your Contribution Elections"]
  );
  const out = [];
  const re = /^[ \t]*([A-Z][A-Za-z0-9&'().\/-]*(?:[ \t]+[A-Za-z0-9&'().\/-]+){0,6}?)[ \t]+(\d{1,3})[ \t]*%[ \t]+(\d{1,3})[ \t]*%[ \t]+(\d{1,3})[ \t]*%[ \t]*$/gm;
  let m;
  let guard = 0;
  while ((m = re.exec(sec)) !== null && guard++ < 50) {
    const name = m[1].trim();
    if (/^(blended|investment|total|stocks|bonds|short)/i.test(name)) continue;
    out.push({ name });
  }
  // Only attach a market value when there is exactly one fund and we know the
  // account total — otherwise the split is unknown and inventing it is wrong.
  if (out.length === 1 && typeof endingValue === "number") out[0].market_value = endingValue;
  return out;
}

// HSA: the Top Holdings table, "DESCRIPTION $802 100%". Names can wrap, so the
// value row is matched and the preceding non-numeric lines form the name.
function pfHsaHoldings(text) {
  const sec = pfSection(
    text,
    ["Top Holdings", "Account Holdings", "Holdings"],
    ["Income Summary", "Contributions and Distributions", "Please note that"]
  );
  if (!sec) return [];
  const lines = sec.split("\n").map((l) => l.trim()).filter(Boolean);
  const out = [];
  let nameParts = [];
  for (const line of lines) {
    const m = line.match(/^(.*?)[ \t]*\$?\s*([\d,]+(?:\.\d{2})?)[ \t]+(\d{1,3})[ \t]*%[ \t]*$/);
    if (m) {
      const inline = m[1].trim();
      const name = (inline ? [...nameParts, inline] : nameParts).join(" ").trim();
      nameParts = [];
      const value = pfMoney(m[2]);
      if (!name || /^(total|description|percent|account)/i.test(name)) continue;
      if (value == null) continue;
      out.push({ name, market_value: value });
      continue;
    }
    // Column headers must reset the name buffer, not join it — otherwise
    // "Description Value" ends up prefixed onto the first holding's name.
    if (/^(top holdings|account holdings|holdings|description|value|percent of|account|description\s+value|percent)\b/i.test(line)) {
      nameParts = [];
      continue;
    }
    if (/\d/.test(line) && !/[A-Za-z]{3}/.test(line)) continue;
    nameParts.push(line);
    if (nameParts.length > 4) nameParts.shift();
  }
  return out;
}

function parseFidelityNetBenefitsStatement(rawText, monthHint) {
  const text = pfNormalizeText(rawText);
  const warnings = [];
  const period = pfFindPeriod(text) || pfPeriodFromMonth(monthHint);
  if (!pfFindPeriod(text) && period) warnings.push("Statement period taken from the month you selected.");

  const snapshot = {
    account_id: "fidelity_401k",
    statement_start: period ? period.start : null,
    statement_end: period ? period.end : null,
    beginning_value: pfFindAmount(text, ["Beginning Balance", "Beginning Value"]),
    ending_value: pfFindAmount(text, ["Ending Balance", "Ending Value", "Market Value of Your Account"]),
    vested_value: pfFindAmount(text, ["Vested Balance", "Vested Value"]),
    change_in_market_value: pfFindAmount(text, ["Change In Market Value", "Change in Market Value"]),
    personal_rate_of_return: pfFindPercent(text, [
      "Your Personal Rate of Return",
      "Personal Rate of Return"
    ])
  };

  const holdings = pf401Holdings(text, snapshot.ending_value);
  if (holdings.length) snapshot.holdings = holdings;
  else warnings.push("No fund holdings recognized.");

  // "Stocks Bonds Short-Term/Other" followed by three percentages.
  const alloc = text.match(
    /Stocks\s+Bonds\s+Short-?Term\s*\/?\s*Other[\s\S]{0,120}?(\d{1,3}(?:\.\d+)?)\s*%?\s+(\d{1,3}(?:\.\d+)?)\s*%?\s+(\d{1,3}(?:\.\d+)?)\s*%?/i
  );
  if (alloc) {
    const s = pfPercent(alloc[1]);
    const b = pfPercent(alloc[2]);
    const o = pfPercent(alloc[3]);
    if (s != null && b != null && o != null) {
      snapshot.allocation = { stocks_pct: s, bonds_pct: b, short_term_other_pct: o };
    }
  }
  if (!snapshot.allocation) warnings.push("Asset allocation not recognized.");
  if (snapshot.vested_value == null) warnings.push("Vested balance not recognized.");
  if (snapshot.personal_rate_of_return == null) warnings.push("Personal rate of return not recognized.");

  return { snapshot, warnings, type: "401k" };
}

function parseFidelityHsaStatement(rawText, monthHint) {
  const text = pfNormalizeText(rawText);
  const warnings = [];
  // Fidelity's HSA statement detail view carries no statement period at all, so
  // the month can be supplied explicitly in the import modal. That is user
  // input, not an inferred value.
  const period = pfFindPeriod(text) || pfPeriodFromMonth(monthHint);
  if (!pfFindPeriod(text) && period) warnings.push("Statement period taken from the month you selected.");

  const snapshot = {
    account_id: "fidelity_hsa",
    statement_start: period ? period.start : null,
    statement_end: period ? period.end : null,
    beginning_value: pfFindAmount(text, ["Beginning Account Value", "Beginning Value", "Beginning Balance"]),
    ending_value: pfFindAmount(text, [
      "Ending Account Value",
      "Ending Value",
      "Ending Balance",
      "Account Value"
    ]),
    change_from_last_period: pfFindAmount(text, [
      "Change from Last Period",
      "Change From Last Period",
      "Change in Account Value",
      "Change In Account Value"
    ]),
    // Fidelity's own wording. This is NOT purely market gain — it can include
    // distributions, income and other activity — so it keeps their label.
    change_in_investment_value: pfFindAmount(text, ["Change in Investment Value", "Change In Investment Value"])
  };

  const holdings = pfHsaHoldings(text);
  if (holdings.length) snapshot.holdings = holdings;

  if (snapshot.beginning_value == null) warnings.push("Beginning account value not recognized.");
  if (snapshot.change_from_last_period == null) warnings.push("Change from last period not recognized.");
  if (snapshot.change_in_investment_value == null) warnings.push("Change in investment value not recognized.");

  // Omit rather than invent: strip keys we could not read.
  Object.keys(snapshot).forEach((k) => {
    if (snapshot[k] == null && !["statement_start", "statement_end", "ending_value"].includes(k)) {
      delete snapshot[k];
    }
  });

  return { snapshot, warnings, type: "hsa" };
}

export {
  detectPortfolioStatementType, parseFidelityHsaStatement, parseFidelityNetBenefitsStatement,
  pfSection
};
