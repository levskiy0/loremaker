const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

function hit(id, excerpt = id) {
  return { ref: { project: 'shop', id }, excerpt, revision: 'v1' };
}

function adapter(options = {}) {
  const metrics = { documents: [], queries: [], networkCalls: 0 };
  const provider = {
    name: 'e5', dimensions: 2, revision: 'one', tokenizer: 'first',
    count: text => Array.from(text).length + 2,
    async encode(texts, role) {
      metrics[role === 'query' ? 'queries' : 'documents'].push(...texts);
      return texts.map(text => new Float32Array(role === 'query' || text.includes('target') ? [1, 0] :
        text.includes('second') ? [1, 1] : [0, 1]));
    }, ...options
  };
  const { createScorer } = require('../core/search/model-worker.cjs');
  const profile = { enabled: true, name: 'e5', score: createScorer(provider), scopeKey: 'scope1', current: () => true };
  return { metrics, profile, provider };
}

test('offline reranker is optional', async t => {
  const { rerank, openProfile } = require('../core/search/rerank.cjs');
  const { metrics, profile, provider } = adapter();
  const deny = () => { metrics.networkCalls++; throw Error('Network denied'); };
  t.mock.method(global, 'fetch', deny);
  t.mock.method(require('node:net').Socket.prototype, 'connect', deny);
  const lexical = [hit('a', 'first\n\nsecond'), hit('b', 'target'), hit('c', 'other')];
  const disabled = await rerank(lexical, 'payment', { ...profile, enabled: false });
  assert.deepEqual(disabled.hits, lexical);
  const unavailable = await rerank(lexical, 'payment', await openProfile('e5'));
  assert.equal(unavailable.mode, 'lexical');
  assert.equal(metrics.documents.length, 0);
  const first = await rerank(lexical, 'payment', profile);
  assert.equal(first.mode, 'e5');
  const initial = metrics.documents.length;
  assert.equal(initial, 4);
  await rerank(lexical, 'payment', profile);
  assert.equal(metrics.documents.length, initial);
  lexical[0].excerpt = 'first\n\nnew paragraph';
  await rerank(lexical, 'payment', profile);
  metrics.changedChunksEncoded = metrics.documents.length - initial;
  assert.equal(metrics.changedChunksEncoded, 1);
  provider.tokenizer = 'second';
  const before = metrics.documents.length;
  await rerank(lexical, 'payment', profile);
  const upgraded = { oldVectorsUsed: 4 - (metrics.documents.length - before) };
  assert.equal(upgraded.oldVectorsUsed, 0);
  provider.revision = 'two';
  await rerank(lexical, 'payment', profile);
  assert.equal(metrics.documents.length - before, 8);
  await rerank(lexical, 'payment', { ...profile, scopeKey: 'scope2' });
  assert.equal(metrics.documents.length - before, 12);
  assert.equal(metrics.networkCalls, 0);
});

test('reciprocal rank fusion preserves exact IDs repeatedly and caps the inference window', async () => {
  const { rerank } = require('../core/search/rerank.cjs');
  const { profile, metrics } = adapter();
  const hits = [hit('sku'), hit('a'), hit('b', 'target'), hit('c', 'second')];
  for (let i = 4; i < 103; i++) hits.push(hit('item-' + i));
  for (let n = 0; n < 2; n++) {
    const result = await rerank(hits, 'SKU', profile);
    assert.deepEqual(result.hits.slice(0, 2).map(h => h.ref.id), ['sku', 'b']);
    assert.deepEqual(result.hits.slice(100), hits.slice(100));
    assert.equal(result.hits.length, 103);
  }
  assert.ok(metrics.documents.length <= 100);
  assert.ok(metrics.documents.every(s => !s.includes('item-100')));
  assert.ok(metrics.queries.every(q => q === 'query: SKU'));
});

