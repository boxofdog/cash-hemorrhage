// The first-run tour.

import { Modal } from "obsidian";

// The first-run tour. Plain data so the wording is easy to find and test;
// **double asterisks** mark the names of things you'll see on screen.
const TOUR_PAGES = [
  { title: "Welcome", body: "Budget Tracker works out what you owe before your next paycheck and what's left to spend. This quick tour takes a minute." },
  { title: "How it thinks", body: "Bills, debt payments and savings come first. What's left is yours to spend until payday." },
  { title: "Set up your files", body: "Press **Set up** in settings once. It creates the Budget folder in your vault, where your data stays. If you use Obsidian Sync, turn on **Sync all other types** in Settings → Sync, or your data won't reach your other devices." },
  { title: "Enter your most recent paycheck", body: "Run **Enter paycheck** and give it two dates: when your latest paycheck arrived, and when you expect the next one. From those two dates the plugin works out your pay cadence, and every pay period after that follows it." },
  { title: "Add what you owe", body: "On the Debts tab, add cards, loans and buy-now-pay-later plans. Bills and subscriptions go in Settings." },
  { title: "Bring in transactions", body: "Import a CSV from your bank, or connect SimpleFIN to sync. Then label each merchant yourself and set a rule for it. It's upfront work, but once your transactions are classified, the plugin sorts new ones for you." },
  { title: "Pick your focus", body: "Debt reduction sends spare cash to debt. Savings focus sends it to your goals. Switch any time and everything updates." },
  { title: "You're set", body: "Reopen this tour any time from the command palette: **Budget Tracker: Show tour**." }
];

// Splits "a **b** c" into [text, bold] pieces for building spans without innerHTML.
function tourSegments(text) {
  return String(text).split("**").map((t, i) => ({ text: t, bold: i % 2 === 1 })).filter((p) => p.text);
}

class IntroTourModal extends Modal {
  constructor(app, onClose = () => {}) {
    super(app);
    this.page = 0;
    this.onCloseCb = onClose;
  }
  onOpen() {
    this.modalEl.addClass("budget-tour-modal");
    this.draw();
  }
  draw() {
    const { contentEl } = this;
    contentEl.empty();
    const p = TOUR_PAGES[this.page];
    const last = this.page === TOUR_PAGES.length - 1;
    contentEl.createDiv({ cls: "budget-muted budget-tour-step", text: `${this.page + 1} of ${TOUR_PAGES.length}` });
    contentEl.createEl("h2", { text: p.title });
    const body = contentEl.createEl("p", { cls: "budget-tour-body" });
    tourSegments(p.body).forEach((seg) => (seg.bold ? body.createEl("strong", { text: seg.text }) : body.createSpan({ text: seg.text })));
    const row = contentEl.createDiv({ cls: "budget-tour-btns" });
    if (!last) {
      const skip = row.createEl("button", { text: "Skip tour", cls: "budget-btn" });
      skip.onclick = () => this.close();
    }
    if (this.page > 0) {
      const back = row.createEl("button", { text: "Back", cls: "budget-btn" });
      back.onclick = () => {
        this.page--;
        this.draw();
      };
    }
    const next = row.createEl("button", { text: last ? "Done" : "Next", cls: "budget-btn mod-cta" });
    next.onclick = () => {
      if (last) return this.close();
      this.page++;
      this.draw();
    };
  }
  onClose() {
    this.contentEl.empty();
    this.onCloseCb();
  }
}

export { IntroTourModal, TOUR_PAGES, tourSegments };
