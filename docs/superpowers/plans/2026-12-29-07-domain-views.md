# Reusable scenarios, progression and templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a project enable visual flows and progression independently while retaining a single set of graph and editing tools.

**Architecture:** Ordinary categories, entities, child rows and relations describe the domain. A typed interpreter runs an explicit scenario against separate session state. Progression reuses its condition evaluator and can run on its own.

**Tech Stack:** Markdown and YAML, Node.js, React, TypeScript, node:test, Playwright.

**Spec:** [LORE design · S1, S5, S5a, S6](../specs/2026-12-29-lore-design.md)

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

- F1 · Duplicating a template or switching a module off must leave authored records intact.
- F2 · Reusing the same label for two columns must not detach their row endpoints.
- F3 · A missing input, invalid override or deliberate loop must never trigger an unintended branch.
- F4 · Opening a sheet, retrying a choice or replaying a test must never emit an external action.
- F5 · Ranks, requirements and one-time rewards must stay independent for different subjects.

---

## File structure and dependencies

Requires [2026-12-29-05-linked-views.md](2026-12-29-05-linked-views.md), [2026-12-29-06-agent-planning.md](2026-12-29-06-agent-planning.md). Work from the repository root. Paths below describe the planned changes. Each test excerpt names the required assertions. Use Node strict assertions for core tests and the test runner’s expect API for UI tests. Fixture helpers in a test stay local unless explicitly shared.

- `core/templates/apply.cjs` and `studio/schema/Templates.tsx` apply data-only packages. `studio/Features.tsx` selects project capabilities. `templates/*.md` carry labels, icons, schemas, view rules and examples.
- `core/scenarios/conditions.cjs` evaluates typed expressions. `core/scenarios/definition.cjs` validates reusable flows. `core/scenarios/run.cjs` handles bounded sessions. `studio/views/Flow.tsx` edits and steps through definitions on a sheet.
- `core/progression/tree.cjs` derives and checks ranks for any subject. `studio/views/Progression.tsx` is shared by character, training and certification examples. `studio/views/Schedule.tsx` handles board and timeline modes.
- `test/domain-*.test.cjs` exercise model contracts. `test/ui/*.spec.ts` exercise real shared controls. No template loads code, brings its own renderer or declares a new machine permission.
- `Expr` combines typed `eq,gt,gte,lt,lte,all,any` over declared inputs, literal values, field refs, completion refs and rank refs. `Truth` is true, false or unknown. `Run` holds session ID, definition ref, observed revision, subject, mode, step ID, variables, stack, status, trace and completed actions. A `Progress` value is bound to a subject and tree with integer points, ranks and completed milestone IDs.

### Task 1: Install data-only templates and enable project capabilities

**Files:**
- Create: `core/templates/apply.cjs`, `studio/schema/Templates.tsx`, `templates/shop.md`, `templates/design-system.md`, `studio/Features.tsx`
- Modify: `studio/ProjectShell.tsx`, `core/session.cjs`
- Test: `test/domain-template.test.cjs`

**Interfaces:**
- Consumes: `Schema`, `previewPatch`, `Ref` and `View`.
- Produces: `exportTemplate(selection,scope):Template`, `planImport(template,project,params):Promise<Diff>` and `Features({client,modules})`. A template has an ID, parameters, declarations, optional sample records and sheet rules.

- [ ] **Step 1: Write the failing test**

Name the case `repeat install and toggle features`. Import twice into a blank project, edit a key, reject executable input and credentials. Test the four combinations of Scenarios and Progression. Confirm imports never grant permissions and toggles change only project.md. F1.

```js
assert.equal(second.counts.created,0)
assert.equal(drift.issues[0].code,'LOCAL_CHANGE')
assert.equal(blank.objects.length,0)
assert.ok(!serialized.includes(localToken))
assert.deepEqual(moduleCounts,[0,1,1,2])
assert.deepEqual(togglePaths,['project.md'])
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/domain-template.test.cjs`. Expect FAIL because no declarative template importer is available.

- [ ] **Step 3:** Implement `exportTemplate` and `planImport` in `core/templates/apply.cjs`. Validate permitted kinds, remap local IDs consistently using a persisted installation map, preserve external refs as unresolved, block executable definitions and omit runtime configuration.

