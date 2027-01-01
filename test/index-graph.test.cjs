const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathFor, formatDoc } = require('../core/v2/document.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { compileScope } = require('../core/query/access.cjs');
const { payloads } = require('../core/query/cache.cjs');
const { neighbors, impact, links, around } = require('../core/query/graph.cjs');

const ref = id => ({ project: 'shop', id });
const edge = (id, target, weight = 3) => ({ id, type: 'uses', weight, target: ref(target) });
const item = (id, relations = [], fields) => ({ id, kind: 'entity', category: 'items', relations, ...fields });
const ids = page => page.nodes.map(node => node.ref.id);
const paths = page => page.paths.map(path => path.map(ref => ref.id).join('/'));

async function fixture(t, docs, render = formatDoc) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-graph-'));
  const root = path.join(base, 'root');
  const directory = path.join(base, 'index');
  let index;
  t.after(() => {
    index?.close();
    fs.rmSync(base, { recursive: true, force: true });
  });
  async function publish(...changes) {
    for (const data of changes) {
      const doc = { lore: 2, name: data.id, body: '', ...data };
      const file = path.join(root, pathFor(doc));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, render(doc));
    }
    const previous = process.env.LORE_STATE_DIR;
    process.env.LORE_STATE_DIR = path.join(base, 'state');
    try {
      const result = await buildIndex(root, directory);
      assert.equal(result.complete, true, JSON.stringify(result.diagnostics));
    } finally {
      if (previous === undefined) delete process.env.LORE_STATE_DIR;
      else process.env.LORE_STATE_DIR = previous;
    }
  }
  await publish({ kind: 'project', id: 'shop' }, { kind: 'relation', id: 'uses' },
    { kind: 'category', id: 'items', attributes: [{ key: 'owner', name: 'Owner', type: 'reference' }] }, ...docs);
  index = openIndex(directory);
  const scope = { principal: 'reader', roots: { shop: root }, allowedCategories: '*',
    allowedFields: '*', audiences: '*', operations: ['read'], epoch: 1 };
  return { index, scope, publish };
}

function collect(read) {
  const windows = [];
  let cursor;
  do {
    const w = read(cursor);
    assert.ok(w.nodes.length<=200 && w.edges.length<=400 && w.visits<=4000);
    assert.equal(new Set(w.nodes.map(n=>JSON.stringify(n.ref))).size,w.nodes.length);
    assert.ok(Buffer.byteLength(JSON.stringify(w)) <= 256 * 1024);
    const present = new Set(ids(w));
    for (const { source, target } of w.edges) {
      assert.ok(present.has(source.id) && present.has(target.id));
    }
    assert.equal(w.complete, !w.next);
    if (!w.complete) {
      assert.ok(w.reason);
      assert.equal(w.total, null);
    }
    windows.push(w);
    assert.ok(windows.length < 100, 'continuation must advance');
    cursor = w.next;
  } while (cursor);
  return windows;
}

test('cyclic graph with heavy hub', async t => {
  const leaves = Array.from({ length: 230 }, (_, i) => 'leaf-' + String(i).padStart(3, '0'));
  const docs = leaves.map(id => item(id, [edge('same', 'hub', 4)]));
  const { index, scope } = await fixture(t, [
    item('hub', [edge('cycle', 'leaf-000', 5)]), ...docs.reverse(),
    item('dependent', [edge('weak', 'leaf-229', 1)]),
    item('outer', [edge('outside', 'dependent')]),
    item('private', [edge('hidden', 'hub', 5)], { audiences: ['internal'] })
  ]);
  const issued = compileScope({ ...scope, audiences: ['public'] }, index, 'page');
  const grant = compileScope(issued, index);
  const pages = collect(cursor => neighbors(index, grant, { ref: ref('hub'), depth: 3, cursor }));
  const [w] = pages;
  assert.ok(!w.complete && w.next);
  assert.equal(w.revision, index.revision);
  assert.equal(w.edges[0].id, 'cycle');
  const edges = pages.flatMap(p => p.edges);
  assert.equal(edges.length, 233);
  assert.deepEqual(edges.filter(e => e.id === 'same').map(e => e.source.id), leaves);
  assert.equal(pages.at(-1).total, 233);
  assert.equal(JSON.stringify(pages).includes('private'), false);
  const expected = [...leaves.map(id => 'hub/' + id), 'hub/leaf-229/dependent', 'hub/leaf-229/dependent/outer'];
  assert.deepEqual(pages.flatMap(paths), expected);
  const reversed = collect(cursor => impact(index, grant, ref('hub'), cursor));
  const impactPage = reversed.find(page => page.edges.some(edge => edge.id === 'weak'));
  assert.ok(impactPage.edges.some(e=>e.weight===1));
  assert.deepEqual(reversed.flatMap(paths), expected);
  assert.equal(JSON.stringify(reversed).includes('hidden'), false);
});

