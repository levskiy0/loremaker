const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { z } = require('zod');
const { projectRoot } = require('./project.cjs');
const { watchTree } = require('./watch-tree.cjs');
const { read, sha, fingerprint, recover } = require('./v2/recovery.cjs');
const { parseDoc } = require('./v2/document.cjs');
const { isId } = require('./v2/value.cjs');
const { compileScope, fail } = require('./query/access.cjs');
const { searchFields } = require('./search/lexical.cjs');
const { contextFields } = require('./search/evidence.cjs');
const { createRegistry } = require('./workspace/registry.cjs');
const { sheetFields, sheetQuery } = require('./workspace/sheets.cjs');
const { schemaGraphFields } = require('./query/schema-graph.cjs');
const { assetFields, assetQuery, changes, changeAsset } = require('./assets/library.cjs');
const { acquire } = require('./session-pool.cjs');
const { createProposals } = require('./planning/proposals.cjs');
const { createRuns } = require('./scenarios/run.cjs');
const domains = [
  require('./templates/apply.cjs'),
  require('./scenarios/definition.cjs'),
  require('./scenarios/run.cjs'),
  require('./progression/tree.cjs')
];
const operations = require('./ops/service.cjs');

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
  variant('describe', { cursor, limit: z.int().min(1).max(100).optional() }),
  variant('object', { ref }),
  variant('plans', { cursor, limit: z.int().min(1).max(100).optional() }),
  variant('planReady', { planId: id, cursor, limit: z.int().min(1).max(100).optional(),
    state: z.enum(['ready', 'blocked', 'review', 'cyclic', 'done']).optional() }),
  variant('proposals', { cursor, limit: z.int().min(1).max(100).optional() }),
  variant('proposal', { proposalId: id }),
  variant('document', { ref }),
  variant('search', searchFields),
  variant('workspace', { cursor, limit: z.int().min(1).max(100).optional() }),
  variant('workspaceLabels', { refs: z.array(ref).max(50) }),
  variant('workspaceResolve', { ref, article: z.boolean().optional(), cursor }),
  variant('workspacePage', { project: id, text: z.string().max(256).optional(), cursor,
    limit: z.int().min(1).max(100).optional(), targets: z.array(id).max(100).optional() }),
  variant('workspaceDetach', { project: id }),
  variant('members', { cohort: z.unknown(), limit: z.int().positive().optional(), cursor }),
  variant('aggregate', { view: z.unknown() }),
  variant('widget', { widget: z.unknown(), cursor, limit: z.int().min(1).max(100).optional() }),
  variant('dashboards', { cursor }), variant('dashboard', { ref }), variant('version', { ref }),
  variant('schemaWindow', schemaGraphFields),
  ...Object.entries(assetFields).map(([type, fields]) => variant(type, fields)),
  ...Object.entries(sheetFields).map(([type, fields]) => variant(type, fields)),
  variant('definitions', {
    kind: z.enum(['category', 'type', 'relation', 'field', 'cohort']), text: z.string().max(256).optional(),
    ids: z.array(id).max(100).optional(), limit: z.int().min(1).max(100).optional(), cursor,
    role: z.enum(['scenario', 'step', 'tree', 'rank', 'start', 'transition', 'prerequisite', 'requires-completion']).optional()
  }),
  variant('editFields', { owner: id, link: id.optional(), keys: z.array(z.string()).max(50).optional(), source: id.optional(), ids: z.array(id).max(50).optional(), compact: z.boolean().optional(), seek: z.string().max(128 * 1024).optional(), cursor }),
  variant('faces', { ids: z.array(id).max(800), targets: z.array(id).max(100).optional() }),
  variant('definitionFields', { parent: id.optional(), bundles: z.array(id).max(100).optional(), cursor }),
  variant('context', contextFields),
  variant('rowLinks', { parents: z.array(id).max(50) }), variant('links', { ids: z.array(id).max(800) }),
  variant('around', { rest: z.enum(['all', 'linked', 'off']).optional(), all: z.array(id).max(200).optional(),
    linked: z.array(id).max(200).optional(), off: z.array(id).max(200).optional() }),
  variant('locateChild', { ref, category: id.optional(), descending: z.boolean().optional(), ordered: z.boolean().optional() }),
  variant('folders'),
  variant('page', {
    folder: id.nullable().optional(), children: z.boolean().optional(),
    related: id.optional(), exactName: z.string().max(4096).optional(),
    descending: z.boolean().optional(), ordered: z.boolean().optional(),
    category: id.optional(), parent: id.nullable().optional(), ids: z.array(id).max(1000).optional(),
    seek: id.optional(), limit: z.int().positive().optional(), cursor
  }),
  ...operations.variants(variant),
  variant('section', { ref, cursor }), variant('get', { ref }), variant('impact', { ref, cursor }),
  variant('neighbors', {
    ref, depth: z.int().min(1).max(3).optional(), direction: z.enum(['in', 'out', 'both']).optional(),
    minWeight: z.int().min(1).max(5).optional(), includeContainment: z.boolean().optional(),
    includeNavigation: z.boolean().optional(), cursor
  }),
  ...domains.flatMap(d => Object.entries(d.queries).map(([type, fields]) => variant(type, fields)))
]);
const bodies = {
  preview: z.strictObject({ ops: z.array(z.unknown()).min(1).max(100), base: digest,
    offset: z.int().nonnegative().optional(), limit: z.int().min(1).max(100).optional() }),
  commit: z.strictObject({ reviewId: digest }), cancel: z.strictObject({ requestId }),
  review: z.strictObject({ proposalId: id }), revert: z.strictObject({ proposalId: id }),
  decide: z.strictObject({ proposalId: id, digest, decision: z.enum(['approve', 'reject']) }),
  action: operations.decision,
  asset: changes
};
// Reads that need more than 'read'. The editor's human grant holds 'commit'.
const gates = {
  plans: ['plan', 'commit'], planReady: ['plan', 'commit'],
  proposals: ['propose', 'commit'], proposal: ['propose', 'commit'], document: ['propose', 'preview']
};
const forbidden = ['scope', 'principal', 'roots', 'root', 'path', 'grant', 'epoch', 'allowedDocuments',
  'allowedFields', 'allowedCategories', 'operations', 'audiences'];
