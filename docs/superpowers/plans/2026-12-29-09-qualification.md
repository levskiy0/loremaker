# Release qualification and portability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Verify offline portability, performance, recovery, data isolation and host parity before shipping each milestone.

**Architecture:** Run cheap structural checks on every change. Execute the measured workloads on the pinned release machine and report the actual per-surface results separately from the proposed gates.

**Tech Stack:** Node test runner, Playwright, existing Electron packager, local benchmarks and CI.

**Spec:** [LORE design · All sections, especially S2 and S3](../specs/2026-12-29-lore-design.md)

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

- F1 · A clean clone with no index must restore the same graph and plans without running jobs.
- F2 · A fast mean must not hide high tail latency or failed reads.
- F3 · A long navigation session must not retain every opened entity.
- F4 · A crash or permission change during concurrent work must not leak old data.
- F5 · A packaged build must resolve local renderer assets with no dev server.

---

## File structure and dependencies

For the full release run use [2026-12-29-00-baseline.md](2026-12-29-00-baseline.md), [2026-12-29-01-markdown.md](2026-12-29-01-markdown.md), [2026-12-29-02-working-set.md](2026-12-29-02-working-set.md), [2026-12-29-03-local-search.md](2026-12-29-03-local-search.md), [2026-12-29-04-react-studio.md](2026-12-29-04-react-studio.md), [2026-12-29-05-linked-views.md](2026-12-29-05-linked-views.md), [2026-12-29-06-agent-planning.md](2026-12-29-06-agent-planning.md), [2026-12-29-07-domain-views.md](2026-12-29-07-domain-views.md), [2026-12-29-08-operations.md](2026-12-29-08-operations.md). Apply earlier checks when their prerequisites land. Work from the repository root. Paths below describe the planned changes. Each test excerpt names the required assertions. Use Node strict assertions for core tests and the test runner’s expect API for UI tests. Fixture helpers in a test stay local unless explicitly shared.

- `bench/host.cjs`, `bench/studio.cjs` and `bench/gates.cjs` own repeatable measurements. `test/release-*.test.cjs` own structural gates.
- `test/ui/release.spec.ts` covers full workflows. `desktop/package.cjs` includes the shared renderer. `.github/workflows/quality.yml` runs offline fixtures after dependency installation.
- Apply tasks incrementally. The full release command includes package-specific tests after build. The host benchmark can run after 02 and includes support evidence once 06 lands. Frontend checks start after 04. Enable each later scenario as its dependency ships. Run the full matrix only after both 07 and 08. Keep the optional inference profile separate.
- `test/packaging/offline.test.cjs` runs after packaging only. `test/release-language.test.cjs` covers English delivery and legacy input compatibility.

### Task 1: Restore an independently portable project

**Files:**
- Create: `test/fixtures/portable.cjs`
- Test: `test/release-portable.test.cjs`

**Interfaces:**
- Consumes: `initProject`, `importV1`, `openSession`, `propose` and `observe` from the relevant milestone.
- Produces: `portable(root):Promise<{refs,sheets,assets,proposals,contentHash}>` fixture and clone comparison.

- [ ] **Step 1: Write the failing test**

Name the case `fresh machine with only Markdown and assets`. Copy the approved file families to an unconfigured temp host, rebuild indexes, relink a second project explicitly, restore drafts and assert no provider calls. F1.

```js
assert.deepEqual(copy.refs,original.refs)
assert.deepEqual(copy.sheets,original.sheets)
assert.deepEqual(copy.proposals,original.proposals)
assert.equal(copy.contentHash,original.contentHash)
assert.equal(commandsSent,0)
assert.deepEqual(copy.assets,original.assets)
assert.equal(automaticRuns,0)
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/release-portable.test.cjs`. Expect FAIL because no cross-host portability contract is tested.

- [ ] **Step 3:** Implement `portable` in `test/fixtures/portable.cjs` using the shop example, a linked project, a pending patch a disconnected widget, two cross-linked graph sheets, reusable images, a support scenario and two subjects with different stored ranks. Add a deleted-index variant, compare canonical IDs and body bytes, and prove that recovered documents never carry grants or execute action records.

- [ ] **Step 4: Verify the behavior**

