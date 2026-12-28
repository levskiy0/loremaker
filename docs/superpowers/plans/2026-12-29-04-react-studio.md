# React studio and product UI kit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open an empty project in either host, create a schema and edit the same object through graph, wiki and grid.

**Architecture:** A typed session bridge supplies small pages to React. A shared accessible component kit supplies dialogs, inputs and navigation. Keep the existing direct-file route for legacy projects.

**Tech Stack:** React, TypeScript, Vite, Radix primitives, Lucide, Storybook, Vitest, Testing Library and Playwright.

**Spec:** [LORE design · S4, S1, S2](../specs/2026-12-29-lore-design.md)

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

- F1 · Keyboard navigation must restore focus after nested menus and Escape.
- F2 · No selected entity must be valid on launch and after deleting the last object.
- F3 · Creating a type inline must preserve the caller’s unsaved fields.
- F4 · Switching views during an external edit must not discard a draft.
- F5 · Untrusted article text must not run HTML, scripts or commands.

---

## File structure and dependencies

Requires [2026-12-29-02-working-set.md](2026-12-29-02-working-set.md), [2026-12-29-03-local-search.md](2026-12-29-03-local-search.md), [2026-12-29-10-interactive-kit.md](2026-12-29-10-interactive-kit.md). Work from the repository root. Paths below describe the planned changes. Each test excerpt names the required assertions. Use Node strict assertions for core tests and the test runner’s expect API for UI tests. Fixture helpers in a test stay local unless explicitly shared.

- `studio/kit/` and `.storybook/` own the catalog. `studio/main.tsx` and `studio/host.ts` bind the window to the existing session.
- `studio/schema/` owns the type builder, category editor, relation definitions and review. `studio/entities/` owns record forms and reading surfaces.
- `studio/views/Neighborhood.tsx` is the first accessible local graph, extended in 05. `test/ui/` holds component and browser tests.
- Keep the v2 frontend bundle in `dist/studio` during development, copy it as an explicit packaged resource in 09. No CDN or runtime install. Tests ending in `.tsx` use Vitest with jsdom. Tests ending in `.spec.ts` use the Playwright fixture created in task 2.

### Task 1: Ship the component catalog

**Files:**
- Create: `studio/kit/Collection.tsx`, `studio/kit/Kit.stories.tsx`, `.storybook/main.ts`, `vite.config.ts`, `tsconfig.json`
- Modify: `package.json`, `package-lock.json`, `studio/kit/tokens.css`, `studio/kit/Controls.tsx`, `studio/kit/Overlays.tsx`
- Test: `test/ui/kit.test.tsx`

**Interfaces:**
- Consumes: S4 control behaviors and React controlled props. Add pinned dependencies and the Vitest runner when writing this first test.
- Produces: `Combobox<T>({value,options,onChange})`, `MultiSelect`, `Field`, `Dialog`, `Drawer`, `Menu`, `Tree`, `Grid` and `Feedback` with labeled controls and controlled open/change props.

- [ ] **Step 1: Write the failing test**

Name the case `keyboard only nested picker`. Tab to the parent dialog, filter 30 categories, select with Enter and close one layer at a time. Cover empty, error, loading and reduced-motion stories. F1.

```js
expect(activeOption).toHaveAccessibleName('Databases')
expect(document.activeElement).toBe(dialogTrigger)
expect(screen.queryByRole('dialog')).toBeNull()
```

- [ ] **Step 2: Verify the failure**

Run `npx vitest run test/ui/kit.test.tsx`. Expect FAIL because the controlled picker and focus restoration are missing.

- [ ] **Step 3:** Add the TypeScript, Vite, Vitest and Storybook settings in the listed config files. Define `studio:build`, `kit:build` and `test:ui` with `vitest run test/ui/*.test.tsx`. Build UI assets locally and isolate browser tests.

- [ ] **Step 4:** Extend the dark tokens, inputs and overlays from the live editor in plan 10. Preserve the working keyboard and form behavior. Add the remaining S4 input, feedback and collection families in `Controls.tsx` and `Collection.tsx`.

- [ ] **Step 5:** Implement focus ownership and dismissal in `Overlays.tsx`. Add default, active, disabled, invalid, offline, stale and empty variants to `Kit.stories.tsx`.

- [ ] **Step 6: Verify the behavior**

