# Local search and evidence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve identifiers, natural-language questions and agent evidence locally, including an optional model experiment.

**Architecture:** Use exact indexes and local lexical retrieval for every installation. A separately enabled offline worker may rerank authorized candidates. Choose by quality, latency and memory together.

**Tech Stack:** SQLite FTS5, Node worker_threads, an optional local ONNX runtime and matching tokenizer.

**Spec:** [LORE design · S2, S3, S6](../specs/2026-12-29-lore-design.md)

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

- F1 · Punctuation in SKUs and qualified columns must remain significant.
- F2 · Mixed scripts and an unavailable FTS5 extension must still yield searchable records.
- F3 · A conflicting or stale return policy must never become a confident answer.
- F4 · Wrong tokenizer or a non-ASCII cut must never masquerade as an exact token count.
- F5 · A disabled, missing or changed model must leave usable lexical results and invalidate stale vectors.

---

## File structure and dependencies

Requires [2026-12-29-02-working-set.md](2026-12-29-02-working-set.md). Work from the repository root. Paths below describe the planned changes. Each test excerpt names the required assertions. Use Node strict assertions for core tests and the test runner’s expect API for UI tests. Fixture helpers in a test stay local unless explicitly shared.

- `core/search/terms.cjs`, `lexical.cjs` and `evidence.cjs` define the always-available path. `budget.cjs` counts the receiving client's input.
- `core/search/rerank.cjs` isolates the optional provider. `bench/retrieval.cjs` and `bench/queries.json` own the held-out evaluation. `test/search-*.test.cjs` use deterministic test doubles and a small shop catalog.
- Agent reports use `Evidence={ref,path,heading,fieldPath?,revision,quote,effectiveFrom?,effectiveTo?,origin}`. Never send a raw project file to a support profile.

### Task 1: Index exact terms and prose

**Files:**
- Create: `core/search/terms.cjs`, `core/search/lexical.cjs`
- Modify: `core/index/store.cjs`, `core/index/worker.cjs`, `core/session.cjs`
- Test: `test/search-lexical.test.cjs`

**Interfaces:**
- Consumes: `Index`, `Scope`, `Page<Summary>`, generation updates and v2 query dispatch.
- Produces: `terms(text:string):{exact:string,parts:string[]}` and `search(index,scope,{text,tags,category,limit,cursor}):Page<Hit>`. Hit adds heading, excerpt, path, revision and rank to Summary.

- [ ] **Step 1: Write the failing test**

Name the cases `punctuation and script` and `fallback postings`. Run both engines with A-10, A10, orders.user_id, quoted operators, accented titles, case variants, a Cyrillic query and a hidden higher-scoring hit. F1–F2.

```js
assert.equal(find('A-10')[0].ref.id,'sku-hyphen')
assert.equal(find('orders.user_id')[0].ref.id,'col-orders-user')
assert.deepEqual(fallback(mixed).map(id),expectedIds)
assert.doesNotThrow(()=>find('" OR *'))
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/search-lexical.test.cjs`. Expect FAIL because no lexical index exposes these queries.

- [ ] **Step 3:** Implement `terms` in `core/search/terms.cjs` per S3 and index identifiers, names and heading chunks on create/update/delete through `core/index/store.cjs` and `core/index/worker.cjs`. Partition postings by allowed audience and field.

- [ ] **Step 4:** Implement `search` in `core/search/lexical.cjs` with exact-first ranking, quoted FTS terms, stable ID ties and fallback postings. Limit to 32 terms of 128 characters, return validation errors for excessive input. Register `search` in `core/session.cjs`.

- [ ] **Step 5: Verify the behavior**

Run `node --test test/search-lexical.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- core/search/terms.cjs core/search/lexical.cjs core/index/store.cjs core/index/worker.cjs core/session.cjs test/search-lexical.test.cjs
git commit -m "Index local identifiers and multilingual project text" -- core/search/terms.cjs core/search/lexical.cjs core/index/store.cjs core/index/worker.cjs core/session.cjs test/search-lexical.test.cjs
```

### Task 2: Assemble a cited support answer

**Files:**
- Create: `core/search/evidence.cjs`, `core/search/budget.cjs`
- Modify: `core/session.cjs`
- Test: `test/search-evidence.test.cjs`

**Interfaces:**
- Consumes: `search`, `section`, `neighbors`, `Scope` and `Tokenizer={id,count(text):number}` selected locally by its known receiver ID.
- Produces: `context(index,scope,{text,filters,asOf,receiver?,maxTokens?}):Context`. Context contains status, evidence, revision, complete, next, used, unit and exact. `fitEvidence(items,tokenizer?,maxTokens=2048):Budgeted`.

- [ ] **Step 1: Write the failing test**

Name the case `return policy at a point in time`. An EU policy states 30 days, US states 14. Exercise missing region, two active EU policies, no eligible policy, stale source bytes, restricted fields and two incompatible tokenizers. F3–F4. When the matching attribute is marked needs_review after a type change, assert the context exposes no raw value or fallback default.

