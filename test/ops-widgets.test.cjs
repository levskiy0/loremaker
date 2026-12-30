const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');

const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const ref = id => ({ project: 'shop', id });
const entry = (id, data) => doc('entity', id, { category: 'ledger', attributes: data });
const expense = (id, amount, date, extra) => entry(id, { direction: 'expense', amount, date, ...extra });
const dashboard = widgets => doc('sheet', 'books', { name: 'Accounting', view: { mode: 'dashboard', widgets } });
const flow = { id: 'flow', kind: 'sum', binding: { category: 'ledger' }, field: 'amount', group: 'direction' };

function fixture(t, extra = []) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-widgets-'));
  const root = path.join(base, 'root');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  const sessions = [];
  t.after(async () => {
    await Promise.all(sessions.map(s => s.close()));
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  const docs = [
    doc('project', 'shop', {}),
    doc('category', 'people', {}),
    doc('category', 'ledger', { attributes: [
      { key: 'direction', name: 'Direction', type: 'enum', options: [{ key: 'income', name: 'Income' }, { key: 'expense', name: 'Expense' }] },
      { key: 'amount', name: 'Amount', type: 'decimal', unit: 'USD' },
      { key: 'date', name: 'Date', type: 'date' },
      { key: 'status', name: 'Status', type: 'enum', options: ['review', 'approved', 'rejected'] },
      { key: 'owner', name: 'Owner', type: 'reference', target: 'people' }
    ] }),
    doc('entity', 'ann', { category: 'people', name: 'Ann' }),
    entry('sale', { direction: 'income', amount: '1000.10', date: '2026-11-03', status: 'approved', owner: ref('ann') }),
    expense('rent', '400.05', '2026-11-30', { status: 'approved' }),
    expense('hosting', '0.20', '2026-12-01', { status: 'review', owner: ref('ann') }),
    expense('unpriced', undefined, '2026-12-02', { status: 'review' }),
    ...extra
  ];
  for (const d of docs) {
    if (d.attributes && !Array.isArray(d.attributes)) d.attributes = JSON.parse(JSON.stringify(d.attributes));
    const file = path.join(root, pathFor(d));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(d));
  }
  const profile = { principal: 'owner', roots: { shop: root }, operations: ['read', 'preview', 'commit'],
    allowedCategories: '*', allowedFields: '*', audiences: '*', epoch: 1 };
  async function open(scope = profile) {
    const session = await require('../core/session.cjs').openSession(root, scope, { cacheDir: path.join(base, 'index') });
    sessions.push(session);
    await session.ready();
    return session;
  }
  return { root, profile, open };
}

test('money sums and monthly trends are exact and report missing values', async t => {
  const session = await fixture(t).open();
  const run = widget => session.query({ type: 'widget', widget });
  const sum = await run(flow);
  assert.equal(sum.state, 'ok');
  assert.equal(sum.total, 4);
  assert.equal(sum.missing, 1);
  assert.equal(sum.unit, 'USD');
  assert.deepEqual(sum.buckets, [
    { key: 'income', label: 'Income', count: 1, sum: '1000.10' },
    { key: 'expense', label: 'Expense', count: 3, sum: '400.25' }]);
  assert.equal(sum.sum, '1400.35');
  const trend = await run({ ...flow, id: 'monthly', kind: 'trend', date: 'date' });
  assert.deepEqual(trend.buckets.map(b => [b.key, b.count, b.groups.map(g => [g.key, g.sum])]), [
    ['2026-11', 2, [['income', '1000.10'], ['expense', '400.05']]],
    ['2026-12', 2, [['expense', '0.20']]]]);
  const weekly = await run({ id: 'weekly', kind: 'trend', binding: { category: 'ledger' }, date: 'date', interval: 'week' });
  assert.deepEqual(weekly.buckets.map(b => [b.key, b.count]), [['2026-11-02', 1], ['2026-11-30', 3]]);
});