Run `npx vitest run test/ui/kit.test.tsx`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- studio/kit/Collection.tsx studio/kit/Kit.stories.tsx .storybook/main.ts vite.config.ts tsconfig.json package.json package-lock.json studio/kit/tokens.css studio/kit/Controls.tsx studio/kit/Overlays.tsx test/ui/kit.test.tsx
git commit -m "Build the accessible LORE component catalog" -- studio/kit/Collection.tsx studio/kit/Kit.stories.tsx .storybook/main.ts vite.config.ts tsconfig.json package.json package-lock.json studio/kit/tokens.css studio/kit/Controls.tsx studio/kit/Overlays.tsx test/ui/kit.test.tsx
```

### Task 2: Start with an empty project

**Files:**
- Create: `studio/index.html`, `studio/main.tsx`, `studio/host.ts`, `studio/ProjectShell.tsx`, `playwright.config.ts`, `test/ui/session.ts`
- Modify: `core/preview.cjs`, `desktop/main.cjs`, `bin/lore.cjs`, `package.json`, `prototype/editor.js`
- Test: `test/ui/empty.spec.ts`

**Interfaces:**
- Consumes: `openSession` from 02, `initProject` from 01, `Dialog` and `Drawer`. Add Playwright configuration and a temporary project fixture with this test.
- Produces: `connectHost():Promise<SessionClient>` exposing the same request shapes as Session. `ProjectShell({client})`. `studio({host,root})` test fixture launches loopback or Electron against a disposable root.

- [ ] **Step 1: Write the failing test**

Name the case `manifest only`. Assert no sample, game tabs or invalid inspector. Check rename/save, access a previously chosen root and simulate returning to zero results. F2.

```js
await expect(page.getByRole('button',{name:'Create category'})).toBeVisible()
await expect(page.getByText('Sea of Glass')).toHaveCount(0)
await expect(page.getByRole('tab',{name:'Quests'})).toHaveCount(0)
expect(await fixture.markdownFiles()).toEqual(['project.md'])
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/empty.spec.ts`. Expect FAIL because first launch opens a sample instead of a blank v2 project.

- [ ] **Step 3:** Implement the typed bridge in `studio/host.ts` with validation, request cancellation, latest-request checks and session teardown. Build entry, project switcher, command palette and blank states in `studio/index.html`, `main.tsx` and `ProjectShell.tsx`.

- [ ] **Step 4:** Serve allowlisted build assets in `core/preview.cjs` and choose the correct version in `desktop/main.cjs` and `bin/lore.cjs`. Blank first launch uses a private user project folder. Preserve explicit paths, existing drafts and last-project reopening. Offer examples only on request, including a clear legacy choice in `prototype/editor.js`.

- [ ] **Step 5:** Configure `test:browser` in `package.json` for the two disposable host fixtures in `playwright.config.ts` and `test/ui/session.ts`. Assert no network access except authenticated loopback.

- [ ] **Step 6:** Reuse `studio/home/Home.tsx` from plan 00 as the project entry for an ordinary launch, with the v2 session adapter. A direct selected path opens its editor immediately. From Home a new blank project creates only the manifest. Keep recent and starred metadata private to the host. Use the common project launcher instead of introducing a second project dashboard.

- [ ] **Step 7: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/empty.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 8: Commit**

```bash
git add -- studio/index.html studio/main.tsx studio/host.ts studio/ProjectShell.tsx playwright.config.ts test/ui/session.ts core/preview.cjs desktop/main.cjs bin/lore.cjs package.json prototype/editor.js test/ui/empty.spec.ts
git commit -m "Open blank projects in the shared React editor" -- studio/index.html studio/main.tsx studio/host.ts studio/ProjectShell.tsx playwright.config.ts test/ui/session.ts core/preview.cjs desktop/main.cjs bin/lore.cjs package.json prototype/editor.js test/ui/empty.spec.ts
```

### Task 3: Design fields, types and relations

**Files:**
- Create: `studio/schema/TypeBuilder.tsx`, `studio/schema/CategoryEditor.tsx`, `studio/schema/RelationEditor.tsx`, `studio/schema/SchemaReview.tsx`
- Modify: `studio/ProjectShell.tsx`, `studio/kit/Kit.stories.tsx`
- Test: `test/ui/schema.spec.ts`

**Interfaces:**
- Consumes: `SessionClient.preview(ops,base)`, `commit(reviewId)`, `Diff` and field resolution in 01.
- Produces: `TypeBuilder({draft,onSave})`, `CategoryEditor({category,client})`, `RelationEditor({draft,onSave})` and `SchemaReview({diff,onConfirm})`.

- [ ] **Step 1: Write the failing test**

Name the case `Money from within a new product`. Add a composite inline with two nested fields, reorder, preview, cancel a definition edit, inspect inheritance and save purchase and selling price. F3. Verify inherited fields show the definition origin.

```js
await expect(callerName).toHaveValue('Purchase price')
await expect(preview).toHaveText('1,250.00 USD')
expect(await fixture.revisionAfterCancel()).toBe(beforeReview)
expect(await fixture.typeCount('money')).toBe(1)
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/schema.spec.ts`. Expect FAIL because schema authoring is unavailable.

- [ ] **Step 3:** Implement Fields, Appearance, Validation and Usages in `TypeBuilder.tsx`. Support nested lists, maps, references and enum options. Display templates interpolate permitted field paths only. Preserve nested unsaved drafts by caller ID.

- [ ] **Step 4:** In `CategoryEditor.tsx` implement parent, local fields, bundles, allowed child categories, renderer hint and inherited source links. Add directional endpoints, inverse label, weight and custom edge fields in `RelationEditor.tsx`.

- [ ] **Step 5:** Mount the editors from `studio/ProjectShell.tsx`. In `SchemaReview.tsx` separate blocking definition errors from inherited value warnings, show a paged usage list and require confirmation of the definition change. Add real form states to the catalog.

- [ ] **Step 6: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/schema.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- studio/schema/TypeBuilder.tsx studio/schema/CategoryEditor.tsx studio/schema/RelationEditor.tsx studio/schema/SchemaReview.tsx studio/ProjectShell.tsx studio/kit/Kit.stories.tsx test/ui/schema.spec.ts
git commit -m "Author visual composite types and review schema changes" -- studio/schema/TypeBuilder.tsx studio/schema/CategoryEditor.tsx studio/schema/RelationEditor.tsx studio/schema/SchemaReview.tsx studio/ProjectShell.tsx studio/kit/Kit.stories.tsx test/ui/schema.spec.ts
```

