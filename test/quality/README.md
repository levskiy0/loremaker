# Live editor quality checks

Run from the repository root with Node.js 22.18.0 or later, dependencies installed
from the lockfile and local Google Chrome. Set `CHROMIUM_PATH` to use a specific
Chrome executable. The browser checks build the production Home and editor
bundles. They use temporary browser profiles, disposable projects and local HTTP
servers on OS-assigned ports. They do not connect to an existing LORE server.

```sh
npm test
npm run test:kit
npm run test:mutations
npm run test:visual
npm run test:host-parity
```

The host parity check runs the same Markdown fixture through Electron IPC
and browser HTTP. It follows every continuation before comparing results,
including a 401st edge and a 4,001st visit. It also checks the source
revision before and after each host run.

## Mutation checks

`npm run test:mutations` runs the unmodified checks first. Any failed original
stops the mutation phase. The runner copies the necessary files into a new
temporary directory per execution, applies exactly one edit there, checks syntax
with the pinned esbuild and runs the same test in a child Node process. It removes
that directory after each execution, including timeout and error paths. For a
browser mutation in TypeScript or TSX, esbuild rebuilds the Home entry in each
temporary tree, including the original. Both runs use the same production
settings and the checkout's dependencies.

| Case | Production behavior under test |
| --- | --- |
| inheritance | Indexed columns inherit the SQL type and default from Columns. |
| ownership | An existing category ID cannot own an entity. |
| view-editor | A checkbox cannot overwrite a text field through an incompatible view. |
| wiki-json | Formatting an API request preserves the literal 9007199254740993 after saving the Wiki article. |
| save | An obsolete revision cannot overwrite a newer project on disk. |
| home | Page two of Home excludes the 50 newer records. |
| cover | Uploading a cover for one project leaves a second project from the same starter on its default drawing after reload. |
| cover-reset | Resetting one of two custom covers keeps the other one after reload. |
| decimal | Type `+2,5` in the catalog and press Tab. Cancel a new draft with Escape to recover the committed `2.5`. |
| column | Change `orders.user_id` to `INTEGER` in the inspector, return Home, reload the browser and reopen the project. The Wiki must retain `INTEGER` on the original row. |
| weight | Editing, saving and reopening a real relation keeps weight 5. |
| graph-switch | Turning off links between categories must also remove lines from the API graph. |
| hover | Hover highlights graph edges while the caption retains its bounds. |

The console lists each case. `.cache/quality/mutations.json` records the original
results, file, edit, exit code and failing assertion with its evidence. Use
`npm run test:mutations -- --report .cache/run-2.json` for a separate report.
A kill requires the expected named assertion. Survivors, invalid edits (including
ambiguous targets and syntax errors), unexpected errors and timeouts all fail the
command. A worker has 30 seconds by default.

Extend `mutations.cjs` with a unique ID, source path, exact replacement pair,
assertion description and executable check. Add any new source files to the
copy list in `mutate.cjs`. The browser rebuild already includes TS, TSX and
CSS files directly inside `studio/home`, `studio/kit` and `studio/editor`. Only
the assertion for the intended behavioral difference should carry the
description. Use `browser:true` for live UI cases.
`node --test test/quality.test.cjs` exercises the core cases and negative
controls, including an equivalent edit that must survive and make the gate fail.

## Logic mutations

`npm run test:mutations:logic` changes one operator at a time in a private copy
of the condition, run, skill tree, widget, plan and layout modules and runs
that module's tests. Each module has a floor in `logic.cjs`. A surviving change
is printed with its line. `-- --only layered --limit 40 --seed 2` looks closer.

## Large projects

`npm run test:load` opens ten thousand generated records, searches, walks through
two hundred of them and scrolls the full table. It fails on a slow answer, a
stalled frame or retained memory. `LOAD=L` runs a hundred thousand records.
Reports go to `dist/load-*.json`.

## Screens of the demos

