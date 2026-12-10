// Applied payments: applying, editing, moving to another debt, and undoing.

import { isISODateString, todayLocal } from "../core/dates.js";
import { round2 } from "../core/money.js";
import { isRevolvingDebt } from "./credit-cards.js";
import { advanceDueDateIfCovered } from "./installment-debts.js";
import { isLoan } from "./loans.js";

// Applies chosen transactions to a debt record, rolls a covered installment's
// due date forward, and remembers how it moved so undoing the payment can put
// it back. Returns the new due date, or null.
function applyPickedPayments(record, picked, { extra = false } = {}, kind) {
  const isCC = kind === "cc";
  const dueBefore = isCC ? record.due_date : record.next_due_date;
  const remainingBefore = record.remaining_installments;
  record.applied_payments = (record.applied_payments || []).concat(
    (picked || []).map((p) => Object.assign({ tx_id: p.id, amount: Math.abs(p.amount), date: p.date, applied_on: todayLocal() }, extra ? { extra: true } : {}))
  );
  const advanced = advanceDueDateIfCovered(record, kind);
  if (advanced && !isLoan(record) && record.applied_payments.length) {
    const last = record.applied_payments[record.applied_payments.length - 1];
    last.rolled = { from: dueBefore || null, to: advanced };
    if (typeof remainingBefore === "number") last.rolled.remaining = remainingBefore;
  }
  return advanced;
}

// Takes one applied payment back off a debt. A loan's due date is worked out
// from its payments, so it simply recomputes; a plan or card puts back the date
// and count that payment moved, when it recorded them.
// Puts a plan's or card's due date (and a plan's count) back where the payment
// that moved it found them. Only when nothing has moved it since: a date you've
// changed yourself, or a later payment, is left alone. Returns the date, or null.
function restoreRoll(record, entry, kind) {
  if (!entry || !entry.rolled) return null;
  const isCC = kind === "cc";
  const current = isCC ? record.due_date : record.next_due_date;
  if (!(entry.rolled.from && current === entry.rolled.to)) return null;
  if (isCC) record.due_date = entry.rolled.from;
  else record.next_due_date = entry.rolled.from;
  if (typeof entry.rolled.remaining === "number") record.remaining_installments = entry.rolled.remaining;
  return entry.rolled.from;
}

function undoAppliedPayment(record, index, kind) {
  const list = record.applied_payments || [];
  const entry = list[index];
  if (!entry) return { ok: false, restoredDue: null };
  record.applied_payments = list.filter((_, i) => i !== index);
  let restoredDue = null;
  if (isLoan(record)) {
    restoredDue = advanceDueDateIfCovered(record, kind);
  } else if (entry.rolled) {
    restoredDue = restoreRoll(record, entry, kind);
  }
  return { ok: true, restoredDue, entry };
}

// A payment can move to another debt of its own kind: a card to a card, a plan
// to a plan, a loan to a loan. Their balances and due dates don't work alike.
function sameDebtKind(a, b) {
  return !!a && !!b && isRevolvingDebt(a) === isRevolvingDebt(b) && isLoan(a) === isLoan(b);
}

// Corrects an applied payment: its amount, its date, and for a loan whether it
// was extra toward principal. A loan works its due date out again from its
// payments; a plan or card moves on if the corrected payment now covers the
// installment. Nothing else about it changes, and the transaction it came from
// stays linked.
function editAppliedPayment(record, index, changes = {}, kind) {
  const entry = (record.applied_payments || [])[index];
  if (!entry) return { ok: false, why: "missing" };
  const hasAmount = changes.amount != null;
  const amount = hasAmount ? round2(Math.abs(Number(changes.amount))) : null;
  if (hasAmount && !(amount > 0)) return { ok: false, why: "amount" };
  if (changes.date != null && !isISODateString(changes.date)) return { ok: false, why: "date" };
  const isCC = kind === "cc";
  // A plan or card the payment had moved on is put back first, so the corrected
  // payment decides afresh: the same one moves it once, a smaller one or one
  // from another cycle doesn't. If the date has been changed since, it's left.
  const wasRolled = !isLoan(record) && !!entry.rolled;
  const restored = wasRolled ? restoreRoll(record, entry, kind) : null;
  if (restored) delete entry.rolled;
  if (hasAmount) entry.amount = amount;
  if (changes.date != null) entry.date = changes.date;
  if (isLoan(record) && "extra" in changes) {
    if (changes.extra) entry.extra = true;
    else delete entry.extra;
  }
  let advanced = null;
  if (isLoan(record) || !wasRolled || restored) {
    const dueBefore = isCC ? record.due_date : record.next_due_date;
    const remainingBefore = record.remaining_installments;
    advanced = advanceDueDateIfCovered(record, kind);
    if (advanced && !isLoan(record)) {
      entry.rolled = { from: dueBefore || null, to: advanced };
      if (typeof remainingBefore === "number") entry.rolled.remaining = remainingBefore;
    }
  }
  return { ok: true, entry, advanced };
}

// Takes an applied payment off one debt and puts it on another of the same
// kind, keeping its transaction, amount, date and extra flag. The first debt's
// due date goes back if that payment had moved it; the second moves on if the
// payment covers its installment. A payment the other debt already has isn't
// added twice.
function moveAppliedPayment(from, index, to, kind) {
  if (!from || !to || from === to) return { ok: false, why: "same" };
  if (!sameDebtKind(from, to)) return { ok: false, why: "kind" };
  const entry = (from.applied_payments || [])[index];
  if (!entry) return { ok: false, why: "missing" };
  if (entry.tx_id && (to.applied_payments || []).some((p) => p && p.tx_id === entry.tx_id)) return { ok: false, why: "already" };
  const moved = { id: entry.tx_id, amount: entry.amount, date: entry.date };
  const taken = undoAppliedPayment(from, index, kind);
  if (!taken.ok) return { ok: false, why: "missing" };
  const advanced = applyPickedPayments(to, [moved], { extra: !!entry.extra }, kind);
  // A payment with no date counts from the day it was applied; moving it doesn't
  // make that today.
  if (entry.applied_on) to.applied_payments[to.applied_payments.length - 1].applied_on = entry.applied_on;
  return { ok: true, entry, restoredDue: taken.restoredDue, advanced };
}

export {
  applyPickedPayments, editAppliedPayment, moveAppliedPayment, sameDebtKind, undoAppliedPayment
};
