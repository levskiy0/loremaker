const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('node:http');
const { fork } = require('node:child_process');
const { connect } = require('../core/ops/provider.cjs');
const { openLedger } = require('../core/ops/events.cjs');
const { createOutbox } = require('../core/ops/outbox.cjs');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');

// A loopback provider whose behaviour the test switches.
async function fakeProvider(t) {
  const fake = { mode: 'ok', calls: [], lookups: [], delivered: new Map(), received: () => {} };
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    const reply = data => response.end(JSON.stringify(data));
    if (request.url === '/status') {
      fake.lookups.push(body.key);
      return reply({ state: fake.delivered.has(body.key) ? 'succeeded' : 'unknown' });
    }
    if (request.url === '/read') return reply({ events: [] });
    fake.calls.push(body);
    fake.received();
    if (fake.mode === 'refuse') return reply({ state: 'failed' });
    fake.delivered.set(body.key, body.action);
    if (fake.mode === 'lose') return response.destroy();
    if (fake.mode === 'hang') return;
    if (fake.mode === 'slow') await new Promise(resolve => setTimeout(resolve, 50));
    reply({ state: 'succeeded', receipt: 'r-' + fake.calls.length });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  fake.config = (extra = {}) => ({ id: 'mail', type: 'http', endpoint: 'http://127.0.0.1:' + server.address().port,
    status: true, actions: { reply: { effect: 'Sends one email', idempotent: true } }, ...extra });
  return fake;
}
const temp = t => {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-outbox-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  return base;
};
const action = (extra = {}) => ({ provider: 'mail', actionId: 'reply', target: 'ann@example.test',
  args: { amount: 4200, text: 'Paid' }, expectedVersion: null, ...extra });

async function setup(t, config) {
  const fake = await fakeProvider(t);
  const file = path.join(temp(t), 'state.sqlite');
  const state = { allowed: true, version: 'v1' };
  const opened = [];
  t.after(() => Promise.all(opened.map(async ({ outbox, provider, db }) => {
    await provider.close(); await outbox.settle(); db.close();
  })));
  async function open(extra = config) {
    const db = openLedger(file);
    const provider = await connect(fake.config(extra), { check() {}, timeout: 10_000 });
    const outbox = createOutbox({ db, project: 'shop', provider: async id => {
      if (id !== 'mail') throw Object.assign(new Error('UNAVAILABLE'), { code: 'UNAVAILABLE' });
      return provider;
    }, check: () => { if (!state.allowed) throw Error('revoked'); }, version: async () => state.version });
    opened.push({ outbox, provider, db });
    return outbox;
  }
  return { fake, file, state, open };
}

test('approved payload is immutable', async t => {
  const { fake, state, open } = await setup(t);
  const outbox = await open();
  const pending = await outbox.stageAction(action(), 'owner');
  assert.equal(pending.state, 'pending');
  assert.equal(pending.effect, 'Sends one email');
  assert.equal(fake.calls.length, 0);

  const revised = await outbox.reviseAction(pending.id, action({ target: 'eve@example.test' }), 'owner');
  assert.notEqual(revised.digest, pending.digest);
  await assert.rejects(outbox.confirmAction(pending.id, pending.digest, 'owner'), { code: 'REVIEW_REQUIRED' });
  await outbox.reviseAction(pending.id, action(), 'owner');

  state.allowed = false;
  await assert.rejects(outbox.confirmAction(pending.id, pending.digest, 'owner'), { code: 'FORBIDDEN' });
  state.allowed = true;
  assert.equal(fake.calls.length, 0);

  fake.mode = 'slow';
  const [first, second] = await Promise.all([1, 2].map(() => outbox.confirmAction(pending.id, pending.digest, 'owner')));
  assert.equal(fake.calls.length, 1);
  assert.deepEqual([first.state, second.state].sort(), ['dispatching', 'succeeded']);
  assert.equal(fake.calls[0].key, pending.id);
  assert.deepEqual(fake.calls[0].action, action());
  const done = outbox.getAction(pending.id);
  assert.equal(done.receipt, 'r-1');
  assert.equal((await outbox.confirmAction(pending.id, pending.digest, 'owner')).state, 'succeeded');
  await assert.rejects(outbox.reviseAction(pending.id, action({ target: 'x' }), 'owner'), { code: 'CONFLICT' });
  assert.equal(fake.calls.length, 1);
  assert.deepEqual(done.audit.map(a => a.event), ['staged', 'revised', 'revised', 'confirmed', 'succeeded']);
});

