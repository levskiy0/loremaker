const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');
const { openSession } = require('../core/session.cjs');
const { compileFlow } = require('../core/scenarios/definition.cjs');
const { startRun, advance, createRuns } = require('../core/scenarios/run.cjs');
const { doc, ref, to, choice, step, flow, world } = require('./domain-fixtures.cjs');

const inputs = [{ key: 'orderId', name: 'Order ID', type: 'text', required: true },
  { key: 'age', type: 'integer', unit: 'day' }];
const policy = doc('entity', 'eu', { category: 'policy', attributes: { windowDays: 14 } });
const refund = flow('refund', { inputs }, [
  step('start', { type: 'start' }, to('ask')),
  step('ask', { type: 'input', inputs: ['orderId'] }, to('window')),
  step('window', { type: 'condition', when: { op: 'lte', left: { input: 'age' },
    right: { field: { ref: ref('eu'), path: 'windowDays' } } } }, to('ok', 'true'), to('up', 'false')),
  step('ok', { type: 'end', result: 'eligible' }),
  step('up', { type: 'end', result: 'escalate' })
]);
const talk = flow('talk', { outputs: [{ key: 'caseId', type: 'text' }] }, [
  step('start', { type: 'start' }, to('out')),
  step('out', { type: 'output', outputs: { caseId: { value: 'R-1' } } }, to('end')),
  step('end', { type: 'end' })
]);
const desk = flow('desk', { variables: [{ key: 'case', type: 'text' }], outputs: [{ key: 'caseId', type: 'text' }] }, [
  step('start', { type: 'start' }, to('menu')),
  step('menu', { type: 'choice' }, choice('call', 'open', { label: 'Open a case' }), choice('end', 'leave')),
  step('call', { type: 'subscenario', call: ref('talk'), outputs: { caseId: 'case' } }, to('out')),
  step('out', { type: 'output', outputs: { caseId: { input: 'case' } } }, to('end')),
  step('end', { type: 'end' })
]);

function runner(flows, root, extra = {}) {
  const catalog = world({ flows, records: [policy], ...extra });
  const context = { catalog, definition: compileFlow(ref(root), catalog), id: 'run-1' };
  assert.deepEqual(context.definition.issues, []);
  return { catalog, context, start: (given, mode = 'simulation') => startRun(context.definition, undefined, given, mode, context) };
}
const event = (run, id, type, payload) => ({ id, step: run.step, type, payload });

test('refund request, dialog and guardrails', () => {
  const r = runner([refund], 'refund');
  const missing = r.start({ age: 3 });
  assert.deepEqual(missing.waiting.inputs.map(i => i.name), ['Order ID']);
  const statuses = [missing.status, r.start({ orderId: 'A1', age: 14 }).outcome, r.start({ orderId: 'A1', age: 15 }).outcome];
  assert.deepEqual(statuses, ['waiting_input', 'eligible', 'escalate']);

  // A missing age is unknown: it pauses on the condition and takes neither branch.
  const noAge = r.start({ orderId: 'A1' });
  assert.deepEqual([noAge.status, noAge.step, noAge.waiting.inputs[0].key], ['waiting_input', 'refund-window', 'age']);
  assert.throws(() => advance(noAge, event(noAge, 'e1', 'input', { age: 'soon' }), r.context), { code: 'INVALID_INPUT' });
  assert.throws(() => advance(noAge, event(noAge, 'e1', 'input', { age: { value: 2, unit: 'hour' } }), r.context),
    { code: 'INVALID_INPUT' });
  assert.throws(() => advance(noAge, { id: 'e1', step: 'refund-ask', type: 'input', payload: {} }, r.context),
    { code: 'STALE_STEP' });
  assert.equal(advance(noAge, event(noAge, 'e1', 'input', { age: 2 }), r.context).run.outcome, 'eligible');

  const d = runner([desk, talk], 'desk');
  const paused = d.start({});
  assert.deepEqual([paused.status, paused.choices], ['waiting_choice',
    [{ key: 'open', label: 'Open a case' }, { key: 'leave' }]]);
  assert.throws(() => advance(paused, event(paused, 'c0', 'choice', 'nope'), d.context), { code: 'INVALID_CHOICE' });
  const once = advance(paused, event(paused, 'c1', 'choice', 'open'), d.context);
  const callResult = once.run;
  assert.equal(callResult.output.caseId, 'R-1');
  assert.ok(callResult.trace.some(t => t.flow === 'talk'));
  const replayed = advance(once.run, event(paused, 'c1', 'choice', 'open'), d.context);
  assert.equal(replayed.run.trace.length, once.run.trace.length);
  assert.equal(paused.trace.length, 1);

  d.catalog.put({ ...talk[2], step: { type: 'output', outputs: { caseId: { value: 'R-2' } } } });
  const changed = advance(paused, event(paused, 'c2', 'choice', 'open'),
    { ...d.context, definition: compileFlow(ref('desk'), d.catalog) }).run;
  assert.equal(changed.status, 'review_required');
});

