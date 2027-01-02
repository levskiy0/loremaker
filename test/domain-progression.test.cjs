const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { formatDoc, pathFor, parseDoc } = require('../core/v2/document.cjs');
const { openSession } = require('../core/session.cjs');
const { compileTree, availability, upgrade, walk, undo, award, newProgress } = require('../core/progression/tree.cjs');
const { compileFlow } = require('../core/scenarios/definition.cjs');
const { startRun } = require('../core/scenarios/run.cjs');
const { doc, ref, field, definitions, to, step, flow, world } = require('./domain-fixtures.cjs');

const tree = doc('entity', 'support', { category: 'tree', progression: { subjectCategory: 'person', points: 3 } });
function rank(id, data, ...needs) {
  return doc('entity', id, { category: 'rank', parent: 'support', progression: data,
    relations: needs.map(([target, level = 1, group], i) => ({ id: `n${i}`, type: 'needs', weight: 1,
      target: ref(target), attributes: { rank: level }, ...group && { group } })) });
}
const basics = rank('basics', { maxRank: 2, cost: 1 });
const nodes = [
  basics,
  rank('policy', { maxRank: 1, cost: 1 }),
  rank('refunds', { maxRank: 2, cost: 2, field: 'refunds' }, ['basics'], ['policy']),
  rank('escalate', { maxRank: 1, cost: 1 }, ['refunds', 1, 'either'], ['policy', 1, 'either'])
];
const people = [{ id: 'ann', attributes: { level: 1 } }, { id: 'bob', attributes: { level: 5 } }];
const setup = (records = [tree, ...nodes]) => world({ records, people });

test('two trainees, one tree', () => {
  const catalog = setup();
  const compiled = compileTree(ref('support'), catalog);
  const ann = { catalog, subject: ref('ann') }, bob = { catalog, subject: ref('bob') };
  let trained = newProgress(compiled, ref('ann'));
  const other = newProgress(compiled, ref('bob'));
  assert.equal(availability(compiled, trained, 'basics', ann).state, 'ready');
  const before = availability(compiled, trained, 'refunds', ann);
  assert.deepEqual(before.reasons.map(r => r.node ?? r.code), ['basics', 'policy']);
  assert.throws(() => upgrade(compiled, trained, 'refunds', 'c0', ann), { code: 'LOCKED' });
  trained = upgrade(compiled, trained, 'basics', 'c1', ann);
  // All of: one parent is not enough.
  assert.equal(availability(compiled, trained, 'refunds', ann).state, 'locked');
  assert.equal(availability(compiled, trained, 'escalate', ann).state, 'locked');
  trained = upgrade(compiled, trained, 'policy', 'c2', ann);
  // Any of: either parent is enough.
  assert.equal(availability(compiled, trained, 'escalate', ann).state, 'ready');
  const qualified = availability(compiled, trained, 'refunds', ann);
  assert.deepEqual([before.state, qualified.state, qualified.reasons[0].code], ['locked', 'locked', 'POINTS']);

  const initial = trained = award(trained, 'exam', 2);
  assert.equal(availability(compiled, trained, 'refunds', ann).state, 'ready');
  const firstAward = award(initial, 'quiz', 1);
  const repeatedAward = award(firstAward, 'quiz', 1);
  assert.deepEqual(repeatedAward, firstAward);
  trained = upgrade(compiled, trained, 'refunds', 'c3', ann);
  assert.equal(trained.points, initial.points - 2);
  assert.equal(trained.ranks.refunds, 1);
  assert.equal(availability(compiled, other, 'refunds', bob).rank, 0);
  assert.equal(other.ranks.refunds ?? 0, 0);
  assert.equal(upgrade(compiled, trained, 'refunds', 'c3', ann), trained);
  assert.throws(() => upgrade(compiled, trained, 'refunds', 'c4', ann), { code: 'INSUFFICIENT_POINTS' });
  assert.throws(() => upgrade(compiled, trained, 'policy', 'c5', ann), { code: 'MAX_RANK' });
  assert.throws(() => upgrade(compiled, trained, 'basics', 'c6', bob), { code: 'SUBJECT_MISMATCH' });
  assert.throws(() => upgrade(compiled, trained, 'basics', 'c7', { ...ann, authorized: false }), { code: 'ACCESS_DENIED' });
  assert.throws(() => award(trained, 'bad', -1), { code: 'INVALID_AWARD' });

  assert.throws(() => undo(compiled, trained, ann, 'basics'), { code: 'DEPENDENT_RANK' });
  const reverted = undo(compiled, trained, ann);
  assert.deepEqual([reverted.points, reverted.ranks.refunds], [initial.points, 0]);
  // The undone command cannot buy again.
  assert.equal(upgrade(compiled, reverted, 'refunds', 'c3', ann), reverted);
});

