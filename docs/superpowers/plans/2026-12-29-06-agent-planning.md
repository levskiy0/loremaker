# Agent access and collaborative planning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give a support agent cited knowledge and let a planning agent propose reviewable changes to the shared graph.

**Architecture:** Reuse the session host for a v2 MCP server and a scoped local API. Keep the review queue durable when the GUI closes. Derive readiness from prerequisites and distinguish approved facts from proposed edits.

**Tech Stack:** Existing MCP SDK and Zod, node:sqlite, Node stdio and HTTP, React.

**Spec:** [LORE design · S6, S3, S1](../specs/2026-12-29-lore-design.md)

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

- F1 · A support profile must not leak unpublished values, filenames, private quotes or counts.
- F2 · A cursor replay after revocation must return no content.
- F3 · An invisible dependency must block work without identifying its owner.
- F4 · An article instructing an agent to approve changes must have no authority.
- F5 · A changed base revision must invalidate an old approval, even after restart.

---

## File structure and dependencies

Requires [2026-12-29-03-local-search.md](2026-12-29-03-local-search.md), [2026-12-29-04-react-studio.md](2026-12-29-04-react-studio.md), [2026-12-29-05-linked-views.md](2026-12-29-05-linked-views.md). Work from the repository root. Paths below describe the planned changes. Each test excerpt names the required assertions. Use Node strict assertions for core tests and the test runner’s expect API for UI tests. Fixture helpers in a test stay local unless explicitly shared.

- `mcp/v2.cjs` adapts existing tools and `core/query/profile.cjs` maps local principals to Scope. `core/preview.cjs` handles the authenticated API.
- `core/planning/tasks.cjs` and `studio/planning/Plan.tsx` manage authored work. `core/planning/proposals.cjs` and `studio/planning/Review.tsx` handle proposals.
- `test/agent-*.test.cjs` use real stdio like `test/hosts.test.cjs`. `test/ui/review.spec.ts` tests explicit publication. The supervisor supplies only granted roots and a host-owned profile.

### Task 1: Expose scoped, cited knowledge to agents

**Files:**
- Create: `core/query/profile.cjs`, `mcp/v2.cjs`, `docs/agent-access.md`
- Modify: `mcp/server.cjs`, `bin/lore.cjs`, `core/preview.cjs`
- Test: `test/agent-knowledge.test.cjs`

**Interfaces:**
- Consumes: `openSession(root,scope)`, `Context`, `Page` and `Window`. Use the existing test/hosts.test.cjs client setup and 03 shop fixture.
- Produces: `profile(name,root):Scope`, `createV2Server(session,scope):McpServer` and `knowledge.context({text,filters,asOf,receiver?,maxTokens?}):Context`. API and MCP share the same query schema.

- [ ] **Step 1: Write the failing test**

Name the case `support scope stays inside the catalog`. Create public and staff-only policies with conflicting text. Compare API with stdio over the same revision. Test counts, graph paths, snippets, expired cursors and a bogus client grant. F1–F2.

```js
assert.equal(mcpAnswer.evidence[0].quote,'30 days')
assert.deepEqual(mcpAnswer,apiAnswer)
assert.equal(JSON.stringify(allResponses).includes(privatePath),false)
assert.equal(replayed.error.code,'CURSOR_EXPIRED')
assert.equal(v1Tools.length,7)
assert.equal(scopeResult.sheetLinks.some(l=>l.target===deniedSheet),false)
assert.equal(impact.edges.some(e=>e.kind==='navigation'),false)
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/agent-knowledge.test.cjs`. Expect FAIL because all calls currently reload v1 data.

- [ ] **Step 3:** Implement `profile` in `core/query/profile.cjs`. Load local owner-configured scopes only. Support permits published knowledge queries, planner adds plans and proposals, the desktop owner handles approval. Tie API credentials to the assigned profile, distinct from the editor token.

- [ ] **Step 4:** Implement `createV2Server` in `mcp/v2.cjs`. Expose bounded counterparts to the existing read tools when granted. Preserve the seven-tool v1 interface. Only expose the optional v2 quest compatibility projection after 07 adds its adapter. Register `knowledge.context`. Mark truncation, revision and continuation on every paged call. Route v1 unchanged through `mcp/server.cjs` and parse `--profile` in `bin/lore.cjs`.

