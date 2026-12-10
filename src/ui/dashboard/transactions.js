// The Transactions tab: the inboxes (labels, duplicates, transfers) and the list.

import { Notice } from "obsidian";
import { accountLabel } from "../../budget/balance-source.js";
import { FILES } from "../../core/constants.js";
import { formatShortDate } from "../../core/dates.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import {
  applyCategorization, displayMerchant, findMatchingRule
} from "../../transactions/categorization.js";
import { manualDuplicateCandidates } from "../../transactions/manual-entry.js";
import {
  findTxIndex, nextTxRange, transactionListView, TX_RANGE_STEPS
} from "../../transactions/transaction-list.js";
import { isHiddenTransfer, transferCandidates } from "../../transactions/transfers.js";
import { bindInboxToggle } from "../components/inbox.js";
import { LabelModal } from "../modals/label.js";
import { isMobileApp } from "../platform.js";

class TransactionsTab {
  // Single path for everything LabelModal can return, so the uncategorized list
  // and the recent-transactions feed behave identically.
  async handleLabelSubmit(tx, { mode, pattern, label, nickname }, existingRule) {
    if (!label) return;
    const all = await readJSON(this.app, FILES.transactions, []);
    const rules = await readJSON(this.app, FILES.rules, []);

    if (mode === "override") {
      const idx = findTxIndex(all, tx);
      if (idx < 0) return;
      all[idx].override_label = label;
      applyCategorization(all, rules);
      await writeJSON(this.app, FILES.transactions, all);
      new Notice(`This transaction only \u2192 ${label}`);
      this.render();
      return;
    }

    if (!pattern) return;

    let msg;
    const existingIdx = existingRule
      ? rules.findIndex(
          (r) => r.merchant_pattern === existingRule.merchant_pattern && r.home_label === existingRule.home_label
        )
      : -1;

    const nick = (nickname || "").trim();
    if (existingIdx >= 0) {
      rules[existingIdx].merchant_pattern = pattern;
      rules[existingIdx].home_label = label;
      if (nick) rules[existingIdx].display_name = nick;
      else delete rules[existingIdx].display_name;
      msg = `Rule updated: "${pattern}" \u2192 ${label}`;
    } else {
      const newRule = { merchant_pattern: pattern, home_label: label };
      if (nick) newRule.display_name = nick;
      rules.push(newRule);
      msg = `Rule saved: "${pattern}" \u2192 ${label}`;
    }
    if (nick) msg += ` (shown as "${nick}")`;
    await writeJSON(this.app, FILES.rules, rules);

    // A lingering one-off override would keep beating the rule that was just
    // asked for, making it look like nothing happened. Clear it on this row.
    const txIdx = findTxIndex(all, tx);
    if (txIdx >= 0 && all[txIdx].override_label) {
      all[txIdx].override_label = null;
      msg += " (cleared this row's one-off override)";
    }

    applyCategorization(all, rules);
    await writeJSON(this.app, FILES.transactions, all);
    new Notice(msg);
    this.render();
  }

  // Inbox zero. When something needs a label, a notification sits under the tabs
  // and opens a panel of just those transactions; when nothing does, neither is
  // drawn at all — no "all clear" card taking up the top of the screen. Recent
  // transactions is the tab's main content, full width, underneath.
  async renderTransactions(container, ctx) {
    // Possible transfers are asked about first, and their halves aren't also
    // asked for a label: say it's a transfer and neither needs one.
    const transfers = transferCandidates(ctx.allTx, ctx.accounts);
    const inReview = new Set(transfers.flatMap((c) => [c.out.id, c.in.id]));
    if (transfers.length) this.renderTransferInbox(container, transfers, ctx);
    else this.transferInboxOpen = false;

    // The bank's row of a possible duplicate waits for that question first.
    const duplicates = manualDuplicateCandidates(ctx.allTx);
    duplicates.forEach((d) => inReview.add(d.bank.id));
    if (duplicates.length) this.renderDuplicateInbox(container, duplicates, ctx);
    else this.duplicateInboxOpen = false;

    const uncategorized = ctx.allTx.filter((t) => t.resolved_category === "Uncategorized" && !inReview.has(t.id));

    if (uncategorized.length) {
      this.renderLabelInbox(container, uncategorized, ctx);
    } else {
      // The next batch — after an import, say — should arrive as a closed
      // notification, not already expanded because the last one was.
      this.inboxOpen = false;
    }

    this.renderRecentTransactions(container, ctx);
  }

