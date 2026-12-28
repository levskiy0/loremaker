# LORE • Inspectors and component catalog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the shared kit visible both inside a project and on a working component index. Edit child records without leaving the inspector or Wiki.

**Architecture:** Reuse the React editor entry points, token layer and model transactions. Keep the catalog independent of storage. Views consume typed data and controlled components, including a single child grid for both densities. Carry these controls into plan 04.

**Tech Stack:** React 19, TypeScript, Radix Popover, Lucide, esbuild, Playwright and Chrome.

**Spec:** [LORE design · S4, S5, S8](../specs/2026-12-29-lore-design.md)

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

- F1 · Preserve live selection, links, direction, weight and authored content across view changes, without unsafe markup.
- F2 · Every example must support real input and keyboard use. Browser examples must never access the project library.
- F3 · Keep number drafts distinct from committed values. Test zero, both decimal separators, bounds, clear and cancellation.
- F4 · Use stable IDs in rows, validate edits before writing, recover on errors and keep navigation working.
- F5 · Inspect narrow and desktop geometry and test interaction, negative paths, pixels and mutations.

---

## File structure and dependencies

Requires [2026-12-29-10-interactive-kit.md](2026-12-29-10-interactive-kit.md). Work from the repository root. Paths below describe the planned changes. Each test excerpt names the required assertions. Use Node strict assertions for core tests and the test runner’s expect API for UI tests. Fixture helpers in a test stay local unless explicitly shared.

`studio/kit` holds reusable controls and the isolated catalog. `studio/editor` renders real projects. `prototype` passes model data and owns transactions until the v2 renderer takes over. `test/ui` and `test/quality` guard public interactions.

### Task 1: Use the kit in the graph inspector

**Files:**
- Create: `studio/editor/Inspector.tsx`, `studio/editor/inspector.css`
- Modify: `prototype/preview.js`, `prototype/style.css`, `studio/editor/main.ts`, `studio/home/main.tsx`, `prototype/editor.js`
- Test: `test/ui/inspector.cjs`

**Interfaces:**
- Consumes: Both built editor entry points, the existing object details host, graph selection and v1 entity/category/field/reference data.
- Produces: A reusable React inspector with kit controls in the graph. A stable renderer with explicit disposal, working with local projects and the granted preview. Keep the unbuilt fallback.

- [ ] **Step 1: Write the failing test**

Choose `orders.user_id` in Database. Verify rendered kit, parent, SQL type, directed FK, weight, navigation to `users.id` and back. Verify real edit, cancel, return focus, save, close, link context, untrusted text and bounded overflow on 390, 1024 and 1328. Preserve old editor, board and hover tests.

```js
await expect(panel.getByText('BIGINT',{exact:true})).toBeVisible()
await panel.getByRole('button',{name:/users\.id/}).first().click()
await expect(panel.getByRole('heading',{name:'users.id'})).toBeVisible()
```

- [ ] **Step 2: Verify the failure**

Run `npm run home:build && node test/ui/inspector.cjs && node test/ui/editor.cjs && node test/ui/board.cjs && node test/ui/hover.cjs`. Expect FAIL because the graph has a separate legacy detail panel.

- [ ] **Step 3:** Use a single typed, controlled read view with the same header, density, spacing, controls and focus styling as the edit sheet. Use a compact type icon and category, title, description, prominent Edit and Open in Wiki, labeled property/value rows, parent path and grouped linked records. Handle long names, paging and empty sections. Render supplied art, reference links, tags, quest links and history. Label incoming and outgoing directions and display weight only where meaningful.

- [ ] **Step 4:** Pass plain data, identifiers and callbacks at the graph boundary. Retain existing keyboard shortcuts, edit focus, graph navigation and filter history. Use server-independent shared exports. Preserve links in prose and reference fields. Keep existing accessible control names where possible. Dispose owned roots on unmount and handle hide/show safely.

- [ ] **Step 5:** Expose an in-memory `?kit=inspector` example using the real Database starter and the regular graph editor. Select the existing FK column when opening the example with the inspector visible. Show a temporary demo project name. Do not list, create, edit or persist any actual draft. Leaving the demo returns to the catalog. Assert no storage writes for the demo.

- [ ] **Step 6: Verify the behavior**

