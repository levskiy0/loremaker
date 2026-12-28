# LORE · project knowledge, planning and operations

Revised design · 2026-12-29 · source tree `8232fe3` · planning only

**Product promise.** Describe something once. A person can follow its relationships, compare a proposed change to the current design and see what needs attention. An agent can retrieve the same evidence, explain the effect of a change and suggest a patch. A small project can use this completely offline.

## How to use this design

**First acceptance story.** Open a blank folder. Define Weapons and its Swords child, give one sword an explicit damage value, and show the same sword on two linked sheets. Edit its article once. A permitted agent can cite the new value and propose a task. An author can review it without changing the facts. No model, external service or game configuration is necessary.

The milestones below are checkpoints. The first working editor is 04. The first end-to-end planning experience includes 05 and 06. Templates, scenario execution and progression in 07 can ship independently of connected dashboards in 08. Run applicable 09 checks at each checkpoint. The offline model comparison in 03 is an optional experiment. The budgets are targets to verify, not measurements of v2. See the [review and acceptance map](../reviews/2026-12-29-plan-review.md) for reasons, trade-offs and remaining risks.

| Plan | Requires | Result a user or reviewer can verify |
|---|---|---|
| [00 · baseline](../plans/2026-12-29-00-baseline.md) | Existing checkout | A reproducible baseline and generated small, large and hub-shaped projects. |
| [10 · live editor](../plans/2026-12-29-10-interactive-kit.md) | 00, before 01 | Stable hover, real UI kit in live editing, interactive examples and initial visual and mutation tests. |
| [01 · markdown](../plans/2026-12-29-01-markdown.md) | 00 | An empty v2 folder, typed Markdown, safe v1 import and recoverable edits. |
| [02 · working-set](../plans/2026-12-29-02-working-set.md) | 01 | A warm open, filtered page or bounded traversal with a small working set. |
| [03 · local-search](../plans/2026-12-29-03-local-search.md) | 02 | Local search and cited context without a model, plus an optional offline comparison. |
| [04 · react-studio](../plans/2026-12-29-04-react-studio.md) | 02, 03 lexical path | One English editor and UI kit in Electron and local browser preview. |
| [05 · linked-views](../plans/2026-12-29-05-linked-views.md) | 04 | Linked sheets, shared entities, row anchors, asset collections and live project links. |
| [06 · agent-planning](../plans/2026-12-29-06-agent-planning.md) | 03, 04, 05 | A support agent can answer from permitted sources and a planner can propose a reviewed change. |
| [07 · domain-views](../plans/2026-12-29-07-domain-views.md) | 05, 06 | One scenario runner, optional progression and reusable templates for technical and creative work. |
| [08 · operations](../plans/2026-12-29-08-operations.md) | 05, 06. Bridge also needs 07 | A dashboard with external jobs, freshness, actions and approvals. No local scheduler. |
| [09 · qualification](../plans/2026-12-29-09-qualification.md) | Run per applicable surface, full run after 07 and 08 | Repeatable correctness, load, degraded mode and distribution gates. |

## Decisions and options

- **Optional control center.** External systems run agents and schedules. LORE reads state and issues supported commands through a connector. An in-process orchestrator is a later provider choice, outside this delivery.
- **Visual type builder.** Code extensions could later implement the same type and display contracts. A project file cannot execute scripts or import components.
- **Recommended** modular design. A rigid editor per domain duplicates identity and permissions. A completely untyped canvas makes column constraints and agent validation unreliable. Use shared identities, typed fields and links, composable templates and a finite renderer registry. Start with opt-in modules, keep project creation neutral.
- **Agreed scope.** Project links resolve the current saved target. Users choose how a node and its children appear on each sheet. Scenario execution and progression are independent project capabilities. A game, a support playbook and staff training can share them.
- **Engineering proposals.** Use React and TypeScript, local SQLite indexes and no default neural model. Named bundles are optional. Start with category-local definitions and inheritance. Do not assume a remote service, an agent account or permission to publish.
- A workspace maps independent project IDs to locally chosen roots. A project may appear in more than one workspace. It never learns another project's absolute path from Markdown. Read and propose grants are separate. Linking a project grants neither. Treat an offline target as unresolved, do not silently remove a link.

## Global constraints

- Keep Node.js >=22.18.0, Electron 45.8.2 and the existing seven read tools compatible with v1 projects.
- Use English for repository text and UI. Preserve user-authored Unicode content and stable IDs.
- Authoritative knowledge lives in Markdown. Keep indexes, secrets, local grants and event history outside the project.
- Allow empty projects. Agents may propose edits. Only an explicit human decision can publish a proposal or dispatch an external command.
- Limit each interactive page to 50 records by default and 100 at most. Limit each graph window to 200 nodes and 400 edges.
- No inference model, external service or full project snapshot is required to open a v2 local project.
- Use live cross-project references. Sheets share entities by stable ID. A navigation link has no execution or access rights.
- Keep schema definitions on categories. Changing an inherited definition never rewrites entity values.
- Use shared renderers, scenarios and optional progression. Keep industry-specific behavior in declarative templates.

## Starting point and cost model

| Existing path | What happens now | Required change for v2 |
|---|---|---|
| [Folder codec](../../../prototype/lore.js) and [disk host](../../../core/project.cjs) | One map for all files. The validator caps the model at 1,500 objects and 8,000 links. The reader also caps the number of documents and characters. | Retain these defenses on the legacy path. Read and validate v2 documents individually with bounded readers and explicit scan budgets. |
| [Editor](../../../prototype/editor.js) | `change` clones, packs, unpacks and boots the project again. | Field drafts and per-file commits with reverse dependency invalidation. |
| [Graph](../../../prototype/preview.js) | Creates elements for all objects, repeatedly filters links, then paints a neighborhood. | Query the neighborhood before allocating visual objects. |
| [Desktop](../../../desktop/main.cjs), [preview](../../../core/preview.cjs) and [browser host](../../../prototype/host.js) | Snapshots include all Markdown. A timer invalidates the view every 15 s. | Small manifest, scoped commands, paged queries, revision notifications. |
| [MCP](../../../mcp/server.cjs) | Each call awaits `readProject(root)`. | Long-lived scoped session with the same query contract as the UI. |

