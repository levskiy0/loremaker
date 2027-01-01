const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeCorpus } = require('../bench/corpus.cjs');
const { pathFor, formatDoc } = require('../core/v2/document.cjs');
const { previewPatch } = require('../core/v2/patch.cjs');
const { commitPatch } = require('../core/v2/commit.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { openIndex } = require('../core/index/store.cjs');

const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const ref = (id, project = 'shop') => ({ project, id });
const project = doc('project', 'shop');
const category = doc('category', 'items');
const entity = (id, data) => doc('entity', id, { category: 'items', ...data });

function fixture(t) {
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-index-'));
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(parent, 'state');
  const root = path.join(parent, 'root');
  const cache = path.join(parent, 'cache');
  fs.mkdirSync(root);
  t.after(() => {
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(parent, { recursive: true, force: true });
  });
  function put(...docs) {
    for (const d of docs) {
      const file = path.join(root, pathFor(d));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, formatDoc(d));
    }
  }
  return { root, cache, put, build: (...args) => buildIndex(root, cache, ...args) };
}

test('generation swap', async t => {
  const { root, cache, build } = fixture(t);
  await writeCorpus(root, 'S');
  const controller = new AbortController();
  const interrupted = await build(controller.signal, ({ docs }) => {
    if (docs >= 128) controller.abort();
  });
  assert.equal(interrupted.complete, false);
  assert.equal(interrupted.diagnostics[0].code, 'ABORTED');
  const reader = openIndex(cache);
  try {
    assert.equal(reader.generation.complete, false);
    assert.equal(reader.get('ent-1'), undefined);
    const built = await build();
    assert.equal(built.complete, true, JSON.stringify(built.diagnostics));
    assert.deepEqual([built.docs, built.entities, built.edges], [1012, 1000, 5000]);
    const { metrics } = built;
    assert.ok(metrics.maxReadsInFlight > 0 && metrics.maxReadsInFlight <= 32);
    assert.ok(metrics.maxBatch > 0 && metrics.maxBatch <= 128);
    assert.equal(reader.revision, built.revision);
    assert.equal(reader.header('ent-7').name, 'Запись');
    assert.equal('body' in reader.header('ent-7'), false);
    assert.equal(Buffer.byteLength(reader.get('ent-1000').body), 65536);
    assert.equal([...reader.children('ent-1')].length, 500);
    assert.equal([...reader.usages('related')].length, 1000);
    assert.equal(reader.db.prepare('SELECT count(*) AS n FROM edges WHERE target=?').get('ent-1').n, 104);
    const second = openIndex(cache);
    try { assert.equal(second.revision, reader.revision); } finally { second.close(); }
  } finally { reader.close(); }

  const previous = openIndex(cache);
  const revision = previous.revision;
  previous.close();
  fs.writeFileSync(path.join(cache, 'index.sqlite'), 'corrupt cache');
  const rebuilt = await build(undefined, undefined, { fts5: false });
  assert.equal(rebuilt.revision, revision);
  assert.equal(rebuilt.fts5, false);
  const fallback = openIndex(cache);
  try {
    assert.deepEqual(fallback.db.prepare('SELECT id FROM postings WHERE term=?').all('zeugma').map(r => r.id), ['ent-1']);
  } finally { fallback.close(); }
});

test('a changed source, malformed Markdown or a pending save cannot publish a mixed generation', async t => {
  const { root, cache, build, put } = fixture(t);
  put(project, category, entity('one'));
  const first = await build();
  assert.ok(first.complete);
  const index = openIndex(cache);
  t.after(() => index.close());
  put(entity('one', { name: 'New' }));
  let changed = false;
  const failed = await build(undefined, progress => {
    if (!changed && progress.docs === 3) {
      changed = true;
      put(entity('one', { name: 'Another' }));
    }
  });
  assert.ok(changed);
  assert.equal(failed.complete, false);
  assert.equal(index.get('one').name, 'one');
  fs.writeFileSync(path.join(root, pathFor(entity('one'))), '---\nlore: 2\n');
  assert.equal((await build()).diagnostics[0].code, 'UNCLOSED_HEADER');
  assert.equal(index.revision, first.revision);
  put(entity('one', { name: 'Fixed' }));
  const lock = path.join(root, '.lore-write.lock');
  fs.writeFileSync(lock, 'unknown owner');
  assert.equal((await build()).complete, false);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'unknown owner');
  assert.equal(index.revision, first.revision);
  fs.unlinkSync(lock);
  const next = await build();
  assert.equal(next.complete, true);
  assert.notEqual(next.revision, first.revision);
  assert.equal(index.revision, next.revision);
  assert.equal(index.get('one').name, 'Fixed');
});