Run `npm run home:build && node test/ui/inspector.cjs && node test/ui/editor.cjs && node test/ui/board.cjs && node test/ui/hover.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- studio/editor/Inspector.tsx studio/editor/inspector.css prototype/preview.js prototype/style.css studio/editor/main.ts studio/home/main.tsx prototype/editor.js test/ui/inspector.cjs
git commit -m "Render project details with the shared LORE inspector" -- studio/editor/Inspector.tsx studio/editor/inspector.css prototype/preview.js prototype/style.css studio/editor/main.ts studio/home/main.tsx prototype/editor.js test/ui/inspector.cjs
```

### Task 2: Ship the interactive catalog with an editable table, selection and numeric controls

**Files:**
- Create: `studio/kit/Catalog.tsx`, `studio/kit/catalog.css`, `studio/kit/Inputs.tsx`, `studio/kit/Grid.tsx`, `studio/kit/grid.css`, `studio/kit/ColumnGrid.tsx`
- Modify: `studio/home/main.tsx`, `studio/kit/Playground.tsx`, `studio/kit/tokens.css`, `studio/kit/README.md`, `test/ui/kit.cjs`, `package.json`
- Test: `test/ui/catalog.cjs`

**Interfaces:**
- Consumes: Shared tokens, controlled fields, tags, pickers, button, pager, the standalone Home route and temporary entity playground.
- Produces: `?kit` and `?kit=overview` open the searchable working catalog. `?kit=entity` opens the retained example. A reusable controlled `Grid` and `ColumnGrid` support typed column editing without project coupling. Reusable number, checkbox, switch and radio controls.

- [ ] **Step 1: Write the failing test**

At 1328×1345 verify the first viewport has a live table, named integer and decimal inputs and grouped radio and checkbox controls. Edit names inline with Enter, Tab and Escape, change a type, key, reference and nullability, add, select, remove, undo and reset. Test blank and duplicate errors, numeric bounds, comma and dot, keyboard groups, a disabled control and a mixed checkbox. Verify search, navigation, no storage and no overflow on narrow widths.

```js
await page.goto(url+'?kit')
await expect(page.getByRole('table').first()).toBeVisible()
await expect(page.getByRole('radio').first()).toBeVisible()
```

- [ ] **Step 2: Verify the failure**

Run `npm run home:build && node test/ui/catalog.cjs && node test/ui/kit.cjs`. Expect FAIL because the only example is a single entity.

- [ ] **Step 3:** Move the original test to the entity link retaining every assertion. Build a wide, balanced dark index with the LORE mark, anchored navigation, search with clear and keyboard shortcut, reset and Home. Keep the controls in usable sections with a narrow-screen menu. Avoid placeholder categories. The entity example links back to the catalog.

- [ ] **Step 4:** Provide a dense editable table with stable row IDs, text, picker, Boolean and key cells, target selection, add, selection, removal, local undo and validation errors. Allow horizontal scrolling only inside the grid or use compact details. Expose validation to the host. Separate data model, typed handlers, reusable UI and fixtures.

- [ ] **Step 5:** Show labeled text and number fields, explicit integer and decimal modes with steppers, radio group, checkbox group with indeterminate master and switch examples in the first screen on desktop. Accept intermediate text drafts, +/- and decimal separators. Give explicit validation and cancellation without rounding away data. Use shared tokens, keyboard navigation, real controls and visible focus. Wire the catalog tests into `test:kit`.

- [ ] **Step 6:** Keep the direct in-memory `?kit=inspector` route working and link it from the catalog alongside the entity example.

- [ ] **Step 7: Verify the behavior**