Read-only observation on the development machine, arm64, Node v26.14.0, warm filesystem. Three warmups and 30 serial trials per example. Median is sample 15 and p95 is sample 29 after sorting. Times are milliseconds. The edit column isolates `Lore.unpack(Lore.pack(structuredClone(model)))`, excluding rendering and writes. This is a small example baseline only.

| Example | Files / objects / links | UTF-8 JSON snapshot bytes | readProject p50 / p95 | Edit work p50 / p95 |
|---|---:|---:|---:|---:|
| approval | 10 / 6 / 6 | 4,770 | 1.07 / 1.26 | 0.18 / 0.25 |
| sea-of-glass | 88 / 72 / 255 | 38,044 | 7.94 / 8.42 | 1.95 / 2.19 |

## S1 · Model, durable files and compatibility

**Keep six concerns separate.** A category sets the schema. An entity answers which specific thing. Containment says where it belongs. A named relation says what it does or depends on. A sheet gives a selection a name and keeps its display settings. A cohort selects members for a purpose. Inheritance follows category ancestry only.

| Concept | Scope and ownership | Example |
|---|---|---|
| Data type | Value stored inline. It may contain smaller values and references, with no independent node identity. | Money with decimal amount and currency |
| Category | A reusable entity type with exactly one optional parent category. One leaf assignment per entity. | Table, Column, Server, Character |
| Attribute | Named field definition, optional default and constraints, local to the category branch. | Column.nullable |
| Entity | One stable ID and an optional local owner entity. Parents may restrict allowed child categories and order child rows. | The user_id column of orders |
| Relation | One record at its source with its own ID, type, target, weight and optional typed attributes. Inverses are queries. | Foreign key, runs on, triggers, owns, requires |
| Cohort | Explicit members or a saved predicate intersected with grants. Overlap is valid. | EU production database servers owned by Team A |
| Sheet | Named canvas within a project. The same entity may appear on many sheets. | Architecture, Data model, Support |
| Presentation | A display rule for a category or placement on one sheet. | user_id as a table row or a circle in impact analysis |
| Sheet link | A navigational reference to another sheet, optionally focused on an entity. | Jump from the service to its storage diagram |
| Scenario | A reusable flow definition composed of typed steps and transitions. | Return request or quest |
| Progression | Optional requirements and rank definitions, with state per subject. | First-aid certification or a character skill |

**Identity and paths.** A `Ref` is `{project:string, id:string}`. Use one namespace for v2 document IDs in a project. New IDs are immutable, path-safe, lowercase prefixed UUIDs, e.g. `ent-<uuid>`. Short examples are valid fixture IDs. Renaming a label, reordering rows or switching a view never changes an ID. A reference to a project uses its own manifest ID. The project may link to another project and entities may link to either kind. The sample table template models a column as an independently addressable entity. The data type of a column in the modeled database is a field such as `sqlType`. It has no effect on Markdown parsing.

```text
project.md                         v2 manifest, project links, enabled modules
types/<id>.md                      composite and enum definitions
fields/<id>.md                     named field or bundle, explicit opt-in
categories/<id>/category.md        category, parent category, allowed children, fields
categories/<id>/objects/<id>.md    values, parent entity, order, outgoing edges, wiki body
relations/<id>.md                  source and target constraints, inverse and edge attributes
cohorts/<id>.md                    selection or predicate tree
sheets/<id>.md                     links, view mode, selection, display rules, layout and widgets
assets/<collection-id>/collection.md  local collection labels, asset IDs and relative paths
templates/<id>.md                  declarative definitions and parameters
plans/<id>.md                      authored plan, dependencies, owner, status and targets
proposals/<id>.md                  reviewable patch and evidence, excluded from published views
assets/<collection-id>/<asset-id>.<ext>  local image bytes
```

Read UTF-8, allow BOM and CRLF. Parse only explicitly marked v2 documents in known locations using safe YAML front matter. Preserve the Markdown body including fenced code, content language and intentional whitespace. Reject duplicate keys, custom tags, aliases, cycles, unsafe object keys, identity/path mismatches and unknown major versions. Restrict a v2 document to 2 MiB and front matter to 128 KiB, with at most 16 nested value levels. Unmarked notes stay untouched. Asset references cannot escape their root. Never deserialize HTML, functions, instructions from articles or executable template expressions.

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

**Types.** Use primitive text, Markdown, integer, number, decimal string, boolean, URL, date and datetime with explicit offset. Enum options have stable keys. Reference selects a target category. List preserves order, map has string keys, composite nests typed fields. Validate decimals without binary rounding. Support required, min, max, precision, unit, default, reference target and uniqueness within the defining branch. A value resolves explicit then default then missing. Preserve zero, false and an explicit empty list. Missing subfields of a missing optional composite stay missing. Use local keys unique across the resolved category chain and any opted-in bundles. Fail on collisions with both source paths. Allow unrelated branches to reuse a key. Keep display name separate from field key. Resolve a field's origin and each nested value's path for citations.

**Authoring example.** Define `type-money` with `amount:decimal(2)` and `currency:enum(USD,EUR,GBP)`. Bind it twice as `purchase_price` and `selling_price`. Store `{amount: "1299.00", currency: USD}` only on the object. Set the editor to inline and display to `{amount} {currency}`. An edit changes the owning definition once. The field key stays stable when its label changes. Calculate the impact on derived indexes, filters and expressions without rewriting dependent Markdown. Prevent removal of referenced definitions until their uses are resolved.