test('simulated actions stay local and interactive actions stop unavailable', () => {
  const send = flow('send', { variables: [{ key: 'sent', type: 'boolean' }], outputs: [{ key: 'sent', type: 'boolean' }] }, [
    step('start', { type: 'start' }, to('mail')),
    step('mail', { type: 'action', action: { name: 'email.send', simulate: { sent: true } } }, to('out')),
    step('out', { type: 'output', outputs: { sent: { input: 'sent' } } }, to('end')),
    step('end', { type: 'end' })
  ]);
  const r = runner([send], 'send');
  const simulated = r.start({});
  assert.deepEqual([simulated.status, simulated.output, simulated.completed.length], ['completed', { sent: true }, 1]);
  const live = r.start({}, 'interactive');
  assert.equal(live.status, 'unavailable');
  assert.deepEqual(live.pendingAction, { run: 'run-1', step: 'send-mail', name: 'email.send' });
  assert.equal(live.completed.length, 0);
  assert.throws(() => advance(live, event(live, 'x', 'input', {}), r.context), { code: 'RUN_NOT_WAITING' });
});

test('loops need input and runs are bounded', () => {
  const chain = (id, length, last) => Array.from({ length }, (_, i) =>
    step(`n${i}`, { type: 'step' }, to(i + 1 < length ? `n${i + 1}` : last)));
  const long = flow('long', {}, [step('start', { type: 'start' }, to('n0')), ...chain('long', 101, 'end'),
    step('end', { type: 'end' })]);
  const loop = flow('loop', { inputs: [{ key: 'again', type: 'boolean' }] }, [
    step('start', { type: 'start' }, to('ask')),
    step('ask', { type: 'input', inputs: ['again'] }, to('n0')),
    ...chain('loop', 60, 'check'),
    step('check', { type: 'condition', when: { op: 'eq', left: { input: 'again' }, right: { value: true } } },
      to('ask', 'true'), to('end', 'false')),
    step('end', { type: 'end' })
  ]);
  const nested = Array.from({ length: 9 }, (_, i) => flow(`f${i}`, {}, [
    step('start', { type: 'start' }, to(i < 8 ? 'call' : 'end')),
    ...i < 8 ? [step('call', { type: 'subscenario', call: ref(`f${i + 1}`) }, to('end'))] : [],
    step('end', { type: 'end' })
  ]));
  const stepLimit = runner([long], 'long').start({});
  const r = runner([loop], 'loop');
  let run = r.start({ again: true });
  // The prefilled value passes the input once. Each later visit asks again.
  assert.equal(run.status, 'waiting_input');
  for (let i = 0; run.status === 'waiting_input' && i < 40; i++) {
    run = advance(run, event(run, 'e' + i, 'input', { again: true }), r.context).run;
  }
  const stops = [stepLimit.stop, run.stop, runner(nested, 'f0').start({}).stop];
  assert.deepEqual(stops, ['STEP_LIMIT', 'RUN_LIMIT', 'STACK_LIMIT']);
  assert.ok(run.trace.length <= 1001);
});

test('a run goes on for exactly as many steps as it may take in a row', () => {
  const line = length => runner([flow('line', {}, [step('start', { type: 'start' }, to('n0')),
    ...Array.from({ length }, (_, i) => step(`n${i}`, { type: 'step' }, to(i + 1 < length ? `n${i + 1}` : 'end'))),
    step('end', { type: 'end' })])], 'line').start({});
  // The line has one way more than it has steps in the middle.
  assert.equal(line(99).status, 'completed');
  assert.equal(line(100).stop, 'STEP_LIMIT');
});

test('an answer that is not a set of values is refused and changes nothing', () => {
  const r = runner([refund], 'refund');
  const paused = r.start({ orderId: 'A1' });
  for (const payload of [undefined, null, [], 'soon', 3]) {
    assert.throws(() => advance(paused, event(paused, 'e1', 'input', payload), r.context), { code: 'INVALID_INPUT' });
  }
  assert.equal(paused.status, 'waiting_input');
});

