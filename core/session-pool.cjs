const fs = require('node:fs');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { openIndex } = require('./index/store.cjs');
const { buildIndex } = require('./index/worker.cjs');
const { track } = require('./index/watch.cjs');
const { fail } = require('./query/access.cjs');
const { fingerprint, recover } = require('./v2/recovery.cjs');

const roots = new Map();
const error = code => Object.assign(new Error(code), { code });
const idle = 60000;

// One message in flight. Keep queued work on the host so cancellation
// drops superseded queries before serialization and IPC buffer allocation.
function channel(data, editor = false) {
  const queue = [];
  let worker, active, lastOwner, closing, timer;
  function run() {
    if (active) return;
    clearTimeout(timer);
    while (queue.length) {
      const job = queue.shift();
      if (job.signal?.aborted) continue;
      try {
        job.check();
        if (!worker) start();
        const { owner, scope, query, revision } = job;
        worker.ref();
        worker.postMessage({ owner, query, revision, scope: lastOwner === owner ? undefined : scope });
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
    current.on('message', ({ gate, result, error: code }) => {
      if (gate) {
        let allowed = -1;
        try { active.check(true); allowed = 1; } catch {}
        Atomics.store(gate, 0, allowed);
        Atomics.notify(gate, 0);
        return;
      }
      if (code) active.reject(error(code));
      else active.resolve(result);
      active = undefined;
      run();
    });
    current.on('error', () => { /* exit rejects the request and discards the connection */ });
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
        const abort = () => reject(error('ABORTED'));
        const cleanup = fn => value => { job.signal?.removeEventListener('abort', abort); fn(value); };
        if (job.signal?.aborted) return abort();
        job.signal?.addEventListener('abort', abort, { once: true });
        queue.push({ ...job, resolve: cleanup(resolve), reject: cleanup(reject) });
        run();
      });
    },
    close() {
      return new Promise(resolve => {
        closing = resolve;
        for (const job of queue.splice(0)) job.reject(error('CLOSED'));
        if (!worker) return resolve();
        worker.ref();
        run();
      });
    }
  };
}

function pool(data) {
  const { root, cacheDir, project, hash } = data;
  const readers = channel(data), editor = channel(data, true);
  const members = new Set();
  let index, watcher, build, controller, timer, warmTimer, state = 'pending', phase, failure, closing;
  let reading = 0, diagnostics;
  function issues(value) {
    // Worker errors can include absolute paths, YAML text and filenames.
    return value?.slice(0, 50).map(({ code }) => ({
      code: /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? code : 'INDEX_FAILED'
    }));
  }
  const identity = fingerprint(root).id;
  function barrier() {
    return fs.lstatSync(path.join(root, '.lore-write.lock'), { throwIfNoEntry: false }) ||
      fingerprint(root).id !== identity;
  }
  function announce(delta) {
    for (const member of members) member.notify(delta);
  }
  function progress(value) {
    phase = { phase: value.phase, docs: value.docs };
    announce();
  }
  function trackChanges() {
    clearTimeout(warmTimer);
    if (!watcher && !closing && index) {
      watcher = track(root, index, delta => {
        phase = undefined;
        diagnostics = issues(delta.diagnostics);
        announce(delta);
      }, { onProgress: progress });
    }
    return watcher;
  }
  function attach() {
    const reader = openIndex(cacheDir, root);
    try {
      reader.db.exec('PRAGMA cache_size=-2048');
      if (!reader.generation.complete) return false;
      if (reader.root !== root || reader.projectId !== project) fail('ACCESS_DENIED');
      index = reader;
      return true;
    } finally { if (!index) reader.close(); }
  }
  function start() {
    controller = new AbortController();
    failure = phase = diagnostics = undefined;
    state = 'pending';
    build = (async () => {
      const result = await buildIndex(root, cacheDir, controller.signal, progress, { manifestHash: hash });
      phase = undefined;
      if (closing) return;
      if (!result.complete || !attach()) {
        diagnostics = issues(result.diagnostics);
        failure = controller.signal.aborted ? 'ABORTED' : 'INDEX_FAILED';
        state = failure === 'ABORTED' ? 'cancelled' : 'degraded';
        announce();
        return;
      }
      await trackChanges().flush();
    })().catch(() => {
      if (!closing) {
        failure = 'INDEX_FAILED';
        state = 'degraded';
        announce();
      }
    }).finally(() => { build = controller = undefined; });
  }
  if (fs.existsSync(path.join(cacheDir, 'index.sqlite'))) {
    try { attach(); }
    catch (e) {
      if (![11, 26].includes(e.errcode & 255) && !e.message.includes('no such table')) throw e;
    }
  }
  if (index) {
    // Give a warm viewport a head start. Reconciliation takes the writer
    // lock and even stale navigation must respect that barrier.
    warmTimer = setTimeout(trackChanges, 1500);
    warmTimer.unref();
  } else start();

  function touch() {
    if (closing) fail('CLOSED');
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (build || reading) return touch();
      close();
    }, idle);
    timer.unref();
  }
  function status() {
    const locked = barrier();
    const current = locked ? 'pending' : watcher?.state ?? state;
    const snapshot = !locked && index ? index.generation : undefined;
    if (snapshot && barrier()) return { state: 'pending', complete: false, revision: null, stale: false };
    const revision = snapshot?.revision ?? null;
    return { state: current, complete: current === 'ready', revision, diagnostics, title: snapshot?.title,
      stale: !!revision && current !== 'ready', ...phase, ...(failure && { error: failure }) };
  }
  async function ready(verify = false) {
    touch();
    if (build) await build;
    if (closing) fail('CLOSED');
    if (failure) fail(failure);
    const watch = trackChanges();
    if (verify) await watch.verify();
    else await watch.flush();
    if (!watch.complete) fail('INDEX_PENDING');
    return watch.revision;
  }
  function close() {
    if (closing) return closing;
    clearTimeout(timer);
    clearTimeout(warmTimer);
    controller?.abort();
    closing = Promise.all([build, watcher?.close(), readers.close(), editor.close()]).then(() => {
      index?.close();
      roots.delete(root);
    });
    for (const member of members) member.expire();
    members.clear();
    return closing;
  }
  async function work(job, write) {
    if (job.query.type !== 'warm') touch();
    reading++;
    try {
      const result = await (write ? editor : readers).send(job);
      if (write && job.query.type === 'commit') {
        watcher.committed(result.paths, job.revision, result.receipt.revision);
        await watcher.flush();
        return result.receipt;
      }
      if (!watcher && !closing && job.query.type === 'page') trackChanges();
      return result;
    } finally { reading--; }
  }
  touch();
  return {
    root, project, cacheDir, members, touch, status, ready, work, close,
    get closing() { return closing; },
    cancel() {
      if (!controller || controller.signal.aborted) return false;
      controller.abort();
      return true;
    },
    retry() {
      if (!index && !build) start();
      return ready();
    }
  };
}

async function acquire(data) {
  const { root } = data;
  if (!roots.has(root) && await recover(root) === 'conflict') fail('INDEX_PENDING');
  let shared = roots.get(root);
  if (shared?.closing) { await shared.closing; return acquire(data); }
  if (shared) {
    if (shared.project !== data.project || shared.cacheDir !== data.cacheDir) fail('ACCESS_DENIED');
    if (shared.members.size >= 16) fail('BUSY');
  } else {
    if (roots.size >= 2) fail('ROOT_LIMIT');
    shared = pool(data);
    roots.set(root, shared);
  }
  return shared;
}

module.exports = { acquire };
