// Investment accounts and pasted statements.

import { Modal, Notice, Setting } from "obsidian";
import { FILES } from "../../core/constants.js";
import { todayLocal } from "../../core/dates.js";
import { formatMoneyInput, round2 } from "../../core/money.js";
import { readJSON, writeJSON } from "../../core/storage.js";
import { PF_CADENCES, PF_TYPES, pfCadence } from "../../portfolio/account-types.js";
import {
  PF_PROVIDERS, pfAccountFromForm, pfAccountTails, pfDefaultLabel, pfFormatField, pfSameProvider
} from "../../portfolio/accounts.js";
import { parsePortfolioStatement } from "../../portfolio/parsing.js";
import { PF_FIELDS, PF_OUTFLOWS } from "../../portfolio/providers/profiles.js";
import { pfPeriodName, portfolioMonthKey, previousMonthKey } from "../../portfolio/reminders.js";
import { pfPlaceSnapshot, pfSnapshotFromForm } from "../../portfolio/snapshots.js";
import { pfNormalizeText } from "../../portfolio/text.js";
import { bindDateInput, bindMoneyInput } from "../components/inputs.js";
import { ConfirmModal } from "./confirm.js";

// An investment account: which company, what kind, what to call it, and how
// often its statements come. Nothing here is a balance — balances only ever
// come from imported statements.
class PortfolioAccountModal extends Modal {
  constructor(app, { existing = null, prefill = null, others = [], onCancel = null } = {}, onSubmit) {
    super(app);
    this.existing = existing;
    this.prefill = prefill;
    this.others = others || [];
    this.onSubmit = onSubmit;
    this.onCancel = onCancel;
    this.submitted = false;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("budget-pf-account-modal");
    const e = this.existing;
    const p = e || this.prefill || {};
    contentEl.createEl("h2", { text: e ? `Edit ${e.label}` : "New investment account" });
    contentEl.createEl("p", {
      text:
        "A slow-moving account — retirement, HSA, brokerage — tracked from the statements you paste. " +
        "It never counts toward cash, Spendable, goals or debt.",
      cls: "budget-muted"
    });

    const known = PF_PROVIDERS.find((x) => pfSameProvider(x, p.provider));
    const d = {
      providerChoice: known || (p.provider ? "__other" : ""),
      otherProvider: known ? "" : String(p.provider || ""),
      type: Object.prototype.hasOwnProperty.call(PF_TYPES, p.type) ? p.type : "401k",
      label: String(p.label || ""),
      cadence: pfCadence(p),
      account_hint: p.account_hint ? String(p.account_hint) : ""
    };
    const provider = () => (d.providerChoice === "__other" ? d.otherProvider.trim() : d.providerChoice);
    // The name follows the company and type until someone types their own.
    let named = !!e || (!!p.label && p.label !== pfDefaultLabel(p.provider, p.type));
    let labelText = null;
    const suggest = () => {
      if (named || !labelText) return;
      d.label = pfDefaultLabel(provider(), d.type);
      labelText.setValue(d.label);
    };

    new Setting(contentEl)
      .setName("Company")
      .setDesc("Named companies' statements are recognised on sight. Any other works too.")
      .addDropdown((dd) => {
        dd.addOption("", "Choose…");
        PF_PROVIDERS.forEach((x) => dd.addOption(x, x));
        dd.addOption("__other", "Other…");
        dd.setValue(d.providerChoice).onChange((v) => {
          d.providerChoice = v;
          otherRow.settingEl.toggleClass("budget-hidden", v !== "__other");
          suggest();
        });
      });
    const otherRow = new Setting(contentEl)
      .setName("Company name")
      .addText((t) =>
        t
          .setPlaceholder("e.g. TIAA")
          .setValue(d.otherProvider)
          .onChange((v) => {
            d.otherProvider = v;
            suggest();
          })
      );
    otherRow.settingEl.toggleClass("budget-hidden", d.providerChoice !== "__other");

    new Setting(contentEl).setName("Kind of account").addDropdown((dd) => {
      Object.entries(PF_TYPES).forEach(([k, v]) => dd.addOption(k, v));
      dd.setValue(d.type).onChange((v) => {
        d.type = v;
        suggest();
      });
    });

    new Setting(contentEl).setName("Name").addText((t) => {
      labelText = t;
      t.setValue(d.label).onChange((v) => {
        d.label = v;
        named = !!v.trim();
      });
    });
    if (!d.label) suggest();

    new Setting(contentEl)
      .setName("Statements come")
      .setDesc("Decides when a missing statement is worth a reminder. Many retirement plans only publish quarterly.")
      .addDropdown((dd) => {
        Object.entries(PF_CADENCES).forEach(([k, v]) => dd.addOption(k, v));
        dd.setValue(d.cadence).onChange((v) => (d.cadence = v));
      });

    new Setting(contentEl)
      .setName("Last 4 of account number")
      .setDesc("Optional. Only used to tell two accounts of the same kind apart.")
      .addText((t) => {
        t.inputEl.setAttr("inputmode", "numeric");
        t.inputEl.setAttr("maxlength", "4");
        t.setValue(d.account_hint).onChange((v) => (d.account_hint = v));
      });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText(e ? "Save changes" : "Add account")
        .setCta()
        .onClick(() => {
          if (!provider()) {
            new Notice(d.providerChoice === "__other" ? "Enter the company's name." : "Choose the company.");
            return;
          }
          const hint = String(d.account_hint || "").trim();
          if (hint && !/^\d{4}$/.test(hint)) {
            new Notice("The last 4 has to be exactly four digits, or left blank.");
            return;
          }
          const account = pfAccountFromForm(
            { provider: provider(), type: d.type, label: d.label, cadence: d.cadence, account_hint: hint },
            e
          );
          const clash = this.others.find((o) => o.id !== account.id && o.label.toLowerCase() === account.label.toLowerCase());
          if (clash) {
            new Notice(`There's already an account called ${clash.label}. Give this one a different name.`);
            return;
          }
          // Names are checked against the list read when the form opened; the
          // save itself re-checks against the file (savePortfolioAccount).
          this.submitted = true;
          this.close();
          this.onSubmit(account);
        })
    );
  }
  onClose() {
    this.contentEl.empty();
    if (!this.submitted && this.onCancel) this.onCancel();
  }
}