### Task 4: Edit and navigate a single source of truth

**Files:**
- Create: `studio/entities/Inspector.tsx`, `studio/entities/Fields.tsx`, `studio/entities/Wiki.tsx`, `studio/entities/Table.tsx`, `studio/entities/Drafts.ts`, `studio/views/Neighborhood.tsx`, `studio/entities/Presentation.tsx`
- Modify: `studio/ProjectShell.tsx`, `studio/kit/Kit.stories.tsx`
- Test: `test/ui/author.spec.ts`

**Interfaces:**
- Consumes: `SessionClient`, `Summary`, `Window`, `section`, `search`, `Schema.fields`, `Ref` and `Diff`.
- Produces: `Inspector({refId,client})`, `Fields({schema,values,onChange})`, `Wiki`, `Table` and `Neighborhood` share `{selection,onSelect,client}`. `drafts.put(ref,base,patch)` and `drafts.read(ref)` preserve local edits.

- [ ] **Step 1: Write the failing test**

Name the case `one key across three views`. Create categories, a child, two objects and one weighted link. Switch tabs, insert script-like article text, edit externally, exercise save, reload and parent field controls. F4–F5. Resolve an incompatible damage value with both edit and reset paths. Preserve a still-unresolved override on a different record.

```js
expect(await fixture.entityCount()).toBe(2)
expect(await fixture.linkCount()).toBe(1)
await expect(page.getByText('External changes')).toBeVisible()
await expect(draft).toHaveValue('Unsaved')
expect(scriptExecutions).toBe(0)
expect(await fixture.uneditedOverride()).toBe(150)
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/author.spec.ts`. Expect FAIL because the v2 surfaces do not share entity selection.

- [ ] **Step 3:** Implement generated editors, tags, reference lookup, ordered children, outgoing link attributes and source locations in `Fields.tsx` and `Inspector.tsx`. Store per-ref revisions, local undo/redo and spill protection after eight edits in `Drafts.ts`. Display the definition origin, explicit override indicator and `Needs review` with the unchanged raw value. Offer `Set value` or `Use default`. Never submit an untouched field merely because it was rendered.

- [ ] **Step 4:** Build lazy nested Wiki tree, backlinks, escaped Markdown and source edit in `Wiki.tsx`. Use windowed keyboard editing in `Table.tsx`. Provide a bounded two-hop neighborhood and accessible list in `Neighborhood.tsx`.

- [ ] **Step 5:** Mount Graph, Table, Wiki, global search and drawer in `studio/ProjectShell.tsx`. Subscribe to deltas, refresh clean IDs and show conflicts for dirty ones. Catalog the inspector, tag picker and error states.

- [ ] **Step 6:** Expose a visible `+ Create` button and context actions for the selected entity. Use the board actions from plan 00 task 3, surface accessible alternatives in the list and author empty projects without a placeholder.

- [ ] **Step 7:** Use one presentation resolver for compact inspector and full Wiki. Keep the same record identity, permissions, current sub-selection and source in both. Support a default article, typed property list, child rows, relationship summary and preview of the active presentation. Each inspector has Edit, Open in Wiki and Locate in graph. The Wiki expands the same content with breadcrumbs, a linked table of contents where useful, children, backlinks and source. Add domain bindings with declarative metadata in 07 and 08. Test focus and back navigation with a pending draft.

- [ ] **Step 8: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/author.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 9: Commit**

```bash
git add -- studio/entities/Inspector.tsx studio/entities/Fields.tsx studio/entities/Wiki.tsx studio/entities/Table.tsx studio/entities/Drafts.ts studio/views/Neighborhood.tsx studio/entities/Presentation.tsx studio/ProjectShell.tsx studio/kit/Kit.stories.tsx test/ui/author.spec.ts
git commit -m "Share typed entity editing across graph wiki and table" -- studio/entities/Inspector.tsx studio/entities/Fields.tsx studio/entities/Wiki.tsx studio/entities/Table.tsx studio/entities/Drafts.ts studio/views/Neighborhood.tsx studio/entities/Presentation.tsx studio/ProjectShell.tsx studio/kit/Kit.stories.tsx test/ui/author.spec.ts
```

## Exit check

Run `npm run studio:build`, `npm run kit:build`, `npm run test:ui`, `npm run test:browser` and `npm test`. Expect a blank-to-saved flow on both hosts and no failures from the legacy suite. Templates and optional features remain hidden until 07. Saving named sheets arrives in 05. The first install must work with no model.