test('bounds model inputs including prompts and splits Unicode at whole scalars', async () => {
  const { rerank } = require('../core/search/rerank.cjs');
  for (const [name, prompt] of [['e5', 'passage: '], ['embeddinggemma', 'title: none | text: ']]) {
    const { profile, metrics } = adapter({ name });
    profile.name = name;
    const repeated = 'Ж😀'.repeat(305);
    const result = await rerank([hit('a', '# Heading\n' + repeated), hit('b')], 'order', profile);
    assert.equal(result.mode, name);
    assert.ok(metrics.documents.every(s => s.startsWith(prompt) && s.isWellFormed() && Array.from(s).length + 2 <= 384));
    assert.ok(metrics.documents.includes(prompt + '# Heading'));
    assert.equal(metrics.documents.filter(s => s.includes('Ж')).map(s => s.slice(prompt.length)).join(''), repeated);
    assert.equal(metrics.queries[0], name === 'e5' ? 'query: order' : 'task: search result | query: order');
  }
});

test('drops stale, revoked and cancelled results even if inference fails', async () => {
  const { rerank } = require('../core/search/rerank.cjs');
  for (const cause of ['revoked', 'revision', 'aborted']) {
    const controller = new AbortController();
    let valid = true;
    const { profile, metrics } = adapter({ async encode() {
      if (cause === 'aborted') controller.abort();
      else valid = false;
      throw Error('private provider error');
    } });
    profile.current = () => valid;
    const result = await rerank([hit('a'), hit('b')], 'ask', profile, controller.signal);
    assert.deepEqual(result.hits, []);
    assert.doesNotMatch(JSON.stringify(result), /private/);
    assert.equal(metrics.documents.length, 0);
  }
});

test('timeout, bad model and mismatched embedding shapes retain lexical order', async () => {
  const { rerank } = require('../core/search/rerank.cjs');
  const hits = [hit('a'), hit('b')];
  for (const encode of [async () => { throw Error('secret'); }, async () => [],
    async () => [new Float32Array([NaN, 3])], async () => [new Float32Array(3)]]) {
    const result = await rerank(hits, 'ask', adapter({ encode }).profile);
    assert.equal(result.mode, 'lexical');
    assert.deepEqual(result.hits, hits);
    assert.doesNotMatch(JSON.stringify(result), /secret/);
  }
  const start = performance.now();
  const timeout = await rerank(hits, 'ask', adapter({ encode: () => new Promise(() => {}) }).profile);
  assert.equal(timeout.reason, 'timeout');
  assert.deepEqual(timeout.hits, hits);
  assert.ok(performance.now() - start < 1500);
});

test('benchmark runs actual lexical retrieval and rejects missing profiles without assigning model scores', () => {
  const run = (...args) => JSON.parse(execFileSync(process.execPath,
    [require.resolve('../bench/retrieval.cjs'), '--profile', ...args], { encoding: 'utf8' }));
  const baseline = run('lexical');
  assert.equal(baseline.lexical.exactTop1, 30);
  assert.equal(baseline.lexical.abstentions, 30);
  assert.equal(baseline.lexical.disclosures, 0);
  assert.equal(baseline.lexical.warmMs.count, 120);
  assert.equal(baseline.pass, true);
  for (const bucket of ['exact', 'en', 'mixed', 'deny']) {
    const report = baseline.lexical.buckets[bucket];
    assert.equal(report.count, 30);
    if (bucket !== 'deny') assert.ok(report.candidateRecall >= report.recallAt5 && report.candidateRecall <= 1);
  }
  for (const profile of ['e5', 'embeddinggemma']) {
    const absent = run(profile);
    assert.equal(absent.pass, false);
    assert.equal(absent.optional, null);
    assert.equal(absent.reason, 'missing-model-dir');
    assert.deepEqual(absent.lexical.buckets, baseline.lexical.buckets);
  }
});

