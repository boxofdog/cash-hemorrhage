// The plugin's entry point. The build bundles everything this imports into
// main.js, which ends with the module.exports line below: that's what Obsidian
// loads. (This one line is CommonJS on purpose; esbuild keeps it as written.)
import { BudgetTrackerPlugin } from "./plugin/plugin.js";

module.exports = BudgetTrackerPlugin;
