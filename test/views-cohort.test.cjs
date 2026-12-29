const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathFor, formatDoc } = require('../core/v2/document.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { DatabaseSync } = require('node:sqlite');
const { buildIndex, updateIndex } = require('../core/index/worker.cjs');
const { openSession, dispatch } = require('../core/session.cjs');
const { members } = require('../core/query/cohort.cjs');
const { aggregate } = require('../core/query/aggregate.cjs');

const ref = id => ({ project: 'p', id });
const eq = (field, value) => ({ op: 'eq', field, value });
const range = (min, max) => ({ op: 'range', field: 'size', min, max });
const tag = { op: 'tag', value: 'production' };
const europe = eq('attributes.region', 'EU');
const owner = { op: 'relation', type: 'owner', target: ref('a') };
const combined = { op: 'all', clauses: [europe, tag, owner] };
const ids = page => page.items.map(item => item.ref.id);
const infrastructure = region => ({
  kind: 'category', id: 'infrastructure', attributes: [
    { key: 'region', name: 'Region', type: 'text', default: region }, { key: 'size', name: 'Size', type: 'integer' },
    { key: 'name', name: 'Name', type: 'text' }, { key: 'enabled', name: 'Enabled', type: 'boolean' }
  ]
});
const server = (id, attributes = {}, team = 'a', extra = {}) => ({
  kind: 'entity', id, category: 'server', attributes, tags: ['production'],
  relations: [{ id: 'edge', type: 'owner', target: ref(team), weight: 3 }], ...extra
});

test('contains ignores case in any alphabet and stays inside the grant', async t => {
  const { index, scope } = await fixture(t, server('roan', { size: 4 }, 'a', { name: 'Адмирал Роан' }), server('other', { region: 'US' }));
  const find = (field, value) => ids(members(index, scope, { filter: { op: 'contains', field, value } }));
  assert.deepEqual(find('name', 'РОАН'), ['roan']);
  assert.deepEqual(find('attributes.region', 'e%'), []);
  assert.deepEqual(find('attributes.region', 'eu'), ['roan']);
  assert.deepEqual(find('attributes.size', '4'), []);
  assert.throws(() => find('name', ''), /INVALID_QUERY/);
});

async function fixture(t, ...rows) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-cohort-'));
  const root = path.join(base, 'root'), cacheDir = path.join(base, 'cache');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  let index;
  t.after(() => {
    index?.close();
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  async function publish(...changes) {
    for (const data of changes) {
      const doc = { lore: 2, name: data.id, body: '', ...data };
      const file = path.join(root, pathFor(doc));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, formatDoc(doc));
    }
    const built = await buildIndex(root, cacheDir);
    assert.equal(built.complete, true, JSON.stringify(built.diagnostics));
  }
  await publish({ kind: 'project', id: 'p' }, infrastructure('EU'),
    { kind: 'category', id: 'server', parent: 'infrastructure' },
    { kind: 'category', id: 'team' }, { kind: 'relation', id: 'owner' },
    { kind: 'entity', category: 'team', id: 'a' },
    { kind: 'entity', category: 'team', id: 'b', audience: 'staff' }, ...rows);
  index = openIndex(cacheDir);
  const scope = { principal: 'reader', roots: { p: root }, allowedCategories: '*',
    allowedFields: '*', audiences: '*', operations: ['read'], epoch: 1 };
  return { index, scope, publish, root, cacheDir };
}

test('same server in two cohorts', async t => {
  const { index, scope, publish } = await fixture(t, server('s'),
    { kind: 'cohort', id: 'live', filter: combined },
    { kind: 'cohort', id: 'fixed', members: [ref('s')] });
  const view = { groupBy: 'cohort', cohorts: [
    'live', { id: 'production', filter: tag }, { id: 'teams', members: [ref('a'), ref('a')] },
    { id: 'empty', filter: eq('region', 'Moon') }
  ] };
  const result = aggregate(index, scope, view);
  assert.equal(result.total, 1);
  assert.equal(result.pending, false);
  assert.deepEqual(result.pairs.map(p => [p.source, p.target]), [['live', 'teams'], ['production', 'teams']]);
  assert.equal(result.pairs.every(p => p.count === 1), true);
  assert.deepEqual(result.buckets.map(b => [b.id, b.count]), [['live', 1], ['production', 1], ['teams', 1], ['empty', 0]]);
  const staticIdsBefore = ids(members(index, scope, 'fixed'));
  assert.deepEqual(staticIdsBefore, ['s']);
  assert.deepEqual(ids(members(index, scope, 'live')), ['s']);
  assert.equal(aggregate(index, { ...scope, allowedFields: ['tags', 'region', 'members', 'filter'] }, view).total, 0);
  await publish(server('s', { region: 'US' }));
  assert.deepEqual(ids(members(index, scope, 'live')), []);
  assert.equal(aggregate(index, scope, view).pairs.length, 1);
  const staticIdsAfter = ids(members(index, scope, 'fixed'));
  assert.deepEqual(staticIdsAfter, staticIdsBefore);
  const tooMany = { filter: { op: 'all', clauses: Array(65).fill(tag) } };
  assert.throws(() => members(index, scope, tooMany), /FILTER_LIMIT/);
});

test('typed intersection pages stay bound to the scope, predicate and inherited defaults', async t => {
  const rows = Array.from({ length: 201 }, (_, i) => server('s-' + String(i).padStart(3, '0'),
    { size: i - 1, enabled: false, ...(i % 5 ? {} : { region: 'US' }) }, i % 3 ? 'a' : 'b',
    { order: Math.floor(i / 3), tags: i % 7 ? ['production'] : [] }));
  const { index, scope, publish } = await fixture(t, ...rows);
  const dynamic = { filter: { op: 'all', clauses: [combined, { op: 'descendant-of', category: 'infrastructure' },
    { op: 'any', clauses: [eq('enabled', false), eq('missing', 1)] },
    { op: 'none', clauses: [eq('size', -1)] }, { op: 'in', field: 'category', values: ['server'] }] } };
  const all = { filter: eq('category', 'server') };
  const first = members(index, scope, all, null, 20);
  const second = members(index, scope, all, first.next, 20);
  assert.deepEqual([...ids(first), ...ids(second)], rows.slice(0, 40).map(row => row.id));
  const one = members(index, scope, dynamic);
  assert.equal(one.items.length, 50);
  assert.equal(one.total, 92);
  const two = members(index, scope, dynamic, one.next);
  assert.deepEqual([two.next, two.total, two.complete], [null, 92, true]);
  assert.deepEqual([...ids(one), ...ids(two)], rows.filter((_, i) => i % 5 && i % 3 && i % 7).map(row => row.id));
  assert.deepEqual(ids(members(index, scope, { filter: range(0, 0) })), ['s-001']);
  assert.deepEqual(ids(members(index, scope, { filter: range(-1, 0) })), ['s-000', 's-001']);
  assert.equal(members(index, scope, { filter: eq('enabled', 0) }).total, 0);
  assert.equal(members(index, scope, { filter: eq('missing', 'EU') }).total, 0);
  assert.equal(members(index, scope, { filter: eq('size', '0') }).total, 0);
  assert.throws(() => members(index, scope, { filter: tag }, one.next), /CURSOR_EXPIRED/);
  assert.throws(() => members(index, { ...scope, epoch: 2 }, dynamic, one.next), /CURSOR_EXPIRED/);
  assert.equal(aggregate(index, scope, { groupBy: 'category' }).total, 201);
  assert.equal(aggregate(index, scope, { groupBy: 'category', filter: tag }).total, 0);
  assert.deepEqual(aggregate(index, scope, { groupBy: 'region' }).buckets.map(b => [b.id, b.count]).sort(),
    [['EU', 160], ['US', 41]]);
  await publish(infrastructure('APAC'));
  assert.equal(members(index, scope, dynamic).total, 0);
  assert.equal(members(index, scope, { filter: eq('region', 'APAC') }).total, 160);
  assert.throws(() => members(index, scope, dynamic, one.next), /CURSOR_EXPIRED/);
});

test('scoped filters, group names and counts exclude hidden fields, types, targets and categories', async t => {
  const { index, scope } = await fixture(t,
    server('s', { name: 'classified' }, 'a', { name: 'Title' }), server('hidden-target', {}, 'b'),
    server('other', {}, 'a', { audience: 'staff' }));
  const publicOnly = { ...scope, audiences: ['public'] };
  const titled = { ...publicOnly, allowedFields: ['name'] };
  const custom = { ...publicOnly, allowedFields: ['attributes.name'] };
  const query = (grant, filter) => members(index, grant, { filter });
  assert.equal(query(titled, eq('attributes.name', 'classified')).total, 0);
  assert.deepEqual(ids(query(titled, eq('name', 'Title'))), ['s']);
  assert.deepEqual(query(custom, eq('attributes.name', 'classified')).items, [{ ref: ref('s') }]);
  assert.equal(query(custom, eq('name', 'Title')).total, 0);
  assert.deepEqual(aggregate(index, titled, { groupBy: 'attributes.name' }).buckets, []);
  assert.deepEqual(aggregate(index, custom, { groupBy: 'name' }).buckets, []);
  assert.deepEqual(ids(query(publicOnly, { op: 'relation', type: 'owner' })), ['s']);
  const hidden = query(publicOnly, { ...owner, target: ref('b') });
  assert.deepEqual(ids(hidden), []);
  assert.equal(hidden.filter, undefined);
  assert.deepEqual(ids(query(publicOnly, { ...owner, target: ref('s'), direction: 'in' })), ['a']);
  assert.deepEqual(ids(members(index, publicOnly, { members: [ref('b'), ref('a'), { project: 'q', id: 's' }] })), ['a']);
  const view = { groupBy: 'category' };
  assert.equal(aggregate(index, scope, view).total, 3);
  assert.equal(aggregate(index, publicOnly, view).total, 1);
  for (const grant of [titled, { ...scope, allowedFields: ['category'] },
    { ...scope, allowedDocuments: { p: ['a', 's'] } }, { ...scope, allowedCategories: ['server'] }]) {
    assert.equal(query(grant, owner).total, 0);
    assert.equal(aggregate(index, grant, view).total, 0);
    assert.deepEqual(aggregate(index, grant, view).pairs, []);
  }
  const servers = { ...scope, allowedCategories: ['server'] };
  assert.equal(query(servers, { op: 'descendant-of', category: 'infrastructure' }).total, 0);
  assert.equal(query(servers, eq('category', 'team')).total, 0);
  assert.doesNotMatch(JSON.stringify(aggregate(index, servers, view)), /team|owner/);
});

test('malformed filters cannot broaden a selection or enter SQL', async t => {
  const { index, scope } = await fixture(t, server('s'));
  for (const filter of [null, {}, { op: 'unknown' }, { op: 'eq', field: 'region' }, eq('region', null),
    { op: 'none', clauses: [] }, { op: 'any', clauses: [tag, false] }, { op: 'range', field: 'size' },
    range(1, 0), range('0', 1), eq('size', NaN), { ...owner, direction: 'both' }, { ...owner, target: 'a' },
    { ...tag, scope }, { op: 'in', field: 'size', values: [null] }]) {
    assert.throws(() => members(index, scope, { filter }), /INVALID_QUERY/);
    assert.throws(() => aggregate(index, scope, { groupBy: 'category', filter }), /INVALID_QUERY/);
  }
  assert.throws(() => members(index, scope, { members: 's' }), /INVALID_QUERY/);
  assert.throws(() => members(index, scope, { members: [], filter: tag }), /INVALID_QUERY/);
  assert.throws(() => aggregate(index, scope, { groupBy: 'cohort', cohorts: [{ id: 'd', filter: tag }, { id: 'd', filter: tag }] }), /INVALID_QUERY/);
  assert.equal(members(index, scope, { filter: eq('region', "' OR 1=1 --") }).total, 0);
  let deep = tag;
  for (let i = 1; i < 8; i++) deep = { op: 'any', clauses: [deep] };
  assert.equal(members(index, scope, { filter: deep }).total, 1);
  assert.throws(() => members(index, scope, { filter: { op: 'none', clauses: [deep] } }), /FILTER_LIMIT/);
  assert.equal(members(index, scope, { filter: { op: 'all', clauses: Array(64).fill(tag) } }).total, 1);
});

test('the session previews and saves definitions, then reopens live members by ID', async t => {
  const { root, cacheDir, scope } = await fixture(t, server('s'));
  const session = await openSession(root, { ...scope, operations: ['read', 'preview', 'commit'] }, { cacheDir });
  t.after(() => session.close());
  const base = await session.ready();
  const doc = { lore: 2, kind: 'cohort', id: 'selected', name: 'Серверы', filter: combined, body: 'Details' };
  await assert.rejects(session.preview([{ op: 'put', doc: { ...doc, filter: {} } }], base), /INVALID_QUERY/);
  const preview = await session.preview([{ op: 'put', doc }], base);
  assert.equal(preview.counts.blocking, 0);
  assert.equal(fs.existsSync(path.join(root, pathFor(doc))), false);
  await session.commit(preview.reviewId);
  const read = q => dispatch(session, 'query', q);
  const page = await read({ type: 'members', cohort: 'selected' });
  assert.deepEqual(ids(page), ['s']);
  assert.deepEqual(page.filter, combined);
  assert.deepEqual(ids(await read({ type: 'definitions', kind: 'cohort', text: 'Серв' })), ['selected']);
  const result = await read({ type: 'aggregate', view: { groupBy: 'category' } });
  assert.equal(result.total, 1);
  await assert.rejects(read({ type: 'members', cohort: { filter: { op: 'any', clauses: Array(65).fill(tag) } } }), /FILTER_LIMIT/);
  await assert.rejects(read({ type: 'members', cohort: { filter: tag }, scope }), /ACCESS_DENIED/);
});

test('indexed overviews and rare attribute hits remain usable past the dynamic scan budget', async t => {
  const rows = Array.from({ length: 1001 }, (_, i) => server('srv-' + i, {}, 'a', { order: i }));
  const { index, scope } = await fixture(t, ...rows, server('last', { region: 'APAC' }, 'a', { order: 2000 }));
  const view = { groupBy: 'category' };
  const overview = aggregate(index, scope, view);
  assert.equal(overview.total, 1002);
  assert.deepEqual(overview.buckets.map(b => [b.id, b.count, b.edges]), [['server', 1002, 1002], ['team', 2, 1002]]);
  assert.deepEqual(overview.pairs, [{ source: 'server', target: 'team', count: 1002 }]);
  const censored = aggregate(index, { ...scope, audiences: ['public'] }, view);
  assert.equal(censored.total, 1002);
  assert.equal(censored.buckets[1].count, 1);
  const staticResult = aggregate(index, scope, { groupBy: 'cohort', cohorts: [
    { id: 'servers', members: [ref('last')] }, { id: 'teams', members: [ref('a')] }
  ] });
  assert.equal(staticResult.total, 1);
  assert.equal(staticResult.pending, false);
  const pending = aggregate(index, scope, { ...view, filter: tag });
  assert.deepEqual([pending.pending, pending.total, pending.pairs], [true, null, []]);
  const rare = { filter: { op: 'all', clauses: [tag, eq('region', 'APAC')] } };
  assert.deepEqual(ids(members(index, scope, rare)), ['last']);
  const sparse = { filter: { op: 'range', field: 'order', min: 2000 } };
  const start = members(index, scope, sparse);
  assert.deepEqual([start.items, start.total, start.complete], [[], null, false]);
  assert.ok(start.next);
  assert.deepEqual(ids(members(index, scope, sparse, start.next)), ['last']);
  assert.equal(members(index, scope, { filter: tag }, null, 500).items.length, 100);
});

test('precomputed local category pairs follow both changed endpoints and roll back on cancellation', async t => {
  const edge = (id, target, project = 'p') => ({ id, type: 'owner', weight: 3, target: { project, id: target } });
  const s = server('s', {}, 'a', { relations: [edge('one', 'a'), edge('self', 's'), edge('remote', 'a', 'q'), edge('root', 'p')] });
  const other = server('t', {}, 'a', { relations: [edge('one', 's'), edge('hidden', 'b')] });
  const { root, cacheDir, index, scope } = await fixture(t, s, other);
  const view = { groupBy: 'category' };
  let epoch = 1;
  function check(expected) {
    // Hide raw adjacency on just this reader. The unfiltered overview must
    // still be able to answer from the current published counts alone.
    index.db.exec('CREATE TEMP TABLE edges AS SELECT * FROM main.edges WHERE 0');
    try {
      const result = aggregate(index, { ...scope, epoch: ++epoch }, view);
      assert.deepEqual(result.pairs.map(p => [p.source, p.target, p.count]), expected);
      assert.equal(result.total, expected.reduce((n, item) => n + item[2], 0));
      assert.equal(result.revision, index.revision);
    } finally { index.db.exec('DROP TABLE temp.edges'); }
  }
  async function edit(changes, cancel = false) {
    const paths = [];
    for (const [id, next] of changes) {
      const old = index.header(id);
      if (old && (!next || old.category !== next.category)) {
        paths.push(pathFor(old));
        fs.unlinkSync(path.join(root, pathFor(old)));
      }
      if (next) {
        paths.push(pathFor(next));
        const file = path.join(root, pathFor(next));
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, formatDoc({ lore: 2, name: id, body: '', ...next }));
      }
    }
    const abort = new AbortController();
    const base = index.revision;
    const result = await updateIndex(root, cacheDir, abort.signal, ({ phase }) => {
      if (cancel && phase === 'verifying') abort.abort();
    }, { projectId: 'p', base, paths, parents: new Map(), fts5: index.generation.fts5 });
    if (cancel) {
      assert.equal(result.diagnostics[0].code, 'ABORTED');
      assert.equal(index.revision, base);
    } else assert.equal(result.complete, true, JSON.stringify(result.diagnostics));
  }
  const initial = [['server', 'server', 2], ['server', 'team', 2]];
  check(initial);
  assert.equal(aggregate(index, { ...scope, audiences: ['public'] }, view).total, 3);
  assert.equal(aggregate(index, { ...scope, allowedFields: ['category'] }, view).total, 0);
  assert.equal(aggregate(index, scope, { ...view, filter: eq('category', 'server') }).total, 2);
  await edit([['s', { ...s, body: 'Article only' }]]);
  check(initial);
  await edit([['a', { id: 'a', kind: 'entity', category: 'server' }]]);
  check([['server', 'server', 3], ['server', 'team', 1]]);
  const moved = { ...s, category: 'team' };
  await edit([['s', moved], ['t', { ...other, category: 'team' }]]);
  const both = [['team', 'server', 1], ['team', 'team', 3]];
  check(both);
  const remote = { ...moved, relations: [edge('one', 'a', 'q'), edge('self', 's')] };
  await edit([['s', remote]], true);
  check(both);
  await edit([['s', remote]]);
  check([['team', 'team', 3]]);
  await edit([['t']]);
  check([['team', 'team', 1]]);
  await edit([['s']]);
  check([]);
});