test('a process that may not start says why, alone and inside another one', () => {
  const gate = { op: 'gte', left: { input: 'age' }, right: { value: 18, type: 'integer' } };
  const adult = flow('adult', { inputs: [{ key: 'age', type: 'integer', required: true }], requires: gate }, [
    step('start', { type: 'start' }, to('end')), step('end', { type: 'end', result: 'in' })]);
  const alone = runner([adult], 'adult');
  const unknown = alone.start({});
  assert.deepEqual([unknown.status, unknown.step, unknown.waiting.reasons], ['blocked', 'adult-start', [{ input: 'age' }]]);
  assert.deepEqual([alone.start({ age: 17 }).status, alone.start({ age: 18 }).outcome], ['blocked', 'in']);
  const door = flow('door', { inputs: [{ key: 'years', type: 'integer' }] }, [
    step('start', { type: 'start' }, to('call')),
    step('call', { type: 'subscenario', call: ref('adult'), inputs: { age: { input: 'years' } } }, to('end')),
    step('end', { type: 'end', result: 'open' })]);
  const nested = runner([adult, door], 'door');
  assert.deepEqual([nested.start({ years: 17 }).stop, nested.start({ years: 18 }).outcome], ['BLOCKED', 'open']);
  // What the other process needs is asked for, not guessed.
  const asks = nested.start({});
  assert.deepEqual([asks.status, asks.step, asks.waiting.inputs[0].key], ['waiting_input', 'door-call', 'years']);
  assert.equal(advance(asks, event(asks, 'e1', 'input', { years: 30 }), nested.context).run.outcome, 'open');
});

test('two windows cannot move one run at once, and old runs make room', () => {
  const runs = createRuns();
  const keep = (id, seq, from) => runs.keep({ type: 'scenarioStep', ...from !== undefined && { state: { seq: from } } }, { state: { id, seq } }, 'ann');
  const seen = (id, owner = 'ann') => runs.attach({ type: 'scenarioInspect', run: id }, owner).state.seq;
  keep('a', 1);
  keep('a', 2, 1);
  assert.throws(() => keep('a', 2, 1), { code: 'CONFLICT' });
  assert.equal(seen('a'), 2);
  assert.throws(() => seen('a', 'bob'), { code: 'NOT_FOUND' });
  for (let i = 0; i < 1000; i++) keep('n' + i, 1);
  assert.throws(() => seen('a'), { code: 'NOT_FOUND' });
  assert.equal(seen('n999'), 1);
  runs.keep({ type: 'scenarioReset', run: 'n999' }, {}, 'ann');
  assert.throws(() => seen('n999'), { code: 'NOT_FOUND' });
});