test('weight order, BFS depth and links between selected neighbors', async t => {
  const { index, scope } = await fixture(t, [
    item('a', [edge('ax', 'x', 4), edge('ay', 'y', 5), edge('az', 'z', 1)]),
    item('y', [edge('yx', 'x'), edge('yb', 'b')]), item('x', [edge('xx', 'x')]),
    item('b', [edge('bc', 'c')]), item('c'), item('z'), item('d', [edge('da', 'a', 5)])
  ]);
  const query = { ref: ref('a'), minWeight: 3 };
  const one = neighbors(index, scope, { ...query, depth: 1 });
  assert.deepEqual(ids(one), ['a', 'y', 'd', 'x']);
  assert.deepEqual(one.edges.map(e => e.id).sort(), ['ax', 'ay', 'da', 'xx', 'yx']);
  assert.equal(one.total, 4);
  assert.ok(one.complete && one.next === null && one.reason === null);
  const two = neighbors(index, scope, { ...query, direction: 'out' });
  assert.deepEqual(ids(two), ['a', 'y', 'x', 'b']);
  assert.deepEqual(paths(two), ['a/y', 'a/x', 'a/y/b']);
  const empty = neighbors(index, scope, { ref: ref('z'), direction: 'out' });
  assert.deepEqual([ids(empty), empty.edges, empty.paths, empty.complete], [['z'], [], [], true]);
});

test('links join only the listed records and expose nothing beyond the grant', async t => {
  const { index, scope } = await fixture(t, [
    item('a', [edge('ab', 'b', 2), edge('ac', 'c', 5), edge('ahidden', 'hidden', 5)]),
    item('b', [edge('ba', 'a'), edge('bb', 'b')], { parent: 'a' }), item('c', [], { parent: 'hidden' }),
    item('d', [edge('da', 'a')]), item('hidden', [edge('ha', 'a')], { audiences: ['internal'] })
  ]);
  const seen = window => window.edges.map(e => [e.family, e.source.id, e.target.id, e.id].join('/')).sort();
  const w = links(index, scope, ['a', 'b', 'c']);
  assert.deepEqual(seen(w), ['containment/b/a/b', 'relation/a/b/ab', 'relation/a/c/ac', 'relation/b/a/ba', 'relation/b/b/bb']);
  assert.deepEqual([w.revision, w.complete, w.next, w.nodes], [index.revision, true, null, []]);
  assert.equal(w.edges.find(e => e.id === 'ac').weight, 5);

  const all = ['a', 'b', 'c', 'hidden', 'absent'];
  const reader = links(index, { ...scope, audiences: ['public'] }, all);
  assert.equal(JSON.stringify(reader).includes('hidden'), false);
  assert.deepEqual(seen(reader), seen(w));
  const names = links(index, { ...scope, allowedFields: ['name'] }, all);
  assert.deepEqual(names.edges, []);
  for (const bad of [undefined, 'a', [1], Array.from({ length: 801 }, (_, i) => 'n' + i)]) {
    assert.throws(() => links(index, scope, bad), { code: 'INVALID_QUERY' });
  }
});

