const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, validateExpr, recordContext } = require('../core/scenarios/conditions.cjs');
const { compileFlow } = require('../core/scenarios/definition.cjs');
const { world, flow, step, to, choice, ref } = require('./domain-fixtures.cjs');

const money = { key: 'amount', type: 'decimal', unit: 'USD' };
const over = limit => ({ op: 'gt', left: { input: 'amount' }, right: { value: limit, type: 'decimal', unit: 'USD' } });
const context = (variables, catalog = world(), subject) =>
  recordContext(catalog, { variables, declarations: [money], subject });

test('threshold, missing data and cycles', () => {
  const comparisons = ['50000.00', '65000.00', '70000'].map(limit => evaluate(over(limit), context({ amount: '65000' })));
  assert.deepEqual(comparisons, ['true', 'false', 'false']);
  const reasons = [];
  const missing = evaluate(over('1'), context({}), reasons);
  assert.deepEqual(reasons, [{ input: 'amount' }]);
  const wrongUnit = evaluate(over('1'), context({ amount: { value: '65000', unit: 'EUR' } }));
  const unresolved = evaluate({ op: 'gt', left: { field: { ref: ref('nobody'), path: 'level' } }, right: { value: 1 } },
    context({}));
  assert.deepEqual([missing, wrongUnit, unresolved], ['unknown', 'unknown', 'unknown']);
  // Past the safe integer range and past binary precision.
  assert.equal(evaluate(over('65000.00000000000000001'), context({ amount: '65000.00000000000000002' })), 'true');
});

test('all and any never turn unknown into false', () => {
  const yes = { op: 'eq', left: { value: 1 }, right: { value: 1 } };
  const no = { op: 'eq', left: { value: 1 }, right: { value: 2 } };
  const maybe = over('1');
  const all = of => evaluate({ op: 'all', of }, context({}));
  const any = of => evaluate({ op: 'any', of }, context({}));
  assert.deepEqual([all([yes, maybe]), all([maybe, no]), any([no, maybe]), any([maybe, yes])],
    ['unknown', 'false', 'unknown', 'true']);
});

test('typed fields: needs_review and hidden sources are unknown', () => {
  const catalog = world({ people: [{ id: 'ann', attributes: { level: 3 } }, { id: 'bob', attributes: { level: 'high' } }] });
  const atLeast = id => evaluate({ op: 'gte', left: { field: { ref: ref(id), path: 'level' } }, right: { value: 3 } },
    context({}, catalog));
  assert.deepEqual([atLeast('ann'), atLeast('bob')], ['true', 'unknown']);
  const hidden = { ...catalog, get: id => id === 'ann' ? undefined : catalog.get(id) };
  assert.equal(evaluate({ op: 'gte', left: { field: { ref: 'subject', path: 'level' } }, right: { value: 1 } },
    context({}, hidden, ref('ann'))), 'unknown');
});

test('expressions are an allowlisted, bounded tree', () => {
  const declarations = [money, { key: 'note', type: 'text' }];
  const codes = expr => validateExpr(expr, declarations).map(i => i.code);
  assert.deepEqual(codes(over('1')), []);
  assert.deepEqual(codes({ op: 'eval', code: 'process.exit()' }), ['UNKNOWN_OPERATOR']);
  assert.deepEqual(codes({ op: 'gt', left: { input: 'typo' }, right: { value: 1 } }), ['UNDECLARED_INPUT']);
  assert.deepEqual(codes({ op: 'gt', left: { input: 'note' }, right: { value: 'a' } }), ['TYPE_MISMATCH']);
  let deep = over('1');
  for (let i = 0; i < 8; i++) deep = { op: 'all', of: [deep] };
  assert.deepEqual(codes(deep), ['EXPRESSION_LIMIT']);
  assert.deepEqual(codes({ op: 'all', of: Array(65).fill(over('1')) }), ['EXPRESSION_LIMIT']);
});

test('flow structure, loops and recursive calls', () => {
  const retry = flow('retry', { inputs: [{ key: 'id', type: 'text' }] }, [
    step('start', { type: 'start' }, to('ask')),
    step('ask', { type: 'input', inputs: ['id'] }, to('check')),
    step('check', { type: 'condition', when: { op: 'eq', left: { input: 'id' }, right: { value: 'R-1' } } },
      to('done', 'true'), to('ask', 'false')),
    step('done', { type: 'end' })
  ]);
  const compile = (flows, id) => compileFlow(ref(id), world({ flows }));
  const nonRecursiveInputLoop = compile([retry], 'retry');
  assert.deepEqual(nonRecursiveInputLoop.issues, []);
  assert.equal(nonRecursiveInputLoop.valid, true);

  const call = (id, next) => flow(id, {}, [
    step('start', { type: 'start' }, to('call')),
    step('call', { type: 'subscenario', call: ref(next) }, to('done')),
    step('done', { type: 'end' })
  ]);
  const cycle = compile([call('a', 'b'), call('b', 'a')], 'a');
  assert.ok(cycle.issues.some(x => x.code === 'RECURSIVE_CALL'));

  const twoStarts = compile([flow('two', {}, [
    step('one', { type: 'start' }, to('done')), step('two', { type: 'start' }, to('done')),
    step('done', { type: 'end' })
  ])], 'two');
  assert.equal(twoStarts.valid, false);
  assert.ok(twoStarts.issues.some(x => x.code === 'DUPLICATE_START'));

  const broken = compile([flow('broken', {}, [
    step('start', { type: 'start' }, to('spin')),
    step('spin', { type: 'condition', when: over('1') }, to('start', 'true')),
    step('menu', { type: 'choice' }, choice('gone', 'a'), choice('done', 'a')),
    step('done', { type: 'end' })
  ])], 'broken');
  const codes = broken.issues.map(x => x.code);
  for (const code of ['MISSING_OUTCOME', 'UNCONDITIONAL_LOOP', 'UNREACHABLE', 'UNKNOWN_TARGET', 'DUPLICATE_BRANCH',
    'INVALID_EXPRESSION']) assert.ok(codes.includes(code), code);
});

test('subscenario mappings are typed', () => {
  const child = flow('child', { inputs: [{ key: 'order', type: 'text', required: true }], outputs: [{ key: 'n', type: 'integer' }] },
    [step('start', { type: 'start' }, to('done')), step('done', { type: 'end' })]);
  const parent = (inputs, outputs) => compileFlow(ref('parent'), world({ flows: [child,
    flow('parent', { inputs: [{ key: 'amount', type: 'integer' }] }, [
      step('start', { type: 'start' }, to('call')),
      step('call', { type: 'subscenario', call: ref('child'), inputs, outputs }, to('done')),
      step('done', { type: 'end' })
    ])] })).issues.map(x => x.code);
  assert.deepEqual(parent({}, {}), ['MISSING_INPUT_MAPPING']);
  assert.deepEqual(parent({ order: { input: 'amount' } }, {}), ['TYPE_MISMATCH']);
  assert.deepEqual(parent({ order: { value: 'A' }, x: { value: 1 } }, { n: 'nowhere' }),
    ['UNKNOWN_INPUT', 'UNDECLARED_VARIABLE']);
  assert.deepEqual(parent({ order: { value: 'A' } }, { n: 'amount' }), []);
});
