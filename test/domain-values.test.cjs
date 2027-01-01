const { test } = require('node:test');
const assert = require('node:assert/strict');
const { compileFlow } = require('../core/scenarios/definition.cjs');
const { startRun, advance } = require('../core/scenarios/run.cjs');
const { reckon } = require('../core/scenarios/changes.cjs');
const { ref, to, choice, step, flow, world } = require('./domain-fixtures.cjs');

const variables = [
  { key: 'life', name: 'Your life', type: 'integer', value: 10, min: 0, max: 10 },
  { key: 'boss', name: 'Boss life', type: 'integer', value: 9, min: 0 },
  { key: 'charge', name: 'Charge', type: 'decimal', value: '1.5', unit: 'kJ' },
  { key: 'score', name: 'Score', type: 'integer', value: 0 }
];
const change = (key, op, by) => ({ key, op, by: typeof by === 'object' ? by : { value: by } });
// A fight: every round the boss strikes first, and the answer strikes back.
const fight = flow('fight', { variables }, [
  step('start', { type: 'start' }, to('round')),
  step('round', { type: 'choice', changes: [change('life', 'subtract', 3)] },
    choice('check', 'hit', { label: 'Strike', changes: [change('boss', 'subtract', 4), change('score', 'add', { input: 'boss' })] }),
    choice('check', 'rest', { label: 'Drink', changes: [change('life', 'set', 99)] }),
    choice('check', 'burn', { when: { op: 'gt', left: { input: 'charge' }, right: { value: '0', type: 'decimal', unit: 'kJ' } },
      changes: [change('boss', 'subtract', 20), change('charge', 'multiply', '0')] })),
  step('check', { type: 'condition', when: { op: 'lte', left: { input: 'boss' }, right: { value: 0 } } }, to('won', 'true'), to('round', 'false')),
  step('won', { type: 'end', result: 'won', changes: [change('score', 'multiply', 10)] })
]);
function runner(docs, root) {
  const catalog = world({ flows: [docs] });
  const context = { catalog, definition: compileFlow(ref(root), catalog), id: 'run-1' };
  let count = 0;
  return { context, issues: context.definition.issues,
    start: inputs => startRun(context.definition, undefined, inputs, 'simulation', context),
    answer: (run, payload, type = 'choice') => advance(run, { id: 'e' + ++count, step: run.step, type, payload }, context).run };
}

test('values start where the process says, change on steps and answers, and decide the way', () => {
  const r = runner(fight, 'fight');
  assert.deepEqual(r.issues, []);
  let run = r.start();
  // The step itself has struck, once.
  assert.deepEqual(run.variables, { life: 7, boss: 9, charge: '1.5', score: 0 });
  run = r.answer(run, 'hit');
  // A later change of the same answer sees the earlier one.
  assert.deepEqual(run.variables, { life: 4, boss: 5, charge: '1.5', score: 5 });
  run = r.answer(run, 'rest');
  // Never above the highest value. Then the next round strikes.
  assert.equal(run.variables.life, 7);
  run = r.answer(run, 'burn');
  assert.deepEqual([run.status, run.outcome, run.variables], ['completed', 'won', { life: 7, boss: 0, charge: '0', score: 50 }]);
  // The story tells what happened: what the step did, then what the answer did.
  assert.deepEqual(run.trace.filter(item => item.step === 'fight-round')[0].changes,
    [{ key: 'life', from: 10, to: 7 }, { key: 'boss', from: 9, to: 5 }, { key: 'score', from: 0, to: 5 }]);
  assert.deepEqual(run.trace.at(-1).changes, [{ key: 'score', from: 5, to: 50 }]);
  // An empty weapon offers no shot, and a new run begins anew.
  assert.deepEqual(r.start().choices.map(item => item.key), ['hit', 'rest', 'burn']);
  let empty = runner(flow('dry', { variables: [{ ...variables[2], value: '0' }, variables[1], variables[0], variables[3]] },
    [step('start', { type: 'start' }, to('round')), ...fight.slice(2).map((d, i) => step(['round', 'check', 'won'][i], d.step,
      ...d.relations.map(({ id, type, weight, target, outcome, ...extra }) => to(target.id.slice(6), outcome, extra))))]), 'dry');
  assert.deepEqual(empty.start().choices.map(item => item.key), ['hit', 'rest']);
});