- [ ] **Step 4:** Add the template browser in `studio/schema/Templates.tsx` and register its session query. Offer preview, parameters, optional samples and cancel. Add `templates/shop.md` with two regional policies and SKU A-10, and `templates/design-system.md` with token, component and button schema.

- [ ] **Step 5:** In `studio/Features.tsx` add separate Scenarios and Progression switches backed by the manifest. Require explicit opt-in, explain inactive requirements, stop the affected in-memory runs on disable and preserve definitions, authored ranks and sheets. Keep the project empty until the user chooses sample data.

- [ ] **Step 6: Verify the behavior**

Run `node --test test/domain-template.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- core/templates/apply.cjs studio/schema/Templates.tsx templates/shop.md templates/design-system.md studio/Features.tsx studio/ProjectShell.tsx core/session.cjs test/domain-template.test.cjs
git commit -m "Install declarative project templates without duplication" -- core/templates/apply.cjs studio/schema/Templates.tsx templates/shop.md templates/design-system.md studio/Features.tsx studio/ProjectShell.tsx core/session.cjs test/domain-template.test.cjs
```

### Task 2: Demonstrate nested tables, infrastructure and reusable rows

**Files:**
- Create: `templates/database.md`, `templates/software.md`, `templates/book.md`, `studio/views/Endpoint.tsx`, `studio/views/Endpoint.css`
- Modify: `studio/views/Projection.ts`, `studio/ProjectShell.tsx`, `studio/entities/Presentation.tsx`, `studio/views/registry.ts`
- Test: `test/ui/technical-sheets.spec.ts`

**Interfaces:**
- Consumes: `Sheet`, `project(window,sheet)`, `anchor`, `AssetPicker`, `planImport`, `follow` and graph impact from 02/05.
- Produces: Three template files defining categories, optional data, relation fields, image slots, cohorts and linked sheets using the S5 contract. The fixture uses explicit bindings to existing shop and design-system refs.

- [ ] **Step 1: Write the failing test**

Name the case `same primitives across project types`. Build a database, two tables and two distinct id rows. Link user_id to users.id, collapse and jump back. Open an infrastructure sheet with the same service, apply a local Docker icon and follow a control to a column. Show the same key on two chapter sheets. F2. From the operation list open GET, then POST. Inspect the POST request and 201 and 409 response JSON and trace a returned field into a column and its FK. Switch to deployment, follow a pipeline failure to its recovery steps. Check keyboard navigation at 390 and 1440 px. Add a column directly in the table, edit its type and nullability by keyboard, then rename a referenced column, follow the FK and confirm the target in both views after reload.

```js
expect(saved.source.id).toBe('col-orders-user')
expect(saved.target.id).toBe('col-users-id')
expect(collapsed.distinctLinks).toBe(1)
expect(route.ids).toEqual(['pay','post-orders','orders-service','col-orders-user','col-users-id'])
expect(distinctServerRefs.size).toBe(1)
expect(chapterOne.keyRef).toEqual(chapterTwo.keyRef)
expect(entityHashAfterLayout).toEqual(entityHashBeforeLayout)
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/technical-sheets.spec.ts`. Expect FAIL because the three reusable examples do not exist.

- [ ] **Step 3:** In `templates/database.md` define database, table and column entities with container, table and row rules. Use configurable SQL type, PK and nullable fields. Model FK, cardinality and on-delete as a named relation and attributes. Do not add a SQL parser or database-specific validation engine.

- [ ] **Step 4:** In `templates/software.md` compose generic controls, endpoints, containers, services, servers and CI steps. Add named connections and two overlapping cohorts. Provide a collection asset slot with an ordinary glyph fallback. Attach the service to its data-model sheet and a deployment sheet.

- [ ] **Step 5:** In `templates/book.md` set up chapters, a timeline using saved date fields and an entity shared across two chapter sheets. Retain a graph fallback until the schedule renderer is active. Confirm all three imports with the same editor.

- [ ] **Step 6:** Add a reusable Endpoint detail and compact graph variant using the same field and relation primitives. Each method has a stable entity, verb, path template, purpose, auth, path/query/header parameters, request body schema and example, success/error status tabs with response schemas and examples. Ensure long nested JSON scrolls within its region. Search and deep-link to a method. Do not execute network requests. Show column types, nullability, PK, FK, defaults and reference intent in a legible schema diagram and table article, with keyboard-accessible row links.