**Inheritance and exceptions.** Give Weapons a numeric `damage` with default 10. Swords inherits it. An ordinary sword stores no `damage` key. Excalibur stores only `damage: 150`. Changing the default to 20 updates the ordinary sword, while Excalibur still resolves to 150. Changing the field to a composite with a compatible new default updates the definition once. The explicit 150 stays untouched and is marked `Needs review` with its file, field and raw value. An incompatible explicit value never falls through to the new default. A missing required value has its own diagnostic. A missing optional value remains unset.

Only definition edits may introduce these review states. Validate the definition itself, including defaults and cycles, before publishing. Index review issues separately from invalid documents. Allow other fields to be edited, keep unresolved raw data intact, and block new invalid explicit values. Hide unresolved values from filters, support answers and computations that require a typed value. Conditions return unknown. Repair one value by assigning a compatible value or explicitly clearing the override, with a fresh preview. No automatic conversion, bulk rewrite, schema history or user-written conversion script is required.

**Legacy compatibility.** Preserve v1 open, preview, standalone file mode and seven tools. Explicit `Import as copy` creates a new directory, records a deterministic old-ID map and unsupported field diagnostics, never modifies the input. Transfer game conditions and free-form notes without evaluating them. Keep an English legacy reader, including input adapters for historical localized metadata. The shipped examples, error messages, UI, docs and tests should read in English. Older visual drafts containing baked-in labels should be archived in history or replaced with English equivalents. A project owner's text never gets auto-translated.

**Change boundary.** Only the host derives paths. Validate and stage a typed patch against an observed revision, compare touched bytes under a per-root writer lock, journal previous and proposed hashes, then install and publish. Each file rename is atomic on its own. LORE readers wait for a stable generation. Other filesystem clients can see intermediate files. On restart, finish or roll back only recognized journal states. Quarantine conflicting bytes with paths and recovery instructions. Preserve prior saves, unrelated files and unsaved drafts. Do not auto-delete a live lock. The editor saves explicitly. Proposal files may travel with the project. Their content remains a draft until a human reviews and publishes the change. Detect conflicts, never silently rebase.

### Example of a shared field

```yaml
lore: 2
kind: category
id: weapons
name: Weapons
attributes:
  - {key: damage, name: Damage, type: integer, default: 10}
```

The child category stores `parent: weapons`. An entity in Swords stores `category: swords` plus only its explicit attributes. Its optional `parent` is the owning entity, independent of the category. Changing the sheet that displays the weapon cannot change either parent.

### What moves with a project

| Boundary | Contents | If missing on a new machine |
|---|---|---|
| Project folder | Markdown with YAML front matter, assets, wiki text, types, edges, layouts, cohorts, dashboards, plans and pending proposals | Restore these files from backup or Git. They are the source of truth. |
| Local disposable cache | SQLite query and full-text indexes, vectors, thumbnails | Rebuild from permitted Markdown. A plain text reader can always open the source. |
| Private host state | Root mapping, secrets, grants, connector cursor, command ledger, recovery journal | Reconnect explicitly. Never infer authorization from a project file or replay a command from a clone. |

A proposal is created through the explicit propose permission. Compute its base against published content only, excluding the proposals directory. Use a separate proposal digest. Portable proposal documents contain no credentials, raw external events or grants. An imported proposal is untrusted and requires a new preview. Approval writes the authored changes and a review outcome through the same journal. Readers that bypass LORE and have filesystem access can see all files including drafts. Grant a support agent only the scoped interface, never unrestricted folder access.

## S2 · Interactive read path and budgets

```text
Markdown files  ->  host index worker  ->  disposable SQLite database
                            |                    |
                      revision feed       scoped query pages
                            |                    |
                 Electron IPC / loopback API / stdio MCP
                         |                  |
                     React views         agent context
```

A session owns root access. Use a background Node worker for SQLite and parsing, a Web Worker for layout and an optional separate model process. Each process opens its own connections to one versioned local SQLite database per root, outside the repository. Coordinate publishers with one leased index-writer lock per root. Other processes query the latest complete read snapshot and subscribe or check generation metadata. A stale lease requires a dead owner check and recovery. Keep file commits distinct from index publication. Namespace local state by canonical root and project ID. Unrelated clones with the same ID need explicit resolution before a workspace can include both.

**Opening a folder.** Read project.md, index header, active sheet header and the first page of visible summaries. No eager tree build, image decode for hidden nodes or all-body transfer to renderer. On first import stream a directory iterator, batch 128 records, allow four document reads at once, resolve forward references in a second indexed pass and publish a complete generation transactionally. Display count, progress, cancel and retry during a build. A partial build cannot answer as complete. On warm open allow last verified pages marked `Checking for changes` while the worker reconciles the manifest. A stale index can help a human navigate. A support tool requiring fresh data returns `INDEX_PENDING` until verification. Validate the cited source revision when releasing a response. Never require a full scan per query.

**Index layout.** SQLite tables for documents, path and content hash, entity headers, category ancestry, parent/order, typed scalar facets, tags, outgoing and incoming edges, definition usages, authored plans and searchable chunks. Composite indexes start with project, then scope-specific keys such as category or source plus stable order and ID. Resolve saved filters to parameterized predicates with keyset paging. Cap work for empty or broad queries and report truncation. Mark watch deltas for create, update, move and delete. Coalesce 150 ms and flush within 1 s even under a burst. Reparse changed bytes only, rebuild affected derived rows, refresh visible IDs. Detect overflow and missed events via periodic metadata reconciliation, occasional background content verification and an explicit full verification. Errors keep the previous complete revision visible with a diagnostic. Derived indexes can be deleted and rebuilt. Durable approvals and command history cannot.

