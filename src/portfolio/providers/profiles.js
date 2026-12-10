// What each provider's statement calls things: the fields every statement has,
// the labels each provider uses for them, and the words that identify a provider.

import { parseFidelityHsaStatement, parseFidelityNetBenefitsStatement } from "./fidelity.js";

//
// One engine, many statements. Fidelity's 401(k) and HSA parsers above were
// tuned against real statements and are kept exactly as they are — a Fidelity
// statement that imported before imports identically now. Every other statement
// goes through the generic reader below, which looks for the handful of figures
// nearly every investment statement prints (beginning and ending value, money in
// and out, market change, rate of return) under whichever of the common names
// the provider happens to use. Provider profiles only add that provider's own
// wording to the front of the list; they never replace the shared list, so an
// unfamiliar phrasing still has the generic names to fall back on.
//
// Named providers other than Fidelity were written from general knowledge of
// their statements, not from real pasted samples. That is why anything short of
// a confident read goes to a review step instead of being saved.

// Every figure a statement can carry, in the order a card lists them. The keys
// are the stored snapshot's own, so snapshots imported before this engine read
// exactly as they did.
const PF_FIELDS = [
  { key: "beginning_value", label: "Beginning value", kind: "money" },
  { key: "ending_value", label: "Ending value", kind: "money", required: true },
  { key: "contributions", label: "Contributions", kind: "money" },
  { key: "withdrawals", label: "Withdrawals", kind: "money" },
  { key: "income", label: "Dividends & interest", kind: "money" },
  { key: "fees", label: "Fees", kind: "money" },
  { key: "change_in_market_value", label: "Change in market value", kind: "money" },
  { key: "change_from_last_period", label: "Change from last period", kind: "money" },
  // Fidelity's HSA wording, kept: it is not purely market gain.
  { key: "change_in_investment_value", label: "Change in investment value", kind: "money" },
  { key: "vested_value", label: "Vested balance", kind: "money" },
  { key: "personal_rate_of_return", label: "Your personal rate of return", kind: "percent" }
];

// Figures whose label already says the money went out.
const PF_OUTFLOWS = new Set(["withdrawals", "fees"]);

// The shared vocabulary. Order is load-bearing: the first label that finds a
// value wins, so the specific names lead and the loose ones trail.
const PF_BASE_LABELS = {
  beginning_value: [
    "Beginning Balance", "Beginning Value", "Beginning Account Value", "Beginning Market Value",
    "Starting Balance", "Starting Value", "Opening Balance", "Opening Value",
    "Balance at Beginning of Period", "Value at Beginning of Period", "Beginning of Period Value",
    "Previous Balance", "Prior Balance"
  ],
  ending_value: [
    "Ending Balance", "Ending Value", "Ending Account Value", "Ending Market Value",
    "Closing Balance", "Closing Value", "Balance at End of Period", "Value at End of Period",
    "End of Period Value", "Total Account Value", "Market Value of Your Account", "Your Account Balance",
    "Total Account Balance", "Total Value", "Account Value", "Account Balance", "Current Balance", "Total Balance"
  ],
  contributions: ["Total Contributions", "Contributions/Deposits", "Deposits and Contributions", "Contributions", "Deposits", "Additions"],
  withdrawals: ["Total Withdrawals", "Withdrawals/Distributions", "Withdrawals", "Distributions"],
  income: ["Dividends and Interest", "Dividends & Interest", "Dividend and Capital Gain Income", "Total Income", "Dividends", "Income"],
  fees: ["Total Fees", "Fees and Expenses", "Fees & Expenses", "Administrative Fees", "Account Fees", "Fees"],
  change_in_market_value: [
    "Change in Market Value", "Market Value Change", "Change in Value of Investments", "Investment Gain/Loss",
    "Market Gain/Loss", "Gain/Loss", "Investment Earnings", "Change in Value"
  ],
  change_from_last_period: ["Change from Last Period", "Change in Account Value", "Net Change", "Total Change"],
  change_in_investment_value: ["Change in Investment Value"],
  vested_value: ["Total Vested Balance", "Vested Account Balance", "Vested Balance", "Vested Value"],
  personal_rate_of_return: [
    "Your Personal Rate of Return", "Personal Rate of Return", "Personal Performance",
    "Your Rate of Return", "Rate of Return", "Total Return"
  ]
};