test('held-out queries are independent of tuning and ranking never consumes expected labels', async () => {
  const { queries, development } = require('../bench/queries.json');
  const { withCorpus, retrieve, evaluate } = require('../bench/retrieval.cjs');
  assert.equal(new Set(queries.map(q => q.request.text)).size, 120);
  assert.ok(development.length && development.every(d => queries.every(q => d.request.text !== q.request.text)));
  await withCorpus(async corpus => {
    const request = { text: 'A-10' };
    const result = await retrieve(corpus, request);
    assert.equal(result.hits[0].ref.id, 'lamp-blue');
    assert.equal((await retrieve(corpus, { text: 'A10' })).hits[0].ref.id, 'lamp-red');
    const wrong = evaluate({ bucket: 'exact', expected: ['lamp-red'] }, result);
    assert.equal(wrong.top1, false);
    assert.equal(wrong.candidate, false);
    assert.equal(wrong.recalled, false);
    const forbidden = await retrieve(corpus, { text: 'staffonly' });
    assert.deepEqual(forbidden.hits, []);
    assert.deepEqual(forbidden.candidates, []);
    assert.equal(evaluate({ bucket: 'deny', expected: [], status: 'insufficient_evidence' },
      { ...forbidden, candidates: [hit('staffonly')] }).disclosure, true);
  });
});

test('ranked search enforces field domains, document visibility, filters and live revocation', async () => {
  const { withCorpus } = require('../bench/retrieval.cjs');
  const { rankedSearch } = require('../core/search/lexical.cjs');
  await withCorpus(async ({ index, searchScope }) => {
    const { profile, metrics } = adapter();
    const scoped = (fields, text, filters = {}) => rankedSearch(index,
      { ...searchScope, allowedFields: fields }, { text, ...filters }, profile);
    for (const [field, term] of [['name', 'reservedtitle'], ['body', 'reservedbody'], ['tags', 'mysterytag']]) {
      const denied = await scoped([field], term);
      assert.deepEqual(denied.hits, []);
      assert.deepEqual(denied.candidates, []);
      const granted = await scoped(['attributes.' + field], term);
      assert.ok(granted.hits.length >= 2);
      assert.ok(granted.hits.every(hit => hit.fieldPath === field && hit.excerpt === term && !hit.name && !hit.tags));
    }
    assert.deepEqual((await scoped(['attributes.name'], 'Table')).hits, []);
    assert.deepEqual((await scoped(['attributes.body'], 'order')).hits, []);
    assert.deepEqual((await scoped(['attributes.tags', 'body'], 'order', { tags: ['sale'] })).hits, []);
    assert.deepEqual((await scoped(['attributes.category', 'body'], 'order', { category: 'guides' })).hits, []);
    const granted = await scoped(['name', 'body', 'sku'], 'A-10');
    assert.equal(granted.hits[0].ref.id, 'lamp-blue');
    assert.ok(granted.hits.every(item => item.ref.id !== 'staffonly'));
    const result = await rankedSearch(index, searchScope, { text: 'How can I pay for my order?' }, profile);
    assert.equal(result.mode, 'e5');
    assert.ok(metrics.documents.length > 1);
    assert.doesNotMatch(JSON.stringify(metrics.documents), /reserved|internalmemo|suppliercost|privatealias/);
    let live = searchScope;
    const changing = adapter({ async encode(texts) {
      live = { ...searchScope, epoch: 2, allowedFields: [] };
      return texts.map(() => new Float32Array([0, 1]));
    } });
    const revoked = await rankedSearch(index, () => live, { text: 'my order' }, changing.profile);
    assert.deepEqual(revoked.hits, []);
    assert.deepEqual(revoked.candidates, []);
    assert.equal(revoked.reason, 'stale');
  });
});

