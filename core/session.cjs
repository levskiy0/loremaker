const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { z } = require('zod');
const { projectRoot } = require('./project.cjs');
const { read, sha, fingerprint, recover } = require('./v2/recovery.cjs');
const { parseDoc } = require('./v2/document.cjs');
const { isId } = require('./v2/value.cjs');
const { compileScope, fail } = require('./query/access.cjs');
const { acquire } = require('./session-pool.cjs');

const id = z.string().refine(isId);
const ref = z.strictObject({ project: id, id });
const cursor = z.string().max(128).nullable().optional();
const requestId = z.string().min(1).max(128);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const variant = (type, fields = {}) => z.strictObject({
  type: z.literal(type), requestId: requestId.optional(), fresh: z.boolean().optional(), ...fields
});
const querySchema = z.discriminatedUnion('type', [
  variant('manifest', { retry: z.boolean().optional() }),
  variant('page', {
    category: id.optional(), parent: id.nullable().optional(), ids: z.array(id).max(1000).optional(),
    seek: id.optional(), limit: z.int().positive().optional(), cursor
  }),
  variant('section', { ref, cursor }), variant('get', { ref }), variant('impact', { ref, cursor }),
  variant('neighbors', {
    ref, depth: z.int().min(1).max(3).optional(), direction: z.enum(['in', 'out', 'both']).optional(),
    minWeight: z.int().min(1).max(5).optional(), includeContainment: z.boolean().optional(),
    includeNavigation: z.boolean().optional(), cursor
  })
]);
const bodies = {
  preview: z.strictObject({ ops: z.array(z.unknown()).min(1).max(100), base: digest }),
  commit: z.strictObject({ reviewId: digest }), cancel: z.strictObject({ requestId })
};
const forbidden = ['scope', 'principal', 'roots', 'root', 'path', 'grant', 'epoch', 'allowedDocuments',
  'allowedFields', 'allowedCategories', 'operations', 'audiences'];
const publicCodes = new Set(['INDEX_PENDING', 'INDEX_FAILED', 'SESSION_FAILED', 'WORKER_FAILED', 'CLOSED',
  'ACCESS_DENIED', 'NOT_FOUND', 'INVALID_QUERY', 'ABORTED', 'CONFLICT', 'CURSOR_EXPIRED',
  'STALE_BASE', 'UNREVIEWED_PATCH', 'BUSY', 'ROOT_LIMIT']);
function checked(schema, value) {
  if (value && forbidden.some(key => Object.hasOwn(value, key))) fail('ACCESS_DENIED');
  const parsed = schema.safeParse(value);
  if (!parsed.success) fail('INVALID_QUERY');
  return parsed.data;
}

async function dispatch(session, operation, body, signal) {
  if (!session) fail('CLOSED');
  try {
    if (operation === 'query') return await session.query(body, signal);
    if (!Object.hasOwn(bodies, operation)) fail('INVALID_QUERY');
    const input = checked(bodies[operation], body);
    if (operation === 'preview') return await session.preview(input.ops, input.base);
    if (operation === 'commit') return await session.commit(input.reviewId);
    return { cancelled: session.cancel(input.requestId) };
  } catch (error) {
    fail(publicCodes.has(error.code) ? error.code : 'SESSION_FAILED');
  }
}

// Only the host picks a root. Do not fall through to a v1 snapshot after
// a malformed v2 marker, a pending writer or an identity change.
async function identify(input) {
  const root = await projectRoot(input);
  const lock = path.join(root, '.lore-write.lock');
  const locked = () => fs.lstatSync(lock, { throwIfNoEntry: false });
  if (locked() && await recover(root) === 'conflict') fail('INDEX_PENDING');
  const before = fingerprint(root);
  if (locked()) fail('INDEX_PENDING');
  const file = read(path.join(root, 'project.md'));
  if (!file) fail('NOT_FOUND');
  const doc = parseDoc('project.md', file.bytes);
  const after = fingerprint(root);
  if (locked() || before.id !== after.id || before.changed !== after.changed) fail('INDEX_PENDING');
  return doc ? { version: 2, root, project: doc.id, title: doc.name, hash: file.hash } : { version: 1, root };
}

async function openSession(input, profile, options) {
  return connect(await identify(input), profile, options);
}

