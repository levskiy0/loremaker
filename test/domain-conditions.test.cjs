const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, validateExpr, recordContext, accepts } = require('../core/scenarios/conditions.cjs');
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

test('every type compares by its own rules', () => {
  const literal = (type, value, rest) => ({ value, type, ...rest });
  const is = (op, left, right) => evaluate({ op, left, right }, context({}));
  const table = (type, low, high) => ['eq', 'gt', 'gte', 'lt', 'lte'].map(op =>
    [is(op, literal(type, low), literal(type, high)), is(op, literal(type, low), literal(type, low))]);
  const ordered = [['false', 'true'], ['false', 'false'], ['false', 'true'], ['true', 'false'], ['true', 'true']];
  assert.deepEqual(table('integer', 9, 10), ordered);
  assert.deepEqual(table('date', '2026-09-30', '2026-10-01'), ordered);
  // The same moments written in two zones, where the text sorts the other way.
  assert.deepEqual(table('datetime', '2026-05-01T12:00:00+05:00', '2026-05-01T09:00:00Z'), ordered);
  assert.equal(is('eq', literal('datetime', '2026-05-01T12:00:00+05:00'), literal('datetime', '2026-05-01T07:00:00Z')), 'true');
  assert.deepEqual([is('eq', { value: 'a' }, { value: 'a' }), is('eq', { value: 'a' }, { value: 'b' }), is('gt', { value: 'b' }, { value: 'a' })],
    ['true', 'false', 'unknown']);
  assert.deepEqual([is('eq', { value: true }, { value: true }), is('eq', { value: true }, { value: false }), is('eq', { value: true }, { value: 'true' })],
    ['true', 'false', 'unknown']);
  assert.deepEqual([is('eq', { value: ref('ann') }, { value: ref('ann') }), is('eq', { value: ref('ann') }, { value: ref('bob') }),
    is('eq', { value: ref('ann') }, { value: { project: 'other', id: 'ann' } })], ['true', 'false', 'false']);
});

test('money needs the same currency, unless the other side takes any unit', () => {
  const than = (right, amount = { amount: '10.00', currency: 'USD' }) =>
    evaluate({ op: 'gte', left: { input: 'amount' }, right: { type: 'decimal', ...right } }, context({ amount }));
  assert.equal(than({ value: '10', unit: 'USD' }), 'true');
  assert.equal(than({ value: '10', unit: 'EUR' }), 'unknown');
  assert.equal(than({ value: '10' }), 'unknown');
  assert.equal(than({ value: '10', anyUnit: true }), 'true');
  assert.equal(than({ value: '10', unit: 'USD' }, { amount: '10.00', currency: 'EUR' }), 'unknown');
  assert.equal(than({ value: '10', unit: 'USD' }, { amount: 'ten', currency: 'USD' }), 'unknown');
});

test('a value is accepted only in its declared shape', () => {
  const ok = (decl, ...values) => values.map(value => accepts(decl, value));
  assert.deepEqual(ok({ type: 'integer', unit: 'day' }, { value: 3, unit: 'day' }, 3, { value: 3, unit: 'hour' }, { value: 3.5, unit: 'day' }), [true, true, false, false]);
  assert.deepEqual(ok({ type: 'enum', options: ['a', { key: 'b' }] }, 'a', 'b', 'c', 1), [true, true, false, false]);
  assert.deepEqual(ok({ type: 'enum', options: ['a'], open: true }, 'own', 1), [true, false]);
  assert.deepEqual(ok({ type: 'reference' }, ref('ann'), 'ann', { ...ref('ann'), extra: 1 }), [true, false, false]);
  assert.deepEqual(ok({ type: 'reference', open: true }, 'steel', ref('ann')), [true, true]);
  assert.deepEqual(ok({ type: 'boolean' }, true, 'true', null, undefined), [true, false, false, false]);
  assert.deepEqual(ok({ type: 'text' }, 'x', 1), [true, false]);
});

test('missing ranks and malformed trees stay unknown instead of failing', () => {
  const trained = { op: 'gte', left: { rank: { tree: ref('t'), node: 'fence' } }, right: { value: 2 } };
  const read = rank => evaluate(trained, recordContext(world(), { rank }));
  assert.deepEqual([read(), read(() => undefined), read(() => 1), read(() => 2)], ['unknown', 'unknown', 'false', 'true']);
  for (const expr of [null, 'x', { op: 'all' }, { op: 'all', of: [] }, { op: 'any', of: Array(65).fill(trained) }, { op: 'eq' },
    { op: 'eq', left: null, right: { value: 1 } }]) assert.equal(evaluate(expr, recordContext(world())), 'unknown', JSON.stringify(expr)?.slice(0, 40));
  assert.equal(evaluate({ op: 'eq', left: { input: 'ghost' }, right: { value: 1 } }, recordContext(world(), { variables: { ghost: 1 } })), 'unknown');
});

test('a finished process is known only for somebody', () => {
  const done = { op: 'eq', left: { completed: ref('first') }, right: { value: true } };
  const read = options => evaluate(done, recordContext(world(), options));
  assert.equal(read({}), 'unknown');
  assert.equal(read({ subject: ref('ann') }), 'false');
  assert.equal(read({ subject: ref('ann'), progress: { milestones: ['second'] } }), 'false');
  assert.equal(read({ subject: ref('ann'), progress: { milestones: ['second', 'first'] } }), 'true');
});

test('an operand says exactly one thing, and says it whole', () => {
  const codes = left => validateExpr({ op: 'eq', left, right: { value: 1 } }, []).map(i => i.code);
  const wrong = [{}, null, { value: 1, input: 'a' }, { input: 1 }, { value: NaN }, { value: 'x', type: 'integer' },
    { completed: 'first' }, { rank: { tree: ref('t') } }, { rank: { tree: 't', node: 'n' } },
    { field: 'level' }, { field: { ref: 'someone', path: 'level' } }, { field: { ref: 'subject' } }, { field: { ref: ref('ann'), path: 3 } }];
  for (const left of wrong) assert.deepEqual(codes(left), ['INVALID_OPERAND'], JSON.stringify(left));
  for (const left of [{ value: 2 }, { rank: { tree: ref('t'), node: 'n' } }, { field: { ref: 'subject', path: 'level' } },
    { field: { ref: ref('ann'), path: 'level' } }]) assert.deepEqual(codes(left), [], JSON.stringify(left));
  assert.deepEqual(codes({ completed: ref('first') }), ['TYPE_MISMATCH']);
  assert.deepEqual(validateExpr({ op: 'any', of: [] }), [{ code: 'EMPTY_CLAUSES' }]);
  // Seven groups around a comparison and 64 clauses in one group still fit.
  let deep = over('1');
  for (let i = 0; i < 7; i++) deep = { op: 'any', of: [deep] };
  assert.deepEqual(validateExpr(deep, [money]), []);
  assert.equal(evaluate(deep, context({ amount: '2' })), 'true');
  assert.equal(evaluate({ op: 'all', of: [deep] }, context({ amount: '2' })), 'unknown');
  assert.deepEqual(validateExpr({ op: 'all', of: Array(64).fill(over('1')) }, [money]), []);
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
