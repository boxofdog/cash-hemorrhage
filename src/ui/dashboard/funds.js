// Capped funds on the Overview: the hero tile, the cards, and dragging a fund
// between them.

import { Menu } from "obsidian";
import { accountLabel } from "../../budget/balance-source.js";
import { formatChartDate, todayLocal } from "../../core/dates.js";
import {
  FUND_PLACEMENT_LABELS, FUND_PLACEMENTS, FUND_STALE_DAYS, fundBalanceAge, fundBalanceFresh,
  fundPlacement, fundProgress
} from "../../savings/capped-funds.js";
import { cappedFunds } from "../../savings/goal-kinds.js";
import { ConfirmModal } from "../modals/confirm.js";
import { isMobileApp } from "../platform.js";

class FundCards {
  // ---- Capped funds ----
  //
  // One fund, three looks, depending on where it has been put: a figure in the
  // hero, a card of its own among the cards, or a row in Savings goals. What it
  // says is the same everywhere and comes from fundFacts, so the three can only
  // differ in layout.

  fundFacts(fund, ctx, r) {
    const p = fundProgress(fund, (ctx && ctx.accounts) || []);
    const entry = ((r && r.savingsBreakdown) || []).find((b) => b && b.fund && b.id === fund.id) || null;
    const today = todayLocal();
    // Stale once it's a few days old; with no date at all it's stale too — an
    // account synced before balances were dated, which the next sync fixes.
    const age = fundBalanceAge(p, today);
    const stale = !!p.account && p.known && (age == null || age > FUND_STALE_DAYS);
    const tooOld = !!p.account && p.known && !fundBalanceFresh(p, today);

    let status;
    let statusCls = "";
    if (!p.account) {
      status = "Its account is gone — edit the fund to choose another";
      statusCls = "budget-negative";
    } else if (!p.known) {
      status = "No balance yet — it arrives with the next sync";
    } else if (p.over > 0.005) {
      status = `$${p.over.toFixed(2)} over the cap`;
    } else if (p.complete) {
      status = "At its cap";
    } else {
      status = `$${p.remaining.toFixed(2)} below the cap`;
    }

    // The hero's one line under the bar: the cap is already in it, so it isn't
    // repeated as "of $1000 cap \u00b7 $359 below the cap".
    const cap = `$${p.target.toFixed(2)} cap`;
    let capLine;
    if (!p.account || !p.known) capLine = `${cap} \u00b7 ${status.charAt(0).toLowerCase()}${status.slice(1)}`;
    else if (p.over > 0.005) capLine = `$${p.over.toFixed(2)} over its ${cap}`;
    else if (p.complete) capLine = `At its ${cap}`;
    else capLine = `$${p.remaining.toFixed(2)} below its ${cap}`;

    let source = "";
    if (p.account) {
      const asOf = p.asOf ? formatChartDate(p.asOf).replace(`, ${today.slice(0, 4)}`, "") : "";
      source = `${accountLabel(p.account)}${asOf ? ` \u00b7 as of ${asOf}` : ""}${stale ? " \u2014 sync to refresh" : ""}`;
    }

    // What to do this period, or why there's nothing to do.
    const period = (r && r.fundPeriods && r.fundPeriods[fund.id]) || null;
    let ask = null;
    if (entry) ask = `Move $${entry.amount.toFixed(2)} in this period`;
    else if (tooOld) ask = "Its balance is too old to go by \u2014 sync before moving anything in";
    else if (p.known && p.remaining > 0 && r) {
      if (period && period.moved > 0 && period.moved >= period.share - 0.005) {
        ask = `Done for this period \u2014 $${period.moved.toFixed(2)} moved in`;
      } else if ((r.availableForDebt || 0) <= 0) ask = "No surplus this period, so nothing to move in";
      else if (p.pct >= 95) ask = "Close to its cap, so it isn't asking for anything this period";
      else ask = "Nothing left over for it this period";
    }
    // Status and source as one run of text. The meta row is a wrapping flex
    // row, so separate pieces broke onto new lines that began with a dot.
    const meta = source ? `${status} \u00b7 ${source}` : status;
    const metaCls = statusCls || (stale ? "budget-fund-stale" : "");
    return { p, entry, stale, status, statusCls, source, ask, capLine, meta, metaCls };
  }