Run `node --test test/release-portable.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 5: Commit**

```bash
git add -- test/fixtures/portable.cjs test/release-portable.test.cjs
git commit -m "Verify Markdown-only transfer and cold restoration" -- test/fixtures/portable.cjs test/release-portable.test.cjs
```

### Task 2: Enforce host and search budgets

**Files:**
- Create: `bench/host.cjs`, `bench/gates.cjs`
- Modify: `package.json`, `bench/README.md`
- Test: `test/release-budgets.test.cjs`

**Interfaces:**
- Consumes: `writeCorpus`, `measure`, `summarize`, `Session`, real MCP client and S2 metrics.
- Produces: `runHost(size,clients):Promise<Report>` and `gate(report,profile):{ok,failures:string[]}`. Each metric records name, unit, sample count and percentiles.

- [ ] **Step 1: Write the failing test**

Name the case `tail breach with a passing average`. Supply 94 fast samples plus 6 slow lexical samples, missing warmup data, one request failure and a clean threshold case. F2.

```js
assert.ok(!gate(slowTail,'L').ok)
assert.ok(!gate(withOneError,'L').ok)
assert.ok(!gate(missingMetric,'L').ok)
assert.ok(gate(exactBoundary,'L').ok)
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/release-budgets.test.cjs`. Expect FAIL because there is no qualification command or gate logic.

- [ ] **Step 3:** Implement `runHost` in `bench/host.cjs` for fresh builds, one and four readers, real MCP, lexical search, ID, scoped pages, graph, edits and cancellation. Record wall time, RSS, bytes, body reads, reparses, failed calls and environment per S2. Exclude only the declared warmups. For the single-field edit trial exclude full rebuilds. Separately report a category-only change affecting 500 descendants and fail on any descendant Markdown write.

- [ ] **Step 4:** Implement `gate` in `bench/gates.cjs` from the exact S2 table and sample counts. Separate PR structural checks from machine-specific release targets and optional S3 decisions. Define `qualify` in `package.json` and document JSON reports in `bench/README.md`.

- [ ] **Step 5: Verify the behavior**

Run `node --test test/release-budgets.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- bench/host.cjs bench/gates.cjs package.json bench/README.md test/release-budgets.test.cjs
git commit -m "Enforce measured query import and memory budgets" -- bench/host.cjs bench/gates.cjs package.json bench/README.md test/release-budgets.test.cjs
```

### Task 3: Measure real interactions and races

**Files:**
- Create: `bench/studio.cjs`, `test/ui/release.spec.ts`
- Modify: `bench/gates.cjs`, `core/session.cjs`
- Test: `test/release-race.test.cjs`

**Interfaces:**
- Consumes: `runHost`, `gate`, `studio` browser/Electron fixture, `recover`, `decide`, `reconcile` and fake providers.
- Produces: `runStudio(size,host):Promise<Report>` and `raceReport(root):Promise<{leaks,duplicateEffects,conflicts}>` in the race test.

- [ ] **Step 1: Write the failing test**

Name the cases `thousand navigations` and `revoke during read`. Open and switch 1,000 refs, drag for 10 s, pause a reader, revoke, resume and interrupt a writer between installs with an outstanding action. F3–F4. Create 100 sheets. During the 1,000 visits, alternate between an image-heavy graph, a virtual table and linked shortcuts. Check one active simulation and that a disabled scenario never runs.

```js
assert.ok(report.growthMiB<=32)
assert.ok(report.frameP95<=25)
assert.ok(report.longestTaskMs<=100)
assert.deepEqual([race.leaks,race.duplicateEffects],[0,0])
assert.ok(race.conflicts>=1)
assert.ok(report.activeScenes<=1 && report.activeLayoutWorkers<=1)
assert.ok(report.thumbnailBytes<=16777216)
assert.equal(report.automaticRuns,0)
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/release-race.test.cjs && npm run studio:build && npx playwright test test/ui/release.spec.ts`. Expect FAIL because there is no repeatable end-to-end stress test.

- [ ] **Step 3:** Measure open, navigation, UI task times, first selectable frame, transferred bytes and renderer process RSS in `bench/studio.cjs` using an instrumented test launch. Feed results to `bench/gates.cjs`. Compare growth at steps 100 and 1,000 after equal settling intervals. Report each open and idle scene, thumbnail bytes, dropped stale frames, inactive subscriptions and accidental executions. Exclude inactive scenes and histories from the simulation.

- [ ] **Step 4:** Implement the coordinated race in `test/release-race.test.cjs`. Gate delivery in `core/session.cjs` on the latest epoch and fail closed if a journal is outstanding. Exercise revoked graph, search, export and history surfaces through `test/ui/release.spec.ts`.

- [ ] **Step 5: Verify the behavior**

Run `node --test test/release-race.test.cjs && npm run studio:build && npx playwright test test/ui/release.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- bench/studio.cjs test/ui/release.spec.ts bench/gates.cjs core/session.cjs test/release-race.test.cjs
git commit -m "Measure interactions under concurrent edits and revocation" -- bench/studio.cjs test/ui/release.spec.ts bench/gates.cjs core/session.cjs test/release-race.test.cjs
```

### Task 4: Ship the same editor and examples in both hosts

**Files:**
- Create: `.github/workflows/quality.yml`, `docs/release-checks.md`, `test/ui/examples.spec.ts`, `docs/example-tour.md`
- Modify: `desktop/package.cjs`, `desktop/main.cjs`, `core/preview.cjs`, `package.json`, `test/quality/mutations.cjs`, `test/quality/screenshots.cjs`, `test/quality/baselines`, `studio/home/Home.tsx`
- Test: `test/packaging/offline.test.cjs`

**Interfaces:**
- Consumes: `studio:build`, packaged CLI, `test/hosts.test.cjs`, v1 import and both v2 host paths.
- Produces: `smokePackage(bundlePath):Promise<{assetsOk,tools,ready,errors}>` in the package test and `npm run package` producing a self-contained local build.

- [ ] **Step 1: Write the failing test**

Name the case `start without a development server`. Test a path with spaces, v1 local copy, clean v2 launch with no model, browser preview, command-line validation, indexed search and packaged MCP. F5. Include collection thumbnails, two linked sheets and a disabled progression project in the v2 smoke case. Assert each demo loads offline into an isolated copy, can be changed, reopened through both hosts and has navigable compact and Wiki presentations.

```js
assert.equal(result.assetsOk,true)
assert.equal(result.tools,7)
assert.ok(result.ready)
assert.deepEqual(result.errors,[])
```

- [ ] **Step 2: Verify the failure**

Run `npm run package && node --test test/packaging/offline.test.cjs && npx playwright test test/ui/examples.spec.ts && npm run test:mutations && npm run test:visual`. Expect FAIL because the package omits the new studio renderer.

- [ ] **Step 3:** Build the studio before packaging, copy the hashed assets and templates into explicit resources in `desktop/package.cjs`, and resolve only those resources in `desktop/main.cjs` and `core/preview.cjs`. Keep the existing signing verification and legacy CLI smoke test. Exercise packaged local image decoding in addition to Markdown loading.

- [ ] **Step 4:** Add the packaged launch fixture in `test/packaging/offline.test.cjs`, the standard no-network-after-install workflow in `.github/workflows/quality.yml` and release instructions in `docs/release-checks.md`. Exercise S on PRs and M/L on the reference runner. A missing optional model must be reported, not fetched.

- [ ] **Step 5:** Expose four complete example projects from Home. Let the user make a fresh, independent copy of each in both hosts. Keep originals immutable. Provide an English tour with UI actions and expected outcomes. Include cross-view tests for every row of S8. Retain the original empty project flow.

- [ ] **Step 6:** Extend mutation tests to exercise inherited defaults, field origins, FK targeting, quest gates, permissions, accounting reconciliation, stale data, edit races and response selection. Gate the quality workflow on unmodified suites, meaningful mutant outcomes and approved screenshots of each example. Record OS, font and browser versions, artifacts and explicit triage rules. Automate the usability checks in S8 alongside semantic and time-budget checks.

- [ ] **Step 7: Verify the behavior**

Run `npm run package && node --test test/packaging/offline.test.cjs && npx playwright test test/ui/examples.spec.ts && npm run test:mutations && npm run test:visual`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 8: Commit**

```bash
git add -- .github/workflows/quality.yml docs/release-checks.md test/ui/examples.spec.ts docs/example-tour.md desktop/package.cjs desktop/main.cjs core/preview.cjs package.json test/quality/mutations.cjs test/quality/screenshots.cjs test/quality/baselines studio/home/Home.tsx test/packaging/offline.test.cjs
git commit -m "Package and verify the offline editor across both hosts" -- .github/workflows/quality.yml docs/release-checks.md test/ui/examples.spec.ts docs/example-tour.md desktop/package.cjs desktop/main.cjs core/preview.cjs package.json test/quality/mutations.cjs test/quality/screenshots.cjs test/quality/baselines studio/home/Home.tsx test/packaging/offline.test.cjs
```

### Task 5: Complete the English repository and retain legacy input compatibility

**Files:**
- Create: `test/fixtures/legacy-copy.cjs`, `docs/legacy-compatibility.md`
- Modify: `README.md`, `architecture.md`, `cards.md`, `first-world.md`, `interface.md`, `quests.md`, `references.md`, `sea-of-glass.md`, `workspace.md`, `prototype/FORMAT.md`, `prototype/README.md`, `prototype/index.html`, `prototype/editor.js`, `prototype/preview.js`, `prototype/host.js`, `prototype/folder.js`, `prototype/game.js`, `prototype/lore.js`, `prototype/world.js`, `prototype/style.css`, `prototype/editor.css`, `core/project.cjs`, `core/preview.cjs`, `desktop/main.cjs`, `bin/lore.cjs`, `mcp/server.cjs`, `prototype/project.test.js`, `test/hosts.test.cjs`, `examples/approval`, `examples/sea-of-glass`, `sketches/README.md`, `sketches/prompts.md`, `sketches/archive/prompts.md`, `sketches/wiki/prompts.md`
- Test: `test/release-language.test.cjs`

**Interfaces:**
- Consumes: `importV1`, legacy `Lore.unpack`, `Lore.pack` and packaged compatibility tests.
- Produces: `legacyCopy(dir):Promise<string>` in the test fixture and English distribution assets. Keep the legacy format reader compatible.

- [ ] **Step 1: Write the failing test**

Name the case `legacy metadata and user prose`. Read localized headers, kinds, booleans, game modes and non-English titles. Assert articles stay byte-identical and the rebuilt demo matches the English disk sample. Scan translatable UI and docs separately from legacy input fixtures.

```js
assert.equal(importedBody,originalBody)
assert.equal(importedFlag,true)
assert.deepEqual(englishDemoFiles,packedDemo)
assert.deepEqual(untranslatedInterfaceStrings,[])
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/release-language.test.cjs`. Expect FAIL because the current distribution contains localized UI and example strings.

- [ ] **Step 3:** Create `legacyCopy` in `test/fixtures/legacy-copy.cjs` before updating samples. Extend `prototype/lore.js` to recognize legacy structural labels and booleans only in their schema positions. Cover this in `prototype/project.test.js` and `test/hosts.test.cjs`.

- [ ] **Step 4:** Translate first-party copy, labels, messages and bundled example content in the listed source and example paths. Regenerate the game documents from `prototype/world.js` and preserve IDs, predicates and assets. Keep localized input aliases confined to compatibility data.

- [ ] **Step 5:** Update the listed English entry and design documents, preserve links and credits, and identify legacy sketches and PDF for a separate editorial review. Handle any original-language pixels in a separate reviewed visual pass, without deleting history. Document boundaries in `docs/legacy-compatibility.md`.

- [ ] **Step 6: Verify the behavior**

Run `node --test test/release-language.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- test/fixtures/legacy-copy.cjs docs/legacy-compatibility.md README.md architecture.md cards.md first-world.md interface.md quests.md references.md sea-of-glass.md workspace.md prototype/FORMAT.md prototype/README.md prototype/index.html prototype/editor.js prototype/preview.js prototype/host.js prototype/folder.js prototype/game.js prototype/lore.js prototype/world.js prototype/style.css prototype/editor.css core/project.cjs core/preview.cjs desktop/main.cjs bin/lore.cjs mcp/server.cjs prototype/project.test.js test/hosts.test.cjs examples/approval examples/sea-of-glass sketches/README.md sketches/prompts.md sketches/archive/prompts.md sketches/wiki/prompts.md test/release-language.test.cjs
git commit -m "Complete English project material and preserve multilingual input" -- test/fixtures/legacy-copy.cjs docs/legacy-compatibility.md README.md architecture.md cards.md first-world.md interface.md quests.md references.md sea-of-glass.md workspace.md prototype/FORMAT.md prototype/README.md prototype/index.html prototype/editor.js prototype/preview.js prototype/host.js prototype/folder.js prototype/game.js prototype/lore.js prototype/world.js prototype/style.css prototype/editor.css core/project.cjs core/preview.cjs desktop/main.cjs bin/lore.cjs mcp/server.cjs prototype/project.test.js test/hosts.test.cjs examples/approval examples/sea-of-glass sketches/README.md sketches/prompts.md sketches/archive/prompts.md sketches/wiki/prompts.md test/release-language.test.cjs
```

## Exit check

Run `npm test`, `npm run test:ui`, `npm run test:browser`, `npm run kit:build`, `npm run package`, `node --test test/packaging/offline.test.cjs` and `npm run qualify -- --size L`. Require a versioned report with no missing mandatory measurements, zero errors and explicit optional-model availability. Keep the decision record and thresholds in English. Any failed gate needs a fix or an explicitly reviewed budget change. Run all four examples, `npm run test:mutations` and `npm run test:visual` on the release candidate. Require zero unexplained survivors, no invalid baseline and no unexplained screenshot differences.
