# Editing a LORE v2 folder

## Create or import a project

Run these commands from the repository root. Choose either a new blank
project or a copy of a v1 folder. Each destination must be empty or absent.

```sh
node bin/lore.cjs init ./Notebook
node bin/lore.cjs import-v1 ./examples/approval --out ./Purchases
node bin/lore.cjs validate ./Purchases
```

`init` uses the folder name and writes only the manifest. It prints the
commit receipt as JSON. A host can pass a display name explicitly to
`await initProject(directory, name)` in `core/v2/import.cjs`.

`import-v1` reads the source without writing to it. Keep the source,
destination and private state separate. A destination inside the source,
an ancestor of it or an alias of either will fail. To roll back, reopen
the untouched v1 source. Edits in the copy stay in the copy.

The command and `await importV1(source, destination)` return a receipt,
`idMap`, `warnings`, `counts` and `copiedFiles`. Each copy has a fresh project ID. Converted
records have deterministic IDs and retain the original ID in `legacy.id`.
For example, `idMap.objects["orders-user"]` identifies a column. Its
`parent` points to its table. Its category can inherit fields from another
category independently. Its outgoing link still points to the other column.

| Map | Key | Converted record |
| --- | --- | --- |
| `groups`, `objects` | Category or object ID | Category or ordinary entity |
| `quests`, `scenes` | Quest or scene ID | Scenario or owned step |
| `ends` | Quest ID | End step for choices with an empty target |
| `trees`, `ranks` | Category ID or `category/field` | Progression tree or owned rank definition |

Both features remain off. A scenario has a `start` edge to its first step.
When a `requires-completion` edge is present, the earlier scenario must be
complete **and** the subject's `levelField` must meet `minLevel`. Ordered
`transition` edges preserve the response label, subject field and minimum.
A rank binds to a subject field and records its own cost and maximum. A
`prerequisite` edge records the required rank. Import evaluates no conditions.

Use `legacy.role` on entities and `role` on relation definitions to distinguish
records. The game keeps its 72 objects and 255 original links. Two scenarios,
seven steps, two end steps, one tree and nine ranks bring the totals to 93
entities and 285 edges. The purchase example keeps six objects and six links.
Tags, portrait numbers, article text and history travel with the object.
The adapter preserves old choice spellings including leading hashes. It warns
about reserved keys and unsupported constraints. If an integer exceeds the
safe range or converting a decimal would change significant digits, the
adapter keeps all values of the field as text and warns about the conversion.
This includes scenario gates, rewards and rank costs. A legacy link whose
weight rounds to a valid integer retains the original text in `legacy.weight`.

Unmanaged notes (`.md`, `.markdown`, `.txt`) and common local images
(PNG, JPEG, GIF, WebP, AVIF and SVG) copy byte for byte at the same relative
paths. The sorted `copiedFiles` list gives their destination paths relative
to the new project, including portraits extracted from the old project.
The report counts skipped hidden entries and special files separately.
It omits their names and counts a hidden directory once without opening
it. Each unsupported visible regular file gets a warning.
Links and collisions with project records stop the copy. Unmanaged files
copy before the document transaction. The importer checks the destination
under the writer lock before staging and again before publication. It
keeps copied files if a receipt exists or the outcome is uncertain.
After interruption inspect the destination and recover any pending write
before deciding whether to retry in a fresh folder.

`validate` detects the manifest version. V1 keeps its original output.
For v2, validation checks the published documents under a temporary writer
lock, reconciles the private revision and leaves the authored bytes alone.
Existing incompatible or missing required values appear in `review` (first
50) and `reviewCounts`. Structural errors or pending writes fail validation.
Draft proposals reserve their IDs and stay outside the published revision.
V2 validation builds a temporary index outside the project, validates the
original headers and removes the index on exit. It reads at most four files
at once, without a total entry or Markdown byte limit. The scan descends at
most 64 directory levels and rejects redirected paths. V1 import retains the
legacy reader limits and a copy budget of 50,000 entries, 64 directory
levels and 64 MiB of visible files.

## Manifest

An empty project needs only `project.md`. Start with a unique project ID and a
name. A new project uses a lowercase `project-` prefix and a fresh UUID. The
first graph needs no sheet file until you save it.

```markdown
---
lore: 2
kind: project
id: project-7bcd32ac-d88a-44ab-a5ca-fddcc3492f21
name: Shop
modules: []
---
```