  // The badge and the panel it opens. The panel sits in the page flow, so
  // opening it pushes Recent transactions down instead of floating over them.
  //
  // Labelling re-renders the whole view, so whether the panel is open is kept
  // on the view: clearing a queue one transaction at a time shouldn't mean
  // reopening it after every label. A panel drawn already open doesn't replay
  // the slide — CSS only animates a change, not an element's first paint. And
  // once the last one is labelled, the next render simply doesn't draw either.
  renderLabelInbox(container, uncategorized, ctx) {
    const { allTx, rules, existingLabels } = ctx;
    const n = uncategorized.length;
    // Per view, since the dashboard can be open in two panes at once.
    if (!this.inboxId) this.inboxId = `budget-inbox-${Math.random().toString(36).slice(2, 8)}`;

    const inbox = container.createDiv({ cls: "budget-inbox" });
    const badge = inbox.createEl("button", {
      cls: "budget-inbox-badge",
      attr: { type: "button", "aria-controls": this.inboxId }
    });
    badge.createSpan({ text: "!", cls: "budget-inbox-dot", attr: { "aria-hidden": "true" } });
    badge.createSpan({
      text: n === 1 ? "1 transaction needs a label" : `${n} transactions need labels`,
      cls: "budget-inbox-text"
    });
    const action = badge.createSpan({ cls: "budget-inbox-action" });
    badge.createSpan({ cls: "budget-inbox-chevron", attr: { "aria-hidden": "true" } });

    const panel = inbox.createDiv({
      cls: "budget-inbox-panel",
      attr: { id: this.inboxId, role: "region", "aria-label": "Transactions that need labels" }
    });
    const inner = panel.createDiv({ cls: "budget-inbox-panel-inner" });
    const list = inner.createDiv({ cls: "budget-card budget-inbox-list" });

    // Newest first, like any inbox.
    const queue = uncategorized
      .slice()
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const shown = queue.slice(0, isMobileApp() ? 10 : 20);
    shown.forEach((t) => {
      const row = list.createDiv({ cls: "budget-recent-row budget-inbox-row" });
      const main = row.createDiv({ cls: "budget-recent-main" });
      main.createSpan({ text: displayMerchant(t.merchant_raw, rules), cls: "budget-recent-name" }).setAttr("title", t.merchant_raw);
      main.createSpan({ text: t.date || "pending", cls: "budget-recent-date" });

      const meta = row.createDiv({ cls: "budget-recent-meta" });
      const isIncome = t.amount > 0;
      meta.createSpan({
        text: isIncome ? `+$${t.amount.toFixed(2)}` : `-$${Math.abs(t.amount).toFixed(2)}`,
        cls: isIncome ? "budget-positive budget-tx-amount" : "budget-negative budget-tx-amount"
      });
      const btn = meta.createEl("button", { text: "Label", cls: "budget-btn mod-cta budget-inbox-label-btn" });
      btn.onclick = () => this.openLabelModal(t, existingLabels, ctx);
    });
    if (n > shown.length) {
      list.createEl("p", {
        text: `${n - shown.length} more after these \u2014 they move up as you label.`,
        cls: "budget-muted budget-inbox-more"
      });
    }

    bindInboxToggle({ inbox, badge, action }, { open: !!this.inboxOpen, onChange: (open) => (this.inboxOpen = open) });
  }

