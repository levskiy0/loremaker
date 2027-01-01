const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathFor, formatDoc } = require('../core/v2/document.cjs');
const { previewPatch } = require('../core/v2/patch.cjs');
const { commitPatch } = require('../core/v2/commit.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { track } = require('../core/index/watch.cjs');

const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const project = doc('project', 'shop');
const items = doc('category', 'items');
const other = doc('category', 'other');
const entity = (id, data) => doc('entity', id, { category: 'items', ...data });
const ref = (id, project = 'shop') => ({ project, id });
const ids = index => index.db.prepare('SELECT id FROM documents ORDER BY id').all().map(row => row.id);

async function fixture(t, docs, options = {}) {
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-watch-'));
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(parent, 'state');
  const root = path.join(parent, 'root');
  const cache = path.join(parent, 'cache');
  const events = [];
  let index, watcher;
  t.after(async () => {
    await watcher?.close();
    index?.close();
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const file = d => path.join(root, pathFor(d));
  function put(d) {
    fs.mkdirSync(path.dirname(file(d)), { recursive: true });
    fs.writeFileSync(file(d), formatDoc(d));
  }
  put(project);
  for (const d of docs) put(d);
  const generation = await buildIndex(root, cache, undefined, undefined, options);
  assert.ok(generation.complete, JSON.stringify(generation.diagnostics));
  index = openIndex(cache);
  let notify;
  const nextDelta = () => new Promise(resolve => { notify = resolve; });
  watcher = track(root, index, delta => {
    events.push(delta);
    notify?.(delta);
    notify = undefined;
  }, { watch: false, ...options });
  assert.equal(watcher.complete, false);
  const initial = await watcher.flush();
  assert.equal(initial.state, 'ready', JSON.stringify(initial.diagnostics));
  events.length = 0;
  const hint = d => watcher.enqueue(pathFor(d));
  const edit = d => { put(d); hint(d); return watcher.flush(); };
  return { root, cache, index, watcher, file, put, hint, edit, events, nextDelta };
}

test('burst, missed rename and invalid body', async t => {
  const id = 'one';
  const one = entity(id, { body: 'original' });
  const two = entity('two');
  const { root, cache, index, watcher, file, put, hint, events } = await fixture(t, [items, other, one, two]);
  put({ ...one, body: 'updated' });
  for (let i = 0; i < 20; i++) hint(one);
  assert.equal(watcher.complete, false);
  const delta = await watcher.flush();
  assert.equal(delta.state, 'ready', JSON.stringify(delta.diagnostics));
  assert.equal(delta.metrics.reparsed, 1);
  assert.equal(delta.metrics.reads, 1);
  assert.deepEqual(delta.changedIds, [id]);
  assert.equal(index.get(id).body, 'updated');
  assert.deepEqual(events, [delta]);
  const valid = delta;
  fs.appendFileSync(file(one), Buffer.from([0xff]));
  hint(one);
  const invalid = await watcher.flush();
  assert.equal(invalid.revision, valid.revision);
  assert.equal(invalid.state, 'degraded');
  assert.equal(invalid.diagnostics[0].code, 'INVALID_UTF8');
  assert.equal(watcher.complete, false);
  assert.equal(index.revision, null);
  assert.equal(index.generation.revision, valid.revision);
  assert.equal(index.get(id).body, 'updated');
  assert.deepEqual(invalid.changedIds, []);
  assert.equal(fs.readFileSync(file(one)).at(-1), 0xff);

  fs.unlinkSync(file(one));
  fs.unlinkSync(file(two));
  put({ ...one, category: 'other' });
  watcher.enqueue({ overflow: true });
  const moved = await watcher.flush();
  assert.equal(moved.state, 'ready', JSON.stringify(moved.diagnostics));
  assert.deepEqual(moved.changedIds, [id]);
  assert.deepEqual(moved.removedIds, ['two']);
  assert.equal(index.header(id).category, 'other');
  const rebuilt = await buildIndex(root, cache + '-fresh');
  const fresh = openIndex(cache + '-fresh');
  try {
    assert.deepEqual(ids(index), ids(fresh));
    assert.equal(moved.revision, rebuilt.revision);
    assert.deepEqual(index.generation.counts, rebuilt.counts);
  } finally { fresh.close(); }
});

test('one field edit refreshes 500 inherited bindings and removes 250 incompatible projections', async t => {
  const price = doc('type', 'price', { attributes: [{ key: 'amount', name: 'Amount', type: 'integer' }] });
  const field = doc('field', 'cost', { key: 'cost', type: 'price', default: { amount: 2 } });
  const children = Array.from({ length: 500 }, (_, i) => entity('n-' + i, {
    category: 'other', attributes: i % 2 ? { cost: { amount: 1 } } : {}, body: 'Unchanged ' + i
  }));
  const { index, edit, file, watcher } = await fixture(t, [
    price, field, { ...items, bundles: ['cost'] }, { ...other, parent: 'items' }, ...children
  ]);
  const before = fs.readFileSync(file(children[1]));
  const next = { ...price, attributes: [{ ...price.attributes[0], min: 2 }] };
  const schemaChange = await edit(next);
  assert.equal(schemaChange.state, 'ready', JSON.stringify(schemaChange.diagnostics));
  assert.equal(schemaChange.metrics.reads, 1);
  assert.equal(schemaChange.metrics.reparsed, 1);
  assert.equal(schemaChange.metrics.entityWrites, 0);
  assert.equal(schemaChange.metrics.reviewCount, 250);
  assert.equal(index.generation.reviewCounts.needsReview, 250);
  assert.deepEqual(fs.readFileSync(file(children[1])), before);
  const facets = index.db.prepare("SELECT number,explicit,count(*) AS n FROM facets WHERE field='cost.amount' GROUP BY number,explicit");
  const values = () => facets.all().map(r => [r.number, r.explicit, r.n]);
  assert.deepEqual(values(), [[2, 0, 250]]);
  assert.equal((await edit({ ...field, default: { amount: 5 } })).metrics.reparsed, 1);
  assert.deepEqual(values(), [[5, 0, 250]]);
  assert.equal((await edit(price)).metrics.reviewCount, 0);
  assert.deepEqual(values(), [[1, 1, 250], [5, 0, 250]]);
  const verified = await watcher.verify();
  assert.equal(verified.metrics.reparsed, 0);
  assert.equal(verified.metrics.reads, 505);
  assert.equal(verified.revision, index.revision);
});

test('a receipt delivers both paths of a move after commit and stale reviews cannot install', async t => {
  const one = entity('one');
  const { root, index, watcher, edit, file } = await fixture(t, [items, other, one]);
  const diff = await previewPatch(index, index.revision, [{ op: 'move', id: 'one', category: 'other', parent: null }]);
  const receipt = await commitPatch(root, diff);
  assert.equal(watcher.complete, false);
  const updated = await watcher.flush();
  assert.equal(updated.revision, receipt.revision);
  assert.deepEqual(updated.changedIds, ['one']);
  assert.deepEqual(updated.removedIds, []);
  assert.equal(index.header('one').category, 'other');
  assert.equal(updated.metrics.reparsed, 1);
  assert.equal(updated.metrics.reads, 1);
  const put = { op: 'put', doc: entity('two') };
  const stale = await previewPatch(index, index.revision, [put]);
  const broken = await edit(entity('missing', { parent: 'ghost' }));
  assert.equal(broken.state, 'degraded');
  await assert.rejects(commitPatch(root, stale), { code: 'CONFLICT' });
  assert.equal(fs.existsSync(file(put.doc)), false);
  fs.unlinkSync(file(entity('missing')));
  await watcher.verify();
  const saved = await commitPatch(root, await previewPatch(index, index.revision, [put]));
  assert.equal((await watcher.flush()).revision, saved.revision);
});

test('a root-only hint keeps reads pending between writer unlock and the editor result', async t => {
  const { root, index, watcher } = await fixture(t, [items]);
  const approval = watcher.beginReview(index.revision, ['project.md']);
  const lock = path.join(root, '.lore-write.lock');
  fs.writeFileSync(lock, 'writer');
  fs.renameSync(path.join(root, 'categories'), path.join(root, 'old-categories'));
  watcher.enqueue(path.basename(root));
  fs.unlinkSync(lock);

  assert.equal(watcher.state, 'pending');
  assert.equal(index.revision, null);
  assert.equal(approval.current(), true);
  approval.release();
  assert.equal(watcher.complete, false);
  assert.deepEqual((await watcher.flush()).removedIds, ['items']);
  assert.equal(watcher.complete, true);
});

test('a routine sweep waits for the save in progress and then sees what was missed', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const one = entity('one');
  const { watcher, index, put } = await fixture(t, [items, one]);
  const base = index.revision;
  const approval = watcher.beginReview(base, ['categories/items/objects/two.md']);
  // Both sweeps fall due while a slow disk is still writing.
  t.mock.timers.tick(900000);
  assert.equal(approval.current(), true);
  assert.equal(index.revision, base);
  put({ ...one, name: 'missed' });
  approval.release();
  assert.equal(watcher.complete, false);
  await watcher.flush();
  assert.equal(index.header('one').name, 'missed');
  assert.equal(watcher.complete, true);
});

test('a look around that began before a save does not refuse it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const one = entity('one');
  const { watcher, index, put } = await fixture(t, [items, one]);
  t.mock.timers.tick(60000);
  put({ ...one, name: 'foreign' });
  const approval = watcher.beginReview(index.revision, ['categories/items/objects/two.md']);
  for (let i = 0; i < 40; i++) await new Promise(done => setImmediate(() => require('node:fs').stat(__filename, done)));
  const until = performance.now() + 1500;
  while (performance.now() < until) await new Promise(done => setImmediate(done));
  assert.equal(approval.current(), true);
  approval.release();
  await watcher.flush();
  assert.equal(index.header('one').name, 'foreign');
});

test('the folder of the last save, named late, does not refuse the next save', { skip: process.platform === 'linux' }, async t => {
  let named;
  t.mock.method(fs, 'watch', (root, options, listener) => {
    named = key => listener('change', key);
    return { close() {}, on() {} };
  });
  const one = entity('one'), folder = 'categories/items/objects', settle = () => new Promise(done => setTimeout(done, 200));
  const { root, index, watcher, put } = await fixture(t, [items, one], { watch: true });
  const diff = await previewPatch(index, index.revision, [{ op: 'put', doc: { ...one, name: 'saved' } }]);
  await commitPatch(root, diff);
  await watcher.flush();
  const approval = watcher.beginReview(index.revision, ['relations/new.md']);
  named(folder);
  await settle();
  assert.equal(approval.current(), true);
  // The project folder is named by its own name.
  named('root');
  assert.equal(watcher.state, 'ready');
  await settle();
  assert.equal(approval.current(), true);
  // A real difference in the same folder still refuses it.
  put(entity('foreign'));
  named(folder);
  await settle();
  assert.equal(approval.current(), false);
  approval.release();
  await watcher.flush();
  assert.deepEqual(ids(index), ['foreign', 'items', 'one', 'shop']);
});

test('the project folder, named late, holds up nobody unless something in it is new', { skip: process.platform === 'linux' }, async t => {
  let named;
  t.mock.method(fs, 'watch', (root, options, listener) => {
    named = key => listener('change', key);
    return { close() {}, on() {} };
  });
  const settle = () => new Promise(done => setTimeout(done, 400));
  const { root, index, watcher, put } = await fixture(t, [items], { watch: true });
  const diff = await previewPatch(index, index.revision, [{ op: 'put', doc: doc('relation', 'near') }]);
  await commitPatch(root, diff);
  await watcher.flush();
  const { revision } = index;
  named('root');
  assert.equal(watcher.state, 'ready');
  await settle();
  assert.deepEqual([watcher.state, index.revision], ['ready', revision]);
  put(doc('relation', 'far'));
  named('root');
  await settle();
  await watcher.flush();
  assert.deepEqual(ids(index), ['far', 'items', 'near', 'shop'], JSON.stringify(watcher.latest));
});

test('concurrent flushes, a delayed OS hint and explicit verification keep the full delta', async t => {
  const one = entity('one');
  const two = entity('two');
  let observe;
  const { watcher, hint, put, index, events } = await fixture(t, [items, one, two], {
    onProgress: progress => observe?.(progress)
  });
  let second, verification;
  observe = ({ phase }) => {
    if (phase !== 'verifying' || second) return;
    hint(one);
    put({ ...two, body: 'later' });
    hint(two);
    second = watcher.flush();
    verification = watcher.verify();
  };
  put({ ...one, body: 'first' });
  hint(one);
  const delta = await watcher.flush();
  assert.equal(delta.state, 'ready', JSON.stringify(delta.diagnostics));
  assert.deepEqual(delta.changedIds, ['one', 'two']);
  assert.deepEqual(delta, await second);
  assert.deepEqual(delta, await verification);
  assert.deepEqual(events, [delta]);
  assert.equal(delta.metrics.reparsed, 2);
  assert.equal(index.get('one').body, 'first');
  assert.equal(index.get('two').body, 'later');
});

test('duplicate hints arriving during a real save keep its changed ID and single reparse', async t => {
  const one = entity('one');
  let duplicate;
  const { root, index, watcher, hint } = await fixture(t, [items, one], {
    watch: true, onProgress: ({ phase }) => { if (phase === 'verifying') duplicate?.(); }
  });
  duplicate = () => { duplicate = null; hint(one); };
  const diff = await previewPatch(index, index.revision, [{ op: 'put', doc: { ...one, body: 'new' } }]);
  const receipt = await commitPatch(root, diff);
  const delta = await watcher.flush();
  assert.deepEqual(delta.changedIds, ['one']);
  assert.equal(delta.metrics.reparsed, 1);
  assert.equal(index.revision, receipt.revision);
  assert.equal(watcher.complete, true);
});

test('metadata and byte sweeps, debounce and deadline use the supplied clock', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const one = entity('one');
  const { watcher, index, hint, put, events, file, nextDelta } = await fixture(t, [items, one]);
  const tick = ms => t.mock.timers.tick(ms);
  put({ ...one, name: 'new' });
  hint(one);
  tick(149);
  assert.equal(events.length, 0);
  const debounced = nextDelta();
  tick(1);
  const first = await debounced;
  assert.equal(index.header('one').name, 'new');
  assert.equal(first.metrics.reparsed, 1);
  fs.utimesSync(file(one), 1, 1);
  const deadline = nextDelta();
  for (let i = 0; i < 10; i++) { hint(one); tick(100); }
  const touched = await deadline;
  assert.equal(touched.metrics.reparsed, 0);
  assert.equal(touched.revision, first.revision);
  assert.deepEqual(touched.changedIds, []);
  put({ ...one, name: 'missed' });
  tick(60000 - 1150);
  const swept = await watcher.flush();
  assert.equal(swept.metrics.reads, 1);
  assert.equal(index.header('one').name, 'missed');
  tick(900000 - 60000);
  const bytes = await watcher.flush();
  assert.equal(bytes.metrics.reads, 3);
  assert.equal(bytes.metrics.reparsed, 0);
  await watcher.close();
  tick(900000);
  assert.equal(watcher.state, 'closed');
  assert.equal(events.length, 4);
});

