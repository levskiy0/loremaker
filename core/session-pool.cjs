const fs = require('node:fs');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { setTimeout: delay } = require('node:timers/promises');
const { isCorrupt, reportDamage, openIndex, sessionCache } = require('./index/store.cjs');
const { buildIndex } = require('./index/worker.cjs');
const { track } = require('./index/watch.cjs');
const { fail } = require('./query/access.cjs');
const { fingerprint, recover } = require('./v2/recovery.cjs');

const roots = new Map();
// If a volume cannot record a report, keep the host from trusting that
// cache after pool eviction. Bound this exceptional state even on a broken
// volume: on overflow, require cold opens for the rest of this process.
const unsavedReports = new Set();
let coldOnly = false;
const error = code => Object.assign(new Error(code), { code });
const idle = 60000;

// Whether anything in the project was written since a given moment. Only
// asked after a failed build, so an ordinary opening never walks the tree.
async function writtenSince(root, since) {
  const folders = [root];
  for (const folder of folders) {
    try {
      // The writer lock of the build itself comes and goes in the root.
      if (folder !== root && (await fs.promises.stat(folder)).ctimeMs > since) return true;
      for (const entry of await fs.promises.readdir(folder, { withFileTypes: true })) {
        const file = path.join(folder, entry.name);
        if (entry.name.startsWith('.')) continue;
        if (entry.isDirectory()) folders.push(file);
        else if (entry.isFile() && (await fs.promises.stat(file)).ctimeMs > since) return true;
      }
    } catch (error) {
      // Gone between two steps, which is a change as well.
      if (error.code === 'ENOENT') return true;
      throw error;
    }
  }
  return false;
}

// One message in flight. Keep queued work on the host so cancellation
// drops superseded queries before serialization and IPC buffer allocation.
function channel(data, editor, onCorrupt) {
  const queue = [];
  let worker, active, lastOwner, closing, timer;
  function run() {
    if (active) return;
    clearTimeout(timer);
    while (queue.length) {
      const job = queue.shift();
      if (job.signal?.aborted) continue;
      try {
        const held = !!job.check()?.held && !editor;
        if (!worker) start();
        const { owner, scope, query, revision } = job;
        worker.ref();
        worker.postMessage({ owner, query, revision, held, scope: lastOwner === owner ? undefined : scope });
        lastOwner = owner;
        active = job;
        return;
      } catch (e) { job.reject(e); }
    }
    if (worker) {
      if (closing) worker.postMessage({ close: true });
      else {
        worker.unref();
        if (editor) {
          timer = setTimeout(() => { if (!active && worker) worker.postMessage({ close: true }); }, idle);
          timer.unref();
        }
      }
    }
  }
  function start() {
    const current = worker = new Worker(require.resolve('./session-worker.cjs'), {
      workerData: { ...data, editor },
      resourceLimits: editor ? undefined : { maxYoungGenerationSizeMb: 6, maxOldGenerationSizeMb: 64 }
    });
    current.on('message', ({ gate, verified, result, error: code }) => {
      if (gate) {
        let allowed = -1;
        try {
          active.check(true);
          if (active.approval.current()) {
            const { directoryGeneration } = active.approval;
            Atomics.store(gate, 1, directoryGeneration);
            allowed = verified === directoryGeneration ? 1 : 2;
          }
        } catch (e) {
          // A closed, stale or revoked session also blocks the save.
          if (isCorrupt(e)) onCorrupt();
        }
        Atomics.store(gate, 0, allowed);
        Atomics.notify(gate, 0);
        return;
      }
      // Even an already aborted read can discover damage. Invalidate the
      // generation before the next queued read can pass its admission check.
      if (code === 'INDEX_CORRUPT') {
        onCorrupt();
        code = 'INDEX_FAILED';
      }
      if (code) active.reject(error(code));
      else active.resolve(result);
      active = undefined;
      run();
    });
    current.on('error', e => {
      // A new worker can fail in openIndex before its first message.
      if (isCorrupt(e)) {
        onCorrupt();
        active?.reject(error('INDEX_FAILED'));
      }
    });
    current.on('exit', () => {
      worker = lastOwner = undefined;
      active?.reject(error('WORKER_FAILED'));
      active = undefined;
      if (closing) closing();
      else run();
    });
  }
  return {
    send(job) {
      return new Promise((resolve, reject) => {
        if (closing) fail('CLOSED');
        if (queue.length >= 32 || (editor && active)) fail('BUSY');
        const abort = () => {
          const index = queue.indexOf(pending);
          if (index !== -1) queue.splice(index, 1);
          reject(error('ABORTED'));
        };
        const cleanup = fn => value => { job.signal?.removeEventListener('abort', abort); fn(value); };
        const pending = { ...job, resolve: cleanup(resolve), reject: cleanup(reject) };
        if (job.signal?.aborted) return abort();
        job.signal?.addEventListener('abort', abort, { once: true });
        queue.push(pending);
        run();
      });
    },
    close(reason = 'CLOSED') {
      return new Promise(resolve => {
        closing = resolve;
        for (const job of queue.splice(0)) job.reject(error(reason));
        if (!worker) return resolve();
        worker.ref();
        run();
      });
    }
  };
}