test('missing or stale overview data uses scoped SQL until the next full build', async t => {
  const { root, cacheDir, index, scope } = await fixture(t, server('s'));
  const view = { groupBy: 'category' };
  const writer = new DatabaseSync(path.join(cacheDir, 'index.sqlite'));
  try {
    writer.exec(`UPDATE category_pairs SET n=900;
      UPDATE generation SET summary=json_set(summary,'$.categoryPairRevision','old');`);
    assert.equal(aggregate(index, scope, view).total, 1);
    writer.exec('DROP TABLE category_pairs');
    assert.equal(aggregate(index, { ...scope, epoch: 2 }, view).total, 1);
    const file = pathFor(server('s'));
    fs.writeFileSync(path.join(root, file), formatDoc({ lore: 2, name: 's', body: '', ...server('s', {}, 'a', { relations: [] }) }));
    const delta = await updateIndex(root, cacheDir, undefined, undefined,
      { projectId: 'p', base: index.revision, paths: [file], parents: new Map(), fts5: index.generation.fts5 });
    assert.equal(delta.complete, true, JSON.stringify(delta.diagnostics));
    assert.equal(aggregate(index, scope, view).total, 0);
    const rebuilt = await buildIndex(root, cacheDir);
    assert.equal(rebuilt.complete, true, JSON.stringify(rebuilt.diagnostics));
    assert.equal(aggregate(index, { ...scope, epoch: 3 }, view).total, 0);
  } finally { writer.close(); }
});

