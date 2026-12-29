const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openLedger, createEvents } = require('../core/ops/events.cjs');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');

const ref = { project: 'shop', id: 'agent' };
const observation = (eventId, sequence, extra = {}) => ({ eventId, subject: ref, kind: 'mail.read', sequence,
  sourceTime: new Date(Date.UTC(2026, 11, 30, 9, sequence ?? 0)).toISOString(), summary: 'Read mail', ...extra });
const temp = t => {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-ops-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  return base;
};
function ledger(t, clock) {
  const db = openLedger(path.join(temp(t), 'ops', 'state.sqlite'));
  t.after(() => db.close());
  return { db, events: createEvents({ db, project: 'shop', now: () => clock.time }) };
}

test('replay a disconnected mailbox', async t => {
  const clock = { time: Date.UTC(2026, 11, 30, 10) };
  const { db, events } = ledger(t, clock);
  assert.equal(events.observe(ref, clock.time, 60000).state, 'unknown');
  const pages = [
    { events: [observation('e2', 2, { raw: 'SECRET' })], next: 'c1' },
    { events: [observation('e2', 2), observation('e1', 1)], next: 'c2' }
  ];
  const cursors = [], waits = [];
  let down = false, lastGood;
  const controller = new AbortController();
  const provider = { id: 'mail', async read(cursor) {
    cursors.push(cursor);
    if (down) throw Object.assign(new Error('UNAVAILABLE'), { code: 'UNAVAILABLE' });
    return { ...pages.shift(), lastSuccess: clock.time };
  } };
  await events.sync(provider, controller.signal, { sleep: async ms => {
    waits.push(ms);
    if (!down) lastGood = events.health('mail').lastSuccess;
    if (!pages.length) down = true;
    clock.time += ms;
    if (waits.length === 8) controller.abort();
  } });
  assert.deepEqual(cursors.slice(0, 4), [null, 'c1', 'c2', 'c2']);
  assert.deepEqual(waits, [30000, 30000, 30000, 60000, 120000, 240000, 300000, 300000]);
  assert.equal(db.prepare('SELECT count(*) n FROM events').get().n, 2);
  const offline = events.health('mail');
  assert.equal(offline.lastSuccess, lastGood);
  assert.equal(offline.error, 'UNAVAILABLE');
  assert.equal(events.observe(ref, clock.time, 60000).sequence, 2);
  const current = events.observe(ref, lastGood + 1000, 60000);
  assert.equal(current.state, 'disconnected');
  assert.equal(current.lastSuccess, lastGood);
  assert.equal(events.observe(ref, lastGood + 60001, 60000).state, 'stale');
  const stored = JSON.stringify(db.prepare('SELECT * FROM events').all());
  assert.ok(!stored.includes('SECRET'));

  // Late and duplicate deliveries never regress the current state.
  const late = events.ingest('mail', { events: [observation('e0', 0), observation('e2', 9)], next: 'c3' });
  assert.equal(late.accepted, 1);
  assert.equal(late.cursor, 'c3');
  assert.equal(events.observe(ref, clock.time, 60000).sequence, 2);

  events.sweep(clock.time + 31 * 86400000);
  assert.equal(events.observe(ref, clock.time, 60000).state, 'unknown');
  assert.equal(events.health('mail').cursor, 'c3');
});

test('ordering without sequences, foreign subjects, retention cap and lost history', t => {
  const clock = { time: Date.UTC(2026, 11, 30, 10) };
  const db = openLedger(path.join(temp(t), 'state.sqlite'));
  t.after(() => db.close());
  const events = createEvents({ db, project: 'shop', now: () => clock.time, limit: 3 });
  const at = (eventId, sourceTime) => observation(eventId, undefined, { sourceTime });
  const result = events.ingest('mail', { gap: true, next: null, events: [
    at('b', '2026-12-30T09:00:00Z'), at('a', '2026-12-30T09:00:00Z'), at('old', '2026-12-30T11:00:00+03:00'),
    observation('foreign', 1, { subject: { project: 'other', id: 'agent' } })] });
  assert.equal(result.accepted, 3);
  assert.equal(events.observe(ref, clock.time, 1).eventId, 'b');
  assert.equal(events.health('mail').gap, true);
  events.ingest('mail', { events: [observation('c', 4), observation('d', 5)], next: null });
  assert.equal(db.prepare('SELECT count(*) n FROM events').get().n, 3);
});

test('a session exposes observations and health without touching knowledge files', async t => {
  const base = temp(t), root = path.join(base, 'root');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  t.after(() => previous === undefined ? delete process.env.LORE_STATE_DIR : process.env.LORE_STATE_DIR = previous);
  for (const doc of [{ kind: 'project', id: 'shop', name: 'Shop' }, { kind: 'category', id: 'agents', name: 'Agents' },
    { kind: 'entity', id: 'agent', name: 'Mail agent', category: 'agents' }]) {
    const file = path.join(root, pathFor(doc));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc({ lore: 2, body: '', ...doc }));
  }
  const http = require('node:http').createServer((request, response) => response.end(
    JSON.stringify({ events: [observation('e1', 1)], next: 'c1' })));
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  t.after(() => { http.closeAllConnections(); http.close(); });
  const connectors = [{ id: 'mail', type: 'http', endpoint: 'http://127.0.0.1:' + http.address().port,
    read: true, observations: ['mail.read'] }];
  fs.mkdirSync(process.env.LORE_STATE_DIR, { recursive: true });
  fs.writeFileSync(path.join(process.env.LORE_STATE_DIR, 'connectors.json'), JSON.stringify({ [root]: connectors }));
  const profile = { principal: 'owner', roots: { shop: root }, operations: ['read'], allowedCategories: '*',
    allowedFields: '*', audiences: '*', epoch: 1 };
  const { openSession } = require('../core/session.cjs');
  const session = await openSession(root, profile, { cacheDir: path.join(base, 'index') });
  const changed = new Promise(resolve => session.subscribe(event => event.opsChanged && resolve()));
  await session.ready();
  const listed = await session.query({ type: 'connectors' });
  assert.equal(listed.items[0].id, 'mail');
  await changed;
  const seen = await session.query({ type: 'observations', refs: [ref, { project: 'shop', id: 'nobody' }] });
  assert.deepEqual(seen.items.map(item => item.state), ['live', 'unknown']);
  assert.equal(seen.items[0].summary, 'Read mail');
  await session.close();
  const limited = await openSession(root, { ...profile, allowedFields: ['name'] }, { cacheDir: path.join(base, 'index') });
  t.after(() => limited.close());
  await limited.ready();
  await assert.rejects(limited.query({ type: 'observations' }), { code: 'ACCESS_DENIED' });
  assert.ok(!fs.readdirSync(root, { recursive: true }).some(name => String(name).includes('sqlite')));
});