Enable optional features with stable keys such as `modules: [scenarios, progression]`.
Keep both off by default. Preserve the same IDs when renaming labels or changing
display settings. Each document ID belongs to one project-wide namespace.
Use lowercase prefixed UUIDs for new records, such as `ent-<uuid>`. Short fixture
IDs also work. IDs and module keys start with a lowercase ASCII letter or digit
and may continue with lowercase letters, digits, hyphens and underscores.

## Files and kinds

Paths are relative to the folder containing the manifest. The `kind`, `id` and
entity `category` must agree with the file location.

| Kind | Path | Purpose |
| --- | --- | --- |
| `project` | `project.md` | Manifest, project links, enabled modules |
| `type` | `types/<id>.md` | Composite or enum type |
| `field` | `fields/<id>.md` | Reusable field or bundle |
| `category` | `categories/<id>/category.md` | Schema, parent category and allowed children |
| `entity` | `categories/<category>/objects/<id>.md` | Explicit values, ownership, outgoing relations and article |
| `relation` | `relations/<id>.md` | Relation definition and constraints |
| `cohort` | `cohorts/<id>.md` | Selection or predicate |
| `sheet` | `sheets/<id>.md` | Reserved for saved views |
| `collection` | `assets/<id>/collection.md` | Reserved for asset collections |
| `template` | `templates/<id>.md` | Declarative template |
| `plan` | `plans/<id>.md` | Plan and targets |
| `proposal` | `proposals/<id>.md` | Reserved for drafts pending human review |

Keep asset files inside their collection at `assets/<collection-id>/<asset-id>.<ext>`.
Use relative paths confined to that directory. Keep indexes, grants, secrets,
event history and recovery data outside the project.

## Editing rules

- Save UTF-8 text with LF or CRLF line endings. A leading BOM is accepted.
  Put `---` on the first line and on a line of its own after the YAML mapping.
  A closing delimiter can also end the file. Unicode line and paragraph
  separators inside metadata never delimit the article.
  Mark the mapping with the top-level numeric key `lore: 2`. A JSON object
  also works as YAML. The reader leaves unmarked notes alone and reports
  unsupported versions or invalid marked files.
- An entity may have a `description`: one short plain sentence or two that say
  what it is. The page shows it under the name.
- Add further documents to an entity after its article. A line of its own,
  `<!-- document: Smelting notes -->`, starts each one and names it. The article
  is whatever comes before the first such line and may be empty.
- Everything after the closing line is the Markdown article. Keep fences,
  blank lines, trailing spaces and the original language. The reader never
  rewrites a file. A formatted save regenerates the YAML header and keeps
  the article intact. Reserve `body` for the article outside the header.
- The whole document may occupy **2 MiB** including delimiters and the
  optional BOM. The header between the delimiter lines may occupy **128 KiB**
  including its final line ending. Values can nest up to **16** maps or
  sequences below the top-level mapping.
- Use unique string keys, plain data and finite numbers. Quote exact decimals
  and large integers, for example `"1299.00"` and `"9007199254740993"`.
  Integer values outside ±9,007,199,254,740,991 are rejected. Avoid aliases,
  cycles, explicit YAML tags, merge keys, `__proto__`, `constructor` and
  `prototype`.

## Column example

Save this record in `categories/column/objects/col-orders-user.md`. Its
`category` supplies the schema. Its `parent` is the owning table entity.
The foreign key points to another column using its project ID and entity ID.

```markdown
---
lore: 2
kind: entity
id: col-orders-user
category: column
name: user_id
parent: tbl-orders
order: 20
attributes:
  sqlType: uuid
  nullable: false
relations:
  - id: fk-orders-user
    type: foreign-key
    target: {project: shop, id: col-users-id}
    weight: 4
    attributes: {onDelete: restrict}
---
References the account that placed the order.
```

## Defining fields and values

A category may declare one `parent` category. Its `attributes` list adds fields
to the inherited schema. Each field needs a stable string `key` without dots, a
display `name` and a `type`. Rename the label by editing only `name`. Keys must
be unique across the category chain and its selected bundles. Unrelated
categories can reuse a key. Every key must be safe to write in a YAML mapping.
This excludes `constructor`, `prototype`, `__proto__` and `<<` in field
definitions, including nested composites, bundles and relation attributes.

For example, save this composite in `types/type-money.md`.