test('in-flight writes, failed verification and cancellation keep the previous generation', async t => {
  const one = entity('one');
  let during;
  const { watcher, root, index, put, hint, events } = await fixture(t, [items, one], {
    onProgress: ({ phase }) => { if (phase === 'verifying') during?.(); }
  });
  const baseline = index.revision;
  const lock = path.join(root, '.lore-write.lock');
  fs.writeFileSync(lock, 'unresolved writer');
  put({ ...one, body: 'partial' });
  hint(one);
  const blocked = await watcher.flush();
  assert.equal(blocked.state, 'pending');
  assert.equal(blocked.complete, false);
  assert.equal(index.generation.revision, baseline);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'unresolved writer');
  fs.unlinkSync(lock);
  during = () => put({ ...one, body: 'competing edit' });
  const conflict = await watcher.verify();
  assert.equal(conflict.state, 'degraded');
  assert.deepEqual(conflict.changedIds, []);
  assert.equal(index.get('one').body, '');
  during = () => watcher.close();
  const stopped = await watcher.verify();
  assert.equal(stopped.state, 'closed');
  assert.equal(index.generation.revision, baseline);
  assert.equal(index.get('one').body, '');
  assert.equal(fs.existsSync(lock), false);
  assert.equal(events.length, 2);
  assert.equal((await watcher.flush()).state, 'closed');
});