test('a board holds a whole project at once and says when one is too large for it', async t => {
  const rows = count => Array.from({ length: count }, (_, i) => item('n' + String(i).padStart(4, '0'), i ? [edge('e' + i, 'n' + String(i - 1).padStart(4, '0'))] : []));
  const { index, scope } = await fixture(t, rows(450));
  const whole = around(index, scope, { rest: 'all' });
  assert.deepEqual([whole.nodes.length, whole.complete], [450, true]);
  const joined = links(index, scope, whole.nodes.map(node => node.ref.id));
  assert.deepEqual([joined.edges.length, joined.complete], [449, true]);
  const large = await fixture(t, rows(620));
  const part = around(large.index, large.scope, { rest: 'all' });
  assert.deepEqual([part.nodes.length, part.complete], [600, false]);
});

test('a board of chosen categories brings only the linked records of others', async t => {
  const place = (id, relations, fields) => item(id, relations, { category: 'places', ...fields });
  const { index, scope } = await fixture(t, [
    { kind: 'category', id: 'places' }, { kind: 'category', id: 'ores' }, { kind: 'category', id: 'people' },
    place('mine', [edge('gives', 'iron')]), place('port'), place('cellar', [], { audiences: ['internal'] }),
    item('iron', [], { category: 'ores' }), item('gold', [edge('found', 'port')], { category: 'ores' }),
    item('tin', [edge('alloy', 'iron')], { category: 'ores' }), item('silver', [edge('stored', 'cellar')], { category: 'ores' }),
    item('smith', [edge('lives', 'port')], { category: 'people' }), item('guard', [], { category: 'people', parent: 'mine' })
  ]);
  const board = (all, linked = [], rights) => around(index, { ...scope, ...rights }, { all, linked });
  const seen = (...args) => ids(board(...args)).sort();
  assert.deepEqual(seen(['places']), ['cellar', 'mine', 'port']);
  // Both directions count. A link of a link does not.
  assert.deepEqual(seen(['places'], ['ores']), ['cellar', 'gold', 'iron', 'mine', 'port', 'silver']);
  assert.deepEqual(seen(['places'], ['people']), ['cellar', 'guard', 'mine', 'port', 'smith']);
  // A category that is shown whole does not shrink to its linked records.
  assert.deepEqual(seen(['ores'], ['ores']), ['gold', 'iron', 'silver', 'tin']);
  assert.deepEqual(seen([], ['ores']), []);
  const whole = board(['places'], ['ores']);
  assert.deepEqual([whole.revision, whole.complete, whole.next, whole.edges], [index.revision, true, null, []]);
  assert.equal(whole.nodes.find(node => node.ref.id === 'iron').category, 'ores');

  // What a reader cannot open neither shows nor explains another record.
  const reader = { audiences: ['public'] };
  assert.deepEqual(seen(['places'], ['ores'], reader), ['gold', 'iron', 'mine', 'port']);
  assert.deepEqual(seen(['places'], ['ores'], { allowedCategories: ['places'] }), ['cellar', 'mine', 'port']);
  assert.deepEqual(seen(['places'], ['ores'], { allowedFields: ['name'] }), []);
  assert.deepEqual(seen(['places'], ['ores', 'people'], { allowedFields: ['name', 'category'] }), ['cellar', 'mine', 'port']);
  for (const bad of [undefined, { all: 'places' }, { all: [1] }, { rest: 'some' }, { linked: Array.from({ length: 201 }, (_, i) => 'c' + i) }]) {
    assert.throws(() => around(index, scope, bad), { code: 'INVALID_QUERY' });
  }
});

