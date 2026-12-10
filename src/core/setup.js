// The Settings "Set up" button: which folders and data files a vault needs,
// and creating the missing ones.

import { DATA_DIR, DEFAULT_SETTINGS, EXPORT_DIR, FILES, IMPORT_DIR } from "./constants.js";
import { writeJSON } from "./storage.js";

//
// Everything the plugin keeps, written out so a new vault has the full layout
// from the start: the Budget folder with data, imports and exports, every data
// file at its empty starting value, and a short README. Only what's missing is
// created. A file that exists is never touched, even one that can't be read
// (that's reported, not "repaired" by overwriting someone's data).
//
// Two files are left to appear on their own: the active pay period (written
// when you first enter a paycheck) and the category order (written at the
// first import). Neither has an empty value that means anything.
const SETUP_FOLDERS = ["Budget", DATA_DIR, IMPORT_DIR, EXPORT_DIR];

const SETUP_SKIP = new Set(["activePeriod", "categoryOrder"]);

const SETUP_README = "Budget/README.md";

// A fresh vault's categories. The flags are what matter: card payments and
// savings moves are transfers, not spending; gas is a necessity the budget
// reserves for; a phone bill is a bill. Only used when categories.json doesn't
// exist yet, never merged into one that does.
const STARTER_CATEGORIES = [
  { name: "Groceries", is_transfer: false },
  { name: "Eating Out", is_transfer: false },
  { name: "Gas", is_transfer: false, is_variable_necessity: true },
  { name: "Rent", is_transfer: false },
  { name: "Utilities", is_transfer: false },
  { name: "Phone Bill", is_transfer: false, exclude_from_discretionary: true },
  { name: "Car Insurance", is_transfer: false },
  { name: "Subscription", is_transfer: false },
  { name: "Shopping", is_transfer: false },
  { name: "Entertainment", is_transfer: false },
  { name: "Misc.", is_transfer: false },
  { name: "BNPL", is_transfer: false },
  { name: "Credit Card Payment", is_transfer: true },
  { name: "Savings", is_transfer: true },
  { name: "Paycheck", is_transfer: false },
  { name: "Refund", is_transfer: false }
];

function setupStartingValue(key, settings) {
  if (key === "categories") return STARTER_CATEGORIES.map((c) => Object.assign({}, c));
  if (key === "settings") return Object.assign({}, DEFAULT_SETTINGS, settings || {});
  if (key === "simplefinAccounts") return {};
  return [];
}

const SETUP_README_TEXT = `# Budget Tracker

This folder holds everything the Budget Tracker plugin keeps.

- **data/**: the plugin's own files (accounts, debts, bills, goals, transactions, rules). Change them from the plugin rather than by hand.
- **imports/**: drop bank CSV exports here, then run **Import CSV**. A clean import deletes the CSV, so keep your own copy in another folder.
- **exports/**: **Export** saves read-only Markdown notes here (and a CSV with the snapshot), rewritten on each export. Editing them changes nothing in the plugin.

Open the dashboard from the wallet icon in the ribbon, or the command palette: "Budget Tracker: Open in sidebar". Settings → Budget Tracker has everything else.
`;

// What's there and what isn't, without changing anything.
async function setupStatus(app) {
  const adapter = app.vault.adapter;
  const missingFolders = [];
  for (const f of SETUP_FOLDERS) if (!(await adapter.exists(f))) missingFolders.push(f);
  const missingFiles = [];
  const unreadable = [];
  let present = 0;
  for (const [key, path] of Object.entries(FILES)) {
    if (SETUP_SKIP.has(key)) continue;
    if (!(await adapter.exists(path))) {
      missingFiles.push(path);
      continue;
    }
    present++;
    try {
      JSON.parse(await adapter.read(path));
    } catch (e) {
      unreadable.push(path);
    }
  }
  const readme = await adapter.exists(SETUP_README);
  return { missingFolders, missingFiles, unreadable, present, total: present + missingFiles.length, readme };
}

// Creates whatever's missing. Returns what it made, and what it left alone.
async function setupBudgetVault(app, settings = {}) {
  const adapter = app.vault.adapter;
  const folders = [];
  for (const f of SETUP_FOLDERS) {
    if (!(await adapter.exists(f))) {
      await adapter.mkdir(f);
      folders.push(f);
    }
  }
  const files = [];
  let kept = 0;
  const unreadable = [];
  for (const [key, path] of Object.entries(FILES)) {
    if (SETUP_SKIP.has(key)) continue;
    if (await adapter.exists(path)) {
      kept++;
      try {
        JSON.parse(await adapter.read(path));
      } catch (e) {
        unreadable.push(path);
      }
      continue;
    }
    await writeJSON(app, path, setupStartingValue(key, settings));
    files.push(path);
  }
  if (!(await adapter.exists(SETUP_README))) {
    await adapter.write(SETUP_README, SETUP_README_TEXT);
    files.push(SETUP_README);
  }
  return { folders, files, kept, unreadable, starterCategories: files.includes(FILES.categories) };
}

export {
  SETUP_FOLDERS, SETUP_README, SETUP_SKIP, setupBudgetVault, setupStatus, STARTER_CATEGORIES
};