test('the last point is enough, and an award never leaves the numbers a computer can count', () => {
  const catalog = setup(), compiled = compileTree(ref('support'), catalog), ann = { catalog, subject: ref('ann') };
  const exact = { ...newProgress(compiled, ref('ann')), points: 1 };
  const last = availability(compiled, exact, 'basics', ann);
  assert.deepEqual([last.state, last.reasons], ['ready', []]);
  assert.deepEqual(availability(compiled, { ...exact, points: 0 }, 'basics', ann).reasons, [{ code: 'POINTS', need: 1 }]);
  const full = { ...exact, points: Number.MAX_SAFE_INTEGER };
  assert.throws(() => award(full, 'more', 1), { code: 'INVALID_AWARD' });
  assert.equal(award(full, 'none', 0).points, Number.MAX_SAFE_INTEGER);
});

test('a tree whose branches meet again and again is read once, not once for every way through it', () => {
  // Thirty floors of two skills, each asking for both below: a billion ways.
  const floors = Array.from({ length: 30 }, (_, i) => ['l', 'r'].map(side =>
    rank(side + i, { maxRank: 1, cost: 1 }, ...i ? [['l' + (i - 1)], ['r' + (i - 1)]] : []))).flat();
  assert.equal(Object.keys(compileTree(ref('support'), setup([tree, ...floors])).nodes).length, 60);
});

test('impossible trees are rejected', () => {
  const fails = (records, code) => assert.throws(() => compileTree(ref('support'), setup([tree, ...records])), code);
  fails([rank('a', { maxRank: 1, cost: 1 }, ['b']), rank('b', { maxRank: 1, cost: 1 }, ['a'])], /REQUIREMENT_CYCLE/);
  fails([basics, rank('a', { maxRank: 1, cost: 1 }, ['basics', 3])], /IMPOSSIBLE_REQUIREMENT/);
  fails([rank('a', { maxRank: 1, cost: 1 }, ['gone'])], /UNKNOWN_REQUIREMENT/);
  fails([rank('a', { maxRank: 0, cost: 1 })], /INVALID_RANK/);
  fails([rank('a', { maxRank: 1, cost: 1, requires: { op: 'gte',
    left: { rank: { tree: ref('support'), node: 'a' } }, right: { value: 1 } } })], /REQUIREMENT_CYCLE/);
});

test('scenario conditions read ranks and completions of the subject', () => {
  const gated = flow('gated', {}, [
    step('start', { type: 'start' }, to('gate')),
    step('gate', { type: 'condition', when: { op: 'gte', left: { rank: { tree: ref('support'), node: 'refunds' } },
      right: { value: 1 } } }, to('yes', 'true'), to('no', 'false')),
    step('yes', { type: 'end', result: 'yes' }), step('no', { type: 'end', result: 'no' })
  ]);
  const catalog = world({ flows: [gated], records: [tree, ...nodes],
    people: [{ id: 'ann', attributes: { level: 1, refunds: 1 } }, { id: 'bob', attributes: { level: 5 } }] });
  const definition = compileFlow(ref('gated'), catalog);
  const outcome = id => startRun(definition, ref(id), {}, 'simulation', { catalog }).outcome;
  assert.deepEqual([outcome('ann'), outcome('bob')], ['yes', 'no']);
  catalog.put({ ...catalog.get('demo'), modules: ['scenarios'] });
  assert.equal(startRun(definition, ref('ann'), {}, 'simulation', { catalog }).status, 'waiting_input');
});

async function opened(t, docs) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-rank-'));
  const root = path.join(base, 'root');
  for (const d of docs) {
    const file = path.join(root, pathFor(d));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(d));
  }
  const session = await openSession(root, { principal: 'editor', roots: { demo: root }, allowedCategories: '*',
    allowedFields: '*', audiences: '*', operations: ['read', 'preview', 'commit'], epoch: 1 },
  { cacheDir: path.join(base, 'index') });
  t.after(async () => {
    await session.close();
    fs.rmSync(base, { recursive: true, force: true });
  });
  await session.ready();
  return { root, session };
}

