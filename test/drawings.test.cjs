const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { formatDoc, pathFor, parseDoc } = require('../core/v2/document.cjs');
const { openSession } = require('../core/session.cjs');
const { bases } = require('../core/v2/drawing.cjs');

const ref = id => ({ project: 'world', id });
const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const at = (id, record, x = 0) => ({ id, type: 'place', at: [x, 0], ref: ref(record) });
const drawing = (id, data, shapes = []) => doc('sheet', id, { view: { mode: 'drawing' }, drawing: { unit: 'm', ...data, shapes } });
const put = d => ({ op: 'put', doc: d });

async function fixture(t, docs, rights) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-drawings-')), root = path.join(base, 'world');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  const opened = [];
  t.after(async () => {
    await Promise.all(opened.map(session => session.close()));
    if (previous === undefined) delete process.env.LORE_STATE_DIR; else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  for (const d of [doc('project', 'world', {}), doc('category', 'places', {}), doc('category', 'secrets', {}), ...docs]) {
    const file = path.join(root, pathFor(d));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(d));
  }
  async function open(rights) {
    const session = await openSession(root, { principal: 'human', roots: { world: root }, operations: ['read', 'preview', 'commit'], epoch: 1,
      allowedCategories: '*', allowedFields: '*', audiences: '*', ...rights });
    opened.push(session);
    await session.ready();
    return session;
  }
  return { root, open, session: await open(rights) };
}
const place = (id, data) => doc('entity', id, { category: 'places', ...data });

test('a drawing keeps its shapes line by line and its article apart', () => {
  const source = drawing('sword', { unit: 'cm', of: ref('blade'), grid: { step: 0.5, snap: true }, sheets: [{ id: 'front', name: 'Front', kind: 'view' }] }, [
    { id: 'a', type: 'line', sheet: 'front', points: [[0, 0, 0.25], [95.5, 0]], look: 'edge', note: 'kept' },
    { id: 'b', type: 'dimension', sheet: 'front', from: [0, 0], to: [95.5, 0], field: { ref: ref('blade'), path: ['length'] } }]);
  source.body = '```lore-drawing\nThis is an example in the article.\n```\n';
  const bytes = formatDoc(source), text = bytes.toString();
  assert.deepEqual(parseDoc('sheets/sword.md', bytes), source);
  assert.equal(text.split('\n').filter(row => row.startsWith('{"id":')).length, 2);
  assert.ok(!text.split('```lore-drawing')[0].includes('dimension'), 'the header holds settings only');
  // Saved on another system or without a last line break.
  const plain = formatDoc({ ...source, body: '' }).toString();
  assert.equal(parseDoc('sheets/sword.md', Buffer.from(plain.replaceAll('\n', '\r\n'))).drawing.shapes.length, 2);
  assert.equal(parseDoc('sheets/sword.md', Buffer.from(plain.trimEnd())).drawing.shapes.length, 2);
  // Written by hand without any shapes yet.
  assert.equal(parseDoc('sheets/new.md', Buffer.from('---\nlore: 2\nkind: sheet\nid: new\ndrawing:\n  unit: m\n---\nText')).body, 'Text');
  // Far more shapes than a header could hold.
  const many = drawing('mall', {}, Array.from({ length: 5000 }, (_, i) => ({ id: 's' + i, type: 'item', at: [i / 4, 3], size: [1.2, 0.6] })));
  assert.equal(parseDoc('sheets/mall.md', formatDoc(many)).drawing.shapes.length, 5000);
  assert.throws(() => formatDoc(drawing('mall', {}, [...many.drawing.shapes, { id: 'more', type: 'text', at: [0, 0], text: '' }])), { code: 'INVALID_DRAWING' });
});