  fundBar(parent, p, extra = "") {
    const track = parent.createDiv({ cls: `budget-progress-track budget-fund-track${extra ? ` ${extra}` : ""}` });
    const fill = track.createDiv({ cls: `budget-progress-fill budget-fund-fill${p.complete ? " budget-progress-done" : ""}` });
    fill.style.width = `${p.pct.toFixed(1)}%`;
    track.setAttr("role", "progressbar");
    track.setAttr("aria-valuemin", "0");
    track.setAttr("aria-valuemax", String(p.target));
    track.setAttr("aria-valuenow", String(Math.max(0, p.saved)));
    return track;
  }

  // Desktop only. Dragging needs a pointer and Obsidian's mobile web views don't
  // start an HTML drag from a touch, so on a phone the Move button is the way.
  fundGrip(parent, fund, source) {
    if (isMobileApp()) return null;
    const grip = parent.createSpan({ text: "\u283F", cls: "budget-fund-grip" });
    grip.setAttr("draggable", "true");
    // The Move button next to it does the same thing and is reachable by
    // keyboard; the grip is a pointer shortcut, so it stays out of the tab order.
    grip.setAttr("aria-hidden", "true");
    grip.setAttr("title", "Drag to the hero, the cards or Savings goals");
    grip.addEventListener("dragstart", (e) => {
      const from = fundPlacement(fund);
      this.fundDrag = { id: fund.id, from };
      if (e && e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        // A private type, so dropping it into a note doesn't paste anything.
        e.dataTransfer.setData("application/x-budget-fund", fund.id);
        if (source && typeof e.dataTransfer.setDragImage === "function") e.dataTransfer.setDragImage(source, 12, 12);
      }
      // Marked on the next tick, not now. Revealing the drop targets moves the
      // page under the pointer, and Chromium abandons a drag whose source moves
      // during dragstart.
      const root = this.overviewEl;
      if (root) {
        setTimeout(() => {
          if (!this.fundDrag || this.overviewEl !== root) return;
          root.addClass("budget-fund-dragging");
          root.addClass(`budget-fund-from-${from}`);
        }, 0);
      }
    });
    grip.addEventListener("dragend", () => this.endFundDrag());
    return grip;
  }

  endFundDrag() {
    this.fundDrag = null;
    const root = this.overviewEl;
    if (!root) return;
    ["budget-fund-dragging"].concat(FUND_PLACEMENTS.map((p) => `budget-fund-from-${p}`)).forEach((c) => root.toggleClass(c, false));
  }

  // Where a dragged fund can land. Hidden until a drag starts.
  fundDropSlot(parent, placement, text) {
    if (isMobileApp()) return null;
    const slot = parent.createDiv({ cls: `budget-fund-drop budget-fund-drop-${placement}`, text });
    const accept = (e) => {
      if (!this.fundDrag) return false;
      if (e && typeof e.preventDefault === "function") e.preventDefault();
      if (e && e.dataTransfer) e.dataTransfer.dropEffect = "move";
      return true;
    };
    slot.addEventListener("dragenter", (e) => {
      if (accept(e)) slot.addClass("budget-fund-drop-over");
    });
    slot.addEventListener("dragover", (e) => {
      if (accept(e)) slot.addClass("budget-fund-drop-over");
    });
    slot.addEventListener("dragleave", () => slot.toggleClass("budget-fund-drop-over", false));
    slot.addEventListener("drop", async (e) => {
      if (!accept(e)) return;
      const id = this.fundDrag.id;
      this.endFundDrag();
      await this.plugin.moveCappedFund(id, placement);
    });
    return slot;
  }

