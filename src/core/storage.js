// Reading and writing the JSON files under Budget/data.

import { DATA_DIR, IMPORT_DIR } from "./constants.js";

async function ensureDataDir(app) {
  const adapter = app.vault.adapter;
  if (!(await adapter.exists(DATA_DIR))) await adapter.mkdir(DATA_DIR);
  if (!(await adapter.exists(IMPORT_DIR))) await adapter.mkdir(IMPORT_DIR);
}

async function readJSON(app, path, fallback) {
  const adapter = app.vault.adapter;
  if (!(await adapter.exists(path))) return fallback;
  try {
    return JSON.parse(await adapter.read(path));
  } catch (e) {
    console.error(`Budget Tracker: failed to parse ${path}`, e);
    return fallback;
  }
}

async function writeJSON(app, path, obj) {
  await app.vault.adapter.write(path, JSON.stringify(obj, null, 2));
}

export { ensureDataDir, readJSON, writeJSON };
