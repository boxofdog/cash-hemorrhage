// Rules that name and categorize a transaction by its merchant text.

import { guessMerchantKey } from "./merchants.js";

function findMatchingRule(merchantRaw, rules) {
  const upper = (merchantRaw || "").toUpperCase();
  const index = rules.findIndex((r) => r.merchant_pattern && upper.includes(r.merchant_pattern.toUpperCase()));
  return index >= 0 ? { rule: rules[index], index } : null;
}

// The name shown in the UI: a rule's nickname if one is set, otherwise the
// best guess from the raw description. merchant_raw is always preserved and
// surfaced as a tooltip.
function displayMerchant(merchantRaw, rules) {
  const hit = findMatchingRule(merchantRaw, rules || []);
  if (hit && hit.rule.display_name) return hit.rule.display_name;
  return guessMerchantKey(merchantRaw);
}

// Grouping key for the subscription audit. Matching a rule is the strongest
// signal available — it consolidates charges whose raw text varies every month.
function subscriptionGroupKey(merchantRaw, rules) {
  const hit = findMatchingRule(merchantRaw, rules || []);
  if (hit) return hit.rule.display_name || hit.rule.merchant_pattern;
  return guessMerchantKey(merchantRaw) || merchantRaw || "Unknown";
}

// What a merchant pattern would actually do, as opposed to how much text it
// contains. Rules are checked in order and the first match wins, and a one-off
// override beats every rule — so a plain substring count overstates what a rule
// will categorize whenever an earlier rule or an override already has some of
// those transactions. This mirrors findMatchingRule exactly.
//
// selfIndex is the rule's position in `rules` when editing an existing one. A
// rule not saved yet is appended at the end, so every existing match beats it.
function patternReach(pattern, transactions, rules = [], selfIndex = null) {
  const p = String(pattern || "").trim().toUpperCase();
  if (!p) return null;
  const list = rules || [];
  const position = selfIndex == null ? list.length : selfIndex;
  const out = { matches: 0, overridden: 0, claimed: 0, categorizes: 0, claimedBy: [] };
  const byRule = new Map();
  (transactions || []).forEach((t) => {
    const raw = String((t && t.merchant_raw) || "").toUpperCase();
    if (!raw.includes(p)) return;
    out.matches++;
    if (t.override_label) {
      out.overridden++;
      return;
    }
    let earlier = -1;
    for (let i = 0; i < position; i++) {
      const r = list[i];
      if (r && r.merchant_pattern && raw.includes(String(r.merchant_pattern).toUpperCase())) {
        earlier = i;
        break;
      }
    }
    if (earlier >= 0) {
      out.claimed++;
      const name = list[earlier].display_name || list[earlier].merchant_pattern;
      byRule.set(name, (byRule.get(name) || 0) + 1);
      return;
    }
    out.categorizes++;
  });
  out.claimedBy = [...byRule.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count }));
  return out;
}

// The index a save would edit: the same pattern+label lookup every rule-saving
// path uses. null for a rule that doesn't exist yet.
function ruleIndexOf(rules, rule) {
  if (!rule) return null;
  const i = (rules || []).findIndex(
    (r) => r && r.merchant_pattern === rule.merchant_pattern && r.home_label === rule.home_label
  );
  return i >= 0 ? i : null;
}

// The sentence under a pattern field. `sample` is a raw description the pattern
// is meant to catch — the transaction being labelled — so a pattern that has
// drifted away from its own row says so before anything is saved.
function describePatternReach(reach, sample = null, pattern = "") {
  if (!reach) return { text: "Enter a pattern to see what it would match.", warn: false };
  const tx = (n) => `${n} transaction${n === 1 ? "" : "s"}`;
  const p = String(pattern || "").trim().toUpperCase();
  if (sample && p && !String(sample).toUpperCase().includes(p)) {
    return { text: "Doesn’t match the transaction you’re labelling — check it against the raw bank text above.", warn: true };
  }
  if (reach.matches === 0) {
    return { text: "Matches nothing in your history yet — check it against the raw bank text.", warn: true };
  }
  if (reach.categorizes === reach.matches) {
    return { text: `Will categorize ${tx(reach.matches)}.`, warn: false };
  }
  const why = [];
  reach.claimedBy
    .slice(0, 2)
    .forEach((c) => why.push(`${c.count} already ${c.count === 1 ? "goes" : "go"} to the “${c.name}” rule`));
  const more = reach.claimedBy.slice(2).reduce((s, c) => s + c.count, 0);
  if (more) why.push(`${more} to other rules`);
  if (reach.overridden) why.push(`${reach.overridden} ${reach.overridden === 1 ? "has" : "have"} a one-off override`);
  return {
    text: `Matches ${tx(reach.matches)} — will categorize ${reach.categorizes}. ${why.join("; ")}.`,
    warn: reach.categorizes === 0
  };
}

// Longest shared opening text across a group's raw descriptions, trimmed to a
// word boundary — a sensible default pattern when nicknaming a group.
function commonBaseName(strings) {
  if (!strings || strings.length === 0) return "";
  let prefix = strings[0];
  for (let i = 1; i < strings.length; i++) {
    const s = strings[i];
    let j = 0;
    while (j < prefix.length && j < s.length && prefix[j].toUpperCase() === s[j].toUpperCase()) j++;
    prefix = prefix.slice(0, j);
    if (!prefix) break;
  }
  // Trim trailing separators first ("Kindle Unltd*" -> "Kindle Unltd"); only
  // fall back to cutting at a word boundary if that leaves a partial word.
  prefix = prefix.replace(/[\s*#\-.,:;/\\]+$/, "").trim();
  const nextChar = strings[0].charAt(prefix.length);
  if (prefix.length > 3 && nextChar && /[A-Za-z0-9]/.test(nextChar)) {
    const cut = prefix.lastIndexOf(" ");
    if (cut > 2) prefix = prefix.slice(0, cut);
  }
  return prefix.trim();
}

function matchCategory(merchantRaw, rules) {
  const hit = findMatchingRule(merchantRaw, rules);
  return hit ? hit.rule.home_label : null;
}

function applyCategorization(transactions, rules) {
  for (const t of transactions) {
    if (t.override_label) {
      t.resolved_category = t.override_label; // override wins, but never touch the underlying rule
      continue;
    }
    t.resolved_category = matchCategory(t.merchant_raw, rules) || "Uncategorized";
  }
  return transactions;
}

export {
  applyCategorization, commonBaseName, describePatternReach, displayMerchant, findMatchingRule,
  patternReach, ruleIndexOf, subscriptionGroupKey
};
