# Linked sheets, visual rules and asset collections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save several graphs in one project, follow sheet and project links, and reuse the same entities across presentations.

**Architecture:** Each sheet stores placements and display rules over live references. A user can connect sheets for navigation without adding a fact or starting a process. The same renderer can present a database, a spaceship or an organization.

**Tech Stack:** React, TypeScript, Canvas, SVG, Web Workers, d3-force, SQLite and Playwright.

**Spec:** [LORE design · S1, S2, S5](../specs/2026-12-29-lore-design.md)

## Global Constraints

- Keep Node.js >=22.18.0, Electron 45.8.2 and the existing seven read tools compatible with v1 projects.
- Use English for repository text and UI. Preserve user-authored Unicode content and stable IDs.
- Authoritative knowledge lives in Markdown. Keep indexes, secrets, local grants and event history outside the project.
- Allow empty projects. Agents may propose edits. Only an explicit human decision can publish a proposal or dispatch an external command.
- Limit each interactive page to 50 records by default and 100 at most. Limit each graph window to 200 nodes and 400 edges.
- No inference model, external service or full project snapshot is required to open a v2 local project.
- Use live cross-project references. Sheets share entities by stable ID. A navigation link has no execution or access rights.
- Keep schema definitions on categories. Changing an inherited definition never rewrites entity values.
- Use shared renderers, scenarios and optional progression. Keep industry-specific behavior in declarative templates.

## Review Focus

- F1 · A moved project, a detached target, a cyclic sheet link and a revoked grant need safe, distinct outcomes.
- F2 · Overlapping cohorts must not inflate the global edge count.
- F3 · An unknown renderer or absent image must leave a reachable object with a useful fallback.
- F4 · Recycled table rows must not steal a foreign key.
- F5 · A late worker frame must not restore a previous selection.

---

## File structure and dependencies

Requires [2026-12-29-04-react-studio.md](2026-12-29-04-react-studio.md). Work from the repository root. Paths below describe the planned changes. Each test excerpt names the required assertions. Use Node strict assertions for core tests and the test runner’s expect API for UI tests. Fixture helpers in a test stay local unless explicitly shared.

- `core/workspace/registry.cjs` resolves roots. `core/query/cohort.cjs` and `aggregate.cjs` select and group allowed rows.
- `studio/views/registry.ts`, `ViewEditor.tsx` and `Projection.ts` persist display-only choices. `Rows.tsx` and `anchors.ts` handle child endpoints.
- `studio/views/Network.tsx`, `layout.worker.ts` and `Scene.tsx` own bounded rendering. `test/views-*.test.cjs` and `test/ui/*.spec.ts` exercise persistence and navigation.
- `Placement={id,ref,renderer?,asset?,parentPlacement?,collapsed?,x?,y?}`. `Sheet={id,kind:"sheet",name,order?,view,placements,links}`. `View={mode,layout,filter?,groupBy?,rules?,overrides?,widgets?}`. A rule maps a category ID to a renderer and optional children mode. `Anchor={placementId,ref,slot,proxy}` retains the real endpoint.
- `core/workspace/sheets.cjs` owns navigation, `studio/views/Sheets.tsx` owns tabs, shortcuts and local history. `core/assets/library.cjs` and `studio/kit/AssetPicker.tsx` manage local image collections.
- A `SheetLink={id,fromPlacement?,label,to:Ref,focus?:Ref}` targets the latest saved sheet by ID. A UI tab or a temporary camera never creates a project file.

### Task 1: Resolve independent projects

**Files:**
- Create: `core/workspace/registry.cjs`, `studio/Workspace.tsx`
- Modify: `core/session.cjs`, `studio/ProjectShell.tsx`, `desktop/main.cjs`, `bin/lore.cjs`
- Test: `test/views-workspace.test.cjs`

**Interfaces:**
- Consumes: `openSession(root,scope)`, `Ref`, `projectRoot` and explicit user-selected folders.
- Produces: `attach(root,scope):Promise<ProjectHandle>`, `resolve(ref,scope):Promise<Resolved>`, `detach(projectId)`. Resolved.state is ready, unavailable, denied or ambiguous. `Workspace({client})`.

- [ ] **Step 1: Write the failing test**

Name the case `move, update, duplicate and revoke`. Attach two projects, rename the target and verify the same ID shows the latest saved title. Relink a moved directory, try two clones and revoke access. Cover project → project, entity → project and entity → entity. F1.