  // The tab's main content: the latest transactions, full width, each with its
  // category and a way to change it.
  // A transaction you typed in next to the bank's row for it: the same account
  // and amount a few days apart. Same badge-and-panel as the transfer inbox.
  // Nothing merges until you say they're the same purchase.
  renderDuplicateInbox(container, candidates, ctx) {
    const { rules } = ctx;
    const n = candidates.length;
    if (!this.duplicateInboxId) this.duplicateInboxId = `budget-duplicate-inbox-${Math.random().toString(36).slice(2, 8)}`;
    const inbox = container.createDiv({ cls: "budget-inbox budget-transfer-inbox" });
    const badge = inbox.createEl("button", { cls: "budget-inbox-badge", attr: { type: "button", "aria-controls": this.duplicateInboxId } });
    badge.createSpan({ text: "!", cls: "budget-inbox-dot", attr: { "aria-hidden": "true" } });
    badge.createSpan({ text: n === 1 ? "1 possible duplicate to review" : `${n} possible duplicates to review`, cls: "budget-inbox-text" });
    const action = badge.createSpan({ cls: "budget-inbox-action" });
    badge.createSpan({ cls: "budget-inbox-chevron", attr: { "aria-hidden": "true" } });
    const panel = inbox.createDiv({ cls: "budget-inbox-panel", attr: { id: this.duplicateInboxId, role: "region", "aria-label": "Possible duplicates of transactions you added" } });
    const list = panel.createDiv({ cls: "budget-inbox-panel-inner" }).createDiv({ cls: "budget-card budget-inbox-list" });
    list.createEl("p", {
      text: "You added one by hand and the bank has one with the same amount. If it's the same purchase, merge them.",
      cls: "budget-muted budget-transfer-intro"
    });
    const accountName = (id) => {
      const a = (ctx.accounts || []).find((x) => x && x.id === id);
      return a ? accountLabel(a) : id;
    };
    candidates.slice(0, isMobileApp() ? 10 : 20).forEach((c) => {
      const row = list.createDiv({ cls: "budget-transfer-pair" });
      [[c.manual, "added by you"], [c.bank, "from the bank"]].forEach(([t, note]) => {
        const half = row.createDiv({ cls: "budget-recent-row budget-transfer-half" });
        const main = half.createDiv({ cls: "budget-recent-main" });
        main.createSpan({ text: displayMerchant(t.merchant_raw, rules), cls: "budget-recent-name" }).setAttr("title", t.merchant_raw || "");
        main.createSpan({ text: `${t.date} \u00b7 ${accountName(t.account_id)} \u00b7 ${note}`, cls: "budget-recent-date" });
        half.createDiv({ cls: "budget-recent-meta" }).createSpan({
          text: t.amount > 0 ? `+$${t.amount.toFixed(2)}` : `-$${Math.abs(t.amount).toFixed(2)}`,
          cls: t.amount > 0 ? "budget-positive budget-tx-amount" : "budget-negative budget-tx-amount"
        });
      });
      const btns = row.createDiv({ cls: "budget-goal-btns budget-transfer-btns" });
      const yes = btns.createEl("button", { text: "Same purchase", cls: "budget-btn mod-cta" });
      yes.setAttr("title", "Keep the bank's entry and drop the one you added. Your category carries over.");
      yes.onclick = async () => {
        await this.plugin.mergeManualDuplicate(c.manual.id, c.bank.id);
        new Notice("Merged into the bank's entry.");
        await this.plugin.refreshAfterDataChange();
      };
      const no = btns.createEl("button", { text: "Not the same", cls: "budget-btn" });
      no.setAttr("title", "Two separate purchases; don't suggest these two again");
      no.onclick = async () => {
        await this.plugin.dismissManualDuplicate(c.manual.id, c.bank.id);
        await this.plugin.refreshAfterDataChange();
      };
    });
    bindInboxToggle({ inbox, badge, action }, { open: !!this.duplicateInboxOpen, onChange: (open) => (this.duplicateInboxOpen = open) });
  }