- [ ] **Step 7:** Use the same example domain for the database and software wiki. Model a small booking service with at least one GET and one POST, linked wiki articles, components, deployment topology, a test → build → deploy pipeline, rollback and an endpoint-to-column trace. Provide an explicit empty-body state where appropriate. Verify sample payloads match their documented shapes and statuses.

- [ ] **Step 8:** S8 specifies compact inspector and Wiki variants. Implement both. The graph node, panel and Wiki must resolve the same operation or column. Preserve the selected method, status, row and return path across views. Favor small semantic tables and clear groupings over raw serialized records. Test a partially documented endpoint, a table with hundreds of columns and two columns named id.

- [ ] **Step 9:** Bind the shared editable grid to the columns of a selected table. Show name, SQL type and key flags in the right panel. Expose nullability, default, FK destination and notes without replacing the entire grid. A full-width Wiki table exposes all fields and a keyboard-accessible Add column row. Commit changes against stable column IDs and preserve column relationships.

- [ ] **Step 10: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/technical-sheets.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 11: Commit**

```bash
git add -- templates/database.md templates/software.md templates/book.md studio/views/Endpoint.tsx studio/views/Endpoint.css studio/views/Projection.ts studio/ProjectShell.tsx studio/entities/Presentation.tsx studio/views/registry.ts test/ui/technical-sheets.spec.ts
git commit -m "Demonstrate tables topology and chapters using generic views" -- templates/database.md templates/software.md templates/book.md studio/views/Endpoint.tsx studio/views/Endpoint.css studio/views/Projection.ts studio/ProjectShell.tsx studio/entities/Presentation.tsx studio/views/registry.ts test/ui/technical-sheets.spec.ts
```

### Task 3: Define reusable conditions and transition rules

**Files:**
- Create: `core/scenarios/conditions.cjs`, `core/scenarios/definition.cjs`
- Modify: `core/session.cjs`
- Test: `test/domain-conditions.test.cjs`

**Interfaces:**
- Consumes: `Expr`, `Schema.resolve`, actor grants, source relations, local parent refs and project modules.
- Produces: `evaluate(expr,context):Truth` and `compileFlow(ref,catalog,scope):FlowDefinition`. A definition includes ordered input declarations, start ID, steps keyed by ID, transitions, outputs, call targets and a valid flag with issues.

- [ ] **Step 1: Write the failing test**

Name the case `threshold, missing data and cycles`. Exercise 65,000 against 50,000, 65,000 and 70,000. Cover currencies, incomplete inputs, needs_review, hidden sources, unreachable steps, missing branches, duplicate starts and recursive calls. Test an intentional retry through an input step. F3.

```js
assert.deepEqual(comparisons,['true','false','false'])
assert.deepEqual([missing,wrongUnit,unresolved],['unknown','unknown','unknown'])
assert.equal(nonRecursiveInputLoop.valid,true)
assert.ok(cycle.issues.some(x=>x.code==='RECURSIVE_CALL'))
assert.equal(twoStarts.valid,false)
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/domain-conditions.test.cjs`. Expect FAIL because conditions only exist inside legacy game rules.

- [ ] **Step 3:** Implement `evaluate` in `core/scenarios/conditions.cjs`. Use declared types, explicit units, decimal-safe comparisons, short-circuit all/any and propagation of unknown. Parse an allowlisted expression tree with S5 depth and clause limits. No script evaluation.

- [ ] **Step 4:** Implement `compileFlow` in `core/scenarios/definition.cjs` and register an authorized validation query. Interpret start, step, input, condition, choice, action, subscenario, output and end. Validate required outcomes, links, reachability, call graph and typed input/output mappings. Reject unconditional loops. Navigation shortcuts never become transitions.

- [ ] **Step 5: Verify the behavior**

Run `node --test test/domain-conditions.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- core/scenarios/conditions.cjs core/scenarios/definition.cjs core/session.cjs test/domain-conditions.test.cjs
git commit -m "Validate flow structure and evaluate shared conditions" -- core/scenarios/conditions.cjs core/scenarios/definition.cjs core/session.cjs test/domain-conditions.test.cjs
```