test('cache and project must stay separate and a clone cannot reuse a bound cache', async t => {
  const { root, cache, put, build } = fixture(t);
  put(project);
  assert.equal((await buildIndex(root, path.join(root, 'cache'))).complete, false);
  assert.deepEqual(fs.readdirSync(root), ['project.md']);
  assert.equal((await build()).complete, true);
  const clone = path.join(root, '../clone');
  fs.cpSync(root, clone, { recursive: true });
  assert.equal((await buildIndex(clone, cache)).complete, false);
  fs.symlinkSync(root, path.join(root, '../alias'), 'dir');
  assert.equal((await buildIndex(root, path.join(root, '../alias/cache'))).complete, false);
  assert.deepEqual(fs.readdirSync(root), ['project.md']);
});

test('forward definitions, usages, typed facets and verified base support an actual patch commit', async t => {
  const { cache, build, put, root } = fixture(t);
  const price = doc('type', 'price', { attributes: [{ key: 'amount', type: 'integer', name: 'Amount' }] });
  const bundle = doc('field', 'prices', { key: 'cost', type: 'price', default: { amount: 0 } });
  const required = { key: 'sku', type: 'text', name: 'SKU', required: true, unique: true };
  const parent = doc('category', 'goods', { bundles: ['prices'], attributes: [required] });
  const saved = doc('sheet', 'report', { view: { rules: [{ category: 'items', field: 'cost.amount' }] } });
  const item = entity('one', { tags: ['featured'], attributes: { sku: 'A' }, body: 'a'.repeat(65535) + '😀' });
  put(project, price, bundle, parent, { ...category, parent: 'goods' }, item, saved, entity('two'));
  const built = await build();
  assert.ok(built.complete, JSON.stringify(built.diagnostics));
  assert.equal(built.reviewCounts.missingRequired, 1);
  const index = openIndex(cache);
  t.after(() => index.close());
  assert.equal(index.get('one').body, item.body);
  assert.deepEqual([...index.usages('price')], [ref('prices')]);
  assert.ok([...index.usages('items')].some(r => r.id === 'report' && r.field === 'cost.amount'));
  assert.equal([...index.definitions()].length, 5);
  assert.equal(index.db.prepare('SELECT number FROM facets WHERE id=? AND field=? AND origin=?')
    .get('one', 'cost.amount', 'goods').number, 0);
  assert.equal(index.db.prepare('SELECT tag FROM tags WHERE id=?').get('one').tag, 'featured');
  const preview = doc => previewPatch(index, built.revision, [{ op: 'put', doc }]);
  assert.equal((await preview(entity('two', { attributes: { sku: 'A' } }))).blocking[0].code, 'NOT_UNIQUE');
  assert.ok((await preview({ ...price, attributes: [] })).blocking.length);
  const diff = await preview({ ...item, body: 'after' });
  assert.deepEqual(diff.blocking, []);
  const receipt = await commitPatch(root, diff);
  assert.equal((await build()).revision, receipt.revision);
  assert.equal(index.get('one').body, 'after');
});

test('local references and defaults resolve against published records only, remote targets remain unmounted', async t => {
  const { build, put } = fixture(t);
  const owner = { key: 'owner', name: 'Owner', type: 'reference' };
  const relation = doc('relation', 'knows');
  const source = target => entity('one', { relations: [{ id: 'link', type: 'knows', weight: 1, target }] });
  put(project, { ...category, attributes: [owner] }, relation, source(ref('absent')));
  assert.equal((await build()).diagnostics[0].code, 'TARGET_MISSING');
  put(source({ project: 'other', id: '../wrong' }));
  assert.equal((await build()).diagnostics[0].code, 'INVALID_REFERENCE');
  put(source(ref('one', 'other')));
  const remote = await build();
  assert.equal(remote.complete, true);
  assert.equal(remote.unresolved, 1);
  put({ ...category, attributes: [{ ...owner, default: ref('absent') }] });
  assert.equal((await build()).diagnostics[0].code, 'TARGET_MISSING');
  put(category, doc('proposal', 'draft'), { ...project, links: [ref('draft')] });
  assert.equal((await build()).diagnostics[0].code, 'REFERENCED');
});