test('rejection, stale subjects, refusals and unknown connectors send nothing twice', async t => {
  const { fake, state, open } = await setup(t);
  const outbox = await open();
  const rejected = await outbox.stageAction(action(), 'owner');
  assert.equal((await outbox.rejectAction(rejected.id, 'owner')).state, 'rejected');
  assert.equal((await outbox.confirmAction(rejected.id, rejected.digest, 'owner')).state, 'rejected');
  const stale = await outbox.stageAction(action({ subject: { project: 'shop', id: 'invoice' }, expectedVersion: 'v1' }), 'owner');
  state.version = 'v2';
  await assert.rejects(outbox.confirmAction(stale.id, stale.digest, 'owner'), { code: 'STALE_VERSION' });
  assert.equal(outbox.getAction(stale.id).state, 'pending');
  await assert.rejects(outbox.stageAction(action({ provider: 'none' }), 'owner'), { code: 'UNAVAILABLE' });
  await assert.rejects(outbox.stageAction(action({ actionId: 'delete' }), 'owner'), { code: 'FORBIDDEN' });
  assert.equal(fake.calls.length, 0);
  fake.mode = 'refuse';
  const refused = await outbox.stageAction(action(), 'owner');
  assert.equal((await outbox.confirmAction(refused.id, refused.digest, 'owner')).state, 'failed');
  assert.deepEqual(outbox.listActions({ states: ['pending'] }).items.map(a => a.id), [stale.id]);
});

test('a lost reply stays unknown until looked up or resolved by a person', async t => {
  const { fake, open } = await setup(t);
  fake.mode = 'lose';
  const outbox = await open();
  const known = await outbox.stageAction(action(), 'owner');
  assert.equal((await outbox.confirmAction(known.id, known.digest, 'owner')).state, 'unknown');
  const restarted = await open();
  assert.equal(restarted.getAction(known.id).state, 'unknown');
  assert.equal((await restarted.confirmAction(known.id, known.digest, 'owner')).state, 'unknown');
  assert.equal((await restarted.reconcile(known.id, 'owner')).state, 'succeeded');
  assert.deepEqual(fake.lookups, [known.id]);

  const plain = await open({ status: false, actions: { reply: { effect: 'Sends one email' } } });
  const blind = await plain.stageAction(action(), 'owner');
  await plain.confirmAction(blind.id, blind.digest, 'owner');
  const still = await plain.reconcile(blind.id, 'owner');
  assert.equal(still.state, 'unknown');
  assert.equal(still.lookup, false);
  assert.equal(fake.calls.length, 2);
  assert.equal((await plain.resolveAction(blind.id, 'failed', 'owner')).state, 'failed');
  assert.equal(fake.calls.length, 2);
});

test('a host that dies while dispatching restarts as unknown without resending', async t => {
  const { fake, file, open } = await setup(t);
  fake.mode = 'hang';
  const script = path.join(temp(t), 'host.cjs');
  const root = path.resolve(__dirname, '../core/ops');
  fs.writeFileSync(script, `
    const { connect } = require(${JSON.stringify(root + '/provider.cjs')});
    const { openLedger } = require(${JSON.stringify(root + '/events.cjs')});
    const { createOutbox } = require(${JSON.stringify(root + '/outbox.cjs')});
    (async () => {
      const provider = await connect(${JSON.stringify(fake.config())}, { check() {} });
      const outbox = createOutbox({ db: openLedger(${JSON.stringify(file)}), project: 'shop',
        provider: async () => provider, check() {}, version: async () => null });
      const pending = await outbox.stageAction(${JSON.stringify(action())}, 'owner');
      await outbox.confirmAction(pending.id, pending.digest, 'owner');
    })();`);
  const received = new Promise(resolve => fake.received = resolve);
  const child = fork(script, { env: { ...process.env, NODE_PATH: path.resolve(__dirname, '../node_modules') } });
  t.after(() => child.kill('SIGKILL'));
  await received;
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.kill('SIGKILL');
  await exited;
  const outbox = await open();
  const [afterRestart] = outbox.listActions().items;
  assert.equal(afterRestart.state, 'unknown');
  await outbox.confirmAction(afterRestart.id, afterRestart.digest, 'owner');
  assert.equal(fake.calls.length, 1);
});