test('trials never write; a saved purchase is a reviewed patch of one subject', async t => {
  const catalog = setup();
  const { root, session } = await opened(t, [...catalog.definitions(), ...[tree, ...nodes].map(d => catalog.get(d.id)), catalog.get('ann'),
    catalog.get('bob')]);
  const at = { tree: ref('support'), subject: ref('ann') };
  const ask = (type, extra) => session.query({ type, ...at, ...extra, fresh: true });
  const files = () => fs.readdirSync(root, { recursive: true }).filter(n => n.endsWith('.md')).sort()
    .map(n => [n, fs.readFileSync(path.join(root, n), 'utf8')]);
  const before = files();
  let trial = {};
  for (const [i, node] of ['basics', 'policy'].entries()) {
    const step = await ask('progressionUpgrade', { node, commandId: 't' + i, trial });
    assert.deepEqual(step.ops, []);
    trial = step.progress;
  }
  assert.deepEqual([trial.points, trial.ranks], [1, { basics: 1, policy: 1 }]);
  assert.equal((await ask('progression')).progress.points, 3);
  // An empty value would vanish on the way to a browser and stay on the desktop.
  for (const reply of [await ask('progression'), await ask('progression', { subject: undefined })]) assert.deepStrictEqual(JSON.parse(JSON.stringify(reply)), reply);
  await assert.rejects(ask('progressionUpgrade', { node: 'refunds', commandId: 't9', trial }),
    { code: 'INSUFFICIENT_POINTS' });
  const writesInTrial = files().filter(([name, text], i) => before[i][1] !== text).length;
  assert.equal(writesInTrial, 0);

  async function save(result) {
    const diff = await session.preview(result.ops, await session.ready());
    assert.deepEqual(diff.blocking, []);
    await session.commit(diff.reviewId);
    await session.ready();
    return diff;
  }
  await save(await ask('progressionAward', { milestone: 'exam', amount: 2 }));
  await save(await ask('progressionUpgrade', { node: 'basics', commandId: 'c1' }));
  await save(await ask('progressionUpgrade', { node: 'policy', commandId: 'c2' }));
  const diff = await save(await ask('progressionUpgrade', { node: 'refunds', commandId: 'c3' }));
  assert.deepEqual(diff.touchedPaths, ['categories/person/objects/ann.md']);
  const saved = parseDoc(diff.touchedPaths[0], fs.readFileSync(path.join(root, diff.touchedPaths[0])));
  // The bound rank lives in the declared attribute, the rest with the subject.
  assert.equal(saved.attributes.refunds, 1);
  assert.deepEqual(saved.progress.support.ranks, { basics: 1, policy: 1 });
  assert.equal(saved.progress.support.points, 1);
  assert.deepEqual((await ask('progressionUpgrade', { node: 'refunds', commandId: 'c3' })).ops, []);
  const bob = await ask('progression', { subject: ref('bob') });
  assert.deepEqual([bob.progress.points, bob.progress.ranks], [3, {}]);
  await save(await ask('progressionUndo'));
  assert.equal((await ask('progression')).nodes.find(n => n.node === 'refunds').rank, 0);

  const off = await session.query({ type: 'features', set: { progression: false }, fresh: true });
  await save(off);
  await assert.rejects(ask('progression'), { code: 'FEATURE_DISABLED' });
});

// harbour - a - b - c
//      \________d____/
const web = doc('entity', 'support', { category: 'tree', progression: { points: 4, look: 'web' } });
const star = [
  rank('harbour', { maxRank: 1, cost: 0 }),
  rank('a', { maxRank: 2, cost: 1 }, ['harbour']), rank('b', { maxRank: 1, cost: 1 }, ['a', 2]),
  rank('c', { maxRank: 1, cost: 1 }, ['b']), rank('d', { maxRank: 1, cost: 2 }, ['harbour'], ['c'])
];

test('a constellation opens from any learned neighbour, in both directions', () => {
  const catalog = setup([web, ...star]);
  const compiled = compileTree(ref('support'), catalog);
  const nobody = { catalog };
  const state = (progress, id) => availability(compiled, progress, id, nobody);
  let build = newProgress(compiled, undefined);
  assert.deepEqual(star.map(n => state(build, n.id).state), ['ready', 'locked', 'locked', 'locked', 'locked']);
  assert.deepEqual(state(build, 'c').reasons[0].of, [{ node: 'b', need: 1 }, { node: 'd', need: 1 }]);
  build = upgrade(compiled, build, 'harbour', '1', nobody);
  assert.throws(() => upgrade(compiled, build, 'c', '2', nobody), { code: 'LOCKED' });
  build = upgrade(compiled, build, 'd', '2', nobody);
  // Backwards along the line: d waits for c on paper, here c opens from d.
  build = upgrade(compiled, build, 'c', '3', nobody);
  assert.equal(state(build, 'b').state, 'ready');
  // A single rank does not open a way that asks for two.
  let other = upgrade(compiled, upgrade(compiled, newProgress(compiled), 'harbour', '1', nobody), 'a', '2', nobody);
  assert.equal(state(other, 'b').state, 'locked');
  other = upgrade(compiled, other, 'a', '3', nobody);
  assert.equal(state(other, 'b').state, 'ready');
});