```markdown
---
lore: 2
kind: type
id: type-money
name: Money
attributes:
  - {key: amount, name: Amount, type: decimal, precision: 2, min: "0", required: true}
  - {key: currency, name: Currency, type: enum, options: [USD, EUR, GBP], default: USD}
---
```

A category can bind that type several times. The following lines belong in a
category's header.

```yaml
attributes:
  - {key: purchase_price, name: Purchase price, type: type-money}
  - {key: selling_price, name: Selling price, type: type-money}
  - key: revisions
    name: Revisions
    type: list
    items: {type: map, values: type-money}
  - {key: supplier, name: Supplier, type: reference, target: vendor}
```

Store only explicit values in an entity's `attributes` mapping.

```yaml
attributes:
  selling_price: {amount: "1299.00", currency: USD}
  revisions: [{retail: {amount: "1199.00"}}]
  supplier: {project: shop, id: vendor-a}
```

- Use `text`, `markdown`, `boolean`, `integer`, `number`, `decimal`, `url`,
  `date` or `datetime`. Use absolute URLs, calendar dates such as `2026-09-30`
  and timestamps with an explicit offset such as `2026-09-30T11:20:00+02:00`.
  Numeric fields accept inclusive `min` and `max`. Quote decimal values and
  fractional bounds. Decimal `precision` limits fractional digits without
  rounding. Use `unit` for a unit label.
- An `enum` has distinct string `options` or entries such as
  `{key: USD, name: US dollar}`. Store the key. A separate `kind: type`
  document with `options` defines a named enum. A type with `attributes`
  defines a composite, also available inline as `type: composite`. Only
  composite descriptors can declare nested `attributes`.
- A `list` has ordered `items`. A `map` has string keys and typed `values`.
  Either descriptor can be a type name or a nested mapping beginning with
  `type`. A `reference` stores exactly `{project, id}` and defaults to an
  entity target. Set `target` to a category ID to restrict it to that branch,
  or to `project` for manifests. A project reference repeats the manifest ID
  in both positions.
- A file in `fields/` with `kind: field` can declare one field directly
  using `key`, `name` and `type`, or a bundle using an `attributes` list.
  Opt in with `bundles: [stock, shipping]` on a category, another bundle or
  a relation. Bundle IDs, category parents and nested types must be acyclic.
- An explicit value wins over a `default`, including zero, false and empty
  lists. A missing optional composite leaves all of its members unset.
  Set `required: true` to flag missing values. Set `unique: true` on a
  category field to require distinct values across the defining category
  and its descendants, including when the category opts into a bundle.
  A changed definition leaves explicit values untouched. An incompatible
  value needs review and stays out of typed results until corrected or cleared.

## Folders

A folder is only a place in the interface. It never changes a record's fields.
The manifest lists them in `folders`: each has an `id`, a `name`, a `kind`
(`drawings`, `pages`, `categories` or `records`), an optional `parent` folder
and, for `records`, the category in `of`. A document names its folder in
`folder`. Folders go inside folders of the same kind, to any depth.

The panel shows one tree. Its sections are fixed, their order and the folders
are yours. `sections` in the manifest keeps the order as a list of keys:
`section/lore`, `section/drawings`, `section/pages`, `section/model` and
`category/<id>` for quests and skill trees. A section that is not listed stands
beside its usual neighbour.

| Section | Folders | What stands in them |
|---|---|---|
| Data model | `categories` | Categories, relations, data types and bundles |
| Drawings | `drawings` | Sheets with a `drawing` |
| Boards and plans | `pages` | Every other sheet, and plans |
| Quests, skill trees | `records` | Processes and trees, under the name of their category |
| Knowledge base | `categories`, `records` | Categories, and the records of one category |

Deleting a folder moves its content one level up.

## Skill trees and conversations

`progression.look: web` on a tree draws a constellation where any learned
neighbour opens a skill. `progression.places` keeps `id: [x, y]` positions and
`progression.builds` keeps named plans with `points` and ordered `steps`.
A skill may set `progression.size` to `small`, `notable` or `keystone`.

A scenario step may name who says it in `step.speaker`, a local entity
reference. Its `description` is the line. The body is a longer text and is
read when there is no line.

### Values a process counts

`scenario.variables` may begin somewhere and have limits, and a step or an
answer may change them:

