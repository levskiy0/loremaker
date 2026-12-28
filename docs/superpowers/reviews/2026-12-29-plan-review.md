# LORE plan review and acceptance map

29 December 2026 · [Revised design and all ten plans](../specs/2026-12-29-lore-design.md) · documentation review only

## Assessment

The most useful test of this design is whether two very different projects can reuse the same editor without adding code for each industry. A shared record, a small set of presentation rules and explicit transitions are sufficient for the examples below. Most of the cost lies in preserving identity, user data and permissions across representations.

**First product checkpoint.** Establish that an author can create a category, add a typed object, place it on two sheets, edit it through the wiki and review a change proposed by an agent. Run this end-to-end on a small project before spending time tuning a model or building the optional dashboard. The ten documents describe delivery slices. Later capabilities can ship independently.

## Findings resolved in this revision

| Previous problem | Revised decision | How to reject an incorrect implementation |
|---|---|---|
| References could point to frozen project copies. | Resolve live targets by project and record ID. A revision is used for conflicts and citations only. | [05 · task 1](../plans/2026-12-29-05-linked-views.md) fails if a saved rename requires relinking or if an inaccessible target exposes a cached name. |
| Schema edits implied mass value conversion. | Resolve inherited definitions at read time. Keep authored overrides exactly as entered until manually repaired. | [01 · tasks 2–4](../plans/2026-12-29-01-markdown.md) and [02 · task 2](../plans/2026-12-29-02-working-set.md) fail if a definition edit rewrites even one descendant or silently replaces 150 with a default. |
| An industry name was driving renderer code. | Compose a container, table, row, icon, image, card or list. Templates supply field names, allowed children and relations. | [07 · task 2](../plans/2026-12-29-07-domain-views.md) must work with data files and a test alone. A new database, Docker or game editor fails this criterion. |
| A saved filter could not express a navigable set of sheets. | Save a named sheet with its own selections, rules and placements. Navigate by a separate link with optional focus. | [05 · tasks 3–6](../plans/2026-12-29-05-linked-views.md) must handle A → B → A and a missing destination without extra facts, repeated loading or automatic execution. |
| Demo images were tied to sample slots. | Local named collections and uploaded assets are shared. A placement may override its image independently. | [05 · task 8](../plans/2026-12-29-05-linked-views.md) must use one picker for a service and a character and release hidden thumbnails. |
| A quest-specific interpreter would duplicate support and approval flows. | One typed interpreter handles conditions, choices, subscenarios and explicit actions. | [07 · tasks 3, 4 and 6](../plans/2026-12-29-07-domain-views.md) and [08 · task 5](../plans/2026-12-29-08-operations.md) must pass with zero external calls in a simulation or on sheet navigation. |
| Progression depended on a game character. | Enable a prerequisite tree per project. Resolve progress per subject. Enable scenarios separately. | [07 · tasks 1, 5 and 7](../plans/2026-12-29-07-domain-views.md) checks all feature combinations, two trainees, a rank-gated reply and the two quest prerequisites. |
| A reviewer could mistake retrieval, event history or pending suggestions for source data. | Authored records, sheets and pending proposals travel in Markdown. Rebuild search from authorized sources. Keep command delivery state local. | [06 · tasks 1, 3 and 4](../plans/2026-12-29-06-agent-planning.md) and [09 · task 1](../plans/2026-12-29-09-qualification.md) must pass after a file-only transfer. Old grants and approved external effects cannot travel with the clone. |

## Five interactions worth testing first

1. **Inheritance.** A plain sword inherits 10 and another stores 150. Change 10 to 20. Then change the type to a composite. The second sword displays the untouched 150 with a review warning. Support search omits the invalid field. Repairing that one object leaves its siblings unchanged.
2. **Navigation.** Put a service on the Architecture sheet. Follow a shortcut into a Data sheet and focus a single table row. Rename its column in the wiki, collapse the table, then press Back. The camera returns, the new label remains and the foreign key still ends at the same ID.
3. **Support.** Resolve a return policy for a region. When the source is ambiguous the agent asks for missing information. Run the support flow in simulation, then stage a reply in interactive mode. Only a human-approved adapter can dispatch it.
4. **Progression.** Turn on Progression alone, train an operator and switch subjects. Turn on Scenarios and try quest two with only its level gate satisfied. It stays locked. Disabling either module must retain records and authored progress.
5. **Scale.** Open 100 sheets in turn and make 1,000 navigations. Inspect a 5,000-row parent while an external edit changes a field. Verify at most one active canvas worker, stable endpoints, bounded memory and no read of every article per click.

## Remaining risks and release decisions

| Risk | First evidence to collect | Decision |
|---|---|---|
| The initial scope can still become too large. | A real author completes the first checkpoint in a local folder. | Stop at the useful core if the author still struggles with entity creation or links. Keep optional features off. |
| A graph with a high-degree hub can make a partial answer look exhaustive. | [02 · task 4](../plans/2026-12-29-02-working-set.md) reports visits, completeness and next cursor under a hub. | Display truncation and allow continuation. Never claim an exhaustive impact result from one page. |
| Search quality may depend on language, terminology and SKU punctuation. | [03 · tasks 1–3](../plans/2026-12-29-03-local-search.md) compares exact and multilingual retrieval with a held-out set. | Keep lexical search as the default. Model benchmarks are optional and require local artifacts. |
| A warm index can be stale after an external edit. | Compare verified generations with the bytes cited by the support profile. | Show verification state in the UI. Refuse a fresh answer until verified. |
| External execution is not uniformly supported. | Simulate timeout after delivery, disconnection and a provider without a status endpoint. | Keep delivery unknown until reconciled. No automatic retry or local agent scheduler. |
| Performance budgets are still estimates. | [00 · baseline](../plans/2026-12-29-00-baseline.md) and [09 · tasks 2–3](../plans/2026-12-29-09-qualification.md) on comparable hardware. | Keep measured legacy observations separate from proposed v2 budgets. Record actual results before promising a capacity. |

## Review boundary

The revised set contains 49 implementation tasks across ten plans. The task assertions describe future tests. This review checks documentation, dependencies, interfaces and scope. It does not certify an implemented editor, live provider, packaged app or measured v2 performance.