test('a broken drawing is refused with the shape that is wrong', () => {
  const plan = { sheets: [{ id: 'f1', kind: 'plan' }] };
  const wrong = [
    [{ type: 'place', at: [0, 0] }, 'ID'], [{ id: 'x', type: 'cloud', at: [0, 0] }, 'type'], [{ id: 'x', type: 'place', at: [0, NaN] }, 'at'],
    [{ id: 'x', type: 'place', at: [0, 1e8] }, 'at'], [{ id: 'x', type: 'area', points: [[0, 0], [1, 1]] }, 'points'],
    [{ id: 'x', type: 'line', points: [[0, 0], [1, 1, 1, 1]] }, 'points'], [{ id: 'x', type: 'item', at: [0, 0], size: [1, 0] }, 'size'],
    [{ id: 'x', type: 'text', at: [0, 0] }, 'text'], [{ id: 'x', type: 'place', at: [0, 0], sheet: 'f2' }, 'sheet'],
    [{ id: 'x', type: 'place', at: [0, 0], ref: 'port' }, 'record'], [{ id: 'x', type: 'line', points: [[0, 0], [1, 1]], link: { from: ref('a') } }, 'relation'],
    [{ id: 'x', type: 'lift', at: [0, 0], to: { sheet: 'f2' } }, 'sheet'], [{ id: 'x', type: 'route', points: [[0, 0], [1, 1]], sheets: ['f1'] }, 'step'],
    [{ id: 'x', type: 'dimension', from: [0, 0], to: [1, 1], field: { ref: ref('a'), path: [] } }, 'field'], [{ id: 'x', type: 'place', at: [0, 0], count: 0 }, 'count'],
    [{ id: 'x', type: 'place', at: [0, 0], high: -1 }, 'high'], [{ id: 'x', type: 'place', at: [0, 0], turn: 'left' }, 'turn'], [{ id: 'x', type: 'place', at: [0, 0], look: 4 }, 'look']
  ];
  const good = { id: 'good', type: 'place', sheet: 'f1', at: [0, 0] };
  for (const [shape, word] of wrong) {
    assert.throws(() => formatDoc(drawing('d', plan, [good, shape])), error => error.code === 'INVALID_DRAWING' && /Shape 2/.test(error.message) && error.message.includes(word), JSON.stringify(shape));
  }
  assert.throws(() => formatDoc(drawing('d', plan, [good, good])), { code: 'INVALID_DRAWING' });
  for (const bad of [{ unit: 'mile' }, { of: 'port' }, { grid: { step: 0 } }, { sheets: [{ id: 'a', kind: 'roof' }] }, { sheets: [{ id: 'a', kind: 'plan' }, { id: 'a', kind: 'plan' }] },
    { sheets: [{ id: 'a', kind: 'plan', height: 0 }] }, { sheets: [{ id: 'a', kind: 'section', line: [[0, 0]] }] }, { sheets: [{ id: 'a', kind: 'plan', base: { asset: 'x', at: [0, 0], width: 1 } }] }]) {
    assert.throws(() => formatDoc(drawing('d', bad)), { code: 'INVALID_DRAWING' }, JSON.stringify(bad));
  }
  // Half a relation, no shape at all, and lists longer than anyone draws.
  const line = link => ({ id: 'x', type: 'line', points: [[0, 0], [1, 1]], link });
  for (const link of ['road', { from: ref('a'), to: 'b', edge: 'e' }, { from: 'a', to: ref('b'), edge: 'e' }, { from: ref('a'), to: ref('b') }]) {
    assert.throws(() => formatDoc(drawing('d', plan, [good, line(link)])), /Shape 2.*relation/, JSON.stringify(link));
  }
  for (const shape of [null, 'port', [1]]) assert.throws(() => formatDoc(drawing('d', plan, [good, shape])), /Shape 2.*expected a shape/);
  const floors = length => ({ sheets: Array.from({ length }, (_, i) => ({ id: 'f' + i, kind: 'plan' })) });
  assert.throws(() => formatDoc(drawing('d', floors(61))), /60 sheets/);
  assert.throws(() => formatDoc(drawing('d', { sheets: 'f1' })), /60 sheets/);
  // The last allowed value of each limit is still allowed.
  const edge = [{ ...good, at: [1e7, -1e7], count: 1 }, { ...good, id: 'many', count: 1000 }, { ...line({ from: ref('a'), to: ref('b'), edge: 'e' }), id: 'road' }];
  assert.deepEqual(parseDoc('sheets/d.md', formatDoc(drawing('d', plan, edge))).drawing.shapes, edge);
  assert.equal(parseDoc('sheets/d.md', formatDoc(drawing('d', floors(60)))).drawing.sheets.length, 60);
  const text = formatDoc(drawing('d', plan, [good])).toString();
  assert.throws(() => parseDoc('sheets/d.md', Buffer.from(text.replace('"at":[0,0]', '"at":[0,0'))), /Shape 1/);
  assert.throws(() => parseDoc('sheets/d.md', Buffer.from(text.slice(0, text.lastIndexOf('```')))), { code: 'INVALID_DRAWING' });
  assert.throws(() => parseDoc('sheets/d.md', Buffer.from(text.replace('"at":[0,0]', '"at":[0,0],"__proto__":{"a":1}'))), { code: 'UNSAFE_KEY' });
});