// Everything in `data` is copied to the workers, so the function stays apart.
function pool({ identify, ...data }, firstMember) {
  const { root, cacheDir, project, hash } = data;
  let readers, editor, retiring, attachedDir, sameFile;
  const members = new Set();
  let index, watcher, build, controller, timer, warmTimer, state = 'pending', phase, failure, closing;
  let foreground = 0, saving = 0, expiring = false, diagnostics, buildOwner;
  function issues(value) {
    // Worker errors can include absolute paths, YAML text and filenames.
    return value?.slice(0, 50).map(({ code }) => ({
      code: /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? code : 'INDEX_FAILED'
    }));
  }
  const identity = fingerprint(root).id;
  function barrier() {
    try {
      return fs.lstatSync(path.join(root, '.lore-write.lock'), { throwIfNoEntry: false }) ||
        fingerprint(root).id !== identity;
    } catch { fail('INDEX_PENDING'); }
  }
  function announce(delta) {
    for (const member of members) member.notify(delta);
  }
  function progress(value) {
    phase = { phase: value.phase, docs: value.docs };
    announce();
  }
  function detach(reason) {
    clearTimeout(warmTimer);
    const old = index;
    index = undefined;
    const stopped = Promise.all([watcher?.close(), readers?.close(reason), editor?.close(reason)]);
    watcher = readers = editor = undefined;
    return stopped.then(() => old?.close());
  }
  function corrupt() {
    // A worker can discover damage after close has detached its catalog.
    // Record the failure even when no session is left to notify.
    try { if (sameFile()) reportDamage(attachedDir, root); }
    catch {
      if (unsavedReports.size < 16) unsavedReports.add(attachedDir);
      else coldOnly = true;
    }
    retire();
  }
  function checkAttachment() {
    if (index && !index.current()) retire();
  }
  function retire() {
    if (!index || closing) return;
    state = 'degraded';
    phase = diagnostics = undefined;
    failure = 'INDEX_FAILED';
    retiring = detach(failure);
    announce();
  }
  function rethrow(error) {
    if (!isCorrupt(error)) throw error;
    corrupt();
    fail('INDEX_FAILED');
  }
  function trackChanges() {
    clearTimeout(warmTimer);
    if (!watcher && !closing && index) {
      // The warm-open grace period can outlive the folder itself.
      try {
        if (fingerprint(root).id !== identity) fail('INDEX_PENDING');
        watcher = track(root, index, delta => {
          if (delta.diagnostics.some(issue => issue.code === 'INDEX_CORRUPT')) return corrupt();
          phase = undefined;
          diagnostics = issues(delta.diagnostics);
          announce(delta);
        }, { onProgress: progress, cacheKiB: sessionCache.refresh });
      } catch (e) {
        if (isCorrupt(e)) return corrupt();
        state = 'degraded';
        diagnostics = [{ code: 'ROOT_UNAVAILABLE' }];
        announce();
      }
    }
    return watcher;
  }
  function attach(rebuilt = false) {
    if (!rebuilt && (coldOnly || unsavedReports.has(cacheDir))) return false;
    const reader = openIndex(cacheDir, root, sessionCache.host);
    try {
      if (!rebuilt && unsavedReports.has(reader.cacheDir)) return false;
      if (!reader.generation.complete) return false;
      if (reader.root !== root || reader.projectId !== project) fail('ACCESS_DENIED');
      index = reader;
      attachedDir = reader.cacheDir;
      sameFile = reader.sameFile;
      if (rebuilt) unsavedReports.delete(attachedDir);
      readers = channel(data, false, corrupt);
      editor = channel(data, true, corrupt);
      return true;
    } finally { if (!index) reader.close(); }
  }
  function start(member, again = false) {
    buildOwner = member;
    controller = new AbortController();
    failure = phase = diagnostics = undefined;
    state = 'pending';
    build = (async () => {
      // The normal reset builder checks and quarantines the file under
      // the writer lock. No worker may keep a handle to the old WAL.
      if (retiring) {
        await retiring;
        retiring = undefined;
        if (closing) return;
      }
      let manifestHash = hash;
      if (again) {
        if (barrier()) fail('INDEX_PENDING');
        const info = await identify(root);
        if (info.root !== root || info.project !== project) fail('ACCESS_DENIED');
        if (barrier()) fail('INDEX_PENDING');
        manifestHash = info.hash;
      }
      let result;
      // A clone, a copy or an agent can still be writing files. The build that
      // saw them move is thrown away, and the next one waits a little longer.
      for (let attempt = 1; ; attempt++) {
        const began = Date.now();
        result = await buildIndex(root, cacheDir, controller.signal, progress, { manifestHash });
        const moved = !result.complete && result.diagnostics?.some(issue => issue.code === 'CONFLICT');
        if (result.complete || attempt === 20 || closing || controller.signal.aborted) break;
        // Files that do not fit together yet may only be waiting for the rest.
        if (!moved && !await writtenSince(root, began - 1500)) break;
        await delay(Math.min(100 * attempt, 1000));
        if (closing || controller.signal.aborted) break;
        // The manifest itself may be what moved. The next build expects the
        // new one, as long as it is still the project this session was granted.
        const info = await identify(root).catch(() => undefined);
        if (info?.version === 2) {
          if (info.root !== root || info.project !== project) fail('ACCESS_DENIED');
          manifestHash = info.hash;
        }
      }
      phase = undefined;
      if (closing) return;
      if (!result.complete || !attach(true)) {
        diagnostics = issues(result.diagnostics);
        failure = controller.signal.aborted ? 'ABORTED' : 'INDEX_FAILED';
        state = failure === 'ABORTED' ? 'cancelled' : 'degraded';
        announce();
        return;
      }
      await trackChanges()?.flush();
    })().catch(error => {
      if (!closing) {
        failure = ['ACCESS_DENIED', 'INDEX_PENDING'].includes(error.code) ? error.code : 'INDEX_FAILED';
        state = 'degraded';
        announce();
      }
    }).finally(() => { build = controller = buildOwner = undefined; });
  }
  if (fs.existsSync(path.join(cacheDir, 'index.sqlite'))) {
    try { attach(); }
    catch (e) {
      if (e.code !== 'INDEX_REBUILD_REQUIRED' && !isCorrupt(e) &&
          !e.message.includes('no such table')) throw e;
    }
  }
  if (index) {
    // Give a warm viewport a head start. Reconciliation takes the writer
    // lock and even stale navigation must respect that barrier.
    warmTimer = setTimeout(trackChanges, 1500);
    warmTimer.unref();
  } else start(firstMember);

  function touch() {
    if (closing) fail('CLOSED');
    expiring = false;
    clearTimeout(timer);
    const armed = timer = setTimeout(function expire() {
      if (closing || armed !== timer) return;
      expiring = true;
      // Do not discard the final debounce batch or a refresh already
      // publishing it. A foreground action replaces the timer meanwhile.
      if (watcher?.busy && !foreground) {
        Promise.resolve().then(() => watcher.flush()).then(expire, () => {
          if (!closing && armed === timer) touch();
        });
        return;
      }
      if (build || foreground) return touch();
      close();
    }, idle);
    armed.unref();
  }
  // A save of this program moves files one by one, and the index still holds the
  // whole project as it was. Whoever reads meanwhile gets that, named as such.
  // A write from outside is no such promise and keeps its barrier.
  function held() {
    try {
      if (!saving || !index || failure || fingerprint(root).id !== identity || !index.current()) return;
      const { revision, title } = index.generation;
      return { state: 'pending', complete: false, revision, title, stale: true, held: true };
    } catch { return undefined; }
  }
  function status(reading = false) {
    if (reading && saving) {
      const before = held();
      if (before) return before;
    }
    const locked = barrier();
    let current, snapshot;
    try {
      if (!locked) checkAttachment();
      current = locked ? 'pending' : watcher?.state ?? state;
      if (!locked && index) snapshot = index.generation;
    } catch (error) {
      if (!isCorrupt(error)) throw error;
      corrupt();
      current = state;
    }
    if (snapshot && barrier()) return { state: 'pending', complete: false, revision: null, stale: false };
    const revision = snapshot?.revision ?? null;
    return { state: current, complete: current === 'ready', revision, diagnostics, title: snapshot?.title,
      stale: !!revision && current !== 'ready', ...phase, ...(failure && { error: failure }) };
  }
  async function ready(verify = false) {
    touch();
    if (build) await build;
    if (closing) fail('CLOSED');
    checkAttachment();
    if (failure) fail(failure);
    const watch = trackChanges();
    if (!watch) fail(failure ?? 'INDEX_PENDING');
    try {
      if (verify) await watch.verify();
      else await watch.flush();
      checkAttachment();
      if (watch !== watcher) fail(failure ?? 'INDEX_PENDING');
      if (!watch.complete) fail(failure ?? 'INDEX_PENDING');
      return watch.revision;
    } catch (error) { rethrow(error); }
  }
  function close() {
    if (closing) return closing;
    clearTimeout(timer);
    controller?.abort();
    // Install idle observers before detaching the active watch.
    for (const member of members) member.expire();
    members.clear();
    closing = Promise.all([build, retiring, detach()]).then(() => { roots.delete(root); });
    return closing;
  }
  async function work(job, write) {
    // An idle flush still publishes its delta. Its background permission
    // warmup must neither start new work nor renew the root's lifetime.
    if (job.query.type === 'warm') return expiring || closing ? undefined : readers?.send(job);
    if (!index) fail('INDEX_PENDING');
    touch();
    foreground++;
    try {
      if (write && job.query.type === 'commit') {
        const watch = watcher;
        if (!watch) fail('INDEX_PENDING');
        const approval = watch.beginReview(job.revision, job.paths);
        let result;
        saving++;
        try {
          try { result = await editor.send({ ...job, approval }); }
          finally { approval.release(result?.verified); }
          watch.committed(result.paths, job.revision, result.receipt.revision);
          await watch.flush();
        } finally { saving--; }
        return result.receipt;
      }
      const result = await (write ? editor : readers).send(job);
      if (!watcher && !closing && job.query.type === 'page') trackChanges();
      return result;
    } catch (error) { rethrow(error); }
    finally { foreground--; }
  }
  touch();
  return {
    root, project, cacheDir, members, touch, status, ready, work, close,
    // An explicit navigation may beat the OS notification for an external
    // save. Probe the indexed target only and queue its normal delta.
    async refreshTarget(id) {
      const watch = trackChanges();
      if (!watch) fail(failure ?? 'INDEX_PENDING');
      try {
        const row = index.db.prepare('SELECT path FROM documents WHERE id=?').get(id);
        if (!index.observed('project.md')) watch.enqueue('project.md');
        if (row && !index.observed(row.path)) watch.enqueue(row.path);
        if (watch.busy) await ready();
      } catch (error) { rethrow(error); }
    },
    get closing() { return closing; },
    cancel(member) {
      if (member !== buildOwner || !controller || controller.signal.aborted) return false;
      controller.abort();
      return true;
    },
    retry(member) {
      checkAttachment();
      if (!index && !build) start(member, true);
      return ready();
    }
  };
}

async function acquire(data, member) {
  const { root } = data;
  if (!roots.has(root) && await recover(root) === 'conflict') fail('INDEX_PENDING');
  let shared = roots.get(root);
  if (shared?.closing) { await shared.closing; return acquire(data, member); }
  if (shared) {
    if (shared.project !== data.project || shared.cacheDir !== data.cacheDir) fail('ACCESS_DENIED');
    if (shared.members.size >= 16) fail('BUSY');
  } else {
    if (roots.size >= 2) fail('ROOT_LIMIT');
    shared = pool(data, member);
    roots.set(root, shared);
  }
  return shared;
}

module.exports = { acquire };