`npm run test:screens` compares 36 screens of the four demos, on a desktop and a
phone, with `baselines/screens-*`. More than 40 visibly changed pixels fail and
leave the picture and its difference in `dist/rows-results`. Review a wanted
change, then run `npm run test:screens:update`.

## Visual checks

To compare the editable child grid in Chrome and Electron on macOS arm64, run
`npm run studio:build && npx playwright test --config test/quality/rows.config.ts`.
The 12 captures in `baselines/rows-darwin-arm64-chrome-159` include the field
contrast from `0f4c192` and the compact toolbar beside Drafts. They cover the inspector, focused cell, article, paste map,
390-pixel Wiki and project table in Chrome 159 and Electron 45.8.2. The test
checks every RGBA pixel and writes actual images under `dist/rows-results`.
Set `SCREENS=update` to write new captures after reviewing a wanted change.

The reviewed set in `baselines/darwin-arm64-chrome-159` uses macOS 26.6.2
on Apple silicon, Chrome 159.0.8154.113, Playwright 1.66.0 and the app's native
system fonts. The runner selects a baseline directory by OS, CPU and Chrome
major. A missing baseline fails comparison. Use the same OS version, fonts and
Chrome build for reproductions, or review a separate set for another platform.

Each fresh context uses English (US), UTC, dark mode, reduced motion and device
scale 1. Chrome uses software rendering and sRGB. Partial rasterization is
disabled to keep rounded borders stable after scrolling. The runner removes
Playwright's default `--hide-scrollbars` flag so scrollbar thumbs and the
space they occupy in drawers, grids and menus stay visible. Screenshots wait for images,
fonts and layout and hide the text caret. The widths are 390, 1024 and 1440
CSS pixels with height 844. After Home artwork loads, after the compact grid
updates and when opening a method directly, the test hides the document for
two frames and restores its visibility before capture. This forces a full
repaint of rounded borders and small icons.

| Screenshots at each width | Journey |
| --- | --- |
| `catalog` | Open the in-memory catalog with the orders grid and numeric controls. |
| `home`, `graph` | Start with an empty library and create an Architecture project. |
| `fields`, `entity` | Define a numeric Timeout field. Reopen Capacity service with tags, a parent and a weighted relation. |
| `picker`, `history` | Check keyboard focus in the parent picker. Scroll to History while Save stays fixed. |
| `inspector` | Create a Database project and inspect the outgoing foreign key on `orders.user_id`. |
| `sql-types` | Open the editable type picker in the compact table and dismiss it without changing the column. |
| `compact`, `wiki` | Open the parent table and expand the row. Edit its SQL type and verify the same ID and reference in the Wiki. |
| `method`, `article-edit` | Follow a direct link to Create booking and switch to inline Wiki editing with three JSON editors. |
| `related` | Open a method's related entities in the table editor. |
| `appearance` | Open the image picker for Tess and preview the hexagon shape for Characters. |
| `icons` | Switch to the offline icon catalog and preview Docker on the same node. |

`npm run test:visual` compares all 48 screenshots. The PNG comparison allows
at most eight changed pixels per image, each differing by only one step per
RGBA channel, to accommodate border rounding. A size change always fails.
The report lives in `.cache/quality/visual/<platform>/report.json`. Mismatches
save `expected.png`, `actual.png` and `diff.png` in the named case's directory.
Pink pixels mark the differences. Use the current report to identify failures,
since previous artifacts remain available.

To prove detection, run `npm run test:visual -- --probe`. This command should
exit 1 with exactly two failing comparisons. It colors the narrow catalog's
table header and the desktop entity's tags red. Navigation discards the header
change and the test restores the tags before the picker opens. Check
`catalog-390` and `entity-1440` under `.cache/quality/probe/<platform>/`.

For an intentional visual change, inspect the differences first. Run the
separate `npm run test:visual:update` command to write candidate images for the
current platform. Review each changed PNG, repeat the normal comparison twice
and commit only the approved images. Comparison never creates or replaces
baselines. The control change cannot run in update mode.