Run `npm run home:build && node test/ui/catalog.cjs && node test/ui/kit.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 8: Commit**

```bash
git add -- studio/kit/Catalog.tsx studio/kit/catalog.css studio/kit/Inputs.tsx studio/kit/Grid.tsx studio/kit/grid.css studio/kit/ColumnGrid.tsx studio/home/main.tsx studio/kit/Playground.tsx studio/kit/tokens.css studio/kit/README.md test/ui/kit.cjs package.json test/ui/catalog.cjs
git commit -m "Open a live LORE component catalog with editable grid and typed inputs" -- studio/kit/Catalog.tsx studio/kit/catalog.css studio/kit/Inputs.tsx studio/kit/Grid.tsx studio/kit/grid.css studio/kit/ColumnGrid.tsx studio/home/main.tsx studio/kit/Playground.tsx studio/kit/tokens.css studio/kit/README.md test/ui/kit.cjs package.json test/ui/catalog.cjs
```

### Task 3: Expand the kit across input, navigation, overlay and feedback families

**Files:**
- Create: `studio/kit/Patterns.tsx`, `studio/kit/patterns.css`, `studio/kit/Examples.tsx`
- Modify: `studio/kit/Catalog.tsx`, `studio/kit/catalog.css`, `studio/kit/Inputs.tsx`, `studio/kit/Controls.tsx`, `studio/kit/Overlays.tsx`, `studio/kit/README.md`, `package.json`
- Test: `test/ui/patterns.cjs`

**Interfaces:**
- Consumes: Catalog sections, the existing editor controls, shared keyboard rules and focus styling.
- Produces: Usable reusable controlled inputs, actions, selection, navigation, overlays and feedback examples, indexed by name and family.

- [ ] **Step 1: Write the failing test**

Find controls with the keyboard. Check segmented groups, clear and multiselect, disabled and invalid fields, switch tabs and tree levels, invoke menu commands, dismiss a nested popover before closing its parent, test confirmation/cancel, toast and state changes, narrow navigation and reset.

```js
await page.keyboard.press('Escape')
await expect(dialog).toBeVisible()
await page.keyboard.press('Escape')
await expect(trigger).toBeFocused()
```

- [ ] **Step 2: Verify the failure**

Run `npm run home:build && node test/ui/patterns.cjs && node test/ui/catalog.cjs && node test/ui/kit.cjs`. Expect FAIL because the additional families have no live examples.

- [ ] **Step 3:** Show button variants including grouped, icon, split and segmented actions. Provide textarea, prefix/suffix, date, time, range, read-only, invalid/disabled and required examples, plus searchable multiple choice, tags and color. Reuse existing controls for pickers, presets, tags and weights.

- [ ] **Step 4:** Add interactive tabs, tree, breadcrumb and paging, working menus, tooltip, popover, confirmation and drawer. Make actions visibly meaningful. Keep focus and nested dismissals correct. Add working examples for toast, inline status and alerts, badges, progress, loading, empty, offline and error states. Include the new examples in search, the navigation and reset. Add real interaction checks to `test:kit`.

- [ ] **Step 5: Verify the behavior**

Run `npm run home:build && node test/ui/patterns.cjs && node test/ui/catalog.cjs && node test/ui/kit.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- studio/kit/Patterns.tsx studio/kit/patterns.css studio/kit/Examples.tsx studio/kit/Catalog.tsx studio/kit/catalog.css studio/kit/Inputs.tsx studio/kit/Controls.tsx studio/kit/Overlays.tsx studio/kit/README.md package.json test/ui/patterns.cjs
git commit -m "Extend the catalog with navigation, input, actions, overlays and feedback" -- studio/kit/Patterns.tsx studio/kit/patterns.css studio/kit/Examples.tsx studio/kit/Catalog.tsx studio/kit/catalog.css studio/kit/Inputs.tsx studio/kit/Controls.tsx studio/kit/Overlays.tsx studio/kit/README.md package.json test/ui/patterns.cjs
```

### Task 4: Edit the same table columns from the inspector and Wiki

**Files:**
- Create: `studio/editor/Columns.tsx`, `prototype/columns.js`
- Modify: `studio/editor/main.ts`, `studio/home/main.tsx`, `studio/editor/Inspector.tsx`, `studio/editor/inspector.css`, `studio/kit/ColumnGrid.tsx`, `studio/kit/grid.css`, `prototype/index.html`, `prototype/preview.js`, `prototype/editor.js`, `prototype/starters.js`, `core/preview.cjs`, `package.json`
- Test: `test/ui/columns.cjs`

**Interfaces:**
- Consumes: The controlled ColumnGrid, public v1 model transactions and a declarative binding by category and attribute IDs for the Database starter.
- Produces: Compact and full presentations over the same real records. Validated edits save by ID and support undo with conflict protection.

- [ ] **Step 1: Write the failing test**

Create a fresh Database, open orders and edit columns in the compact panel. Inspect the full Wiki table, add and edit a field and its FK, undo and reload. Prove IDs, other records, references, navigation and focus survive, invalid input and cancellation never publish, old drafts with sqlType remain readable and unrelated projects keep normal views.

```js
await expect(page.getByRole('table').first()).toBeVisible()
await expect(page.getByText('orders.user_id').first()).toBeVisible()
```

- [ ] **Step 2: Verify the failure**

Run `npm run home:build && node test/ui/columns.cjs && node test/ui/inspector.cjs && node test/ui/catalog.cjs`. Expect FAIL because the starter has no editable child grid in either view.

- [ ] **Step 3:** Use schema IDs and a typed binding, never guesses from display names. Support previous Database drafts and do not manufacture unavailable properties. Give new databases fields for SQL type, nullability, primary key and default with an explicit FK relationship. Keep other attributes, relations, authorship and hierarchy untouched.

- [ ] **Step 4:** Render the same controlled grid in both views with narrow rows and expandable details where space is limited. Add and edit columns, choose references and navigate to related entities. Reuse validated transactions to commit and undo, clear stale undo on other changes, preserve stable IDs, keyboard focus, active view and selection. Avoid destructive deletion for referenced project records. Cover storage and both bundles. Run the real grid suite in `test:kit`.

- [ ] **Step 5: Verify the behavior**

Run `npm run home:build && node test/ui/columns.cjs && node test/ui/inspector.cjs && node test/ui/catalog.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- studio/editor/Columns.tsx prototype/columns.js studio/editor/main.ts studio/home/main.tsx studio/editor/Inspector.tsx studio/editor/inspector.css studio/kit/ColumnGrid.tsx studio/kit/grid.css prototype/index.html prototype/preview.js prototype/editor.js prototype/starters.js core/preview.cjs package.json test/ui/columns.cjs
git commit -m "Edit database columns in the project inspector and Wiki" -- studio/editor/Columns.tsx prototype/columns.js studio/editor/main.ts studio/home/main.tsx studio/editor/Inspector.tsx studio/editor/inspector.css studio/kit/ColumnGrid.tsx studio/kit/grid.css prototype/index.html prototype/preview.js prototype/editor.js prototype/starters.js core/preview.cjs package.json test/ui/columns.cjs
```

### Task 5: Protect the catalog and real inspector paths with regression tests

**Files:**
- Modify: `test/quality/screenshots.cjs`, `test/quality/mutations.cjs`, `test/quality/mutate.cjs`, `studio/kit/README.md`
- Test: `test/ui/catalog.cjs`

**Interfaces:**
- Consumes: Catalog, inspector and shared table tests, existing visual baseline runner and isolated mutation engine.
- Produces: Reviewed screenshots for the new views and production mutations with distinct detection assertions.

- [ ] **Step 1: Write the failing test**

Exercise the desktop and narrow catalog, inspector and Wiki grid. Prove a representative visual change is rejected and real seeded regressions in numeric editing and column persistence or navigation fail the intended assertions.

```js
assert.ok(changedPixels > 0)
assert.equal(survivors.length,0)
```

- [ ] **Step 2: Verify the failure**

Run `npm run test:visual && npm run test:mutations`. Expect FAIL because the regression gates lack these views and mutations.

- [ ] **Step 3:** Add deterministic screenshots at existing widths and inspect them before accepting. Preserve existing baselines where expected. Add targeted production mutations for numeric and column behavior. Keep isolation and the existing distinctions among failure modes. Document commands, platform and cases. Commit only reviewed PNGs and the scoped code.

- [ ] **Step 4: Verify the behavior**

Run `npm run test:visual && npm run test:mutations`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 5: Commit**

```bash
git add -- test/quality/screenshots.cjs test/quality/mutations.cjs test/quality/mutate.cjs studio/kit/README.md test/ui/catalog.cjs
git commit -m "Guard catalog and inspector interactions with reviewed visual and mutation tests" -- test/quality/screenshots.cjs test/quality/mutations.cjs test/quality/mutate.cjs studio/kit/README.md test/ui/catalog.cjs
```

## Exit check

Run `npm test`, `npm run test:kit`, `npm run test:board`, `npm run test:visual`, `npm run test:mutations` and `npm run bench:board`. Check a packaged Home launch, a save and an isolated browser session. Review screenshots before approving them.
