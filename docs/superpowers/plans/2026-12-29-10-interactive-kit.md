# LORE live editor interactions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the board still during hover and ship reusable controls in the editor people are using today.

**Architecture:** Incrementally mount the React kit from the same local bundle as Home. Retain the Markdown model, existing mutation and graph APIs and standalone compatibility. This feedback milestone follows 00 immediately, before the storage work. Plan 04 extends these components.

**Tech Stack:** React, TypeScript, Lucide, CSS, Playwright, Electron

**Spec:** [LORE design · S4 and live board feedback](../specs/2026-12-29-lore-design.md)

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

- F1 · Hover never changes layout, selection, hit areas or physics.
- F2 · Preserve the current command and save paths, including existing projects and unknown data.
- F3 · Pickers have keyboard and pointer parity, controlled focus and proper dismissal.
- F4 · Check the actual board at desktop and mobile sizes in normal and reduced motion.
- F5 · Use one visual language for entity, category and attribute editing, with visible actions and useful defaults.

---

## File structure and dependencies

Requires [2026-12-29-00-baseline.md](2026-12-29-00-baseline.md). Work from the repository root. Paths below describe the planned changes. Each test excerpt names the required assertions. Use Node strict assertions for core tests and the test runner’s expect API for UI tests. Fixture helpers in a test stay local unless explicitly shared.

- `prototype/preview.js` and `prototype/style.css` own graph hover.
- `studio/kit` owns reusable typed control behavior and visual tokens. `studio/editor` adapts the live editor to those controls.
- `test/ui` drives the production browser UI with disposable projects.

### Task 1: Stabilize graph hover and focused labels

**Files:**
- Modify: `prototype/preview.js`, `prototype/style.css`
- Test: `test/ui/hover.cjs`

**Interfaces:**
- Consumes: Current board pointer, selection, layout and focus behavior.
- Produces: Paint-only hover feedback with stationary nodes, names and hit areas.

- [ ] **Step 1: Write the failing test**

Measure actual normal-motion DOM rectangles for visible captions and nodes before, during, after repeated hovers and after settling. Include near-border movements, Architecture and Story and a dense graph. Check selection is stable, linked hover feedback still works and drag works.

```js
assert.deepEqual(layoutDuring, layoutBefore)
assert.equal(selectedAfter, selectedBefore)
```

- [ ] **Step 2: Verify the failure**

Run `npm run home:build && node test/ui/hover.cjs && node test/ui/board.cjs`. Expect FAIL because hover changes the main node and reflows labels.

- [ ] **Step 3:** Separate hover highlighting from selection and label placement. Keep all existing labels stable including their font and visibility. Avoid a layout or physics restart and hit-test changes. Preserve weak link discovery, direct straight links and drag. Avoid hiding the problem with a delay.

- [ ] **Step 4:** Run the existing board suite and inspect an actual hover on the production page.

- [ ] **Step 5: Verify the behavior**

Run `npm run home:build && node test/ui/hover.cjs && node test/ui/board.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- prototype/preview.js prototype/style.css test/ui/hover.cjs
git commit -m "Keep node and label geometry stable during hover" -- prototype/preview.js prototype/style.css test/ui/hover.cjs
```

### Task 2: Use the React UI kit in the live entity editor

**Files:**
- Create: `studio/kit/tokens.css`, `studio/kit/Controls.tsx`, `studio/kit/Overlays.tsx`, `studio/editor/EntityDrawer.tsx`, `studio/editor/editor.css`
- Modify: `studio/home/main.tsx`, `prototype/editor.js`, `test/ui/board.cjs`, `test/ui/blank-board.cjs`, `test/ui/home.cjs`, `test/ui/home-electron.cjs`, `package.json`, `package-lock.json`
- Test: `test/ui/editor.cjs`

**Interfaces:**
- Consumes: Built Home bundle and existing entity data, ancestry, mutation and position semantics.
- Produces: Controlled Combobox, Field, tag chips, weight control, buttons and Drawer with shared tokens. Mount real create, edit, child and relation flows from the board, inspector and wiki.

- [ ] **Step 1: Write the failing test**

Drive the built app with keyboard and mouse. Check search/selection/dismissal of pickers, tags, nested Escape, live validation, create/edit/cancel, add or remove outgoing relation with weight, category inheritance, drafts and mobile fit. Keep unrelated tests intact.

```js
assert.equal(await drawer.locator("select").count(),0)
assert.equal(await drawer.getByRole("combobox",{name:"Category"}).count(),1)
```

- [ ] **Step 2: Verify the failure**

Run `npm run home:build && node test/ui/editor.cjs && node test/ui/board.cjs && node test/ui/blank-board.cjs && node test/ui/home.cjs && node test/ui/home-electron.cjs`. Expect FAIL because the entity editor uses a native select in a centered modal.

- [ ] **Step 3:** Create a compact, premium dark side sheet with Lucide icons, carefully spaced controls, obvious hierarchy, subtle dividers and one primary save action. Preserve board or wiki context without blurring it. Use sticky actions, an editable name, concise properties with color and icons, tag tokens, clean description and accessible history, and a compact outgoing relation editor. Keep all current fields and correct English copy. On mobile use the available width.