// Words that, sitting right before a label, mean the match is a different
// figure. "Account Value" must not read "Beginning Account Value" as the ending
// value, nor "Change in Account Value"; "Contributions" must not read one
// source's line ("Employer Contributions") as the total. Checked in code rather
// than with a regex lookbehind, which older iOS WebKit can't compile.
const PF_AVOID_BEFORE = {
  ending_value:
    /(?:beginning|starting|opening|prior|previous|vested|average|change\s+(?:in|of|from)|net\s+change\s+in|deferral|employee|employer|match|source|fund)\s*$/i,
  // One source's line is never the total.
  contributions:
    /(?:employer|employee|your|company|matching|match|roth|(?:pre|after|before)\s*-?\s*tax|profit[\s-]*sharing|safe\s+harbor|voluntary|elective|non\s*-?\s*elective|deferral|rollover|catch\s*-?\s*up|year-to-date|ytd)\s*$/i,
  // "Capital gain distributions" are income paid out by funds, not money out.
  withdrawals: /(?:employer|employee|your|company|roth|(?:pre|after|before)\s*-?\s*tax|rollover|loan|capital\s+gains?|gain|dividend|income|fund|reinvested|year-to-date|ytd)\s*$/i,
  // Gains on the holdings list, not the account's change for the period.
  change_in_market_value: /(?:year-to-date|ytd|unrealized|realized|short-term|long-term|total\s+unrealized)\s*$/i,
  // "Fixed Income" is an asset class.
  income: /(?:fixed|year-to-date|ytd)\s*$/i,
  personal_rate_of_return: /(?:year-to-date|ytd|annualized|since\s+inception|\d-year|one-year|five-year|ten-year)\s*$/i
};

// Each provider's own wording, tried before the shared list.
const PF_PROFILES = {
  // Exactly the parsers Fidelity statements have always gone through.
  fidelity_401k: { provider: "Fidelity", type: "401k", legacy: (raw, hint) => parseFidelityNetBenefitsStatement(raw, hint) },
  fidelity_hsa: { provider: "Fidelity", type: "hsa", legacy: (raw, hint) => parseFidelityHsaStatement(raw, hint) },
  // Fidelity's other statements (brokerage, IRA) use its account-value wording.
  fidelity: {
    provider: "Fidelity",
    labels: {
      beginning_value: ["Beginning Account Value", "Beginning Net Account Value"],
      ending_value: ["Ending Account Value", "Ending Net Account Value"],
      change_in_investment_value: ["Change in Investment Value"]
    }
  },
  vanguard: {
    provider: "Vanguard",
    labels: {
      beginning_value: ["Beginning balance", "Balance on"],
      ending_value: ["Total account value", "Ending balance", "Your total assets"],
      change_in_market_value: ["Market value change", "Change in market value", "Investment gain/loss"],
      personal_rate_of_return: ["Personal performance", "Your personal rate of return"]
    }
  },
  empower: {
    provider: "Empower",
    labels: {
      beginning_value: ["Beginning Balance"],
      ending_value: ["Ending Balance", "Your Balance", "Account Balance"],
      contributions: ["Total Contributions"],
      change_in_market_value: ["Gain/Loss", "Investment Gain/Loss", "Change in Value"],
      personal_rate_of_return: ["Personal Rate of Return", "Rate of Return"]
    }
  },
  schwab: {
    provider: "Charles Schwab",
    labels: {
      beginning_value: ["Starting Value", "Beginning Value"],
      ending_value: ["Ending Value", "Total Account Value", "Account Value"],
      contributions: ["Deposits"],
      income: ["Dividends and Interest"],
      change_in_market_value: ["Change in Value of Investments"]
    }
  },
  generic: { provider: null, labels: {} }
};

const PF_PROVIDER_PROFILE = { Fidelity: "fidelity", Vanguard: "vanguard", Empower: "empower", "Charles Schwab": "schwab" };

// Recognising the provider. Strong signals are the company's own domain and
// legal names, which only appear on its own statements. A bare mention of the
// name counts for much less, and not at all when it's the start of a fund name:
// a Fidelity 401(k) holding "Vanguard Target Retirement 2050 Trust" is still a
// Fidelity statement.
const PF_BRANDS = {
  Fidelity: {
    strong: ["netbenefits", "fidelity.com", "fidelity investments", "fidelity brokerage services", "national financial services", "fidelity health savings account"],
    name: "fidelity"
  },
  Vanguard: { strong: ["vanguard.com", "vanguard brokerage services", "vanguard marketing corporation"], name: "vanguard" },
  Empower: {
    strong: ["empower.com", "empowermyretirement", "empower retirement", "empower financial services", "empower annuity", "great-west"],
    name: "empower"
  },
  "Charles Schwab": {
    strong: ["schwab.com", "charles schwab & co", "charles schwab and co", "schwab one", "charles schwab bank"],
    name: "schwab"
  }
};

const PF_FUND_WORDS = /\b(?:fund|funds|etf|index|target|trust|admiral|investor|institutional|portfolio|freedom|contrafund|spartan|select|growth|income|value|bond|stock|market|s&p|500|money)\b/i;

export {
  PF_AVOID_BEFORE, PF_BASE_LABELS, PF_BRANDS, PF_FIELDS, PF_FUND_WORDS, PF_OUTFLOWS, PF_PROFILES,
  PF_PROVIDER_PROFILE
};