test('counts, statuses, lists, inbox and graph use the same scoped records', async t => {
  const session = await fixture(t).open();
  const binding = { category: 'ledger' };
  const run = (widget, page) => session.query({ type: 'widget', widget: { id: 'w', binding, ...widget }, ...page });
  const count = await run({ kind: 'count', predicate: { op: 'eq', field: 'status', value: 'review' },
    threshold: { warn: 2, critical: 5 } });
  assert.equal(count.total, 2);
  assert.equal(count.level, 'warn');
  const status = await run({ kind: 'status', group: 'status' });
  assert.deepEqual(status.buckets.map(b => [b.key, b.count]), [['review', 2], ['approved', 2], ['rejected', 0]]);
  const byOwner = await run({ kind: 'status', group: 'owner' });
  assert.deepEqual(byOwner.buckets, [{ key: 'ann', label: 'Ann', count: 2 }, { key: null, label: null, count: 2 }]);

  const list = { kind: 'list', columns: ['amount', 'owner'], sort: { field: 'amount', descending: true } };
  const first = await run(list, { limit: 3 });
  assert.deepEqual(first.items.map(i => i.ref.id), ['sale', 'rent', 'hosting']);
  assert.deepEqual(first.items[0].values, { amount: '1000.10', owner: { ref: ref('ann'), name: 'Ann' } });
  assert.equal(first.fields.amount.unit, 'USD');
  assert.equal(first.total, 4);
  const rest = await run(list, { limit: 3, cursor: first.next });
  assert.deepEqual(rest.items.map(i => i.ref.id), ['unpriced']);
  assert.equal(rest.next, null);

  const inbox = await run({ kind: 'approvals', field: 'status', pending: ['review'], columns: ['amount'],
    decisions: { approve: 'approved', reject: 'rejected' } });
  assert.deepEqual(inbox.items.map(i => [i.ref.id, i.values.status]), [['hosting', 'review'], ['unpriced', 'review']]);
  assert.equal(inbox.total, 2);
  const graph = await run({ kind: 'graph' });
  assert.equal(graph.items.length, 4);
});

test('amounts written with different precision add up to the cent, also below zero', async t => {
  const parts = { a: '0.5', b: '0.25', c: '3', d: '-10.125', e: '0.005' };
  const total = async order => {
    const rows = order.map((key, i) => entry('p' + i, { direction: 'income', amount: parts[key], date: '2025-01-0' + (i + 1), status: 'rejected' }));
    const session = await fixture(t, rows).open();
    const answer = await session.query({ type: 'widget', widget: { ...flow, predicate: { op: 'eq', field: 'status', value: 'rejected' } } });
    await session.close();
    return [answer.sum, answer.total, answer.missing];
  };
  for (const order of ['abcde', 'edcba', 'cbade']) assert.deepEqual(await total([...order]), ['-6.370', 5, 0]);
});

test('a list keeps records without a value at the end, in both directions, and says when there is more', async t => {
  const session = await fixture(t).open();
  const run = (descending, limit = 10) => session.query({ type: 'widget', limit,
    widget: { id: 'w', kind: 'list', binding: { category: 'ledger' }, columns: ['name', 'amount'], sort: { field: 'amount', descending } } });
  const up = await run(false), down = await run(true), part = await run(true, 2);
  assert.deepEqual(up.items.map(i => i.ref.id), ['hosting', 'rent', 'sale', 'unpriced']);
  assert.deepEqual(down.items.map(i => i.ref.id), ['sale', 'rent', 'hosting', 'unpriced']);
  assert.deepEqual(up.items[0].values, { name: 'hosting', amount: '0.20' });
  assert.deepEqual([up.complete, up.next, part.complete, !!part.next], [true, null, false, true]);
});

test('records without an amount stay last wherever they stood before, and the last full page ends the list', async t => {
  const blanks = [expense('a-blank', undefined, '2026-12-03'), expense('b-blank', undefined, '2026-12-04')];
  const session = await fixture(t, blanks).open();
  const widget = { id: 'w', kind: 'list', binding: { category: 'ledger' }, sort: { field: 'amount' } };
  const first = await session.query({ type: 'widget', limit: 3, widget });
  assert.deepEqual(first.items.map(i => i.ref.id), ['hosting', 'rent', 'sale']);
  const last = await session.query({ type: 'widget', limit: 3, widget, cursor: first.next });
  assert.deepEqual(last.items.map(i => i.ref.id).sort(), ['a-blank', 'b-blank', 'unpriced']);
  assert.deepEqual([last.next, last.complete], [null, true]);
});

