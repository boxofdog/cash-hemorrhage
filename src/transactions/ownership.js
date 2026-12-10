// Who owns each transaction: a debt, a bill, a goal, a subscription, a
// transfer, a necessity or everyday spending. Derived every time, never stored;
// the precedence is in buildOwnershipIndex's comment.

import { round2 } from "../core/money.js";
import { debtKey, debtLabel } from "../debts/common.js";
import { isSinkingFund, sinkingFunds } from "../savings/goal-kinds.js";
import { NON_DISCRETIONARY_PATTERN } from "./categories.js";
import { subscriptionGroupKey } from "./categorization.js";

// Classes that stay eligible as a candidate for ANY obligation.
//
// "discretionary" means nothing has claimed the transaction — the normal state
// of a payment the user is about to link. "transfer" is money moving between
// accounts, which is how a card payment or a savings transfer actually appears,
// so excluding it would hide the very transactions those flows need.
//
// Everything else names a specific obligation, and a transaction that already
// belongs to one is not a candidate for a different one: a gas fill is not a
// phone bill, and offering it invites exactly the mis-filing the ownership model
// exists to prevent.
const NEUTRAL_CANDIDATE_CLASSES = new Set(["discretionary", "transfer"]);

function candidateClassAllowed(cls, forClass) {
  if (!forClass || !cls) return true;
  return cls === forClass || NEUTRAL_CANDIDATE_CLASSES.has(cls);
}

// The index a candidate list falls back to when the caller didn't supply one.
//
// Every field is named explicitly, and the point is that they are ALL named: a
// partial index doesn't fail, it under-classifies. Leave out categoryMeta and
// nothing knows Gas is a necessity or that Credit Card Payment belongs to a
// card, so those transactions read as ordinary spending — and ordinary spending
// is the one class every obligation accepts as a candidate. A fuel purchase then
// turns up in the list of things that might have paid the phone bill, which is
// precisely what the class gate exists to stop.
//
// Adding a field to buildOwnershipIndex should mean adding it here too; keeping
// the list spelled out rather than spread-through is what makes that visible.
function completeOwnership({
  fixedExpenses = [],
  installmentDebts = [],
  revolvingDebts = [],
  goals = [],
  categoryMeta = [],
  subscriptionKeys = [],
  rules = []
} = {}) {
  return buildOwnershipIndex({
    fixedExpenses,
    installmentDebts,
    revolvingDebts,
    goals,
    categoryMeta,
    subscriptionKeys,
    rules
  });
}

//
// One question, one answer: "which financial bucket owns this transaction?"
//
// Before this existed, every subsystem worked that out for itself — the buffer
// classifier rebuilt its own exclusion sets, the necessity projector looked only
// at category flags, and the committed math looked only at payment ledgers. Each
// had a partial view, so the same dollars could be reserved as an obligation AND
// charged to the spending allowance. Adding a feature meant adding another
// chance to disagree.
//
// NOTHING HERE IS PERSISTED. The index is rebuilt from the source trackers on
// every run. A stored owner would be a second copy of a truth that already lives
// in those trackers, and it would go stale the moment a payment is applied, a
// category is retyped, or a transaction is deleted. Deriving it means a
// recategorization simply produces a different answer next time, with no
// migration and nothing to repair.
//
// PRECEDENCE — explicit links always outrank inference:
//
//   1. debt               applied_payments[].tx_id        explicit
//   2. fixed_expense      linked_payments[].tx_id         explicit
//   3. savings            contributions[].linked_tx_id    explicit
//   4. subscription       merchant matches a kept sub     inferred
//   5. transfer           category is_transfer            inferred
//   6. variable_necessity category is_variable_necessity  inferred
//   7. fixed_expense      category name looks scheduled   inferred (legacy)
//   8. discretionary      nothing stronger claimed it     fallback
//
// Tier 7 is the pre-existing NON_DISCRETIONARY_PATTERN heuristic. It is kept so
// 1.5/1.6 behavior is preserved, but it is the weakest signal there is and any
// explicit link supersedes it. It is deliberately not extended — the answer to
// "my category isn't recognized" is to link the payment, not to add a word.
//
// Inflows are not "funded by" anything, so they are typed income and the buffer
// keeps its own per-category refund netting for them.
const OWNER_TYPES = [
  "debt",
  "fixed_expense",
  "savings",
  "subscription",
  "transfer",
  "card_payment",
  "variable_necessity",
  "necessary_expense",
  "income",
  "discretionary"
];