```yaml
scenario:
  variables:
    - {key: life, name: Your life, type: integer, value: 10, min: 0, max: 10}
    - {key: score, name: Score, type: integer, value: 0}
```

```yaml
step:
  type: step
  changes:
    - {key: life, op: subtract, by: {value: 3}}
relations:
  - id: to-hit
    # …
    label: Strike
    changes:
      - {key: score, op: add, by: {input: life}}
```

- `op` is `set`, `add`, `subtract` or `multiply`. Values that are not numbers
  only know `set`. `by` is an operand, the same as in a condition.
- A step changes its values once, when it is reached. `input`, `action` and
  `subscenario` do it after they bring their value. An answer does it when it
  is chosen. Changes go in order, each on top of the one before.
- Numbers are exact: `0.1` and `0.2` make `0.3`. A result past `min` or `max`
  stays at the limit, and a whole number is rounded.
- A number without a `value` of its own is a step in the counting: the story can
  tell it, and it does not stand among the values of a run.
- `{Your life}` or `{life}` in a `description` or the body shows the value of that moment.

## Drawings

A sheet with a `drawing` in its header is a map, a plan of a building or a
drawing of an object, in real units. The settings stay in the header:

```yaml
view: {mode: drawing, layout: manual}
drawing:
  of: {project: my-game, id: loc-tavern}  # whose drawing it is, omit it for the world map
  unit: m                                 # mm, cm, m or km
  category: cat-place                     # where new records go
  relation: rel-road                      # what a road between two places becomes
  grid: {step: 0.5, snap: true}
  sheets:
    - {id: f1, name: Ground floor, kind: plan, level: 0, height: 3}
    - {id: a, name: Section A, kind: section, line: [[-1, 4], [13, 4]], depth: 6}
    - {id: front, name: Front, kind: view}
```

`plan` is seen from above. `section`, `facade` and `wall` are built from the
plans along `line` and show what lies to its left. `view` is a blank sheet, for
example the front of a sword. `base: {asset, at, width, opacity}` lays a
picture from the library under a sheet.

The shapes follow the header at once, one JSON object per line, before the
article:

````
```lore-drawing
{"id":"port","type":"place","at":[12,40],"ref":{"project":"my-game","id":"loc-port"}}
{"id":"coast","type":"line","look":"road","points":[[12,40],[46,31,0.2],[80,42]]}
{"id":"hall","type":"room","sheet":"f1","points":[[0,0],[8,0],[8,9],[0,9]],"name":"Hall"}
{"id":"length","type":"dimension","sheet":"front","from":[0,0],"to":[0,62],"field":{"ref":{"project":"my-game","id":"itm-blade"},"path":["blade"]}}
```
````

| Type | Needs | Also takes |
| --- | --- | --- |
| `place`, `door`, `lift` | `at` | `width`, `turn`, for a lift `to: {sheet, at}` |
| `item` | `at`, `size` | `turn`, `count`, `step` for a row |
| `line`, `wall`, `route` | `points`, two or more | `width`, for a route `sheets` with a sheet per point |
| `area`, `room` | `points`, three or more | |
| `dimension` | `from`, `to` | `offset`, `field`: the number of a record it speaks for |
| `text` | `at`, `text` | |

Every shape needs a unique `id` and can have `sheet`, `name`, `look`, `color`,
`ref` to a record, `up` (above the floor) and `high`. Without a `sheet` it is
on every plan. The third number of a point bends the way to the next one: the
height of the arc over half its length, so 1 is a half circle and 0.2 a soft bow. Y grows downwards, heights grow
upwards. On a `view` sheet the ground is at zero and up is minus.

A door or a window lies on a wall and takes its length from `width`, its height
from `high` and its sill from `up`. `look` says what a shape is made of. A
`solid`, `rock` or `column` fills the space from the floor to the ceiling unless
`high` says otherwise. `water`, `lava`, `acid`, `swamp` and `oil` lie below the
floor: `up` is their surface and `high` their depth, half a metre by default.

A plan that has ground on it (`land`, `water`, `forest`, `sand`, `rock`,
`swamp`, `lava` or `ice` areas) and no rooms or walls is drawn as a map. An
area with four straight sides that covers the whole sheet is the ground below
everything and goes on past the edge. Outlines with bends and rivers get a
natural course on the screen only: the file keeps the corners as written.
`river`, `road` and `ferry` (a way over water) are looks of a `line`. Text that
stands on open water is its name.