test('a folder follows its category on a board until it is named itself', async t => {
  const at = (id, folder, fields) => item(id, [], { category: 'places', ...folder && { folder }, ...fields });
  const { index, scope } = await fixture(t, [
    { kind: 'project', id: 'shop', folders: [{ id: 'coast', name: 'Coast', kind: 'records', of: 'places' },
      { id: 'cape', name: 'Cape', kind: 'records', of: 'places', parent: 'coast' }, { id: 'hills', name: 'Hills', kind: 'records', of: 'places' }] },
    { kind: 'category', id: 'places' }, { kind: 'category', id: 'ruins', parent: 'places' }, { kind: 'category', id: 'ores' },
    at('port', 'coast'), at('light', 'cape'), at('mine', 'hills'), at('loose'), at('tower', 'coast', { category: 'ruins' }),
    at('pier', undefined, { parent: 'port' }), item('sailor', [], { category: 'items', parent: 'port' }),
    item('salt', [edge('found', 'port')], { category: 'ores' }), item('iron', [edge('found', 'mine')], { category: 'ores' })
  ]);
  const seen = input => ids(around(index, scope, input)).sort();
  // With the folder come the folders in it, records of narrower categories and what lies inside a record.
  assert.deepEqual(seen({ all: ['coast'] }), ['light', 'pier', 'port', 'tower']);
  assert.deepEqual(seen({ all: ['cape'] }), ['light']);
  assert.deepEqual(seen({ all: ['coast'], off: ['cape'] }), ['pier', 'port', 'tower']);
  assert.deepEqual(seen({ all: ['places'], off: ['coast'] }), ['loose', 'mine']);
  assert.deepEqual(seen({ all: ['places', 'cape'], off: ['coast'] }), ['light', 'loose', 'mine']);
  // Its links are those of its own records.
  assert.deepEqual(seen({ all: ['coast'], linked: ['ores'] }), ['light', 'pier', 'port', 'salt', 'tower']);
  assert.deepEqual(seen({ all: ['hills'], rest: 'linked' }), ['iron', 'mine']);
  assert.deepEqual(seen({ all: ['ores'], linked: ['hills'] }), ['iron', 'mine', 'salt']);
  assert.deepEqual(seen({ rest: 'all', off: ['coast', 'ores'] }), ['loose', 'mine', 'sailor']);
  assert.deepEqual(seen({ all: ['nowhere'] }), []);
  // A reader without folders is not told that one exists.
  assert.deepEqual(ids(around(index, { ...scope, allowedFields: ['name', 'category', 'parent'] }, { all: ['coast'] })), []);
});

test('a board of chosen categories stops at six hundred records and says so', async t => {
  const many = count => Array.from({ length: count }, (_, i) => item('n' + i, i ? [] : [edge('far', 'ore')], { order: i }));
  const { index, scope, publish } = await fixture(t, [{ kind: 'category', id: 'ores' }, item('ore', [], { category: 'ores' }), ...many(599)]);
  const read = () => around(index, scope, { all: ['items'], linked: ['ores'] });
  assert.deepEqual([read().nodes.length, read().complete], [600, true]);
  await publish(item('n599'));
  assert.deepEqual([read().nodes.length, read().complete, ids(read()).includes('ore')], [600, false, false]);
  await publish(item('n600'));
  assert.deepEqual([read().nodes.length, read().complete], [600, false]);
});

test('links report a partial result at the edge budget', async t => {
  const nodes = Array.from({ length: 90 }, (_, i) => 'n' + i);
  const { index, scope } = await fixture(t, nodes.map((id, i) =>
    item(id, nodes.filter((_, j) => j > i).map(target => edge('to-' + target, target)))));
  const w = links(index, scope, nodes);
  assert.deepEqual([w.edges.length, w.complete], [3000, false]);
});

test('directed boundary links retain the return path to the root exactly once', async t => {
  const { index, scope } = await fixture(t, [
    item('a', [edge('forward','b')]),
    item('b', [edge('return','a'),edge('outside','c')]),
    item('c')
  ]);
  for (const direction of ['out', 'in', 'both']) {
    const pages = collect(cursor => neighbors(index, scope, {ref:ref('a'), depth:1, direction, cursor}));
    assert.deepEqual(pages.flatMap(ids), ['a','b']);
    assert.deepEqual(pages.flatMap(p => p.edges.map(e => e.id)).sort(), ['forward','return']);
    assert.deepEqual(pages.flatMap(paths), ['a/b']);
    assert.equal(pages.at(-1).total, 2);
  }
});

