const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { formatDoc, pathFor, parseDoc } = require('../core/v2/document.cjs');
const { openSession } = require('../core/session.cjs');

const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const ref = (project, id) => ({ project, id });
const sword = name => doc('entity', 'sword', { category: 'items', name, audience: 'team' });
const put = d => ({ op: 'put', doc: d });
const architecture = doc('sheet', 'architecture', {
  name: 'Architecture', order: 1, view: { mode: 'graph', layout: 'manual', rules: [{ category: 'items', renderer: 'icon' }] },
  placements: [{ id: 'hero', ref: ref('shop', 'sword'), x: 10, y: 20 },
    { id: 'row', ref: ref('shop', 'sword'), parentPlacement: 'hero', renderer: 'table' }],
  links: [{ id: 'own', fromPlacement: 'hero', label: 'Self', to: ref('shop', 'architecture') }],
  body: 'Overview'
});

function fixture(t) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-sheets-'));
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  const roots = { shop: path.join(base, 'shop'), depot: path.join(base, 'depot') };
  const scope = { principal: 'human', roots, operations: ['read', 'preview', 'commit'], epoch: 1,
    allowedCategories: '*', allowedFields: '*', audiences: '*' };
  const opened = [];
  t.after(async () => {
    await Promise.all(opened.map(s => s.close()));
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  function write(project, d) {
    const file = path.join(roots[project], pathFor(d));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(d));
  }
  for (const project of ['shop', 'depot']) {
    write(project, doc('project', project, {}));
    write(project, doc('category', 'items', {}));
  }
  write('shop', sword('Sword'));
  write('depot', doc('sheet', 'storage', { name: 'Storage', placements: [{ id: 'there', ref: ref('shop', 'sword') }] }));
  async function open(project = 'shop', profile = scope) {
    const session = await openSession(roots[project], profile);
    opened.push(session);
    await session.ready();
    return session;
  }
  async function save(session, ...ops) {
    const diff = await session.preview(ops, await session.ready());
    assert.deepEqual(diff.blocking, []);
    await session.commit(diff.reviewId);
    return diff;
  }
  const read = (project, key) => parseDoc(key, fs.readFileSync(path.join(roots[project], key)));
  return { base, roots, scope, write, open, save, read };
}

test('invalid placements and link origins never publish', async t => {
  const f = fixture(t);
  const session = await f.open();
  const base = await session.ready();
  const place = (id, extra) => ({ id, ref: ref('shop', 'sword'), ...extra });
  const cases = [
    ['INVALID_PLACEMENT', { placements: [place('a'), place('a')] }],
    ['INVALID_PLACEMENT', { placements: [place('a', { parentPlacement: 'b' }), place('b', { parentPlacement: 'a' })] }],
    ['INVALID_PLACEMENT', { placements: [place('a', { x: 'left' })] }],
    ['INVALID_PLACEMENT', { placements: [place('a', { asset: { collection: 'tech' } })] }],
    ['INVALID_LINK', { links: [{ id: 'go', fromPlacement: 'gone', to: ref('shop', 'x') }] }],
    ['INVALID_LINK', { links: [{ id: 'go', to: 'storage' }] }]
  ];
  for (const [code, data] of cases) {
    const diff = await session.preview([put(doc('sheet', 'bad', data))], base);
    assert.equal(diff.blocking[0]?.code, code);
  }
});

