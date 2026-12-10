# Contributing

Thanks for taking a look. Bug reports, ideas and fixes are all welcome.

## Reporting a bug

Open an issue and say:

- What you did, what you expected, and what happened instead.
- Your Obsidian version, the plugin version (Settings → Community plugins) and
  whether you're on desktop or phone.
- A screenshot if it's about how something looks.

**Please remove personal financial details first.** Blur account names, balances
and merchants, and never paste a SimpleFIN setup token or access URL.

## Suggesting a change

Open an issue before you start on anything large, so we can agree it fits. The
plugin favors short, plain screens: notices are one line, dialogs show only what
there is to decide, and nothing that moves real money happens without your
confirmation.

## Sending a fix

1. Fork the repo and make your change on a branch.
2. Run `npm install`. The code is in `src/`; `main.js` and `styles.css` are
   built from it, so don't edit those two directly.
3. Make your change in `src/`, then run `npm run build` (or keep
   `npm run dev` running while you work).
4. Add tests for what you changed, in the matching `tests/test-*.js` file.
   Cover the cases that must *not* happen too.
5. Run `npm run check`. It checks that the built files match `src/`, then
   runs the syntax check, the scan for initialization mistakes, the screen
   snapshots, and every test against both `src/` and the built `main.js`. It
   has to pass.
6. If a screen changed on purpose, run `npm run snapshots:update` and include
   the diff.
7. Add a line to the top entry of `CHANGELOG.md`, written for people using
   the plugin.
8. Open a pull request with the rebuilt `main.js` and `styles.css` included,
   and describe what changed and why.

Please leave `manifest.json`'s version alone. It's changed only when a release
is published.

## How the code is laid out

The plugin ships as three files (`main.js`, `styles.css`, `manifest.json`).
The first two are generated from the ES modules and stylesheets in `src/` by
`npm run build`.
- `docs/ARCHITECTURE.md` describes where things live.
- `docs/NAVIGATION.md` points to the code and tests for a given change.
- `docs/HANDOFF.md` explains decisions that are deliberate and shouldn't be
  undone.

Use only synthetic data in tests and fixtures.

By contributing you agree your changes are released under the [MIT license](LICENSE).
