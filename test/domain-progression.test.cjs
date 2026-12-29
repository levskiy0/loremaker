const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { formatDoc, pathFor, parseDoc } = require('../core/v2/document.cjs');
const { openSession } = require('../core/session.cjs');
const { compileTree, availability, upgrade, undo, award, newProgress } = require('../core/progression/tree.cjs');
const { compileFlow } = require('../core/scenarios/definition.cjs');
const { startRun } = require('../core/scenarios/run.cjs');
const { doc, ref, to, step, flow, world } = require('./domain-fixtures.cjs');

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

test('trials never write; a saved purchase is a reviewed patch of one subject', async t => {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-rank-'));
  const root = path.join(base, 'root');
  const catalog = setup();
  const docs = [...catalog.definitions(), ...[tree, ...nodes].map(d => catalog.get(d.id)), catalog.get('ann'),
    catalog.get('bob')];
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