`link: {from, to, edge}` on a line points at a relation stored in the record
`from`. A drawing holds up to 5000 shapes with up to 500 points each, and a
broken line of the block is reported by its number.

## Ownership and relations

An entity's optional `parent` is a local entity ID. Its `order` can specify
the numeric order among siblings. An owning category's `allowedChildren`
lists permitted category branches. The parent category passes this setting
down unless a child category supplies a new list. An empty list disallows all
children. Omit the setting throughout the chain for unrestricted ownership.
An entity cannot contain itself, directly or indirectly.

A `kind: relation` definition may restrict `source` and `target` to a category
ID, the kind `entity` or `project`, or a list of these. Both are unrestricted
by default. The definition's `attributes` list types the edge's own values.
Each outgoing edge needs a stable `id` distinct at its source, a relation ID
in `type`, a `target` reference and an integer `weight` from 1 through 5.
Cycles are allowed unless the relation definition sets `acyclic: true`.

## Reading typed values

Compile definitions with `compileSchema` from `core/v2/schema.cjs`. Include
the manifest to identify local targets. Pass a category ID to `fields`.
Use `resolve(entity, 'selling_price.amount')` for a nested path,
`'revisions.0.retail.amount'` for a list and map, or an array of segments
for map keys containing dots. Issue paths and indexed lookup paths escape
literal dots as `\.` and backslashes as `\\`. For example,
`revisions.0.new\.list.amount` identifies the same field as
`['revisions', 0, 'new.list', 'amount']`. Pass either form to `resolve`.

The result gives the defining category in
`origin`, an `explicit` flag and one of `valid`, `unset`, `missing_required`
or `needs_review`. Only valid results carry a typed `value`. The host may
pass `{editor: true}` after checking edit permission to inspect incompatible
`raw` data. Pass `{catalog}` to check reference targets during resolution.

`validate(entity, catalog)` reports issues with codes and paths. Pass
`{withSource: true}` as a third argument to distinguish an entity field
(`source: 'attributes'`) from an outgoing edge (`source: 'relations'`).
For example, both can have the path `relations.0.target`. A patch preview
includes this source for value diagnostics.

Supply a scoped catalog with `get(id)` for local documents, `children(id)` for directly
owned entities and `usages(id)` for references to users of a definition,
including direct category members. A catalog can provide `projectId` when
the manifest is omitted. A reference uses `get(id)` only if its project
matches that known local ID. For foreign or unknown project identities,
the host must supply a scoped `getRef({project, id})` to resolve the target.
Without a scoped result, the target stays unresolved. An optional
`unmounted(project)` callback distinguishes a disconnected project from a
missing target. A well-formed reference to an unmounted project reports
`UNRESOLVED_REFERENCE` and has no typed value. It can remain in the project.
Mounting a project requires a scoped resolver and an updated callback.
A missing local typed target or a proposal used as a target blocks validation.

An indexed catalog can supply `uniqueCandidates(categoryId, path, value, type)`
returning references to local branch members. The optional type argument
supports exact decimal comparisons. Otherwise validation checks local
category usages lazily, only for fields declaring uniqueness. Validation
accepts an optional `onValue(field, path, value, origin, explicit)` callback
for indexing resolved category fields and their nested values. The optional
`onReference(ref)` callback receives explicit typed references, including
those inside relation attributes and nested values.

Each compilation, validation or resolution allows up to 131,072 typed
field and item reads, including repeated defaults and uniqueness checks.
This bounds the work of expanding a small hierarchy of named definitions
into many nested values. Compilation stops with `VALUE_LIMIT` when the
budget is exhausted. Validation reports the same issue at the affected
path. Resolution returns `needs_review` and withholds the partial result.
A narrower path reads just the requested subtree and its ancestors.

## Previewing typed changes in the host

Call `await previewPatch(catalog, base, ops, { offset: 0, limit: 50 })` from
`core/v2/patch.cjs`. The last argument is optional. The host accepts only
typed operations and derives every path with `pathFor`.

- `{ op: 'put', doc }` creates or replaces a full document, including its
  Markdown article. Keep its ID and kind stable. To correct an incompatible
  value, supply a valid value or omit its key to clear the override.
- `{ op: 'move', id, category, parent }` moves an entity. Supply a local
  parent ID or `null` to detach it. A category change can touch two paths.
