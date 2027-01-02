const fs = require('node:fs');
const path = require('node:path');
const { onCommit, ownsReview } = require('../v2/commit.cjs');
const { fingerprint } = require('../v2/recovery.cjs');
const { rootEntry } = require('./paths.cjs');
const { watchTree } = require('../watch-tree.cjs');
const { updateIndex, surveyIndex, closeWorker } = require('./worker.cjs');
const { isCorrupt } = require('./store.cjs');

const empty = (revision, state = 'pending', diagnostics = []) => ({
  revision, state, complete: false, changedIds: [], removedIds: [], invalidatedIds: [], metrics: {}, diagnostics
});

function queue() {
  return { paths: new Set(), parents: new Map(), metadata: false, bytes: false, receipt: undefined };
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
  for (const key of ['reads', 'reparsed', 'entityWrites', 'revalidated']) metrics[key] += previous.metrics?.[key] ?? 0;
  return { ...delta, metrics, changedIds: [...changed].sort(), removedIds: [...removed].sort(),
    invalidatedIds: [...invalidated].sort() };
}

function track(input, index, onDelta = () => {}, { watch = true, clock = globalThis, onProgress, cacheKiB } = {}) {
  const root = fs.realpathSync.native(input);
  const rootName = path.basename(root);
  const lock = path.join(root, '.lore-write.lock');
  const { projectId, revision, fts5, complete } = index.generation;
  if (root !== index.root || !complete) throw new Error('A complete index for this root is required');
  let last = empty(revision);
  let pending = queue();
  let undelivered;
  let timer, deadline, waiting, patience = 0, running, controller, events, surveying, surveyor, thorough = false;
  let closed = false, observation = 0, saving;
  // The worker drops its lock before the host can process the save result.
  const dirty = () => pending.bytes || pending.metadata || pending.paths.size > 0 || !!saving?.rootGeneration;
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
    clock.clearTimeout(waiting);
    deadline = timer = waiting = undefined;
  }
  // Another program was writing. The end of that is a hidden file going away,
  // which no notification tells, and with a shared index nothing looks changed
  // afterwards. Come back once the folder is free, less often the longer it takes.
  function comeBack() {
    clock.clearTimeout(waiting);
    patience = Math.min(patience ? patience * 2 : 150, 5000);
    waiting = clock.setTimeout(() => {
      waiting = undefined;
      if (closed || running || saving) return;
      if (locked()) comeBack();
      else flush();
    }, patience);
    waiting?.unref?.();
  }
  function schedule() {
    if (saving) return;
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
    else if (key === rootName && saving?.files.has('project.md') && !rootEntry(key)) {
      // macOS can report the watched folder by its basename. It is not
      // a relative path. Verify siblings unless the name could be a real
      // project entry, in which case normal conflict checks apply.
      saving.rootGeneration = ++saving.directoryGeneration;
      return;
    } else {
      if (key.split('/').some(name => name.startsWith('.') && name !== '..')) return;
      pending.paths.add(key);
    }
    // Keep every hint for subsequent reconciliation. The journal checks
    // touched files. A parent hint needs a sibling check on the editor
    // worker because a replacement can be reported only by directory.
    if (!key || hint?.metadata || hint?.overflow || hint?.type === 'overflow') observation++;
    else if (saving?.parents.has(key)) saving.directoryGeneration++;
    else if (!saving?.files.has(key)) observation++;
    schedule();
  }
  function beginReview(base, paths) {
    if (saving || state() !== 'ready' || last.revision !== base) {
      throw Object.assign(new Error('STALE_BASE'), { code: 'STALE_BASE' });
    }
    const observed = observation;
    const expected = saving = { files: new Set(paths), parents: new Set(), directoryGeneration: 0, rootGeneration: 0, due: {} };
    for (const key of paths) {
      for (let dir = path.posix.dirname(key); dir !== '.'; dir = path.posix.dirname(dir)) expected.parents.add(dir);
    }
    return {
      get directoryGeneration() { return expected.directoryGeneration; },
      current: () => !closed && saving === expected && observed === observation && index.generation.revision === base,
      release(verified = 0) {
        if (saving !== expected) return;
        // No verified receipt covers a failed save or a root notification
        // that arrived after the last sibling check.
        if (expected.rootGeneration > verified) pending.metadata = true;
        saving = undefined;
        for (const kind in expected.due) enqueue({ [kind]: true });
        if (!closed && dirty()) schedule();
      }
    };
  }
  // Commit observers are isolate-local. The session forwards the same
  // receipt here when validation and installation run on a worker.
  function committed(paths, base, revision) {
    if (closed) return;
    observation++;
    if (base !== (pending.receipt ?? last.revision)) pending.bytes = true;
    pending.receipt = revision;
    // macOS reports the parent directory on an atomic save. Record its
    // identity at receipt time, before another edit can change its contents.
    const parents = new Set();
    for (const key of paths) {
      pending.paths.add(key);
      for (let dir = path.posix.dirname(key); dir !== '.'; dir = path.posix.dirname(dir)) {
        parents.add(dir);
      }
    }
    for (const dir of parents) {
      try { pending.parents.set(dir, fingerprint(path.join(root, dir))); }
      catch { pending.metadata = true; }
    }
    if (dirty()) schedule();
  }
  const unsubscribe = onCommit(root, committed);
  // A picture or another plain file is never read into the index, and a file
  // that is gone from the index as well as from the disk needs nothing. A late
  // notification of either must not hold up whoever asks right after a save.
  function settled(key) {
    const info = fs.lstatSync(path.join(root, key), { throwIfNoEntry: false });
    // macOS can name the project folder itself. A name that is gone and has no
    // extension may have been a folder of records.
    if (key === rootName || !info && !path.extname(key)) return false;
    return (!info || info.isFile() && !key.endsWith('.md')) &&
      !index.db.prepare('SELECT 1 FROM files WHERE path=?').get(key);
  }
  // A late receipt hint may duplicate a save or describe an in-place
  // sibling edit. Compare direct entries in streamed batches before
  // suppressing it. Only journal-derived directories reach this check.
  // The project folder itself has no row. An empty name stands for it, and only
  // what can be a part of a project is compared there.
  async function coveredParent(dir) {
    const own = () => !dir || index.observed(dir, true);
    if (!own()) return false;
    try {
      let remaining = index.entryCount(dir);
      for await (const item of await fs.promises.opendir(path.join(root, dir))) {
        if (item.name.startsWith('.')) continue;
        if (closed || item.isSymbolicLink() || item.name.includes('\\')) return false;
        if (!item.isDirectory() && !item.name.endsWith('.md') || !dir && !rootEntry(item.name)) continue;
        if (!index.observed(dir ? dir + '/' + item.name : item.name, true)) return false;
        remaining--;
      }
      return remaining === 0 && own();
    } catch (error) {
      if (isCorrupt(error)) throw error;
      return false;
    }
  }
  // The system can name the folder of a save after the save is indexed. It is
  // compared beside the readers, and only a difference makes them wait.
  const saved = new Map(), comparing = new Map();
  function late(name) {
    // macOS names the project folder by its own name.
    const root = name === rootName && !rootEntry(name), dir = root ? '' : name;
    if (root && saving?.files.has('project.md')) return false;
    // While the next save runs, its own folders keep their check. A folder of the
    // save before it refuses this one only if something in it really differs.
    if (saving ? saving.parents.has(dir) : running || dirty()) return false;
    if (!(Date.now() - saved.get(dir) < 5000)) return false;
    if (comparing.has(dir)) { comparing.set(dir, true); return true; }
    (async () => {
      let same;
      do {
        comparing.set(dir, false);
        same = await coveredParent(dir).catch(() => false);
      } while (same && comparing.get(dir));
      comparing.delete(dir);
      if (!same) enqueue(root ? { metadata: true } : name);
    })();
    return true;
  }
  function degraded(error) {
    const code = isCorrupt(error) ? 'INDEX_CORRUPT' : error.code ?? 'INDEX_FAILED';
    return empty(last.revision, 'degraded', [{ code, message: error.message }]);
  }
  function publish(delta) {
    if (!closed) {
      try { onDelta(delta); } catch (error) { process.emitWarning(error); }
    }
    return delta;
  }
  // Most openings and every quiet minute find nothing. That is established
  // beside the work of the person, who reads and saves as if nothing ran.
  async function unchanged(bytes) {
    const base = last.revision;
    surveyor = new AbortController();
    const { clean, metrics } = await surveyIndex(root, index.cacheDir, surveyor.signal, { base, bytes, cacheKiB })
      .catch(() => ({ clean: false }));
    if (!clean || closed || locked() || index.generation.revision !== base) return;
    return { ...empty(base, 'ready'), complete: true, metrics: { reads: metrics.reads, reparsed: 0, entityWrites: 0,
      revalidated: 0, reviewCount: index.generation.reviewCounts?.review ?? 0 } };
  }
  // A routine look around has seen no change yet. During a save it would only
  // refuse that save, so it waits for the end of it.
  function sweep(kind) {
    if (saving) saving.due[kind] = true;
    else enqueue({ [kind]: true });
  }
  function lookAround(bytes) {
    const kind = bytes ? 'overflow' : 'metadata';
    thorough ||= bytes;
    if (closed || surveying) return;
    if (running || saving || dirty() || !last.complete) { thorough = false; return sweep(kind); }
    const observed = observation;
    surveying = (async () => {
      let found, whole;
      // The contents can fall due while only the dates are being compared.
      do { whole = thorough; thorough = false; found = await unchanged(whole); } while (found && !closed && thorough);
      return found;
    })().then(found => {
      surveying = undefined;
      // What was saved meanwhile looks like a change from outside. Look again.
      if (!found && !closed && observed !== observation) clock.setTimeout(() => lookAround(bytes), 5000)?.unref?.();
      else if (!found) sweep(kind);
      return found;
    });
  }
  async function drain() {
    let published = undelivered;
    do {
      cancelTimers();
      const batch = pending;
      pending = queue();
      controller = new AbortController();
      let delta;
      try {
        if ((batch.metadata || batch.bytes) && !batch.paths.size && !batch.receipt && !locked()) delta = await unchanged(batch.bytes);
        if (closed) return empty(last.revision, 'closed');
        delta ??= await updateIndex(root, index.cacheDir, controller.signal, onProgress, {
          projectId, fts5, cacheKiB, base: last.revision, ...batch, paths: [...batch.paths]
        });
      } catch (error) {
        delta = degraded(error);
      }
      if (closed) return empty(last.revision, 'closed');
      if (!delta.complete) {
        // A failed batch must be reconsidered even if the next hint names
        // another file. Do not keep retrying malformed input in a busy loop.
        if (dirty()) pending.metadata = true;
        last = delta;
        if (delta.diagnostics.some(issue => issue.code === 'INDEX_CORRUPT')) return last;
      } else {
        // Ignore duplicate notifications only after comparing the committed
        // observation with the live file. A later write still gets a pass.
        for (const [key, at] of saved) if (Date.now() - at >= 5000) saved.delete(key);
        if (batch.receipt) saved.set('', Date.now());
        for (const key of batch.parents.keys()) {
          saved.set(key, Date.now());
          // Delete first so a second hint during the check is retained.
          if (pending.paths.delete(key) && !await coveredParent(key)) pending.paths.add(key);
        }
        if (closed) return empty(last.revision, 'closed');
        for (const key of pending.paths) {
          if (batch.paths.has(key) && index.observed(key)) pending.paths.delete(key);
        }
        published = merge(published, delta);
        last = published;
        if (locked() || index.generation.revision !== delta.revision) last = empty(last.revision);
      }
      if (!dirty()) { cancelTimers(); break; }
    } while (!closed);
    // A later failed batch can hide an earlier committed transaction. Carry
    // only its IDs into the next successful notification, never its work counts.
    undelivered = undefined;
    if (!last.complete && published) {
      const { changedIds, removedIds, invalidatedIds } = published;
      undelivered = { changedIds, removedIds, invalidatedIds };
    }
    return last;
  }
  function flush() {
    if (closed) return Promise.resolve(empty(last.revision, 'closed'));
    if (saving) return Promise.resolve(empty(last.revision));
    // A save does not wait for the whole project to be looked through.
    if (surveying && dirty()) surveyor?.abort();
    if (running) return running;
    if (surveying) {
      // Whoever asks for the latest state hears what the look around finds.
      running = surveying.then(found => {
        running = undefined;
        if (!found && !dirty() && !closed) pending.metadata = true;
        return found && !dirty() ? publish(found) : flush();
      });
      return running;
    }
    try {
      if (!last.complete || locked() || index.generation.revision !== last.revision) pending.metadata = true;
      if (!dirty()) return Promise.resolve({
        ...last, changedIds: [], removedIds: [], invalidatedIds: [],
        metrics: { reads: 0, reparsed: 0, entityWrites: 0, revalidated: 0, reviewCount: last.metrics.reviewCount }
      });
    } catch (error) {
      return Promise.resolve(publish(last = degraded(error)));
    }
    running = drain().catch(error => last = degraded(error)).then(delta => {
      running = undefined;
      if (delta.complete) patience = 0;
      else if (!closed && delta.state === 'pending') comeBack();
      return publish(delta);
    });
    return running;
  }
  function verify() {
    if (!closed) { observation++; pending.bytes = true; }
    return flush();
  }
  function close() {
    if (!closed) {
      closed = true;
      unsubscribe();
      events?.close();
      controller?.abort();
      surveyor?.abort();
      cancelTimers();
      clock.clearInterval(metadata);
      clock.clearInterval(content);
    }
    return Promise.all([running, surveying]).then(() => closeWorker(root));
  }
  const metadata = clock.setInterval(() => lookAround(false), 60000);
  const content = clock.setInterval(() => lookAround(true), 900000);
  metadata.unref?.();
  content.unref?.();
  if (watch) {
    try {
      events = watchTree(root, relative => {
        if (closed) return;
        // Only an unchanged file is unambiguous. A child edit can leave
        // its directory's identity and timestamp untouched.
        try {
          if (relative && index.observed(relative)) {
            // Another program can share this index and have read the file into
            // it already. Then it is the people here who have not seen it. A
            // suggestion does not even change the revision.
            if (running || saving || dirty()) return;
            if (!relative.startsWith('proposals/') && index.generation.revision === last.revision) return;
          }
          if (relative && (settled(relative) || late(relative))) return;
        } catch (error) {
          if (isCorrupt(error)) return publish(last = degraded(error));
          // A failed observation cannot suppress a reconciliation.
        }
        enqueue(relative || { overflow: true });
      });
      events.onError(() => enqueue({ overflow: true }));
    } catch { pending.bytes = true; }
  }
  enqueue({ metadata: true });
  return {
    enqueue, flush, verify, close, committed, beginReview,
    get busy() { return !!running || dirty(); },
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