**Memory policy.** A 32 MiB SQLite page cache per active project, at most two actively cached roots per process. Limit decoded document and query payload LRU to 32 MiB total per process plus 16 MiB of renderer thumbnails. Count owned bytes, release after eviction, close idle root connections after 60 s. Load large bodies as individually paged sections. Use 64 KiB maximum chunks with UTF-8 boundaries for a full article reader. Editing one document may materialize its full validated 2 MiB body. Keep at most eight unsaved edits resident, then ask to save or persist a local draft. Never evict a dirty edit silently. Cancel superseded requests. Bound cross-process buffers and invalidate by path, revision and grants. Capacity is measured with process memory as well as cache accounting.

**Graph cost.** Fetch a breadth-first window to depth 1–3, default 2. Limit to 200 nodes including focus and 400 edges, 4,000 candidate edge visits per request. Page a high-degree adjacency by descending weight then edge ID. Keep a resumable cursor and a visible reason when cut short. Include links among returned neighbors within the remaining budget. Graph UI can prefer heavier links. Impact analysis must consider light links and separately report incomplete coverage. Use precomputed category totals where authorized. Totals for a filtered subset must come from the permitted rows. Dynamic cohorts can return a pending count. No simulation of unseen nodes.

**Deterministic workloads.** Use seed 42, a fixed UTC clock and stable IDs. M = 10,000 entities and 50,000 edges across 30 categories. L = 100,000 and 500,000 across 100. Make 10% of nodes share a single hub as an incoming or outgoing endpoint while keeping exactly five outgoing edges per entity. Each body is 1,024 UTF-8 bytes, with a 64 KiB long-body variant for every 1,000th item. Include a high-degree database table with 5,000 owned column entities for M and L (500 for S), identical labels in different projects, non-Latin names, punctuated SKUs, rare terms and cycles. Stress L is a release workload. S = 1,000 and 5,000 for PRs. New code must not route through v1 caps.

| Proposed gate | Target | Measurement |
|---|---|---|
| Warm open | M ≤ 1.5 s, L ≤ 2.5 s p95 | Existing index, new session to selectable first viewport, up to eight source Markdown reads before first paint. Keep background reconcile outside this counter. |
| Cold index | M ≤ 30 s, L ≤ 300 s | Empty index to fully verified, progress within 1 s, cancel acknowledged within 1 s. |
| Exact ID / first 20 lexical results | L p95 ≤ 30 / 120 ms | Local client round trip over an already verified generation, model off. |
| Local graph / filtered table | L p95 ≤ 150 / 120 ms | Query to page available at client. Initial graph page ≤ 256 KiB. |
| MCP support lookup | L p95 ≤ 300 ms | Real stdio client to ≤ 8 cited sources in lexical mode, excluding model generation. |
| Single body edit | L p95 ≤ 500 ms | Save to observable new revision, exactly one body reparse, no unrelated Markdown reads on query. |
| Interaction | p95 frame interval ≤ 25 ms | 10 s drag and zoom at 200 nodes / 400 edges, no main-thread task over 100 ms during interaction. |
| Memory with models off | ≤ 256 MiB host + worker RSS, ≤ 192 MiB additional renderer RSS | Warm one-root session, renderer delta from empty shell. After 1,000 navigations, retained growth ≤ 32 MiB vs settled step 100. |
| Filtered access | Zero unauthorized hits, counts, citations or stale approvals | Include cold, warm cache, back, export, cohort, graph and optional model paths. |

Run on a documented arm64 laptop, 16 GiB or more, SSD, AC power, 1440×900, one pinned Node and packaged Electron build. Record CPU, OS, browser build, storage, dependency versions and fixture hash. Compare only like-for-like runs. Use 5 warmups and 100 samples for interactive queries, 20 independent warm sessions for opening, worst of three cold builds, nearest-rank p95. Compare single-client with four simultaneous readers plus one writer. Report error count and p99 alongside p95. Never discard failed requests from the gate. Performance budgets are engineering proposals to calibrate with the first repeatable run. No hardware performance claim has been validated for v2.

## S3 · Local search and agent context

