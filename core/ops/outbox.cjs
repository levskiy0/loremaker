// Reviewed commands. Nothing here sends without an explicit confirmation of
// the exact stored payload, and nothing is ever sent a second time.
const { createHash, randomUUID } = require('node:crypto');
const { actionSchema } = require('./provider.cjs');

const fail = code => { throw Object.assign(new Error(code), { code }); };
const stable = value => Array.isArray(value) ? '[' + value.map(stable).join(',') + ']'
  : value && typeof value === 'object'
    ? '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}'
    : JSON.stringify(value);
const digestOf = action => createHash('sha256').update(stable(action)).digest('hex');
const sending = new Set();
function alive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

function createOutbox({ db, project, provider, check, version, now = Date.now }) {
  const read = db.prepare('SELECT state,record FROM actions WHERE id=?');
  const insert = db.prepare('INSERT INTO actions VALUES (?,?,?,?)');
  const update = db.prepare('UPDATE actions SET state=?, record=? WHERE id=? AND state=?');
  const note = db.prepare('INSERT INTO audit VALUES (?,?,?,?,?)');
  const trail = db.prepare('SELECT at,actor,event,digest FROM audit WHERE action=? ORDER BY rowid');
  const inflight = new Set();

  function grant() {
    try { check(); }
    catch { fail('FORBIDDEN'); }
  }
  function getAction(id) {
    const row = read.get(id);
    if (!row) fail('NOT_FOUND');
    return { ...JSON.parse(row.record), id, state: row.state, audit: trail.all(id).map(a => ({ ...a })) };
  }
  // Compare and set, so a second click or a second host loses the race.
  function move(current, state, actor, event, changes = {}) {
    const { audit, id, state: from, ...record } = current;
    const next = { ...record, ...changes, updated: now() };
    if (!update.run(state, JSON.stringify(next), id, from).changes) return false;
    note.run(id, next.updated, actor, event, next.digest);
    return true;
  }

  // A dispatch whose process died may or may not have been delivered.
  for (const { id } of db.prepare("SELECT id FROM actions WHERE state='dispatching'").all()) {
    const current = getAction(id);
    if (sending.has(id) || current.pid !== process.pid && alive(current.pid)) continue;
    move(current, 'unknown', 'host', 'interrupted');
  }

  async function prepare(input) {
    const parsed = actionSchema.safeParse(input);
    if (!parsed.success) fail('INVALID_ACTION');
    const source = await provider(parsed.data.provider);
    const { action, effect, idempotent } = source.validate(parsed.data);
    if (action.subject && action.subject.project !== project) fail('FORBIDDEN');
    return { source, action, effect, idempotent, digest: digestOf(action) };
  }

  async function stageAction(input, actor, run) {
    grant();
    const { action, effect, idempotent, digest } = await prepare(input);
    grant();
    const id = 'cmd-' + randomUUID();
    const created = now();
    insert.run(id, 'pending', created, JSON.stringify({ action, effect, idempotent, digest, actor, created,
      updated: created, ...run && { run } }));
    note.run(id, created, actor, 'staged', digest);
    return getAction(id);
  }
  async function reviseAction(id, input, actor) {
    grant();
    const { action, effect, idempotent, digest } = await prepare(input);
    const current = getAction(id);
    if (current.state !== 'pending' || !move(current, 'pending', actor, 'revised',
      { action, effect, idempotent, digest })) fail('CONFLICT');
    return getAction(id);
  }
  function rejectAction(id, actor) {
    grant();
    const current = getAction(id);
    if (current.state !== 'pending' || !move(current, 'rejected', actor, 'rejected')) fail('CONFLICT');
    return getAction(id);
  }

  async function deliver(id, digest, actor) {
    grant();
    let current = getAction(id);
    if (digest !== current.digest) fail('REVIEW_REQUIRED');
    // Already decided: report the delivery, never repeat it.
    if (current.state !== 'pending') return current;
    const checked = await prepare(current.action);
    if (checked.digest !== digest) fail('REVIEW_REQUIRED');
    const { subject, expectedVersion } = checked.action;
    if (subject && await version(subject) !== expectedVersion) fail('STALE_VERSION');
    grant();
    current = getAction(id);
    if (digest !== current.digest) fail('REVIEW_REQUIRED');
    // Persist the intent before the first byte leaves the host.
    if (current.state !== 'pending' || !move(current, 'dispatching', actor, 'confirmed',
      { pid: process.pid })) return getAction(id);
    sending.add(id);
    let state, changes;
    try {
      const reply = await checked.source.dispatch(checked.action, id);
      state = reply.state;
      changes = { ...reply.receipt && { receipt: reply.receipt } };
    } catch (error) {
      state = error.delivery === 'not_sent' ? 'failed' : 'unknown';
      changes = { error: error.code || 'UNAVAILABLE' };
    } finally { sending.delete(id); }
    // A definite reply also wins over another host's "interrupted" mark.
    current = getAction(id);
    if (['dispatching', 'unknown'].includes(current.state)) move(current, state, 'host', state, changes);
    return getAction(id);
  }
  function confirmAction(id, digest, actor) {
    const work = deliver(id, digest, actor);
    inflight.add(work);
    return work.finally(() => inflight.delete(work));
  }

  // Ask what happened to the same key. This never dispatches.
  async function reconcile(id, actor = 'host') {
    grant();
    const current = getAction(id);
    if (current.state !== 'unknown') return current;
    const source = await provider(current.action.provider);
    if (!source.status) return { ...current, lookup: false };
    const reply = await source.status(id);
    grant();
    if (reply.state !== 'unknown') {
      move(getAction(id), reply.state, actor, 'reconciled', reply.receipt ? { receipt: reply.receipt } : {});
    }
    return { ...getAction(id), lookup: true };
  }
  function resolveAction(id, outcome, actor) {
    grant();
    const current = getAction(id);
    if (!['succeeded', 'failed'].includes(outcome) || current.state !== 'unknown' ||
        !move(current, outcome, actor, 'resolved')) fail('CONFLICT');
    return getAction(id);
  }

  function listActions({ states, offset = 0, limit = 50 } = {}) {
    const where = states ? 'WHERE state IN (SELECT value FROM json_each(?))' : '';
    const args = states ? [JSON.stringify(states)] : [];
    const total = db.prepare('SELECT count(*) AS n FROM actions ' + where).get(...args).n;
    const items = db.prepare(`SELECT id FROM actions ${where} ORDER BY created DESC, id LIMIT ? OFFSET ?`)
      .all(...args, limit, offset).map(row => getAction(row.id));
    return { items, total, next: offset + items.length < total ? String(offset + items.length) : null };
  }
  const bound = db.prepare("SELECT id FROM actions WHERE record->>'$.run.runId'=? ORDER BY created, id");
  const runActions = runId => bound.all(runId).map(row => getAction(row.id));
  const settle = () => Promise.allSettled([...inflight]);
  return { stageAction, reviseAction, rejectAction, confirmAction, reconcile, resolveAction, getAction, listActions,
    runActions, authorize: grant, settle };
}

module.exports = { createOutbox, digestOf };