```js
assert.equal(moved.ref.id,original.ref.id)
assert.equal(duplicate.state,'ambiguous')
assert.equal(refreshed.name,'New target name')
assert.equal(detached.state,'unavailable')
assert.deepEqual(denied,{state:'denied'})
assert.equal(serializedView.includes(absoluteRoot),false)
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/views-workspace.test.cjs`. Expect FAIL because the host binds a single root.

- [ ] **Step 3:** Implement `attach`, `resolve` and `detach` in `core/workspace/registry.cjs`. Store the local root mapping outside Markdown. Read the latest committed target, check current grants, reject ambiguous clones and purge disconnected cached data. Never store target revisions in links.

- [ ] **Step 4:** Expose workspace query variants in `core/session.cjs`. Configure root selection only through `desktop/main.cjs` or explicit CLI workspace launch in `bin/lore.cjs`. Add `Workspace.tsx` to the shell with project links, attach, relink and detach controls. Purge scopes and back-stack details on revocation.

- [ ] **Step 5: Verify the behavior**

Run `node --test test/views-workspace.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- core/workspace/registry.cjs studio/Workspace.tsx core/session.cjs studio/ProjectShell.tsx desktop/main.cjs bin/lore.cjs test/views-workspace.test.cjs
git commit -m "Resolve live project references by stable identity" -- core/workspace/registry.cjs studio/Workspace.tsx core/session.cjs studio/ProjectShell.tsx desktop/main.cjs bin/lore.cjs test/views-workspace.test.cjs
```

### Task 2: Save cohorts and group visible relationships

**Files:**
- Create: `core/query/cohort.cjs`, `core/query/aggregate.cjs`, `studio/views/CohortEditor.tsx`
- Modify: `core/session.cjs`, `studio/ProjectShell.tsx`
- Test: `test/views-cohort.test.cjs`

**Interfaces:**
- Consumes: `Index`, `Scope`, `page`, `View` and S5 predicate grammar.
- Produces: `members(index,scope,cohort,cursor?):Page<Summary>`, `aggregate(index,scope,view):{buckets,pairs,total,pending}` and `CohortEditor({client,onSelect})`.

- [ ] **Step 1: Write the failing test**

Name the case `same server in two cohorts`. Combine EU, production and team filters. Edit a region, inspect static vs dynamic membership, unauthorized counts, an empty group, and 65 clauses. F2.

```js
assert.equal(result.total,1)
assert.equal(result.pairs.every(p=>p.count===1),true)
assert.deepEqual(staticIdsAfter,staticIdsBefore)
assert.throws(()=>members(index,scope,tooMany),/FILTER_LIMIT/)
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/views-cohort.test.cjs`. Expect FAIL because no saved predicates or grouped queries exist.

- [ ] **Step 3:** Implement the S5 filter AST in `core/query/cohort.cjs` and distinct edge counts in `core/query/aggregate.cjs`. Scope before all joins, use precomputed totals only when grants and filter keys match and return pending for slow dynamic counts.

- [ ] **Step 4:** Register `members` and `aggregate` in `core/session.cjs`. Add static selection, query builder, preview count and group-by controls through `CohortEditor.tsx` and the project shell. Persist definitions using the usual patch preview.

- [ ] **Step 5: Verify the behavior**

Run `node --test test/views-cohort.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- core/query/cohort.cjs core/query/aggregate.cjs studio/views/CohortEditor.tsx core/session.cjs studio/ProjectShell.tsx test/views-cohort.test.cjs
git commit -m "Filter overlapping cohorts and aggregate authorized edges" -- core/query/cohort.cjs core/query/aggregate.cjs studio/views/CohortEditor.tsx core/session.cjs studio/ProjectShell.tsx test/views-cohort.test.cjs
```

### Task 3: Choose appearance independently of type

**Files:**
- Create: `studio/views/registry.ts`, `studio/views/ViewEditor.tsx`, `studio/views/Projection.ts`
- Modify: `studio/schema/CategoryEditor.tsx`, `studio/ProjectShell.tsx`, `studio/kit/Kit.stories.tsx`
- Test: `test/ui/projection.test.tsx`

**Interfaces:**
- Consumes: `View`, `Placement`, `Summary`, `Window`, category hint and actor scope.
- Produces: `resolveRenderer(placement,view,category):{name,origin,reason?}` and `project(window,sheet):SceneModel` with placements, visible endpoints, proxies and totals.

- [ ] **Step 1: Write the failing test**