- `{ op: 'remove', id }` removes a document. Resolve incoming references
  in the same patch. For a sheet only, `acknowledgeBrokenShortcuts: true`
  can leave incoming navigation links broken. Validation and later edits
  report an unchanged link ID and destination as `BROKEN_SHORTCUT`. Link IDs
  must be unique within each sheet, including links to other projects.
  Reusing one blocks preview and validation with `DUPLICATE_SHORTCUT`.
  A link without an ID must stay unchanged in its original slot. A new shortcut
  to a missing sheet still blocks a patch.

Operations on the same ID compose in order. Validation uses the final set
of documents. A schema change can make an old explicit value incompatible.
The review identifies its file and field, and the entity file keeps its
exact bytes. When editing the entity itself, preserve unresolved values
and the article unless deliberately changing them. A replacement header
can reformat YAML. A new invalid value blocks the patch even if the same
field already had a review issue.

### Catalog contract

Use one complete, stable, authorized revision for all synchronous reads.
Supply the validation catalog described above and the following information.

- `revision` is the observed string revision. It must cover changes to
  reviewed content and dependencies. Pass it as `base`. A mismatch before
  or after preview produces `STALE_BASE`.
- `definitions()` iterates the manifest, categories, fields, types and
  relations. If the manifest is omitted, supply `projectId`. For an empty
  root, use an empty iterator and put the first manifest in the patch.
- `hash(path)` returns the lowercase hexadecimal SHA-256 of the original
  bytes at the project-relative path, or `null` for absence. Include
  occupied destinations even when the file is unmarked.
- `usages(id)` iterates direct incoming local references in stable order.
  Include category descendants, direct members, bundles, type bindings,
  explicit and default references, parent links, edge types and targets,
  sheet links, saved filters and display expressions. For a saved expression,
  index its owning category or relation ID and include the escaped field
  path on the source ref. For example, a rule on the `swords` category
  yields `{project: 'shop', id: 'sheet-1', field: 'damage.points'}` from
  `usages('swords')`. The host follows dependencies transitively.
- For additional expression formats supply `references(doc)`, yielding
  **target** refs with the same optional `field` path for newly written
  documents. Use the same extraction rules as the reverse index. The
  preview already checks typed definitions, entity values, ownership and
  edges. In saved views and other untyped metadata it recognizes nested
  `{project, id}` and `{category, field}` entries, including sheet
  `links[].to`. Article text does not supply references.

### Opening a disposable index

Choose a private cache directory outside the project, dedicated to its
canonical root and manifest ID. Keep it separate from the writer state.
Call `await buildIndex(root, cacheDir, signal, onProgress)` from
`core/index/worker.cjs`. The signal and progress callback are optional.
The worker holds the project writer lock during verification and checks
the fingerprints of files and directories again before reconciling the
private revision. The callback receives counts during reading, validation
and verification. Return promptly or abort the signal to cancel.

Only a successful build publishes a complete generation. Inspect `complete`
and `diagnostics` before using its `revision`, `docs`, `entities` and `edges`.
The separate `proposalDigest` changes with draft bytes. `unresolved` counts
distinct source and unmounted target pairs. Review counts cover the whole
generation. The `review` sample includes at most 50 issues. The worker uses
SQLite FTS5 where available and indexed term postings otherwise.

Call `openIndex(cacheDir)` from `core/index/store.cjs` in the trusted host.
It returns a catalog with `generation`, `projectId`, `root`, `revision` and
the methods above. Close it with `close()`. Use `header(id)` to skip the
article. Only `get(id)` joins the UTF-8 article chunks of up to 64 KiB.
Definitions and child iterators yield headers. The raw `db` connection
and the catalog can see private fields and proposals. Keep them behind
authorization and return only scoped results.

Use `index.read(catalog => ...)` for a synchronous, consistent group of
queries. It rejects pending writes and changes to the root during the read.
A cancelled or failed build returns `complete: false`. An existing catalog
can still hold the previous complete generation. Require independent
freshness verification before releasing a current answer. After a crash,
recover pending project writes before retrying. SQLite rolls back abandoned
index transactions on reopen. A rebuild sets aside corrupt cache files
with a `.bad-` suffix. Never discard writer state to repair an index.

### Tracking local edits

