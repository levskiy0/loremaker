const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');
const { openSession } = require('../core/session.cjs');

const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const task = (id, data) => ({ id, title: id, owner: 'dana', status: 'todo', ...data });

function fixture(t) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-plan-'));
  const root = path.join(base, 'shop');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  const closers = [];
  t.after(async () => {
    await Promise.all(closers.map(close => close()));
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  for (const d of [
    doc('project', 'shop'), doc('category', 'items'),
    doc('entity', 'widget', { category: 'items' }), doc('entity', 'secret-widget', { category: 'items', audiences: ['staff'] }),
    doc('plan', 'groundwork', { tasks: [task('design', { status: 'done' })] }),
    doc('plan', 'staff-only', { audiences: ['staff'], tasks: [task('budget', { status: 'done', owner: 'finance-lead' })] }),
    doc('plan', 'release', { tasks: [
      task('implement', { requires: [{ plan: 'groundwork', task: 'design' }], due: '2027-01-10',
        targets: [{ project: 'shop', id: 'widget' }, { project: 'shop', id: 'secret-widget' }] }),
      task('ship', { requires: ['implement'] }),
      task('unowned', { owner: undefined }),
      task('check', { status: 'review' }),
      task('a', { requires: ['b'] }), task('b', { requires: ['a'] }), task('child', { requires: ['a'] }),
      task('funded', { requires: [{ plan: 'staff-only', task: 'budget' }, { plan: 'absent', task: 'ghost' }] }),
      task('typo', { requires: ['missing-task'] }),
      task('finished', { status: 'done', requires: ['ship'] })
    ] })
  ].map(d => JSON.parse(JSON.stringify(d)))) {
    const file = path.join(root, pathFor(d));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(d));
  }
  const owner = { principal: 'owner', roots: { shop: root }, operations: ['read', 'preview', 'commit'],
    allowedCategories: '*', allowedFields: '*', audiences: '*', epoch: 1 };
  async function open(scope = owner) {
    const session = await openSession(root, scope);
    closers.push(() => session.close());
    await session.ready();
    return session;
  }
  return { base, root, owner, open, closers };
}

const ids = (page, state) => page.items.filter(item => item.state === state).map(item => item.id);
const byId = (page, id) => page.items.find(item => item.id === id);

test('prerequisites outside the current cohort', async t => {
  const f = fixture(t);
  const session = await f.open();
  const all = await session.query({ type: 'planReady', planId: 'release' });
  assert.deepEqual(ids(all, 'ready'), ['implement']);
  assert.deepEqual(ids(all, 'cyclic'), ['a', 'b']);
  assert.deepEqual(ids(all, 'review'), ['check']);
  assert.deepEqual(ids(all, 'done'), ['finished']);
  assert.equal(byId(all, 'child').state, 'blocked');
  assert.deepEqual(byId(all, 'child').blockers, [{ reason: 'cycle', plan: 'release', task: 'a' }]);
  assert.deepEqual(byId(all, 'ship').blockers, [{ reason: 'incomplete', plan: 'release', task: 'implement' }]);
  assert.deepEqual(byId(all, 'unowned').blockers, [{ reason: 'owner' }]);
  assert.deepEqual(byId(all, 'typo').blockers, [{ reason: 'missing' }]);
  assert.deepEqual(byId(all, 'funded').blockers, [{ reason: 'missing' }]);
  assert.equal(byId(all, 'implement').targets.length, 2);
  assert.equal(all.complete, true);

  // Filtering happens after the full graph is resolved, and pages keep plan order.
  const first = await session.query({ type: 'planReady', planId: 'release', state: 'blocked', limit: 2 });
  assert.deepEqual(first.items.map(item => item.id), ['ship', 'unowned']);
  const second = await session.query({ type: 'planReady', planId: 'release', state: 'blocked', limit: 2, cursor: first.next });
  assert.deepEqual(second.items.map(item => item.id), ['child', 'funded']);

  const plans = await session.query({ type: 'plans' });
  assert.deepEqual(plans.items.map(item => [item.ref.id, item.tasks]),
    [['groundwork', 1], ['release', 10], ['staff-only', 1]]);
  const some = await session.query({ type: 'plans', limit: 2 });
  assert.deepEqual([some.items.map(item => item.ref.id), some.complete], [['groundwork', 'release'], false]);
  const rest = await session.query({ type: 'plans', limit: 2, cursor: some.next });
  assert.deepEqual([rest.items.map(item => item.ref.id), rest.complete, rest.next], [['staff-only'], true, null]);
  await assert.rejects(session.query({ type: 'planReady', planId: 'widget' }), { code: 'NOT_FOUND' });
});