### Task 4: Run a scenario with a separate state per session

**Files:**
- Create: `core/scenarios/run.cjs`
- Modify: `core/session.cjs`
- Test: `test/domain-execution.test.cjs`

**Interfaces:**
- Consumes: `FlowDefinition`, `evaluate`, `Run`, scoped saved inputs and an explicit request to start.
- Produces: `startRun(definition,subject,inputs,mode):Run` and `advance(run,event,context):{run,pendingAction?}`. Events include command ID, expected step, type and payload. Modes are simulation and interactive.

- [ ] **Step 1: Write the failing test**

Name the case `refund request, dialog and guardrails`. Collect status for missing input and outcome IDs for completed runs. Try no order ID, a valid order aged 14 days and one aged 15 under a 14-day rule. Pause for choice, call and return from a nested conversation, run a repeated command, change a definition and exhaust the limits. F3–F4.

```js
assert.deepEqual(statuses,['waiting_input','eligible','escalate'])
assert.equal(callResult.output.caseId,'R-1')
assert.equal(replayed.run.trace.length,once.run.trace.length)
assert.deepEqual([providerCalls,projectWrites],[0,0])
assert.equal(changed.status,'review_required')
assert.deepEqual(stops,['STEP_LIMIT','RUN_LIMIT','STACK_LIMIT'])
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/domain-execution.test.cjs`. Expect FAIL because there is no shared scenario interpreter.

- [ ] **Step 3:** Implement `startRun` and `advance` in `core/scenarios/run.cjs`. Check the feature, current grant, expected step and definition digest on every advance. Deduplicate event IDs. Keep variables, choices, output mapping and bounded trace private to the session. Enforce limits from S5a.

- [ ] **Step 4:** Provide explicit start, advance, inspect and reset session commands in `core/session.cjs`. Simulation uses local results only. Interactive actions yield a pending descriptor with run and step IDs. Respond with `unavailable` until the reviewed outbox in 08 is configured. Never dispatch from a read, selection, opening a sheet or rendering a diagram.

- [ ] **Step 5: Verify the behavior**

Run `node --test test/domain-execution.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- core/scenarios/run.cjs core/session.cjs test/domain-execution.test.cjs
git commit -m "Execute reusable bounded scenarios in isolated sessions" -- core/scenarios/run.cjs core/session.cjs test/domain-execution.test.cjs
```

### Task 5: Enable a progression tree for any subject

**Files:**
- Create: `core/progression/tree.cjs`
- Modify: `core/session.cjs`
- Test: `test/domain-progression.test.cjs`

**Interfaces:**
- Consumes: `Progress`, `evaluate`, a subject Ref, optional typed rank bindings, existing session preview and explicit module opt-in.
- Produces: `compileTree(root,catalog):Tree`, `availability(tree,progress,nodeId,context):Status`, `upgrade(tree,progress,nodeId,commandId,context):Progress` and `award(progress,milestoneId,amount):Progress`.

- [ ] **Step 1: Write the failing test**

Name the case `two trainees, one tree`. Test root availability, two parents, all-of and any-of, max rank, cost, duplicate award and command, impossible prerequisite, prerequisite cycle, disabled feature, preview reset and an independent training record. F5.

```js
assert.deepEqual([before.state,qualified.state],['locked','ready'])
assert.equal(trained.points,initial.points-2)
assert.equal(trained.ranks.refunds,1)
assert.equal(other.ranks.refunds,0)
assert.deepEqual(repeatedAward,firstAward)
assert.throws(()=>compileTree(cyclicRoot,catalog),/REQUIREMENT_CYCLE/)
assert.equal(writesInTrial,0)
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/domain-progression.test.cjs`. Expect FAIL because rank calculation is bound to a legacy game character.

- [ ] **Step 3:** Implement `compileTree` and `availability` in `core/progression/tree.cjs`. Validate a directed acyclic prerequisite graph, multiple parents, reachable ranks, integer points, costs and explanations. Keep visibility weights unrelated to prerequisites.

- [ ] **Step 4:** Implement `upgrade` and `award` as pure updates keyed to subject, tree and milestone or command ID. Return the original result on duplicate command IDs. Deny unauthorized, locked, over-cap and unaffordable requests. Validate and recompute a proposed subject patch before explicit save. Expose the tree through `core/session.cjs` independently of scenarios.