test('a record finds its drawing, the one it is marked on and the way to the world', async t => {
  const { session } = await fixture(t, [
    place('port'), place('tavern'), place('cellar', { parent: 'tavern' }), place('lost'), place('ring'),
    drawing('earth', {}, [at('p', 'port')]), drawing('port-map', { of: ref('port') }, [at('t', 'tavern')]), drawing('tavern-plan', { of: ref('tavern') }),
    drawing('ring-map', { of: ref('ring') }, [at('self', 'ring')])
  ]);
  const ask = async id => { const { drawing, focus, own, path } = await session.query({ type: 'drawings', ...id && { ref: ref(id) } }); return [drawing?.id, focus?.id, own?.id, path.map(item => item.ref.id).join('/')]; };
  assert.deepEqual(await ask(), ['earth', undefined, undefined, 'earth']);
  assert.deepEqual(await ask('port'), ['port-map', undefined, 'port-map', 'earth/port-map']);
  assert.deepEqual(await ask('tavern'), ['tavern-plan', undefined, 'tavern-plan', 'earth/port-map/tavern-plan']);
  // Part of the tavern, so its plan is the closest picture of it.
  assert.deepEqual(await ask('cellar'), ['tavern-plan', undefined, undefined, 'earth/port-map/tavern-plan']);
  assert.deepEqual(await ask('port-map'), ['port-map', undefined, undefined, 'earth/port-map']);
  assert.deepEqual(await ask('lost'), [undefined, undefined, undefined, '']);
  // A drawing that shows its own record does not run in circles.
  assert.deepEqual(await ask('ring'), ['ring-map', undefined, 'ring-map', 'earth/ring-map']);
  const { items } = await session.query({ type: 'sheetPage', mode: 'containing', ref: ref('tavern') });
  assert.deepEqual(items.map(item => [item.ref.id, item.placements, item.of]), [['port-map', ['t'], undefined], ['tavern-plan', [], true]]);
});

test('a mark without its own drawing leads to the place on the map', async t => {
  const { session } = await fixture(t, [place('port'), place('pier', { parent: 'port' }), drawing('earth', {}, [at('p', 'port')])]);
  const result = await session.query({ type: 'drawings', ref: ref('pier') });
  assert.deepEqual([result.drawing.id, result.focus.id, result.own], ['earth', 'port', undefined]);
});

test('a reader never learns of a hidden record from a drawing', async t => {
  const link = { from: ref('port'), to: ref('vault'), edge: 'way' };
  const { open } = await fixture(t, [place('port'), doc('entity', 'vault', { category: 'secrets' }),
    drawing('earth', {}, [at('p', 'port'), at('v', 'vault'), { id: 'way', type: 'line', points: [[0, 0], [1, 1]], link },
      { id: 'deep', type: 'dimension', from: [0, 0], to: [1, 0], field: { ref: ref('vault'), path: ['depth'] } }]),
    drawing('vault-plan', { of: ref('vault') })]);
  const guest = await open({ principal: 'guest', allowedCategories: ['places'], operations: ['read'] });
  // A sheet without a category is out of reach of such a reader as a whole.
  await assert.rejects(guest.query({ type: 'sheet', ref: ref('earth') }), { code: 'NOT_FOUND' });
  assert.deepEqual((await guest.query({ type: 'drawings', ref: ref('port') })).items, []);
  assert.ok(!JSON.stringify(await guest.query({ type: 'drawings' })).includes('vault'));
});