test('parent and edge edits invalidate reverse usages, reparented targets are revalidated', async t => {
  const child = entity('child', { parent: 'parent' });
  const owner = entity('parent');
  const relation = doc('relation', 'related', { target: 'items' });
  const target = entity('target', { category: 'other' });
  const link = { id: 'edge', type: 'related', target: ref('target'), weight: 3 };
  const source = entity('source', { relations: [link] });
  const { watcher, index, file, edit, put, hint } = await fixture(t, [
    items, { ...other, parent: 'items' }, child, owner, target, source, relation
  ]);
  const detached = await edit({ ...child, parent: 'target' });
  assert.equal(detached.state, 'ready');
  assert.deepEqual([...index.children('parent')], []);
  assert.deepEqual([...index.children('target')].map(d => d.id), ['child']);
  put({ ...target, body: 'Also edited in this batch' });
  hint(target);
  const bad = await edit(other);
  assert.equal(bad.state, 'ready');
  assert.deepEqual(bad.changedIds, ['other', 'target']);
  assert.equal(index.generation.review[0]?.code, 'TARGET_TYPE');
  assert.equal(index.generation.review[0].ref.id, 'source');
  assert.equal(index.header('other').parent, undefined);
  const fixed = await edit({ ...source, relations: [{ ...link, target: ref('parent') }] });
  assert.equal(fixed.state, 'ready');
  assert.equal(index.generation.reviewCounts.review, 0);
  assert.deepEqual([...index.usages('target')], [ref('child')]);
  assert.deepEqual([...index.usages('parent')], [ref('source')]);
  fs.unlinkSync(file(owner));
  const deleted = await watcher.verify();
  assert.equal(deleted.state, 'degraded');
  assert.equal(deleted.diagnostics[0].code, 'TARGET_MISSING');
  assert.equal(index.header('parent').name, 'parent');
  const resolved = await edit({ ...source, relations: [] });
  assert.deepEqual(resolved.removedIds, ['parent']);
  assert.equal(index.generation.edges, 0);
  assert.equal(index.generation.counts.totalLinks, 0);
  assert.equal(index.db.prepare('SELECT count(*) AS n FROM edges').get().n, 0);
});