// Buckets that reserve their own money elsewhere in the engine. A transaction
// owned by any of these must never also consume the spending allowance.
const RESERVED_OWNER_TYPES = new Set([
  "debt",
  "fixed_expense",
  "savings",
  "subscription",
  "transfer",
  "variable_necessity",
  "necessary_expense"
]);

// Of those, the ones where an unlinked transaction leaves the user something to
// DO. Listing anything else is what put rows in the match window that could not
// be matched to anything.
//
// Excluded, and why:
//
//   variable_necessity — a gas fill settles itself by pushing its own forecast
//                        forward. There is no "which gas bill was that?"
//   transfer           — money moving between your own accounts isn't paying
//                        anything; it already netted out.
//   subscription       — settles itself the moment the charge posts, which is
//                        why startMatchFlow's only possible answer for one is a
//                        notice saying there is nothing to match. A row whose
//                        button can only say "never mind" is a dead end, and
//                        removing it is the point of this set.
//
// savings is listed for correctness rather than effect. A contribution does need
// an explicit link, and if a savings-class row could ever turn up unlinked this
// is where it would belong — but class "savings" is *produced by* that link
// (it is the only tier that establishes it), so a savings-class row always has
// `settles` set and can never reach this filter. An unlinked transfer to savings
// is transfer-class, and the place that surfaces a contribution still waiting
// for its transaction is the goal's own ledger, which flags it as held back from
// free cash.
const MATCHABLE_OWNER_TYPES = new Set(["debt", "fixed_expense", "savings"]);

