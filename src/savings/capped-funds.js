// Capped funds: a goal whose balance is an account's, and the transfers that
// fill it.

import { cashAccount } from "../budget/balance-source.js";
import { daysBetween, todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { cappedFunds } from "./goal-kinds.js";
import {
  livePairPartner, notTransferTogether, P2P_WORDS, PAY_WORDS, TRANSFER_WORDS
} from "../transactions/transfers.js";

//
// A capped fund is a savings goal whose balance is a bank account's, not a
// ledger of contributions. It is for money that should sit at a level — an
// emergency buffer, an "oopsie fund" — rather than reach a finish line, so the
// amount it is set to is a ceiling: where it stops asking for surplus, not a
// target to hit by a date.
//
// It lives in savings_goals.json beside ordinary goals, marked kind "capped":
//   target_amount  the ceiling
//   account_id     the account whose live balance IS the fund's balance
//   placement      where the Overview shows it: "hero", "cards" or "goals"
// It never carries saved_amount or contributions. The account is the record,
// so there is nothing to log, match or hold back from free cash.

const FUND_PLACEMENTS = ["hero", "cards", "goals"];

const FUND_PLACEMENT_LABELS = { hero: "In the hero", cards: "As a card", goals: "In Savings goals" };

const FUND_PLACEMENT_PLACES = { hero: "the hero", cards: "the cards", goals: "Savings goals" };

// A suggestion under a dollar is noise — nobody schedules a $0.40 transfer.
const FUND_MIN_SUGGESTION = 1;

// How far apart the two halves of a transfer may post and still be paired.
// Same-bank transfers post the same day; between banks it can take a few
// business days.
const FUND_TRANSFER_WINDOW_DAYS = 3;

// A balance older than this is shown as stale, since the fund claims to be live.
const FUND_STALE_DAYS = 3;

// Older than this, or of unknown age, and the fund asks for nothing: a balance
// SimpleFIN stopped updating weeks ago can't say how much room is left.
const FUND_ASK_MAX_AGE_DAYS = 14;

function fundPlacement(fund) {
  return FUND_PLACEMENTS.includes(fund && fund.placement) ? fund.placement : "cards";
}

// Where the fund stands, read off its account. `known` is false when the
// account is gone or has no balance yet; everything that acts on the fund
// checks it, because a missing balance is not an empty fund and must never be
// treated as one — that would ask for the whole ceiling.
function fundProgress(fund, accounts) {
  const account = (accounts || []).find((a) => a && a.id === fund.account_id) || null;
  const target = round2(Math.max(0, Number(fund.target_amount) || 0));
  const raw = account ? account.current_balance : null;
  const known = raw != null && raw !== "" && Number.isFinite(Number(raw));
  const saved = known ? round2(Number(raw)) : 0;
  // An overdrawn account holds nothing toward the ceiling, not less than nothing.
  const counted = Math.max(0, saved);
  return {
    saved,
    target,
    remaining: known ? round2(Math.max(0, target - counted)) : 0,
    over: known ? round2(Math.max(0, saved - target)) : 0,
    pct: known && target > 0 ? Math.min(100, (counted / target) * 100) : 0,
    complete: known && target > 0 && saved >= target,
    known,
    account,
    asOf: account ? account.balance_as_of || null : null
  };
}

// Whether the balance is recent enough to act on. An unknown date counts as too
// old: accounts synced before balances carried a date get one at the next sync.
function fundBalanceAge(progress, todayStr = todayLocal()) {
  return progress && progress.asOf ? daysBetween(progress.asOf, todayStr) : null;
}

function fundBalanceFresh(progress, todayStr = todayLocal()) {
  const age = fundBalanceAge(progress, todayStr);
  return age != null && age <= FUND_ASK_MAX_AGE_DAYS;
}

// How much of a surplus a capped fund takes. Its share is weighted by how empty
// it is: empty, it can take the whole surplus; half full, half of it; nine
// tenths full, a tenth. So it eases off as it nears the ceiling instead of
// swallowing surplus to close the last few dollars, while a large surplus still
// fills it: the share is capped only by the room left under the ceiling.
//
// The share is worked out from where the period started, not from now. `moved`
// is what has already gone into the fund from checking this period; the fund's
// balance less that is where it began, and the ask is its share less what's
// been moved. Without it, doing what the fund asked made it ask again: the
// surplus and the room both shrank, the taper re-applied, and "Move $400"
// became "Move $40", then "$21.60", all in the same period.
// `startSurplus` is the surplus as it was before any fund's moves this period
// (allocateToFunds adds them all back); on its own it defaults to this fund's.
function fundShare(fund, surplus, accounts, { moved = 0, startSurplus = null } = {}) {
  const progress = fundProgress(fund, accounts);
  const done = Math.max(0, round2(moved || 0));
  const now = Math.max(0, surplus || 0);
  const none = { amount: 0, weight: 0, progress, moved: done, periodShare: 0 };
  if (!progress.known || !(progress.target > 0)) return none;
  const startSaved = Math.max(0, progress.saved - done);
  const startRoom = Math.max(0, progress.target - startSaved);
  const begin = startSurplus == null ? now + done : Math.max(0, startSurplus);
  if (!(startRoom > 0) || !(begin > 0)) return none;
  const weight = Math.min(1, startRoom / progress.target);
  const periodShare = round2(Math.min(startRoom, begin * weight));
  const amount = round2(Math.min(periodShare - done, progress.remaining, now));
  if (!(amount >= FUND_MIN_SUGGESTION)) return Object.assign(none, { weight, periodShare });
  return { amount, weight, progress, moved: done, periodShare };
}

// Why a fund got what it got, in the words the Overview shows.
function fundReason(share) {
  const p = share.progress;
  const cap = `$${p.target.toFixed(2)} cap`;
  const moved = share.moved > 0 ? ` ($${share.moved.toFixed(2)} of $${share.periodShare.toFixed(2)} already moved in this period)` : "";
  // Only a balance that isn't overdrawn actually lands on the cap.
  if (Math.abs(share.amount - p.remaining) < 0.005 && p.saved >= 0) return `tops it up to its ${cap}${moved}`;
  const when = share.moved > 0 ? " when the period began" : "";
  const startSaved = p.saved - (share.moved || 0);
  if (startSaved <= 0) return `empty${when}, so it takes all of what's left toward its ${cap}${moved}`;
  // Floor, not round: 99.6% full reads "99% full, takes 1%", never "100% full,
  // takes 0%" beside a non-zero amount.
  const full = Math.max(1, Math.floor((startSaved / p.target) * 100));
  return `${full}% full${when}, so it takes ${100 - full}% of what's left \u2014 eases off near its ${cap}${moved}`;
}

// What has gone into each capped fund from checking this period, net of what
// came back out. Counted from live transfer pairs whose other half is in the
// cash-on-hand account (the first checking account, the one whose balance the
// surplus is measured from), dated by that half: it is when the cash left that
// matters, and a transfer that left last period and landed this one belongs to
// last period.
function fundMovesThisPeriod(transactions, goals, accounts, fromStr, toStr) {
  const funds = cappedFunds(goals).filter((f) => f.account_id);
  const out = {};
  if (!funds.length || !fromStr) return out;
  const cash = cashAccount(accounts);
  if (!cash) return out;
  const byId = new Map((transactions || []).filter((t) => t && t.id).map((t) => [t.id, t]));
  funds.forEach((fund) => {
    let net = 0;
    (transactions || []).forEach((t) => {
      if (!t || t.account_id !== fund.account_id) return;
      const partner = livePairPartner(t, byId);
      if (!partner || partner.account_id !== cash.id || !partner.date) return;
      if (partner.date < fromStr || (toStr && partner.date >= toStr)) return;
      net += Number(t.amount) || 0;
    });
    out[fund.id] = round2(net);
  });
  return out;
}

// Splits a surplus across capped funds, emptiest first, each taking its
// weighted share of what the ones before it left. Only ever handed money that
// is already surplus; it never reaches into obligations or the spending buffer.
// A fund whose balance is unknown or too old to trust asks for nothing.
//
// The split is made on the period's starting position: every fund's moves are
// added back to the surplus first, each share comes out of that, and only then
// does each fund's own moves come off its ask. Adding back one fund's moves at
// a time let a move into one fund change what the others asked for.
// `periods` reports, per fund, what it was due this period and what has been
// moved, so the Overview can say it's done for the period rather than nothing.
function allocateToFunds(goals, surplus, accounts, { moves = {}, todayStr = todayLocal() } = {}) {
  const breakdown = [];
  const periods = {};
  const eligible = cappedFunds(goals)
    .map((fund) => {
      const p = fundProgress(fund, accounts);
      const moved = Math.max(0, round2((moves && moves[fund.id]) || 0));
      const startPct = p.target > 0 ? Math.max(0, p.saved - moved) / p.target : 1;
      return { fund, p, moved, startPct };
    })
    .filter((x) => x.p.known && fundBalanceFresh(x.p, todayStr))
    .sort((a, b) => a.startPct - b.startPct);
  let now = Math.max(0, round2(surplus));
  let start = round2(now + eligible.reduce((sum, x) => sum + x.moved, 0));
  eligible.forEach(({ fund, moved }) => {
    const share = fundShare(fund, now, accounts, { moved, startSurplus: start });
    periods[fund.id] = { moved: share.moved, share: share.periodShare };
    start = round2(Math.max(0, start - share.periodShare));
    if (share.amount <= 0) return;
    breakdown.push({ id: fund.id, target: fund.name, amount: share.amount, reason: fundReason(share), fund: true });
    now = round2(now - share.amount);
  });
  return { breakdown, total: round2(breakdown.reduce((s, b) => s + b.amount, 0)), periods };
}

// Capped funds' accounts. Money in them is the fund's, not this period's cash:
// spending paid straight from a fund mustn't draw down the spending allowance,
// and its history mustn't size the allowance either. A bill paid from one is
// still a bill paid, though, so those rows stay visible to the matching that
// releases a bill's reserve — see classifyBufferSpending's outsideAllowance.
function fundAccountIds(goals) {
  return new Set(cappedFunds(goals).map((f) => f.account_id).filter(Boolean));
}

function withoutFundAccountRows(transactions, goals) {
  const ids = fundAccountIds(goals);
  if (!ids.size) return transactions || [];
  return (transactions || []).filter((t) => !(t && ids.has(t.account_id)));
}

// Which category the two halves of a fund transfer are filed under when
// neither half already has one. "Savings" is where this plugin has always filed
// money moved to savings (see linkContribution). A name someone has made count
// as spending is left alone and the next free name is used, so no existing
// category is ever flipped from spending to transfer.
function fundTransferCategory(categoryMeta) {
  const byName = new Map((categoryMeta || []).filter((c) => c && c.name).map((c) => [c.name, c]));
  for (let n = 1; n < 50; n++) {
    const name = n === 1 ? "Savings" : n === 2 ? "Savings Transfer" : `Savings Transfer ${n - 1}`;
    const c = byName.get(name);
    if (!c) return { name, create: true };
    if (c.is_transfer) return { name, create: false };
  }
  return { name: "Savings Transfer (capped funds)", create: true };
}

// The two halves of transfers between a capped fund's account and any other
// account, so that neither half reads as spending or income.
//
// Deliberately narrow, because a wrong pair hides real spending. The half
// outside the fund is the one that would otherwise count as spending or income,
// so it has to show on its own that it is a transfer:
//   - the fund-side half must be uncategorised, and not labelled by hand;
//   - the other half must be filed as a transfer that isn't a debt payment, or
//     be uncategorised with a description that reads like a transfer ("To Share
//     00", "Online Transfer to SAV"). A $100 ATM withdrawal and a $100 direct
//     deposit into savings two days apart are not a transfer, and neither is a
//     Zelle payment that happens to say "transfer";
//   - never a credit card's row, nor anything filed as a debt payment. A card
//     payment the same size as a savings move on the same payday is common, and
//     pairing with it would leave the real transfer counted as spending;
//   - opposite signs, the same amount to the cent, posted within
//     FUND_TRANSFER_WINDOW_DAYS of each other;
//   - each half pairs once, ever. transfer_pair records the partner, and a half
//     whose partner still exists is never offered again.
// Nearest dates pair first, then a half already filed as a transfer over one
// that only reads like one. Returns what to change; applyFundTransferPairs
// changes it. `accounts` (to know the cards) and `debtCategories` are optional
// so the rules can be tested on their own.
function pairFundTransfers(transactions, goals, categoryMeta, { accounts = null, debtCategories = null } = {}) {
  const funds = cappedFunds(goals).filter((f) => f.account_id);
  if (!funds.length) return [];
  const txs = transactions || [];
  const cards = new Set((accounts || []).filter((a) => a && a.type === "credit_card").map((a) => a.id));
  const debtCats = new Set(["Credit Card Payment", "BNPL"].concat([...(debtCategories || [])]));
  const transferNames = new Set(
    (categoryMeta || []).filter((c) => c && c.is_transfer && c.name && !debtCats.has(c.name)).map((c) => c.name)
  );
  const uncategorised = (t) => !t.override_label && (!t.resolved_category || t.resolved_category === "Uncategorized");
  const readsAsTransfer = (t) => {
    const d = String(t.merchant_raw || "");
    return TRANSFER_WORDS.test(d) && !P2P_WORDS.test(d);
  };
  const byId = new Map(txs.filter((t) => t && t.id).map((t) => [t.id, t]));
  const usable = (t) =>
    !!t &&
    !!t.id &&
    !!t.date &&
    !!t.account_id &&
    Number.isFinite(t.amount) &&
    t.amount !== 0 &&
    !livePairPartner(t, byId);
  const fallback = fundTransferCategory(categoryMeta).name;

  const used = new Set();
  const out = [];
  funds.forEach((fund) => {
    const fundSide = [];
    const otherSide = [];
    txs.forEach((t, i) => {
      if (used.has(i) || !usable(t)) return;
      if (t.account_id === fund.account_id) {
        // Pay landing in savings (a split direct deposit) is income, however
        // neatly its amount lines up with something.
        if (uncategorised(t) && !PAY_WORDS.test(String(t.merchant_raw || ""))) fundSide.push(i);
      } else if (!cards.has(t.account_id)) {
        if (transferNames.has(t.resolved_category) || (uncategorised(t) && readsAsTransfer(t))) otherSide.push(i);
      }
    });
    if (!fundSide.length || !otherSide.length) return;

    const candidates = [];
    fundSide.forEach((fi) => {
      const f = txs[fi];
      otherSide.forEach((oi) => {
        const o = txs[oi];
        if (Math.sign(o.amount) === Math.sign(f.amount)) return;
        if (Math.abs(Math.abs(o.amount) - Math.abs(f.amount)) > 0.005) return;
        // You said these two aren't a transfer.
        if (notTransferTogether(f, o)) return;
        const gap = Math.abs(daysBetween(f.date, o.date));
        if (!(gap <= FUND_TRANSFER_WINDOW_DAYS)) return;
        candidates.push({ fi, oi, gap, filed: transferNames.has(o.resolved_category) ? 0 : 1, told: readsAsTransfer(f) ? 0 : 1 });
      });
    });
    candidates
      // A fund-side row that reads like a transfer beats one that doesn't, so
      // of two same-sized deposits the transfer is taken, not the stray one.
      .sort((a, b) => a.gap - b.gap || a.filed - b.filed || a.told - b.told || a.fi - b.fi || a.oi - b.oi)
      .forEach(({ fi, oi }) => {
        if (used.has(fi) || used.has(oi)) return;
        used.add(fi);
        used.add(oi);
        const other = txs[oi];
        out.push({
          fundId: fund.id,
          fundIndex: fi,
          otherIndex: oi,
          category: transferNames.has(other.resolved_category) ? other.resolved_category : fallback,
          labelOther: uncategorised(other)
        });
      });
  });
  return out;
}

function applyFundTransferPairs(transactions, pairs) {
  (pairs || []).forEach((p) => {
    const f = transactions[p.fundIndex];
    const o = transactions[p.otherIndex];
    if (!f || !o) return;
    f.override_label = p.category;
    f.resolved_category = p.category;
    f.transfer_pair = o.id;
    o.transfer_pair = f.id;
    if (p.labelOther) {
      o.override_label = p.category;
      o.resolved_category = p.category;
    }
  });
  return (pairs || []).length;
}

export {
  allocateToFunds, applyFundTransferPairs, FUND_ASK_MAX_AGE_DAYS, FUND_MIN_SUGGESTION,
  FUND_PLACEMENT_LABELS, FUND_PLACEMENT_PLACES, FUND_PLACEMENTS, FUND_STALE_DAYS,
  FUND_TRANSFER_WINDOW_DAYS, fundAccountIds, fundBalanceAge, fundBalanceFresh, fundMovesThisPeriod,
  fundPlacement, fundProgress, fundReason, fundShare, fundTransferCategory, pairFundTransfers,
  withoutFundAccountRows
};