- [ ] **Step 5: Verify the behavior**

Run `node --test test/domain-progression.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- core/progression/tree.cjs core/session.cjs test/domain-progression.test.cjs
git commit -m "Share progression rules between characters and training" -- core/progression/tree.cjs core/session.cjs test/domain-progression.test.cjs
```

### Task 6: Author and inspect scenarios on a graph sheet

**Files:**
- Create: `studio/views/Flow.tsx`, `templates/workflows.md`, `templates/support.md`
- Modify: `studio/views/registry.ts`, `studio/views/Scene.tsx`, `studio/ProjectShell.tsx`, `studio/kit/Kit.stories.tsx`
- Test: `test/ui/workflow.spec.ts`

**Interfaces:**
- Consumes: `compileFlow`, `startRun`, `advance`, `Features` and `Scene`.
- Produces: `Flow({client,sheet,scenarioRef})` provides the block picker, branch labels, typed conditions, step drawer, simulator and session trace. Two template files use this single component.

- [ ] **Step 1: Write the failing test**

Name the case `edit and step through a return`. Place a condition, add a missing-information branch, open the called subscenario sheet, navigate back, simulate a choice, inspect output, reset and change the subject. A navigation link may never execute steps. F3–F4.

```js
expect(stepsAfterNavigation).toBe(stepsBeforeNavigation)
await expect(reason).toHaveText('Order ID required')
expect(accepted.trace.map(s=>s.kind)).toContain('condition')
expect(await fixture.providerCalls()).toBe(0)
expect(afterReset.variableCount).toBe(0)
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/workflow.spec.ts`. Expect FAIL because a person cannot author and run the shared flow yet.

- [ ] **Step 3:** Implement `Flow` in `studio/views/Flow.tsx` with keyboard and pointer connectors, structured AND/OR editor, variable and output bindings, transition labels, branch diagnostics, nested sheet navigation and explicit Run, Step and Reset controls. Register it with the scene, shell and Storybook.

- [ ] **Step 4:** Define purchase approval and a deployment pipeline in `templates/workflows.md`. Define the order lookup, missing ID, refund window and escalation in `templates/support.md` with a configurable policy value. Use synthetic order inputs, no live dispatch.