const publicCodes = new Set(['INDEX_PENDING', 'INDEX_FAILED', 'SESSION_FAILED', 'WORKER_FAILED', 'CLOSED',
  'ACCESS_DENIED', 'NOT_FOUND', 'INVALID_QUERY', 'FILTER_LIMIT', 'ABORTED', 'CONFLICT', 'CURSOR_EXPIRED',
  'STALE_BASE', 'UNREVIEWED_PATCH', 'BUSY', 'ROOT_LIMIT',
  'ASSET_TYPE', 'ASSET_INVALID', 'ASSET_TOO_LARGE', 'HEADER_TOO_LARGE',
  'FORBIDDEN', 'INVALID_OP', 'INVALID_PROPOSAL', 'INVALID_CITATION',
  ...domains.flatMap(d => d.codes), ...operations.errorCodes]);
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
    if (operation === 'preview') return await session.preview(input.ops, input.base, { offset: input.offset, limit: input.limit });
    if (operation === 'commit') return await session.commit(input.reviewId);
    if (operation === 'review') return await session.review(input.proposalId);
    if (operation === 'revert') return await session.revert(input.proposalId);
    if (operation === 'decide') return await session.decide(input.proposalId, input.digest, input.decision);
    if (operation === 'action') return await session.action(input);
    if (operation === 'asset') return await session.asset(input);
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
    principal: 'local-editor', roots: { [project]: root }, operations: ['read', 'preview', 'commit', 'dispatch'],
    allowedCategories: '*', allowedFields: '*', audiences: '*', epoch: 0
  } : profile, options, profile === undefined);
}