Name the case `same entity, three appearances`. Select a circle in impact, table in ER and compact card in architecture. Override one occurrence, reset, remove the renderer and compare source bytes. F3.

```js
expect(override.origin).toBe('placement')
expect(afterReset.name).toBe('table')
expect(fallback.name).toBe('circle')
expect(afterEntityBytes).toEqual(beforeEntityBytes)
```

- [ ] **Step 2: Verify the failure**

Run `npx vitest run test/ui/projection.test.tsx`. Expect FAIL because a selected object has no per-view renderer rule.

- [ ] **Step 3:** Implement the S5 priority order and compatibility list in `registry.ts`. Project within window limits in `Projection.ts`. Scope placement IDs to each sheet. Use stable placement keys and resolve the original Ref in every inspector.

- [ ] **Step 4:** Add renderer picker, preview, child mode, zoom detail, fixed coordinates and reset controls to `ViewEditor.tsx`, `CategoryEditor.tsx` and the shell. Use the kit catalog to exercise unavailable renderers and empty frames. No executable rendering expressions.

- [ ] **Step 5: Verify the behavior**

Run `npx vitest run test/ui/projection.test.tsx`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- studio/views/registry.ts studio/views/ViewEditor.tsx studio/views/Projection.ts studio/schema/CategoryEditor.tsx studio/ProjectShell.tsx studio/kit/Kit.stories.tsx test/ui/projection.test.tsx
git commit -m "Separate node appearance from data identity" -- studio/views/registry.ts studio/views/ViewEditor.tsx studio/views/Projection.ts studio/schema/CategoryEditor.tsx studio/ProjectShell.tsx studio/kit/Kit.stories.tsx test/ui/projection.test.tsx
```

### Task 4: Attach edges to paged children

**Files:**
- Create: `studio/views/Rows.tsx`, `studio/views/anchors.ts`, `studio/views/EditableRows.tsx`
- Modify: `studio/views/Projection.ts`, `core/query/page.cjs`, `core/session.cjs`, `studio/entities/Presentation.tsx`, `studio/entities/Table.tsx`
- Test: `test/ui/row-anchors.spec.ts`

**Interfaces:**
- Consumes: `Anchor`, `Placement` and `page` by parent and order from 02.
- Produces: `locateChild(index,scope,ref):{parent,order,cursor}`, `Rows({parent,client,onSelect})` and `anchor(ref,visibleRows,frame):Anchor`.

- [ ] **Step 1: Write the failing test**

Name the case `row 4999 in a 5000-child container`. Open the S2 M fixture, scroll away, collapse both test containers, reopen, sort and jump to the endpoint by ID. F4. Edit the selected child in the compact grid and confirm it in Wiki and the original Markdown, cancel another edit, then create a validation or revision conflict on a different row. Check FK identity after rename, reorder, undo and reopen.

```js
expect(await rows.count()).toBeLessThanOrEqual(50)
expect(offscreen.slot).toBe('bottom')
expect(folded.proxy).toBe(true)
expect(restored.ref.id).toBe(targetId)
expect(await fixture.edgeTarget()).toEqual(original)
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/row-anchors.spec.ts`. Expect FAIL because only entity centers can be endpoints.

- [ ] **Step 3:** Implement indexed child seeks and cursor return in `core/query/page.cjs` and register `locateChild` in `core/session.cjs`.

- [ ] **Step 4:** Render one 50-row window in `Rows.tsx`. In `anchors.ts` and `Projection.ts` use stable refs, explicit header/top/bottom proxies, disambiguated counts and a jump-to-row command. Never attach to a DOM row index. Support the same Row renderer for columns, team members and spaceship components. Define visible cells from the sheet rule. A row has its own entity ID. Do not infer a relation from proximity.

- [ ] **Step 5:** Reuse pending patches and the v2 editable grid in the right panel and Wiki. Let the author insert a row and change a child field inline with click or Enter, Tab or Shift+Tab between cells, Enter to commit, Escape to cancel and a visible rollback action. Validate with a message attached to the cell. Keep an invalid or stale edit recoverable without corrupting the record. Offer a compact row detail on small screens. Keep the row keyed by reference during sort, paging and focus changes.

- [ ] **Step 6: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/row-anchors.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- studio/views/Rows.tsx studio/views/anchors.ts studio/views/EditableRows.tsx studio/views/Projection.ts core/query/page.cjs core/session.cjs studio/entities/Presentation.tsx studio/entities/Table.tsx test/ui/row-anchors.spec.ts
git commit -m "Keep real endpoints through table paging and collapse" -- studio/views/Rows.tsx studio/views/anchors.ts studio/views/EditableRows.tsx studio/views/Projection.ts core/query/page.cjs core/session.cjs studio/entities/Presentation.tsx studio/entities/Table.tsx test/ui/row-anchors.spec.ts
```

