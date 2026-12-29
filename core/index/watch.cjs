const fs = require('node:fs');
const path = require('node:path');
const { onCommit, ownsReview } = require('../v2/commit.cjs');
const { updateIndex } = require('./worker.cjs');

const empty = (revision, state = 'pending', diagnostics = []) => ({
  revision, state, complete: false, changedIds: [], removedIds: [], invalidatedIds: [], metrics: {}, diagnostics
});

function queue() {
  return { paths: new Set(), metadata: false, bytes: false, receipt: undefined };
}

// A second notification can arrive while a worker is finishing. Report the
// net effect of every published batch awaited by the same flush.
function merge(previous, delta) {
  if (!previous || !delta.complete) return delta;
  const changed = new Set(previous.changedIds);
  const removed = new Set(previous.removedIds);
  for (const id of delta.changedIds) { removed.delete(id); changed.add(id); }
  for (const id of delta.removedIds) { changed.delete(id); removed.add(id); }
  const invalidated = new Set([...previous.invalidatedIds, ...delta.invalidatedIds]);
  const metrics = { ...delta.metrics };
  for (const key of ['reads', 'reparsed', 'entityWrites', 'revalidated']) metrics[key] += previous.metrics[key];
  return { ...delta, metrics, changedIds: [...changed].sort(), removedIds: [...removed].sort(),
    invalidatedIds: [...invalidated].sort() };
}

function track(input, index, onDelta = () => {}, { watch = true, clock = globalThis, onProgress } = {}) {
  const root = fs.realpathSync.native(input);
  const lock = path.join(root, '.lore-write.lock');
  const { projectId, revision, fts5, complete } = index.generation;
  if (root !== index.root || !complete) throw new Error('A complete index for this root is required');
  let last = empty(revision);
  let pending = queue();
  let timer, deadline, running, controller, events;
  let closed = false;
  const dirty = () => pending.bytes || pending.metadata || pending.paths.size > 0;
  const locked = () => !!fs.lstatSync(lock, { throwIfNoEntry: false });
  function state() {
    if (closed) return 'closed';
    if (running || dirty() || locked() || index.generation.revision !== last.revision) return 'pending';
    return last.state;
  }
  // The writer itself must still be able to revalidate an approved preview
  // while it owns the file lock. Public readers also require state() above.
  index.guard(base => !closed && !running && !dirty() && last.complete && last.revision === base &&
    (!locked() || ownsReview(root)));
  function cancelTimers() {
    clock.clearTimeout(timer);
    clock.clearTimeout(deadline);
    deadline = timer = undefined;
  }
  function schedule() {
    clock.clearTimeout(timer);
    timer = clock.setTimeout(flush, 150);
    deadline ??= clock.setTimeout(flush, 1000);
    timer.unref?.();
    deadline.unref?.();
  }
  function enqueue(hint) {
    if (closed) return;
    const key = typeof hint === 'string' ? hint : hint?.path;
    if (hint?.metadata) pending.metadata = true;
    else if (!key || hint?.overflow || hint?.type === 'overflow') pending.bytes = true;
    else {
      if (key.split('/').some(name => name.startsWith('.') && name !== '..')) return;
      pending.paths.add(key);
    }
    schedule();
  }
  const unsubscribe = onCommit(root, (paths, base, revision) => {
    if (base !== (pending.receipt ?? last.revision)) pending.bytes = true;
    pending.receipt = revision;
    for (const key of paths) pending.paths.add(key);
    if (dirty()) schedule();
  });
  async function drain() {
    let published;
    do {
      cancelTimers();
      const batch = pending;
      pending = queue();
      // macOS reports the containing directory as well as the file on an
      // atomic save. The worker fingerprints those parents in the same pass.
      const parents = new Set();
      if (batch.receipt) {
        for (const key of batch.paths) {
          for (let dir = path.posix.dirname(key); dir !== '.' && dir !== '/'; dir = path.posix.dirname(dir)) {
            parents.add(dir);
          }
        }
        for (const dir of parents) batch.paths.delete(dir);
      }
      controller = new AbortController();
      let delta;
      try {
        delta = await updateIndex(root, index.cacheDir, controller.signal, onProgress, {
          projectId, fts5, base: last.revision, ...batch, paths: [...batch.paths]
        });
      } catch (error) {
        delta = empty(last.revision, 'degraded', [{ code: error.code ?? 'INDEX_FAILED', message: error.message }]);
      }
      if (closed) return empty(last.revision, 'closed');
      if (!delta.complete) {
        // A failed batch must be reconsidered even if the next hint names
        // another file. Do not keep retrying malformed input in a busy loop.
        if (dirty()) pending.metadata = true;
        last = delta;
      } else {
        // Ignore duplicate notifications only after comparing the committed
        // observation with the live file. A later write still gets a pass.
        for (const key of pending.paths) {
          if ((batch.paths.has(key) || parents.has(key)) && index.observed(key)) pending.paths.delete(key);
        }
        published = merge(published, delta);
        last = published;
        if (locked() || index.generation.revision !== delta.revision) last = empty(last.revision);
      }
      if (!dirty()) { cancelTimers(); break; }
    } while (!closed);
    return last;
  }
  function flush() {
    if (closed) return Promise.resolve(empty(last.revision, 'closed'));
    if (running) return running;
    if (!last.complete || locked() || index.generation.revision !== last.revision) pending.metadata = true;
    if (!dirty()) return Promise.resolve({
      ...last, changedIds: [], removedIds: [], invalidatedIds: [],
      metrics: { reads: 0, reparsed: 0, entityWrites: 0, revalidated: 0, reviewCount: last.metrics.reviewCount }
    });
    running = drain().then(delta => {
      running = undefined;
      if (!closed) {
        try { onDelta(delta); } catch (error) { process.emitWarning(error); }
      }
      return delta;
    });
    return running;
  }
  function verify() {
    if (!closed) pending.bytes = true;
    return flush();
  }
  function close() {
    if (!closed) {
      closed = true;
      unsubscribe();
      events?.close();
      controller?.abort();
      cancelTimers();
      clock.clearInterval(metadata);
      clock.clearInterval(content);
    }
    return running ?? Promise.resolve();
  }
  const metadata = clock.setInterval(() => enqueue({ metadata: true }), 60000);
  const content = clock.setInterval(() => enqueue({ overflow: true }), 900000);
  metadata.unref?.();
  content.unref?.();
  if (watch) {
    try {
      events = fs.watch(root, { recursive: true, persistent: false }, (_, key) => {
        if (closed) return;
        const relative = key?.split(path.sep).join('/');
        if (relative && index.observed(relative)) return;
        enqueue(relative || { overflow: true });
      });
      events.on('error', () => enqueue({ overflow: true }));
    } catch { pending.bytes = true; }
  }
  enqueue({ metadata: true });
  return {
    enqueue, flush, verify, close,
    get state() { return state(); },
    get complete() { return state() === 'ready'; },
    get revision() { return last.revision; },
    get latest() {
      const current = state();
      return current === last.state ? last : empty(last.revision, current);
    }
  };
}

module.exports = { track };