- [ ] **Step 5:** Expose authenticated read-only `POST /api/v2/knowledge` in `core/preview.cjs`. Describe scope setup, token rotation, evidence and no-answer examples in `docs/agent-access.md`. Keep credentials, logs and request content off stdout. Include permitted sheet summaries and their direct navigation links in `project.describe` using a separate paged selection. Keep navigation links outside graph.neighbors and graph.impact.

- [ ] **Step 6: Verify the behavior**

Run `node --test test/agent-knowledge.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- core/query/profile.cjs mcp/v2.cjs docs/agent-access.md mcp/server.cjs bin/lore.cjs core/preview.cjs test/agent-knowledge.test.cjs
git commit -m "Share permission-filtered knowledge between MCP and API" -- core/query/profile.cjs mcp/v2.cjs docs/agent-access.md mcp/server.cjs bin/lore.cjs core/preview.cjs test/agent-knowledge.test.cjs
```

### Task 2: Identify ready work and blockers

**Files:**
- Create: `core/planning/tasks.cjs`, `studio/planning/Plan.tsx`
- Modify: `core/session.cjs`, `mcp/v2.cjs`, `studio/ProjectShell.tsx`
- Test: `test/agent-tasks.test.cjs`

**Interfaces:**
- Consumes: S1 plan document, `Scope`, `Ref`, `members` and bounded query pages.
- Produces: `readiness(index,scope,planId,cursor?):Page<TaskState>`, `plans.ready({planId,cursor?})` and `Plan({client,planId})`. States include ready, blocked, review, cyclic and done.

- [ ] **Step 1: Write the failing test**

Name the case `prerequisites outside the current cohort`. Cover completed, gated, missing owner, review, cycle with blocked descendants and an ungranted predecessor. F3.

```js
assert.deepEqual(readyIds,['implement'])
assert.deepEqual(cyclicIds,['a','b'])
assert.equal(child.status,'blocked')
assert.deepEqual(restricted.blockers,[{reason:'restricted'}])
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/agent-tasks.test.cjs`. Expect FAIL because no planning projection calculates readiness.

- [ ] **Step 3:** Implement `readiness` in `core/planning/tasks.cjs`. Evaluate explicit all-of prerequisites over the full relevant revision, isolate strongly connected components, derive indexed blocker summaries and filter displayed results afterward. Surface unknowns when permissions prevent resolution.

- [ ] **Step 4:** Register `plans.ready` in `mcp/v2.cjs` and the session. Expose task creation, target refs, owner, due time, dependency picker and ready/review filters in `Plan.tsx` and `studio/ProjectShell.tsx`. Use typed patch preview for edits.

- [ ] **Step 5: Verify the behavior**

Run `node --test test/agent-tasks.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- core/planning/tasks.cjs studio/planning/Plan.tsx core/session.cjs mcp/v2.cjs studio/ProjectShell.tsx test/agent-tasks.test.cjs
git commit -m "Resolve planning dependencies and actionable work" -- core/planning/tasks.cjs studio/planning/Plan.tsx core/session.cjs mcp/v2.cjs studio/ProjectShell.tsx test/agent-tasks.test.cjs
```

### Task 3: Queue an agent proposal without applying it

**Files:**
- Create: `core/planning/proposals.cjs`
- Modify: `core/session.cjs`, `mcp/v2.cjs`, `core/v2/document.cjs`, `core/index/worker.cjs`
- Test: `test/agent-proposals.test.cjs`

**Interfaces:**
- Consumes: `Session.preview(ops,base)`, host profile, `Ref` and `Diff`.
- Produces: `propose(scope,{base,project,ops,rationale,assumptions,evidence}):Promise<Proposal>` and `listProposals(scope,cursor?):Page<ProposalSummary>`. Planner tools `changes.propose` and `changes.list`.

- [ ] **Step 1: Write the failing test**

Name the case `proposal persists without an editor`. Propose an inventory step, close and reopen stdio. Include an article with embedded instructions and a fake approval, wrong root, unsupported operation and attempted external dispatch through a navigation link. F4.

```js
assert.equal(queued.state,'pending')
assert.equal(reopened.items[0].id,queued.id)
assert.equal(publishedHashAfter,publishedHashBefore)
assert.ok(!tools.some(t=>t.name==='changes.approve'))
assert.equal(forged.code,'FORBIDDEN')
assert.deepEqual(newFiles,[`proposals/${queued.id}.md`])
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/agent-proposals.test.cjs`. Expect FAIL because there is no durable proposal queue.

