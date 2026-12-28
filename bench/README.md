# Legacy baseline

Run `npm run bench:baseline` from the repository root. For machine-readable
output, `npm run --silent bench:baseline` prints one JSON object per line,
first for `examples/approval`, then for `examples/sea-of-glass`.

Each example runs serially with three warmups followed by 30 trials. Every
iteration times two operations separately in milliseconds.

- `read` measures `await readProject(root)`, including disk reads, revision
  hashing, decoding and validation.
- `edit` measures `Lore.unpack(Lore.pack(structuredClone(model)))` on that
  iteration's model. It excludes rendering and disk writes.

Snapshot construction, JSON serialization and reporting happen outside both
timers. The runner leaves the examples unchanged and keeps filesystem caches
warm. Compare results on the same machine with the same runtime and input
files. These small examples do not estimate large-project performance.

## Report fields

| Field | Meaning |
| --- | --- |
| `example` | Example directory name |
| `os`, `arch`, `cpu`, `node` | OS and release, process architecture, CPU model and Node.js version |
| `docs`, `objects`, `links` | Document, object and link counts from the last read |
| `jsonBytes` | UTF-8 byte length of `JSON.stringify(snapshot(project))` |
| `warmups`, `trials` | Number of discarded and measured iterations per operation |
| `read`, `edit` | Timing summaries with `count` measured samples, `errors`, `ok`, `p50`, `p95` and `p99` |

Percentiles use nearest rank after discarding warmups. For 30 sorted samples
they select the 15th, 29th and 30th values. A nonzero error count makes
`ok` false. The baseline stops on the first read or edit error, including
during warmup, and exits nonzero without publishing a row for that example.

## Live board

Run `npm run bench:board` at the repository root with local Chrome, or set
`CHROMIUM_PATH` to a Chromium executable. The command builds the editor and
prints one JSON row. Use `npm run home:build && node test/ui/board-performance.cjs`
for the pass/fail check. This measures the current editor independently of the
v2 release benchmark.

Each run opens a disposable Markdown project on a temporary preview port in
a fresh headless browser context. It uses normal motion at 1440 × 900. The
overview contains 200 entities and 400 directed links. Playwright hit-tests
an actual node, drags it for 7.5 seconds, releases it, then zooms in and out
with the mouse wheel for the rest of the ten-second interval. The timing
window excludes startup. No interaction frames are discarded.

The JSON reports the machine and browser, visible node and edge counts,
elapsed milliseconds, trusted pointer and wheel events, drag displacement
in CSS pixels, maximum zoom as a percentage, frame counts, and nearest-rank
p50, p95 and p99 frame intervals in milliseconds. The Long Tasks API supplies
the count and maximum duration of main-thread stalls. The gate requires
observations of both interactions, all nodes and links, no errors, p95 at
most 25 ms and no task longer than 100 ms.

### Reference run

Measurements on Apple M3 Pro, Darwin 25.6.0, Node.js 26.14.0 and Chrome
159.0.8154.113. Both runs showed all 200 nodes and 400 links during the drag
and after zooming. Compare on the same machine with similar background load.

| Build | Elapsed ms | Drag events | Wheel events | Frames | p50 ms | p95 ms | p99 ms | Longest task ms | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Before (`a1f10f7`) | 10032.9 | 236 | 47 | 374 | 33.3 | 33.4 | 33.5 | 0 | 0 |
| With reused SVG lines and composited node movement | 10016.1 | 426 | 55 | 581 | 16.7 | 16.8 | 33.4 | 0 | 0 |