After opening a complete index, call `track(root, index, onDelta)` from
`core/index/watch.cjs`. Keep one watcher per host catalog. Opening starts
a metadata sweep. Await `watcher.flush()` before the first preview or fresh
answer. While the watcher is pending, degraded or closed, the catalog's
`revision` is null. The previous complete snapshot in `index.generation`
remains available for navigation with a stale indicator. Require
`watcher.complete` and the same revision both before and after a fresh
read. Use `index.read` to guard each synchronous query against writers.

The watcher accepts a relative path via `enqueue(path)` or
`enqueue({path})`. It coalesces hints for 150 ms and starts work within
one second of the first hint. A local successful `commitPatch` enqueues
all touched paths automatically, including both sides of moves. Await
`watcher.flush()` after committing. Concurrent flushes share a worker
and deliver the combined changes after publication.

Every 60 seconds the worker compares file and directory metadata.
Every 15 minutes it checks file bytes. Use `enqueue({metadata: true})`
or `enqueue({overflow: true})` to schedule either sweep. Call
`await watcher.verify()` for an immediate full byte check. An unavailable
system watch also triggers byte verification. Periodic checks and receipt
notifications continue independently. Only changed file bytes are parsed.
The index stores explicit scalar and composite bindings separately so an
inherited definition can refresh diagnostics without reading descendant
Markdown. Rebuild older cache versions with `buildIndex`.

Both methods return a delta with `state` (`ready`, `pending`, `degraded` or
`closed`), `complete`, `revision`, sorted `changedIds`, `removedIds`,
`invalidatedIds`, `diagnostics` and `metrics`. The callback receives
published changes and failures. Keep these unscoped values private to
the host. A failed validation leaves the previous revision intact. Fix
the source and retry verification. Await `watcher.close()` before
`index.close()` to stop observation and cancel any worker.

### Diff and commit boundary

The frozen diff includes `base`, a page-independent `reviewId`, sorted
`touchedPaths`, `expectedHashes` keyed by path and `counts`. The review ID
binds the base, impacted references, diagnostics and old and proposed file
hashes with SHA-256. It conveys no permission to install anything.

- `preview` pages affected refs, including direct edits. `review` pages
  issues with `ref`, `file`, `path` and `code`. Both use the requested
  offset and limit, default 50 and maximum 100. `blocking` always starts
  at the first error and follows the same limit.
- `counts.affected`, `counts.review` and `counts.blocking` cover all pages.
  Review counts distinguish `needsReview`, `missingRequired` and
  `brokenShortcuts`. Use the authorized editor resolver for raw values.
- Keep the original diff in the host. Only that object, with zero blocking
  errors, works with `changesFor(diff)`. It returns fresh copies of
  `{path, expectedHash, hash, bytes}`. A new path expects `null`, a removal
  has both `hash` and `bytes` set to `null`. Other bytes are Buffers.
  Never send these records to a client.

Before installing an explicitly approved change, verify the reviewed ID
and base against a fresh preview under the root writer lock. Check every
current file against its expected hash, including expected absence, and
recheck the proposed bytes against their hash. Stop on conflict. Only the
transaction writer may journal and install files. Preview performs no I/O
of its own.

## Publishing and recovering a folder

Keep the write API in the authorized host. Call `await recover(root)` from
`core/v2/recovery.cjs` before opening a folder. Wait for the writer lock to
clear before reading a generation. Readers and indexers must treat any
`.lore-write.lock` at the project root as a barrier, including after a
failed save. Check again before exposing a generation and discard the
read if a write intervened. A live writer or an unfamiliar lock returns
`'conflict'`. Leave the lock alone.

### Runtime compatibility

The writer loads the built-in `node:sqlite` module on first access to
private state. Node.js 22.18 emits an experimental SQLite warning on
standard error at that point. This warning is expected on that runtime.

### Connecting the catalog

`core/v2/commit.cjs` provides three host operations.

- `revisionFor(entries)` consumes a synchronous iterable of unique
  `[path, hash]` pairs for published v2 documents, including the manifest.
  Use project-relative paths with forward slashes and the lowercase SHA-256
  of each file's exact bytes. Omit unmarked files. Absent paths with
  `null` hashes and rows in `proposals/` contribute zero. Track draft
  changes separately. The empty revision is `revisionFor([])`.
- `await reconcile(root, verify)` takes the writer lock and calls the
  trusted host's `await verify(canonicalRoot)`. Verify the source against
  the index, including new and deleted paths, then return the current
  revision. The writer records and returns that revision. Run this on
  initial indexing of an existing folder, after a manual change or restore
  and on rebuilding a deleted index. An empty folder can start directly
  with a patch that creates the manifest. Never pass a client's proposed
  base to reconciliation.
