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
