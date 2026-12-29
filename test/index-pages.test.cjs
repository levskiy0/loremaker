const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathFor, formatDoc } = require('../core/v2/document.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { authorize, readScope, compileScope } = require('../core/query/access.cjs');
const { cache, payloads } = require('../core/query/cache.cjs');
const { page, section, summaries } = require('../core/query/page.cjs');

const ref = (id, project = 'shop') => ({ project, id });
const entity = (id, fields) => ({ kind: 'entity', id, category: 'items', ...fields });
const ids = result => result.items.map(item => item.ref.id);

async function fixture(t, docs, project = 'shop') {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-pages-'));
  const root = path.join(base, 'root');
  const dir = path.join(base, 'index');
  let index;
  t.after(() => {
    index?.close();
    fs.rmSync(base, { recursive: true, force: true });
  });
  async function publish(...changes) {
    for (const item of changes) {
      const doc = { lore: 2, name: item.id, body: '', ...item };
      const file = path.join(root, pathFor(doc));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, formatDoc(doc));
    }
    const previous = process.env.LORE_STATE_DIR;
    process.env.LORE_STATE_DIR = path.join(base, 'state');
    try {
      const result = await buildIndex(root, dir);
      assert.equal(result.complete, true, JSON.stringify(result.diagnostics));
    } finally {
      if (previous === undefined) delete process.env.LORE_STATE_DIR;
      else process.env.LORE_STATE_DIR = previous;
    }
  }
  await publish({ kind: 'project', id: project }, { kind: 'category', id: 'items' }, ...docs);
  index = openIndex(dir);
  const scope = {
    principal: 'reader', roots: { [project]: root }, allowedCategories: '*',
    allowedFields: '*', audiences: '*', operations: ['read'], epoch: 1
  };
  return { index, scope, publish, root };
}

test('paged reads and cache isolation', async t => {
  const secret = 'private-note';
  const rows = Array.from({ length: 123 }, (_, i) => entity('row-' + String(i).padStart(3, '0'), {
    name: 'Запись', order: Math.floor(i / 3), tags: [secret], icon: 'star'
  })).reverse();
  const { index, scope } = await fixture(t, rows);
  const other = await fixture(t, [entity('row-000', { name: 'Other' })], 'other');
  const query = { category: 'items' };
  const first = page(index, scope, query);
  const wide = page(index, scope, { ...query, limit: 500 });
  assert.equal(first.items.length, 50);
  assert.equal(wide.items.length, 100);
  assert.deepEqual(first.items[0], {
    ref: ref('row-000'), name: 'Запись', category: 'items', parent: null, tags: [secret], icon: 'star'
  });
  assert.equal(first.total, 123);
  assert.equal(first.complete, false);
  assert.equal(first.revision, index.revision);
  const second = page(index, scope, { ...query, cursor: first.next });
  const last = page(index, scope, { ...query, cursor: second.next });
  assert.equal(last.next, null);
  assert.equal(last.complete, true);
  assert.equal(last.total, 123);
  assert.deepEqual([...ids(first), ...ids(second), ...ids(last)], rows.map(row => row.id).reverse());
  const limited = { ...scope, allowedFields: ['name', 'category'] };
  const restricted = page(index, limited, query);
  assert.equal(JSON.stringify(restricted).includes(secret), false);
  assert.deepEqual(restricted.items[0], { ref: ref('row-000'), name: 'Запись', category: 'items' });
  first.items[0].tags.push('mutated');
  assert.deepEqual(page(index, scope, query).items[0].tags, [secret]);
  const across = { ...scope, roots: { ...scope.roots, ...other.scope.roots } };
  assert.equal(page(other.index, across, query).items[0].name, 'Other');
  assert.equal(page(index, across, query).items[0].name, 'Запись');
  const readOldCursor = () => page(index, { ...scope, epoch: 2 }, { ...query, cursor: first.next });
  assert.throws(() => readOldCursor(), /CURSOR_EXPIRED/);
  const cacheStats = payloads;
  assert.ok(cacheStats.bytes > 0);
  assert.ok(cacheStats.bytes <= 33554432);
});