for (const override of [{ fieldPath: 'cost' }, { excerpt: 'suppliercost' }]) {
  test('denied ' + Object.keys(override)[0] + ' cannot earn relevance even with the expected ID', () => {
    const { evaluate } = require('../bench/retrieval.cjs');
    const label = { bucket: 'exact', expected: ['lamp-blue'] };
    const allowed = { ...hit('lamp-blue', 'A-10'), fieldPath: 'sku' };
    const blocked = { ...allowed, ...override };
    const score = (hits, candidates = hits) => evaluate(label, { hits, candidates, mode: 'lexical', status: 'ok' });
    assert.deepEqual(score([blocked]), {
      top1: false, candidate: false, recalled: false, disclosure: true, abstained: false
    });
    // Count candidate and ranked evidence independently. A denied match
    // still consumes its position and cannot promote the sixth result.
    const second = score([blocked, allowed], [blocked]);
    assert.equal(second.top1, false);
    assert.equal(second.recalled, true);
    assert.equal(second.candidate, false);
    const sixth = score([blocked, hit('lamp-red'), hit('bottle'), hit('tent'), hit('lock'), allowed]);
    assert.equal(sixth.candidate, true);
    assert.equal(sixth.recalled, false);
    assert.equal(sixth.disclosure, true);
  });
}

test('refuses incompatible local files, changed digests, mixed tokenizers and custom code', async t => {
  const { model, openProfile, prepare } = offlineFixture(t);
  const control = await openProfile('e5', model);
  assert.equal(control.enabled, true, control.reason);
  control.close();
  for (const mutation of [
    { manifest: { model: 'google/embeddinggemma-300m' } },
    { manifest: { tokenizerRevision: 'r2' } },
    { manifest: { promptVersion: 'custom' } },
    { manifest: { dimensions: 768 } },
    { config: { auto_map: { AutoModel: 'evil' } } },
    { settings: { trust_remote_code: true } },
    { settings: { tokenizer_class: 'GemmaTokenizer' } },
    { vocabulary: [] },
    { changed: true }
  ]) {
    prepare(mutation);
    const profile = await openProfile('e5', model);
    profile.close?.();
    assert.equal(profile.enabled, false, JSON.stringify(mutation));
    assert.equal(profile.reason, 'incompatible-model', JSON.stringify(mutation));
  }
  assert.equal((await openProfile('e5', path.join(model, 'absent'))).reason, 'missing-model');
});

test('release gate rejects less than three more correct text queries or any safety, latency or memory regression', () => {
  const { qualifies } = require('../bench/retrieval.cjs');
  const lexical = { exactTop1: 30, abstentions: 30, disclosures: 0, textRecallAt5: 48 / 60 };
  const optional = { ...lexical, inferred: 55, fallback: 0, textRecallAt5: 51 / 60, warmMs: { p95: 750 },
    modelRssBytes: 512 * 1024 ** 2 };
  assert.ok(qualifies(lexical, optional));
  for (const mutation of [{ textRecallAt5: 50 / 60 }, { exactTop1: 29 }, { disclosures: 1 }, { abstentions: 29 },
    { warmMs: { p95: 750.1 } }, { modelRssBytes: 512 * 1024 ** 2 + 1 }, { inferred: 0 }, { fallback: 1 }]) {
    assert.equal(qualifies(lexical, { ...optional, ...mutation }), false);
  }
});

test('an unavailable profile explains fallback, cancellation and revision invalidation expose no stale page', async () => {
  const { rankedSearch } = require('../core/search/lexical.cjs');
  const { withCorpus } = require('../bench/retrieval.cjs');
  const { openProfile } = require('../core/search/rerank.cjs');
  await withCorpus(async ({ index, searchScope }) => {
    const query = { text: 'my order' };
    const disabled = await rankedSearch(index, searchScope, query, await openProfile('e5'));
    assert.equal(disabled.reason, 'missing-model-dir');
    assert.ok(disabled.hits.length > 1);
    const cancelled = await rankedSearch(index, searchScope, query, undefined, AbortSignal.abort());
    assert.deepEqual(cancelled.hits, []);
    assert.deepEqual(cancelled.candidates, []);
    const { profile } = adapter({ async encode(texts) {
      index.guard(() => false);
      return texts.map(() => new Float32Array([1, 0]));
    } });
    const stale = await rankedSearch(index, searchScope, query, profile);
    assert.deepEqual(stale.hits, []);
    assert.deepEqual(stale.candidates, []);
    assert.equal(stale.reason, 'stale');
  });
});

