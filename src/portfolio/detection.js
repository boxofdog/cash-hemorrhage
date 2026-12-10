// Which provider and account type a pasted statement is from.

import { detectPortfolioStatementType } from "./providers/fidelity.js";
import { PF_BRANDS, PF_FUND_WORDS, PF_PROVIDER_PROFILE } from "./providers/profiles.js";
import { pfNormalizeText } from "./text.js";

function pfCountPhrase(hay, phrase) {
  const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const re = new RegExp("(^|[^a-z0-9])" + esc + "(?=$|[^a-z0-9])", "g");
  let n = 0;
  while (re.exec(hay) && n < 5) n++;
  return n;
}

function pfProviderScores(text) {
  const hay = pfNormalizeText(text).toLowerCase();
  const scores = {};
  Object.entries(PF_BRANDS).forEach(([provider, b]) => {
    let score = b.strong.reduce((s, p) => s + (pfCountPhrase(hay, p) ? 3 : 0), 0);
    const re = new RegExp("(^|[^a-z0-9])" + b.name + "(?=$|[^a-z0-9])", "g");
    let m;
    let named = 0;
    while ((m = re.exec(hay)) && named < 5) {
      // The rest of the line — or, when the name ends the line (a fund name a
      // PDF wrapped), the next one.
      const rest = hay.slice(m.index + m[0].length, m.index + m[0].length + 120).split("\n");
      const after = rest[0].trim() ? rest[0] : rest[1] || "";
      if (!PF_FUND_WORDS.test(after)) named++;
    }
    scores[provider] = score + named;
  });
  return scores;
}

// Which kind of account. Counted, not first-found: an IRA statement can mention
// the 401(k) it was rolled over from, but it says IRA more.
const PF_TYPE_SIGNALS = [
  ["hsa", ["health savings account", "hsa"]],
  ["roth_ira", ["roth ira"]],
  // Each mention once: "Rollover IRA" is one mention of an IRA, not two.
  ["ira", ["individual retirement account", "individual retirement arrangement", "ira"]],
  ["401k", ["401(k)", "401k", "401 (k)"]],
  ["403b", ["403(b)", "403b"]],
  ["457b", ["457(b)", "457b"]],
  ["529", ["529 plan", "529 college", "529 savings", "college savings plan"]],
  ["pension", ["pension plan", "defined benefit"]],
  ["brokerage", ["brokerage account", "individual brokerage", "joint brokerage", "individual account", "joint account", "joint tenants", "joint wros", "schwab one", "individual tod", "individual - tod"]]
];

function pfDetectType(text) {
  // Web addresses are ads and links, not the account: "fidelity.com/hsa" in a
  // brokerage statement's footer doesn't make it an HSA statement.
  const hay = pfNormalizeText(text).toLowerCase().replace(/\S+\.(?:com|org|net|gov)\S*/g, " ");
  // "Roth IRA" is an IRA too; counted once, as the more specific of the two.
  const withoutRoth = hay.replace(/roth\s+ira/g, "roth");
  // "Brokerage account" is also the wrapper name for retirement accounts
  // ("Roth IRA Brokerage Account"), so on a tie the retirement type wins.
  const scores = PF_TYPE_SIGNALS.map(([type, phrases]) => [
    type,
    phrases.reduce((s, p) => s + pfCountPhrase(type === "ira" ? withoutRoth : hay, p), 0)
  ]).sort((a, b) => b[1] - a[1] || (a[0] === "brokerage") - (b[0] === "brokerage"));
  const [top, second] = scores;
  if (!top[1]) return { type: null, sure: false };
  // The rule the Fidelity detector always had: an HSA statement can carry
  // retirement boilerplate, but nothing else says "health savings account".
  if (hay.includes("health savings account")) {
    const hsa = scores.find((s) => s[0] === "hsa");
    if (hsa[1] >= top[1]) return { type: "hsa", sure: true };
  }
  // Brokerage losing a tie is for "Roth IRA Brokerage Account" — an HSA only
  // mentioned in passing ("open a Fidelity HSA", in an ad) doesn't get it. An
  // HSA statement says "health savings account" somewhere.
  if (top[0] === "hsa" && !hay.includes("health savings account")) return { type: "hsa", sure: top[1] > second[1] };
  return { type: top[0], sure: top[1] > second[1] || second[0] === "brokerage" };
}

// Provider, account type, and how sure the read is.
function detectPortfolioStatement(rawText) {
  const text = pfNormalizeText(rawText);
  const scores = pfProviderScores(text);
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [topName, top] = ranked[0];
  const [secondName, second] = ranked[1];
  const provider = top >= 2 ? topName : null;
  const mixed = !!provider && second >= 2 && second >= top - 1;
  const reasons = [];

  // Fidelity's own statements are recognised exactly as they always were —
  // with one exception. The HSA detector only ever needed "Beginning/Ending
  // Account Value", which every Fidelity brokerage and IRA statement prints
  // too. When nothing says HSA and the statement plainly says what else it
  // is, it isn't read as an HSA.
  // The shortcut only applies to a statement that is plainly Fidelity's and
  // plainly that kind of account. The old detector keys on wording — "Ending
  // Account Value", "Change in Market Value" — that any company's statement can
  // print, so on its own it filed a TIAA 403(b) into the Fidelity 401(k), and a
  // Fidelity brokerage statement with an HSA ad on it into the HSA.
  const kind = pfDetectType(text);
  const legacy = detectPortfolioStatementType(text);
  // NetBenefits statements are workplace plans, and they advertise IRAs and
  // brokerage accounts ("roll old plans into a Fidelity Rollover IRA"). So the
  // 401(k) reader only gives way to a statement that is surely a different
  // workplace plan — a 403(b), a 457(b), a pension, a 529.
  const fits =
    legacy === "hsa"
      ? kind.type === "hsa"
      : !(kind.sure && ["403b", "457b", "pension", "529"].includes(kind.type));
  if (legacy && provider === "Fidelity" && !mixed && fits) {
    const sure = legacy === "401k" || !kind.type || kind.sure;
    if (!sure) reasons.push("Couldn't tell for certain what kind of account this is.");
    return { profileId: `fidelity_${legacy}`, provider: "Fidelity", type: legacy, confidence: sure ? "high" : "low", reasons };
  }

  if (!provider) reasons.push("Couldn't tell which company this statement is from.");
  else if (mixed) reasons.push(`It reads partly like ${topName} and partly like ${secondName}.`);
  if (!kind.type) reasons.push("Couldn't tell what kind of account this is.");
  else if (!kind.sure) reasons.push("Couldn't tell for certain what kind of account this is.");

  return {
    profileId: provider ? PF_PROVIDER_PROFILE[provider] : "generic",
    provider,
    type: kind.type,
    confidence: provider && !mixed && kind.type && kind.sure ? "high" : "low",
    reasons
  };
}

export { detectPortfolioStatement, pfDetectType, pfProviderScores };
