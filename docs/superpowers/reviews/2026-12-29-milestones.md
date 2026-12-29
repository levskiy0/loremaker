# LORE milestone reviews

This record separates the reviewer’s decisions from tests run by the development team. The review client was local Claude Code. Its response metadata identified `claude-opus-5-6`. The reviewer had no command execution or repository access. Code inspection covers only supplied material. A plan agreement grants no implementation verdict.

## Order and decisions

| Stage | Scope | External decision |
| --- | --- | --- |
| R0 | Review sequence and acceptance rules | REVISE, then AGREE on revision 2 |
| R1 | Home covers, isolated from Markdown and the index | PASS WITH OPEN ISSUES at `65dd190`, then PASS at `23cf7ec` |
| R1b | 01, 02, 04, 05.1, 05.2, 05.3 in order | REVISE, then AGREE on criteria. 01 passed. 02 passed with open issues. Four separate decisions pending |
| R2a | 05.4 table integrity and authorization | Pending R1b |
| R2b | 05.4 geometry, keyboard and windowing | Pending R1b and R2a |
| R3 | 00, 10, 11, earlier UI and 03 search and citations | Pending separate reviews |
| R4 | 05.5 through 05.8, then combined editor | Pending |
| R4b | Host boundaries, rendering and grants | Pending before agent access |
| R5 | 06 MCP planning and human approval | Pending |
| R6 | 07 examples, contracts, scenarios and progression | Pending |
| R7 | 08 simulated operations, dashboard and approvals | Pending |
| R8a–c | 09 recovery and compatibility, packaged clients, then performance and concurrency | Pending three decisions |

The first review moved dependencies ahead of the table reviews and split the release checks. A data loss, scope breach or false success blocks acceptance. Record the snapshot, commands, results, failures, deliberate mutations and omissions for each boundary. Rerun relevant gates on changes. Mark skipped checks unmet. A later boundary breach reopens affected decisions. Preserve the original performance targets and record any proposed recalibration for human review.

## R1 · Home covers

The reviewer inspected the original change from `20caf04` through `65dd190`. The reviewer found an isolation test gap, missing snapshots from the two hosts, focus loss on returning to the default cover, an ambiguous encoding error and incomplete documentation of local metadata loss.

Follow-up `dea3166` was tested at `23cf7ec`. The only intervening changes were unrelated Markdown tests. The following checks were run by the development team on macOS arm64 with Node 26.14, Chrome 159 and Electron 45.8.2 in development mode.

- `npm run test:home` verified separate images on same-template projects through reset and reload. It also exercised keyboard focus, file drop, dragging, a failed write followed by retry, focus refresh without a broadcast, and crop samples within 12 channel values of the preview.
- `npm run test:mutations` detected all 13 changes, including replacing deletion by ID with clearing the whole cover store.
- `npm run test:visual` matched 48 existing baselines. These baselines are separate from the six new grid, list and dialog snapshots of isolated test fixtures.
- An isolated host probe compared the original `65dd190` and the candidate. Image and project manifest hashes were unchanged by the cover operation. The network check covered HTTP(S) renderer requests only. WebSockets and main-process requests were outside the check. The original run reused the newer v2 renderer bundle. The desktop restart check verified the card and image presence, without comparing pixels.

On recheck, the reviewer inspected the six screenshots, diff, dialog, tests and relevant shortcut and desktop ID code, and closed all five findings. The reviewer did not run the suites. The controller separately confirmed that `git diff --name-only dea3166..23cf7ec` names only the v2 import and patch tests.

Each profile stores a cropped 768 × 384 WebP independently of project content. The original image stays with its owner. The cover is local to the library and does not travel with an exported project. Clearing all site data can also remove browser drafts.

## R1b · Accepted criteria