  fundMoveButton(parent, fund, cls = "budget-btn") {
    const btn = parent.createEl("button", { text: "Move", cls });
    btn.setAttr("aria-haspopup", "menu");
    btn.setAttr("title", "Choose where this fund shows on the Overview");
    btn.onclick = (evt) => this.openFundMoveMenu(fund, btn, evt);
    return btn;
  }

  openFundMoveMenu(fund, btn, evt) {
    const menu = new Menu();
    const here = fundPlacement(fund);
    FUND_PLACEMENTS.forEach((p) => {
      menu.addItem((item) => {
        const canCheck = typeof item.setChecked === "function";
        item.setTitle(canCheck || p !== here ? FUND_PLACEMENT_LABELS[p] : `${FUND_PLACEMENT_LABELS[p]} (here now)`);
        if (canCheck) item.setChecked(p === here);
        item.onClick(() => {
          if (p !== here) this.plugin.moveCappedFund(fund.id, p);
        });
      });
    });
    // Anchored to the button rather than the pointer, so opening it from the
    // keyboard puts it somewhere sensible instead of the window's corner.
    const rect = btn && typeof btn.getBoundingClientRect === "function" ? btn.getBoundingClientRect() : null;
    if (rect) menu.showAtPosition({ x: rect.left, y: rect.bottom });
    else if (evt) menu.showAtMouseEvent(evt);
    return menu;
  }

  fundButtons(parent, fund, ctx, { compact = false } = {}) {
    const cls = compact ? "budget-basis-btn" : "budget-btn";
    this.fundMoveButton(parent, fund, cls);
    const edit = parent.createEl("button", { text: "Edit", cls });
    edit.onclick = () => this.plugin.promptCappedFund(fund);
    if (compact) return;
    const del = parent.createEl("button", { text: "Delete", cls: "budget-btn budget-btn-danger" });
    del.onclick = () => this.confirmDeleteFund(fund, ctx);
  }

  confirmDeleteFund(fund, ctx) {
    const account = ((ctx && ctx.accounts) || []).find((a) => a.id === fund.account_id);
    new ConfirmModal(this.app, {
      title: `Delete “${fund.name}”?`,
      body: [
        "It stops showing on the Overview and stops asking for surplus.",
        account
          ? `${accountLabel(account)} stays in your accounts and keeps syncing, and its balance and transactions aren't touched. Remove it under Settings → Accounts if you don't want it at all.`
          : null
      ],
      onConfirm: async () => {
        await this.plugin.deleteCappedFund(fund);
      }
    }).open();
  }

  // In the hero: a figure beside Spendable and Total flexibility.
  renderFundHero(figures, fund, ctx, r) {
    const f = this.fundFacts(fund, ctx, r);
    const block = figures.createDiv({ cls: "budget-hero-block budget-hero-secondary budget-fund budget-fund-hero" });
    if (f.source) block.setAttr("title", f.source);
    const label = block.createDiv({ cls: "budget-hero-label budget-fund-label" });
    this.fundGrip(label, fund, block);
    label.createSpan({ text: fund.name });
    block.createEl("div", {
      text: f.p.known ? `$${f.p.saved.toFixed(2)}` : "—",
      cls: `budget-hero-number budget-fund-number${f.p.known ? " budget-fund-glow" : ""}`
    });
    this.fundBar(block, f.p, "budget-fund-hero-track");
    block.createEl("div", { text: f.capLine, cls: `budget-hero-sub ${f.statusCls}`.trim() });
    if (f.ask) block.createEl("div", { text: f.ask, cls: `budget-hero-sub${f.entry ? " budget-fund-ask" : ""}` });
    if (f.stale) block.createEl("div", { text: f.source, cls: "budget-hero-sub budget-fund-stale" });
    this.fundButtons(block.createDiv({ cls: "budget-fund-hero-btns" }), fund, ctx, { compact: true });
  }