test('a broken shortcut is reviewable, duplicate IDs in either order block indexed validation', async t => {
  const { cache, put, build } = fixture(t);
  const broken = { id: 'go', to: ref('gone') };
  const sheet = links => doc('sheet', 'from', { links });
  put(project, sheet([broken, { to: ref('from') }]));
  const result = await build();
  assert.equal(result.complete, true);
  assert.equal(result.reviewCounts.brokenShortcuts, 1);
  assert.equal(result.edges, 0);
  const index = openIndex(cache);
  try {
    assert.deepEqual([...index.usages('gone')], [ref('from')]);
    assert.equal(index.db.prepare('SELECT count(*) AS n FROM shortcuts').get().n, 2);
  } finally { index.close(); }
  for (const to of [ref('from'), ref('elsewhere', 'remote')]) {
    const other = { id: 'go', to };
    for (const links of [[other, broken], [broken, other]]) {
      put(sheet(links));
      assert.equal((await build()).diagnostics[0].code, 'DUPLICATE_SHORTCUT');
    }
  }
});

test('only one writer can publish and cancellation preserves a previously verified snapshot', async t => {
  const { cache, build, put } = fixture(t);
  put(project, category, entity('one'));
  const first = await build();
  const reader = openIndex(cache);
  t.after(() => reader.close());
  put(entity('one', { body: 'pending' }));
  let second;
  const controller = new AbortController();
  const aborted = await build(controller.signal, async ({ phase }) => {
    if (phase !== 'verifying') return;
    assert.equal(reader.revision, first.revision);
    assert.throws(() => reader.read(c => c.get('one')), /Pending/);
    second = await build();
    controller.abort();
  });
  assert.equal(aborted.diagnostics[0].code, 'ABORTED');
  assert.equal(second.complete, false);
  assert.equal(reader.read(c => c.get('one')).body, '');
  assert.equal(reader.revision, first.revision);
  const last = await build();
  assert.equal(last.complete, true);
  assert.notEqual(last.revision, first.revision);
  assert.equal(reader.read(c => c.get('one')).body, 'pending');
});

test('drafts reserve IDs without permitting references, unmarked paths are occupied', async t => {
  const { cache, root, build, put } = fixture(t);
  put(project, doc('proposal', 'draft', { body: 'Unpublished article' }));
  fs.mkdirSync(path.join(root, 'sheets'));
  fs.writeFileSync(path.join(root, 'sheets/note.md'), 'Ordinary note');
  const first = await build();
  assert.equal(first.docs, 1);
  const reader = openIndex(cache);
  t.after(() => reader.close());
  const preview = doc => previewPatch(reader, first.revision, [{ op: 'put', doc }]);
  assert.equal((await preview(doc('sheet', 'draft'))).blocking[0].code, 'KIND_CHANGE');
  assert.equal((await preview(doc('sheet', 'note'))).blocking[0].code, 'PATH_CONFLICT');
  assert.equal((await preview({ ...project, links: [ref('draft')] })).blocking[0]?.code, 'REFERENCED');
  put(doc('proposal', 'draft', { body: 'Revised proposal' }));
  const second = await build();
  assert.equal(second.revision, first.revision);
  assert.notEqual(second.proposalDigest, first.proposalDigest);
});

test('indexed uniqueness checks exact decimals across a branch and reports incompatible values outside facets', async t => {
  const { cache, build, put } = fixture(t);
  const attributes = [{ key: 'amount', name: 'Amount', type: 'decimal', unique: true }];
  put(project, { ...category, attributes }, doc('category', 'goods', { parent: 'items' }),
    entity('a', { attributes: { amount: '10.000' } }),
    entity('b', { category: 'goods', attributes: { amount: '010' } }));
  assert.equal((await build()).diagnostics[0].code, 'NOT_UNIQUE');
  put(entity('b', { category: 'goods', attributes: { amount: 10 } }));
  const result = await build();
  assert.equal(result.reviewCounts.needsReview, 1);
  const reader = openIndex(cache);
  try {
    assert.deepEqual(reader.db.prepare('SELECT id FROM facets').all().map(r => r.id), ['a']);
    const diff = await previewPatch(reader, result.revision, [
      { op: 'put', doc: entity('c', { attributes: { amount: '10.0' } }) }
    ]);
    assert.equal(diff.blocking[0]?.code, 'NOT_UNIQUE');
  } finally { reader.close(); }
});

