// The Subscriptions tab: recurring charges, keep or cancel, and the ones gone.

import { Notice } from "obsidian";
import { FILES } from "../../core/constants.js";
import { todayLocal } from "../../core/dates.js";
import { round2 } from "../../core/money.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import {
  buildSubscriptionAudit, CADENCE_LABELS, describeCadence
} from "../../subscriptions/detection.js";
import {
  confirmSubscriptionGone, patchSubscriptionReview, setSubscriptionCadence, setSubscriptionStatus
} from "../../subscriptions/reviews.js";
import { applyCategorization } from "../../transactions/categorization.js";
import { RenameSubscriptionModal } from "../modals/subscriptions.js";

class SubscriptionsTab {
  async renderSubscriptions(container, ctx) {
    const { allTx, rules, accounts } = ctx;
    const subCard = container.createDiv({ cls: "budget-card" });
    const subHead = subCard.createDiv({ cls: "budget-sub-head" });
    subHead.createEl("h4", { text: "Subscription audit" });

    const reviews = await readJSON(this.app, FILES.subscriptionReviews, []);
    // This is the one screen that needs the retired groups as well — to say how
    // many there are — and the only one with the account data phase-out needs.
    const allRows = buildSubscriptionAudit(allTx, reviews, rules, undefined, {
      accounts: accounts || [],
      todayStr: todayLocal(),
      includePhasedOut: true
    });
    const gone = allRows.filter((s) => s.phasedOut);
    const subs = allRows.filter((s) => !s.phasedOut);

    if (subs.length === 0 && gone.length > 0) {
      subCard.createEl("p", {
        text: `Nothing left to review — ${gone.length === 1 ? "1 subscription is" : `${gone.length} subscriptions are`} confirmed gone.`,
        cls: "budget-muted"
      });
      this.renderGoneSubscriptions(subCard, gone);
    } else if (subs.length === 0) {
      subCard.createEl("p", {
        text: "No transactions categorized \u201cSubscription\u201d yet. Label a few recurring charges with that category and they'll show up here.",
        cls: "budget-muted"
      });
    } else {
      const active = subs.filter((s) => s.status !== "cancel");
      const flagged = subs.filter((s) => s.status === "cancel");
      const activeMonthly = round2(active.reduce((s, x) => s + x.monthlyEstimate, 0));
      const flaggedMonthly = round2(flagged.reduce((s, x) => s + x.monthlyEstimate, 0));

      subHead.createSpan({
        text: `$${activeMonthly.toFixed(2)}/mo across ${active.length} active`,
        cls: "budget-sub-total"
      });

      if (flaggedMonthly > 0) {
        subCard.createEl("p", {
          text: `$${flaggedMonthly.toFixed(2)}/mo flagged to cancel \u2014 that's $${(flaggedMonthly * 12).toFixed(2)}/year back if you follow through.`,
          cls: "budget-muted budget-sub-savings"
        });
      }

      const subList = this.collapsible(
        subCard,
        "sub-list",
        "All tracked subscriptions",
        `${subs.length} merchant${subs.length === 1 ? "" : "s"}`,
        true
      );
      subs.forEach((s) => {
        // A flagged row is dimmed because it's on its way out. One that can
        // finally be confirmed is the opposite — it's the row asking for a
        // click, so it comes back to full strength.
        const confirmable = !!(s.phaseOut && s.phaseOut.eligible);
        const row = subList.createDiv({
          cls: `budget-sub-row${s.status === "cancel" ? " budget-sub-cancel" : ""}${confirmable ? " budget-sub-confirmable" : ""}`
        });

        const textCol = row.createDiv({ cls: "budget-sub-text-col" });
        const nameLine = textCol.createDiv({ cls: "budget-sub-name" });
        nameLine.createSpan({ text: s.key });
        if (s.status === "keep") nameLine.createSpan({ text: "keep", cls: "budget-badge budget-badge-keep" });
        if (s.status === "cancel") nameLine.createSpan({ text: "cancel", cls: "budget-badge budget-badge-warn" });
        // Back after being confirmed gone. Saying so is the whole point of
        // resetting it to unreviewed \u2014 otherwise it just looks like a new row.
        if (s.resurfaced) {
          nameLine.createSpan({ text: "charged again", cls: "budget-badge budget-badge-warn" });
        }

        const metaLine = textCol.createDiv({ cls: "budget-sub-meta" });
        metaLine.createSpan({
          text: `last charged ${s.latestDate} \u00b7 ${s.chargeCount} charge${s.chargeCount === 1 ? "" : "s"}`
        });
        if (s.cadenceSource === "manual") {
          metaLine.createSpan({ text: "cadence set by you", cls: "budget-badge budget-badge-manual" });
        } else if (s.cadenceSource === "assumed") {
          metaLine.createSpan({ text: "cadence assumed monthly", cls: "budget-badge budget-badge-empty" });
        }

        if (s.resurfaced) {
          textCol.createDiv({
            text: `You confirmed this was gone on ${s.fadedOutAt}, but it charged again on ${s.latestDate}. Worth a second look.`,
            cls: "budget-sub-meta budget-sub-watch"
          });
        }

        // Why the confirm button is or isn't there. A flag with no visible
        // progress is the thing this feature was supposed to fix, so the row
        // says what it is still waiting on.
        const po = s.phaseOut;
        if (po && s.status === "cancel" && !s.resurfaced) {
          let note = null;
          if (po.eligible) {
            note = `Nothing since ${s.latestDate} — the next was due ${po.expectedDate} and never arrived.`;
          } else if (po.blockedBy === "not-due") {
            note = `Next charge expected ${po.expectedDate} \u2014 nothing to confirm until that passes.`;
          } else if (po.blockedBy === "cadence") {
            note = "Only one charge on record, so there's no billing pattern to measure against. Set a cadence above and this can be confirmed.";
          } else if (po.blockedBy === "charged") {
            note = `A charge from this merchant posted on or after ${po.expectedDate} \u2014 it may not have stopped.`;
          } else if (po.blockedBy === "stale") {
            const names = (po.staleAccounts || []).map((id) => {
              const acct = (accounts || []).find((a) => a.id === id);
              const label = acct ? acct.institution || acct.id : id;
              const through = acct && acct.last_imported_through;
              return through ? `${label} (through ${through})` : label;
            });
            note = names.length
              ? `Can't confirm yet \u2014 import ${names.join(" and ")} past ${po.expectedDate} first.`
              : "Can't confirm yet \u2014 these charges aren't tied to an imported account.";
          }
          if (note) {
            const noteLine = textCol.createDiv({
              cls: `budget-sub-meta${po.eligible ? " budget-sub-ready" : " budget-sub-watch"}`
            });
            noteLine.createSpan({ text: note });

            // The CTA belongs to the explanation, not to the Rename/Keep/Flag
            // cluster. Put it in that cluster and this row's buttons get wider
            // than every other row's, which drags the amount column out of
            // line with the rest of the list — measured at 120px adrift.
            if (po.eligible) {
              const goneBtn = noteLine.createEl("button", {
                text: "Confirm it's gone",
                cls: "budget-btn mod-cta budget-sub-cta"
              });
              goneBtn.setAttr(
                "title",
                `Hide this from the audit. Its ${s.cadenceLabel} charge was due ${po.expectedDate} and didn't post. It comes back on its own if it ever charges again.`
              );
              goneBtn.onclick = async () => {
                await confirmSubscriptionGone(this.app, s.key, s.latestDate);
                new Notice(`${s.key} confirmed gone — it'll come back if it charges again.`);
                this.render();
              };
            }
          }
        }

        const amtCol = row.createDiv({ cls: "budget-sub-amt-col" });
        amtCol.createDiv({ text: `$${s.monthlyEstimate.toFixed(2)}/mo`, cls: "budget-amount" });
        if (Math.abs(s.monthlyEstimate - s.latestAmount) > 0.01) {
          amtCol.createDiv({ text: `$${s.latestAmount.toFixed(2)} each`, cls: "budget-sub-meta" });
        }

        const btnCol = row.createDiv({ cls: "budget-sub-btn-col" });

        // Cadence is independent of keep/cancel — set either without touching the other.
        const cadenceSelect = btnCol.createEl("select", { cls: "budget-cadence-select" });
        // Kept short so the fixed-width control doesn't need to stretch.
        cadenceSelect.createEl("option", {
          text: s.intervalDays ? `Auto \u00b7 ${describeCadence(s.intervalDays)}` : "Auto \u00b7 guess",
          value: ""
        });
        Object.keys(CADENCE_LABELS).forEach((k) =>
          cadenceSelect.createEl("option", { text: CADENCE_LABELS[k], value: k })
        );
        cadenceSelect.value = s.cadenceOverride || "";
        cadenceSelect.setAttr("title", "Billing cadence — overrides what's inferred from charge history");
        cadenceSelect.onchange = async (e) => {
          await setSubscriptionCadence(this.app, s.key, e.target.value || null);
          new Notice(
            e.target.value
              ? `${s.key} set to ${CADENCE_LABELS[e.target.value]}.`
              : `${s.key} cadence back to auto-detect.`
          );
          this.render();
        };

        // No Delete button here. A subscription is a spending pattern the audit
        // detected, not a record to remove — it is managed with Keep/Cancel. The
        // button that used to sit here was wired to the CATEGORY delete flow and
        // referenced variables that exist only in Settings, so it threw the
        // moment it was clicked. Category deletion lives in Settings → Categories.
        const renameBtn = btnCol.createEl("button", { text: "Rename", cls: "budget-btn" });
        renameBtn.setAttr("title", "Give this a clean display name and consolidate its charges");
        renameBtn.onclick = () => {
          new RenameSubscriptionModal(this.app, s, allTx, async ({ nickname, pattern }) => {
            const currentRules = await readJSON(this.app, FILES.rules, []);
            const idx = s.matchedRule
              ? currentRules.findIndex(
                  (r) => r.merchant_pattern === s.matchedRule.merchant_pattern && r.home_label === s.matchedRule.home_label
                )
              : -1;

            if (idx >= 0) {
              currentRules[idx].merchant_pattern = pattern;
              currentRules[idx].display_name = nickname;
            } else {
              currentRules.push({ merchant_pattern: pattern, home_label: s.category, display_name: nickname });
            }
            await writeJSON(this.app, FILES.rules, currentRules);

            const txs = await readJSON(this.app, FILES.transactions, []);
            applyCategorization(txs, currentRules);
            await writeJSON(this.app, FILES.transactions, txs);

            // Carry any existing review state over to the new group key.
            if (s.key !== nickname) {
              const reviewList = await readJSON(this.app, FILES.subscriptionReviews, []);
              const old = reviewList.find((r) => r.merchant_key === s.key);
              if (old) {
                await patchSubscriptionReview(this.app, nickname, {
                  status: old.status,
                  cadence_override: old.cadence_override || null,
                  // Without these a rename would resurrect something already
                  // confirmed gone, under a new key and with no evidence trail.
                  faded_out_at: old.faded_out_at || null,
                  faded_out_after: old.faded_out_after || null
                });
              }
            }

            new Notice(`Now shown as "${nickname}".`);
            this.render();
          }, rules).open();
        };

        const keepBtn = btnCol.createEl("button", {
          text: "Keep",
          cls: `budget-btn${s.status === "keep" ? " mod-cta" : ""}`
        });
        keepBtn.onclick = async () => {
          await setSubscriptionStatus(this.app, s.key, s.status === "keep" ? "unreviewed" : "keep");
          this.render();
        };

        const cancelBtn = btnCol.createEl("button", {
          text: "Flag to cancel",
          cls: `budget-btn${s.status === "cancel" ? " budget-btn-danger-active" : " budget-btn-danger"}`
        });
        cancelBtn.onclick = async () => {
          await setSubscriptionStatus(this.app, s.key, s.status === "cancel" ? "unreviewed" : "cancel");
          this.render();
        };
      });

      this.renderGoneSubscriptions(subCard, gone);
    }
  }

  // Retired groups still get one line. A subscription that vanished with no
  // trace is indistinguishable from one the audit lost track of, and the
  // transactions behind it are untouched either way.
  renderGoneSubscriptions(subCard, gone) {
    if (!gone || gone.length === 0) return;
    const saved = round2(gone.reduce((s, x) => s + x.monthlyEstimate, 0));
    const note = subCard.createEl("p", { cls: "budget-muted budget-sub-gone" });
    note.createSpan({
      text: `Confirmed gone: ${gone.map((g) => g.key).join(", ")}.`
    });
    if (saved > 0) {
      note.createSpan({ text: ` That's $${(saved * 12).toFixed(2)}/year no longer going out.` });
    }
    note.createSpan({ text: " Any of them will reappear here if a new charge posts." });
  }
}

export { SubscriptionsTab };