- [ ] **Step 5: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/workflow.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- studio/views/Flow.tsx templates/workflows.md templates/support.md studio/views/registry.ts studio/views/Scene.tsx studio/ProjectShell.tsx studio/kit/Kit.stories.tsx test/ui/workflow.spec.ts
git commit -m "Edit and simulate support and approval scenarios on sheets" -- studio/views/Flow.tsx templates/workflows.md templates/support.md studio/views/registry.ts studio/views/Scene.tsx studio/ProjectShell.tsx studio/kit/Kit.stories.tsx test/ui/workflow.spec.ts
```

### Task 7: Show training and game progression with the same controls

**Files:**
- Create: `studio/views/Progression.tsx`, `templates/training.md`, `templates/game.md`
- Modify: `studio/views/registry.ts`, `studio/ProjectShell.tsx`, `studio/kit/Kit.stories.tsx`, `core/v2/import.cjs`, `mcp/v2.cjs`
- Test: `test/ui/progression.spec.ts`

**Interfaces:**
- Consumes: `compileTree`, `availability`, `upgrade`, `award`, `Flow`, `importV1` and `planImport`.
- Produces: `Progression({client,sheet,treeRef,subjectRef})`, two declarative templates and a v2 `quests.get` compatibility projection over scenario entities for permitted clients.

- [ ] **Step 1: Write the failing test**

Name the case `train an operator or unlock a quest`. Enable Progression without Scenarios, complete training and reset. Load the imported legacy game and enable both modules. Test quest 2 for (level 2, skipped), (3, skipped), (2, completed), (3, completed), then a text branch gated by rank. Disable, reopen and re-enable. F1, F5. Test the same quest matrix on a fresh template project in the live browser and round-trip a saved item through its wiki article.

```js
expect(trainingWithScenariosOff).toBe('ready')
expect(access).toEqual([false,false,false,true])
expect(availableAnswersAfterRank).toContain('Listen')
expect(replayedReward).toEqual(firstReward)
expect(trialFilesAfter).toEqual(trialFilesBefore)
expect(savedProgressOnReenable).toEqual(savedProgress)
expect(questCompatibility.quest.level).toBe('3')
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/progression.spec.ts`. Expect FAIL because generic progression is not available through a project feature switch.

- [ ] **Step 3:** Implement `Progression` and register it through the shell and renderer registry. Expose subject choice, prerequisites, costs, ranks, lock reasons, trial, reset, explicit save preview and a link to the subject article. Add independent disabled, blocked and max-rank stories.

- [ ] **Step 4:** Author `templates/training.md` and `templates/game.md`. Use the same rank editor and input contracts. The second quest requires both level ≥ 3 and previous completion. One sheet shows the chain and separate linked sheets hold quest flow graphs. Award completion once in trial state.

- [ ] **Step 5:** Align the legacy conversion in `core/v2/import.cjs` and read-only `quests.get` in `mcp/v2.cjs` with generic records. For legacy consumers keep `quest.level` a string in the compatible projection. Keep v1 tool response shapes for v1 roots. Verify behavior against the original game conditions without introducing a second editor.

- [ ] **Step 6:** Provide a self-contained, original small game project. Include short lore articles for places, protagonists, a faction and a significant item, typed attributes and ownership, personal and ship upgrades, a skill tree and two linked quests. Require completion of the first AND character level ≥3 for the second, which includes a text branch with persistent consequences. Make the same object discoverable in the wiki, the graph and a scenario step.

- [ ] **Step 7: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/progression.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 8: Commit**

```bash
git add -- studio/views/Progression.tsx templates/training.md templates/game.md studio/views/registry.ts studio/ProjectShell.tsx studio/kit/Kit.stories.tsx core/v2/import.cjs mcp/v2.cjs test/ui/progression.spec.ts
git commit -m "Use the same progression tree for training and quest requirements" -- studio/views/Progression.tsx templates/training.md templates/game.md studio/views/registry.ts studio/ProjectShell.tsx studio/kit/Kit.stories.tsx core/v2/import.cjs mcp/v2.cjs test/ui/progression.spec.ts
```

### Task 8: Reuse plan and event records on boards and timelines

**Files:**
- Create: `studio/views/Schedule.tsx`
- Modify: `studio/views/registry.ts`, `studio/planning/Plan.tsx`
- Test: `test/ui/schedule.spec.ts`

**Interfaces:**
- Consumes: `TaskState`, `readiness`, `Sheet`, a mapped status or date field, `Diff` and `Session.preview`.
- Produces: `Schedule({client,sheet,mode:"board"|"timeline"})`.

- [ ] **Step 1: Write the failing test**

Name the case `board move versus layout change`. Move a blocked deployment task between lanes, cancel, reschedule a chapter in another sheet, then drag its node on a plain graph.

```js
expect(blocked.reason).toBe('prerequisite')
expect(canceledWrites).toBe(0)
expect(rescheduled.ref).toEqual(chapterRef)
expect(layoutChangePaths).toEqual(['sheets/chapters.md'])
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/schedule.spec.ts`. Expect FAIL because plan records cannot yet be projected onto a schedule.

- [ ] **Step 3:** Implement `Schedule` in `studio/views/Schedule.tsx` and register both modes in `registry.ts` and `Plan.tsx`. Map lanes and start/end to the selected fields, preview drag and keyboard edits, explain blocked changes, keep view-only positioning independent and disable edits for invalid bindings.

- [ ] **Step 4: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/schedule.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 5: Commit**

```bash
git add -- studio/views/Schedule.tsx studio/views/registry.ts studio/planning/Plan.tsx test/ui/schedule.spec.ts
git commit -m "Project shared records onto boards and timelines" -- studio/views/Schedule.tsx studio/views/registry.ts studio/planning/Plan.tsx test/ui/schedule.spec.ts
```

## Exit check

Run `node --test test/domain-*.test.cjs` and `npm run test:browser`. Build a database from a nested table, a computer from a container and an uploaded icon, and a book from linked sheets. Open the same flow editor for a refund and a quest. Test the four quest gates and two trainees. Disable both modules and verify that the underlying graph, links, articles and progress still exist.
