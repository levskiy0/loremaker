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
```

## Mutation checks

`npm run test:mutations` runs the unmodified checks first. Any failed original
stops the mutation phase. The runner copies the necessary files into a new
temporary directory per execution, applies exactly one edit there, checks syntax
with the pinned esbuild and runs the same test in a child Node process. It removes
that directory after each execution, including timeout and error paths.

| Case | Production behavior under test |
| --- | --- |
| inheritance | Indexed columns inherit the SQL type and default from Columns. |
| ownership | An existing category ID cannot own an entity. |
| save | An obsolete revision cannot overwrite a newer project on disk. |
| home | Page two of Home excludes the 50 newer records. |
| weight | Editing, saving and reopening a real relation keeps weight 5. |
| hover | Hover highlights graph edges while the caption retains its bounds. |

The console lists each case. `.cache/quality/mutations.json` records the original
results, file, edit, exit code and failing assertion with its evidence. Use
`npm run test:mutations -- --report .cache/run-2.json` for a separate report.
A kill requires the expected named assertion. Survivors, invalid edits (including
ambiguous targets and syntax errors), unexpected errors and timeouts all fail the
command. A worker has 30 seconds by default.

Extend `mutations.cjs` with a unique ID, source path, exact replacement pair,
assertion description and executable check. Add any new source files to the
copy list in `mutate.cjs`. Only the assertion for the intended behavioral
difference should carry the description. Use `browser:true` for live UI cases.
`node --test test/quality.test.cjs` exercises the core cases and negative
controls, including an equivalent edit that must survive and make the gate fail.

## Visual checks

The reviewed set in `baselines/darwin-arm64-chrome-159` uses macOS 26.6.2
on Apple silicon, Chrome 159.0.8154.113, Playwright 1.66.0 and the app's native
system fonts. The runner selects a baseline directory by OS, CPU and Chrome
major. A missing baseline fails comparison. Use the same OS version, fonts and
Chrome build for reproductions, or review a separate set for another platform.

Each fresh context uses English (US), UTC, dark mode, reduced motion and device
scale 1. Chrome uses software rendering and sRGB. Screenshots wait for images,
fonts and layout and hide the text caret. The widths are 390, 1024 and 1440
CSS pixels with height 844. Each journey starts on Home, creates an Architecture
project, opens the graph, defines a numeric Timeout field, edits the Capacity
service and reopens it with tags, a parent and a weighted relation. It also
checks keyboard focus in the parent picker and scrolls to History while Save
stays fixed.

`npm run test:visual` compares all 18 screenshots. The PNG comparison allows
at most eight changed pixels per image, each differing by only one step per
RGBA channel, to accommodate border rounding. A size change always fails.
The report lives in `.cache/quality/visual/<platform>/report.json`. Mismatches
save `expected.png`, `actual.png` and `diff.png` in the named case's directory.
Pink pixels mark the differences. Use the current report to identify failures,
since previous artifacts remain available.

To prove detection, run `npm run test:visual -- --probe`. This command should
exit 1. It changes the tag background only in the disposable desktop entity
view, restores it before the picker opens and records the comparison under
`.cache/quality/probe/<platform>/entity-1440/`.

For an intentional visual change, inspect the differences first. Run the
separate `npm run test:visual:update` command to write candidate images for the
current platform. Review each changed PNG, repeat the normal comparison twice
and commit only the approved images. Comparison never creates or replaces
baselines. The control change cannot run in update mode.