test('saved cohort fields need their own grants before validation, selection and comparison', async t => {
  const { index, scope } = await fixture(t, server('s'),
    { kind: 'category', id: 'metadata', attributes: [
      { key: 'filter', name: 'Filter', type: 'text' }, { key: 'members', name: 'Members', type: 'text' }
    ] },
    { kind: 'entity', id: 'custom', category: 'metadata', attributes: { filter: 'hidden', members: 'hidden' } },
    { kind: 'cohort', id: 'list', members: [ref('s'), ref('a')] },
    { kind: 'cohort', id: 'query', filter: europe },
    { kind: 'cohort', id: 'invalid-list', members: false },
    { kind: 'cohort', id: 'invalid-query', filter: {} });
  const read = (...fields) => ({ ...scope, allowedFields: ['category', 'relations', 'name', 'region', ...fields] });
  const team = { id: 'teams', members: [ref('a')] };
  for (const [id, field, other, inline, expected] of [
    ['list', 'members', 'filter', { members: [ref('s'), ref('a')] }, ['a', 's']],
    ['query', 'filter', 'members', { filter: europe }, ['s']]
  ]) {
    const custom = 'attributes.' + field;
    const allowed = read(field), denied = read(other, custom);
    const privateValue = { filter: eq(custom, 'hidden') };
    assert.deepEqual(ids(members(index, allowed, privateValue)), []);
    assert.deepEqual(aggregate(index, allowed, { groupBy: custom }).buckets, []);
    for (const grant of [scope, denied]) {
      assert.deepEqual(ids(members(index, grant, privateValue)), ['custom']);
      assert.equal(aggregate(index, grant, { groupBy: custom }).buckets[0].id, 'hidden');
    }
    assert.deepEqual(ids(members(index, scope, id)), expected);
    const view = { groupBy: 'category', cohort: id };
    const comparison = { groupBy: 'cohort', cohorts: [id, team] };
    assert.deepEqual(ids(members(index, allowed, id)), expected);
    assert.equal(aggregate(index, allowed, view).total, id === 'list' ? 1 : 0);
    assert.equal(aggregate(index, allowed, comparison).total, 1);
    for (const saved of [id, 'invalid-' + id]) {
      assert.throws(() => members(index, denied, saved), /NOT_FOUND/);
      assert.throws(() => aggregate(index, denied, { ...view, cohort: saved }), /NOT_FOUND/);
      assert.throws(() => aggregate(index, denied, { ...comparison, cohorts: [saved, team] }), /NOT_FOUND/);
    }
    assert.throws(() => members(index, allowed, 'invalid-' + id), /INVALID_QUERY/);
    assert.deepEqual(ids(members(index, denied, inline)), expected);
    assert.equal(aggregate(index, denied, { ...comparison, cohorts: [{ id, ...inline }, team] }).total, 1);
    assert.deepEqual(ids(members(index, allowed, id)), expected);
  }
});

