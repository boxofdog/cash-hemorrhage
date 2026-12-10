# Budget Tracker — notes for Claude

The project guide is `AGENTS.md`, imported below. It covers the code layout,
the commands, how to work here, the user's preferences, the conventions and
what's deliberate. Everything there applies. This file adds only what's
specific to working as Claude. Keep shared guidance in `AGENTS.md`, not here,
so the two never disagree.

@AGENTS.md

## Specific to Claude

- **Independent review means a subagent.** For a change that moves money
  numbers, start a separate agent to audit it with runnable repro scripts
  before calling it done, then fix what it finds and add each repro as a test.
  Tell it not to edit the repo and not to run `tools/mutate.py`, which
  rewrites files under `src/` while it runs.
- **Previews in a cloud container.** Playwright's own Chromium usually isn't
  installed there. Pass `PW_EXECUTABLE=/opt/pw-browsers/chromium` (or
  wherever the preinstalled one is) to the previews and to `npm test`, so the
  browser checks run instead of being skipped.
- **Releases.** You can't push tags or create releases from the sandbox. On
  release day, push, then tell the user to create the release (tag = the
  version, no "v", target `main`) and to check that the three files appear
  under Assets.
- **Generated files.** After editing `src/`, run `npm run build` and commit
  `main.js` and `styles.css` with the change. Never edit them directly, even
  for a one-line fix.