| Boundary | Observable requirements | External verdict |
| --- | --- | --- |
| 01 | Validate paths, sizes, identities, inheritance and preview bases. Interrupt each publication transition. A second recovery must be a no-op, either with complete old or new bytes, or with recoverable human and project versions in a reported conflict. Preserve v1 input bytes and identify conversion losses. | FAIL at `da8bfe2`, then PASS at `b0514a4` |
| 02 | Compare the rebuild with Markdown. Exercise missing, corrupt and stale indexes. Check host grants at publication and delivery, hidden data in counts and errors, pending work and revocation. Verify explicit limits on both hosts. | PASS WITH OPEN ISSUES at `0ee4a46`, then FAIL after the first repair, then PASS WITH OPEN ISSUES at `44d7f9a` |
| 04 | A dirty session is volatile before a durable receipt. Exercise crash and reload on both sides, save failures, conflicts, host refusal and navigation. Check keyboard, focus, labels, contrast and errors against applicable WCAG 2.2 AA criteria. | Pending |
| 05.1 | Verify cross-project references and removal or revocation without metadata disclosure. | Pending |
| 05.2 | Compare cohort membership and counts against an independent oracle with hidden data excluded. | Pending |
| 05.3 | Reverse input order and check deterministic output. Swap endpoints and check direction while retaining identities. Bound the visible graph and test empty and error states. | Pending |

For 02, verify 50 records by default and 100 maximum, 200 nodes, 400 edges, 4,000 visits, 32 waiting reads per queue and two open roots per pool. The SQLite page cache target is 32 MiB. Measure total memory separately. A completed write after revocation requires evidence that it had already crossed an irreversible boundary.

## R1b/01 · Markdown and import

The first review of `da8bfe2` failed. A string containing three dashes between Unicode line separators could make the reader end a header early. Reproductions lost fields and links after a successful write. The reviewer also flagged numeric rounding, missing counts for skipped entries and the need to test case-sensitive storage.

On `b0514a4` the reviewer closed all four findings after inspecting the diff, two modules, regression tests, volume checks and logs. The team ran the following checks.

- `node --test test/v2-*.test.cjs` passed 136 tests on both Node 26.14.0 and 22.18.0. `npm test` passed 433.
- Three previously failing tests verify that only LF and CRLF lines delimit the header. Commit and import read the documents back from disk including nested data, links and relations.
- Four alias, rename and import destination checks passed on each runtime on both default and case-sensitive APFS. The temporary disk image was detached. An earlier attempt with an invalid image format produced no evidence.
- The controller caught 21 of 21 mutations. A separate import run caught nine of nine, including weight, bound and underflow changes. The reviewer saw the controller results only. These sets overlap.
- The earlier recovery tests simulated process termination and manual conflicts. They did not exercise power failure or network filesystems.

The importer keeps original text and reports a warning for numeric fields that cannot round-trip without digit loss. A hidden directory counts once. Skipped names are omitted. A special file at a managed Markdown path still blocks input validation.

## R1b/02 · Working set and repair

The reviewer found that an idle session could forget reported corruption and reattach to the damaged index. The team reproduced this failure. A durable marker now requires a full rebuild after reopening. A second reader also checks whether the index file has been replaced. Private writer state is kept separate from the disposable index.

On `44d7f9a` the reviewer accepted the recovery changes and flagged one diagnostic issue. A failed save through session dispatch can still report `SESSION_FAILED` instead of `WRITER_STATE_CORRUPT`. The manifest may continue to advertise editing until refresh. The write fails without reporting success.

The team ran 467 tests on each of Node 22.18 and 26.14, compared 18 query windows per host and caught 38 targeted mutations. In a synthetic run over 10,000 entities, p95 was 7.67 ms and p99 was 8.61 ms after the first 100 reads. Process RSS rose from 88.2 MiB at read 100 to 110.7 MiB at read 5,000. These observations describe one workload. If storage refuses the corruption marker, only the current process remembers the failure. Marker overflow and writer damage arising mid-transaction still need dedicated tests.

## R2 · Accepted criteria

R2a covers stable foreign keys, atomic typed paste, undo, stale drafts, grant revocation and counts after rebuilding the index. Record any unmet redo or draft durability recommendation separately. R2b checks both rendered endpoints within 3 CSS pixels through scrolling, folding, ordering, zoom and resize. Verify one-based positions 4,999 and 5,000, bounded requests, keyboard navigation, unsaved input and IME composition.