test('typed scalar groups and directed pairs keep numeric, boolean and textual identities distinct', async t => {
  const values = ['0', 'false', 0, false, '0 (number)', 'false (boolean)', 'number:0', 'boolean:false', '"0"'];
  const docs = ['text', 'number', 'boolean'].map(type => ({
    kind: 'category', id: 'type-' + type, attributes: [{ name: 'Value', key: 'value', type }]
  }));
  const rows = values.map((value, i) => ({
    kind: 'entity', category: 'type-' + (typeof value === 'string' ? 'text' : typeof value),
    id: 'v' + i, attributes: { value },
    relations: [{ id: 'edge', type: 'owner', target: ref('v' + ((i + 1) % values.length)), weight: 3 }]
  }));
  const { index, scope } = await fixture(t, ...docs, ...rows);
  for (const grant of [scope, { ...scope, allowedFields: ['value', 'relations'] }]) {
    const view = { groupBy: 'attributes.value' };
    const result = aggregate(index, grant, view);
    assert.deepEqual(result.buckets.map(b => b.id), values);
    assert.equal(result.buckets.every(b => b.count === 1 && b.edges === 2), true);
    assert.equal(result.total, 9);
    assert.deepEqual(result.pairs.map(p => [p.source, p.target, p.count]), values.map((id, i) =>
      [id, values[(i + 1) % values.length], 1]));
    assert.deepEqual(aggregate(index, grant, view), result);
  }
});