async function connect(info, profile, options = {}, local = false) {
  const { root, project } = info;
  if (info.version !== 2) fail('INVALID_PROJECT');
  const state = process.env.LORE_STATE_DIR || path.join(os.homedir(), '.lore', 'state');
  const cacheDir = path.resolve(options.cacheDir || path.join(state, 'indexes', sha(JSON.stringify([root, project]))));
  if (options.registry && (!local || !options.registry.belongsTo(root, project))) fail('ACCESS_DENIED');
  const registry = options.registry ?? createRegistry(project, local, root);
  const listeners = new Set(), requests = new Map(), waits = new Set();
  const runs = createRuns();
  let idleWatch, idleTimer;
  let closed, dormant, opening, scope, owner, broad, review, warmTimer, shared;
  function grant(operation = 'read', expected) {
    if (closed) fail('CLOSED');
    let next;
    try {
      const raw = typeof profile === 'function' ? profile() : profile;
      // Compare against an immutable snapshot even if the provider mutates in place.
      if (!owner || raw !== scope && (!raw || Object.keys(scope).some(key => !isDeepStrictEqual(raw[key], scope[key])) ||
          Object.hasOwn(raw, 'allowedDocuments') !== Object.hasOwn(scope, 'allowedDocuments'))) {
        next = compileScope(raw);
        // A change of identity requires a new connection and new subscriptions.
        if (scope && (next.principal !== scope.principal ||
            typeof next.epoch === 'number' && next.epoch < scope.epoch)) fail('ACCESS_DENIED');
      }
    } catch {
      // Keep the previous principal and epoch as a floor, but retire all
      // outstanding capabilities even if the same profile later returns.
      owner = review = undefined;
      clearTimeout(warmTimer);
      registry.observe(profile);
      fail('ACCESS_DENIED');
    }
    if (next) {
      if (scope) registry.observe(profile, next);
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
  // Live state and commands cross document grants, so they need a full view.
  const ops = operations.createService({
    root, project, connectors: options.connectors, credentials: options.credentials,
    authorize(operation) { grant(operation); if (!broad) fail('ACCESS_DENIED'); },
    changed: () => notify({ opsChanged: true }),
    version: async target => (await query({ type: 'version', ref: target, fresh: true })).version
  });
  // Only a human decision reaches this. Queries and patches never send.
  async function action(input) {
    grant('dispatch');
    if (dormant) await ready();
    return ops.decide(checked(bodies.action, input), scope.principal);
  }
  const member = { notify, expire };
  shared = await acquire({ root, project, cacheDir, hash: info.hash, identify }, member);
  shared.members.add(member);
  const unsubscribe = registry.subscribe(() => notify({ workspaceChanged: true }));
  warm();
  // Release all SQLite connections at expiry. A subscribed binding keeps
  // a lightweight OS notification until the user acts or the source changes.
  function stopIdleWatch() {
    idleWatch?.close();
    idleWatch = undefined;
    clearTimeout(idleTimer);
    idleTimer = undefined;
  }
  function observeIdle() {
    if (!dormant || closed || !listeners.size || idleWatch || idleTimer) return;
    function schedule(ms) {
      if (!dormant || closed || !listeners.size || idleTimer) return;
      idleTimer = setTimeout(async () => {
        idleTimer = undefined;
        try { await ready(); }
        catch { schedule(60000); }
      }, ms);
      idleTimer.unref();
    }
    try {
      idleWatch = watchTree(root, name => {
        if (name?.split('/').some(part => part.startsWith('.'))) return;
        schedule(150);
      });
      idleWatch.onError(() => schedule(150));
    } catch { schedule(60000); }
  }
  function expire() {
    dormant = true;
    clearTimeout(warmTimer);
    review = undefined;
    for (const ctrl of requests.values()) ctrl.abort();
    requests.clear();
    observeIdle();
  }
  async function reopen() {
    await shared.closing;
    const next = await identify(root);
    if (next.project !== project) fail('ACCESS_DENIED');
    grant();
    shared = await acquire({ root, project, cacheDir, hash: next.hash, identify }, member);
    if (closed) {
      if (!shared.members.size) await shared.close();
      fail('CLOSED');
    }
    shared.members.add(member);
    stopIdleWatch();
    dormant = false;
  }
  function wake() {
    return opening ??= reopen().finally(() => { opening = undefined; });
  }
  async function close() {
    if (closed) return shared.closing;
    closed = true;
    unsubscribe();
    await ops.close();
    if (!options.registry) await registry.close();
    stopIdleWatch();
    expire();
    listeners.clear();
    shared.members.delete(member);
    if (!shared.members.size) await shared.close();
  }
  function status(reading = false) {
    const { docs, title, diagnostics, held: _, ...value } = shared.status(reading);
    if (broad && diagnostics?.length) value.diagnostics = diagnostics;
    if (broad && docs !== undefined) value.docs = docs;
    if (broad && title !== undefined) value.title = title;
    return value;
  }
  function notify(delta) {
    try {
      const token = grant();
      // A detached target also disappears from other idle views. Their
      // SQLite handles are closed, so this invalidation carries no snapshot.
      const event = delta?.workspaceChanged ?
        { workspaceChanged: true, state: 'workspace', complete: false, revision: null, stale: false } : status();
      if (delta?.opsChanged) {
        if (!broad) return;
        event.opsChanged = true;
      }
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
    observeIdle();
    return () => {
      listeners.delete(fn);
      if (!listeners.size) stopIdleWatch();
    };
  }
  // A transport can still await work between the session's last check
  // and sending bytes. Capture the current grant before dispatch.
  function deliveryGuard() {
    const token = grant();
    return () => grant('read', token);
  }
  async function work(query, signal, fresh, revision, token = owner, paths, permit) {
    const write = query.type === 'commit' || query.type === 'preview';
    // Proposals write under their own grant: 'propose' for drafts, 'commit' to decide.
    const operation = write ? permit ?? query.type : 'read';
    function check(underLock) {
      grant(operation, token);
      if (signal?.aborted) fail('ABORTED');
      if (underLock) return; // The gate separately checks watcher observations and the locked base.
      const current = shared.status(!write && broad && fresh !== true);
      if (!current.revision || (fresh && !current.complete && !current.held)) fail('INDEX_PENDING');
      if (current.revision !== revision) fail(write ? 'STALE_BASE' : 'INDEX_PENDING');
      return current;
    }
    // Only a host-created workspace session can supply continuation state.
    // Attach after strict query validation and strip it before returning.
    const cursors = options.cursors;
    if (cursors && (query.type === 'search' || query.type === 'section')) {
      query = { ...query, relay: { previous: query.cursor && cursors.get(query.cursor) } };
    }
    query = runs.attach(query, token);
    let result;
    try {
      result = await shared.work({ query, owner: token, scope, signal, check, revision, paths }, write);
    } finally {
      if (write) grant(operation, token);
    }
    if (query.type === 'commit') return result;
    const current = check();
    if (write || query.type === 'warm') return result;
    if (result.revision !== revision) fail('INDEX_PENDING');
    runs.keep(query, result, token);
    if (result.relay) {
      cursors.put(result.next, result.relay);
      delete result.relay;
    }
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
  async function ready(verify = false, restart = false) {
    const token = grant();
    if (dormant) await wake();
    if (waits.size >= 32) fail('BUSY');
    let cancel;
    const cancelled = new Promise((_, reject) => {
      cancel = () => reject(Object.assign(new Error('ABORTED'), { code: 'ABORTED' }));
      waits.add(cancel);
    });
    try {
      const result = restart ? shared.retry(member) : shared.ready(verify);
      return await Promise.race([result, cancelled]);
    } finally {
      waits.delete(cancel);
      grant('read', token);
    }
  }
  const retry = () => ready(false, true);
  // Host-only entry point. A renderer cannot supply or discover the root.
  async function attach(input, expected) {
    const token = grant();
    const provider = local ? undefined : profile;
    const result = expected === undefined ? await registry.attach(input, provider)
      : await registry.relink(expected, input, provider);
    grant('read', token);
    return result;
  }
  async function workspace(q, signal) {
    const current = status();
    if (!current.complete || current.stale) fail('INDEX_PENDING');
    const base = { revision: current.revision, stale: false };
    if (q.type === 'workspaceLabels') return { ...base, items: await registry.labels(q.refs, signal) };
    if (q.type === 'workspaceResolve') {
      const resolved = await registry.resolve(q.ref, undefined, { ...q, signal });
      return { ...base, resolved, next: resolved.next ?? null };
    }
    if (q.type === 'workspacePage') {
      const page = await registry.page(q, signal);
      return { ...base, items: [], next: null, complete: true, total: null, ...page };
    }
    if (q.type === 'workspaceDetach') await registry.detach(q.project);
    return { ...base, ...registry.list(q.cursor, q.limit) };
  }
  async function query(input, signal) {
    const token = grant();
    if (signal?.aborted) fail('ABORTED');
    if (Array.isArray(input?.ids) && input.ids.length > 1000) fail('INVALID_QUERY');
    const { requestId, fresh, ...q } = checked(querySchema, input);
    const definitions = q.type === 'definitions' || q.type === 'definitionFields' || q.type === 'editFields' || q.type === 'faces' ||
      q.type === 'schemaWindow';
    if (definitions) grant('preview', token);
    if (Object.hasOwn(gates, q.type) && !gates[q.type].some(op => scope.operations.includes(op))) fail('ACCESS_DENIED');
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
      if (q.type === 'document') {
        if (q.ref.project !== project) fail('NOT_FOUND');
        const current = status();
        const { docs, ...found } = await work({ type: 'documents', ids: [q.ref.id] }, controller.signal, true, current.revision, token);
        if (!docs[q.ref.id] || docs[q.ref.id].doc.kind === 'proposal') fail('NOT_FOUND');
        result = { ...found, ...docs[q.ref.id] };
      } else if (q.type === 'manifest') {
        if (q.retry) await retry();
        // The window keeps the revision it shows until the save has made the next one.
        const current = status(broad && !fresh);
        if (fresh && !current.complete) fail('INDEX_PENDING');
        // UI affordance only. Both writer operations recheck the live grant.
        const editable = current.complete && !current.stale && broad &&
          scope.operations.includes('preview') && scope.operations.includes('commit');
        result = { version: 2, project, ...current, editable };
      } else if (['workspace','workspaceResolve','workspaceLabels','workspacePage','workspaceDetach'].includes(q.type)) {
        result = await workspace(q, controller.signal);
        if (status().revision !== result.revision) fail('INDEX_PENDING');
      } else if (ops.handles(q)) {
        // Outside answers name the revision they stand beside, like any other.
        result = { ...ops.query(q), revision: status().revision, stale: !!status().stale };
      } else if (Object.hasOwn(sheetFields, q.type)) {
        const reading = broad && !fresh && (q.type === 'drawings' || q.type === 'sheetPage'), current = status(reading);
        const primary = query => work(query, controller.signal, reading ? 'settled' : true, current.revision, token);
        result = await sheetQuery(q, { project, primary, registry, signal: controller.signal });
      } else if (Object.hasOwn(assetFields, q.type)) {
        const current = status();
        const primary = query => work(query, controller.signal, true, current.revision, token);
        result = await assetQuery(q, { project, primary, registry, signal: controller.signal });
      } else {
        // During a save of this program everything comes from the revision before it.
        const reading = broad && !fresh && q.type !== 'context', current = shared.status(reading);
        const requireFresh = fresh || !broad || q.type === 'context' || (definitions || current.complete ? 'settled' : false);
        result = await work(q, controller.signal, requireFresh, current.revision, token);
        if (q.type === 'widget' && broad) ops.decorate(q.widget, result);
      }
      if (controller.signal.aborted) fail('ABORTED');
      if (requestId) result.requestId = requestId;
      return result;
    } finally {
      signal?.removeEventListener('abort', abort);
      requests.delete(key);
      // A worker error can carry as much information as a successful
      // lookup. Apply the same delivery check to both outcomes.
      grant('read', token);
    }
  }
  function cancel(key) {
    grant();
    if (key === 'index') {
      if (shared.cancel(member)) return true;
      for (const cancelWait of waits) cancelWait();
      return waits.size > 0;
    }
    const request = requests.get(key);
    request?.abort();
    return !!request;
  }
  async function preview(ops, base, { offset, limit } = {}) {
    const token = grant('preview');
    checked(bodies.preview, { ops, base, offset, limit });
    if (Buffer.byteLength(JSON.stringify(ops)) > 16 * 1024 * 1024) fail('INVALID_QUERY');
    review = undefined;
    if (dormant) await ready();
    const diff = await work({ type: 'preview', ops, offset, limit }, undefined, true, base, token);
    if (!diff.counts.blocking) review = { reviewId: diff.reviewId, base, paths: [...diff.touchedPaths] };
    return diff;
  }
  async function commit(reviewId) {
    const token = grant('commit');
    checked(bodies.commit, { reviewId });
    if (reviewId !== review?.reviewId) fail('UNREVIEWED_PATCH');
    const { base, paths } = review;
    review = undefined;
    return work({ type: 'commit', reviewId }, undefined, true, base, token, paths);
  }
  const proposals = createProposals({
    project, ready, status, principal: () => scope.principal, authorize: needed => grant(needed),
    work: (query, revision, token, permit, paths) => work(query, undefined, true, revision, token, paths, permit)
  });
  // An upload is its own reviewed commit and retires any pending preview.
  async function asset(input) {
    grant('commit');
    return changeAsset(input, { root, preview, commit, verify: () => ready(true) });
  }
  try {
    for (const folder of options.workspace ?? []) await attach(folder);
  } catch (error) {
    await close();
    throw error;
  }
  return { query, preview, commit, action, asset, subscribe, deliveryGuard, close, ready, retry, cancel, verify: () => ready(true),
    attach, registry, refreshTarget: id => shared.refreshTarget(id), ...proposals };
}

module.exports = { identify, openSession, localSession, dispatch };