test('a cursor cannot change principal, root, query, grants or revision', async t => {
  const docs = [entity('a'), entity('b'), entity('c')];
  const { index, scope, publish } = await fixture(t, docs);
  const clone = await fixture(t, docs);
  assert.equal(index.revision, clone.index.revision);
  const query = { category: 'items', limit: 1 };
  const cursor = page(index, scope, query).next;
  const next = { ...query, cursor };
  assert.deepEqual(ids(page(index, scope, next)), ['b']);
  for (const change of [{ principal: 'other' }, { allowedFields: [] }, { allowedCategories: [] },
    { audiences: ['public'] }, { allowedDocuments: { shop: ['a'] } }, { operations: [] }]) {
    assert.throws(() => page(index, { ...scope, ...change }, next), /CURSOR_EXPIRED/);
  }
  assert.throws(() => page(clone.index, clone.scope, next), /CURSOR_EXPIRED/);
  assert.throws(() => page(index, scope, { ...next, category: 'other' }), /CURSOR_EXPIRED/);
  assert.throws(() => page(index, scope, { ...next, cursor: cursor + 'x' }), /CURSOR_EXPIRED/);
  await publish(entity('b', { name: 'Updated' }));
  assert.throws(() => page(index, scope, next), /CURSOR_EXPIRED/);
  assert.equal(page(index, scope, { ids: ['b'] }).items[0].name, 'Updated');
  index.guard(() => false);
  assert.throws(() => page(index, scope, query), /INDEX_PENDING/);
});

test('category and parent filters, ordered IDs and exact seeks keep stable order', async t => {
  const { index, scope } = await fixture(t, [
    entity('table'), entity('a', { parent: 'table', order: 1 }), entity('b', { parent: 'table', order: 0 }),
    entity('c', { parent: 'table', order: 1 }), entity('unrelated')
  ]);
  assert.deepEqual(ids(page(index, scope, { parent: 'table' })), ['b', 'a', 'c']);
  assert.deepEqual(ids(page(index, scope, { parent: null })), ['table', 'unrelated']);
  const anchor = { category: 'items', parent: 'table', seek: 'a', limit: 1 };
  const start = page(index, scope, anchor);
  assert.deepEqual(ids(start), ['a']);
  assert.deepEqual(ids(page(index, scope, { ...anchor, cursor: start.next })), ['c']);
  assert.deepEqual(ids(page(index, scope, { ...anchor, seek: 'unrelated' })), []);
  const ordered = { ids: ['c', 'missing', 'b', 'a'], limit: 2 };
  const selected = page(index, scope, ordered);
  assert.deepEqual(ids(selected), ['c', 'b']);
  assert.deepEqual(ids(page(index, scope, { ...ordered, cursor: selected.next })), ['a']);
  assert.deepEqual(ids(page(index, scope, { ids: [] })), []);
  assert.deepEqual(ids(page(index, scope, { ...ordered, seek: 'b' })), ['b', 'a']);
  for (const invalid of [{ parent: 1 }, { category: null }, { seek: {} }, { ids: 'a' }, { ids: ['a', 2] },
    { ids: ['a', 'a'] }, { ids: ['../a'] }, { limit: '2' }, { limit: 1.5 }, { limit: -1 }, { limit: 0 },
    { offset: 1 }, { scope }, { allowedFields: '*' }, { order: 'name' }, { cursor: 2 }]) {
    assert.throws(() => page(index, scope, invalid), /INVALID_QUERY/);
  }
});