test('drafts cannot satisfy links, offline edges and sheet shortcuts stay distinct', async t => {
  const link = doc('sheet', 'map', { links: [{ id: 'jump', to: ref('view') }] });
  const sheet = doc('sheet', 'view');
  const relation = doc('relation', 'related');
  const source = entity('source', { relations: [
    { id: 'see', type: 'related', target: ref('view', 'offline'), weight: 1 }
  ] });
  const { watcher, index, file, edit } = await fixture(t, [items, sheet, link, relation, source]);
  const initial = index.revision;
  const digest = index.generation.proposalDigest;
  const draft = await edit(doc('proposal', 'draft'));
  assert.equal(draft.revision, initial);
  assert.notEqual(index.generation.proposalDigest, digest);
  fs.unlinkSync(file(sheet));
  const missing = await watcher.verify();
  assert.equal(missing.state, 'ready');
  assert.equal(index.generation.reviewCounts.brokenShortcuts, 1);
  const proposal = doc('proposal', 'view');
  const collision = await edit(proposal);
  assert.equal(collision.state, 'degraded');
  assert.equal(collision.diagnostics[0].code, 'REFERENCED');
  assert.equal(index.header('view'), undefined);
  fs.unlinkSync(file(proposal));
  const restored = await edit(sheet);
  assert.equal(restored.state, 'ready');
  assert.equal(index.generation.reviewCounts.brokenShortcuts, 0);
  assert.equal(index.generation.unresolved, 1);
  assert.equal(index.generation.edges, 1);
  assert.equal(index.db.prepare('SELECT targetProject FROM edges').get().targetProject, 'offline');
  assert.equal(index.db.prepare('SELECT targetProject FROM shortcuts').get().targetProject, 'shop');
  assert.equal((await edit({ ...source, relations: [] })).state, 'ready');
  assert.equal(index.generation.unresolved, 0);
});

