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
- Create: `studio/kit/tokens.css`, `studio/kit/Controls.tsx`, `studio/kit/Overlays.tsx`, `studio/editor/EntityDrawer.tsx`, `studio/editor/editor.css`, `studio/editor/main.ts`
- Modify: `studio/home/main.tsx`, `prototype/editor.js`, `test/ui/board.cjs`, `test/ui/blank-board.cjs`, `test/ui/home.cjs`, `test/ui/home-electron.cjs`, `package.json`, `package-lock.json`, `studio/home/build.mjs`, `core/preview.cjs`, `test/library.test.cjs`, `studio/home/README.md`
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

- [ ] **Step 6:** Also build a small editor-only entry for authenticated previews. Inject it only if built, preserving standalone operation, the existing CLI routes and the separation from Home and its library. Verify the same UI on the scoped preview. Do not expose a Home or folder route to it.

- [ ] **Step 7: Verify the behavior**

Run `npm run home:build && node test/ui/editor.cjs && node test/ui/board.cjs && node test/ui/blank-board.cjs && node test/ui/home.cjs && node test/ui/home-electron.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 8: Commit**

```bash
git add -- studio/kit/tokens.css studio/kit/Controls.tsx studio/kit/Overlays.tsx studio/editor/EntityDrawer.tsx studio/editor/editor.css studio/editor/main.ts studio/home/main.tsx prototype/editor.js test/ui/board.cjs test/ui/blank-board.cjs test/ui/home.cjs test/ui/home-electron.cjs package.json package-lock.json studio/home/build.mjs core/preview.cjs test/library.test.cjs studio/home/README.md test/ui/editor.cjs
git commit -m "Apply the React control kit to entity editing on the live board" -- studio/kit/tokens.css studio/kit/Controls.tsx studio/kit/Overlays.tsx studio/editor/EntityDrawer.tsx studio/editor/editor.css studio/editor/main.ts studio/home/main.tsx prototype/editor.js test/ui/board.cjs test/ui/blank-board.cjs test/ui/home.cjs test/ui/home-electron.cjs package.json package-lock.json studio/home/build.mjs core/preview.cjs test/library.test.cjs studio/home/README.md test/ui/editor.cjs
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

### Task 4: Make the live controls directly inspectable

**Files:**
- Create: `studio/kit/Playground.tsx`, `studio/kit/playground.css`
- Modify: `studio/home/main.tsx`, `studio/kit/README.md`, `package.json`
- Test: `test/ui/kit.cjs`

**Interfaces:**
- Consumes: The live kit and editor components from tasks 2 and 3 mounted by the standalone browser launcher.
- Produces: A direct `/home/?kit` link for trying the actual editable controls in isolation with an in-memory example.

- [ ] **Step 1: Write the failing test**

Verify initial entry directly to the entity drawer, a real searchable picker, local updates and reset. Never alter the library, create a real project or require a folder. Verify Home still launches normally.

```js
await page.goto(home.url+"?kit")
await expect(page.getByRole("dialog")).toBeVisible()
```

- [ ] **Step 2: Verify the failure**

Run `npm run home:build && node test/ui/kit.cjs && node test/ui/home.cjs`. Expect FAIL because there is no direct way to try the controls without first creating a project.

- [ ] **Step 3:** Use the actual editor and shared components in a small component playground. Show a realistic Capacity service example with category, tags and the Seat ledger relation. Open this panel on entry so it can be reviewed immediately. Behind the drawer provide a restrained interactive showcase of the actual inputs, buttons and pickers, a way to reopen the panel and a link to Home. Use the same tokens, English copy and keyboard support. Identify the example as temporary. Keep this separate from authenticated and desktop project paths.

- [ ] **Step 4:** Document one URL and command to check the kit. Add a single npm script to run the new browser interaction checks including hover, schema, entity and playground.

- [ ] **Step 5: Verify the behavior**

Run `npm run home:build && node test/ui/kit.cjs && node test/ui/home.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- studio/kit/Playground.tsx studio/kit/playground.css studio/home/main.tsx studio/kit/README.md package.json test/ui/kit.cjs
git commit -m "Expose the editor UI kit as a local interactive example" -- studio/kit/Playground.tsx studio/kit/playground.css studio/home/main.tsx studio/kit/README.md package.json test/ui/kit.cjs
```

### Task 5: Keep the active board responsive while dragging and zooming

**Files:**
- Create: `bench/board.cjs`
- Modify: `prototype/preview.js`, `prototype/style.css`, `package.json`, `bench/README.md`, `test/ui/hover.cjs`
- Test: `test/ui/board-performance.cjs`

**Interfaces:**
- Consumes: Measured production board. In local Chrome the 10 s test with 200 nodes and 400 edges peaked at 33.4 ms p95, with 1,246 layouts for 430 sampled frames.
- Produces: `npm run bench:board` reports live frame percentiles, fixture size, long tasks, interactions and errors for a ten-second real gesture. A rerunnable performance check gates the live board.

- [ ] **Step 1: Write the failing test**