test('groups without records show zero, a trend has its own total, and a date has to be a date', async t => {
  const session = await fixture(t).open();
  const run = widget => session.query({ type: 'widget', widget: { ...flow, ...widget } });
  const none = await run({ predicate: { op: 'eq', field: 'direction', value: 'income' } });
  assert.deepEqual(none.buckets.map(b => [b.key, b.count, b.sum]), [['income', 1, '1000.10'], ['expense', 0, '0']]);
  const trend = await run({ kind: 'trend', date: 'date' });
  assert.deepEqual([trend.sum, trend.missing, trend.unit], ['1400.35', 1, 'USD']);
  const wrong = await run({ kind: 'trend', date: 'status', field: undefined });
  assert.deepEqual([wrong.state, wrong.reason], ['unavailable', 'FIELD_TYPE']);
});

test('a reader without the right to a built-in field gets no numbers from it', async t => {
  const f = fixture(t), limited = await f.open({ ...f.profile, operations: ['read'], allowedFields: ['category', 'status'] });
  const answer = await limited.query({ type: 'widget', widget: { id: 'w', kind: 'list', binding: { category: 'ledger' }, columns: ['name'] } });
  assert.deepEqual([answer.state, answer.reason, answer.items], ['unavailable', 'FIELD', undefined]);
});

test('a dashboard about a saved group counts only its members', async t => {
  const group = doc('cohort', 'approved', { name: 'Approved', category: 'ledger', filter: { op: 'eq', field: 'status', value: 'approved' } });
  const session = await fixture(t, [group]).open();
  const answer = await session.query({ type: 'widget', widget: { ...flow, binding: { category: 'ledger', cohort: 'approved' } } });
  assert.deepEqual([answer.total, answer.sum], [2, '1400.15']);
});

test('own words in a link field are grouped as they are written', async t => {
  const f = fixture(t, [doc('category', 'ledger', { attributes: [{ key: 'owner', name: 'Owner', type: 'reference', target: 'people', open: true }] }),
    ...['sale', 'rent', 'hosting', 'unpriced'].map((id, i) => entry(id, { owner: [ref('ann'), 'Night shift', 'Night shift', undefined][i] }))]);
  const answer = await (await f.open()).query({ type: 'widget', widget: { id: 'w', kind: 'status', binding: { category: 'ledger' }, group: 'owner' } });
  assert.deepEqual(answer.buckets.map(b => [b.key, b.count]).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))),
    [['Night shift', 2], ['ann', 1], [null, 1]]);
});

test('a very long trend keeps its latest months and says that it was cut', async t => {
  const months = Array.from({ length: 130 }, (_, i) => expense('m' + i, '1', `${1990 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}-05`));
  const session = await fixture(t, months).open();
  const trend = await session.query({ type: 'widget', widget: { ...flow, kind: 'trend', date: 'date', group: undefined } });
  assert.equal(trend.buckets.length, 120);
  assert.equal(trend.buckets.at(-1).key, '2026-12');
  assert.equal(trend.truncated, true);
});

test('unavailable bindings keep the definition and never show partial numbers', async t => {
  const f = fixture(t);
  const session = await f.open();
  const run = widget => session.query({ type: 'widget', widget });
  for (const [widget, reason] of [[{ ...flow, binding: { category: 'gone' } }, 'CATEGORY'],
    [{ ...flow, field: 'salary' }, 'FIELD'], [{ ...flow, field: 'date' }, 'FIELD_TYPE']]) {
    const result = await run(widget);
    assert.deepEqual([result.state, result.reason, result.sum], ['unavailable', reason, undefined]);
  }
  await assert.rejects(run({ ...flow, endpoint: 'https://example.test' }), { code: 'INVALID_QUERY' });
  await assert.rejects(run({ id: 'x', kind: 'sum', binding: { category: 'ledger' } }), { code: 'INVALID_QUERY' });
  const limited = await f.open({ ...f.profile, operations: ['read'], allowedFields: ['name', 'category', 'status'] });
  const hidden = await limited.query({ type: 'widget', widget: flow });
  assert.deepEqual([hidden.state, hidden.reason], ['unavailable', 'FIELD']);
  const visible = await limited.query({ type: 'widget',
    widget: { id: 's', kind: 'status', binding: { category: 'ledger' }, group: 'status' } });
  assert.equal(visible.total, 4);
});