test('denied parents, documents and audiences cannot leak through totals, backlinks or direct reads', async t => {
  const { index, scope } = await fixture(t, [
    { kind: 'category', id: 'private' }, { kind: 'relation', id: 'knows' },
    entity('owner', { category: 'private', body: 'secret', relations: [
      { id: 'backlink', type: 'knows', weight: 2, target: ref('child') }
    ] }),
    entity('hidden', { audience: 'internal', body: 'secret' }),
    entity('malformed', { audiences: [1] }),
    entity('other', { audiences: ['internal', 'public'] }),
    entity('child', { parent: 'owner', body: 'Visible article' }),
    { kind: 'proposal', id: 'draft', body: 'secret' }
  ]);
  assert.equal(page(index, scope, { ids: ['child'] }).items[0].parent, 'owner');
  const warm = section(index, scope, ref('owner'), 0);
  assert.deepEqual(warm.items, ['secret']);
  warm.items[0] = 'modified';
  assert.deepEqual(section(index, scope, ref('owner'), 0).items, ['secret']);
  const narrow = { ...scope, allowedCategories: ['items'], audiences: ['public'] };
  const visible = page(index, narrow, {});
  assert.equal(visible.total, 2);
  assert.deepEqual(ids(visible), ['child', 'other']);
  assert.equal(visible.items[0].parent, null);
  assert.doesNotMatch(JSON.stringify(visible), /owner|backlink|secret/);
  assert.deepEqual(section(index, narrow, ref('child'), 0).items, ['Visible article']);
  for (const query of [{ category: 'private' }, { parent: 'owner' }, { ids: ['owner', 'hidden'] },
    { seek: 'hidden' }, { seek: 'missing' }]) {
    const result = page(index, narrow, query);
    assert.deepEqual([result.items, result.total, result.next], [[], 0, null]);
  }
  for (const id of ['owner', 'hidden', 'malformed', 'draft', 'missing']) {
    assert.throws(() => section(index, narrow, ref(id), 0), /NOT_FOUND/);
  }
  assert.throws(() => section(index, scope, ref('draft'), 0), /NOT_FOUND/);
  const whitelist = { ...scope, allowedDocuments: { shop: ['child'] } };
  const allowed = page(index, whitelist, {});
  assert.equal(allowed.total, 1);
  assert.deepEqual(ids(allowed), ['child']);
  assert.equal(allowed.items[0].parent, null);
  for (const profile of [narrow, whitelist]) {
    for (const q of [{ ids: ['child'] }, { seek: 'child', limit: 1 }, { category: 'items', ids: ['child'] }]) {
      const root = page(index, profile, { ...q, parent: null });
      assert.deepEqual(ids(root), ['child']);
      assert.equal(root.total, q.seek && profile === narrow ? 2 : 1);
    }
    assert.deepEqual(ids(page(index, profile, { parent: null })), ids(page(index, profile, {})));
  }
  readScope(index, whitelist, context => {
    const summary = summaries(context);
    assert.deepEqual(summary('child'), allowed.items[0]);
    assert.equal(summary('owner'), undefined);
    assert.equal(context.document('owner'), false);
  });
  assert.equal(page(index, whitelist, { parent: 'owner' }).total, 0);
  assert.throws(() => section(index, whitelist, ref('owner'), 0), /NOT_FOUND/);
  assert.throws(() => section(index, { ...scope, allowedFields: ['name'] }, ref('child'), 0), /NOT_FOUND/);
  assert.equal(page(index, { ...scope, allowedFields: [] }, { category: 'items' }).total, 0);
  assert.equal(page(index, { ...scope, allowedDocuments: { other: ['child'] } }, {}).total, 0);
  assert.throws(() => authorize(whitelist, ref('owner'), 'read'), /ACCESS_DENIED/);
  assert.equal(authorize(whitelist, ref('child'), 'read').root, index.root);
  assert.throws(() => authorize(scope, ref('child'), 'propose'), /ACCESS_DENIED/);
  assert.throws(() => section(index, scope, ref('child', 'other'), 0), /ACCESS_DENIED/);
  for (const invalid of [null, {}, { ...scope, operations: [] }, { ...scope, roots: { shop: '/' } },
    { ...scope, allowedCategories: undefined }, { ...scope, allowedDocuments: null }]) {
    assert.throws(() => page(index, invalid, {}), /ACCESS_DENIED/);
  }
});

test('UTF-8 sections round-trip without raw offsets and cannot cross readers, documents or edits', async t => {
  const body = 'a'.repeat(65535) + '😀' + '界'.repeat(24000) + '\nFin';
  const { index, scope, publish } = await fixture(t, [entity('long', { body }), entity('empty')]);
  const read = (offset, profile = scope) => section(index, profile, ref('long'), offset);
  const first = read(0);
  assert.equal(first.complete, false);
  assert.equal(first.revision, index.revision);
  assert.equal(first.items[0], 'a'.repeat(65535));
  const chunks = [];
  for (let part = first; ; part = read(part.next)) {
    assert.equal(part.items.length, 1);
    assert.ok(Buffer.byteLength(part.items[0]) <= 65536);
    assert.equal(part.items[0].includes('�'), false);
    chunks.push(part.items[0]);
    if (!part.next) { assert.equal(part.complete, true); break; }
    assert.ok(chunks.length <= 5);
  }
  assert.equal(chunks.join(''), body);
  assert.deepEqual(section(index, scope, ref('empty'), 0).items, []);
  assert.throws(() => section(index, scope, ref('empty'), first.next), /CURSOR_EXPIRED/);
  assert.throws(() => read(first.next, { ...scope, epoch: 9 }), /CURSOR_EXPIRED/);
  assert.throws(() => read(first.next, { ...scope, allowedFields: ['name'] }), /CURSOR_EXPIRED/);
  assert.throws(() => read(65536), /INVALID_QUERY/);
  assert.throws(() => read('1'), /CURSOR_EXPIRED/);
  await publish(entity('long', { body: 'New' }));
  assert.throws(() => read(first.next), /CURSOR_EXPIRED/);
  assert.deepEqual(read(0).items, ['New']);
});