test('a value nobody knows is asked for before the step goes on, and changes count once', () => {
  const r = runner(flow('pay', { variables: [{ key: 'sum', type: 'integer' }] }, [
    step('start', { type: 'start' }, to('add')),
    step('add', { type: 'input', inputs: ['sum'], changes: [change('sum', 'add', 5)] }, to('end')),
    step('end', { type: 'end' })]), 'pay');
  let run = r.start();
  assert.deepEqual([run.status, run.waiting.inputs.map(i => i.key)], ['waiting_input', ['sum']]);
  run = r.answer(run, { sum: 2 }, 'input');
  assert.deepEqual([run.status, run.variables], ['completed', { sum: 7 }]);
  // An answer cannot ask back, so a run that needs an unknown value there stops and says why.
  const stuck = runner(flow('stuck', { variables: [{ key: 'sum', type: 'integer' }] }, [
    step('start', { type: 'start' }, to('pick')),
    step('pick', { type: 'choice' }, choice('end', 'go', { changes: [change('sum', 'add', 1)] })),
    step('end', { type: 'end' })]), 'stuck');
  run = stuck.answer(stuck.start(), 'go');
  assert.deepEqual([run.status, run.stop, run.step], ['failed', 'UNKNOWN_VALUE', 'stuck-pick']);
});

test('an answer, an action and another process are counted with what they bring', () => {
  const round = runner(flow('dice', { variables: [{ key: 'roll', type: 'integer' }, variables[1]] }, [
    step('start', { type: 'start' }, to('ask')),
    step('ask', { type: 'input', inputs: ['roll'], changes: [change('boss', 'subtract', { input: 'roll' })] }, to('over')),
    step('over', { type: 'condition', when: { op: 'lte', left: { input: 'boss' }, right: { value: 0 } } }, to('end', 'true'), to('ask', 'false')),
    step('end', { type: 'end' })]), 'dice');
  let run = round.answer(round.start(), { roll: 2 }, 'input');
  // The second round counts with the second roll, not with the first one again.
  assert.deepEqual([run.status, run.variables.boss], ['waiting_input', 7]);
  run = round.answer(run, { roll: 5 }, 'input');
  assert.equal(run.variables.boss, 2);

  const hit = flow('hit', { outputs: [{ key: 'damage', type: 'integer' }] }, [step('start', { type: 'start' }, to('out')),
    step('out', { type: 'output', outputs: { damage: { value: 4 } } }, to('end')), step('end', { type: 'end' })]);
  const catalog = world({ flows: [hit, flow('duel', { variables: [{ key: 'dealt', type: 'integer' }, variables[1], variables[3]] }, [
    step('start', { type: 'start' }, to('call')),
    step('call', { type: 'subscenario', call: ref('hit'), outputs: { damage: 'dealt' }, changes: [change('boss', 'subtract', { input: 'dealt' })] }, to('act')),
    step('act', { type: 'action', action: { simulate: { dealt: 3 } }, changes: [change('score', 'add', { input: 'dealt' })] }, to('end')),
    step('end', { type: 'end' })])] });
  const context = { catalog, definition: compileFlow(ref('duel'), catalog), id: 'run-1' };
  assert.deepEqual(context.definition.issues, []);
  run = startRun(context.definition, undefined, {}, 'simulation', context);
  assert.deepEqual([run.status, run.variables], ['completed', { dealt: 3, boss: 5, score: 3 }]);
  assert.deepEqual(run.trace.filter(item => item.changes).map(item => [item.step, item.changes]),
    [['duel-call', [{ key: 'boss', from: 9, to: 5 }]], ['duel-act', [{ key: 'score', from: 0, to: 3 }]]]);
  assert.equal(run.completed.length, 1);
});