// Explicitly choosing a local project in the editor creates a human grant.
// Programmatic sessions and restricted profiles never inherit this default.
function localSession(info, profile, options) {
  const { root, project } = info;
  return connect(info, profile === undefined ? {
    principal: 'local-editor', roots: { [project]: root }, operations: ['read', 'preview', 'commit'],
    allowedCategories: '*', allowedFields: '*', audiences: '*', epoch: 0
  } : profile, options);
}

async function connect(info, profile, options = {}) {
  const { root, project } = info;
  if (info.version !== 2) fail('INVALID_PROJECT');
  const state = process.env.LORE_STATE_DIR || path.join(os.homedir(), '.lore', 'state');
  const cacheDir = path.resolve(options.cacheDir || path.join(state, 'indexes', sha(JSON.stringify([root, project]))));
  const listeners = new Set(), requests = new Map();
  let closed, dormant, opening, scope, owner, broad, review, warmTimer, shared;
  function grant(operation = 'read', expected) {
    if (closed) fail('CLOSED');
    const raw = typeof profile === 'function' ? profile() : profile;
    // Retain one issued allowlist. A host may replace its profile or
    // revoke permissions in place, even while work is in flight.
    if (!scope || raw !== scope && (!raw || Object.keys(scope).some(key => !isDeepStrictEqual(raw[key], scope[key])) ||
        Object.hasOwn(raw, 'allowedDocuments') !== Object.hasOwn(scope, 'allowedDocuments'))) {
      const next = compileScope(raw);
      if (scope && typeof next.epoch === 'number' && next.epoch < scope.epoch) fail('ACCESS_DENIED');
      scope = next;
      owner = randomUUID();
      broad = scope.allowedCategories === '*' && scope.allowedFields === '*' && scope.audiences === '*' &&
        (!scope.allowedDocuments || scope.allowedDocuments[project] === '*');
      review = undefined;
      clearTimeout(warmTimer);
      if (!expected && shared && !dormant && !broad) {
        const token = owner;
        queueMicrotask(() => { if (owner === token) warm(); });
      }
    }
    if (!Object.hasOwn(scope.roots, project) || scope.roots[project] !== root || !scope.operations.includes('read') ||
        !scope.operations.includes(operation) || (expected && expected !== owner) ||
        (operation !== 'read' && !broad)) fail('ACCESS_DENIED');
    return owner;
  }
  grant();
  shared = await acquire({ root, project, cacheDir, hash: info.hash });
  const member = { notify, expire };
  shared.members.add(member);
  warm();
  // An idle pool releases its watcher, SQLite files and both workers.
  // Retain only the binding and event subscriptions until the next action.
  function expire() {
    dormant = true;
    clearTimeout(warmTimer);
    review = undefined;
    for (const ctrl of requests.values()) ctrl.abort();
    requests.clear();
  }
  async function reopen() {
    await shared.closing;
    const next = await identify(root);
    if (next.project !== project) fail('ACCESS_DENIED');
    grant();
    shared = await acquire({ root, project, cacheDir, hash: next.hash });
    if (closed) {
      if (!shared.members.size) await shared.close();
      fail('CLOSED');
    }
    shared.members.add(member);
    dormant = false;
  }
  function wake() {
    return opening ??= reopen().finally(() => { opening = undefined; });
  }
  async function close() {
    if (closed) return shared.closing;
    closed = true;
    expire();
    listeners.clear();
    shared.members.delete(member);
    if (!shared.members.size) await shared.close();
  }
  function status() {
    const { docs, title, diagnostics, ...value } = shared.status();
    if (broad && diagnostics?.length) value.diagnostics = diagnostics;
    if (broad && docs !== undefined) value.docs = docs;
    if (broad && title !== undefined) value.title = title;
    return value;
  }
  function notify(delta) {
    try {
      const token = grant();
      const event = status();
      if (delta?.complete && delta.revision === event.revision && event.complete) {
        if (broad) {
          for (const key of ['changedIds', 'removedIds', 'invalidatedIds']) {
            event[key] = delta[key].slice(0, 100);
            if (delta[key].length > 100) event.truncated = true;
          }
        }
        warm();
      }
      for (const fn of listeners) {
        grant('read', token);
        try { fn(event); } catch { /* One detached client cannot stop observation. */ }
      }
    } catch { /* Never publish an event under a revoked grant. */ }
  }
  function subscribe(fn) {
    grant();
    if (typeof fn !== 'function' || listeners.size >= 32) fail('BUSY');
    listeners.add(fn);
    return () => listeners.delete(fn);
  }
  async function work(query, signal, fresh, revision, token = owner) {
    const write = query.type === 'commit' || query.type === 'preview';
    const operation = write ? query.type : 'read';
    function check(underLock) {
      grant(operation, token);
      if (signal?.aborted) fail('ABORTED');
      if (underLock) return; // The commit worker checks the locked base.
      const current = shared.status();
      if (!current.revision || (fresh && !current.complete)) fail('INDEX_PENDING');
      if (current.revision !== revision) fail(write ? 'STALE_BASE' : 'INDEX_PENDING');
      return current;
    }
    const result = await shared.work({ query, owner: token, scope, signal, check, revision }, write);
    if (query.type === 'commit') {
      grant('commit', token);
      return result;
    }
    const current = check();
    if (write || query.type === 'warm') return result;
    if (result.revision !== revision) fail('INDEX_PENDING');
    return { ...result, stale: current.stale };
  }
  function warm() {
    if (broad || closed || dormant) return;
    const token = owner;
    let snapshot;
    try { snapshot = shared.status(); }
    catch { return; } // A removed root will fail the next foreground read.
    if (!snapshot.complete) return;
    const { revision } = snapshot;
    const prepare = stage => work({ type: 'warm', stage }, undefined, true, revision, token).catch(() => {});
    prepare('page');
    // Graph materialization must not delay the first viewport.
    clearTimeout(warmTimer);
    warmTimer = setTimeout(() => prepare('graph'), 500);
    warmTimer.unref();
  }
  async function ready(verify = false) {
    const token = grant();
    if (dormant) await wake();
    const revision = await shared.ready(verify);
    grant('read', token);
    return revision;
  }
  async function retry() {
    const token = grant();
    if (dormant) await wake();
    const revision = await shared.retry();
    grant('read', token);
    return revision;
  }
  async function query(input, signal) {
    const token = grant();
    if (signal?.aborted) fail('ABORTED');
    if (Array.isArray(input?.ids) && input.ids.length > 1000) fail('INVALID_QUERY');
    const { requestId, fresh, ...q } = checked(querySchema, input);
    const key = requestId ?? Symbol();
    if (key === 'index' || Buffer.byteLength(JSON.stringify(q)) > 1024 * 1024) fail('INVALID_QUERY');
    if (requests.size >= 32 || requests.has(key)) fail('BUSY');
    const controller = new AbortController();
    const abort = () => controller.abort();
    requests.set(key, controller);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      if (dormant) {
        await wake();
        if (q.type !== 'manifest') await shared.ready();
        grant('read', token);
      }
      shared.touch();
      let result;
      if (q.type === 'manifest') {
        if (q.retry) await retry();
        const current = status();
        if (fresh && !current.complete) fail('INDEX_PENDING');
        result = { version: 2, project, ...current };
      } else {
        const current = status();
        result = await work(q, controller.signal, fresh || !broad || current.complete, current.revision, token);
      }
      grant('read', token);
      if (controller.signal.aborted) fail('ABORTED');
      if (requestId) result.requestId = requestId;
      return result;
    } finally {
      signal?.removeEventListener('abort', abort);
      requests.delete(key);
    }
  }
  function cancel(key) {
    grant();
    if (key === 'index') return shared.cancel();
    const request = requests.get(key);
    request?.abort();
    return !!request;
  }
  async function preview(ops, base) {
    const token = grant('preview');
    checked(bodies.preview, { ops, base });
    if (Buffer.byteLength(JSON.stringify(ops)) > 16 * 1024 * 1024) fail('INVALID_QUERY');
    review = undefined;
    if (dormant) await ready();
    const diff = await work({ type: 'preview', ops }, undefined, true, base, token);
    if (!diff.counts.blocking) review = { reviewId: diff.reviewId, base };
    return diff;
  }
  async function commit(reviewId) {
    const token = grant('commit');
    checked(bodies.commit, { reviewId });
    if (reviewId !== review?.reviewId) fail('UNREVIEWED_PATCH');
    const { base } = review;
    review = undefined;
    return work({ type: 'commit', reviewId }, undefined, true, base, token);
  }
  return { query, preview, commit, subscribe, close, ready, retry, cancel, verify: () => ready(true) };
}

module.exports = { identify, openSession, localSession, dispatch };