test('records, relations and pictures of a drawing cannot be pulled from under it', async t => {
  const { session, root } = await fixture(t, [place('port'), doc('relation', 'road', {}), drawing('earth', { relation: 'road', category: 'places' }, [at('p', 'port')])]);
  const blocked = async op => (await session.preview([op], await session.ready())).blocking.map(issue => issue.code);
  assert.deepEqual(await blocked({ op: 'remove', id: 'port' }), ['REFERENCED']);
  assert.deepEqual(await blocked({ op: 'remove', id: 'road' }), ['REFERENCED']);
  const old = parseDoc('sheets/earth.md', fs.readFileSync(path.join(root, 'sheets/earth.md')));
  const { ref: _, ...free } = old.drawing.shapes[0];
  const both = await session.preview([put({ ...old, drawing: { ...old.drawing, shapes: [free] } }), { op: 'remove', id: 'port' }], await session.ready());
  assert.deepEqual(both.blocking, []);
  await session.commit(both.reviewId);
  assert.deepEqual((await session.query({ type: 'sheet', ref: ref('earth') })).sheet.drawing.shapes, [free]);
});

test('a copy has shapes of its own', async t => {
  const { session } = await fixture(t, [place('port'), drawing('earth', {}, [at('p', 'port'), at('q', 'port', 4)])]);
  const { doc: copy } = await session.query({ type: 'sheetDuplicate', ref: ref('earth') });
  assert.equal(new Set(['p', 'q', ...copy.drawing.shapes.map(shape => shape.id)]).size, 4);
  assert.deepEqual(copy.drawing.shapes.map(shape => shape.at), [[0, 0], [4, 0]]);
  formatDoc(copy);
});

test('a component keeps its sides, its copies and pictures, and is never the world', async t => {
  const sofa = drawing('aaa-sofa', { component: true, unit: 'cm', sheets: [{ id: 'top', kind: 'view', side: 'top' }, { id: 'front', kind: 'view', side: 'front' }] },
    [{ id: 'seat', type: 'area', sheet: 'top', points: [[0, 0], [200, 0], [200, 90]] }]);
  const plan = drawing('room', {}, [{ id: 'i', type: 'item', at: [1, 1], size: [2, .9], part: 'aaa-sofa', flip: true, stretch: true },
    { id: 'p', type: 'picture', at: [0, 0], size: [3, 2], asset: { collection: 'photos', id: 'map' }, opacity: .5 }]);
  const again = parseDoc('sheets/room.md', Buffer.from(formatDoc(plan)));
  assert.deepEqual(again.drawing.shapes, plan.drawing.shapes);
  assert.deepEqual(bases(plan.drawing), [{ collection: 'photos', id: 'map' }]);
  const { session } = await fixture(t, [sofa, drawing('room', {}, [plan.drawing.shapes[0]])]);
  const found = await session.query({ type: 'drawings' });
  assert.equal(found.drawing.id, 'room');
  assert.deepEqual(found.items.map(item => [item.ref.id, item.component]), [['aaa-sofa', true], ['room', undefined]]);
  const listed = await session.query({ type: 'sheetPage', mode: 'directory' });
  assert.deepEqual(listed.items.map(item => [item.ref.id, item.component]), [['aaa-sofa', true], ['room', undefined]]);
});

test('a broken component or picture is refused with the line it stands on', () => {
  const bad = (shape, data = {}) => assert.throws(() => formatDoc(drawing('x', data, [shape])), /INVALID_DRAWING|expected/i);
  const item = { id: 'i', type: 'item', at: [0, 0], size: [1, 1] };
  bad({ ...item, part: 'Not a key' });
  bad({ ...item, flip: 'yes' });
  bad({ id: 'a', type: 'area', points: [[0, 0], [1, 0], [1, 1]], part: 'sofa' });
  bad({ id: 'p', type: 'picture', at: [0, 0], size: [1, 1] });
  bad({ id: 'p', type: 'picture', at: [0, 0], size: [1, 0], asset: { collection: 'a', id: 'b' } });
  bad({ id: 'p', type: 'picture', at: [0, 0], size: [1, 1], asset: { collection: 'a', id: 'b' }, opacity: 2 });
  bad(item, { component: 'yes' });
  bad(item, { sheets: [{ id: 'top', kind: 'view', side: 'inside' }] });
});