function buildOwnershipIndex({
  fixedExpenses = [],
  installmentDebts = [],
  revolvingDebts = [],
  goals = [],
  categoryMeta = [],
  subscriptionKeys = [],
  rules = []
} = {}) {
  // Two independent facts, resolved separately.
  //
  //   class    — what KIND of money this is. A BNPL debit is debt-class money
  //              whether or not the app yet knows which of six plans it paid.
  //   settles  — which exact obligation instance it discharged. Only an explicit
  //              link can establish this.
  //
  // Conflating them was a real bug: requiring an exact settlement before a
  // transaction could count as non-discretionary meant every unlinked debt
  // payment fell through to the spending allowance and was charged as ordinary
  // living spending. Class governs the allowance; settlement governs whether a
  // reserve in committed can be released.
  const settlements = new Map();
  const settle = (txId, type, ref, label) => {
    if (!txId || settlements.has(txId)) return;
    settlements.set(txId, { type, ref, label });
  };

  []
    .concat(installmentDebts || [], revolvingDebts || [])
    .forEach((d) => (d.applied_payments || []).forEach((p) => settle(p && p.tx_id, "debt", debtKey(d), debtLabel(d))));
  (fixedExpenses || []).forEach((f) =>
    (f.linked_payments || []).forEach((p) => settle(p && p.tx_id, "fixed_expense", f.id || f.name, f.name))
  );
  // A sinking fund's rent payment is a bill paid, not spending.
  (goals || []).filter(isSinkingFund).forEach((g) =>
    (g.linked_payments || []).forEach((p) => settle(p && p.tx_id, "fixed_expense", g.id, g.name))
  );
  (goals || []).forEach((g) =>
    (g.contributions || []).forEach((c) => settle(c && c.linked_tx_id, "savings", g.id, g.name))
  );

  const subKeys = new Set(subscriptionKeys || []);
  const metaByName = new Map((categoryMeta || []).filter((c) => c && c.name).map((c) => [c.name, c]));
  const allDebts = [].concat(installmentDebts || [], revolvingDebts || []);

  // Categories the DEBTS THEMSELVES declare as where their payments land. Every
  // debt carries payment_category, set when it was created, so this is the
  // user's own configuration rather than a list of names baked into the code.
  const debtClassCategories = new Map();
  allDebts.forEach((d) => {
    if (d && d.payment_category) debtClassCategories.set(d.payment_category, debtLabel(d));
  });

  // Where a fixed expense's charges land. payment_category is the declared
  // answer, mirroring debts; the expense NAME is a fallback for expenses that
  // predate the field or were never told. The fallback only works when the two
  // happen to be named alike — "Phone bill" against "Phone Bill" — which is a
  // coincidence, not a design, and is exactly why the declared field exists:
  // an expense called "Phone Co" whose charges are categorized "Phone Bill"
  // has no name match at all.
  const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const fixedClassCategories = new Map();
  (fixedExpenses || []).forEach((f) => {
    if (!f) return;
    if (f.name) fixedClassCategories.set(norm(f.name), f.name);
  });
  // Declared second so it wins on collision.
  (fixedExpenses || []).forEach((f) => {
    if (f && f.payment_category) fixedClassCategories.set(norm(f.payment_category), f.name || f.payment_category);
  });
  // A sinking fund's payments land where a bill's do.
  sinkingFunds(goals).forEach((g) => {
    if (g.name) fixedClassCategories.set(norm(g.name), g.name);
    if (g.payment_category) fixedClassCategories.set(norm(g.payment_category), g.name);
  });

  // Categories a tracker already SCHEDULES payments in — debts and fixed
  // expenses that have declared where their charges land, plus the expense-name
  // fallback. This is deliberately narrower than debtPaymentCategories, which
  // also sweeps in "Uncategorized" and every transfer category because it
  // answers a different question ("could this row be a payment?" rather than
  // "does something already schedule this category?").
  const scheduledCategories = new Set();
  allDebts.forEach((d) => {
    if (d && d.payment_category) scheduledCategories.add(d.payment_category);
  });
  (fixedExpenses || []).forEach((f) => {
    if (!f) return;
    if (f.payment_category) scheduledCategories.add(f.payment_category);
    if (f.name) scheduledCategories.add(f.name);
  });
  sinkingFunds(goals).forEach((g) => {
    if (g.payment_category) scheduledCategories.add(g.payment_category);
    if (g.name) scheduledCategories.add(g.name);
  });

  function ownerOf(tx) {
    if (!tx) return null;
    const category = tx.resolved_category || "Uncategorized";
    const base = { category, settles: null, explicit: false };

    // 1. Explicit link — establishes class AND settlement together.
    const hit = tx.id ? settlements.get(tx.id) : null;
    if (hit) {
      return Object.assign({}, base, {
        class: hit.type,
        settles: hit,
        explicit: true,
        label: hit.label,
        ref: hit.ref,
        basis: "linked transaction"
      });
    }

    if (Number.isFinite(tx.amount) && tx.amount > 0) {
      return Object.assign({}, base, { class: "income", label: category, ref: null, basis: "money in" });
    }

    // 2. Class without settlement. Each tier says what KIND of money this is
    //    while leaving the exact obligation unknown, so the allowance can exclude
    //    it while committed keeps reserving until a link is made.
    //
    //    PRECEDENCE IS THE WHOLE POINT HERE, so the tiers are a list rather than
    //    a run of `if`s whose order looks incidental and can be rearranged by
    //    accident. A category can satisfy more than one test at once and the
    //    winner has to be decided, not discovered:
    //
    //      "Credit Card Payment" is the card's payment_category AND is flagged
    //      as a transfer. Transfer used to be checked first, so a card payment
    //      resolved as transfer-class money. Both classes are excluded from the
    //      allowance, so the number stayed right and the bug stayed invisible —
    //      but a transfer names no obligation, so the payment could never be
    //      offered for matching and could never pair with the card's minimum.
    //      The card simply never saw its own payments.
    //
    //    Declared intent beats inferred intent: a category a debt or a bill
    //    NAMES as where its payments land is that thing, whatever else it also
    //    happens to be flagged as. Only once nothing has claimed the category do
    //    the softer signals get a turn.
    const meta = metaByName.get(category) || null;
    const subKey = subKeys.size ? subscriptionGroupKey(tx.merchant_raw, rules) : null;

    const TIERS = [
      // Declared by a tracker: "payments for this land in that category."
      {
        when: () => debtClassCategories.has(category),
        owner: () => ({ class: "debt", label: category, ref: null, basis: "category a tracked debt takes payments in" })
      },
      {
        when: () => fixedClassCategories.has(norm(category)),
        owner: () => ({
          class: "fixed_expense",
          label: fixedClassCategories.get(norm(category)),
          ref: null,
          basis: "category matches a tracked fixed expense"
        })
      },
      // Savings has no category-based tier on purpose. A goal never declares a
      // category, so the only thing that can say a transaction is a savings
      // contribution is an explicit link — which is tier 1 above. Inventing a
      // "Savings" name convention here would make the resolver guess.

      // Inferred from behaviour: recurring charges the audit is already tracking.
      {
        when: () => !!subKey && subKeys.has(subKey),
        owner: () => ({ class: "subscription", label: subKey, ref: subKey, basis: "matches a kept subscription" })
      },
      // Flags the user set on the category itself.
      {
        when: () => !!(meta && meta.is_transfer),
        owner: () => ({ class: "transfer", label: category, ref: category, basis: "transfer category" })
      },
      {
        when: () => !!(meta && meta.is_variable_necessity),
        owner: () => ({ class: "variable_necessity", label: category, ref: category, basis: "variable necessity category" })
      },
      {
        when: () => !!(meta && meta.exclude_from_discretionary),
        owner: () => ({ class: "fixed_expense", label: category, ref: null, basis: "category marked as a scheduled bill" })
      },
      {
        when: () => !!(meta && meta.is_necessary_expense),
        owner: () => ({ class: "necessary_expense", label: category, ref: null, basis: "category marked as a necessary expense" })
      },
      // Weakest of all: the category is merely NAMED like a bill.
      {
        when: () => category !== "Uncategorized" && NON_DISCRETIONARY_PATTERN.test(category),
        owner: () => ({ class: "fixed_expense", label: category, ref: null, basis: "category name looks like a scheduled bill" })
      }
    ];

    for (const tier of TIERS) {
      if (tier.when()) return Object.assign({}, base, tier.owner());
    }

    return Object.assign({}, base, {
      class: "discretionary", label: category, ref: null, basis: "nothing stronger claimed it"
    });
  }

  return {
    ownerOf,
    // What kind of money this is — what the allowance asks.
    classOf: (tx) => {
      const o = ownerOf(tx);
      return o ? o.class : null;
    },
    typeOf: (tx) => {
      const o = ownerOf(tx);
      return o ? o.class : null;
    },
    // Which exact obligation it discharged — what a reserve release asks.
    settlementOf: (tx) => {
      const o = ownerOf(tx);
      return o ? o.settles : null;
    },
    // Does another bucket fund this, whether or not we know which instance?
    isReserved: (tx) => {
      const o = ownerOf(tx);
      return !!(o && RESERVED_OWNER_TYPES.has(o.class));
    },
    // "Is this category already on a schedule somewhere?" — asked by the
    // necessity forecaster, which must not predict what a tracker already knows.
    isScheduledCategory: (name) => {
      if (!name) return false;
      if (scheduledCategories.has(name)) return true;
      const n = norm(name);
      return [...scheduledCategories].some((c) => norm(c) === n);
    },
    settlementCount: settlements.size,
    scheduledCategories
  };
}