  // Among the cards: a full-width card of its own.
  renderFundCard(grid, fund, ctx, r) {
    const f = this.fundFacts(fund, ctx, r);
    const card = grid.createDiv({ cls: "budget-card budget-card-wide budget-fund budget-fund-card" });
    const head = card.createDiv({ cls: "budget-sub-head" });
    const title = head.createDiv({ cls: "budget-fund-title" });
    this.fundGrip(title, fund, card);
    title.createEl("h4", { text: fund.name });
    title.createSpan({ text: "capped fund", cls: "budget-badge budget-badge-fund" });
    const fig = head.createDiv({ cls: "budget-fund-figure" });
    fig.createSpan({ text: f.p.known ? `$${f.p.saved.toFixed(2)}` : "—", cls: `budget-fund-number${f.p.known ? " budget-fund-glow" : ""}` });
    fig.createSpan({ text: ` of $${f.p.target.toFixed(2)} cap`, cls: "budget-fund-cap" });
    this.fundBar(card, f.p, "budget-fund-card-track");

    card.createDiv({ cls: "budget-goal-meta budget-fund-meta" }).createSpan({ text: f.meta, cls: f.metaCls });

    if (f.entry) {
      const ask = card.createDiv({ cls: "budget-fund-ask-row" });
      ask.createSpan({ text: f.ask, cls: "budget-fund-ask" });
      ask.createSpan({ text: ` — ${f.entry.reason}`, cls: "budget-muted" });
    } else if (f.ask) {
      card.createDiv({ text: f.ask, cls: "budget-goal-meta" });
    }
    this.fundButtons(card.createDiv({ cls: "budget-goal-btns" }), fund, ctx);
  }

  // In Savings goals: a row like the goals around it, minus the parts that
  // don't apply — no Add Funds, no pin, no contributions ledger.
  renderFundGoalRow(goalsCard, fund, ctx, r) {
    const f = this.fundFacts(fund, ctx, r);
    const row = goalsCard.createDiv({ cls: "budget-goal-row budget-fund budget-fund-row" });
    const top = row.createDiv({ cls: "budget-goal-top" });
    const nameEl = top.createDiv({ cls: "budget-goal-name" });
    this.fundGrip(nameEl, fund, row);
    nameEl.createSpan({ text: fund.name });
    nameEl.createSpan({ text: "capped fund", cls: "budget-badge budget-badge-fund" });
    if (f.p.complete) nameEl.createSpan({ text: "at cap", cls: "budget-badge budget-badge-keep" });
    // The balance and the ceiling as two parts, so the balance can carry the
    // fund's glow the way it does in the hero and on its card.
    const amt = top.createSpan({ cls: "budget-amount" });
    amt.createSpan({ text: f.p.known ? `$${f.p.saved.toFixed(2)}` : "—", cls: `budget-fund-number${f.p.known ? " budget-fund-glow" : ""}` });
    amt.createSpan({ text: ` / $${f.p.target.toFixed(2)}` });
    this.fundBar(row, f.p);
    row.createDiv({ cls: "budget-goal-meta budget-fund-meta" }).createSpan({ text: f.meta, cls: f.metaCls });
    if (f.ask) row.createDiv({ cls: "budget-goal-meta" }).createSpan({ text: f.ask, cls: f.entry ? "budget-fund-ask" : "" });
    this.fundButtons(row.createDiv({ cls: "budget-goal-btns" }), fund, ctx);
  }

  renderFundCards(grid, r, ctx) {
    const funds = cappedFunds(ctx && ctx.savingsGoals);
    funds.filter((f) => fundPlacement(f) === "cards").forEach((f) => this.renderFundCard(grid, f, ctx, r));
    if (funds.length) this.fundDropSlot(grid, "cards", "Drop here to show it as a card");
  }
}

export { FundCards };
