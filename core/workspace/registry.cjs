// A registry belongs to one explicitly opened workspace. Keep folder identities
// and grant providers here, never in Markdown, renderer state or IPC payloads.
const { randomUUID } = require('node:crypto');
const { cache, cursorBytes } = require('../query/cache.cjs');
const { isDeepStrictEqual } = require('node:util');
const { authorize, compileScope, fail } = require('../query/access.cjs');
const { fingerprint, sha } = require('../v2/recovery.cjs');
const { isId } = require('../v2/value.cjs');

// One bounded host LRU, namespaced by the lifetime of each explicit
// attachment. It holds sort keys and article positions, never article text.
const continuations = cache(cursorBytes);
function cursorStore() {
  const prefix = randomUUID() + ':';
  return {
    get: token => continuations.get(prefix + token),
    put: (token, state) => continuations.put(prefix + token, state),
    clear: () => continuations.invalidatePrefix(prefix)
  };
}
const issued = provider => compileScope(typeof provider === 'function' ? provider() : provider);
function present(entry) {
  try { return fingerprint(entry.root).id === entry.identity; }
  catch { return false; }
}

function createRegistry(primary, local = false, origin) {
  const entries = new Map(), listeners = new Set();
  let generation = 0, active, closed = false, tail = Promise.resolve();
  const changed = () => { generation++; for (const fn of listeners) fn(); };
  // Reserve the other pool slot for the primary project. Operations queue on
  // the host so changing projects cannot race worker creation or eviction.
  function enqueue(run) {
    const result = tail.then(run);
    tail = result.catch(() => {});
    return result;
  }
  async function release() {
    const previous = active;
    active = undefined;
    await previous?.session.close();
  }
  function grant(entry, requested, document, scope = issued(entry.provider)) {
    if (entry.ambiguous) grant(entry.other, undefined, document);
    if (scope.roots[entry.project] !== entry.root || !scope.operations.includes('read') ||
        typeof scope.epoch === 'number' && scope.epoch < entry.epoch) fail('ACCESS_DENIED');
    entry.epoch = scope.epoch;
    // Programmatic callers may supply a narrower profile, never expand
    // the host grant. A profile change must invalidate any pending answer.
    const read = requested === undefined ? scope : issued(requested);
    const subset = (a, b) => b === '*' || a !== '*' && a.every(item => b.includes(item));
    const documents = s => s.allowedDocuments ? s.allowedDocuments[entry.project] ?? [] : '*';
    if (read.epoch !== scope.epoch || read.principal !== scope.principal || read.roots[entry.project] !== entry.root ||
        !read.operations.includes('read') || !subset(documents(read), documents(scope)) ||
        ['allowedFields','allowedCategories','audiences'].some(key => !subset(read[key],scope[key]))) fail('ACCESS_DENIED');
    const ids = documents(read);
    if (!ids.length || document && ids !== '*' && !ids.includes(document)) fail('ACCESS_DENIED');
    // No raw headers, definitions, preview or commit on an attached root.
    const target = compileScope({ ...read, operations: ['read'], roots: { [entry.project]: entry.root },
      allowedDocuments: { [entry.project]: ids } });
    const stamp = sha(JSON.stringify(target));
    if (entry.stamp && stamp !== entry.stamp) entry.cursors.clear();
    entry.stamp = stamp;
    return target;
  }
  // A host may revoke B, perform a read on C and restore B at the same
  // epoch. Observe all affected grants when that change is first seen,
  // without reopening any idle reader or retiring C's unchanged cursor.
  function observe(provider, scope) {
    for (const entry of entries.values()) {
      if (entry.provider !== provider) continue;
      if (!scope || scope.roots[primary] !== origin) entry.cursors.clear();
      else {
        try { grant(entry, undefined, undefined, scope); }
        catch { entry.cursors.clear(); }
      }
    }
  }
  async function select(input, provider, expected) {
    if (closed) fail('CLOSED');
    const { root, version, project } = await require('../session.cjs').identify(input);
    if (version !== 2 || project === primary) fail('INVALID_PROJECT');
    if (expected !== undefined && expected !== project) fail('IDENTITY_MISMATCH');
    if (closed) fail('CLOSED');
    if (local && provider === undefined) provider = {
      principal: 'local-editor', roots: { [project]: root }, operations: ['read'],
      allowedCategories: '*', allowedFields: '*', audiences: '*', epoch: 0
    };
    const entry = { project, root, identity: fingerprint(root).id, provider, cursors: cursorStore() };
    grant(entry);
    const old = entries.get(project);
    old?.cursors.clear();
    if (!expected && old && (old.ambiguous || old.root !== root || old.identity !== entry.identity)) {
      // Keep the original permission check and the conflict, never an
      // active session. Only an explicit relink makes either clone readable.
      entries.set(project, { ...old, ambiguous: true, other: entry });
    } else entries.set(project, entry);
    changed();
    if (old) await enqueue(async () => { if (active?.entry === old) await release(); });
    return { ref: { project, id: project }, state: entries.get(project)?.ambiguous ? 'ambiguous' : 'ready' };
  }
  function detach(project) {
    const old = entries.get(project);
    if (!entries.delete(project)) return;
    old.cursors.clear();
    changed();
    return enqueue(async () => { if (active?.entry === old) await release(); });
  }
  function list(cursor, limit = 50) {
    const items = [];
    let next = null, total = 0;
    for (const [project,entry] of entries) {
      try { grant(entry); } catch { entry.cursors.clear(); continue; }
      total++;
      if (cursor && project <= cursor) continue;
      items.push({ ref: { project, id: project }, state: entry.ambiguous ? 'ambiguous' : 'ready' });
    }
    items.sort((a,b) => a.ref.id < b.ref.id ? -1 : 1);
    if (items.length > limit) next = items[limit-1].ref.id;
    return { items: items.slice(0,limit), next, complete: !next, total };
  }
  function read(project, provider, signal, load, document) {
    const entry = entries.get(project);
    return enqueue(async () => {
      if (signal?.aborted) fail('ABORTED');
      if (closed || !entry || entry !== entries.get(project)) return { state: 'unavailable' };
      try {
        if (entry.ambiguous) {
          grant(entry, provider, document);
          return { state: 'ambiguous' };
        }
        if (!present(entry)) fail('OFFLINE');
        const scope = grant(entry, provider);
        if (active?.entry !== entry || !isDeepStrictEqual(scope, active.scope)) {
          await release();
          const session = await require('../session.cjs').openSession(entry.root, scope, { cursors: entry.cursors });
          active = { entry, session, scope };
        }
        await active.session.ready();
        if (signal?.aborted) fail('ABORTED');
        const response = await load(active.session, scope);
        if (signal?.aborted) fail('ABORTED');
        if (closed || entry !== entries.get(project) || !present(entry)) fail('OFFLINE');
        if (!isDeepStrictEqual(grant(entry, provider), scope)) fail('ACCESS_DENIED');
        return response;
      } catch (error) {
        if (error.code === 'ABORTED' || error.code === 'CURSOR_EXPIRED' || error.code === 'INVALID_QUERY') throw error;
        entry.cursors.clear();
        if (active?.entry === entry) await release();
        if (error.code === 'ACCESS_DENIED') return { state: 'denied' };
        return { state: 'unavailable' };
      }
    });
  }
  function resolve(ref, scope, { article, cursor, signal } = {}) {
    if (!ref || !isId(ref.id) || !isId(ref.project) || Object.keys(ref).length !== 2) fail('INVALID_QUERY');
    return read(ref.project, scope, signal, async (session, grant) => {
      await session.refreshTarget(ref.id);
      let result;
      try { result = await session.query({ type: 'get', ref, fresh: true }, signal); }
      catch (error) {
        if (error.code !== 'NOT_FOUND') throw error;
        if (grant.allowedCategories !== '*' || grant.audiences !== '*' ||
            grant.allowedDocuments && grant.allowedDocuments[ref.project] !== '*') return { state: 'denied' };
        return { state: 'unavailable', reason: 'missing' };
      }
      const { kind, name } = result.item;
      if (!['entity','project','sheet'].includes(kind)) return { state: 'unavailable', reason: 'unsupported' };
      const target = { state: 'ready', ref: result.item.ref, kind };
      if (name !== undefined) target.name = name;
      const allowed = authorize(grant, ref, 'read');
      if (article && kind !== 'project' && allowed.field('name') && allowed.document(ref.project)) {
        try {
          const manifest = await session.query({ type: 'get', ref: { project: ref.project, id: ref.project }, fresh: true }, signal);
          if (manifest.revision !== result.revision) fail('INDEX_PENDING');
          if (manifest.item.name) target.projectName = manifest.item.name.slice(0,256);
        } catch (error) { if (error.code !== 'NOT_FOUND') throw error; }
      }
      if (article && allowed.field('body')) {
        const part = await session.query({ type: 'section', ref, cursor, fresh: true }, signal);
        if (part.revision !== result.revision) fail('INDEX_PENDING');
        target.body = part.items.join('');
        target.next = part.next;
      }
      return target;
    }, ref.id);
  }
  async function labels(refs, signal) {
    const start = generation;
    // One visit per project, one read per distinct ID. Return the original
    // order, even when the same ID occurs in two projects or many edges.
    const groups = new Map();
    for (const ref of refs) {
      if (!groups.has(ref.project)) groups.set(ref.project, new Map());
      groups.get(ref.project).set(ref.id, ref);
    }
    for (const [project, group] of groups) {
      if (!group.has(project)) group.set(project, { project, id: project });
      for (const [id, ref] of group) {
        const result = await resolve(ref, undefined, { signal });
        if (start !== generation || closed) fail('ABORTED');
        if (result.name) result.name = result.name.slice(0,256);
        group.set(id, result);
      }
      const name = group.get(project).name;
      if (name) for (const result of group.values()) {
        if (result.state === 'ready' && result.kind !== 'project') result.projectName = name;
      }
    }
    return refs.map(ref => groups.get(ref.project).get(ref.id));
  }
  function page({ project, text, cursor, limit, targets }, signal) {
    return read(project, undefined, signal, async session => {
      const data = await session.query({ type: 'search', text, cursor, limit, targets, fresh: true }, signal);
      const { items } = data;
      return { state: 'ready', items: items.map(({ ref, name }) => name === undefined ? {ref} : {ref,name}),
        next: data.next, complete: data.complete, total: null };
    });
  }
  // A read-only session on one attached project, under the same grant checks.
  const visit = (project, load, signal) => read(project, undefined, signal, load);
  async function close() {
    closed = true;
    listeners.clear();
    for (const entry of entries.values()) entry.cursors.clear();
    entries.clear();
    await enqueue(release);
  }
  return {
    belongsTo: (root, project) => local && primary === project && origin === root,
    attach: (root, scope) => select(root, scope),
    relink: (project, root, scope) => select(root, scope, project),
    resolve, detach, page, list, labels, visit, observe, close, release: () => enqueue(release),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  };
}

module.exports = { createRegistry };