class PortfolioImportModal extends Modal {
  constructor(app, plugin, onImported) {
    super(app);
    this.plugin = plugin;
    this.onImported = onImported;
    // Held in a closure only. Never written to disk, never logged.
    this.pastedText = "";
  }

  onOpen() {
    this.modalEl.addClass("budget-portfolio-modal");
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Import Portfolio Statement" });
    contentEl.createEl("p", {
      text:
        "Open a statement from a retirement, HSA or brokerage account — Fidelity, Vanguard, Empower, Schwab or " +
        "another company — then Select All, Copy, and paste it below.",
      cls: "budget-muted"
    });
    contentEl.createEl("p", {
      text:
        "Only balances, dates, holdings and allocation are read. Name, address, employee number and " +
        "bank details are ignored and never saved, and the pasted text itself is never written to disk. The last " +
        "4 digits of the account number are looked at to match the statement to your account, and aren't kept.",
      cls: "budget-muted budget-apply-scope"
    });

    // Only consulted when the pasted statement carries no period of its own —
    // Fidelity's HSA detail view does not include one. For a quarterly account
    // it's the quarter's last month.
    const defaultMonth = previousMonthKey(todayLocal());
    this.monthHint = this.monthHint || defaultMonth;
    new Setting(contentEl)
      .setName("Statement month")
      .setDesc("Used only if the pasted text has no statement period. For a quarterly statement, the quarter's last month.")
      .addText((t) =>
        bindDateInput(t, this.monthHint, { month: true }).onChange((v) => (this.monthHint = v.trim()))
      );

    const ta = contentEl.createEl("textarea", {
      cls: "budget-portfolio-textarea",
      attr: { placeholder: "Paste statement text here…", rows: "12", spellcheck: "false" }
    });
    ta.value = this.pastedText;
    ta.addEventListener("input", () => (this.pastedText = ta.value));

    this.resultEl = contentEl.createDiv({ cls: "budget-portfolio-result" });

    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText("Parse Statement")
          .setCta()
          .onClick(() => this.handleParse(ta))
      );
  }

  showResult(kind, title, lines) {
    this.resultEl.empty();
    const box = this.resultEl.createDiv({
      cls: `budget-portfolio-report budget-portfolio-${kind}`
    });
    box.createDiv({ text: title, cls: "budget-portfolio-report-title" });
    (lines || []).forEach((l) => box.createDiv({ text: l, cls: "budget-portfolio-report-line" }));
  }

  async handleParse(ta) {
    const text = ta.value;
    if (!text || !text.trim()) {
      this.showResult("fail", "Nothing pasted", ["Paste the statement text first."]);
      return;
    }

    const accounts = await this.plugin.loadPortfolioAccounts();
    const snapshots = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const parsed = parsePortfolioStatement(text, this.monthHint, { accounts, snapshots });

    if (!parsed.ok) {
      // Textarea intentionally left intact so the user can retry.
      this.showResult("fail", "Import failed — nothing was saved", [
        ...parsed.missing.map((m) => `Could not identify: ${m}`),
        "The pasted text has been kept so you can check and try again."
      ]);
      return;
    }

    if (parsed.autoSave) {
      await this.store(ta, parsed.snapshot, parsed.account, parsed.warnings, "Statement imported");
      return;
    }
    // Only the digits are kept for the review — enough to fill in a new
    // account's last 4 when the statement shows exactly one number.
    const tails = pfAccountTails(pfNormalizeText(text));
    this.showReview(ta, parsed, accounts, tails.length === 1 ? tails[0] : "");
  }

  // Anything short of a sure read: what it found, laid out to check and fix,
  // with the account to file it under. Nothing is saved until Save.
  showReview(ta, parsed, accounts, hint) {
    this.resultEl.empty();
    const box = this.resultEl.createDiv({ cls: "budget-portfolio-report budget-portfolio-review" });
    box.createDiv({ text: "Check this before it's saved", cls: "budget-portfolio-report-title" });
    parsed.review.forEach((l) => box.createDiv({ text: l, cls: "budget-portfolio-report-line" }));
    (parsed.warnings || []).forEach((w) => box.createDiv({ text: `Note: ${w}`, cls: "budget-portfolio-report-line budget-muted" }));

    const read = parsed.snapshot;
    const suggested = Object.assign({}, parsed.suggested, hint ? { account_hint: hint } : {});
    const candidateIds = new Set((parsed.candidates || []).map((a) => a.id));
    const form = {
      account_id: parsed.account ? parsed.account.id : (parsed.candidates || []).length ? "" : "__new",
      statement_start: read.statement_start || "",
      statement_end: read.statement_end || "",
      values: {}
    };

    const fields = box.createDiv({ cls: "budget-pf-review-form" });
    new Setting(fields)
      .setName("Account")
      .setDesc(parsed.account ? "" : `Reads as ${suggested.label || "an investment account"}.`)
      .addDropdown((dd) => {
        dd.addOption("", "Choose…");
        // Accounts it could be come first, then the rest.
        const ordered = [...accounts.filter((a) => candidateIds.has(a.id)), ...accounts.filter((a) => !candidateIds.has(a.id))];
        ordered.forEach((a) => dd.addOption(a.id, a.label));
        dd.addOption("__new", `New account: ${suggested.label || "Investment account"}…`);
        dd.setValue(form.account_id).onChange((v) => (form.account_id = v));
      });
    new Setting(fields)
      .setName("Statement period")
      .addText((t) => bindDateInput(t, form.statement_start).onChange((v) => (form.statement_start = v.trim())))
      .addText((t) => bindDateInput(t, form.statement_end).onChange((v) => (form.statement_end = v.trim())));

    const addField = (host, f) => {
      const found = read[f.key] != null;
      const opts = { allowNegative: !PF_OUTFLOWS.has(f.key), percent: f.kind === "percent" };
      form.values[f.key] = found ? formatMoneyInput(read[f.key], opts) : "";
      const row = new Setting(host).setName(f.label + (f.kind === "percent" ? " (%)" : ""));
      row.setDesc(found ? "Found on the statement" : f.required ? "Not found — type it in" : "Not found");
      row.settingEl.addClass(found ? "budget-pf-found" : "budget-pf-missing");
      row.addText((t) =>
        bindMoneyInput(t, row, opts)
          .setValue(form.values[f.key])
          .onChange((v) => (form.values[f.key] = v))
      );
    };
    const shown = PF_FIELDS.filter((f) => f.required || f.key === "beginning_value" || read[f.key] != null);
    const rest = PF_FIELDS.filter((f) => !shown.includes(f));
    shown.forEach((f) => addField(fields, f));
    if (rest.length) {
      const more = fields.createEl("details", { cls: "budget-pf-more" });
      more.createEl("summary", { text: `Add a figure it didn't find (${rest.length})` });
      rest.forEach((f) => addField(more, f));
    }

    new Setting(box)
      .addButton((b) => b.setButtonText("Start over").onClick(() => this.resultEl.empty()))
      .addButton((b) =>
        b
          .setButtonText("Save snapshot")
          .setCta()
          .onClick(() => this.saveReviewed(ta, parsed, form, accounts, suggested))
      );
  }

  async saveReviewed(ta, parsed, form, accounts, suggested) {
    // One save at a time: a second press while the account form is open
    // would otherwise make the account twice.
    if (this.saving) return;
    const creating = form.account_id === "__new";
    const built = pfSnapshotFromForm(parsed.snapshot, Object.assign({}, form, { account_id: creating ? "__new" : form.account_id }));
    if (built.errors.length) {
      new Notice(built.errors[0]);
      return;
    }
    const warnings = parsed.warnings || [];
    if (!creating) {
      // Read again: the account may have been deleted in Settings while this
      // form was open, and a statement filed under it would belong to nothing.
      const account = (await this.plugin.loadPortfolioAccounts()).find((a) => a.id === form.account_id);
      if (!account) {
        new Notice("That account is gone. Choose another one.");
        return;
      }
      await this.store(ta, built.snapshot, account, warnings, "Statement imported");
      return;
    }
    // The account is only created once the snapshot is known to be saveable,
    // so a form with a mistake in it can't leave a stray empty account behind.
    this.saving = true;
    this.plugin.promptPortfolioAccount(null, async (account) => {
      this.saving = false;
      if (!account) return;
      built.snapshot.account_id = account.id;
      await this.store(ta, built.snapshot, account, warnings, "Account added and statement imported");
    }, suggested, () => (this.saving = false));
  }

  async store(ta, snapshot, account, warnings, title) {
    const snapshots = await readJSON(this.app, FILES.portfolioSnapshots, []);
    const place = pfPlaceSnapshot(snapshots, snapshot);
    if (place.status === "same") {
      this.showResult("ok", "Already imported", [
        `${account.label} — ${snapshot.statement_start} to ${snapshot.statement_end}`,
        "This statement is already stored and identical. Nothing changed."
      ]);
      return;
    }
    if (place.status === "replace") {
      const old = snapshots[place.index];
      new ConfirmModal(this.app, {
        title: `Replace the ${pfPeriodName(portfolioMonthKey(snapshot.statement_end), pfCadence(account))} snapshot?`,
        body: [
          `${account.label} already has a snapshot ending ${snapshot.statement_end}, and this one has different values.`,
          `Stored ending value $${round2(old.ending_value).toFixed(2)} → new $${round2(snapshot.ending_value).toFixed(2)}.`
        ],
        confirmText: "Replace",
        onConfirm: async () => {
          const list = await readJSON(this.app, FILES.portfolioSnapshots, []);
          const again = pfPlaceSnapshot(list, snapshot);
          if (again.index >= 0) list[again.index] = snapshot;
          else list.push(snapshot);
          await writeJSON(this.app, FILES.portfolioSnapshots, list);
          this.finish(ta, account, snapshot, warnings, "Snapshot replaced");
        }
      }).open();
      return;
    }
    snapshots.push(snapshot);
    snapshots.sort((a, b) => (a.statement_end < b.statement_end ? -1 : 1));
    await writeJSON(this.app, FILES.portfolioSnapshots, snapshots);
    this.finish(ta, account, snapshot, warnings, title);
  }

  finish(ta, account, s, warnings, title) {
    const lines = [`${account.label} — ${s.statement_start} to ${s.statement_end}`];
    PF_FIELDS.forEach((f) => {
      if (s[f.key] != null) lines.push(`${f.label} ${pfFormatField(f, s[f.key])}`);
    });
    if (s.allocation)
      lines.push(
        `Allocation ${s.allocation.stocks_pct}% stocks · ${s.allocation.bonds_pct}% bonds · ${s.allocation.short_term_other_pct}% short-term/other`
      );
    if (s.holdings && s.holdings.length) lines.push(`${s.holdings.length} holding(s) captured`);
    (warnings || []).forEach((w) => lines.push(`Note: ${w}`));

    this.showResult("ok", title, lines);
    ta.value = "";
    this.pastedText = "";
    new Notice(`${account.label}: ${s.statement_end} snapshot saved.`, 8000);
    if (this.onImported) this.onImported();
  }

  onClose() {
    this.pastedText = "";
    this.contentEl.empty();
  }
}

export { PortfolioAccountModal, PortfolioImportModal };