test('LRU accounts for owned key and UTF-8 payload bytes and releases evicted values', () => {
  const store = cache(4096);
  const item = { text: '界'.repeat(500) };
  store.put('a', item);
  const cost = store.bytes;
  assert.ok(cost > 1500 && cost < 2048);
  item.text = 'edited';
  assert.equal(store.get('a').text, '界'.repeat(500));
  store.put('b', store.get('a'));
  const read = store.get('a');
  store.put('c', read);
  assert.equal(store.get('b'), undefined);
  assert.deepEqual(store.get('a'), read);
  assert.equal(store.bytes, 2 * cost);
  store.put('c', 'x'.repeat(4096));
  assert.equal(store.get('c'), undefined);
  assert.equal(store.bytes, cost);
  store.put('d'.repeat(4096), 1);
  assert.equal(store.bytes, cost);
  store.invalidate('a');
  assert.equal(store.bytes, 0);
  store.put('e', '🪐');
  store.invalidate();
  assert.equal(store.get('e'), undefined);
  assert.equal(store.bytes, 0);
});

test('small grants seek past denied categories and a traversal retains only continuations', async t => {
  const denied = Array.from({ length: 1001 }, (_, i) => entity('hidden-' + i, {
    category: 'private', audience: 'internal'
  }));
  const { index, scope } = await fixture(t, [
    { kind: 'category', id: 'private' }, ...denied, entity('visible-a'), entity('visible-b')
  ]);
  const limited = page(index, { ...scope, allowedCategories: ['items'] }, {});
  assert.deepEqual([ids(limited), limited.total, limited.next], [['visible-a', 'visible-b'], 2, null]);
  const none = page(index, { ...scope, allowedCategories: [] }, {});
  assert.deepEqual([none.items, none.total, none.next], [[], 0, null]);
  const publicScope = { ...scope, audiences: ['public'] };
  const start = page(index, publicScope, { limit: 1 });
  assert.deepEqual([ids(start), start.total, start.complete], [['visible-a'], 2, false]);
  assert.ok(start.next);
  assert.doesNotMatch(JSON.stringify(start), /hidden|private|internal/);
  const end = page(index, publicScope, { limit: 1, cursor: start.next });
  assert.deepEqual([ids(end), end.complete, end.next], [['visible-b'], true, null]);
  payloads.invalidate();
  assert.throws(() => page(index, publicScope, { limit: 1, cursor: start.next }), /CURSOR_EXPIRED/);
  // Walking 1% of the L workload should leave space for articles and cursors.
  let cursor;
  const seen = [];
  do {
    const batch = page(index, scope, { limit: 100, cursor });
    // Only 1,000 candidates are counted. A continuation must not turn
    // that prefix into an exact total for the 1,003 accessible entities.
    assert.equal(batch.total, null);
    assert.equal(batch.complete, batch.next === null);
    seen.push(...ids(batch));
    cursor = batch.next;
  } while (cursor);
  assert.deepEqual(seen, [...denied.map(d => d.id), 'visible-a', 'visible-b'].sort());
  assert.ok(payloads.bytes < 256 * 1024, 'one-off summaries occupied ' + payloads.bytes + ' bytes');
});

test('an article grant returns only authored body bytes without header fields or resolved links', async t => {
  const article = 'Read [[other]] and [the notes](other.md).\n';
  const { index, scope } = await fixture(t, [
    entity('visible', { name: 'hidden title', tags: ['hidden tag'], body: article }),
    entity('other', { body: 'secret' }), { kind: 'sheet', id: 'map', body: 'A map' }
  ]);
  const bodyOnly = { ...scope, allowedFields: ['body'], allowedDocuments: { shop: ['visible'] } };
  assert.deepEqual(page(index, bodyOnly, {}).items, [{ ref: ref('visible') }]);
  assert.deepEqual(section(index, bodyOnly, ref('visible'), 0).items, [article]);
  assert.throws(() => section(index, bodyOnly, ref('other'), 0), /NOT_FOUND/);
  assert.throws(() => section(index, bodyOnly, ref('map'), 0), /NOT_FOUND/);
  assert.deepEqual(section(index, scope, ref('map'), 0).items, ['A map']);
  assert.throws(() => section(index, scope, { ...ref('map'), scope }, 0), /INVALID_QUERY/);
  assert.throws(() => authorize(scope, { ...ref('visible'), root: '/' }, 'read'), /ACCESS_DENIED/);
});