### Task 5: Render and explore a bounded scene

**Files:**
- Create: `studio/views/Network.tsx`, `studio/views/layout.worker.ts`, `studio/views/Scene.tsx`
- Modify: `studio/views/Neighborhood.tsx`, `studio/ProjectShell.tsx`, `package.json`, `package-lock.json`
- Test: `test/ui/network.spec.ts`

**Interfaces:**
- Consumes: `project(window,sheet)`, `neighbors`, `members`, `aggregate` and `anchor`.
- Produces: `Network({client,selection,onSelect})`, `Scene({model,onSelect,onConnect})` and worker messages `{epoch,positions:Float32Array}`.

- [ ] **Step 1: Write the failing test**

Name the case `drag then navigate during layout`. Check straight lines, physical movement of a neighbor, dimmed trail, hidden weight-1 links until selection, 30-category filter, depth menu, reduced motion, accessible list and back. F5.

```js
expect(activeEpoch).toBe(latestEpoch)
expect(cameraAfterBack).toEqual(cameraBefore)
expect(stats.nodeCount).toBeLessThanOrEqual(200)
expect(stats.edgeCount).toBeLessThanOrEqual(400)
expect(stats.simulationRestartsOnPan).toBe(0)
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/network.spec.ts`. Expect FAIL because bounded worker layout and cross-view navigation are absent.

- [ ] **Step 3:** Add `d3-force` and its TypeScript definitions to the lockfile. Implement epoch-tagged transferable layouts in `layout.worker.ts`. Stop when settled, hidden or superseded. Coalesce rendering to one frame per paint.

- [ ] **Step 4:** Implement Canvas nodes and straight edges in `Network.tsx`, DOM cards and straight SVG endpoints in `Scene.tsx`. Use cached visible portraits, keyboard equivalents, hit testing and minimum label overlap. Provide circle, icon, image, card, list, table, row, document and container appearances. Resolve child display rules per sheet. Tie zoom detail and attributes to the appearance, never to a domain name.

- [ ] **Step 5:** Connect the S5 selection, filters, expansion, muted trail and back-stack rules through `Neighborhood.tsx` and the shell. Dispose workers, listeners and image resources on view change.

- [ ] **Step 6:** Carry the board interaction contract from plan 00 task 3 into both graph renderers. Test right-click, right-drag pan, keyboard invocation, view/edit/add child/add relation on a nonselected target, and creation at a transformed pointer position. Persist manual placement per sheet.

- [ ] **Step 7: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/network.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 8: Commit**

```bash
git add -- studio/views/Network.tsx studio/views/layout.worker.ts studio/views/Scene.tsx studio/views/Neighborhood.tsx studio/ProjectShell.tsx package.json package-lock.json test/ui/network.spec.ts
git commit -m "Render bounded networks and structured diagram scenes" -- studio/views/Network.tsx studio/views/layout.worker.ts studio/views/Scene.tsx studio/views/Neighborhood.tsx studio/ProjectShell.tsx package.json package-lock.json test/ui/network.spec.ts
```

### Task 6: Save several sheets with live navigation links

**Files:**
- Create: `core/workspace/sheets.cjs`, `studio/views/Sheets.tsx`
- Modify: `core/v2/document.cjs`, `core/index/store.cjs`, `core/index/worker.cjs`, `core/v2/patch.cjs`, `core/session.cjs`, `studio/ProjectShell.tsx`, `studio/views/Scene.tsx`, `studio/kit/Kit.stories.tsx`
- Test: `test/ui/sheets.spec.ts`

**Interfaces:**
- Consumes: `Sheet`, `SheetLink`, `Workspace`, `resolve`, `project(window,sheet)`, `Session.preview` and `Session.commit`.
- Produces: `sheetPage(scope,query):Page<Summary>` for directory, incoming, outgoing and containing-ref queries. `follow(scope,sheetRef,linkId):Promise<Destination>` returns state, sheetRef and optional focus. `Sheets({client,onSelect})`.

- [ ] **Step 1: Write the failing test**