test('round trip over linked sheets', async t => {
  const f = fixture(t);
  const session = await f.open();
  await session.attach(f.roots.depot);
  await f.save(session, put(architecture));

  const { doc: copy } = await session.query({ type: 'sheetDuplicate', ref: ref('shop', 'architecture'), name: 'Data model' });
  assert.notEqual(copy.id, 'architecture');
  assert.equal(copy.name, 'Data model');
  assert.equal(copy.body, 'Overview');
  const ids = copy.placements.map(p => p.id);
  assert.equal(new Set([...ids, 'hero', 'row']).size, 4);
  assert.equal(copy.placements[1].parentPlacement, ids[0]);
  assert.equal(copy.links[0].fromPlacement, ids[0]);
  assert.notEqual(copy.links[0].id, 'own');
  assert.deepEqual(copy.links[0].to, ref('shop', copy.id));
  assert.deepEqual(copy.placements.map(p => p.ref), architecture.placements.map(p => p.ref));

  const linked = { ...architecture, links: [...architecture.links,
    { id: 'there', label: 'Data model', to: ref('shop', copy.id), focus: ref('shop', 'sword') },
    { id: 'away', label: 'Storage', to: ref('depot', 'storage'), focus: ref('shop', 'sword') }] };
  await f.save(session, put({ ...copy, order: 2, links: [{ id: 'back', to: ref('shop', 'architecture') }] }), put(linked));

  const count = async project => (await session.query({ type: 'sheetPage', mode: 'directory', ...project && { project } })).total;
  assert.equal(await count() + await count('depot'), 3);
  const directory = await session.query({ type: 'sheetPage', mode: 'directory', limit: 1 });
  assert.deepEqual(directory.items, [{ ref: ref('shop', 'architecture'), name: 'Architecture', order: 1, mode: 'graph' }]);
  const rest = await session.query({ type: 'sheetPage', mode: 'directory', limit: 1, cursor: directory.next });
  assert.deepEqual(rest.items.map(i => i.ref.id), [copy.id]);
  assert.equal(rest.next, null);

  // One deliberate hop, even though the links are cyclic.
  const hop = await session.query({ type: 'sheetFollow', sheet: ref('shop', 'architecture'), link: 'there' });
  assert.equal(hop.state, 'ready');
  assert.deepEqual(hop.sheetRef, ref('shop', copy.id));
  assert.deepEqual([hop.focus, hop.focusState], [ref('shop', 'sword'), 'ready']);
  const away = await session.query({ type: 'sheetFollow', sheet: ref('shop', 'architecture'), link: 'away' });
  assert.deepEqual([away.state, away.sheetRef, away.focusState], ['ready', ref('depot', 'storage'), 'ready']);
  const foreign = await session.query({ type: 'sheet', ref: ref('depot', 'storage') });
  assert.equal(foreign.state, 'ready');
  assert.equal(foreign.sheet.placements[0].id, 'there');

  const incoming = await session.query({ type: 'sheetPage', mode: 'incoming', ref: ref('shop', copy.id) });
  assert.deepEqual(incoming.items.map(i => [i.ref.id, i.link.id]), [['architecture', 'there']]);
  const outgoing = await session.query({ type: 'sheetPage', mode: 'outgoing', ref: ref('shop', 'architecture') });
  assert.deepEqual(outgoing.items.map(i => [i.link.id, i.target.state]),
    [['own', 'ready'], ['there', 'ready'], ['away', 'external']]);
  const containing = await session.query({ type: 'sheetPage', mode: 'containing', ref: ref('shop', 'sword') });
  assert.deepEqual(containing.items.map(i => [i.ref.id, i.placements.length]).sort(),
    [['architecture', 2], [copy.id, 2]].sort());

  // Renaming the shared entity once changes every projection.
  await f.save(session, put(sword('Excalibur')));
  const names = [];
  for (const id of ['architecture', copy.id]) {
    const { sheet } = await session.query({ type: 'sheet', ref: ref('shop', id) });
    const items = (await session.query({ type: 'page', ids: [sheet.placements[0].ref.id] })).items;
    names.push(items[0].name);
  }
  assert.deepEqual(names, ['Excalibur', 'Excalibur']);
  assert.equal((await session.query({ type: 'page' })).total, 1);
  assert.equal((await session.query({ type: 'neighbors', ref: ref('shop', 'sword') })).edges.length, 0);

  // Deleting a linked sheet needs an explicit acknowledgment and keeps entities.
  const base = await session.ready();
  const blocked = await session.preview([{ op: 'remove', id: copy.id }], base);
  assert.equal(blocked.blocking[0].code, 'REFERENCED');
  const removed = await f.save(session, { op: 'remove', id: copy.id, acknowledgeBrokenShortcuts: true });
  assert.equal(removed.counts.brokenShortcuts, 1);
  assert.equal((await session.query({ type: 'page' })).total, 1);
  const broken = await session.query({ type: 'sheetFollow', sheet: ref('shop', 'architecture'), link: 'there' });
  assert.deepEqual([broken.state, broken.reason], ['unavailable', 'missing']);

  await session.registry.detach('depot');
  const detached = await session.query({ type: 'sheetFollow', sheet: ref('shop', 'architecture'), link: 'away' });
  assert.equal(detached.state, 'unavailable');
});

