# Mutations for sinking funds: the due dates, the paychecks that fund them, what's
# held back, and how they're paid, undone and followed through SimpleFIN.
# Run: python3 tools/mutate.py tools/mutations/sinking.py
# A mutation whose old text no longer matches reports NOT FOUND: update its text
# to the new code rather than deleting it.

TESTS = ["test-sinking.js", "test-sinking-sync.js", "test-sinking-audit.js", "test-fund.js"]

MUTATIONS = [
 ("due date can be the day itself (after)", "    const due = sinkingDueIn(day, y, mo - 1 + i);\n    if (due > dateStr) return due;", "    const due = sinkingDueIn(day, y, mo - 1 + i);\n    if (due >= dateStr) return due;"),
 ("due date can be the day itself (before)", "    const due = sinkingDueIn(day, y, mo - 1 - i);\n    if (due < dateStr) return due;", "    const due = sinkingDueIn(day, y, mo - 1 - i);\n    if (due <= dateStr) return due;"),
 ("a paycheck on the due date funds it", "paydaysBetween(schedule, addDays(prevDue, -1), addDays(due, -1))", "paydaysBetween(schedule, addDays(prevDue, -1), due)"),
 ("a paycheck on the previous due date doesn't", "paydaysBetween(schedule, addDays(prevDue, -1), addDays(due, -1))", "paydaysBetween(schedule, prevDue, addDays(due, -1))"),
 ("paychecks still to come count as received", "    received = paydays.filter((p) => p <= todayStr).length;", "    received = paydays.length;"),
 ("more checks than the window can have been received", "  if (received > total) received = total;", ""),
 ("savings don't lower the hold", "    hold: round2(Math.max(0, target - saved)),", "    hold: target,"),
 ("savings beyond the bill count", "round2(Math.min(amount, Math.max(0, Number(fund.saved_amount) || 0))) : 0;", "round2(Math.max(0, Number(fund.saved_amount) || 0)) : 0;"),
 ("a negative balance counts", "round2(Math.min(amount, Math.max(0, Number(fund.saved_amount) || 0))) : 0;", "round2(Math.min(amount, Number(fund.saved_amount) || 0)) : 0;"),
 ("each check carries the whole bill", "    perCheck: round2(amount / total),", "    perCheck: amount,"),
 ("a schedule with no paychecks in the window is believed", "doesn't know) is as good as none: go by the pay period's length instead.\n  if (paydays && paydays.length) {", "doesn't know) is as good as none: go by the pay period's length instead.\n  if (paydays) {"),
 ("the pay-period fallback rounds up", "    total = Math.max(1, Math.round(daysBetween(prevDue, due) / len));", "    total = Math.max(1, Math.ceil(daysBetween(prevDue, due) / len));"),
 ("the pay-period fallback counts none received", "    received = Math.max(0, Math.floor(daysBetween(prevDue, todayStr) / len) + 1);", "    received = 0;"),
 ("a fund with no day is planned anyway", "if (!(day >= 1 && day <= 31) || !(amount > 0)) return null;", "if (!(amount > 0)) return null;"),
 ("paying doesn't move the fund on", "  fund.paid_through = dueDate;\n  if (learnCategory && !fund.payment_category", "  if (learnCategory && !fund.payment_category"),
 ("paying forgets the link", "  fund.linked_payments.push({\n    tx_id: tx && tx.id ? tx.id : null,", "  fund.linked_payments.push({\n    tx_id: null,"),
 ("undo leaves the due date paid", "  if (gone && gone.paid_through_before) fund.paid_through = gone.paid_through_before;\n  else if (gone && gone.paid_for && day >= 1) fund.paid_through = sinkingDueBefore(day, gone.paid_for);", ""),
 ("undo takes the earliest", "if (p && (!list[last] || String(p.paid_for || \"\") >= String(list[last].paid_for || \"\"))) last = i;", "if (p && (!list[last] || String(p.paid_for || \"\") <= String(list[last].paid_for || \"\"))) last = i;"),
 ("it isn't committed", "variableNecessitiesTotal + sinkingHeld;", "variableNecessitiesTotal;"),
 ("a taken-over bill is still due", "!(f.id && replacedBills.has(f.id)) && fixedExpenseDueInRange", "fixedExpenseDueInRange"),
 ("every bill is taken over", "!(f.id && replacedBills.has(f.id)) && fixedExpenseDueInRange", "!f.id && fixedExpenseDueInRange"),
 ("logged contributions are held too", "(isSinkingFund(g) ? [] : g.contributions || [])", "(g.contributions || [])"),
 ("a fund is a regular goal", "return (goals || []).filter((g) => g && !isCappedFund(g) && !isSinkingFund(g));", "return (goals || []).filter((g) => g && !isCappedFund(g));"),
 # regularGoals, spelled out with what its module imports.
 ("a fund can't follow an account", "  return assignableGoals(goals).filter((g) => g && g.id && g.account_id);", "  return (goals || []).filter((g) => g && !isCappedFund(g) && !isSinkingFund(g)).filter((g) => g && g.id && g.account_id);"),
 ("its payment isn't a bill paid", "    (g.linked_payments || []).forEach((p) => settle(p && p.tx_id, \"fixed_expense\", g.id, g.name))", "    (g.linked_payments || []).forEach((p) => settle(p && p.tx_id, \"savings\", g.id, g.name))"),
 ("its category isn't read as a bill", "    if (g.payment_category) fixedClassCategories.set(norm(g.payment_category), g.name);", ""),
 # Holds for no goals: recalculate passes no sinking rows. (This was
 # "[].concat(sinkingHolds([], {", one bracket short, so the code didn't parse
 # and the tests died loading it rather than noticing anything.)
 ("recalculate leaves them out", "      sinkingRows: sinkingHolds(goalsForEarmark, {", "      sinkingRows: sinkingHolds([], {"),
 ("the inbox can't offer a fund", "const goalsById = new Map(assignableGoals(ctx.savingsGoals).map((g) => [g.id, g]));", "const goalsById = new Map(regularGoals(ctx.savingsGoals).map((g) => [g.id, g]));"),
 ("a new fund starts behind", "{ paid_through: sinkingDueBefore(data.due_day_of_month, addDays(today, 1)) }", "{}"),
 # The button is made, but on an element that isn't on the row. (This used
 # el(), the test harness's helper, which the plugin never had: the tests died
 # of a ReferenceError instead of noticing the missing button.)
 ("Paid isn't on the Overview row", "      const paid = li.createEl(\"button\", { text: \"Paid\", cls: \"budget-btn\" });", "      const paid = ((o) => { o.remove(); return o; })(li.createDiv()).createEl(\"button\", { text: \"Paid\", cls: \"budget-btn\" });"),
 ("a fund can be pinned", "      if (!sinkRow) {\n      // Pinning is one goal at a time", "      if (true) {\n      // Pinning is one goal at a time"),
 ("Edit opens the goal dialog", "        if (sinkRow) {\n          this.plugin.promptSinkingFund(g);\n          return;\n        }", ""),
 ("Delete is the goal's", "        if (sinkRow) {\n          this.plugin.confirmDeleteSinkingFund(g);\n          return;\n        }", ""),
 ("a rolling bill can be set aside", "if (!takenBy && f.id && f.due_day_of_month && !isRollingExpense(f)) {", "if (!takenBy && f.id) {"),
 ("deleting keeps its transfers out of the queue's way", "await this.releaseGoalTransfers((g.contributions || []).map((c) => c && c.linked_tx_id), { skip: true });\n        await writeJSON(this.app, FILES.savingsGoals, list.filter((x) => x.id !== g.id));\n        new Notice(`Deleted ${g.name}.`);", "await writeJSON(this.app, FILES.savingsGoals, list.filter((x) => x.id !== g.id));\n        new Notice(`Deleted ${g.name}.`);"),
 ("saved money counts with no account followed", "const saved = fund.account_id ? round2(Math.min(amount, Math.max(0, Number(fund.saved_amount) || 0))) : 0;", "const saved = round2(Math.min(amount, Math.max(0, Number(fund.saved_amount) || 0)));"),
 ("a withdrawal takes a fund below nothing", "goal.saved_amount = isSinkingFund(goal) ? Math.max(0, next) : next;", "goal.saved_amount = next;"),
 ("an ordinary goal can't go below nothing either", "goal.saved_amount = isSinkingFund(goal) ? Math.max(0, next) : next;", "goal.saved_amount = Math.max(0, next);"),
 ("changing the account keeps what the old one held", "if ((prev.account_id || null) !== (data.account_id || null)) {", "if (false) {"),
 ("any edit lets go of what the account held", "if ((prev.account_id || null) !== (data.account_id || null)) {", "if (true) {"),
 ("the old account's transfers aren't asked about again", "            await this.releaseGoalTransfers(fromAccount.map((c) => c.linked_tx_id));\n", ""),
 ("what the old account added stays on", "            list[i].saved_amount = round2(list[i].contributions.reduce((s, c) => s + (Number(c && c.amount) || 0), 0));\n", ""),
 ("the old account's contributions stay", "list[i].contributions = (prev.contributions || []).filter((c) => !(c && c.source === \"account\"));", "list[i].contributions = prev.contributions || [];"),
 ("a payment forgets where the fund stood", "    paid_through_before: before\n", "    paid_through_before: null\n"),
 ("undo goes by the date it was paid for", "if (gone && gone.paid_through_before) fund.paid_through = gone.paid_through_before;\n  else if (gone && gone.paid_for", "if (gone && gone.paid_for"),
 ("a renamed category misses the fund", "FILES.revolvingDebts, FILES.savingsGoals]) {", "FILES.revolvingDebts]) {"),
 ("the delete dialog leaves funds out", "      sinkingFunds(await readJSON(this.app, FILES.savingsGoals, [])).map((g) => ({ name: g.name, cat: g.payment_category }))\n", "      []\n"),
 ("a merged hold doesn't know the fund's link", "    (g.linked_payments || []).forEach((p) => p && p.tx_id && linkOwner.set(p.tx_id, `goal:${g.id}`));\n", ""),
 ("repairing holds leaves the fund's link", "    [goals, \"contributions\"],\n    [goals, \"linked_payments\"]\n  ].forEach", "    [goals, \"contributions\"]\n  ].forEach"),
 ("merging a typed row leaves the fund's link", "      [FILES.savingsGoals, \"contributions\"],\n      [FILES.savingsGoals, \"linked_payments\"]\n    ];", "      [FILES.savingsGoals, \"contributions\"]\n    ];"),
 ("deleting a fund's payment isn't warned about", "    if (g && (g.linked_payments || []).some((p) => p && p.tx_id === txId)) out.push({ kind: \"bill\", name: g.name || \"a bill\" });\n", ""),
 ("a payment out of the followed account isn't offered", "    return own.concat(list);", "    return list;"),
 ("one already used is offered again", "mine.has(t.id) && !paid.has(t.id) && !have.has(t.id)", "mine.has(t.id) && !have.has(t.id)"),
 ("any date counts", "t.amount < 0 && t.date && t.date >= from && t.date <= to);", "t.amount < 0);"),
 ("Paid doesn't say which fund", "{ id: fund.id, name: fund.name, amount: fund.target_amount, fundId: fund.id },", "{ id: fund.id, name: fund.name, amount: fund.target_amount },"),
 ("a transfer category becomes the fund's", "learnCategory: !(tx && transferCats.has(tx.resolved_category))", "learnCategory: true"),
 ("a fund never learns its category", "learnCategory: !(tx && transferCats.has(tx.resolved_category))", "learnCategory: false"),
 ("a withdrawal from the followed account isn't recorded as one", "        if (fromFollowed) {", "        if (false) {"),
]