test('edge budget returns exactly 400 direct edges and resumes at the next edge', async t => {
  const edges = Array.from({ length: 401 }, (_, i) => edge('link-' + i, 'target', i ? 3 : 2));
  const { index, scope } = await fixture(t, [item('hub', edges), item('target')]);
  const query = { ref: ref('hub'), direction: 'out', depth: 1 };
  const exact = neighbors(index, scope, { ...query, minWeight: 3 });
  assert.deepEqual([exact.edges.length, exact.complete, exact.next], [400, true, null]);
  const pages = collect(cursor => neighbors(index, scope, { ...query, cursor }));
  assert.deepEqual(pages.map(p => [p.edges.length, p.reason]), [[400, 'edge_limit'], [1, null]]);
  assert.deepEqual(pages.flatMap(p => p.edges.map(e => e.id)), [...exact.edges.map(e => e.id), 'link-0']);
});

test('edge budget resumes a dense selection and includes cross links even on a full first page', async t => {
  const leaves = Array.from({ length: 210 }, (_, i) => 'leaf-' + String(i).padStart(3, '0'));
  const parallel = Array.from({ length: 430 }, (_, i) => edge('edge-' + i, leaves[1]));
  const { index, scope } = await fixture(t, [
    item('hub', leaves.map(id => edge(id, id, 5))), ...leaves.map((id, i) => item(id, i ? [] : parallel))
  ]);
  const pages = collect(cursor => neighbors(index, scope, { ref: ref('hub'), depth: 1, cursor }));
  assert.ok(pages[0].edges.some(e => e.source.id === leaves[0] && e.target.id === leaves[1]));
  assert.ok(pages.some(page => page.edges.length === 400));
  assert.deepEqual(pages.flatMap(w => w.edges.map(e => e.id)).sort(),
    [...leaves, ...parallel.map(e => e.id)].sort());
  assert.equal(pages.at(-1).total, 211);
});

test('both endpoints, parent, metadata, field rights and totals respect the grant', async t => {
  const { index, scope } = await fixture(t, [
    { kind: 'category', id: 'secret' },
    item('hub', [edge('to-private', 'hidden'), edge('open', 'public')], { parent: 'hidden' }),
    item('public'), item('hidden', [edge('secret-link', 'hub')], { category: 'secret' }),
    item('staff', [edge('unlisted', 'hub')], { audience: 'staff' }),
    item('other', [edge('unauthorized', 'hub')])
  ]);
  const limited = { ...scope, allowedCategories: ['items'], allowedFields: ['relations', 'parent'],
    audiences: ['public'], allowedDocuments: { shop: ['hub', 'public', 'hidden', 'staff'] } };
  const query = { ref: ref('hub'), includeContainment: true };
  const w = neighbors(index, limited, query);
  assert.deepEqual(w.nodes, [{ ref: ref('hub'), parent: null }, { ref: ref('public'), parent: null }]);
  assert.deepEqual(w.edges, [{ family: 'relation', id: 'open', source: ref('hub'), target: ref('public'), weight: 3 }]);
  assert.equal(w.total, 2);
  const none = neighbors(index, { ...limited, allowedFields: [] }, query);
  assert.deepEqual([none.edges, none.nodes, none.total], [[], [{ ref: ref('hub') }], 1]);
  assert.deepEqual(impact(index, { ...scope, allowedFields: ['name'] }, ref('hub')).edges, []);
  assert.equal(neighbors(index, scope, query).edges.find(e => e.id === 'open').type, 'uses');
  for (const id of ['absent', 'hidden', 'staff', 'other']) {
    assert.throws(() => neighbors(index, limited, { ref: ref(id) }), /NOT_FOUND/);
  }
});

test('denied incoming rows cannot change visit counts, totals or continuation', async t => {
  const { index, scope, publish } = await fixture(t, [item('hub'), item('one', [edge('only', 'hub')])]);
  const profile = { ...scope, audiences: ['public'] };
  const query = { ref: ref('hub'), direction: 'in' };
  const read = () => {
    const { revision, ...window } = neighbors(index, profile, query);
    return window;
  };
  const before = read();
  const rows = Array.from({ length: 600 }, (_, i) => edge('denied-' + i, 'hub', 5));
  await publish(...Array.from({ length: 7 }, (_, i) => item('internal-' + i, rows, { audience: 'staff' })));
  assert.deepEqual(read(), before);
  assert.equal(before.total, 2);
});