1. **Always on**. Direct ID, exact SKU, qualified field path, normalized title, aliases, tag and prefix matches. Store both original punctuation-preserving tokens and split forms for dots, underscores, camel case and hyphens. NFC and case-fold search keys, preserve originals. Provide local full text search over headings, bodies and allowed attributes using [SQLite FTS5 with unicode61](https://www.sqlite.org/fts5.html#unicode61_tokenizer) and BM25. Quote raw text, bound terms, never interpret it as a query program. Keep exact matches first. Handle empty search as scoped browse. Test mixed English, Russian and technical names. No stemming quality assumptions.
2. **Context budget**. Separate text tokenization for retrieval, the embedding model's input tokenizer, and the receiving agent's token budget. Count the final rendered evidence including paths and metadata with the receiver's tokenizer when known. Default cap 2,048 tokens and eight citations. If unknown, return a labelled byte estimate with a 6 KiB cap and `exact:false`. Never claim an exact token ceiling without a matching tokenizer. Skip whole low-ranked passages first. Preserve factual values, provenance and qualifiers. Use identifiers, source path, section, attribute origin, revision, effective dates and completeness. Return `insufficient_evidence` or `conflict` rather than an invented policy.
3. **Opt-in experiment**. Compare lexical only with local [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) and [EmbeddingGemma](https://huggingface.co/google/embeddinggemma-300m). E5 uses 384-dimensional embeddings and query/passage prefixes. Use the selected artifact's own tokenizer and documented prompts. Test E5 first as the lighter candidate by parameter count. Actual memory, speed and relevance decide. No bundled weights, automatic downloads or remote embedding requests. The user supplies a compatible local model directory. If unavailable, remain fully lexical.
4. **Bounded inference**. Split by heading and paragraph, ≤ 384 model tokens per input including prompt, overlap ≤ 32. Cache by chunk hash, model revision, tokenizer, dimensions and prompt version. Re-embed only changed, permitted chunks. Pause background work during interactive requests. Initial experiment reranks at most 100 already scoped lexical/alias/graph candidates plus curated synonyms using cached vectors and reciprocal rank fusion with constant 60. This cannot find a result absent from the candidate set. Track candidate recall separately. Defer a separate vector index until a measured recall gap justifies it. Do not embed live inboxes, secrets or private fields by default.
5. **Decision gate**. Fixed 120 labeled queries, 30 IDs/SKUs, 30 EN knowledge, 30 RU or mixed-language paraphrases, 30 forbidden, obsolete or unanswerable. Keep a separate development set. Exact top-1 must stay 30/30. Require zero incorrect disclosures and ≥ 5 percentage points improvement in Recall@5 on the 60 answerable text queries, p95 ≤ 750 ms warm and ≤ 512 MiB extra RSS in the model process before recommending an optional profile. Log cold load and disk size separately. A lexical-only release is valid.

## S4 · Authoring and UI kit

Ship a single English React + TypeScript renderer through the existing isolated Electron preload and authenticated local preview. Keep the direct-file v1 editor reachable for existing projects. New projects have only project.md. The first-run actions are `Create category`, `Open project` where the host allows it and `Start from template` when templates ship. Retain explicit folder selection and last-project reopening. CLI preview remains confined to one selected root unless explicitly launched with a workspace grant. Do not change a browser session's root through page content.

| Surface | First interaction | What persists |
|---|---|---|
| Explorer | Open a project, expand a category lazily, select or drag a result into a view | Local expansion and camera, shared sheet on explicit save |
| Schema → Data types | New type → Fields / Appearance / Validation / Usages. Drag or keyboard reorder. Open field settings, preview with test data and save | One definition with stable keys and optional display layout |
| Schema → Categories | Choose parent, allow child entity types, define local attributes, attach bundles, create type inline, inspect inherited fields | Type, default renderer hint, local fields and compatible relation rules |
| Entity drawer | Create, edit typed values, copy stable link, add tag, select targets, set edge properties and weight. Open full article | One entity, outgoing links once, explicit save and pending indicator |
| Wiki and table | Tree, breadcrumbs, backlink navigation, source toggle, filtered grid with visible columns, keyboard edit | Body or value changes on the same entity IDs |
| Graph | Select, inspect, drag, zoom, focus, back, search, save selection as a cohort, reveal weak links | Saved projection settings, no cloned entities |
| Review | Inspect impacted files, graph diff and old versus proposed values. Accept, reject or keep draft | Host transaction with revision check and review history |

The **product UI kit** is required. A library of components belonging to the user's own design system is an optional project template. Share theme tokens, type scale, spacing, focus outlines, interaction states and icons. Default dark workspace with compact navigation, graph-first center and dismissible right inspector. Use shadcn-style components over accessible Radix primitives, Lucide icons and a local Storybook catalog. Cover dialogs, drawers, comboboxes, nested menus, tooltips, searchable multiselect, color picker, switches, number/date controls, field errors, tree, data grid, edge editor, graph legend, toast, skeleton, offline, stale, forbidden and empty states. Keyboard parity for dragging, focus restoration on Escape, reduced motion, no reliance on color alone. Test 390, 1024 and 1440 px widths. At narrow widths show one overlay at a time. Keep the graph reachable without a pointer through a synchronized list.

## S5 · Linked sheets, images and visual rules

### What a sheet owns

A project may hold any number of named sheets. The first graph works without a saved sheet. `Save as sheet` stores a selection, filters, mode, layout and presentation rules. `New sheet` starts blank. Add an existing entity by search, choose a saved cohort or create an entity in its category and place it here. Duplicate a sheet with fresh placement and link IDs while retaining entity refs. Show all permitted sheets containing a selected object. A sheet name can change. Links use its ID.

```markdown
---
lore: 2
kind: sheet
id: architecture
name: Architecture
view:
  mode: graph
  layout: force
  rules:
    - {category: service, renderer: icon}
placements:
  - id: checkout
    ref: {project: shop, id: svc-checkout}
    x: 320
    y: 110
    asset: {collection: tech, id: docker}
links:
  - id: open-orders
    fromPlacement: checkout
    label: Inspect orders
    to: {project: shop, id: data-model}
    focus: {project: shop, id: tbl-orders}
---
Service ownership and direct dependencies.
```

A second sheet named `Data model` uses `mode: graph`, `layout: manual` and `{category: table, renderer: table, children: rows}`. A link may also originate in the sheet toolbar. The destination can be in another attached project. A focus is optional. A missing focus opens the permitted sheet with a warning and a relink action. An inaccessible destination reveals no cached content. If a permitted focus is hidden by the destination filter, offer `Reveal once` without changing its saved filter.

| User action | Persisted effect |
|---|---|
| Open a tab, zoom, navigate back | Local history stores sheet, focus, camera and scroll. Restore only after checking grants. |
| Link sheets A → B → A | Legal. Resolve one hop per deliberate click. Index incoming links without recursively loading targets. |
| Connect two entities | One named relation at the source. Other sheets may project it. |
| Connect a sheet or choose a placement shortcut | Navigation only. Keep sheet links out of relationship counts, dependency analysis and execution. |
| Follow a scenario step | Only an explicit run uses its transition rules. Looking at another sheet never advances a run. |
| Remove placement or delete a sheet | Preview incoming shortcuts. Require confirmation and report broken links. Keep entities, their children, other sheets and project links intact. |

Use the sheet list as a graph of sheets when navigating a large project. Show direct incoming and outgoing links with target names after authorization. Page the sheet directory and backlinks. Keep just the active scene mounted and retain up to 50 history entries of IDs and camera metadata. Stop inactive layout workers and release thumbnails. Derived cohort members get deterministic placement IDs. Save an explicit placement before attaching a shortcut. Resolve related links against the latest saved target only. Keep camera history and presentation choices per sheet. Shared placements are sparse, with large sets selected by predicates rather than enumerated in front matter. A selection is independent from the data graph's `parent` field and category ancestry.

### Reusable image collections

The asset picker offers searchable collections, tags, previews and uploads. Ship first-party generic glyphs and support local collections such as Technologies, Characters, Items and Locations. A Docker image is a user-supplied asset assigned to an ordinary node. The same picker can set a character portrait. Resolve the image in order of placement override, entity, nearest category with an image, then generic glyph. Changing a display override affects that placement only. The project stores one copy per asset and references it by collection and ID. No machine-specific paths.

Accept local PNG, WebP, JPEG and SVG. Verify actual media type, cap bytes at 8 MiB and decoded dimensions at 4096 × 4096. Render SVG through an isolated rasterizer with scripts and external resources disabled. Reject active or malformed content. Preserve originals inside the selected collection. Generate disposable thumbnails off the UI thread. Fetch visible thumbnails only, release object URLs on eviction and show the generic glyph with a repair action for missing images. Prevent deletion of referenced images until usages are resolved.

### How nodes appear

Store appearance as declarative rules. Precedence is occurrence override, view rule, category default, then generic circle. A placement ID is unique within a sheet. All occurrences resolve one `Ref`. The inspector says where each setting came from. Resetting a layout or hiding a row changes that view only. Preserve a layout per view. Disable an incompatible renderer with an explanation. Use a safe circle and list fallback if a referenced renderer is missing. Avoid user-authored executable layout code.

| View or renderer | What it shows | Zoom, drill-down and anchors |
|---|---|---|
| Force graph · circle, avatar or glyph | People, books, items, abilities or any object | Distant nodes become dots. Close nodes show name and selected labels. Straight weighted edges. Drag influences visible neighbors. |
| Overview · cluster | Projects, category counts or a grouped cohort | One edge per pair with distinct relation count. Expand in place or open the internal graph. |
| Structure · frame | Database, schema, subnet, server rack, chapter | Collapsed boundary shows counts. Expand to paged children or enter the frame. |
| ER diagram · table with rows | Table name, key indicators, column type, nullable flag | Each visible column has a stable row anchor. A folded table aggregates outgoing links at its header. |
| Architecture · service card | Endpoint, service, queue, external dependency | Named input/output ports. Collapse a service to aggregate routes. Expand to its endpoints. |
| Topology · host and containers | Region, environment, VM, process, port and protocol | Group independently of category. Show authorized health and freshness signals. |
| Flow · step, decision, start and end | Business processes, pipelines, quest stages | Straight arrows, outcome labels, lanes by owner or phase. Intentional feedback loops pause for input or choice. |
| UI map · screen and control | Screen, form, button, event and API operation | Enter a screen, select the button, follow its effect to the database. |
| Progression · requirement node | Skills, perks, quest gates | Display all-of or any-of requirements and unmet conditions on the selected node. |
| Wiki, tree and grid | Prose, hierarchy or typed rows | One item opens the same drawer. Nested fields can become columns. |
| Board and timeline | Planned work, publication dates or story events | Status lanes, dependency links and time ranges. A move previews its underlying field change. |
| Dashboard · widget | A scoped saved query, recent series or external state | Drill into the permitted source cohort, event or affected node. |

**Data and schema graphs.** Switch the graph source without changing project data. The data graph follows objects and relations. The schema graph follows category inheritance, bindings, type dependencies and constraints. Select a field to see its origin, usages and change preview. Keep separate cameras and filters.

**Database walkthrough.** From a system overview, click `Shop DB` to enter its database. Expand `orders` to show rows. Connect `orders.user_id` to `users.id`. Choose a relation type with optional cardinality and deletion behavior fields. Save one named relation between the two column IDs. The template supplies labels and fields. The renderer knows only rows, ports and endpoints. Collapse either table and show the correct proxy edge with count. Selecting that edge lists its sources. Expanding restores the exact row. Scroll a 5,000-row table with a 50-row window, expose off-screen anchors as labeled top or bottom proxies, fetch a requested row by ID and never attach to a recycled row. Clicking a column opens its wiki and impact path. An ER view can suppress member circles. An impact view draws the same column as a circle. Moving a child between owners checks category and containment rules. Rearranging a card changes coordinates only.

```text
Workspace → Shop → Database → orders → user_id
                            ┌ orders ──────────┐     ┌ users ─────────┐
                            │ PK id       uuid │     │ email     text │
                            │ FK user_id  uuid o─────o PK id     uuid │
                            └──────────────────┘     └────────────────┘
Impact → Pay button → POST /orders → Order service → orders.user_id → users.id
```

**Saved filters and cohorts.** Use an expression tree with all, any, none, eq, in, range, tag, descendant-of and one-hop relation. Max depth 8 and 64 clauses. Return the effective predicate in the inspector. A dynamic cohort recomputes membership on relevant changes. A static cohort holds explicit refs. Changing membership cannot grant access or silently change the schema. A person can split production servers by region, customer cohorts by product and game characters by faction. Aggregate overlapping sets using distinct edge IDs per bucket. Count a given edge once in a global total. Store positions, visibility and overrides sparsely. Do not persist a copy of all query results.

**Interaction rules.** Searchable category and cohort filters work at 30 or more categories. Keep a permitted selected node visible when its own display filter is off, label the exception, never override access filters. Back restores focus and camera. Gray out the previous path within the same window budget. Hide low-weight edges until selection. Labels follow selection and zoom. Use Canvas and a layout worker for the dense neighborhood. Use React DOM for the bounded set of structured cards and accessible inspector, with straight SVG connections to ports. A stale layout frame never wins over a more recent selection. Preserve the force layout when moving the camera. Do not mount each off-screen row as a React node.

## S5a · Shared scenarios and optional progression

**Feature choices.** Project Settings → Features offers `Scenarios` and `Progression` independently. Save enabled keys in the `modules` list in project.md. Both start off. Turning one off hides authoring and disables runs for that feature while retaining the underlying definitions, existing subjects and sheets. Re-enabling restores them. No template silently turns either feature on. A missing required feature produces a visible explanation.

**Use the same documents.** Scenario definitions, steps, progression trees and skill nodes are ordinary entities with stable IDs. The optional modules supply reusable category and relation definitions. Steps and skill nodes use local ownership. Transitions and prerequisites use typed relations. The graph on a sheet is one way to inspect or edit those refs. Closing, copying or deleting a sheet cannot start, duplicate or destroy a run. Another project can link to these sheets without executing their definitions.

| Common building block | Game | Support or training |
|---|---|---|
| Input and context | Character level, inventory and prior quest result | Order date, selected product, return policy and operator |
| Condition | First quest complete AND level ≥ 3 | Known order AND age in days ≤ applicable window |
| Choice, step, subscenario | Ask a guard, inspect a gate, return from a conversation | Ask for an order ID, check policy, escalate |
| Action | Record completion and award points to the test subject | Prepare a reply or request an approved external action |
| Progression | Learn a perk at rank 2 | Qualify for refunds after passing policy training |

**Execution.** A scenario has one start, named steps, bounded typed variables and ordered outcomes. Built-in blocks are start, step, input, condition, choice, action, subscenario, output and end. Follow only explicit transitions inside the active scenario. A subscenario declares input and output mappings and a return target. Normal navigation and weighted graph edges have no execution meaning. Validate unreachable steps, unknown targets, duplicate branches and missing outcomes at authoring time. Direct and indirect recursive subscenario calls are invalid. Allow a feedback loop that stops for a choice or input. Bound a run to 1,000 transitions, 100 uninterrupted transitions per resume and eight call frames. Limit results and traces to permitted evidence. A missing or incompatible value produces `unknown` and pauses for input or correction. Never treat it as false.

Use the same interpreter for a test run and an interactive session. Keep definition refs, the observed revision, variables, current step, stack, status, ordered trace and completed action IDs in run-local state. Simulation cannot write project files, send a message or call a connector. An interactive run may update its own state. External effects must pause for the owner-only review in 08. Without the connector module they stay unavailable. Only a matching confirmed delivery receipt resumes the pending transition, once. Stop on a changed definition or revoked access. Restart against current definitions after review. No daemon, schedule or local agent runner.

**Progression.** A tree is a prerequisite graph. A node can depend on several parents. Require every configured prerequisite by default. Support explicit any-of groups using the same typed condition evaluator. A node declares maximum rank, cost per rank and an optional attribute binding in the subject category. Each subject owns its own earned ranks, available points and completed milestones. Reject prerequisite cycles, impossible ranks, overspending and duplicate awards. Show locked, ready, learned and maximum with reasons and remaining costs. A training record and a character can use the same engine with different labels. Study a skill tree without running a scenario. Test with a temporary subject and reset without writing. Persist real progress only through an explicit, reviewed edit to a subject's declared attributes. Tests use the same rules and cannot spend another subject's points. Do not create a separate game, HR, support or database editor.

## S6 · People and agents planning together

**Data contracts.** The v2 query host is shared by desktop, preview and MCP. It derives an allowlist of projects, documents, categories, fields, operations and optional audiences from host grants. A caller may narrow that scope. A connector payload, article or model output cannot expand it. Gate before joining, ranking, producing totals, looking up cached results or resolving a backlink. Refresh the scope at dispatch. V1's read-only tools retain their current names and behavior. A restricted v2 client defaults to no access until assigned a profile. The v2 support profile reads published, effective, permitted facts together with evidence and freshness. It cannot retrieve drafts or propose edits. Preview is authenticated loopback only. Keep credentials outside YAML, logs, exports and prompts.

**Example queries and expected results**

| Question | Authoritative source and decision |
|---|---|
| What is the return window for SKU A-10 in the EU? | Resolve the SKU, region, effective date and public policy revision. Cite the exact clause. A missing region needed for disambiguation yields a clarification. Two conflicting active policies yield a conflict. |
| What could break if users.id changes? | Follow authorized reverse FK, mapping and API edges to controls. Include weak edges, path evidence and a continuation if incomplete. |
| What can be delivered next? | Filter work by cohort. Separate ready, waiting for review, blocked and cyclic dependencies. A hidden prerequisite yields an opaque blocker. |
| Who needs to approve this order? | Evaluate a declared threshold in matching units. The example requires a director at 65,000 over 50,000 and a department head at a limit of 70,000. |
| Can the second quest start? | Both the first quest completed and a character level ≥ 3. Keep simulated ranks and choices in a trial separate from authored knowledge. |

**Planning and review.** Keep facts, a proposed patch and observed live state separate. A plan has tasks, owner, target refs, prerequisites, due time and status. A proposal carries a stable ID, author, rationale, assumptions, cited evidence, scope, base revisions, typed operations and a human-readable diff. Store pending proposals as explicitly staged proposal Markdown, separated from the published knowledge index. Expose list, impact, approve and reject in the editor. Apply one project per transaction. Multi-project work uses a visible ordered series of approvals with explicit partial states. On conflict show base, incoming, current and a new preview. Undo of a published change is a new checked patch. Never imply a distributed transaction.

## S7 · External control and dashboards

A project can describe an agent, its assigned connector and its schedule even when disconnected. Actual use requires a sourced event. For example, `allowed to read mail` and `read 12 messages at 09:04` are distinct facts. Attribute operations to an external agent only if its host supplies that identity. The MCP server exposes knowledge to other agents. A separate optional MCP client or HTTP adapter consumes events and invokes permitted actions on an external provider. Poll only when no subscription exists and the dashboard service is running. Reconcile missed history by cursor. Keep external job ownership external.

A widget holds a saved query or connector binding, scope, visualization, refresh policy, thresholds, drill destination and optional permitted actions. Include count, list, status, trend, graph and approval inbox. Templates cover `Needs my attention`, `In progress`, `Scheduled`, `Agents` and `Systems`. A user can resize, reorder, duplicate and filter widgets. Group the same agent by connector and by schedule without duplicating it. Data carries source, observed time, received time and last success. Display `Unknown`, `Disconnected`, `Stale` and `Unavailable` distinctly. Last known status never impersonates a live measurement.

Keep event summaries and outbox decisions in a private state database independent of disposable indexes. Default raw payload retention is zero. Keep up to 30 days or 100,000 redacted event summaries per project, whichever is smaller. Retain unresolved approvals and delivery records until explicitly resolved or exported. Allow only host-configured, scoped connectors. No arbitrary shell commands, destinations or credentials supplied by a project. A person sees the action, provider, recipient, exact arguments and effects before confirming. Mutating an approved payload invalidates approval. Unknown delivery requires reconciliation. A provider without idempotency support cannot safely be retried automatically.

## S8 · Presentations, examples and regression gates

The diagram answers where an object sits. Select it to see enough in the right inspector to make the next decision. Open the same object in the Wiki for the complete reference. Give read mode and edit mode distinct actions. Safe defaults, labels, direct links and keyboard access remain usable with no special template.

| Object | Graph | Compact right inspector | Wiki |
|---|---|---|---|
| Generic entity, person, item or place | Portrait or glyph, title and direct links | Identity, tags, key values, related people or objects and edit actions | Description, grouped facts and their origins, history, children, citations, backlinks and Markdown source |
| API service and method | Service with selectable method rows showing HTTP verb and route | Method list or selected route, auth, parameters, request preview, status switcher and response example | Per-method anchors, purpose, inputs by location, type and required flags, request body schema and JSON example, response headers, examples and schemas by status, linked handlers and storage |
| Database, table and column | Nested tables, column rows, PK/FK badges and lines between the actual endpoints | Schema path, type, nullability, keys, default, referenced column, relation direction | Column dictionary, constraints, cardinality, references and usages. Jump to the exact row on the sheet |
| Service, pipeline and runner | Component map or ordered stages | Owner, dependencies, last known state with provenance and next steps | Architecture notes, deployment stages, dependencies, failure paths and a recovery guide |
| Quest, process or skill | Flow or tree with conditions on transitions | Entry conditions, blockers, consequences, available choices or next rank | Full text, branches, dependencies, costs and simulation history separated from authored data |
| Team, invoice or approval | Reporting lines, process or dashboard widget | Assignee, amount with currency, status, freshness, required decision | Staffing, responsibilities, accounting entries, activity, approval history and supporting records |

Keep data independent of display. A category can supply a default, a view can pick a presentation and a placement can override it. List only supported choices. If a binding is unavailable, preserve its definition and show the accessible fallback with the reason. Use shared typed records and declarative field bindings rather than entity names to decide what to display. No executable templates. Render untrusted examples as text. Distinguish missing documentation from an operation with no request body. Preserve current response status, column, selection, camera, history and unsaved edits when switching surfaces. Support narrow screens with one active overlay. Do not hide essential details behind hover.

**Fast table editing.** Show a selected table's columns as an editable grid in the side panel and Wiki. Enable adding columns, changing the name, SQL type, key, default and nullability and linking the FK target without reopening an entity form per cell. Keep keyboard movement and visible focus, cancel with Escape, expose errors at the cell and provide undo. Preserve links by immutable column ID across renames. Show a concise grid and expandable detail on a narrow panel and the full dictionary in the Wiki. Reuse this child grid for other types of records.

**Example acceptance.** A fresh user can open each example from Home, trace a relationship in both directions and save an independent copy. Examples work offline using fictional data. The game includes a small world, level progression and two quests with a gated text branch. The relational example follows a foreign key to a specific column. The organization has exactly five staff, a staffing table, accounting entries, an invoice process and a simulated approval dashboard. The software wiki connects service architecture, an API reference, storage and a delivery pipeline. No external payment or command is required.

**Quality.** Maintain a scenario-to-test map covering the acceptance stories and failure paths. Use real user interactions through the browser and isolated Electron host. Include keyboard-only and pointer journeys, empty, populated and error states, cancellation, nested Escape, saved edits, reload and conflict recovery. Check 390, 1024 and 1440 px layouts for clipping, unintended scroll, unreadable content and unstable targets. Compare reviewed screenshots on a reproducible platform. Never auto-approve differences. Measure the S2 workloads. Run original tests before targeted production-code mutations. Report each mutation and the assertion that detected it. A timeout, parse error, skipped case or broken environment is not a kill. Improve tests for meaningful survivors and account for equivalent mutations separately. Preserve reproducible commands, reductions and failure artifacts.

## Delivery boundaries and design risks

- A local workspace initially coordinates via files, scoped host sessions and review. Remote multiplayer editing, cloud synchronization, autonomous execution, executable extensions, distributed transactions, SQL deployment and unconstrained dashboard scripts are outside this plan.
- A default installation must remain useful with the model, graph animation, operations and domain templates disabled. A configurable template defines categories, relations, views and starter data only on explicit import. Avoid vendor-specific data branches in the core.
- Check baseline storage and rendering costs before adopting a performance budget. Then measure whether optional embeddings improve retrieval. Consider an extension SDK only if a real project cannot use the existing renderers. Record the result and the reason for each decision.
- Final acceptance requires the legacy examples, a fresh generic project, an e-commerce support case, a button-to-column trace, linked sheets, a shared image, an external agent approval, the four quest gate combinations, a support flow and a training tree and the load suite. The linked plans own the test names and commands.