test('a retained broken shortcut blocks a proposal with its destination ID before installation', async t => {
  const sheet = doc('sheet', 'map', { links: [{ id: 'jump', to: ref('gone') }] });
  const { root, index, watcher, file } = await fixture(t, [sheet]);
  const draft = doc('proposal', 'gone');
  const putDraft = { op: 'put', doc: draft };
  const blocked = await previewPatch(index, index.revision, [putDraft]);
  assert.deepEqual(blocked.blocking, [{ code: 'REFERENCED', ref: ref('map'), file: 'sheets/map.md', path: 'gone' }]);
  await assert.rejects(commitPatch(root, blocked), { code: 'UNREVIEWED_PATCH' });
  assert.equal(fs.existsSync(file(draft)), false);
  const resolved = await previewPatch(index, index.revision, [putDraft, { op: 'put', doc: { ...sheet, links: [] } }]);
  assert.equal(resolved.counts.blocking, 0);
  await commitPatch(root, resolved);
  assert.equal((await watcher.flush()).state, 'ready');
  assert.equal(index.header('gone').kind, 'proposal');
});

test('a live manifest edit is included even if only another file was hinted', async t => {
  const one = entity('one');
  const { index, put, edit } = await fixture(t, [items, one]);
  put({ ...project, name: 'New name' });
  const result = await edit({ ...one, name: 'Changed' });
  assert.equal(result.state, 'ready');
  assert.deepEqual(result.changedIds, ['one', 'shop']);
  assert.equal(index.generation.title, 'New name');
});