test('zero, 1,000 or 1,001 denied rows leave the same visible totals and cursors', async t => {
  const { index, scope, publish } = await fixture(t, [
    { kind: 'category', id: 'private' }, entity('visible-a'), entity('visible-b')
  ]);
  const profile = { ...scope, audiences: ['public'] };
  function check() {
    const empty = page(index, profile, { category: 'private' });
    assert.deepEqual([empty.items, empty.total, empty.next, empty.complete], [[], 0, null, true]);
    const both = page(index, profile, {});
    assert.deepEqual([ids(both), both.total, both.next, both.complete], [['visible-a', 'visible-b'], 2, null, true]);
    const one = page(index, profile, { limit: 1 });
    assert.deepEqual([ids(one), one.total, one.complete], [['visible-a'], 2, false]);
    assert.ok(one.next);
    const two = page(index, profile, { limit: 1, cursor: one.next });
    assert.deepEqual([ids(two), two.total, two.next, two.complete], [['visible-b'], 2, null, true]);
  }
  const hidden = i => entity('hidden-' + i, { category: 'private', audience: 'internal' });
  check();
  await publish(...Array.from({ length: 1000 }, (_, i) => hidden(i)));
  check();
  await publish(hidden(1000));
  check();
  await publish(entity('hidden-1', { category: 'private', audience: 'public' }));
  assert.deepEqual(ids(page(index, profile, { category: 'private' })), ['hidden-1']);
  profile.audiences[0] = 'staff';
  check();
});

test('host issuance isolates a large document allowlist and refreshes it on grant changes', async t => {
  const { index, scope } = await fixture(t, [
    entity('a', { body: 'Article' }), entity('b'), entity('owner'), entity('child', { parent: 'owner' })
  ]);
  const documents = Array.from({ length: 99997 }, (_, i) => 'other-' + i);
  documents.push('a', 'b', 'child');
  const draft = { ...scope, allowedDocuments: { shop: documents }, allowedFields: ['name', 'parent', 'body'] };
  const issued = compileScope(draft, index);
  const query = { parent: null, limit: 1 };
  const start = page(index, issued, query);
  assert.deepEqual([ids(start), start.total], [['a'], 3]);
  assert.deepEqual(ids(page(index, issued, { ...query, cursor: start.next })), ['b']);
  assert.deepEqual(ids(page(index, issued, { parent: null, seek: 'child' })), ['child']);
  assert.deepEqual(section(index, issued, ref('a'), 0).items, ['Article']);
  documents.splice(-3, 3, 'owner');
  draft.allowedFields.length = 0;
  assert.deepEqual(ids(page(index, issued, {})), ['a', 'b', 'child']);
  assert.throws(() => issued.allowedDocuments.shop.push('owner'), TypeError);
  const changed = compileScope(draft, index);
  assert.throws(() => page(index, changed, { ...query, cursor: start.next }), /CURSOR_EXPIRED/);
  assert.deepEqual(page(index, changed, {}).items, [{ ref: ref('owner') }]);
  assert.throws(() => section(index, changed, ref('a'), 0), /NOT_FOUND/);
  const mutable = { ...scope, allowedDocuments: { shop: ['a'] } };
  assert.deepEqual(ids(page(index, mutable, {})), ['a']);
  mutable.allowedDocuments.shop[0] = 'b';
  assert.deepEqual(ids(page(index, mutable, {})), ['b']);
});

test('long manifest IDs round-trip and a legacy icon hint conveys no asset access', async t => {
  const project = 'p'.repeat(300);
  const { index, scope } = await fixture(t, [
    entity('article', { art: 'portrait', body: 'Hello' }),
    entity('portrait', { body: 'private' })
  ], project);
  const profile = { ...scope, allowedDocuments: { [project]: ['article'] }, allowedFields: ['icon', 'body'] };
  const [item] = page(index, profile, {}).items;
  assert.deepEqual(item, { ref: ref('article', project), icon: 'portrait' });
  assert.deepEqual(section(index, profile, item.ref, 0).items, ['Hello']);
  assert.throws(() => section(index, profile, ref('portrait', project), 0), /NOT_FOUND/);
});