test('a way is learned whole or not at all, and nothing is left hanging in the air', () => {
  const catalog = setup([web, ...star]);
  const compiled = compileTree(ref('support'), catalog);
  const nobody = { catalog };
  const empty = newProgress(compiled);
  const { progress } = walk(compiled, empty, ['harbour', 'a', 'a', 'b', 'c'], 'way', nobody);
  assert.deepEqual([progress.points, progress.ranks], [0, { harbour: 1, a: 2, b: 1, c: 1 }]);
  assert.throws(() => walk(compiled, empty, ['harbour', 'd', 'c', 'b', 'a'], 'way', nobody), { code: 'INSUFFICIENT_POINTS' });
  assert.throws(() => walk(compiled, empty, ['harbour', 'b'], 'way', nobody), { code: 'LOCKED' });
  const partial = walk(compiled, empty, ['harbour', 'b', 'gone', 'a'], 'way', nobody, true);
  assert.deepEqual([partial.skipped, partial.progress.ranks], [['b', 'gone'], { harbour: 1, a: 1 }]);
  // b and c still touch each other, yet neither reaches the harbour without a.
  for (const id of ['harbour', 'a', 'b']) assert.throws(() => undo(compiled, progress, nobody, id), { code: 'DEPENDENT_RANK' }, id);
  assert.equal(undo(compiled, progress, nobody, 'c').ranks.c, 0);
  // A second way round holds the rest only once it is wide enough.
  const way = ['harbour', 'd', 'c', 'b', 'a', 'a'];
  const round = walk(compiled, { ...empty, points: 9 }, way, 'way', nobody).progress;
  const thin = walk(compiled, { ...empty, points: 9 }, way.slice(0, -1), 'way', nobody).progress;
  assert.equal(undo(compiled, round, nobody, 'c').ranks.c, 0);
  assert.throws(() => undo(compiled, thin, nobody, 'c'), { code: 'DEPENDENT_RANK' });
});

test('without a person their own conditions stay open, but conditions on the tree count', () => {
  const at = (left, value) => ({ op: 'gte', left, right: { value } });
  const catalog = setup([web, star[0], rank('old', { maxRank: 1, cost: 1, requires: at({ field: { ref: 'subject', path: 'level' } }, 3) }),
    rank('gate', { maxRank: 1, cost: 1, requires: at({ rank: { tree: ref('support'), node: 'old' } }, 1) })]);
  const compiled = compileTree(ref('support'), catalog);
  const state = (id, subject) => availability(compiled, newProgress(compiled, subject), id, { catalog, subject }).state;
  assert.deepEqual([state('old'), state('old', ref('ann')), state('old', ref('bob'))], ['ready', 'locked', 'ready']);
  assert.equal(state('gate'), 'locked');
});

test('a drawn skill shows its own picture, or that of its category, its numbers and its size', async t => {
  const gives = [field('speed', 'integer', { name: 'Speed', unit: '%' }), field('air', 'number'), field('note', 'text'), field('maxRank', 'integer')];
  const star = (id, data, size) => ({ ...rank(id, { maxRank: 1, cost: 1, ...size && { size } }), ...data });
  const custom = [...definitions.filter(d => d.id !== 'rank'), doc('category', 'rank', { role: 'rank', parent: 'top', attributes: gives }), doc('category', 'top', { symbol: 'star' })];
  const drawn = async (look, progression = {}) => {
    const { session } = await opened(t, [...custom, doc('entity', 'support', { category: 'tree', progression: { points: 3, ...look && { look }, ...progression } }),
      star('own', { symbol: 'moon', attributes: { speed: 4, air: -1.5, note: '7', maxRank: 2 }, description: 'Bright' }, 'keystone'),
      star('plain', { attributes: { speed: 0 } }, 'huge')]);
    const reply = await session.query({ type: 'progression', tree: ref('support'), fresh: true });
    return { ...reply, by: Object.fromEntries(reply.nodes.map(n => [n.node, n])) };
  };
  const web = await drawn('web', { places: { own: [1, 2], gone: [3, 4], plain: [5] }, builds: [
    { id: 'good', name: 'Good', points: 2, steps: ['own'] }, { id: 'bad', name: 'No steps', points: 2 }, { id: 'worse', points: 1, steps: [] }, 'text'] });
  assert.deepEqual(web.by.own.face, { symbol: 'moon' });
  assert.deepEqual(web.by.plain.face, { symbol: 'star' });
  assert.deepEqual(web.by.own.gives, [{ key: 'speed', name: 'Speed', unit: '%', value: 4 }, { key: 'air', name: 'air', value: -1.5 }]);
  assert.deepEqual([web.by.own.size, web.by.own.description, web.by.plain.size, 'gives' in web.by.plain], ['keystone', 'Bright', undefined, false]);
  assert.deepEqual([web.tree.places, web.tree.builds], [{ own: [1, 2] }, [{ id: 'good', name: 'Good', points: 2, steps: ['own'] }]]);
  const cards = await drawn();
  assert.deepEqual([cards.by.own.size, 'places' in cards.tree, 'builds' in cards.tree], [undefined, false, false]);
});
