// Your categories and their flags; renaming and deleting one repoints
// everything that used it.

import { FILES } from "../core/constants.js";
import { round2 } from "../core/money.js";
import { readJSON, writeJSON } from "../core/storage.js";
import { applyCategorization } from "./categorization.js";
import { carryCategoryOrder } from "./category-order.js";

// Spend that actually reflects choices: excludes transfers and the big fixed
// obligations, since including rent would drown out everything else.
const NON_DISCRETIONARY_PATTERN = /rent|mortgage|insurance|utilit|loan|tuition/i;

function isDiscretionaryCategory(name, categoryMeta) {
  if (!name || name === "Uncategorized") return false;
  const meta = (categoryMeta || []).find((c) => c.name === name);
  if (meta && meta.is_transfer) return false;
  // Variable necessities are reserved separately as committed spending, so
  // counting them here would reserve the same money twice.
  if (meta && meta.is_variable_necessity) return false;
  if (meta && meta.exclude_from_discretionary) return false;
  // One-off but unavoidable (an oil change): out of the allowance, nothing more.
  if (meta && meta.is_necessary_expense) return false;
  return !NON_DISCRETIONARY_PATTERN.test(name);
}

// Categories aren't stored in one place: a name can live on a rule's home_label,
// on a transaction's override_label, and in categories.json (transfer flag).
// This gathers every known name with usage counts so the UI can list them.
function collectCategories(rules, transactions, categoryMeta) {
  const map = new Map();
  const touch = (name) => {
    if (!name || name === "Uncategorized") return null;
    if (!map.has(name))
      map.set(name, {
        name,
        ruleCount: 0,
        txCount: 0,
        overrideCount: 0,
        isTransfer: false,
        isScheduled: false,
        monthlyTarget: 0,
        isVariableNecessity: false,
        variableMinAmount: 0
      });
    return map.get(name);
  };

  rules.forEach((r) => {
    const e = touch(r.home_label);
    if (e) e.ruleCount++;
  });
  transactions.forEach((t) => {
    const e = touch(t.resolved_category);
    if (e) e.txCount++;
    if (t.override_label) {
      const o = touch(t.override_label);
      if (o) o.overrideCount++;
    }
  });
  categoryMeta.forEach((c) => {
    const e = touch(c.name);
    if (e) {
      e.isTransfer = !!c.is_transfer;
      e.monthlyTarget = c.monthly_target || 0;
      e.isVariableNecessity = !!c.is_variable_necessity;
      e.variableMinAmount = c.variable_min_amount || 0;
      e.isScheduled = !!c.exclude_from_discretionary;
      e.isNecessaryExpense = !!c.is_necessary_expense;
    }
  });

  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// Declares that a category's spending is a scheduled bill rather than living
// spending. This is the class signal for bills the app has no other record of —
// no fixed expense, no debt, no subscription — which is otherwise indistinguishable
// from ordinary spending. It sets the flag the resolver has always read and that,
// until now, nothing could write.
async function setCategoryScheduled(app, name, isScheduled) {
  const cats = await readJSON(app, FILES.categories, []);
  const idx = cats.findIndex((c) => c.name === name);
  if (idx >= 0) {
    if (isScheduled) cats[idx].exclude_from_discretionary = true;
    else delete cats[idx].exclude_from_discretionary;
  } else if (isScheduled) {
    cats.push({ name, is_transfer: false, exclude_from_discretionary: true });
  }
  await writeJSON(app, FILES.categories, cats);
}

async function setCategoryNecessity(app, name, isNecessity, minAmount) {
  const cats = await readJSON(app, FILES.categories, []);
  const idx = cats.findIndex((c) => c.name === name);
  const patch = {};
  if (isNecessity) {
    patch.is_variable_necessity = true;
    patch.variable_min_amount = round2(Number(minAmount) || 0);
  }
  if (idx >= 0) {
    if (isNecessity) Object.assign(cats[idx], patch);
    else {
      delete cats[idx].is_variable_necessity;
      delete cats[idx].variable_min_amount;
    }
  } else if (isNecessity) {
    cats.push(Object.assign({ name, is_transfer: false }, patch));
  }
  await writeJSON(app, FILES.categories, cats);
}

// The one place a category's type is decided from the settings dialog: exactly
// one of these, so a category can't end up both a transfer and a necessity.
// kind: "spending" | "variable_necessity" | "scheduled_bill" | "necessary_expense" | "transfer".
async function setCategoryKind(app, name, kind, minAmount) {
  const cats = await readJSON(app, FILES.categories, []);
  let idx = cats.findIndex((c) => c.name === name);
  if (idx < 0) {
    if (kind === "spending") return;
    cats.push({ name, is_transfer: false });
    idx = cats.length - 1;
  }
  const c = cats[idx];
  c.is_transfer = false;
  delete c.is_variable_necessity;
  delete c.variable_min_amount;
  delete c.exclude_from_discretionary;
  delete c.is_necessary_expense;
  if (kind === "transfer") c.is_transfer = true;
  else if (kind === "variable_necessity") {
    c.is_variable_necessity = true;
    c.variable_min_amount = round2(Number(minAmount) || 0);
  } else if (kind === "scheduled_bill") c.exclude_from_discretionary = true;
  else if (kind === "necessary_expense") c.is_necessary_expense = true;
  await writeJSON(app, FILES.categories, cats);
}

// What a category currently is, strongest setting first, for showing in the dialog.
function categoryKindOf(c) {
  if (!c) return "spending";
  if (c.isTransfer || c.is_transfer) return "transfer";
  if (c.isVariableNecessity || c.is_variable_necessity) return "variable_necessity";
  if (c.isScheduled || c.exclude_from_discretionary) return "scheduled_bill";
  if (c.isNecessaryExpense || c.is_necessary_expense) return "necessary_expense";
  return "spending";
}

async function setCategoryTransfer(app, name, isTransfer) {
  const cats = await readJSON(app, FILES.categories, []);
  const idx = cats.findIndex((c) => c.name === name);
  if (idx >= 0) cats[idx].is_transfer = isTransfer;
  else cats.push({ name, is_transfer: isTransfer });
  await writeJSON(app, FILES.categories, cats);
}

// Renames a category everywhere it appears. If newName already exists the two
// merge, which is intentional — it's how you clean up typo duplicates.
// Moves every record that names a category from one name to another (or off it
// entirely, when `newName` is null and the category is being deleted).
//
// payment_category is the field that tells the resolver "charges for this bill
// or debt land in that category". It is a NAME, so a rename that only touches
// rules and transactions leaves it pointing at a category that no longer exists,
// and the tracker silently stops recognising its own payments — the Phone Co /
// Phone Bill failure, reintroduced by a rename.
async function repointPaymentCategories(app, oldName, newName) {
  let moved = 0;
  for (const file of [FILES.fixedExpenses, FILES.installmentDebts, FILES.revolvingDebts, FILES.savingsGoals]) {
    const records = await readJSON(app, file, []);
    let changed = false;
    records.forEach((r) => {
      if (r && r.payment_category === oldName) {
        r.payment_category = newName;
        // The learned flag records that the app inferred this from a payment.
        // A deliberate rename or reassignment supersedes that inference, so the
        // flag goes with it rather than claiming the new value was learned.
        if (!newName) delete r.payment_category_learned;
        changed = true;
        moved++;
      }
    });
    if (changed) await writeJSON(app, file, records);
  }
  return moved;
}

async function renameCategory(app, oldName, newName) {
  const rules = await readJSON(app, FILES.rules, []);
  const txs = await readJSON(app, FILES.transactions, []);
  const cats = await readJSON(app, FILES.categories, []);

  let rulesUpdated = 0;
  let overridesUpdated = 0;
  const paymentCategoriesUpdated = await repointPaymentCategories(app, oldName, newName);

  rules.forEach((r) => {
    if (r.home_label === oldName) {
      r.home_label = newName;
      rulesUpdated++;
    }
  });
  txs.forEach((t) => {
    if (t.override_label === oldName) {
      t.override_label = newName;
      overridesUpdated++;
    }
  });

  // Merging discards the source row, so every flag on it has to be carried
  // across or it is silently lost. Each one is a setting the user made
  // deliberately and would have to notice was gone to set again:
  //
  //   is_transfer               — stops the category counting as spending
  //   is_variable_necessity     — puts it in the forecast instead
  //   variable_min_amount       — the floor that forecast uses
  //   exclude_from_discretionary— marks it a scheduled bill
  //   is_necessary_expense      — unavoidable one-off, out of the allowance
  //   monthly_target            — the budget target for it
  //
  // Booleans are OR'd, since a flag set on either side was meant. Values are
  // only taken when the target hasn't got one, so a merge can never overwrite a
  // figure the target already had.
  const sourceIdx = cats.findIndex((c) => c.name === oldName);
  const targetIdx = cats.findIndex((c) => c.name === newName);
  if (sourceIdx >= 0) {
    if (targetIdx >= 0 && targetIdx !== sourceIdx) {
      const from = cats[sourceIdx];
      const into = cats[targetIdx];
      ["is_transfer", "is_variable_necessity", "exclude_from_discretionary", "is_necessary_expense"].forEach((flag) => {
        if (from[flag]) into[flag] = true;
      });
      ["variable_min_amount", "monthly_target"].forEach((field) => {
        if (into[field] == null && from[field] != null) into[field] = from[field];
      });
      cats.splice(sourceIdx, 1);
    } else {
      cats[sourceIdx].name = newName;
    }
  }

  await writeJSON(app, FILES.rules, rules);
  applyCategorization(txs, rules);
  await writeJSON(app, FILES.transactions, txs);
  await writeJSON(app, FILES.categories, cats);
  await carryCategoryOrder(app, oldName, newName);

  return { rulesUpdated, overridesUpdated, paymentCategoriesUpdated };
}

async function deleteCategory(app, name, reassignTo) {
  const cats = await readJSON(app, FILES.categories, []);
  const rules = await readJSON(app, FILES.rules, []);
  const txs = await readJSON(app, FILES.transactions, []);

  let rulesChanged = 0;
  let txChanged = 0;

  // Bills and debts that declared this as where their charges land follow the
  // reassignment, or lose the declaration entirely when there is nowhere to
  // point. Leaving it aimed at a deleted category is the worst of the three:
  // the tracker looks configured and quietly matches nothing.
  const paymentCategoriesChanged = await repointPaymentCategories(app, name, reassignTo || null);

  if (reassignTo) {
    rules.forEach((r) => {
      if (r.home_label === name) {
        r.home_label = reassignTo;
        rulesChanged++;
      }
    });
    txs.forEach((t) => {
      if (t.override_label === name) {
        t.override_label = reassignTo;
        txChanged++;
      }
    });
  } else {
    // No target: drop the rules entirely and clear overrides, which lets the
    // transactions fall back to Uncategorized.
    for (let i = rules.length - 1; i >= 0; i--) {
      if (rules[i].home_label === name) {
        rules.splice(i, 1);
        rulesChanged++;
      }
    }
    txs.forEach((t) => {
      if (t.override_label === name) {
        t.override_label = null;
        txChanged++;
      }
    });
  }

  const nextCats = cats.filter((c) => c.name !== name);
  await writeJSON(app, FILES.categories, nextCats);
  await writeJSON(app, FILES.rules, rules);
  applyCategorization(txs, rules);
  await writeJSON(app, FILES.transactions, txs);
  await carryCategoryOrder(app, name, reassignTo || null);
  return { rulesChanged, txChanged, paymentCategoriesChanged };
}

export {
  categoryKindOf, collectCategories, deleteCategory, isDiscretionaryCategory,
  NON_DISCRETIONARY_PATTERN, renameCategory, repointPaymentCategories, setCategoryKind,
  setCategoryScheduled, setCategoryTransfer
};
