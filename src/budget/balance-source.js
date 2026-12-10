// Where a balance came from, typed or the bank's. The newest stamp wins.

import { addDays, daysBetween, formatChartDate, todayLocal, toLocalISO } from "../core/dates.js";
import { round2 } from "../core/money.js";

//
// An account's balance can arrive two ways: SimpleFIN reports it at a sync, or
// it's typed (Update balance, an account's Edit, Enter Paycheck). Each write is
// stamped with when it happened and which way it came, so that when two
// figures disagree the newer one wins, and so the dashboard can say which one
// it's showing. Without the stamp, the pay period's own copy of the checking
// balance — typed at Enter Paycheck — could quietly outlive every sync after it.

// The account whose balance is the period's cash on hand: the checking account
// that syncs through SimpleFIN if there is one, otherwise the first checking
// account. Taking the first checking account regardless meant an old CSV-only
// checking account listed ahead of the synced one kept cash on hand frozen.
function cashAccount(accounts) {
  const checking = (accounts || []).filter((a) => a && a.type === "checking");
  return checking.find((a) => a.simplefin_id) || checking[0] || null;
}

function stampBalance(account, source, at = new Date().toISOString()) {
  if (!account) return account;
  account.balance_updated_at = at;
  account.balance_source = source;
  return account;
}

// Whether this period's paycheck has reached the cash account: a deposit filed
// as Paycheck, or one within 2% of the paycheck entered, since a few days
// before it was entered. Without a paycheck amount there's nothing to add, so
// it counts as landed.
function paycheckLanded(inputs, account, transactions) {
  const amount = Number(inputs && inputs.paycheckAmount) || 0;
  if (!(amount > 0)) return true;
  const from = addDays(inputs.enteredOn || inputs.periodStartStr || inputs.todayStr || todayLocal(), -3);
  const tolerance = Math.max(1, amount * 0.02);
  return (transactions || []).some(
    (t) =>
      t &&
      !t.pending &&
      t.date &&
      t.date >= from &&
      Number(t.amount) > 0 &&
      (!t.account_id || !account || t.account_id === account.id) &&
      (t.resolved_category === "Paycheck" || Math.abs(Number(t.amount) - amount) <= tolerance)
  );
}

// Brings the period's cash-on-hand figure up to the cash account's balance when
// the account's is newer (changed in place; returns whether it did). An account
// balance with no stamp — written before stamps existed — can't be ordered
// against anything, so the period keeps its own until the next sync or edit
// stamps one.
//
// A period entered before its paycheck landed adds the paycheck on top of the
// balance. A newer balance only drops that once the deposit shows up; assuming
// it had landed (as syncing used to) took the paycheck off cash on hand
// whenever a sync came first.
function adoptCashBalance(inputs, accounts, transactions) {
  if (!inputs) return false;
  const acct = cashAccount(accounts);
  if (!acct || acct.current_balance == null || acct.current_balance === "" || !Number.isFinite(Number(acct.current_balance))) return false;
  const at = acct.balance_updated_at || null;
  if (!at) return false;
  if (inputs.checkingBalanceAt && inputs.checkingBalanceAt >= at && inputs.checkingAccountId === acct.id) return false;
  inputs.checkingBalance = round2(Number(acct.current_balance));
  inputs.checkingBalanceAt = at;
  inputs.checkingBalanceSource = acct.balance_source || null;
  inputs.checkingAccountId = acct.id;
  if (!inputs.alreadyDeposited && paycheckLanded(inputs, acct, transactions)) inputs.alreadyDeposited = true;
  inputs.autoRolled = false;
  return true;
}

// "from SimpleFIN · Sep 28, 9:14 AM", "typed · Sep 20" — where a balance came
// from and when, for the dashboard and settings.
function balanceSourceText(source, at) {
  const stamp = at ? new Date(at) : null;
  const age = stamp && !isNaN(stamp.getTime()) ? daysBetween(toLocalISO(stamp), todayLocal()) : 0;
  const when = at ? formatStampShort(at) + (age > SIMPLEFIN_STALE_BALANCE_DAYS ? ` (${age} days old)` : "") : "";
  const how = source === "simplefin" ? "from SimpleFIN" : source === "paycheck" ? "typed in Enter Paycheck" : source ? "entered by hand" : "";
  return [how, when].filter(Boolean).join(" · ");
}

function formatStampShort(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const date = formatChartDate(toLocalISO(d)).replace(`, ${todayLocal().slice(0, 4)}`, "");
  const h = d.getHours();
  const time = `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  return `${date}, ${time}`;
}

// "Cal Coast — Personal Savings", or the account id when it has no name.
function accountLabel(account) {
  return account ? account.institution || account.id : "";
}

// A balance SimpleFIN dates more than this many days back is its bank not
// having refreshed SimpleFIN, and the sync notice says so rather than leaving
// an old figure to look like the plugin ignoring a new one.
const SIMPLEFIN_STALE_BALANCE_DAYS = 2;

export {
  accountLabel, adoptCashBalance, balanceSourceText, cashAccount, formatStampShort, paycheckLanded,
  SIMPLEFIN_STALE_BALANCE_DAYS, stampBalance
};