test('a missing focus warns, a moved project is unavailable and a revoked grant reveals nothing', async t => {
  const f = fixture(t);
  const links = [{ id: 'focused', to: ref('shop', 'target'), focus: ref('shop', 'sword') },
    { id: 'away', to: ref('depot', 'storage') }];
  f.write('shop', doc('sheet', 'target', { placements: [] }));
  f.write('shop', doc('sheet', 'source', { links }));
  const session = await f.open();
  await session.attach(f.roots.depot);

  // Removing a focused entity is reported, not blocked, and the index stays usable.
  const diff = await f.save(session, { op: 'remove', id: 'sword' });
  assert.deepEqual(diff.review.map(i => i.code), ['BROKEN_SHORTCUT']);
  const missing = await session.query({ type: 'sheetFollow', sheet: ref('shop', 'source'), link: 'focused' });
  assert.equal(missing.state, 'ready');
  assert.equal(missing.focusState, 'unavailable');
  assert.equal(missing.focus, undefined);
  const added = await session.preview([put(doc('sheet', 'other', { links: [
    { id: 'x', to: ref('shop', 'target'), focus: ref('shop', 'never') }] }))], await session.ready());
  assert.equal(added.blocking[0].code, 'REFERENCED');

  fs.renameSync(f.roots.depot, path.join(f.base, 'moved'));
  const moved = await session.query({ type: 'sheetFollow', sheet: ref('shop', 'source'), link: 'away' });
  assert.equal(moved.state, 'unavailable');
  assert.equal(moved.sheetRef, undefined);
  await assert.rejects(session.query({ type: 'sheetFollow', sheet: ref('shop', 'source'), link: 'nope' }), { code: 'NOT_FOUND' });

  f.scope.allowedDocuments = { shop: ['shop', 'source'], depot: '*' };
  f.scope.operations = ['read'];
  f.scope.epoch++;
  const reader = await f.open();
  const denied = await reader.query({ type: 'sheetFollow', sheet: ref('shop', 'source'), link: 'focused' });
  assert.equal(denied.state, 'denied');
  assert.equal(denied.sheetRef, undefined);
  assert.equal(JSON.stringify(denied).includes('sword'), false);
  const visible = await reader.query({ type: 'sheet', ref: ref('shop', 'source') });
  assert.equal(JSON.stringify(visible.sheet).includes('target'), false);
  await assert.rejects(reader.query({ type: 'sheet', ref: ref('shop', 'target') }), { code: 'NOT_FOUND' });
  await assert.rejects(reader.query({ type: 'sheetDuplicate', ref: ref('shop', 'source') }), { code: 'ACCESS_DENIED' });
});

test('a saved cohort on a sheet is a real dependency', async t => {
  const f = fixture(t);
  f.write('shop', doc('cohort', 'blades', { filter: { op: 'tag', value: 'blade' } }));
  f.write('shop', doc('sheet', 'dynamic', { cohort: 'blades' }));
  const session = await f.open();
  const diff = await session.preview([{ op: 'remove', id: 'blades' }], await session.ready());
  assert.equal(diff.blocking[0].code, 'REFERENCED');
  assert.equal((await session.query({ type: 'sheet', ref: ref('shop', 'dynamic') })).sheet.cohort, 'blades');
});