test('incremental staging removes a document and its derived rows without changing active readers', async t => {
  const { root, cache, put, build } = fixture(t);
  const { startGeneration, inputRows, derivedRows } = require('../core/index/store.cjs');
  const { compileSchema } = require('../core/v2/schema.cjs');
  const one = entity('one', { body: 'unmistakable', tags: ['tagged'], attributes: { score: 1 } });
  put(project, { ...category, attributes: [{ key: 'score', type: 'integer', name: 'Score' }] }, one);
  const built = await build();
  const reader = openIndex(cache);
  t.after(() => reader.close());
  const stage = startGeneration(cache, root, 'shop', { reset: false });
  try {
    const schema = compileSchema(stage.index.definitions());
    derivedRows(stage, schema).remove('one');
    inputRows(stage, 'shop').remove(pathFor(one));
    assert.equal(stage.index.get('one'), undefined);
    assert.equal(stage.index.hash(pathFor(one)), null);
    assert.deepEqual([...stage.index.usages('items')], []);
    for (const table of ['entities', 'tags', 'facets', 'chunks']) {
      assert.equal(stage.db.prepare('SELECT count(*) AS n FROM ' + table + ' WHERE id=?').get('one').n, 0);
    }
    const search = built.fts5 ? 'SELECT id FROM search WHERE search MATCH ?' : 'SELECT id FROM postings WHERE term=?';
    assert.equal(stage.db.prepare(search).get('unmistakable'), undefined);
    assert.equal(reader.db.prepare(search).get('unmistakable').id, 'one');
  } finally { stage.close(); }
  assert.equal(reader.revision, built.revision);
  assert.equal(reader.get('one').body, 'unmistakable');
});

test('typed reference usages ignore text fields that happen to be named project and id', async t => {
  const { cache, build, put } = fixture(t);
  const field = (key, type) => ({ key, type, name: key });
  put(project, { ...category, attributes: [field('project', 'text'), field('id', 'text'), field('owner', 'reference')] },
    entity('text'), entity('real'), entity('source', { attributes: { project: 'shop', id: 'text', owner: ref('real') } }));
  assert.equal((await build()).complete, true);
  const index = openIndex(cache);
  try {
    assert.deepEqual([...index.usages('real')], [ref('source')]);
    assert.deepEqual([...index.usages('text')], []);
  } finally { index.close(); }
});

for (const fts5 of [true, false]) {
  test((fts5 ? 'FTS5' : 'postings') + ' preserve whole words across bounded UTF-8 sections', async t => {
    const { cache, build, put } = fixture(t);
    const bodies = {
      simple: ' '.repeat(65533) + 'zeppelin',
      unicode: '🚀' + ' '.repeat(65526) + 'дирижабль',
      long: 'a'.repeat(65536 * 3) + 'suffix zeppelin'
    };
    put(project, category, ...Object.entries(bodies).map(([id, body]) => entity(id, { body })));
    const built = await build(undefined, undefined, { fts5 });
    assert.equal(built.complete, true, JSON.stringify(built.diagnostics));
    assert.equal(built.fts5, fts5);
    const index = openIndex(cache);
    t.after(() => index.close());
    const search = index.db.prepare(fts5
      ? 'SELECT id,part FROM search WHERE search MATCH ? ORDER BY id'
      : 'SELECT id,part FROM postings WHERE term=? ORDER BY id');
    const hits = term => search.all(term).map(r => r.id);
    assert.deepEqual(hits('zeppelin'), ['long', 'simple']);
    assert.deepEqual(hits('дирижабль'), ['unicode']);
    for (const fragment of ['zep', 'pelin', 'дир', 'ижабль', 'suffix']) assert.deepEqual(hits(fragment), []);
    const chunks = index.db.prepare('SELECT text FROM chunks WHERE id=? ORDER BY part');
    for (const [id, body] of Object.entries(bodies)) {
      const sections = chunks.all(id).map(r => Buffer.from(r.text));
      assert.ok(sections.every(bytes => bytes.length <= 65536));
      assert.equal(sections.map(bytes => bytes.toString('utf8')).join(''), body);
      const term = id === 'unicode' ? 'дирижабль' : 'zeppelin';
      const { part } = search.all(term).find(hit => hit.id === id);
      assert.ok(sections[part].toString('utf8').includes(term));
    }
  });
}

test('deleting a sheet counts every unchanged shortcut in preview, commit and rebuild', async t => {
  const { root, cache, put, build } = fixture(t);
  const target = doc('sheet', 'target');
  const links = ['go', 'again'].map(id => ({ id, to: ref('target') }));
  put(project, target, doc('sheet', 'from', { links }));
  const first = await build();
  const index = openIndex(cache);
  t.after(() => index.close());
  const diff = await previewPatch(index, first.revision, [
    { op: 'remove', id: 'target', acknowledgeBrokenShortcuts: true }
  ]);
  assert.deepEqual(diff.blocking, []);
  assert.equal(diff.counts.brokenShortcuts, 2);
  const receipt = await commitPatch(root, diff);
  const rebuilt = await build();
  assert.equal(rebuilt.revision, receipt.revision);
  assert.equal(rebuilt.reviewCounts.brokenShortcuts, 2);
  assert.deepEqual(rebuilt.review, diff.review);
});
