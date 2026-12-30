# Release checks

Run these before a release. The first five also run on every push, see
[quality.yml](../.github/workflows/quality.yml).

| Command | What it protects |
| --- | --- |
| `node examples/build.cjs --check` | The demos match their sources |
| `npm test` | Files, index, search, access, agents, money, quests, moving a project to another computer |
| `npm run test:ui` | Layouts, dates, dashboards, forms and other logic of the editor |
| `npm run test:browser` | Every scenario in the browser and in the desktop app |
| `npm run test:mutations:logic` | Tests notice when a condition, a sum or a date is broken on purpose |
| `npm run test:screens` | 36 screens of the demos on a desktop and a phone look as reviewed |
| `npm run test:visual`, `npm run test:mutations` | The first editor and Home look and behave as reviewed |
| `npm run test:kit`, `npm run test:kit:browser` | Buttons, fields and dialogs of the UI kit |
| `npm run test:host-parity` | Browser and desktop give the same answers |
| `npm run test:load`, `node bench/edit.cjs L` | Speed and memory of large projects |
| `npm run package` | The desktop app builds, is signed for local use and opens a project |

Screens are compared on macOS arm64, where they were reviewed.

## Measured limits

Apple silicon, 30 December 2026. Times are the 95th percentile.

| Records | First open | Next open | Search in the window | Open a record | One saved edit |
| --- | --- | --- | --- | --- | --- |
| 1,000 | 1.2 s | 0.4 s | 0.11 s | 0.2 s | 0.12 s |
| 10,000 | 4.9 s | 0.5 s | 0.15 s | 0.26 s | 0.23 s |
| 100,000 | 67 s | 0.7 s | 0.22 s | 0.27 s | 1.3 s |

Scrolling the full table keeps 60 frames a second at every size, and memory does
not grow after two hundred opened records.

At 100,000 records half of the edits take 0.2 s. The slow ones happen when macOS
reports a change of a whole folder. LORE then checks its files again before it
saves, so an outside edit is never overwritten.

## Not covered

- Developer ID signing and notarization for public macOS builds.
- Windows and Linux desktop packages.