test('session runs are private, replayable, gated by the module and never write', async t => {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-run-'));
  const root = path.join(base, 'root');
  const catalog = world({ flows: [refund, desk, talk], records: [policy] });
  const docs = [...catalog.definitions(), ...['refund', 'desk', 'talk'].flatMap(id => [catalog.get(id), ...catalog.children(id)]),
    policy];
  const write = d => {
    const file = path.join(root, pathFor(d));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(d));
  };
  docs.forEach(write);
  const profile = { principal: 'editor', roots: { demo: root }, allowedCategories: '*', allowedFields: '*',
    audiences: '*', operations: ['read', 'preview', 'commit'], epoch: 1 };
  const sessions = [];
  t.after(async () => {
    await Promise.all(sessions.map(s => s.close()));
    fs.rmSync(base, { recursive: true, force: true });
  });
  const open = async scope => {
    const session = await openSession(root, scope, { cacheDir: path.join(base, 'index') });
    sessions.push(session);
    await session.ready();
    return session;
  };
  const session = await open(profile);
  const ask = q => session.query({ fresh: true, ...q });
  const snapshot = () => fs.readdirSync(root, { recursive: true }).filter(n => n.endsWith('.md')).sort()
    .map(n => [n, fs.readFileSync(path.join(root, n), 'utf8')]);
  const before = snapshot();

  const checked = await ask({ type: 'scenarioValidate', flow: ref('desk') });
  assert.deepEqual([checked.valid, Object.keys(checked.flows).sort()], [true, ['desk', 'talk']]);
  const started = await ask({ type: 'scenarioStart', flow: ref('desk') });
  assert.equal(started.run.status, 'waiting_choice');
  assert.equal(started.state, undefined);
  const choose = { type: 'scenarioChoose', run: started.run.id, eventId: 'c1', step: started.run.step, choice: 'open' };
  const chosen = await ask(choose);
  assert.equal(chosen.run.output.caseId, 'R-1');
  assert.equal((await ask(choose)).run.trace.length, chosen.run.trace.length);
  assert.equal((await ask({ type: 'scenarioInspect', run: started.run.id })).run.status, 'completed');
  const again = await ask({ type: 'scenarioRestart', run: started.run.id });
  assert.deepEqual([again.run.status, again.run.trace.length], ['waiting_choice', 1]);
  assert.notEqual(again.run.id, started.run.id);
  await ask({ type: 'scenarioReset', run: started.run.id });
  await assert.rejects(ask({ type: 'scenarioInspect', run: started.run.id }), { code: 'NOT_FOUND' });
  assert.deepEqual(snapshot(), before);

  // A process runs for a record of this project, and for nothing else.
  for (const subject of [ref('gone'), ref('policy'), { project: 'elsewhere', id: 'eu' }]) {
    await assert.rejects(ask({ type: 'scenarioStart', flow: ref('desk'), subject }), { code: 'NOT_FOUND' });
  }
  assert.equal((await ask({ type: 'scenarioStart', flow: ref('desk'), subject: ref('eu') })).run.status, 'waiting_choice');

  // A policy the caller cannot read is unknown, not a failed comparison.
  const limited = await open({ ...profile, principal: 'support', operations: ['read'],
    allowedCategories: ['scenario', 'step'] });
  const hidden = await limited.query({ type: 'scenarioStart', flow: ref('refund'), fresh: true,
    inputs: { orderId: 'A1', age: 1 } });
  assert.deepEqual([hidden.run.status, hidden.run.step], ['waiting_input', 'refund-window']);
  await assert.rejects(limited.query({ type: 'scenarioInspect', run: again.run.id }), { code: 'NOT_FOUND' });

  const off = await ask({ type: 'features', set: { scenarios: false } });
  const diff = await session.preview(off.ops, await session.ready());
  await session.commit(diff.reviewId);
  await session.ready();
  const stopped = await ask({ type: 'scenarioChoose', run: again.run.id, eventId: 'c9', step: again.run.step, choice: 'open' });
  assert.deepEqual([stopped.run.status, stopped.run.stop], ['stopped', 'FEATURE_DISABLED']);
  await assert.rejects(ask({ type: 'scenarioStart', flow: ref('desk') }), { code: 'FEATURE_DISABLED' });
});

test('a step keeps its speaker, and a reference elsewhere is left out', () => {
  const { compileFlow } = require('../core/scenarios/definition.cjs');
  const speak = speaker => flow('talk', {}, [step('a', { type: 'start', speaker }, to('b')), step('b', { type: 'end' })]);
  const of = speaker => compileFlow(ref('talk'), world({ flows: [speak(speaker)], people: [{ id: 'ann' }] })).flows.talk.steps['talk-a'].speaker;
  assert.deepEqual(of(ref('ann')), ref('ann'));
  assert.deepEqual([of(undefined), of('ann'), of({ project: 'other', id: 'ann' }), of({ project: 'demo', id: 7 })], [undefined, undefined, undefined, undefined]);
});

test('an assumed value of the wrong kind is reported before the first run', () => {
  const act = simulate => compileFlow(ref('act'), world({ flows: [flow('act', { variables: [{ key: 'told', type: 'boolean' }] }, [
    step('a', { type: 'start' }, to('b')), step('b', { type: 'action', action: { name: 'Tell', simulate } }, to('c')), step('c', { type: 'end' })])] }));
  const codes = simulate => act(simulate).issues.map(i => [i.code, i.step ?? i.node, i.detail].filter(Boolean));
  assert.deepEqual(act({ told: true }).issues, []);
  assert.equal(act({ told: { value: true } }).valid, false);
  assert.equal(codes({ told: { value: true } })[0][0], 'WRONG_VALUE');
  assert.equal(codes({ other: 1 })[0][0], 'UNDECLARED_VARIABLE');
});

test('a rehearsal may skip what the process needs first, a real run may not', () => {
  const requires = { op: 'eq', left: { value: 1 }, right: { value: 2 } };
  const catalog = world({ flows: [flow('gate', { requires }, [step('a', { type: 'start' }, to('b')), step('b', { type: 'end' })])] });
  const status = (mode, force) => startRun(compileFlow(ref('gate'), catalog), undefined, {}, mode, { catalog, force }).status;
  assert.deepEqual([status('simulation'), status('simulation', true), status('interactive', true)], ['blocked', 'completed', 'blocked']);
});