test('reverse reference uses exclude containment, shortcuts and hidden attributes', async t => {
  const { index, scope } = await fixture(t, [
    item('hub'), item('child', [], { parent: 'hub' }), item('field', [], { attributes: { owner: ref('hub') } }),
    item('dep', [edge('needs', 'field', 1)]),
    { kind: 'sheet', id: 'sheet-a', links: [{ id: 'jump', to: ref('sheet-b') }] },
    { kind: 'sheet', id: 'sheet-b' }
  ]);
  assert.deepEqual(paths(impact(index, scope, ref('hub'))), ['hub/field', 'hub/field/dep']);
  assert.deepEqual(paths(impact(index, { ...scope, allowedFields: ['owner'] }, ref('hub'))), ['hub/field']);
  assert.deepEqual(paths(impact(index, { ...scope, allowedFields: ['relations', 'parent'] }, ref('hub'))), []);
  assert.deepEqual(paths(impact(index, scope, ref('sheet-b'))), []);
  const q = { ref: ref('hub') };
  assert.deepEqual(ids(neighbors(index, scope, q)), ['hub']);
  const family = neighbors(index, scope, { ...q, includeContainment: true });
  assert.deepEqual(family.edges, [{ family: 'containment', source: ref('child'), target: ref('hub'), id: 'child' }]);
  const navigation = { ref: ref('sheet-b'), includeNavigation: true };
  assert.deepEqual(ids(neighbors(index, scope, navigation)), ['sheet-b', 'sheet-a']);
  assert.deepEqual(ids(neighbors(index, { ...scope, allowedFields: ['name'] }, navigation)), ['sheet-b']);
  assert.deepEqual(ids(neighbors(index, { ...scope, allowedFields: ['links'] }, navigation)), ['sheet-b', 'sheet-a']);
});

test('opaque cursors expire on scope, query, revision and cache changes', async t => {
  const { index, scope, publish } = await fixture(t, [
    item('a', Array.from({ length: 401 }, (_, i) => edge('link-' + i, 'b'))), item('b')
  ]);
  const q = { ref: ref('a'), direction: 'out' };
  const { next: cursor } = neighbors(index, scope, q);
  assert.ok(cursor);
  const resume = (rights, changes) => neighbors(index, { ...scope, ...rights }, { ...q, cursor, ...changes });
  for (const rights of [{ principal: 'guest' }, { allowedCategories: [] }, { allowedFields: [] },
    { allowedDocuments: { shop: ['a'] } }, { audiences: ['staff'] }, { epoch: 2 }, { operations: [] }]) {
    assert.throws(() => resume(rights), /CURSOR_EXPIRED/);
  }
  assert.throws(() => resume({}, { minWeight: 2 }), /CURSOR_EXPIRED/);
  assert.throws(() => impact(index, scope, q.ref, cursor), /CURSOR_EXPIRED/);
  assert.equal(resume().edges.length, 1);
  assert.throws(() => resume(), /CURSOR_EXPIRED/);
  const before = neighbors(index, scope, q);
  assert.ok(before.next);
  await publish(item('b', [], { name: 'Changed' }));
  assert.notEqual(index.revision, before.revision);
  assert.throws(() => resume({}, { cursor: before.next }), /CURSOR_EXPIRED/);
  const recent = neighbors(index, scope, q);
  payloads.invalidate();
  assert.throws(() => resume({}, { cursor: recent.next }), /CURSOR_EXPIRED/);
  index.guard(() => false);
  assert.throws(() => neighbors(index, scope, q), /INDEX_PENDING/);
});