test('a question that makes no sense is refused, and a broken or repeated task is passed over', async t => {
  const f = fixture(t);
  const file = path.join(f.root, pathFor(doc('plan', 'rough')));
  fs.writeFileSync(file, formatDoc(doc('plan', 'rough', { tasks: [task('first', { title: 'The first one' }),
    'just words', task('no such id!'), task('first', { title: 'The second one' }), task('last')] })));
  const session = await f.open();
  const page = await session.query({ type: 'planReady', planId: 'rough' });
  assert.deepEqual(page.items.map(item => [item.id, item.title]), [['first', 'The first one'], ['last', 'last']]);
  for (const wrong of [{ planId: 'no such id!' }, { state: 'someday' }, { limit: 0 }, { limit: 'many' }]) {
    await assert.rejects(session.query({ type: 'planReady', planId: 'release', ...wrong }), { code: 'INVALID_QUERY' }, JSON.stringify(wrong));
  }
});

test('a hidden prerequisite blocks without identifying its owner', async t => {
  const f = fixture(t);
  const session = await f.open({ ...f.owner, principal: 'profile:planner', operations: ['read', 'plan'], audiences: ['public'] });
  const page = await session.query({ type: 'planReady', planId: 'release' });
  const restricted = byId(page, 'funded');
  assert.equal(restricted.status, 'todo');
  assert.equal(restricted.state, 'blocked');
  assert.deepEqual(restricted.blockers, [{ reason: 'restricted' }]);
  assert.deepEqual(restricted.requires, []);
  assert.deepEqual(byId(page, 'implement').targets, [{ project: 'shop', id: 'widget' }]);
  for (const hidden of ['staff-only', 'budget', 'finance-lead', 'secret-widget', 'absent', 'ghost']) {
    assert.equal(JSON.stringify(page).includes(hidden), false, hidden);
  }
  assert.deepEqual((await session.query({ type: 'plans' })).items.map(item => item.ref.id), ['groundwork', 'release']);
  await assert.rejects(session.query({ type: 'planReady', planId: 'staff-only' }), { code: 'NOT_FOUND' });
  const reader = await f.open({ ...f.owner, principal: 'profile:support', operations: ['read'] });
  await assert.rejects(reader.query({ type: 'planReady', planId: 'release' }), { code: 'ACCESS_DENIED' });
  await assert.rejects(reader.query({ type: 'plans' }), { code: 'ACCESS_DENIED' });
});

test('plan edits change readiness through the reviewed patch and are served to planners over stdio', async t => {
  const f = fixture(t);
  const session = await f.open();
  const before = await session.query({ type: 'planReady', planId: 'release' });
  const { header } = await session.query({ type: 'get', ref: { project: 'shop', id: 'release' } });
  const tasks = header.tasks.map(item => item.id === 'implement' ? { ...item, status: 'done' } : item);
  const diff = await session.preview([{ op: 'put', doc: { ...header, tasks, body: '' } }], before.revision);
  assert.equal(diff.counts.blocking, 0);
  await session.commit(diff.reviewId);
  const after = await session.query({ type: 'planReady', planId: 'release' });
  assert.deepEqual(ids(after, 'ready'), ['ship']);

  fs.writeFileSync(path.join(f.base, 'state', 'profiles.json'), JSON.stringify({ [f.root]: {
    planner: { allowedCategories: '*', allowedFields: '*', audiences: '*' } } }));
  const client = new Client({ name: 'agent-test', version: '1' });
  f.closers.push(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, stderr: 'ignore',
    args: [path.join(__dirname, '../bin/lore.cjs'), 'mcp', f.root, '--profile', 'planner'], env: { ...process.env } }));
  const served = await client.callTool({ name: 'plans.ready', arguments: { planId: 'release', state: 'ready' } });
  assert.deepEqual(served.structuredContent.items.map(item => item.id), ['ship']);
  const listed = await client.callTool({ name: 'plans.list', arguments: {} });
  assert.equal(listed.structuredContent.items.length, 3);
});