test('dynamic aggregation budgets outgoing candidates before testing selected targets and after authorization', async t => {
  const sources = Array.from({ length: 8 }, (_, i) => server('s' + i, {}, 'a', {
    relations: Array.from({ length: 500 }, (_, j) => ({ id: 'edge-' + j, type: 'owner', target: ref('b'), weight: 2 }))
  }));
  const extra = server('extra', {}, 'a', {
    relations: [{ id: 'loop', type: 'owner', target: ref('extra'), weight: 1 }]
  });
  const { index, scope } = await fixture(t, ...sources, extra);
  const view = { groupBy: 'category', filter: eq('category', 'server') };
  const grants = { ...scope, allowedFields: ['category', 'relations'] };
  for (const grant of [scope, grants]) {
    const over = aggregate(index, grant, view);
    assert.deepEqual([over.pending, over.total, over.pairs, over.buckets], [true, null, [], []]);
    const exact = aggregate(index, grant, { groupBy: 'category', cohort: { members: sources.map(s => ref(s.id)) } });
    assert.deepEqual([exact.pending, exact.total], [false, 0]);
  }
  const small = aggregate(index, { ...grants, audiences: ['public'] }, view);
  assert.deepEqual([small.pending, small.total, small.pairs], [false, 1, [{ source: 'server', target: 'server', count: 1 }]]);
  const hiddenType = aggregate(index, { ...grants, allowedDocuments: {
    p: [...sources.map(s => s.id), 'b', 'extra']
  } }, view);
  assert.deepEqual([hiddenType.pending, hiddenType.total], [false, 0]);
  assert.equal(aggregate(index, scope, { groupBy: 'category' }).total, 4001);
});