Name the case `round trip over linked sheets`. Save A, duplicate to B with a different layout and entity appearance, link A → B → A and target a third sheet in another project. Count sheets across both attached projects, rename a shared entity once and check both projections. Check hops after one deliberate click. Exercise renamed targets, missing focus, deletion, cyclic links, filtered focus, local Back and revoked access. F1.

```js
expect(await fixture.sheetCount()).toBe(3)
expect(await fixture.entityCount()).toBe(initialEntities)
expect(await fixture.linkCount()).toBe(initialDomainEdges)
expect(await fixture.autoRuns()).toBe(0)
expect(await fixture.followedHops()).toBe(1)
expect(await fixture.restoredCamera()).toEqual(cameraA)
expect(await fixture.inaccessibleTargetBody()).toBeNull()
expect(await fixture.entitiesAfterRemovingSheet()).toEqual(initialRefs)
expect(namesAfterRename).toEqual(['Excalibur','Excalibur'])
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/sheets.spec.ts`. Expect FAIL because there is no persistent sheet directory or shortcut model.

- [ ] **Step 3:** Implement the sheet shape in `core/v2/document.cjs`. Validate placement IDs relative to their sheet and check outgoing shortcut origins. A duplicate gets fresh placement and link IDs. Remap internal placement references and self-links. Preserve entity IDs and other destinations. Store an optional numeric order on the sheet for tab sorting. Make local drag reordering independent from entity order.

- [ ] **Step 4:** In `core/index/store.cjs` and `core/index/worker.cjs` index membership and navigation separately from authored relations. Persist static placements and cohort definitions only. Resolve dynamic membership through indexed predicates and return a pending result when the scan budget is reached.

- [ ] **Step 5:** Implement `sheetPage` and `follow` in `core/workspace/sheets.cjs` and register session queries. Read only the requested target and optional focus after scope checks. Add incoming-link diagnostics to deletion previews in `core/v2/patch.cjs`.

- [ ] **Step 6:** Add a searchable tab list, create, rename, duplicate, reorder, close, save, remove and link commands in `Sheets.tsx` and the project shell. Use a paged sheet graph, target chooser and placement shortcut on `Scene.tsx`. Store local history with up to 50 entries. Unmount inactive scenes. Catalog the shortcut, missing destination and Back states.

- [ ] **Step 7: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/sheets.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 8: Commit**

```bash
git add -- core/workspace/sheets.cjs studio/views/Sheets.tsx core/v2/document.cjs core/index/store.cjs core/index/worker.cjs core/v2/patch.cjs core/session.cjs studio/ProjectShell.tsx studio/views/Scene.tsx studio/kit/Kit.stories.tsx test/ui/sheets.spec.ts
git commit -m "Link graph sheets without copying data or executing actions" -- core/workspace/sheets.cjs studio/views/Sheets.tsx core/v2/document.cjs core/index/store.cjs core/index/worker.cjs core/v2/patch.cjs core/session.cjs studio/ProjectShell.tsx studio/views/Scene.tsx studio/kit/Kit.stories.tsx test/ui/sheets.spec.ts
```

### Task 7: Explore the schema itself

**Files:**
- Create: `core/query/schema-graph.cjs`, `studio/schema/SchemaGraph.tsx`
- Modify: `core/session.cjs`, `studio/ProjectShell.tsx`
- Test: `test/ui/schema-graph.spec.ts`

**Interfaces:**
- Consumes: `compileSchema`, `usages(id)`, `Window` and `Network`.
- Produces: `schemaWindow(index,scope,definitionId,cursor?):Window` and `SchemaGraph({client,definitionId})`.

- [ ] **Step 1: Write the failing test**

Name the case `Money reaches two attributes`. Use a product category with two prices and one subclass. Navigate from a type to usages, inspect origin and preview adding a required field.

```js
expect(uniqueMoneyNodes).toBe(1)
expect(new Set(bindingKeys)).toEqual(new Set(['purchase_price','selling_price']))
expect(inherited.definitionRef).toEqual(base.definitionRef)
expect(writesDuringPreview).toBe(0)
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/schema-graph.spec.ts`. Expect FAIL because only data graphs exist.

- [ ] **Step 3:** In `core/query/schema-graph.cjs` derive definition-only adjacency from field bindings, bundle membership, inheritance and relation endpoint constraints. Keep separate edges for separate field keys, apply access filters and window limits, register the query in `core/session.cjs`.

- [ ] **Step 4:** In `SchemaGraph.tsx` and the shell add Data / Schema switching with independent cameras. Select a type or field to open the type builder and paged usages. Reuse the definition-change preview without creating domain objects.

