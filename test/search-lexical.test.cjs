const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { pathFor, formatDoc } = require('../core/v2/document.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { track } = require('../core/index/watch.cjs');
const { openSession } = require('../core/session.cjs');
const { compileScope } = require('../core/query/access.cjs');

const entity = (id, data) => ({ kind: 'entity', id, category: 'items', ...data });
const id = hit => hit.ref.id;
const identifiers = result => result.items.map(id);

async function fixture(t, fts5, docs, project = 'shop') {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-lexical-'));
  const root = path.join(dir, 'root'), cacheDir = path.join(dir, 'cache');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(dir, 'state');
  let index, watcher, session;
  t.after(async () => {
    await session?.close();
    await watcher?.close();
    index?.close();
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = doc => path.join(root, pathFor(doc));
  function write(doc) {
    fs.mkdirSync(path.dirname(file(doc)), { recursive: true });
    fs.writeFileSync(file(doc), formatDoc({ lore: 2, name: doc.id, body: '', ...doc }));
  }
  write({ kind: 'project', id: project });
  write({ kind: 'category', id: 'items', attributes: [
    { key: 'sku', type: 'text', name: 'SKU' }, { key: 'cost', type: 'text', name: 'Cost' }
  ] });
  for (const doc of docs) write(doc);
  const generation = await buildIndex(root, cacheDir, undefined, undefined, { fts5 });
  assert.ok(generation.complete, JSON.stringify(generation.diagnostics));
  assert.equal(generation.fts5, fts5);
  index = openIndex(cacheDir);
  const scope = {
    principal: 'reader', roots: { [project]: root }, allowedCategories: '*', audiences: ['public'],
    allowedFields: '*', operations: ['read'], epoch: 1
  };
  return {
    scope, index, file, write, cacheDir,
    open: profile => openSession(root, profile ?? scope, { cacheDir }).then(s => session = s),
    watch: () => watcher = track(root, index, () => {}, { watch: false, fts5 }),
    find(text, options, grant = scope) {
      return require('../core/search/lexical.cjs').search(index, grant, { text, ...options });
    }
  };
}

test('terms preserve punctuation and NFC, split identifiers and fold Unicode case', () => {
  const { terms } = require('../core/search/terms.cjs');
  assert.deepEqual(terms('orders.user_ID/testKey-A10'), {
    exact: 'orders.user_id/testkey-a10', parts: ['orders', 'user', 'id', 'test', 'key', 'a10']
  });
  assert.equal(terms('CAFE\u0301').exact, 'café');
  assert.equal(terms('Straße').exact, terms('STRASSE').exact);
});

for (const fts5 of [true, false]) {
  const engine = fts5 ? 'FTS5' : 'postings';
  test(fts5 ? 'punctuation and script' : 'fallback postings', async t => {
    const fixtureRows = [
      entity('hidden', { name: 'A-10', audience: 'staff', body: 'Привет order привет order' }),
      entity('sku-plain', { name: 'Product A10' }),
      entity('sku-hyphen', { attributes: { sku: 'A-10' }, aliases: ['BlueMoon'], tags: ['sale', 'eu'] }),
      entity('aaa', { name: 'orders-user_id' }),
      entity('col-orders-user', { name: 'Column orders.user_id (deprecated)' }),
      entity('route', { name: 'Column orders/user_id (legacy)' }),
      entity('cafe', { name: 'Café du Monde', body: '## Оплата\nПривет order' }),
      entity('shopper', { body: '## About\n\n## Заказы\nLook up Привет order' }),
      entity('operators', { body: 'Literal OR near and NOT' }),
      entity('also', { name: 'SKU-hyphen' }),
      { kind: 'proposal', id: 'unpublished', body: 'unpublished' }
    ];
    const f = await fixture(t, fts5, fixtureRows);
    const find = text => f.find(text).items;
    assert.equal(find('A-10')[0].ref.id, 'sku-hyphen');
    assert.equal(find('A10')[0].ref.id, 'sku-plain');
    assert.equal(find('orders.user_id')[0].ref.id, 'col-orders-user');
    assert.equal(id(find('ORDERS/USER_ID')[0]), 'route');
    assert.equal(id(find('ORDERS-user_ID')[0]), 'aaa');
    assert.equal(id(find('SKU-HYPHEN')[0]), 'sku-hyphen');
    assert.equal(id(find('cafe\u0301 DU MONDE')[0]), 'cafe');
    assert.equal(id(find('moon')[0]), 'sku-hyphen');
    assert.equal(id(find('bluem')[0]), 'sku-hyphen');
    assert.equal(id(find('sale')[0]), 'sku-hyphen');
    assert.deepEqual(find('unpublished'), []);
    const mixed = 'ПРИВЕТ order';
    assert.deepEqual(find(mixed).map(id), ['cafe', 'shopper']);
    assert.doesNotThrow(() => find('" OR *'));
    assert.deepEqual(find('" OR *').map(id), ['operators']);
    for (const text of ['"NOT" NEAR (foo)', '}})) OR *', 'tags:"abc"', "'", '*']) assert.doesNotThrow(() => find(text));
    const hit = find('привет').find(row => id(row) === 'shopper');
    assert.equal(hit.heading, 'Заказы');
    assert.equal(hit.path, 'categories/items/objects/shopper.md');
    assert.equal(hit.revision, f.index.revision);
    assert.match(hit.excerpt, /Привет order/);
    assert.equal(Number.isFinite(hit.rank), true);
  });

  test(engine + ' aligns postings and excerpts with physical chunks even after an oversized word', async t => {
    const body = 'a'.repeat(65536) + '\uE000zeppelin';
    const f = await fixture(t, fts5, [entity('ship', { body })]);
    const match = f.index.db.prepare(fts5
      ? 'SELECT part FROM search WHERE search MATCH ? AND id=?'
      : 'SELECT part FROM postings WHERE term=? AND id=?').all('zeppelin', 'ship');
    assert.deepEqual(match.map(row => row.part), [1]);
    const chunks = f.index.db.prepare("SELECT text FROM chunks WHERE id='ship' ORDER BY part").all();
    assert.ok(chunks.every(c => c.text.length <= 65536));
    assert.equal(Buffer.concat(chunks.map(c => c.text)).toString(), body);
    const hit = f.find('zeppelin').items[0];
    assert.equal(hit.part, 1);
    assert.match(hit.excerpt, /zeppelin/);
    assert.ok(!hit.excerpt.includes('aaaa'));
  });

  test(engine + ' scopes fields before ranking, filtering and issuing cursors', async t => {
    const f = await fixture(t, fts5, [
      entity('a', { name: 'Private', attributes: { sku: 'Public', cost: 'Classified' },
        tags: ['red', 'blue'], body: '## Hidden\nConfidential', aliases: ['Customer'] }),
      entity('b', { name: 'Public', tags: ['red'] }),
      entity('c', { name: 'Public', audience: 'internal', body: 'Classified' }),
      { kind: 'category', id: 'other' }, entity('d', { name: 'Public', category: 'other' })
    ]);
    const limited = compileScope({ ...f.scope, allowedCategories: ['items'], allowedFields: ['sku'] }, f.index, 'page');
    const find = (text, options) => f.find(text, options, limited);
    for (const word of ['Classified', 'Customer', 'Confidential', 'Hidden', 'Private', 'red']) {
      assert.deepEqual(find(word).items, []);
    }
    assert.deepEqual(find('', { tags: ['red'] }).items, []);
    assert.deepEqual(find('', { category: 'items' }).items, []);
    const match = find('public');
    assert.deepEqual(identifiers(match), ['a']);
    assert.equal(match.items[0].excerpt, 'Public');
    assert.equal(match.items[0].fieldPath, 'sku');
    assert.ok(!/Private|Confidential|Hidden|Classified|Customer|red/.test(JSON.stringify(match)));
    assert.deepEqual(identifiers(f.find('public', { category: 'items', tags: ['blue', 'red'] })), ['a']);
    assert.deepEqual(identifiers(f.find('', { tags: ['red'] })), ['a', 'b']);
    const restricted = { ...f.scope, allowedDocuments: { shop: ['a', 'c'] } };
    assert.deepEqual(identifiers(f.find('Public', {}, restricted)), ['a']);
    assert.deepEqual(identifiers(f.find('', {}, restricted)), ['a']);
    const q = { limit: 1, category: 'items' };
    const cursor = f.find('Public', q).next;
    assert.ok(cursor);
    const next = f.find('Public', { ...q, cursor });
    assert.equal(next.next, null);
    assert.equal(next.complete, true);
    assert.throws(() => f.find('Hidden', { ...q, cursor }), /CURSOR_EXPIRED/);
    assert.throws(() => f.find('Public', { ...q, cursor }, { ...f.scope, epoch: 2 }), /CURSOR_EXPIRED/);
    assert.deepEqual(identifiers(find('public')), ['a']);
  });

  test(engine + ' replaces and removes only dirty sources and expires stale pages', async t => {
    const old = entity('x', { name: 'Before', body: '## Old\nFirst', attributes: { sku: 'X-42' } });
    const f = await fixture(t, fts5, [old, entity('y')]);
    const watcher = f.watch();
    await watcher.flush();
    const cursor = f.find('', { limit: 1 }).next;
    const changed = entity('x', { name: 'After', body: '## New\nSecond', attributes: { sku: 'Y-37' } });
    f.write(changed);
    watcher.enqueue(pathFor(old));
    const delta = await watcher.flush();
    assert.equal(delta.state, 'ready');
    assert.equal(delta.metrics.reparsed, 1);
    for (const text of ['Before', 'First', 'X-42', 'Old']) assert.deepEqual(f.find(text).items, []);
    for (const text of ['After', 'Second', 'Y-37', 'New']) assert.deepEqual(identifiers(f.find(text)), ['x']);
    assert.throws(() => f.find('', { limit: 1, cursor }), /CURSOR_EXPIRED/);
    fs.unlinkSync(f.file(old));
    watcher.enqueue(pathFor(old));
    assert.equal((await watcher.flush()).state, 'ready');
    assert.deepEqual(f.find('Second').items, []);
    assert.deepEqual(f.find('Y-37').items, []);
  });
}

test('search pages have stable ties, capped limits and validation before executing user input', async t => {
  const docs = Array.from({ length: 125 }, (_, i) => entity('row-' + String(i).padStart(3, '0'), {
    name: 'Duplicate', body: '## Notes\n' + '🔥'.repeat(500) + '<b>innocent</b>'
  })).reverse();
  const f = await fixture(t, true, docs);
  const page = f.find('Duplicate');
  assert.equal(page.items.length, 50);
  assert.equal(f.find('Duplicate', { limit: 500 }).items.length, 100);
  const all = [...identifiers(page)];
  for (let current = page; current.next;) {
    current = f.find('Duplicate', { cursor: current.next });
    all.push(...identifiers(current));
  }
  assert.deepEqual(all, docs.map(d => d.id).sort());
  const hit = f.find('innocent').items[0];
  assert.match(hit.excerpt, /innocent/);
  assert.ok(hit.excerpt.length < 1024 && !hit.excerpt.includes('�'));
  for (const text of ['x'.repeat(129), 'x '.repeat(33), 'x.'.repeat(33), '\u0000']) {
    assert.throws(() => f.find(text), /INVALID_QUERY/);
  }
  for (const options of [{ limit: -1 }, { tags: 'x' }, { scope: {} }, { category: '../other' }, { offset: 1 }]) {
    assert.throws(() => f.find('a', options), /INVALID_QUERY/);
  }
});

test('ranked continuations cannot repeat an FTS hit after editing and restoring the same bytes', async t => {
  const docs = Array.from({ length: 257 }, (_, i) =>
    entity('r' + String(i).padStart(3, '0'), { body: 'uniquebar' }));
  const f = await fixture(t, true, docs);
  const watcher = f.watch();
  await watcher.flush();
  async function edit(doc, suffix = '') {
    f.write({ ...doc, body: doc.body + suffix });
    watcher.enqueue(pathFor(doc));
    assert.equal((await watcher.flush()).state, 'ready');
  }
  const grant = { ...f.scope, audiences: '*' };
  const ask = cursor => f.find('uniquebar', { limit: 1, cursor }, grant);
  await edit(docs[0], ' ');
  const first = ask();
  assert.ok(first.truncated && first.next);
  assert.deepEqual(identifiers(first), ['r001']);
  assert.deepEqual(identifiers(ask(first.next)), ['r002']);
  await edit(docs[256], ' ');
  await edit(docs[256]);
  const restored = ask();
  assert.equal(restored.revision, first.revision);
  assert.deepEqual(identifiers(restored), ['r000']);
  assert.throws(() => ask(first.next), { code: 'CURSOR_EXPIRED' });
});

test('session runs search on its scoped worker with the codec project ID, revision and request ID', async t => {
  const project = 'p'.repeat(300);
  const f = await fixture(t, true, [entity('one', { name: 'Alpha' }), entity('two', { name: 'Alpha', audience: 'staff' })], project);
  const session = await f.open();
  const revision = await session.ready();
  const query = { type: 'search', text: 'Alpha', requestId: 'r', fresh: true };
  const result = await session.query(query);
  assert.deepEqual(result.items.map(hit => hit.ref), [{ project, id: 'one' }]);
  assert.equal(result.revision, revision);
  assert.equal(result.requestId, 'r');
  assert.equal(result.stale, false);
  await assert.rejects(session.query({ ...query, scope: f.scope }), /ACCESS_DENIED/);
  await assert.rejects(session.query({ ...query, text: 'a'.repeat(129) }), /INVALID_QUERY/);
});

for (const fts5 of [true, false]) {
  test((fts5 ? 'FTS5' : 'postings') + ' drops invalidated attributes after a category-only update', async t => {
    const f = await fixture(t, fts5, [entity('one', { attributes: { sku: 'Before' } })]);
    const watcher = f.watch();
    await watcher.flush();
    assert.deepEqual(identifiers(f.find('Before')), ['one']);
    for (const type of ['integer', 'text']) {
      const schema = { kind: 'category', id: 'items', attributes: [{ key: 'sku', name: 'SKU', type }] };
      f.write(schema);
      watcher.enqueue(pathFor(schema));
      const result = await watcher.flush();
      assert.equal(result.state, 'ready');
      assert.equal(result.metrics.reparsed, 1);
      assert.deepEqual(identifiers(f.find('Before')), type === 'text' ? ['one'] : []);
    }
  });
}

test('a runtime without FTS5 rebuilds an existing FTS cache and keeps prose searchable on edits', async t => {
  const doc = entity('one', { body: 'warranty' });
  const f = await fixture(t, true, [doc]);
  assert.ok(f.index.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='search'").get());
  // Simulate a SQLite build without the module in the host and each worker.
  // IF NOT EXISTS succeeds for an existing virtual table even in that build.
  const preload = path.join(f.cacheDir, 'without-fts.cjs');
  fs.writeFileSync(preload, String.raw`
    const proto = require('node:sqlite').DatabaseSync.prototype;
    for (const method of ['prepare', 'exec']) {
      const original = proto[method];
      proto[method] = function (sql, ...args) {
        if (!/CREATE VIRTUAL TABLE IF NOT EXISTS search/i.test(sql) &&
            /\b(?:FROM|INTO|TABLE|JOIN)\s+search\b|USING\s+fts5\b/i.test(sql)) {
          throw Error('no such module: fts5');
        }
        sql = sql.replace(/pragma_module_list/gi, "(SELECT * FROM pragma_module_list WHERE name!='fts5')")
          .replace(/PRAGMA module_list/i, "SELECT * FROM pragma_module_list WHERE name!='fts5'");
        return original.call(this, sql, ...args);
      };
    }
  `);
  execFileSync(process.execPath, ['--require', preload, '-e', `
    const assert = require('node:assert/strict');
    const { openIndex } = require('./core/index/store.cjs');
    const { openSession } = require('./core/session.cjs');
    const [cacheDir, profile, file] = process.argv.slice(1);
    const scope = JSON.parse(profile);
    assert.throws(() => openIndex(cacheDir), { code: 'INDEX_REBUILD_REQUIRED' });
    (async () => {
      const session = await openSession(scope.roots.shop, scope, { cacheDir });
      try {
        await session.ready();
        const query = async text => (await session.query({ type: 'search', text, fresh: true })).items.map(i => i.ref.id);
        assert.deepEqual(await query('warranty'), ['one']);
        require('node:fs').appendFileSync(file, ' replacement');
        await session.verify();
        assert.deepEqual(await query('replacement'), ['one']);
      } finally { await session.close(); }
    })();
  `, f.cacheDir, JSON.stringify(f.scope), f.file(doc)], { cwd: path.join(__dirname, '..') });
  assert.equal(f.index.generation.fts5, false);
  assert.deepEqual(identifiers(f.find('replacement')), ['one']);
});

for (const version of [1, 2]) {
  test('upgrades an obsolete v' + version + ' cache without relying on new postings or passages', async t => {
    const f = await fixture(t, true, [entity('sku', { attributes: { sku: 'A-10' } })]);
    // Restore the old schema, including its four-column term key and the
    // original v1 edges layout. Leave a complete prior generation in place.
    const db = new DatabaseSync(path.join(f.cacheDir, 'index.sqlite'));
    try {
      if (version === 1) db.exec('ALTER TABLE edges DROP COLUMN position');
      db.exec(`DROP TABLE IF EXISTS passages;
        DROP TABLE postings;
        CREATE TABLE postings (
          project TEXT, term TEXT, id TEXT, part INTEGER, PRIMARY KEY(project,term,id,part)) WITHOUT ROWID;
        CREATE INDEX posting_source ON postings(project,id);
        PRAGMA user_version=${version}`);
    } finally { db.close(); }
    assert.throws(() => openIndex(f.cacheDir), { code: 'INDEX_REBUILD_REQUIRED' });
    const session = await f.open();
    await session.ready();
    const query = text => session.query({ type: 'search', text, fresh: true });
    assert.deepEqual(identifiers(await query('A-10')), ['sku']);
    f.write(entity('sku', { attributes: { sku: 'B-29' } }));
    await session.verify();
    assert.deepEqual(identifiers(await query('A-10')), []);
    assert.deepEqual(identifiers(await query('B-29')), ['sku']);
  });
}

for (const fts5 of [true, false]) {
  test((fts5 ? 'FTS5' : 'postings') + ' finds case variants and prefixes in article prose', async t => {
    const f = await fixture(t, fts5, [entity('a', { body: 'Find a reference to zeugma or AzureMoon here.' })]);
    for (const text of ['ZEUgma', 'REFereNcE!!', 'azuremoon', 'refe', 'Moon', 'AzuReMooN']) {
      assert.deepEqual(identifiers(f.find(text)), ['a'], text);
    }
  });
}

for (const fts5 of [true, false]) {
  const engine = fts5 ? 'FTS5' : 'postings';
  test(engine + ' preserves an embedded identifier across a physical cut and prioritizes SKUs in questions', async t => {
    const f = await fixture(t, fts5, [
      entity('z', { body: ' '.repeat(65530) + 'orders.user_id' }),
      entity('a', { name: 'orders-user_id' }),
      entity('article', { name: 'What is the return window for A10?' }),
      entity('sku', { attributes: { sku: 'A-10' } })
    ]);
    const hit = f.find('orders.user_id').items[0];
    assert.equal(hit.ref.id, 'z');
    assert.equal(hit.part, 1);
    assert.match(hit.excerpt, /orders\.user_id/);
    assert.equal(f.find('What is the return window for A-10?').items[0].ref.id, 'sku');
  });
}

test('a capped search never counts excluded terms or fields and reports incomplete coverage', async t => {
  const docs = Array.from({ length: 300 }, (_, i) => entity('r-' + i, {
    name: 'Shared', audience: 'internal', body: '## Shared\nShared', attributes: { sku: 'Shared' }
  }));
  const f = await fixture(t, true, [...docs, entity('z', { name: 'Private', attributes: { sku: 'Shared' } })]);
  const allowed = { ...f.scope, audiences: '*', allowedFields: ['sku'] };
  assert.deepEqual(identifiers(f.find('Priv', {}, allowed)), []);
  const single = f.find('Sha');
  assert.deepEqual(identifiers(single), ['z']);
  assert.equal(single.total, 1);
  assert.equal(single.complete, true);
  assert.equal(single.truncated, false);
  const wide = f.find('Sha', { limit: 100 }, allowed);
  assert.equal(wide.items.length, 100);
  assert.equal(wide.total, null);
  assert.equal(wide.complete, false);
  assert.equal(wide.truncated, true);
  const seen = new Set();
  let page = wide;
  while (true) {
    for (const item of page.items) {
      assert.equal(item.fieldPath, 'sku');
      assert.ok(!seen.has(id(item)));
      seen.add(id(item));
    }
    if (!page.next) break;
    page = f.find('Sha', { limit: 100, cursor: page.next }, allowed);
  }
  assert.equal(page.complete, false);
  assert.equal(page.truncated, true);
  assert.ok(seen.size < 301);
});

for (const fts5 of [true, false]) {
  const engine = fts5 ? 'FTS5' : 'postings';
  test(engine + ' separates built-in and attribute grants in both directions before ranking', async t => {
    const builtins = { name: 'Titleonly', body: 'Articleonly', tags: 'Tagonly', aliases: 'Aliasonly' };
    const values = { name: 'Vendor', body: 'Wholesale', tags: 'Premium', aliases: 'Internal', sku: 'Stocks' };
    const f = await fixture(t, fts5, [
      { kind: 'category', id: 'items', attributes: Object.keys(values).map(key => ({ key, type: 'text', name: key })) },
      entity('part', { name: builtins.name, body: builtins.body, tags: [builtins.tags],
        aliases: [builtins.aliases], attributes: values })
    ]);
    const find = (text, field) => f.find(text, {}, { ...f.scope, allowedFields: [field] });
    for (const [field, builtin] of Object.entries(builtins)) {
      const qualified = 'attributes.' + field;
      for (const term of [values[field], values[field].slice(0, 4)]) {
        assert.deepEqual(find(term, field).items, []);
        const hit = find(term, qualified).items[0];
        assert.equal(hit.fieldPath, field);
        assert.equal(hit.excerpt, values[field]);
        assert.ok(!JSON.stringify(hit).includes(builtin));
      }
      assert.deepEqual(find(builtin, qualified).items, []);
      assert.equal(find(builtin, field).items[0].excerpt, builtin);
    }
    for (const grant of ['sku', 'attributes.sku']) assert.deepEqual(identifiers(find('Stocks', grant)), ['part']);
  });

  test(engine + ' seeks an allowed direct ID before a flood of higher-ordered headings', async t => {
    const f = await fixture(t, fts5, [
      entity('a', { name: 'First', body: '## b\n'.repeat(257) }),
      entity('b', { name: 'Last', body: '## a\n'.repeat(257) })
    ]);
    const limited = { ...f.scope, allowedDocuments: { shop: ['a', 'b'] } };
    for (const key of ['a', 'b']) {
      const result = f.find(key, { category: 'items', limit: 1 }, limited);
      assert.equal(result.items[0].ref.id, key);
      assert.equal(result.items[0].excerpt, key);
      assert.ok(!result.items[0].heading);
    }
    assert.deepEqual(f.find('a', { tags: ['absent'] }, limited).items, []);
    assert.deepEqual(identifiers(f.find('b', {}, { ...limited, allowedDocuments: { shop: ['a'] } })), ['a']);
  });

  test(engine + ' locates camel components in oversized words without indexing arbitrary fragments', async t => {
    const first = 'a'.repeat(65536), body = first + 'Zeppelin';
    const f = await fixture(t, fts5, [
      entity('ship', { body }),
      entity('second', { body: 'я'.repeat(32768) + 'Дирижабль' }),
      entity('other', { body: first + 'misspelled' })
    ]);
    for (const [text, target] of [['Zeppelin', 'ship'], ['Дирижабль', 'second']]) {
      const hit = f.find(text).items[0];
      assert.equal(hit.ref.id, target);
      assert.equal(hit.part, 1);
      assert.ok(hit.excerpt.includes(text));
      const chunks = f.index.db.prepare('SELECT text FROM chunks WHERE id=? ORDER BY part').all(target);
      assert.ok(chunks.every(c => c.text.length <= 65536));
      assert.equal(Buffer.from(chunks[1].text).toString(), text);
    }
    assert.deepEqual(f.find('misspelled').items, []);
  });

  test(engine + ' centers excerpts on a late component of a long compound', async t => {
    const f = await fixture(t, fts5, [
      entity('a', { body: 'a'.repeat(400) + '-zeppelin' }),
      entity('b', { body: 'b'.repeat(400) + 'Zeppelin' })
    ]);
    for (const term of ['zeppelin', 'zepp']) {
      const matches = f.find(term).items;
      assert.equal(matches.length, 2);
      for (const hit of matches) assert.match(hit.excerpt, /zeppelin/i);
    }
  });
}

test('attribute-backed impact uses the same reserved names as search', async t => {
  const { impact } = require('../core/query/graph.cjs');
  const ref = { project: 'shop', id: 'target' };
  const f = await fixture(t, true, [
    { kind: 'category', id: 'items', attributes: [{ key: 'name', name: 'Nickname', type: 'reference' }] },
    entity('target'), entity('source', { attributes: { name: ref } })
  ]);
  const read = key => impact(f.index, { ...f.scope, allowedFields: [key] }, ref);
  assert.deepEqual(read('name').edges, []);
  assert.equal(read('attributes.name').edges.length, 1);
});

test('rare tag lookups visit few unrelated entities even on broad searches', async t => {
  const f = await fixture(t, true, Array.from({ length: 500 }, (_, i) =>
    entity('r' + i, { name: 'Ordinary', tags: i === 499 ? ['common', 'rare'] : ['common'] })));
  // A read-only SQLite view counts real entity visits. Keep the contents
  // and term indexes intact while measuring the work of a sparse lookup.
  let visits = 0;
  f.index.db.function('visited', () => ++visits);
  f.index.db.exec('CREATE TEMP VIEW entities AS SELECT * FROM main.entities WHERE visited()');
  for (const text of ['', 'Ordinary']) {
    for (const [tags, expected] of [[['missing'], []], [['common', 'rare'], ['r499']]]) {
      visits = 0;
      const result = f.find(text, { tags }, { ...f.scope, audiences: '*' });
      assert.deepEqual(identifiers(result), expected);
      assert.ok(visits < 32, 'visited ' + visits + ' entities');
    }
  }
});

for (const fts5 of [true, false]) {
  const engine = fts5 ? 'FTS5' : 'postings';
  test(engine + ' scopes dense tag probes before walking denied membership lists', async t => {
    const docs = Array.from({ length: 256 }, (_, i) => entity('a' + String(i).padStart(3, '0'), { name: 'azzz' }));
    docs.push(entity('z', { name: 'azaa' }));
    const f = await fixture(t, fts5, docs);
    const { db } = f.index;
    // Pad the permitted set with nonmatching rows. A virtual column counts
    // real ID reads on tag scans while indexed membership seeks stay cheap.
    let denied = 0;
    db.function('member', { deterministic: true }, id => {
      if (id.startsWith('denied-')) denied++;
      return id;
    });
    db.exec(`CREATE TEMP TABLE entities AS SELECT * FROM main.entities;
      CREATE UNIQUE INDEX temp.entity_id ON entities(id);
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<7680)
        INSERT INTO entities(project,id,category,position) SELECT 'shop','extra-'||i,'items',i FROM n;
      CREATE TEMP TABLE tags(project TEXT,raw TEXT,tag TEXT,id TEXT AS (member(raw)) VIRTUAL,
        PRIMARY KEY(project,raw,tag)) WITHOUT ROWID;
      CREATE INDEX temp.tagged ON tags(project,tag,raw);
      CREATE UNIQUE INDEX temp.lookup ON tags(project,id,tag);`);
    const grant = compileScope({ ...f.scope, audiences: '*', allowedCategories: ['items'] }, f.index, 'page');
    const tags = Array.from({ length: 12 }, (_, i) => 'label-' + i);
    const add = db.prepare(`INSERT INTO tags SELECT 'shop','denied-'||id,? FROM entities`);
    for (const tag of tags) {
      add.run(tag);
      db.prepare("INSERT INTO tags VALUES('shop','z',?)").run(tag);
    }
    denied = 0;
    assert.deepEqual(identifiers(f.find('z', { tags }, grant)), ['z']);
    assert.ok(denied < 4096, 'read ' + denied + ' denied tag IDs');
    const direct = { ...f.scope, allowedDocuments: { shop: ['z', 'a000'] } };
    assert.deepEqual(identifiers(f.find('', { tags }, direct)), ['z']);
    assert.deepEqual(identifiers(f.find('z', { tags: [...tags, 'absent'] }, direct)), []);

    // Each individual tag contains 4097 permitted members. Only the 257
    // real documents overlap. The prefix cap must still follow term order.
    db.exec(`INSERT INTO tags SELECT 'shop',id,'east' FROM entities WHERE id NOT LIKE 'extra-%' OR position<=3840;
      INSERT INTO tags SELECT 'shop',id,'west' FROM entities WHERE id NOT LIKE 'extra-%' OR position>3840;`);
    function pages() {
      const result = [];
      let cursor;
      do {
        const page = f.find('az', { tags: ['east', 'west'], limit: 100, cursor }, grant);
        assert.ok(page.truncated && !page.complete && page.total === null);
        result.push(...page.items.map(hit => [id(hit), hit.rank]));
        cursor = page.next;
        assert.ok(result.length <= 256);
      } while (cursor);
      assert.equal(new Set(result.map(([id]) => id)).size, 256);
      return result;
    }
    assert.ok(pages().some(([id]) => id === 'z'));
    db.exec("DELETE FROM tags WHERE raw='extra-1' AND tag='east'");
    const narrow = pages();
    assert.ok(!narrow.some(([id]) => id === 'z'));
    add.run('east');
    add.run('west');
    assert.deepEqual(pages(), narrow);
  });
}

test('a 257-document grant seeks permitted IDs before reading matching passages', async t => {
  const permitted = Array.from({ length: 257 }, (_, i) => 'visible-' + i);
  const f = await fixture(t, false, [
    ...Array.from({ length: 300 }, (_, i) => entity('denied-' + i, { name: 'Frequent' })),
    ...permitted.map(key => entity(key, { name: key === permitted.at(-1) ? 'Frequent' : 'Other' }))
  ]);
  const profile = { ...f.scope, allowedDocuments: { shop: permitted } };
  let denied = 0;
  f.index.db.function('visit_passage', key => {
    if (key.startsWith('denied-')) denied++;
    return 1;
  });
  f.index.db.exec(`CREATE TEMP VIEW passages AS
    SELECT rowid AS rowid,* FROM main.passages WHERE visit_passage(id)`);
  const result = f.find('Frequent', {}, profile);
  assert.deepEqual(identifiers(result), ['visible-256']);
  assert.equal(result.truncated, false);
  assert.equal(denied, 0);
});

for (const fts5 of [true, false]) {
  const engine = fts5 ? 'FTS5' : 'postings';
  test(engine + ' reserves exact metadata before 256 embedded SKU mentions on a sparse grant', async t => {
    const docs = Array.from({ length: 256 }, (_, i) =>
      entity('a' + String(i).padStart(3, '0'), { name: 'Part A-10' }));
    docs.push(entity('z', { name: 'Exact SKU', attributes: { sku: 'A-10' } }));
    const f = await fixture(t, fts5, docs);
    const grant = { ...f.scope, allowedDocuments: { shop: docs.map(doc => doc.id) },
      allowedFields: ['sku', 'name', 'category'] };
    for (const text of ['A-10', 'a-10', 'Return window for A-10?']) {
      const result = f.find(text, { category: 'items', limit: 4 }, grant);
      assert.equal(result.items[0].ref.id, 'z', text);
      assert.equal(result.items[0].fieldPath, 'sku');
      assert.equal(result.items[0].excerpt, 'A-10');
      assert.ok(result.truncated);
    }
  });

  test(engine + ' denied tags cannot alter the capped prefix window at 4096 visible members', async t => {
    const docs = Array.from({ length: 4095 }, (_, i) => entity('a' + String(i).padStart(4, '0'), {
      name: i < 256 ? 'azzz' : 'Other', tags: ['T']
    }));
    const denied = entity('private', { name: 'Restricted', audience: 'staff' });
    docs.push(entity('z', { name: 'azaa', tags: ['T'] }), entity('other'), denied);
    const f = await fixture(t, fts5, docs);
    const watcher = f.watch();
    await watcher.flush();
    const selection = () => {
      const pages = [];
      let cursor;
      do {
        const p = f.find('az', { tags: ['T'], limit: 100, cursor });
        pages.push({ items: p.items.map(row => [row.ref.id, row.rank]), complete: p.complete,
          truncated: p.truncated, total: p.total });
        cursor = p.next;
        assert.ok(pages.length <= 3);
      } while (cursor);
      return pages;
    };
    const before = selection();
    assert.equal(before.flatMap(p => p.items).length, 256);
    assert.ok(before.every(p => !p.complete && p.truncated && p.total === null));
    f.write({ ...denied, tags: ['T'] });
    watcher.enqueue(pathFor(denied));
    const delta = await watcher.flush();
    assert.equal(delta.state, 'ready');
    assert.equal(delta.metrics.reparsed, 1);
    assert.deepEqual(selection(), before);
  });
}

for (const fts5 of [true, false]) {
  const engine = fts5 ? 'FTS5' : 'postings';
  test(engine + ' ranks whole headings below direct IDs and metadata but above repeated mentions', async t => {
    const f = await fixture(t, fts5, [
      entity('a', { body: '## A-10 A-10\n' }), entity('z', { body: '## A-10\n' }),
      entity('a-10', { name: 'Direct' }), entity('title', { name: 'A-10' })
    ]);
    const scope = { ...f.scope, allowedDocuments: { shop: ['a', 'z'] } };
    for (const text of ['A-10', 'a-10']) {
      const result = f.find(text, { category: 'items' }, scope);
      assert.deepEqual(identifiers(result), ['z', 'a']);
      assert.equal(result.items[0].heading, 'A-10');
      assert.ok(result.items[0].rank > result.items[1].rank);
      assert.deepEqual(identifiers(f.find(text)), ['a-10', 'title', 'z', 'a']);
    }
  });

  test(engine + ' reserves a whole heading before 256 embedded mentions under one cap', async t => {
    const f = await fixture(t, fts5, [
      entity('a', { body: '## A-10 A-10\n'.repeat(256) }),
      entity('z', { body: '## A-10\n' }), entity('sku', { attributes: { sku: 'A-10' } })
    ]);
    const grant = { ...f.scope, allowedDocuments: { shop: ['a', 'z', 'sku'] } };
    const result = f.find('A-10', { category: 'items' }, grant);
    assert.deepEqual(identifiers(result), ['sku', 'z', 'a']);
    assert.equal(result.items[1].heading, 'A-10');
    assert.equal(result.truncated, true);
    assert.equal(result.complete, false);
    assert.equal(result.total, null);
  });
}

test('search reads the short description and names of added documents', async t => {
  const f = await fixture(t, true, [
    entity('metal', { description: 'Glows under moonlight', body: 'Long story\n\n<!-- document: Smelting notes -->\n\nKeep the furnace shut.' }),
    entity('wood', { body: 'moonlight in a long article', attributes: { sku: 'x' } })
  ]);
  const hits = f.find('moonlight').items;
  assert.deepEqual(hits.map(id), ['metal', 'wood']);
  assert.equal(hits[0].excerpt, 'Glows under moonlight');
  const [note] = f.find('furnace').items;
  assert.equal(note.heading, 'Smelting notes');
  assert.equal(f.find('smelting').items[0].excerpt, 'Smelting notes');
  // The words follow the same grants as the record itself.
  const grant = fields => ({ ...f.scope, allowedFields: fields });
  assert.deepEqual(f.find('glows', {}, grant(['name'])).items, []);
  assert.deepEqual(f.find('glows', {}, grant(['attributes.description'])).items, []);
  assert.deepEqual(f.find('glows', {}, grant(['description'])).items.map(id), ['metal']);
  const { object } = require('../core/query/profile.cjs');
  const get = fields => object(f.index, grant(fields), { ref: { project: 'shop', id: 'metal' } }).item;
  assert.equal(get(['name', 'description']).description, 'Glows under moonlight');
  assert.equal('description' in get(['name']), false);
});
