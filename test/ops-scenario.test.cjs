const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('node:http');
const { connect } = require('../core/ops/provider.cjs');
const { openLedger } = require('../core/ops/events.cjs');
const { createOutbox } = require('../core/ops/outbox.cjs');
const { createBridge } = require('../core/ops/scenario-bridge.cjs');

const subject = { project: 'shop', id: 'case' };
const run = (extra = {}) => ({ id: 'run-1', definition: { project: 'shop', id: 'refund' }, revision: 'r1', subject,
  mode: 'interactive', stepId: 'reply', variables: {}, stack: [], status: 'waiting_review', trace: ['start'],
  completed: [], ...extra });
const pendingAction = (extra = {}) => ({ runId: 'run-1', stepId: 'reply', subject, action: { provider: 'mail',
  actionId: 'reply', target: 'ann@example.test', args: { text: 'Refunded' }, expectedVersion: null }, ...extra });

// Stands in for the scenario interpreter, which the bridge receives.
const advance = (state, event) => ({ run: { ...state, stepId: 'done', status: 'completed',
  trace: [...state.trace, event.id] } });

test('a pending reply cannot send itself', async t => {
  let calls = 0, mode = 'ok', allowed = true;
  const server = createServer((request, response) => {
    calls++;
    if (mode === 'lose') return response.destroy();
    response.end(JSON.stringify({ state: 'succeeded', receipt: 'sent' }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lore-bridge-'));
  const db = openLedger(path.join(base, 'state.sqlite'));
  const provider = await connect({ id: 'mail', type: 'http', endpoint: 'http://127.0.0.1:' + server.address().port,
    actions: { reply: { effect: 'Sends one email' } } }, { check() {} });
  t.after(async () => {
    await provider.close();
    server.closeAllConnections();
    server.close();
    db.close();
    fs.rmSync(base, { recursive: true, force: true });
  });
  const check = () => { if (!allowed) throw Error('revoked'); };
  const outbox = createOutbox({ db, project: 'shop', provider: async () => provider, check, version: async () => null });
  const bridge = createBridge({ outbox, advance });

  await assert.rejects(bridge.requestReview(run({ mode: 'simulation' }), pendingAction(), 'owner'), { code: 'INVALID_ACTION' });
  for (const wrong of [pendingAction({ runId: 'run-2' }), pendingAction({ stepId: 'other' }),
    pendingAction({ subject: { project: 'shop', id: 'another' } })]) {
    await assert.rejects(bridge.requestReview(run(), wrong, 'owner'), { code: 'INVALID_ACTION' });
  }
  const pending = await bridge.requestReview(run(), pendingAction(), 'owner');
  assert.equal((await bridge.requestReview(run(), pendingAction(), 'owner')).id, pending.id);
  assert.equal(bridge.resumeFromReceipt(run(), pending, 'owner').status, 'waiting_review');
  assert.equal(calls, 0);

  await assert.rejects(outbox.confirmAction(pending.id, 'f'.repeat(64), 'owner'), { code: 'REVIEW_REQUIRED' });
  const sent = await outbox.confirmAction(pending.id, pending.digest, 'owner');
  assert.throws(() => bridge.resumeFromReceipt(run({ id: 'run-2' }), sent, 'owner'), { code: 'REVIEW_REQUIRED' });
  assert.throws(() => bridge.resumeFromReceipt(run(), { ...sent, digest: 'f'.repeat(64) }, 'owner'), { code: 'REVIEW_REQUIRED' });
  assert.throws(() => bridge.resumeFromReceipt(run({ revision: 'r2' }), sent, 'owner'), { code: 'REVIEW_REQUIRED' });
  allowed = false;
  assert.throws(() => bridge.resumeFromReceipt(run(), sent, 'owner'), { code: 'FORBIDDEN' });
  allowed = true;
  const acknowledged = bridge.resumeFromReceipt(run(), sent, 'owner');
  assert.equal(acknowledged.stepId, 'done');
  assert.deepEqual(acknowledged.completed, [pending.id]);
  const replayed = bridge.resumeFromReceipt(acknowledged, sent, 'owner');
  assert.equal(replayed.trace.length, acknowledged.trace.length);
  assert.equal(calls, 1);

  const rejected = await bridge.requestReview(run({ id: 'run-3' }), pendingAction({ runId: 'run-3' }), 'owner');
  outbox.rejectAction(rejected.id, 'owner');
  assert.equal(bridge.resumeFromReceipt(run({ id: 'run-3' }), rejected, 'owner').status, 'stopped');

  mode = 'lose';
  const lost = await bridge.requestReview(run({ id: 'run-4' }), pendingAction({ runId: 'run-4' }), 'owner');
  // A claimed success is ignored. Only the ledger decides.
  await outbox.confirmAction(lost.id, lost.digest, 'owner');
  const unknown = bridge.resumeFromReceipt(run({ id: 'run-4' }), { ...lost, state: 'succeeded' }, 'owner');
  assert.deepEqual([unknown.status, unknown.stepId], ['waiting_review', 'reply']);
  assert.equal((await bridge.requestReview(run({ id: 'run-4' }), pendingAction({ runId: 'run-4' }), 'owner')).id, lost.id);
  assert.equal(calls, 2);
});