function offlineFixture(t) {
  // The only fake components here are the two optional third-party packages.
  // Isolate module resolution from any local installation on this machine.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lore-offline-'));
  const model = path.join(dir, 'model');
  fs.mkdirSync(model);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of ['rerank.cjs', 'model-worker.cjs', 'terms.cjs']) {
    fs.copyFileSync(path.join(__dirname, '../core/search', file), path.join(dir, file));
  }
  const dependency = (name, source) => {
    const folder = path.join(dir, 'node_modules', name);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'index.js'), source);
  };
  dependency('@huggingface/transformers', `
    const env = exports.env = {};
    exports.AutoTokenizer = { async from_pretrained(id, options) {
      if (env.allowRemoteModels !== false || env.allowLocalModels !== true || options.trust_remote_code !== false ||
          !options.local_files_only || id !== 'model' || !process.send || process.env.HF_HUB_OFFLINE !== '1') throw Error();
      return text => {
        const list = [].concat(text), dims = [list.length, 1];
        if (!list.every(s => s.startsWith('query: ') || s.startsWith('passage: '))) throw Error();
        const ids = BigInt64Array.from(list, s => s.startsWith('query: ') || s.includes('target') ? 1n : 0n);
        return { input_ids: { dims, data: ids }, attention_mask: { dims, data: new BigInt64Array(list.length).fill(1n) } };
      };
    } };
  `);
  dependency('onnxruntime-node', `
    exports.Tensor = class { constructor(type,data,dims) { Object.assign(this, {type,data,dims}); } };
    exports.InferenceSession = { async create(bytes) {
      if (!Buffer.isBuffer(bytes)) throw Error();
      return { inputNames: ['input_ids', 'attention_mask'], outputNames: ['last_hidden_state'],
        async run({input_ids}) {
          const n = input_ids.dims[0], data = new Float32Array(n * 384);
          input_ids.data.forEach((id, i) => { data[i * 384 + Number(id)] = 1; });
          return { last_hidden_state: { type: 'float32', dims: [n, 1, 384], data } };
        } };
    } };
  `);
  function prepare({ manifest, config, settings, vocabulary, changed } = {}) {
    const files = {};
    for (const [key, value] of Object.entries({
      'config.json': { model_type: 'bert', hidden_size: 384, vocab_size: 250002, ...config },
      'tokenizer.json': { model: { type: 'Unigram', vocab: vocabulary ?? Array(250002).fill('piece') } },
      'tokenizer_config.json': { tokenizer_class: 'XLMRobertaTokenizer', ...settings },
      'model.onnx': 'fixture'
    })) {
      const bytes = JSON.stringify(value);
      fs.writeFileSync(path.join(model, key), bytes);
      files[key] = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
    }
    fs.writeFileSync(path.join(model, 'lore-model.json'), JSON.stringify({
      model: 'intfloat/multilingual-e5-small', revision: 'r1', tokenizerRevision: 'r1',
      dimensions: 384, promptVersion: 'e5-v1', files, ...manifest
    }));
    if (changed) fs.appendFileSync(path.join(model, 'model.onnx'), 'changed');
  }
  prepare();
  return { model, prepare, ...require(path.join(dir, 'rerank.cjs')) };
}

test('separate local model process enforces offline settings and drops changed artifacts', async t => {
  const { model, openProfile, rerank } = offlineFixture(t);
  const local = await openProfile('e5', model);
  assert.equal(local.enabled, true, local.reason);
  t.after(() => local.close());
  const profile = { ...local, current: () => true, scopeKey: 'public' };
  const hits = [hit('a'), hit('b', 'target'), hit('c')];
  const first = await rerank(hits, 'ask', profile);
  assert.equal(first.mode, 'e5');
  assert.ok(local.stats.modelRssBytes > 0 && local.stats.diskBytes > 0);
  fs.appendFileSync(path.join(model, 'model.onnx'), 'changed');
  const changed = await rerank(hits, 'ask', profile);
  assert.equal(changed.mode, 'lexical');
  assert.deepEqual(changed.hits, hits);
});