test('numbers are exact, rounded to what the value holds and kept inside its limits', () => {
  const at = (op, a, b, decl = { type: 'decimal' }) => reckon(op, a, b, decl);
  assert.equal(at('add', '0.1', '0.2'), '0.3');
  assert.equal(at('subtract', '1', '1.10'), '-0.1');
  assert.equal(at('multiply', '-1.5', '1.5'), '-2.25');
  assert.equal(at('set', '4', '7.50'), '7.5');
  assert.equal(at('add', '9007199254740993', '1'), '9007199254740994');
  assert.equal(at('multiply', 5, '1.5', { type: 'integer' }), 8);
  assert.equal(at('multiply', -5, '1.5', { type: 'integer' }), -8);
  assert.equal(at('add', 0.1, 0.2, { type: 'number' }), 0.3);
  assert.equal(at('subtract', 2, 5, { type: 'integer', min: 0 }), 0);
  assert.equal(at('add', '2', '5', { type: 'decimal', max: '6.5' }), '6.5');
  // Too large to keep exactly is no number at all.
  assert.equal(at('multiply', 9007199254740991, 2, { type: 'integer' }), undefined);
  assert.equal(at('multiply', '1' + '0'.repeat(30), '10', { type: 'decimal' }), undefined);
});

test('a change that cannot work is found before anybody plays', () => {
  const codes = (changes, decl = variables) => runner(flow('bad', { variables: decl }, [
    step('start', { type: 'start', changes }, to('end')), step('end', { type: 'end' })]), 'bad').issues.map(i => [i.code, i.step, i.detail]);
  const named = [...variables, { key: 'name', type: 'text', value: 'Ash' }];
  assert.deepEqual(codes([change('luck', 'add', 1)]), [['UNDECLARED_VARIABLE', 'bad-start', 'luck']]);
  assert.deepEqual(codes([change('life', 'divide', 1)]), [['INVALID_CHANGE', 'bad-start', 'life']]);
  assert.deepEqual(codes([{ key: 'life', op: 'add' }]), [['INVALID_CHANGE', 'bad-start', 'life']]);
  assert.deepEqual(codes([change('name', 'add', 1)], named), [['INVALID_CHANGE', 'bad-start', 'name']]);
  assert.deepEqual(codes([change('life', 'add', { input: 'name' })], named), [['INVALID_CHANGE', 'bad-start', 'life']]);
  assert.deepEqual(codes([change('life', 'add', { input: 'charge' })]), [['INVALID_CHANGE', 'bad-start', 'life']]);
  assert.deepEqual(codes([change('name', 'set', 'Mira')], named), []);
  assert.deepEqual(codes([change('name', 'set', 4)], named), [['INVALID_CHANGE', 'bad-start', 'name']]);
  assert.deepEqual(codes([change('life', 'add', 'many')]), [['INVALID_CHANGE', 'bad-start', 'life']]);
  assert.deepEqual(codes([change('mood', 'set', 'calm')], [{ key: 'mood', type: 'enum', options: ['angry'] }]), [['INVALID_CHANGE', 'bad-start', 'mood']]);
  assert.deepEqual(codes('many'), [['INVALID_CHANGE', 'bad-start', undefined]]);
  assert.deepEqual(codes([], [{ key: 'life', type: 'integer', value: 'many' }]), [['WRONG_START', undefined, 'life']]);
  assert.deepEqual(codes([], [{ key: 'life', type: 'integer', value: 5, max: 3 }]), [['WRONG_START', undefined, 'life']]);
  assert.deepEqual(codes([], [{ key: 'life', type: 'integer', min: 5, max: 3 }]), [['WRONG_START', undefined, 'life']]);
});

test('the story keeps the values of every moment', () => {
  const r = runner(fight, 'fight'), run = r.start();
  // What a line says is filled in by whoever shows it, with the values after the step did its work.
  assert.deepEqual(run.current.values, { life: 7, boss: 9, charge: '1.5', score: 0 });
  const next = r.answer(run, 'hit');
  assert.deepEqual([next.trace[1].values.boss, next.current.values.boss, next.current.values.life], [9, 5, 4]);
  assert.equal('values' in runner(flow('plain', {}, [step('start', { type: 'start' }, to('end')), step('end', { type: 'end' })]), 'plain').start().trace[0], false);
});