Use 1440×900 and real trusted input in a fresh browser context. Force 200 nodes and 400 visible edges, verify the drag really moves the node, confirm zoom also changes. Keep all geometry and hover behavior. Check p95 ≤ 25 ms and no long task > 100 ms on the reference machine. Fail on user-visible errors and missing observations.

```js
assert.equal(result.nodes,200)
assert.equal(result.edges,400)
assert.ok(result.frameP95<=25)
assert.ok(result.longestTaskMs<=100)
```

- [ ] **Step 2: Verify the failure**

Run `npm run home:build && node test/ui/board-performance.cjs && node test/ui/hover.cjs && node test/ui/board.cjs`. Expect FAIL because pointermove and force ticks schedule duplicate expensive renders and SVG updates.

- [ ] **Step 3:** Profile the actual render path. Remove redundant work when dragging, coalesce paints, avoid replacing all DOM on a frame and reduce sync layout. Preserve physics, straight lines, labels, hover, zoom anchoring and pointer accuracy. Keep DOM semantics, keyboard and reduced motion. Don’t drop data or stop interactions to meet the gate. Keep screenshot and earlier tests accurate.

- [ ] **Step 4:** Clamp hidden-node hints at boundaries and avoid double hints during focus-visible transitions from task 1. Add focused assertions. Document environment and retain real output. Keep the v2 release benchmark separate.

- [ ] **Step 5: Verify the behavior**

Run `npm run home:build && node test/ui/board-performance.cjs && node test/ui/hover.cjs && node test/ui/board.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- bench/board.cjs prototype/preview.js prototype/style.css package.json bench/README.md test/ui/hover.cjs test/ui/board-performance.cjs
git commit -m "Reduce graph layout and edge paint work during direct manipulation" -- bench/board.cjs prototype/preview.js prototype/style.css package.json bench/README.md test/ui/hover.cjs test/ui/board-performance.cjs
```

### Task 6: Protect the live kit and board with behavioral regressions and mutation testing

**Files:**
- Create: `test/quality/mutate.cjs`, `test/quality/mutations.cjs`, `test/quality/screenshots.cjs`, `test/quality/baselines`, `test/quality/README.md`
- Modify: `package.json`, `package-lock.json`
- Test: `test/quality.test.cjs`

**Interfaces:**
- Consumes: Live control kit, real production bundle, board hover, Playwright flows and pure v1 model and launcher functions.
- Produces: `npm run test:mutations` and `npm run test:visual`. Repeatable visual and functional checks with explicit reports and failures.

- [ ] **Step 1: Write the failing test**

Run the unmodified suites first. Mutation examples include changing inheritance, accepting an invalid parent, dropping weight and reflowing a label on hover. Make a temporary controlled visual change in a disposable test and prove comparison fails. Run normal comparison at least twice.

```js
assert.equal(original.exitCode,0)
assert.equal(report.survived.length,0)
assert.ok(report.killed.length>0)
assert.ok(changed.diffPixels>normal.diffPixels)
```

- [ ] **Step 2: Verify the failure**

Run `npm run home:build && node --test test/quality.test.cjs && npm run test:mutations && npm run test:visual`. Expect FAIL because there are no real mutation or screenshot checks.

- [ ] **Step 3:** Mutate production code in isolated copies or intercept only production assets in the test browser. Require real targeted tests to fail for the intended reason. Run valid, nontrivial mutants across core and UI. Distinguish kills, survivors, test process errors, syntax errors and timeouts with per-mutant evidence. Never mutate a live checkout or leave modified files behind. Provide an extensible manifest or a pinned mutation framework and support a report path. Test the runner detects survivors.

- [ ] **Step 4:** Keep approved screenshot baselines of the actual editor states at desktop and mobile widths. Use deterministic data, reduced motion, stable font/viewport, explicit per-platform strategy and narrow tolerances. Check focus, scrolling, overflow and component placement. Include Home, graph, populated editor with open picker, category fields and tags. Provide explicit baseline update separate from comparison. Save expected/actual/diff on failure. Document reproduction including platform and browser.

- [ ] **Step 5:** Run both new scripts plus the existing interaction suite. Keep any artifacts from failures out of Git. Add a test that would fail on each surviving meaningful mutant.

- [ ] **Step 6: Verify the behavior**

Run `npm run home:build && node --test test/quality.test.cjs && npm run test:mutations && npm run test:visual`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- test/quality/mutate.cjs test/quality/mutations.cjs test/quality/screenshots.cjs test/quality/baselines test/quality/README.md package.json package-lock.json test/quality.test.cjs
git commit -m "Guard live interactions with mutation and screenshot checks" -- test/quality/mutate.cjs test/quality/mutations.cjs test/quality/screenshots.cjs test/quality/baselines test/quality/README.md package.json package-lock.json test/quality.test.cjs
```

## Exit check

Run the full browser, Electron and Node suites and inspect the built UI on the local Home server. Run `npm run test:mutations`, `npm run test:visual` and record a verified unchanged originals pass and killed mutants. Run `npm run bench:board` on the production assets.