  // Pairs that look like money moved between your own accounts, for you to
  // confirm. Same badge-and-panel as the label inbox. Each shows both halves;
  // Transfer files both and takes them off the list, Not a transfer stops the
  // pair being suggested. Pairs whose descriptions both read like a transfer
  // can be confirmed together, since a shop's charge never reads like one.
  renderTransferInbox(container, candidates, ctx) {
    const { rules } = ctx;
    const n = candidates.length;
    if (!this.transferInboxId) this.transferInboxId = `budget-transfer-inbox-${Math.random().toString(36).slice(2, 8)}`;
    const inbox = container.createDiv({ cls: "budget-inbox budget-transfer-inbox" });
    const badge = inbox.createEl("button", { cls: "budget-inbox-badge", attr: { type: "button", "aria-controls": this.transferInboxId } });
    badge.createSpan({ text: "!", cls: "budget-inbox-dot", attr: { "aria-hidden": "true" } });
    badge.createSpan({ text: n === 1 ? "1 possible transfer to review" : `${n} possible transfers to review`, cls: "budget-inbox-text" });
    const action = badge.createSpan({ cls: "budget-inbox-action" });
    badge.createSpan({ cls: "budget-inbox-chevron", attr: { "aria-hidden": "true" } });
    const panel = inbox.createDiv({ cls: "budget-inbox-panel", attr: { id: this.transferInboxId, role: "region", "aria-label": "Possible transfers between your accounts" } });
    const list = panel.createDiv({ cls: "budget-inbox-panel-inner" }).createDiv({ cls: "budget-card budget-inbox-list" });
    list.createEl("p", {
      text: "Same amount out of one account and into another. Confirm the ones that are you moving your own money; a purchase that happens to match isn't.",
      cls: "budget-muted budget-transfer-intro"
    });
    const likely = candidates.filter((c) => c.likely);
    if (likely.length > 1) {
      const all = list.createEl("button", { text: `Confirm all ${likely.length} that read like transfers`, cls: "budget-btn budget-transfer-all" });
      all.onclick = async () => {
        const done = await this.plugin.confirmTransfers(likely.map((c) => ({ outId: c.out.id, inId: c.in.id })));
        new Notice(`Filed ${done} transfer${done === 1 ? "" : "s"} and took ${done === 1 ? "it" : "them"} off the list.`);
        await this.plugin.refreshAfterDataChange();
      };
    }
    const accountName = (id) => {
      const a = (ctx.accounts || []).find((x) => x && x.id === id);
      return a ? accountLabel(a) : id;
    };
    const shown = candidates.slice(0, isMobileApp() ? 10 : 20);
    shown.forEach((c) => {
      const row = list.createDiv({ cls: "budget-transfer-pair" });
      [c.out, c.in].forEach((t) => {
        const half = row.createDiv({ cls: "budget-recent-row budget-transfer-half" });
        const main = half.createDiv({ cls: "budget-recent-main" });
        main.createSpan({ text: displayMerchant(t.merchant_raw, rules), cls: "budget-recent-name" }).setAttr("title", t.merchant_raw || "");
        main.createSpan({ text: `${t.date} \u00b7 ${accountName(t.account_id)}`, cls: "budget-recent-date" });
        const into = t.amount > 0;
        half.createDiv({ cls: "budget-recent-meta" }).createSpan({
          text: into ? `+$${t.amount.toFixed(2)}` : `-$${Math.abs(t.amount).toFixed(2)}`,
          cls: into ? "budget-positive budget-tx-amount" : "budget-negative budget-tx-amount"
        });
      });
      const btns = row.createDiv({ cls: "budget-goal-btns budget-transfer-btns" });
      const yes = btns.createEl("button", { text: "Transfer", cls: "budget-btn mod-cta" });
      yes.setAttr("title", "Both are you moving your own money: file them as a transfer and take them off the list");
      yes.onclick = async () => {
        await this.plugin.confirmTransfers([{ outId: c.out.id, inId: c.in.id }]);
        new Notice("Filed as a transfer and taken off the list.");
        await this.plugin.refreshAfterDataChange();
      };
      const no = btns.createEl("button", { text: "Not a transfer", cls: "budget-btn" });
      no.setAttr("title", "They just happen to match; don't suggest these two again");
      no.onclick = async () => {
        await this.plugin.dismissTransferPair(c.out.id, c.in.id);
        await this.plugin.refreshAfterDataChange();
      };
    });
    if (n > shown.length) list.createEl("p", { text: `${n - shown.length} more after these.`, cls: "budget-muted budget-inbox-more" });
    bindInboxToggle({ inbox, badge, action }, { open: !!this.transferInboxOpen, onChange: (open) => (this.transferInboxOpen = open) });
  }