// Which single bucket absorbed each outgoing transaction this period.
// Exists so the question "where did this money go?" has one checkable answer
// rather than being reconstructed differently by whoever is asking.
// Moving cash between your own accounts, or into a savings goal, is net-neutral,
// so those rows are left out. A card payment is the exception: cash did leave, so it is listed and
// counted, as its own "card_payment" line (shown apart, since it pays off
// spending already made on the card). cardPaymentCategories names those.
function summarizeOwnership(transactions, periodStartStr, nextPaydayStr, ownership, cardPaymentCategories = null) {
  const byType = {};
  let total = 0;
  let count = 0;
  if (!ownership || !periodStartStr || !nextPaydayStr) return { byType: [], total: 0, count: 0 };

  (transactions || []).forEach((t) => {
    if (!t || !t.date || !(t.amount < 0)) return;
    if (t.date < periodStartStr || t.date >= nextPaydayStr) return;
    const amount = round2(Math.abs(t.amount));
    if (amount <= 0) return;
    const owner = ownership.ownerOf(t);
    let type = owner ? owner.class : "discretionary";
    // Money moved to a savings goal is the same money in another place.
    if (type === "savings") return;
    if (type === "transfer") {
      const isCard = cardPaymentCategories && cardPaymentCategories.has(t.override_label || t.resolved_category);
      if (!isCard) return;
      type = "card_payment";
    }
    if (!byType[type]) byType[type] = { type, amount: 0, count: 0, explicit: 0 };
    byType[type].amount = round2(byType[type].amount + amount);
    byType[type].count++;
    if (owner && owner.settles) byType[type].explicit++;
    total = round2(total + amount);
    count++;
  });

  return {
    byType: OWNER_TYPES.filter((t) => byType[t]).map((t) => byType[t]),
    total,
    count
  };
}

export {
  buildOwnershipIndex, candidateClassAllowed, completeOwnership, MATCHABLE_OWNER_TYPES,
  OWNER_TYPES, RESERVED_OWNER_TYPES, summarizeOwnership
};