- `await commitPatch(root, diff)` requires the original successful review
  and a separate human decision. The host retains the catalog and a copy
  of the typed operations for revalidation. The writer checks the current
  manifest, recorded generation, live catalog revision, review ID and
  touched bytes under the lock. A stale base conflicts even when another
  commit touched different files. The result is
  `{revision, changedIds, removedIds}`. IDs are sorted. A move lists the
  entity once in `changedIds`. Flush the active watcher before the next review.

For an incremental index, compute each row's contribution as the unsigned
big-endian integer SHA-256 of the UTF-8 bytes of
`JSON.stringify([path, hash])`. Add contributions modulo 2²⁵⁶ and encode
the result as 64 lowercase hexadecimal digits. Subtract old rows and add
new ones. Iteration order, host state and timestamps have no effect. This
fingerprint is a change detector and conveys no authority.

The host must invalidate `catalog.revision` when its source observations
become stale and finish reconciliation before accepting another review.
The writer reads the manifest and touched documents only. It cannot detect
an unrelated manual edit that the host has yet to observe. Re-verify the
source after missing watch events. Never silently rebase an old diff.

### Crash protocol and private data

Keep one private state directory for all hosts using a root. It defaults to
`~/.lore/state`. Set `LORE_STATE_DIR` to override it outside the project.
The directory `writers/<sha256(canonicalRoot)>/` holds
`transactions.sqlite` with the generation, project ID, active journal
and transaction receipts. Keep this database when removing query indexes.
The project contains the temporary `.lore-write.lock` and hidden sibling
files only while a write or its recovery is pending.

After moving a project, you can use `init` or `import-v1` at its old
path. Creation requires an empty folder and a fresh project ID. The writer
checks the destination again under lock before replacing the old generation.
Resolve any interrupted save at its original path before reusing it.

1. The writer acquires the exclusive lock, assigns a transaction ID and
   persists the previous and proposed hashes. It flushes the sibling
   files and records their identities before installation. During that
   transaction, the private journal keeps a copy of each distinct proposed
   document. This protects the proposal if a manual edit changes the file
   and its staging link together.
2. It renames originals aside, verifies the captured bytes and installs
   staged files with exclusive hard links. A competing destination cannot
   be overwritten. Use a local filesystem with hard links. Outside readers
   may see intermediate paths until the lock clears.
3. After verification the writer publishes the generation and receipt
   together in one durable transaction. The host can look up the receipt
   with `await receiptFor(root, transactionId)` from `recovery.cjs`.
   A missing receipt returns `null`.
   For a session write, the host authorizes installation and checks the
   live grant again after verifying the installed bytes. The final
   positive authorization sent to the worker under the writer lock is
   the point after which revocation can no longer cancel publication.
   Before this decision a revoked save rolls back. After it the worker
   can finish the transaction, but a revoked client receives no receipt.
   Reopening reads the durable state. A principal change requires a new
   session. Grant providers must surface changes or advance their epoch
   if permissions change and return between observations.
4. On restart, `recover` checks owner liveness and the journal. It rolls
   back a recognized incomplete write or finishes cleanup for an existing
   receipt. Successful recovery returns `'recovered'`. A further call
   returns `'clean'`. Successful settlement clears the staged copies and
   the active journal together. Receipts remain available.
5. On unfamiliar bytes, recovery returns `'conflict'` and preserves the
   journal and root lock. The private database records that this transaction
   has suspended writing. After repair, recovery can resume even while the
   original application remains open. Only successful settlement removes
   the lock. Inspect the guide at `await recoveryPath(root)` from
   `recovery.cjs`. It lists the affected files and private quarantine
   copies when safe to read. A copy marked `(proposed)` contains the
   reviewed bytes from the interrupted save. Back up the folder and private state, preserve
   manual changes separately, and restore recognized versions before retrying
   recovery. Reapply any manual edits through a fresh review.

A crash can leave an incomplete writer lock before a journal exists. If
the host cannot verify the owner, it keeps the lock and returns `conflict`.
It leaves the private recovery guide in place or creates one with backup
instructions. Check for active writers on every host before making a copy.
Do not remove an unknown lock. Verify a complete project in a separate
folder before resuming work.