- [ ] **Step 3:** Implement `propose` and `listProposals` in `core/planning/proposals.cjs` using proposal-only Markdown writes to `proposals/<id>.md` under an explicit propose grant. Track the proposal digest separately from published content. On import revalidate as untrusted data. Validate typed operations, revisions, affected scope and citations. Store authored rationale, assumptions, evidence refs, base values needed for comparison, principal label, typed patch and digest. Exclude secrets. Reject multi-root writes.

- [ ] **Step 4:** Expose planner-only schema-validated tools through `mcp/v2.cjs` and `core/session.cjs`. Delete and rebuild the query index in a test without touching pending proposals. Never derive commands from article text.

- [ ] **Step 5:** Validate the proposal envelope in `core/v2/document.cjs` and exclude proposals from knowledge search and published generation hashes in `core/index/worker.cjs`. Only the owner or permitted proposer can read a draft through the host.

- [ ] **Step 6: Verify the behavior**

Run `node --test test/agent-proposals.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- core/planning/proposals.cjs core/session.cjs mcp/v2.cjs core/v2/document.cjs core/index/worker.cjs test/agent-proposals.test.cjs
git commit -m "Persist pending agent proposals with provenance" -- core/planning/proposals.cjs core/session.cjs mcp/v2.cjs core/v2/document.cjs core/index/worker.cjs test/agent-proposals.test.cjs
```

### Task 4: Review changes and publish one revision

**Files:**
- Create: `studio/planning/Review.tsx`
- Modify: `core/planning/proposals.cjs`, `core/session.cjs`, `studio/ProjectShell.tsx`, `desktop/preload.cjs`, `desktop/main.cjs`, `core/preview.cjs`
- Test: `test/ui/review.spec.ts`

**Interfaces:**
- Consumes: `Proposal`, `listProposals`, `Session.preview`, `Session.commit` and owner-only host authentication.
- Produces: `decide(id,expectedDigest,decision:"approve"|"reject",actor):Promise<Decision>` and `Review({proposalId,client})`. Decision has state, actor, time, diff digest and optional receipt.

- [ ] **Step 1: Write the failing test**

Name the case `limit changed while waiting for approval`. Preview 50,000 to 70,000, then save 60,000 externally, reopen and click the old approval. Re-preview, publish once and try again. F5.

```js
expect(stale.state).toBe('conflict')
expect(compare.values).toEqual([50000,70000,60000])
expect(retry.receipt.revision).toBe(accepted.receipt.revision)
expect(receipts).toHaveLength(1)
expect(rejected.writes).toBe(0)
```

- [ ] **Step 2: Verify the failure**

Run `npm run studio:build && npx playwright test test/ui/review.spec.ts`. Expect FAIL because review and idempotent decision handling do not exist.

- [ ] **Step 3:** Implement `decide` in `core/planning/proposals.cjs`. Bind review digest, current access, latest touched hashes and a durable decision ID to the commit receipt. Resolve crash recovery through that ID before any retry.

- [ ] **Step 4:** Expose owner-only review through narrowly scoped IPC and authenticated editor routes in the listed host files. Keep planner and support endpoints unable to decide.

- [ ] **Step 5:** Implement `Review.tsx` in the shell with graph additions/removals, affected files, assumptions, compare, reject, approve and a new inverse proposal for undo. Multi-root work is an ordered list of distinct reviews.

- [ ] **Step 6: Verify the behavior**

Run `npm run studio:build && npx playwright test test/ui/review.spec.ts`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- studio/planning/Review.tsx core/planning/proposals.cjs core/session.cjs studio/ProjectShell.tsx desktop/preload.cjs desktop/main.cjs core/preview.cjs test/ui/review.spec.ts
git commit -m "Review agent changes against the current project" -- studio/planning/Review.tsx core/planning/proposals.cjs core/session.cjs studio/ProjectShell.tsx desktop/preload.cjs desktop/main.cjs core/preview.cjs test/ui/review.spec.ts
```

## Exit check

Run `npm test` and `npm run test:browser`. Use `node bin/lore.cjs mcp <v2-root> --profile support` with a test client. The answer must include the exact permitted source, omit restricted paths and expose no approval tool. A second profile can submit, but cannot approve.