- [ ] **Step 5: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/schema-graph.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- core/query/schema-graph.cjs studio/schema/SchemaGraph.tsx core/session.cjs studio/ProjectShell.tsx test/ui/schema-graph.spec.ts
git commit -m "Explore type and category dependencies as a schema graph" -- core/query/schema-graph.cjs studio/schema/SchemaGraph.tsx core/session.cjs studio/ProjectShell.tsx test/ui/schema-graph.spec.ts
```

### Task 8: Use shared image collections for every node

**Files:**
- Create: `core/assets/library.cjs`, `studio/kit/AssetPicker.tsx`
- Modify: `core/session.cjs`, `desktop/main.cjs`, `desktop/preload.cjs`, `core/preview.cjs`, `studio/schema/CategoryEditor.tsx`, `studio/entities/Inspector.tsx`, `studio/views/registry.ts`, `studio/views/Scene.tsx`, `studio/views/Network.tsx`, `studio/kit/Kit.stories.tsx`, `package.json`, `package-lock.json`
- Test: `test/ui/assets.spec.ts`

**Interfaces:**
- Consumes: S5 asset policy, `Placement`, `resolveRenderer`, the authorized host bridge and the renderer thumbnail cache.
- Produces: `importAsset(scope,collectionId,bytes):Promise<AssetRef>`, `thumbnail(scope,ref,size):Promise<Uint8Array>`, `resolveImage(placement,entity,ancestry):ImageChoice` and `AssetPicker({value,onChange})`. AssetRef contains collection and id.

- [ ] **Step 1: Write the failing test**

Name the case `one picker for a service and a character`. Import a local Docker icon and portrait, reuse each twice, set a category image, clear an override, remove a file externally and supply a scripted SVG, oversize bitmap and a disguised extension. F3.

```js
expect(await fixture.assetCopies(portrait)).toBe(1)
expect(await fixture.sourceAfterReset()).toBe('category')
expect(await fixture.missingAssetRenderer()).toBe('glyph')
expect(rejectedInputs).toHaveLength(3)
expect(networkRequestsOutsideHost).toBe(0)
expect(cacheBytes).toBeLessThanOrEqual(16777216)
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/assets.spec.ts`. Expect FAIL because the existing portrait sprite is restricted to demo art.

- [ ] **Step 3:** Implement `importAsset` and `thumbnail` in `core/assets/library.cjs`. Validate bytes, per-collection IDs and S5 limits, deduplicate by content in a collection and write an atomic collection manifest. Use a pinned local SVG rasterizer with external reads disabled, include its npm lock entry and test its packaged binary. Keep generated thumbnails outside the project.

- [ ] **Step 4:** Expose scoped import, search, usage lookup and thumbnail-by-ID via the listed session, IPC and preview files. Refuse arbitrary paths and protect referenced assets on deletion. Stream the upload independently from query pages.

- [ ] **Step 5:** Use `AssetPicker.tsx` in category settings, object inspector and placement controls. Support new collection, tagging, search, replace, reset and a missing-file repair path. Register `resolveImage` in `registry.ts` and render only visible images in both scenes. Catalog keyboard and fallback states.

- [ ] **Step 6: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/assets.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- core/assets/library.cjs studio/kit/AssetPicker.tsx core/session.cjs desktop/main.cjs desktop/preload.cjs core/preview.cjs studio/schema/CategoryEditor.tsx studio/entities/Inspector.tsx studio/views/registry.ts studio/views/Scene.tsx studio/views/Network.tsx studio/kit/Kit.stories.tsx package.json package-lock.json test/ui/assets.spec.ts
git commit -m "Share local image collections across node presentations" -- core/assets/library.cjs studio/kit/AssetPicker.tsx core/session.cjs desktop/main.cjs desktop/preload.cjs core/preview.cjs studio/schema/CategoryEditor.tsx studio/entities/Inspector.tsx studio/views/registry.ts studio/views/Scene.tsx studio/views/Network.tsx studio/kit/Kit.stories.tsx package.json package-lock.json test/ui/assets.spec.ts
```

## Exit check

Create a blank project with two named graphs showing one sword. In one graph use a portrait and in the other use a row. Rename it once. Navigate through a linked storage sheet in a second project and back. Revoke access and try again. Expect no cached fields or automatic execution. Run `npm run test:browser` and `npm test`. A card move must change only its saved sheet.