test('fallback postings, large headers and an unmarked destination survive incremental indexing', async t => {
  const one = entity('one', { body: 'zephyr', custom: 'a'.repeat(100000) });
  const { index, edit, file, hint, watcher } = await fixture(t, [items, one], { fts5: false });
  const hits = index.db.prepare('SELECT id FROM postings WHERE term=?');
  const delta = await edit({ ...one, body: 'opalescent' });
  assert.equal(delta.state, 'ready');
  assert.equal(hits.get('zephyr'), undefined);
  assert.equal(hits.get('opalescent').id, 'one');
  fs.writeFileSync(file(one), 'ordinary note');
  hint(one);
  const plain = await watcher.flush();
  assert.deepEqual(plain.removedIds, ['one']);
  assert.equal(hits.get('opalescent'), undefined);
  assert.equal(index.header('one'), undefined);
  assert.equal(index.hash(pathFor(one)).length, 64);
});

test('a lock appearing between hints also blocks review and fresh reads', async t => {
  const { root, watcher, index } = await fixture(t, [items]);
  const lock = path.join(root, '.lore-write.lock');
  const revision = index.revision;
  fs.writeFileSync(lock, 'busy');
  assert.equal(watcher.latest.complete, false);
  assert.equal(index.revision, null);
  const preview = await previewPatch(index, revision, [{ op: 'put', doc: entity('one') }]);
  assert.equal(preview.blocking[0].code, 'STALE_BASE');
  fs.unlinkSync(lock);
  assert.equal((await watcher.verify()).revision, revision);
});

test('an idle flush does not claim another reparse', async t => {
  const { watcher, edit } = await fixture(t, [items]);
  assert.equal((await edit(entity('one'))).metrics.reparsed, 1);
  const idle = await watcher.flush();
  assert.equal(idle.metrics.reads, 0);
  assert.equal(idle.metrics.reparsed, 0);
  assert.deepEqual(idle.changedIds, []);
});