test('only a session with the dispatch grant decides, through the same host operations', async t => {
  const fake = await fakeProvider(t);
  const base = temp(t), root = path.join(base, 'root');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  t.after(() => previous === undefined ? delete process.env.LORE_STATE_DIR : process.env.LORE_STATE_DIR = previous);
  for (const doc of [{ kind: 'project', id: 'shop', name: 'Shop' }, { kind: 'category', id: 'bills', name: 'Bills' },
    { kind: 'entity', id: 'invoice', name: 'Invoice 7', category: 'bills' }]) {
    const file = path.join(root, pathFor(doc));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc({ lore: 2, body: '', ...doc }));
  }
  fs.mkdirSync(process.env.LORE_STATE_DIR, { recursive: true });
  fs.writeFileSync(path.join(process.env.LORE_STATE_DIR, 'connectors.json'), JSON.stringify({ [root]: [fake.config()] }));
  const { openSession, localSession, identify, dispatch } = require('../core/session.cjs');
  const reader = await openSession(root, { principal: 'agent', roots: { shop: root }, operations: ['read', 'preview', 'commit'],
    allowedCategories: '*', allowedFields: '*', audiences: '*', epoch: 1 }, { cacheDir: path.join(base, 'index') });
  await reader.ready();
  await assert.rejects(dispatch(reader, 'action', { type: 'stage', action: action() }), { code: 'ACCESS_DENIED' });
  await reader.close();

  const session = await localSession(await identify(root), undefined, { cacheDir: path.join(base, 'index') });
  t.after(() => session.close());
  await session.ready();
  const subject = { project: 'shop', id: 'invoice' };
  const { version } = await session.query({ type: 'version', ref: subject });
  assert.match(version, /^[a-f0-9]{64}$/);
  const staged = await dispatch(session, 'action', { type: 'stage', action: action({ subject, expectedVersion: version }) });
  const inbox = { id: 'inbox', kind: 'approvals', binding: { outbox: true } };
  assert.deepEqual((await session.query({ type: 'widget', widget: inbox })).items.map(a => a.id), [staged.id]);
  await assert.rejects(dispatch(session, 'action', { type: 'confirm', id: staged.id, digest: 'a'.repeat(64) }),
    { code: 'REVIEW_REQUIRED' });
  const sent = await dispatch(session, 'action', { type: 'confirm', id: staged.id, digest: staged.digest });
  assert.equal(sent.state, 'succeeded');
  assert.equal(fake.calls.length, 1);
  assert.equal((await session.query({ type: 'widget', widget: inbox })).total, 0);
  assert.equal((await session.query({ type: 'actions' })).items[0].actor, 'local-editor');
});

test('the browser preview accepts decisions only with its token', async t => {
  const base = temp(t), root = path.join(base, 'root');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  t.after(() => previous === undefined ? delete process.env.LORE_STATE_DIR : process.env.LORE_STATE_DIR = previous);
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'project.md'), formatDoc({ lore: 2, kind: 'project', id: 'shop', name: 'Shop', body: '' }));
  const app = await require('../core/preview.cjs').preview(root);
  t.after(() => app.close());
  const { origin, hash } = new URL(app.url);
  const post = (body, token = hash.slice(1)) => fetch(origin + '/api/v2/action', { method: 'POST', body: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + token, Origin: origin, 'Content-Type': 'application/json' } });
  assert.equal((await post({ type: 'reject', id: 'none' }, 'wrong')).status, 403);
  const missing = await post({ type: 'reject', id: 'none' });
  assert.deepEqual([missing.status, await missing.json()], [404, { error: 'NOT_FOUND' }]);
});
