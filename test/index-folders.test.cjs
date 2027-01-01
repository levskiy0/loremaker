const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathFor, formatDoc, parseDoc } = require('../core/v2/document.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { page, folders } = require('../core/query/page.cjs');
const { definitions } = require('../core/query/definitions.cjs');
const { members } = require('../core/query/cohort.cjs');
const { sheetReads } = require('../core/workspace/sheets.cjs');
const { directory } = require('../core/query/places.cjs');

const ids = result => result.items.map(item => item.ref.id);
const place = (id, folder, fields) => ({ kind: 'entity', id, category: 'places', folder, ...fields });
const project = list => ({ kind: 'project', id: 'sea', folders: list });
const docs = [
  project([
    { id: 'world', name: 'World', kind: 'categories' },
    { id: 'lir', name: 'Lir island', kind: 'records', of: 'places' },
    { id: 'port', name: 'Port', kind: 'records', of: 'places', parent: 'lir' },
    { id: 'empty', name: 'Later', kind: 'records', of: 'places' },
    { id: 'act', name: 'Act one', kind: 'pages' }
  ]),
  { kind: 'category', id: 'places', folder: 'world' },
  { kind: 'category', id: 'harbours', parent: 'places' },
  { kind: 'category', id: 'people', folder: 'lir' },
  place('gate', 'port', { order: 1 }), place('pier', 'port', { order: 2, category: 'harbours' }),
  place('tower', 'lir', { order: 3 }), place('open-sea', undefined, { order: 4 }),
  place('lost', 'no-such-folder', { order: 5 }),
  place('sailor', 'lir', { category: 'people', order: 6 }),
  place('cellar', 'port', { parent: 'tower', order: 7 })
];

async function fixture(t, list = docs) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-folders-'));
  const root = path.join(base, 'root'), dir = path.join(base, 'index');
  let index;
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  t.after(() => {
    index?.close();
    if (previous === undefined) delete process.env.LORE_STATE_DIR; else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  async function publish(...changes) {
    for (const item of changes) {
      const doc = JSON.parse(JSON.stringify({ lore: 2, name: item.id, body: '', ...item }));
      const file = path.join(root, pathFor(doc));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, formatDoc(doc));
    }
    index?.close();
    const result = await buildIndex(root, dir);
    assert.equal(result.complete, true, JSON.stringify(result.diagnostics));
    return index = openIndex(dir);
  }
  const scope = { principal: 'reader', roots: { sea: root }, allowedCategories: '*', allowedFields: '*',
    audiences: '*', operations: ['read'], epoch: 1 };
  return { scope, publish, index: await publish(...list) };
}
const top = (index, scope, fields) => page(index, scope, { parent: null, ordered: true, children: true, ...fields });

test('a folder holds records of its category and of the categories below it', async t => {
  const { index, scope } = await fixture(t);
  assert.deepEqual(ids(top(index, scope, { folder: 'port' })), ['gate', 'pier']);
  assert.deepEqual(ids(top(index, scope, { folder: 'lir' })), ['tower']);
  assert.deepEqual(top(index, scope, { folder: 'port' }).items.map(item => item.folder), ['port', 'port']);
});

test('a category lists only what lies in none of its folders', async t => {
  const { index, scope } = await fixture(t);
  // A lost folder and a folder of another category do not swallow a record.
  assert.deepEqual(ids(top(index, scope, { category: 'places', folder: null })), ['open-sea', 'lost']);
  assert.deepEqual(ids(top(index, scope, { category: 'harbours', folder: null })), []);
  assert.deepEqual(ids(top(index, scope, { category: 'people', folder: null })), ['sailor']);
  assert.equal(top(index, scope, { category: 'places', folder: null }).total, 2);
  // Without the question about folders the whole category answers, as before.
  assert.deepEqual(ids(top(index, scope, { category: 'places' })), ['gate', 'tower', 'open-sea', 'lost']);
});

test('paging inside a folder neither repeats nor skips a record', async t => {
  const { index, scope } = await fixture(t, [...docs, ...Array.from({ length: 25 }, (_, i) => place('hut-' + i, 'port', { order: 20 + i }))]);
  const seen = [];
  let cursor;
  do {
    const next = top(index, scope, { folder: 'port', limit: 4, cursor });
    seen.push(...ids(next)); cursor = next.next;
    assert.equal(next.total, 27);
  } while (cursor);
  assert.equal(new Set(seen).size, 27);
  assert.deepEqual(seen.slice(0, 3), ['gate', 'pier', 'hut-0']);
  assert.deepEqual(ids(top(index, scope, { folder: 'port', seek: 'hut-23' })), ['hut-23', 'hut-24']);
  assert.deepEqual(ids(top(index, scope, { folder: 'port', seek: 'tower' })), []);
});

test('the folder list keeps empty folders, their order and their counts', async t => {
  const { index, scope: reader } = await fixture(t);
  const scope = { ...reader, operations: ['read', 'preview', 'commit'] };
  const result = folders(index, scope);
  assert.deepEqual(result.folders, [
    { id: 'world', name: 'World', kind: 'categories', total: 0 },
    { id: 'lir', name: 'Lir island', kind: 'records', of: 'places', total: 1 },
    { id: 'port', name: 'Port', kind: 'records', of: 'places', parent: 'lir', total: 2 },
    { id: 'empty', name: 'Later', kind: 'records', of: 'places', total: 0 },
    { id: 'act', name: 'Act one', kind: 'pages', total: 0 }
  ]);
  assert.equal(result.items.find(item => item.category === 'places').total, 4);
  const shelf = Object.fromEntries(definitions(index, scope, { kind: 'category' }).items.map(item => [item.ref.id, item.folder]));
  // A category cannot stand in a folder that holds records.
  assert.deepEqual(shelf, { places: 'world', harbours: undefined, people: undefined });
});

test('a circular or foreign parent never hides a folder', () => {
  const known = directory({ folders: [
    { id: 'a', name: 'A', kind: 'pages', parent: 'b' }, { id: 'b', name: 'B', kind: 'pages', parent: 'a' },
    { id: 'c', name: 'C', kind: 'categories', parent: 'b' }, { id: 'd', name: 'D', kind: 'pages', parent: 'gone' },
    { id: 'e', name: 'E', kind: 'pages', parent: 'd' }, { id: 'a', name: 'Twice', kind: 'pages' }, null, { id: 'x' }
  ] });
  assert.deepEqual([...known.keys()], ['a', 'b', 'c', 'd', 'e']);
  for (const item of known.values()) {
    let steps = 0;
    for (let up = item.parent; up; up = known.get(up).parent) assert.ok(++steps < 6);
  }
  assert.equal(known.get('a').name, 'A');
  assert.equal(known.get('c').parent, undefined);
  assert.equal(known.get('d').parent, undefined);
  assert.equal(known.get('e').parent, 'd');
});

test('a reader with fewer categories sees only folders that hold something for them', async t => {
  const { index, scope } = await fixture(t);
  const some = folders(index, { ...scope, allowedCategories: ['harbours'] });
  assert.deepEqual(some.folders.map(item => [item.id, item.total]), [['lir', 0], ['port', 1]]);
  const blind = { ...scope, allowedFields: ['name', 'category', 'parent'] };
  assert.deepEqual(folders(index, blind).folders, []);
  assert.deepEqual(ids(top(index, blind, { folder: 'port' })), []);
  // What they cannot sort by folder is still listed under its category.
  assert.deepEqual(ids(top(index, blind, { category: 'places', folder: null })), ['gate', 'tower', 'open-sea', 'lost']);
  const few = { ...scope, allowedDocuments: { sea: ['gate', 'open-sea'] } };
  assert.deepEqual(ids(top(index, few, { folder: 'port' })), ['gate']);
  assert.deepEqual(ids(top(index, few, { category: 'places', folder: null })), ['open-sea']);
});

test('moving a record to another folder is one incremental edit', async t => {
  const f = await fixture(t);
  const index = await f.publish(place('gate', 'lir', { order: 1 }), place('open-sea', 'port', { order: 4 }), place('pier', undefined, { order: 2, category: 'harbours' }));
  assert.deepEqual(ids(top(index, f.scope, { folder: 'port' })), ['open-sea']);
  assert.deepEqual(ids(top(index, f.scope, { folder: 'lir' })), ['gate', 'tower']);
  assert.deepEqual(ids(top(index, f.scope, { category: 'harbours', folder: null })), ['pier']);
});

test('a project file with a broken folder list is refused before it is written', () => {
  const doc = folders => formatDoc({ lore: 2, kind: 'project', id: 'sea', name: 'Sea', body: '', folders });
  assert.doesNotThrow(() => parseDoc('project.md', Buffer.from(doc([{ id: 'a', name: 'A', kind: 'records', of: 'places' }]))));
  for (const folders of [{}, ['a'], [{ id: 'A b', name: 'A', kind: 'pages' }], [{ id: 'a', kind: 'pages' }],
    [{ id: 'a', name: 'A', kind: 'shelf' }], [{ id: 'a', name: 'A', kind: 'records' }],
    [{ id: 'a', name: 'A', kind: 'pages' }, { id: 'a', name: 'B', kind: 'pages' }]]) {
    assert.throws(() => doc(folders), { code: 'INVALID_FOLDERS' }, JSON.stringify(folders));
  }
});

test('drawings, boards and definitions each stand in folders of their own kind', async t => {
  const sheet = (id, mode, folder) => ({ kind: 'sheet', id, folder, order: 1, placements: [], links: [], view: { mode, layout: 'manual' },
    ...mode === 'drawing' && { drawing: { unit: 'm', sheets: [{ id: 'map', name: 'Map', kind: 'plan' }], shapes: [] } } });
  const { index, scope: reader } = await fixture(t, [
    project([{ id: 'towns', name: 'Towns', kind: 'drawings' }, { id: 'inns', name: 'Inns', kind: 'drawings', parent: 'towns' },
      { id: 'act', name: 'Act', kind: 'pages' }, { id: 'links', name: 'Links', kind: 'categories' }]),
    { kind: 'category', id: 'places' }, { kind: 'relation', id: 'road', folder: 'links' }, { kind: 'type', id: 'size', type: 'composite', folder: 'act' },
    sheet('lamp', 'drawing', 'inns'), sheet('old', 'drawing', 'act'), sheet('map', 'graph', 'towns'), sheet('plan', 'graph', 'act')
  ]);
  const scope = { ...reader, operations: ['read', 'preview', 'commit'] };
  const stands = Object.fromEntries(sheetReads.sheetPage(index, scope, { mode: 'directory' }).items.map(item => [item.ref.id, item.folder]));
  // A drawing put among boards by an earlier version stays where it was left.
  assert.deepEqual(stands, { lamp: 'inns', old: 'act', map: undefined, plan: 'act' });
  assert.equal(definitions(index, scope, { kind: 'relation' }).items[0].folder, 'links');
  assert.equal(definitions(index, scope, { kind: 'type' }).items[0].folder, undefined);
  assert.deepEqual(folders(index, scope).folders.find(item => item.id === 'inns'), { id: 'inns', name: 'Inns', kind: 'drawings', parent: 'towns', total: 0 });
});

test('a filter takes a whole folder with the folders inside it', async t => {
  const { index, scope } = await fixture(t);
  const found = (folder, who = scope) => ids(members(index, who, { filter: { op: 'in-folder', folder } }));
  assert.deepEqual(found('lir'), ['gate', 'pier', 'tower']);
  assert.deepEqual(found('port'), ['gate', 'pier']);
  assert.deepEqual(found('empty'), []);
  // A folder of categories or pages holds no records, an unknown one holds nothing.
  for (const other of ['world', 'act', 'nowhere']) assert.deepEqual(found(other), []);
  // What is not in the folder stays selectable, also beside other clauses.
  assert.deepEqual(ids(members(index, scope, { filter: { op: 'all', clauses: [{ op: 'in-folder', folder: 'lir' },
    { op: 'eq', field: 'category', value: 'harbours' }] } })), ['pier']);
  // Whoever may not read folders learns nothing from the filter.
  assert.deepEqual(found('lir', { ...scope, allowedFields: ['name', 'category', 'parent'] }), []);
});