test('dashboard sheets are listed and read back, and an approval updates the numbers', async t => {
  const inbox = { id: 'inbox', kind: 'approvals', binding: { category: 'ledger' }, field: 'status', pending: ['review'],
    grid: { x: 0, y: 0, w: 4, h: 2 } };
  const session = await fixture(t, [dashboard([flow, inbox, { id: 'broken', kind: 'pie' }]),
    doc('sheet', 'map', { view: { mode: 'graph' } })]).open();
  const listed = await session.query({ type: 'dashboards' });
  assert.deepEqual(listed.items, [{ ref: ref('books'), name: 'Accounting' }]);
  const sheet = await session.query({ type: 'dashboard', ref: ref('books') });
  assert.deepEqual(sheet.widgets[1], inbox);
  assert.deepEqual(sheet.widgets[2], { id: 'broken', error: 'INVALID_WIDGET', definition: { id: 'broken', kind: 'pie' } });
  await assert.rejects(session.query({ type: 'dashboard', ref: ref('map') }), { code: 'NOT_FOUND' });

  const before = await session.query({ type: 'widget', widget: inbox });
  const item = await session.query({ type: 'get', ref: ref('hosting') });
  const file = fs.readFileSync(path.join(process.env.LORE_STATE_DIR, '..', 'root', item.file), 'utf8');
  assert.ok(file.includes('status: review'));
  const diff = await session.preview([{ op: 'put', doc: { ...item.header, body: '',
    attributes: { ...item.header.attributes, status: 'approved' } } }], item.revision);
  await session.commit(diff.reviewId);
  const deadline = Date.now() + 10000;
  let after;
  do {
    after = await session.query({ type: 'widget', widget: inbox }).catch(() => undefined);
    if (after?.total !== before.total) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  } while (Date.now() < deadline);
  assert.deepEqual([before.total, after.total], [2, 1]);
});

test('more records than one scan are still totalled exactly', async t => {
  const many = Array.from({ length: 1205 }, (_, n) => expense('n' + n, '1.01', '2026-10-01'));
  const session = await fixture(t, many).open();
  const sum = await session.query({ type: 'widget', widget: flow });
  assert.equal(sum.total, 1209);
  assert.equal(sum.buckets[1].sum, '1617.30');
});

test('connector widgets and live rows come only from sourced events', async t => {
  const f = fixture(t);
  const server = require('node:http').createServer((request, response) => response.end(JSON.stringify({ next: 'c',
    events: [{ eventId: 'e1', subject: ref('ann'), kind: 'mail.read', sourceTime: '2026-12-30T09:04:00Z', summary: 'Read 12' }] })));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  fs.mkdirSync(process.env.LORE_STATE_DIR, { recursive: true });
  fs.writeFileSync(path.join(process.env.LORE_STATE_DIR, 'connectors.json'), JSON.stringify({ [f.root]: [{ id: 'mail',
    type: 'http', endpoint: 'http://127.0.0.1:' + server.address().port, read: true, observations: ['mail.read'] }] }));
  const session = await f.open();
  const changed = new Promise(resolve => session.subscribe(event => event.opsChanged && resolve()));
  const agents = { id: 'agents', kind: 'list', binding: { connector: 'mail' } };
  const before = await session.query({ type: 'widget', widget: agents });
  assert.deepEqual([before.state, before.total], ['unknown', 0]);
  await changed;
  const after = await session.query({ type: 'widget', widget: agents });
  assert.deepEqual([after.state, after.items[0].summary, after.items[0].state], ['ok', 'Read 12', 'live']);
  const people = await session.query({ type: 'widget', widget: { id: 'p', kind: 'list', binding: { category: 'people' } } });
  assert.equal(people.items[0].live.summary, 'Read 12');
  const missing = await session.query({ type: 'widget', widget: { ...agents, binding: { connector: 'none' } } });
  assert.equal(missing.state, 'unavailable');
});

test('a broken connector file leaves data widgets working', async t => {
  const f = fixture(t);
  fs.mkdirSync(process.env.LORE_STATE_DIR, { recursive: true });
  fs.writeFileSync(path.join(process.env.LORE_STATE_DIR, 'connectors.json'), '{');
  const session = await f.open();
  const list = await session.query({ type: 'widget', widget: { id: 'l', kind: 'list', binding: { category: 'ledger' } } });
  assert.equal(list.items.length, 4);
  assert.deepEqual(await session.query({ type: 'connectors' }).then(r => [r.items, r.error]), [[], 'INVALID_CONFIG']);
});