test('a delayed macOS parent directory hint is covered by the same receipt', async t => {
  const one = entity('one');
  let delayed, validations = 0;
  const { root, index, watcher } = await fixture(t, [items, one], {
    onProgress: ({ phase }) => {
      if (phase === 'reading') validations++;
      if (phase === 'verifying') delayed?.();
    }
  });
  validations = 0;
  delayed = () => { delayed = null; watcher.enqueue('categories/items/objects'); };
  const diff = await previewPatch(index, index.revision, [{ op: 'put', doc: { ...one, body: 'changed' } }]);
  const receipt = await commitPatch(root, diff);
  const result = await watcher.flush();
  assert.equal(result.revision, receipt.revision);
  assert.equal(validations, 1);
  assert.equal(result.metrics.reads, 1);
});

for (const when of ['before refresh', 'during verification']) {
  test('a receipt cannot hide an in-place sibling edit hinted only by directory ' + when, async t => {
    const one = entity('one'), two = entity('two');
    let delayed;
    const { root, index, watcher, put } = await fixture(t, [items, one, two], {
      onProgress: ({ phase }) => { if (phase === 'verifying') delayed?.(); }
    });
    const diff = await previewPatch(index, index.revision, [{ op: 'put', doc: { ...one, body: 'saved' } }]);
    const receipt = await commitPatch(root, diff);
    const change = () => {
      delayed = undefined;
      put({ ...two, body: 'external' });
      watcher.enqueue('categories/items/objects');
    };
    if (when === 'before refresh') change();
    else delayed = change;
    const delta = await watcher.flush();
    assert.equal(delta.state, 'ready');
    assert.deepEqual(delta.changedIds, ['one', 'two']);
    assert.notEqual(delta.revision, receipt.revision);
    assert.equal(index.get('two').body, 'external');
    assert.equal((await watcher.verify()).revision, delta.revision);
  });
}

test('a receipt does not hide a sibling deletion reported by its containing directory', async t => {
  const one = entity('one');
  const two = entity('two');
  const { root, index, watcher, file } = await fixture(t, [items, one, two]);
  const diff = await previewPatch(index, index.revision, [{ op: 'put', doc: { ...one, body: 'changed' } }]);
  const receipt = await commitPatch(root, diff);
  fs.unlinkSync(file(two));
  watcher.enqueue('categories/items/objects');
  const delta = await watcher.flush();
  assert.equal(delta.state, 'ready', JSON.stringify(delta.diagnostics));
  assert.deepEqual(delta.changedIds, ['one']);
  assert.deepEqual(delta.removedIds, ['two']);
  assert.equal(index.header('two'), undefined);
  assert.notEqual(delta.revision, receipt.revision);
  assert.equal((await watcher.verify()).revision, delta.revision);
});

test('a failed overlapping batch retains earlier published changes until recovery', async t => {
  const one = entity('one');
  const two = entity('two');
  const three = entity('three');
  let during;
  const { watcher, events, file, index, put, hint } = await fixture(t, [items, one, two, three], {
    onProgress: ({ phase }) => { if (phase === 'verifying') during?.(); }
  });
  during = () => {
    during = undefined;
    fs.appendFileSync(file(two), Buffer.from([0xff]));
    hint(two);
  };
  put({ ...one, body: 'published' });
  hint(one);
  fs.unlinkSync(file(three));
  hint(three);
  const failed = await watcher.flush();
  assert.equal(failed.state, 'degraded');
  assert.equal(failed.diagnostics[0].code, 'INVALID_UTF8');
  assert.equal(index.get('one').body, 'published');
  assert.equal(index.header('three'), undefined);
  assert.equal(index.revision, null);
  assert.deepEqual(events, [failed]);
  put(two);
  hint(two);
  const recovered = await watcher.flush();
  assert.equal(recovered.state, 'ready');
  assert.equal(recovered.revision, failed.revision);
  assert.deepEqual(recovered.changedIds, ['one']);
  assert.deepEqual(recovered.removedIds, ['three']);
  assert.deepEqual(recovered.invalidatedIds, ['one']);
  assert.equal(recovered.metrics.reparsed, 0);
  assert.deepEqual(events, [failed, recovered]);
  const verified = await watcher.verify();
  assert.deepEqual(verified.changedIds, []);
  assert.deepEqual(verified.removedIds, []);
});