- [ ] **Step 4:** Use typed React primitives in studio/kit. Style both triggers and open menus, with search, no matches, arrows, Enter, Escape, focus restoration, label associations, visible focus and pointer parity. Support tag entry via comma, Enter and blur. Keep the model and save logic shared, including graph pins, selection, inheritance and unknown fields. Respect dirty guards. Use the existing locally built Home JS and CSS in browser and Electron, with standalone compatibility when unbuilt.

- [ ] **Step 5:** Run the real UI suites. Migrate affected test interactions to accessible locators preserving every existing assertion. Capture actual drawer screenshots for review.

- [ ] **Step 6: Verify the behavior**

Run `npm run home:build && node test/ui/editor.cjs && node test/ui/board.cjs && node test/ui/blank-board.cjs && node test/ui/home.cjs && node test/ui/home-electron.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- studio/kit/tokens.css studio/kit/Controls.tsx studio/kit/Overlays.tsx studio/editor/EntityDrawer.tsx studio/editor/editor.css studio/home/main.tsx prototype/editor.js test/ui/board.cjs test/ui/blank-board.cjs test/ui/home.cjs test/ui/home-electron.cjs package.json package-lock.json test/ui/editor.cjs
git commit -m "Apply the React control kit to entity editing on the live board" -- studio/kit/tokens.css studio/kit/Controls.tsx studio/kit/Overlays.tsx studio/editor/EntityDrawer.tsx studio/editor/editor.css studio/home/main.tsx prototype/editor.js test/ui/board.cjs test/ui/blank-board.cjs test/ui/home.cjs test/ui/home-electron.cjs package.json package-lock.json test/ui/editor.cjs
```

### Task 3: Use the same controls for categories and attributes

**Files:**
- Create: `studio/editor/SchemaDrawer.tsx`, `studio/kit/README.md`
- Modify: `studio/home/main.tsx`, `studio/kit/Controls.tsx`, `studio/kit/Overlays.tsx`, `studio/kit/tokens.css`, `studio/editor/editor.css`, `prototype/editor.js`, `test/ui/board.cjs`, `test/ui/blank-board.cjs`, `test/ui/home.cjs`, `test/ui/home-electron.cjs`
- Test: `test/ui/schema.cjs`

**Interfaces:**
- Consumes: The shared React components from task 2 and existing schema mutators.
- Produces: Live category, subcategory, attribute and training field forms using the same Drawer, Field and Combobox. An illustrated usage guide for the kit in English with examples.

- [ ] **Step 1: Write the failing test**

Open category creation on the board. Exercise color swatches, custom hex color, subcategory, inherited attributes, default and type changes, options, custom kinds, numeric upgrade fields and saving and reopening. Check keyboard focus and mobile width.

```js
assert.equal(await drawer.locator("select, datalist").count(),0)
assert.equal(await page.getByText("Damage",{exact:true}).count()>0,true)
```

- [ ] **Step 2: Verify the failure**

Run `npm run home:build && node test/ui/schema.cjs && node test/ui/editor.cjs && node test/ui/board.cjs && node test/ui/blank-board.cjs && node test/ui/home.cjs && node test/ui/home-electron.cjs`. Expect FAIL because legacy schema forms still use system drop-downs.

- [ ] **Step 3:** Reuse the shared controls. Use color swatches and editable hex, hierarchical category picker, grouped field list, compact field editor with type-specific defaults and chips for choices. Keep training and custom kinds, references, add or edit, inheritance, creation location and validation. Do not duplicate the model.

- [ ] **Step 4:** Provide brief component usage examples and describe the keyboard interactions. Adapt existing browser tests only where necessary and keep all regression assertions. Capture screenshots and check consistency with the entity drawer.

- [ ] **Step 5: Verify the behavior**

Run `npm run home:build && node test/ui/schema.cjs && node test/ui/editor.cjs && node test/ui/board.cjs && node test/ui/blank-board.cjs && node test/ui/home.cjs && node test/ui/home-electron.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- studio/editor/SchemaDrawer.tsx studio/kit/README.md studio/home/main.tsx studio/kit/Controls.tsx studio/kit/Overlays.tsx studio/kit/tokens.css studio/editor/editor.css prototype/editor.js test/ui/board.cjs test/ui/blank-board.cjs test/ui/home.cjs test/ui/home-electron.cjs test/ui/schema.cjs
git commit -m "Share the editor kit across categories and attributes" -- studio/editor/SchemaDrawer.tsx studio/kit/README.md studio/home/main.tsx studio/kit/Controls.tsx studio/kit/Overlays.tsx studio/kit/tokens.css studio/editor/editor.css prototype/editor.js test/ui/board.cjs test/ui/blank-board.cjs test/ui/home.cjs test/ui/home-electron.cjs test/ui/schema.cjs
```

## Exit check

Run the full browser, Electron and Node suites and inspect the built UI on the local Home server.