```js
assert.equal(eu.evidence[0].quote,'30 days')
assert.deepEqual([missing.status,overlap.status,expired.status],['clarify','conflict','insufficient_evidence'])
assert.ok(exact.used<=2048 && exact.evidence.length<=8)
assert.ok(!unknown.exact && unknown.unit==='bytes' && unknown.used<=6144)
assert.equal(incompatible.status,'insufficient_evidence')
assert.equal(incompatible.evidence.length,0)
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/search-evidence.test.cjs`. Expect FAIL because no evidence envelope or token budget is produced.

- [ ] **Step 3:** Implement `fitEvidence` in `core/search/budget.cjs`. Count the complete serialized evidence array after each addition with the known receiver tokenizer. Never truncate a condition or value. Unknown receiver uses the labelled byte cap only.

- [ ] **Step 4:** Implement `context` in `core/search/evidence.cjs` and expose `context` through `core/session.cjs`. Use project-supplied field mappings for identity, audience, scope dimensions and half-open UTC intervals. In the test fixture map them to SKU, publication, region and effective dates. Skip incompatible values. Inspect all matching eligible policy IDs for contradictions before fitting excerpts. Missing coverage returns incomplete, stale source returns `INDEX_PENDING`.

- [ ] **Step 5: Verify the behavior**

Run `node --test test/search-evidence.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 6: Commit**

```bash
git add -- core/search/evidence.cjs core/search/budget.cjs core/session.cjs test/search-evidence.test.cjs
git commit -m "Assemble scoped evidence with citations and explicit budgets" -- core/search/evidence.cjs core/search/budget.cjs core/session.cjs test/search-evidence.test.cjs
```

### Task 3: Optional experiment with lightweight local rerankers

**Files:**
- Create: `core/search/rerank.cjs`, `core/search/model-worker.cjs`, `bench/retrieval.cjs`, `bench/queries.json`
- Modify: `core/search/lexical.cjs`
- Test: `test/search-rerank.test.cjs`

**Interfaces:**
- Consumes: `Hit[]`, `Scope`, `Tokenizer` and a local provider `encode(texts:string[],role:"query"|"document"):Promise<Float32Array[]>`.
- Produces: `rerank(hits,text,profile,signal):Promise<{hits,mode,reason?}>` and `node bench/retrieval.cjs --profile lexical|e5|embeddinggemma [--model-dir path]`.

- [ ] **Step 1: Write the failing test**

Name the case `offline reranker is optional`. Deny network in the test. Simulate timeout, bad model, permission revocation, one changed paragraph, cached rerun, repeated exact ID and tokenizer upgrade. F5.

```js
assert.deepEqual(disabled.hits,lexical)
assert.equal(unavailable.mode,'lexical')
assert.equal(metrics.networkCalls,0)
assert.equal(metrics.changedChunksEncoded,1)
assert.equal(upgraded.oldVectorsUsed,0)
```

- [ ] **Step 2: Verify the failure**

Run `node --test test/search-rerank.test.cjs`. Expect FAIL because no model comparison is available.

- [ ] **Step 3:** Implement `rerank` in `core/search/rerank.cjs` and add the explicitly enabled hook to `core/search/lexical.cjs`. Preserve exact hits and scope. Limit candidates to 100 and discard results after 600 ms, cancellation or a revision change.

- [ ] **Step 4:** Implement the provider in `core/search/model-worker.cjs` as a separate process using a locally installed optional Transformers.js adapter with local-only ONNX assets. Validate artifact family, matching tokenizer and prompts. Use S3 chunking and versioned cache keys. Terminate idle model after 60 s.

- [ ] **Step 5:** Build `bench/queries.json` and `bench/retrieval.cjs` around fixed labeled expected refs and denials. Accept escaped Unicode fixtures, keep tuning examples disjoint. Report per-bucket Recall@5, candidate recall, exact top-1, abstentions, disclosure, cold and warm times, RSS and a pass/fail decision against S3.

- [ ] **Step 6: Verify the behavior**

Run `node --test test/search-rerank.test.cjs`. Expect PASS for every named case, with no skipped assertions.

- [ ] **Step 7: Commit**

```bash
git add -- core/search/rerank.cjs core/search/model-worker.cjs bench/retrieval.cjs bench/queries.json core/search/lexical.cjs test/search-rerank.test.cjs
git commit -m "Evaluate optional offline ranking against lexical retrieval" -- core/search/rerank.cjs core/search/model-worker.cjs bench/retrieval.cjs bench/queries.json core/search/lexical.cjs test/search-rerank.test.cjs
```

## Exit check

Run `node --test test/search-*.test.cjs` for the core. After adding task 3 run `node bench/retrieval.cjs --profile lexical`. Expect 120 scored queries and zero disclosure. Compare optional profiles only with user-supplied local artifacts. Record unavailable profiles explicitly. Plans 04–09 can proceed with lexical mode.