test('rejects malformed and foreign graph queries', async t => {
  const { scope, index } = await fixture(t, [item('a')]);
  const q = { ref: ref('a') };
  for (const invalid of [{ ref: 'a' }, { ref: { ...q.ref, name: 'a' } }, { depth: 0 }, { depth: 4 },
    { minWeight: 0 }, { minWeight: 6 }, { direction: 'sideways' }, { includeContainment: 1 }, { scope }, { cursor: {} }]) {
    assert.throws(() => neighbors(index, scope, { ...q, ...invalid }), /INVALID_QUERY/);
  }
  const foreign = { project: 'other', id: 'a' };
  assert.throws(() => neighbors(index, scope, { ref: foreign }), /ACCESS_DENIED/);
  assert.throws(() => impact(index, scope, foreign), /ACCESS_DENIED/);
  assert.throws(() => impact(index, scope, q.ref, []), /INVALID_QUERY/);
});

test('impact advances when an entire visit budget is consumed by non-domain uses', async t => {
  const children = Array.from({ length: 4002 }, (_, i) => item('row-' + i, [], { parent: 'hub' }));
  const { index, scope } = await fixture(t, [
    item('hub'), ...children, item('z-last', [], { attributes: { owner: ref('hub') } })
  ]);
  const first = impact(index, scope, ref('hub'));
  assert.equal(first.visits, 4000);
  assert.equal(first.reason, 'visit_limit');
  assert.ok(!first.complete && first.next);
  assert.deepEqual(first.edges, []);
  const second = impact(index, scope, ref('hub'), first.next);
  assert.deepEqual(paths(second), ['hub/z-last']);
  assert.equal(second.complete, true);
  assert.equal(second.total, 2);
});

test('wide UTF-8 summaries split on the transport budget without dropping the pending edge', async t => {
  const name = '界'.repeat(29500);
  const { index, scope } = await fixture(t, [
    item('hub', [edge('ax', 'x'), edge('ay', 'y'), edge('az', 'z')]),
    ...['x', 'y', 'z'].map(id => item(id, [], { name }))
  ]);
  const pages = collect(cursor => neighbors(index, scope, { ref: ref('hub'), cursor }));
  assert.equal(pages[0].reason, 'byte_limit');
  assert.deepEqual(pages.flatMap(paths), ['hub/x', 'hub/y', 'hub/z']);
  assert.equal(pages.at(-1).total, 4);
});

test('unmounted shortcuts advance past a visit cutoff without resolving foreign IDs locally', async t => {
  const { index, scope } = await fixture(t, [
    { kind: 'sheet', id: 'source' }, { kind: 'sheet', id: 'dest' }, { kind: 'sheet', id: 'x' }
  ], doc => doc.id !== 'source' ? formatDoc(doc)
    : '---\nlore: 2\nkind: sheet\nid: source\nname: Sheet\nlinks: [' +
      '{to: {project: r, id: x}},'.repeat(4001) + '{to: {project: shop, id: dest}}]\n---\n');
  const q = { ref: ref('source'), includeNavigation: true, direction: 'out', depth: 1 };
  const first = neighbors(index, scope, q);
  assert.equal(first.reason, 'visit_limit');
  assert.ok(first.next);
  assert.deepEqual(ids(first), ['source']);
  const second = neighbors(index, scope, { ...q, cursor: first.next });
  assert.deepEqual(ids(second), ['source', 'dest']);
  assert.equal(second.complete, true);
});

test('a hidden relation endpoint cannot reveal a use of its type or attached attributes', async t => {
  const { index, scope } = await fixture(t, [
    { kind: 'relation', id: 'dependency', attributes: [{ key: 'context', name: 'Context', type: 'reference' }] },
    item('a', [{ ...edge('hidden', 'b'), type: 'dependency', attributes: { context: ref('c') } }]),
    item('b', [], { audience: 'staff' }), item('c')
  ]);
  for (const target of ['dependency', 'c']) {
    assert.deepEqual(paths(impact(index, scope, ref(target))), [target + '/a']);
    for (const allowedFields of ['*', ['relations', 'context']]) {
      const limited = { ...scope, audiences: ['public'], allowedFields };
      const w = impact(index, limited, ref(target));
      assert.deepEqual(paths(w), []);
      assert.equal(w.visits, 0);
    }
  }
});