  renderRecentTransactions(container, ctx) {
    const { allTx, rules } = ctx;
    const recentOuter = container.createDiv({ cls: "budget-card budget-recent-card" });
    const txById = new Map(allTx.filter((t) => t && t.id).map((t) => [t.id, t]));
    const mode = this.txMode === "all" ? "all" : "recent";
    const days = this.txDays || TX_RANGE_STEPS[0];
    const view = transactionListView(allTx, {
      mode,
      days,
      moneyIn: !!this.txMoneyIn,
      hideTransfers: !!this.txHideTransfers,
      showPairs: !!this.showTransfers,
      limit: isMobileApp() ? 8 : 15,
      categoryMeta: ctx.categoryMetaList || []
    });
    const recent = view.rows;
    const hiddenHere = view.hiddenPairs;
    const recentCard = this.collapsible(
      recentOuter,
      "recent-tx",
      mode === "all" ? "All transactions" : "Recent transactions",
      `${recent.length} shown`,
      true
    );

    // Which list, and how it's filtered. Recent is the default; All starts with
    // the last couple of weeks and goes back a step at a time.
    const bar = recentCard.createDiv({ cls: "budget-goal-btns budget-add-tx budget-tx-bar" });
    const toggle = bar.createDiv({ cls: "budget-segmented" });
    [["recent", "Recent"], ["all", "All transactions"]].forEach(([key, label]) => {
      const b = toggle.createEl("button", { text: label, cls: `budget-segment${mode === key ? " budget-segment-on" : ""}` });
      b.onclick = () => {
        if (mode === key) return;
        this.txMode = key;
        this.txDays = TX_RANGE_STEPS[0];
        this.render();
      };
    });
    const addTx = bar.createEl("button", { text: "Manual Add", cls: "budget-btn" });
    addTx.onclick = () => this.plugin.promptAddTransaction();
    const chips = recentCard.createDiv({ cls: "budget-goal-btns budget-tx-filters" });
    [
      ["txMoneyIn", "Money in", "Only money coming in"],
      ["txHideTransfers", "Hide transfers", "Leave out money moved between your own accounts, and anything filed as a transfer"]
    ].forEach(([key, label, tip]) => {
      const on = !!this[key];
      const chip = chips.createEl("button", { text: label, cls: `budget-btn budget-filter-chip${on ? " budget-filter-chip-on" : ""}` });
      chip.setAttr("aria-pressed", on ? "true" : "false");
      chip.setAttr("title", tip);
      chip.onclick = () => {
        this[key] = !on;
        this.render();
      };
    });

    if (allTx.length === 0) {
      recentCard.createEl("p", { text: "Nothing yet.", cls: "budget-muted" });
      return;
    }
    if (recent.length === 0 && !hiddenHere && !view.hasOlder) {
      recentCard.createEl("p", { text: this.txMoneyIn || this.txHideTransfers ? "Nothing matches." : "Nothing yet.", cls: "budget-muted" });
      return;
    }
    const allLabels = [...new Set(rules.map((r) => r.home_label).concat(allTx.map((t) => t.resolved_category).filter(Boolean)))]
      .filter((l) => l !== "Uncategorized")
      .sort();
    recent.forEach((t) => {
      const row = recentCard.createDiv({ cls: "budget-recent-row" });

      const main = row.createDiv({ cls: "budget-recent-main" });
      const nameEl = main.createSpan({ text: displayMerchant(t.merchant_raw, rules), cls: "budget-recent-name" });
      nameEl.setAttr("title", t.merchant_raw);
      main.createSpan({ text: t.date || "pending", cls: "budget-recent-date" });

      const meta = row.createDiv({ cls: "budget-recent-meta" });
      const cat = t.resolved_category || "Uncategorized";
      const badge = meta.createSpan({
        text: cat,
        cls: `budget-badge${cat === "Uncategorized" ? " budget-badge-empty" : ""}${t.override_label ? " budget-badge-override" : ""}`
      });
      if (t.override_label) badge.setAttr("title", "One-off override \u2014 not from a merchant rule");

      const isIncome = t.amount > 0;
      meta.createSpan({
        text: isIncome ? `+$${t.amount.toFixed(2)}` : `-$${Math.abs(t.amount).toFixed(2)}`,
        cls: isIncome ? "budget-positive budget-tx-amount" : "budget-negative budget-tx-amount"
      });

      if (isHiddenTransfer(t, txById)) {
        row.addClass("budget-recent-transfer");
        const undo = meta.createEl("button", { text: "Not a transfer", cls: "budget-btn" });
        undo.setAttr("title", "Put it back on the list, labelled as it was");
        undo.onclick = async () => {
          await this.plugin.undoTransferRow(t.id);
          new Notice("Back on the list.");
          await this.plugin.refreshAfterDataChange();
        };
        return;
      }
      const changeBtn = meta.createEl("button", { text: "Change", cls: "budget-btn" });
      changeBtn.onclick = () => this.openLabelModal(t, allLabels, ctx);
    });

    if (mode === "all") {
      const foot = recentCard.createDiv({ cls: "budget-recent-hidden budget-tx-range" });
      if (view.capped) {
        recentCard.createEl("p", {
          text: `${view.capped} more in this range. A shorter range, or a filter, narrows it.`,
          cls: "budget-muted"
        });
      }
      foot.createSpan({
        text: view.hasOlder ? `Since ${formatShortDate(view.cutoff)}.` : "That's everything.",
        cls: "budget-muted"
      });
      if (view.hasOlder) {
        const older = foot.createEl("button", { text: "Show older", cls: "budget-basis-btn" });
        older.onclick = () => {
          this.txDays = nextTxRange(days);
          this.render();
        };
      }
    }

    if (hiddenHere) {
      const foot = recentCard.createDiv({ cls: "budget-recent-hidden" });
      foot.createSpan({
        text: this.showTransfers
          ? `Showing ${hiddenHere} transfer${hiddenHere === 1 ? "" : "s"} between your accounts.`
          : `${hiddenHere} transfer${hiddenHere === 1 ? "" : "s"} between your accounts hidden.`,
        cls: "budget-muted"
      });
      const showBtn = foot.createEl("button", { text: this.showTransfers ? "Hide" : "Show", cls: "budget-basis-btn" });
      showBtn.onclick = () => {
        this.showTransfers = !this.showTransfers;
        this.render();
      };
    }
  }

  // The label window, with "It's a transfer between my accounts" as one of
  // its answers.
  openLabelModal(t, labels, ctx) {
    const { allTx, rules } = ctx;
    const hit = findMatchingRule(t.merchant_raw, rules);
    new LabelModal(
      this.app,
      t.merchant_raw,
      t.amount,
      labels,
      (payload) => this.handleLabelSubmit(t, payload, hit ? hit.rule : null),
      hit ? hit.rule : null,
      {
        transactions: allTx,
        rules,
        onTransfer: async () => {
          const cat = await this.plugin.markTransfer(t.id);
          if (cat) new Notice(`Filed as ${cat} and taken off the list. If its other half turns up, you'll be asked to confirm the pair.`, 7000);
          await this.plugin.refreshAfterDataChange();
        },
        onDelete: () => this.plugin.confirmDeleteTransaction(t)
      }
    ).open();
  }
}

export { TransactionsTab };