test('a text map cannot expose a denied relation through reverse usage', async t => {
  const fields = { category: 'named', attributes: { labels: ref('hub') } };
  const { index, scope, publish } = await fixture(t, [
    { kind: 'category', id: 'named', attributes: [
      { key: 'labels', name: 'Labels', type: 'map', values: 'text' }
    ] },
    item('hub'), item('a', [], fields)
  ]);
  const read = () => {
    const { revision, ...window } = impact(index, { ...scope, allowedFields: ['labels'] }, ref('hub'));
    return window;
  };
  const before = read();
  assert.equal(before.total, 1);
  assert.equal(before.visits, 0);
  await publish(item('a', [edge('denied', 'hub')], fields));
  assert.deepEqual(read(), before);
  assert.deepEqual(impact(index, scope, ref('hub')).edges.map(e => e.family), ['relation']);
});

test('typed origins distinguish nested values from lookalikes on entities and relation attributes', async t => {
  const labels = { key: 'labels', name: 'Labels', type: 'map', values: 'text' };
  const nested = { key: 'actual', name: 'Actual', type: 'list', items: 'record' };
  const typed = { actual: [{ targets: { first: ref('hub') } }] };
  const { index, scope } = await fixture(t, [
    { kind: 'type', id: 'record', attributes: [
      { key: 'targets', name: 'Targets', type: 'map', values: 'reference' }
    ] },
    { kind: 'category', id: 'named', attributes: [nested] },
    { kind: 'category', id: 'child', parent: 'named' },
    { kind: 'relation', id: 'contains', attributes: [labels, nested] },
    item('hub'), item('dest'),
    item('a', [{ ...edge('points', 'dest'), type: 'contains', attributes: { labels: ref('hub'), ...typed } }]),
    item('b', [], { category: 'child', attributes: typed })
  ]);
  const read = allowedFields => impact(index, { ...scope, allowedFields }, ref('hub'));
  const hidden = read(['relations', 'labels']);
  assert.deepEqual([paths(hidden), hidden.edges, hidden.visits, hidden.total], [[], [], 0, 1]);
  assert.deepEqual(paths(read(['actual'])), ['hub/b']);
  const visible = read(['actual', 'relations']);
  assert.deepEqual(paths(visible), ['hub/a', 'hub/b']);
  assert.equal(visible.total, 3);
});

test('a visible plain metadata reference cannot authorize a hidden field-specific usage', async t => {
  const doc = { kind: 'sheet', id: 'saved', shown: ref('items') };
  const { index, scope, publish } = await fixture(t, [doc]);
  const read = () => {
    const { revision, ...window } = impact(index, { ...scope, allowedFields: ['shown', 'owner'] }, ref('items'));
    return window;
  };
  const before = read();
  assert.deepEqual(paths(before), ['items/saved']);
  assert.equal(before.edges.length, 1);
  assert.equal(before.visits, 1);
  await publish({ ...doc, secret: { category: 'items', field: 'owner' } });
  assert.deepEqual(read(), before);
  const reverse = impact(index, { ...scope, allowedFields: ['secret', 'owner'] }, ref('items'));
  assert.deepEqual(reverse.edges.map(edge => edge.field), ['owner']);
  assert.equal(reverse.visits, 1);
});

test('document-level category and field metadata contribute permitted impact paths', async t => {
  const { index, scope } = await fixture(t, [
    { kind: 'sheet', id: 'saved', category: 'items', field: 'owner' }
  ]);
  for (const allowedFields of ['*', ['category', 'field', 'owner']]) {
    const w = impact(index, { ...scope, allowedFields }, ref('items'));
    assert.deepEqual(paths(w), ['items/saved']);
    assert.deepEqual(w.edges.map(edge => edge.field), ['owner']);
    assert.equal(w.total, 2);
    assert.ok(w.complete && !w.next);
  }
  for (const allowedFields of [['category', 'field'], ['owner'], ['field', 'owner'], ['category', 'owner']]) {
    const w = impact(index, { ...scope, allowedFields }, ref('items'));
    assert.deepEqual([w.visits, w.edges, w.total], [0, [], 1]);
  }
});
