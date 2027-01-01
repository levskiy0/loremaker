const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { projectRoot } = require('../project.cjs');
const { parseDoc, pathFor } = require('../v2/document.cjs');
const { compileSchema } = require('../v2/schema.cjs');
const { counts } = require('../v2/import.cjs');
const { reconcile, revisionFor, revised } = require('../v2/commit.cjs');
const { read, conflict, fingerprint, writerHead } = require('../v2/recovery.cjs');
const { isCorrupt, coldCache, openIndex, startGeneration, inputRows, derivedRows, projections, summary, entries, headers, verify } = require('./store.cjs');
const { rootEntry } = require('./paths.cjs');

const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const marker = 'lore:index:build';

function fail(code, message = code) {
  throw Object.assign(new Error(message), { code });
}

function* walk(root, directory, prefix = '', depth = 0) {
  const dir = path.join(root, prefix);
  if (depth > 64) fail('DIRECTORY_LIMIT');
  if (!stat(dir)?.isDirectory() || fs.realpathSync.native(dir) !== dir) conflict(dir);
  directory(prefix, fingerprint(dir));
  const stream = fs.opendirSync(dir, { bufferSize: 128 });
  try {
    for (let entry; (entry = stream.readSync());) {
      if (entry.name.startsWith('.')) continue;
      if (!prefix && !rootEntry(entry.name)) continue;
      const key = prefix ? prefix + '/' + entry.name : entry.name;
      if (entry.isSymbolicLink() || entry.name.includes('\\')) fail('UNSAFE_PATH', key);
      if (entry.isDirectory()) yield* walk(root, directory, key, depth + 1);
      else if (key.endsWith('.md')) {
        if (!entry.isFile()) fail('UNSAFE_PATH', key);
        yield key;
      }
    }
  } finally { stream.closeSync(); }
}

// A large ordinary note can occupy a destination. Hash it in full while
// keeping only enough bytes for the shared parser's document-size check.
async function readPath(root, key, check = () => {}) {
  const file = path.join(root, key);
  const info = fs.lstatSync(file, { bigint: true });
  if (!info.isFile() || info.nlink !== 1n || fs.realpathSync.native(file) !== file) conflict(file);
  const handle = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const opened = fs.fstatSync(handle.fd, { bigint: true });
    if (info.dev !== opened.dev || info.ino !== opened.ino || info.ctimeNs !== opened.ctimeNs) conflict(file);
    const size = Number(info.size);
    const bytes = Buffer.alloc(Math.min(size, 2 * 1024 * 1024 + 1));
    const hash = createHash('sha256');
    let tail;
    for (let pos = 0; pos < size;) {
      check();
      const buffer = pos < bytes.length ? bytes.subarray(pos) : (tail ??= Buffer.alloc(65536));
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, size - pos));
      if (!bytesRead) conflict(file);
      hash.update(buffer.subarray(0, bytesRead));
      pos += bytesRead;
    }
    return { key, bytes, hash: hash.digest('hex'), identity: info.dev + '/' + info.ino, changed: String(info.ctimeNs) };
  } finally { await handle.close(); }
}

// Links point at the same few thousand records again and again. Reading and
// parsing each of them once per link took a third of a cold build.
function recent(read, most = 8192) {
  const kept = new Map();
  return id => {
    if (kept.has(id)) return kept.get(id);
    const doc = read(id);
    if (kept.size >= most) kept.delete(kept.keys().next().value);
    kept.set(id, doc);
    return doc;
  };
}

async function build({ root: input, cacheDir, options, control, progress }) {
  const check = () => { if (Atomics.load(control, 0)) fail('ABORTED'); };
  const metrics = { maxBatch: 0, maxReadsInFlight: 0 };
  const generation = { complete: false, revision: null, docs: 0, entities: 0, edges: 0, metrics, diagnostics: [] };
  function notify(phase) {
    check();
    if (progress) {
      Atomics.store(control, 1, 0);
      check();
      parentPort.postMessage({ progress: { ...generation, phase } });
      Atomics.wait(control, 1, 0);
      check();
    }
  }
  let stage, current, result;
  try {
    check();
    const root = await projectRoot(input);
    const lock = path.join(root, '.lore-write.lock');
    if (stat(lock)) conflict('Pending project write');
    await reconcile(root, async dir => {
      if (dir !== root) conflict('Root replaced');
      const manifest = read(path.join(root, 'project.md'));
      const project = manifest && parseDoc('project.md', manifest.bytes);
      if (!project || options.manifestHash && options.manifestHash !== manifest.hash) conflict('Manifest changed');
      stage = startGeneration(cacheDir, root, project.id, { cacheKiB: coldCache, ...options, check });
      const { index, db, fts5 } = stage;
      const rows = inputRows(stage, project.id);
      notify('reading');
      const paths = walk(root, rows.directory);
      let batch = 0;
      try {
        while (true) {
          const keys = [];
          while (keys.length < 32) {
            const next = paths.next();
            if (next.done) break;
            keys.push(next.value);
          }
          if (!keys.length) break;
          metrics.maxReadsInFlight = Math.max(metrics.maxReadsInFlight, keys.length);
          const group = await Promise.all(keys.map(key => readPath(root, key, check)));
          for (const file of group) {
            check();
            current = file.key;
            const doc = rows.insert(file);
            if (doc && doc.kind !== 'proposal') {
              generation.docs++;
              if (doc.kind === 'entity') {
                generation.entities++;
                if (Array.isArray(doc.relations)) generation.edges += doc.relations.length;
              }
            }
            metrics.maxBatch = Math.max(metrics.maxBatch, ++batch);
            if (batch === 128) {
              notify('reading');
              batch = 0;
            }
          }
        }
      } finally { paths.return(); }
      if (index.hash('project.md') !== manifest.hash) conflict('Manifest changed');
      current = null;
      notify('validating');
      const schema = compileSchema(index.definitions());
      const derived = derivedRows(stage, schema, recent(index.header));
      for (const category of schema.categories.values()) {
        check();
        derived.ancestry(category);
      }
      function* validated() {
        let verified = 0;
        for (const row of headers(db)) {
          check();
          current = row.path;
          const doc = JSON.parse(row.header);
          derived.insert(doc);
          yield doc;
          if (++verified % 128 === 0) notify('validating');
        }
      }
      generation.counts = counts(validated());
      current = null;
      stage.settle();
      stage.pairs.build();
      notify('verifying');
      result = summary(db, { ...generation, root, projectId: project.id, title: project.name, fts5 }, check);
      const revision = revisionFor(entries(db, check));
      verify(root, db, check);
      check();
      return revision;
    }, revision => {
      check();
      result.revision = revision;
      result.complete = true;
      stage.publish(result);
    });
    if (stat(lock)) conflict('Pending project write');
    return result;
  } catch (error) {
    const { code = 'INDEX_FAILED', message, path, ref, file } = error;
    generation.diagnostics.push({ code, message, file: file ?? current, path, ref });
    return generation;
  } finally { stage?.close(); }
}

function observations(root, stage, request, check) {
  const { db } = stage;
  const find = db.prepare('SELECT * FROM files WHERE path=?');
  const update = db.prepare('INSERT OR REPLACE INTO files VALUES (?,?,?,?,?)');
  const touched = new Map();
  let seen;
  const absent = new Set();
  let sweep = request.metadata || request.bytes;
  const same = (old, info) => old?.identity === info.id && old.changed === info.changed;
  function matchesReceipt(key, info) {
    const atCommit = request.parents.get(key);
    return atCommit?.id === info.id && atCommit.changed === info.changed;
  }
  function note(key, info, directory, hash) {
    update.run(key, info.id, info.changed, directory, hash);
    if (!sweep) touched.set(key, info);
  }
  function directory(key, info) {
    if (sweep) seen.run(key);
    note(key, info, 1, null);
  }
  // macOS names the folder of a save, not its file. Only the entries of that
  // folder and below can have changed, so the rest is left alone. A folder
  // that came or went brings a whole subtree with it and needs the full sweep.
  const direct = db.prepare("SELECT path,directory FROM files WHERE path>? AND path<? AND instr(substr(path,?),'/')=0");
  const keys = new Set(), listed = new Set(), gone = [];
  let looked = 0;
  function siblings(dir) {
    if (listed.has(dir)) return;
    listed.add(dir);
    const info = fingerprint(path.join(root, dir)), present = new Set();
    const stream = fs.opendirSync(path.join(root, dir), { bufferSize: 128 });
    try {
      for (let entry; (entry = stream.readSync());) {
        check();
        if (entry.name.startsWith('.')) continue;
        const key = dir + '/' + entry.name;
        if (entry.isSymbolicLink() || entry.name.includes('\\')) fail('UNSAFE_PATH', key);
        if (!entry.isDirectory() && !key.endsWith('.md')) continue;
        const old = find.get(key);
        if (entry.isDirectory() ? !old?.directory : old?.directory) { sweep = true; return; }
        present.add(key);
        looked++;
        // A file written in place leaves the date of its folder as it was, and
        // a burst of changes is told by a folder far above them.
        if (entry.isDirectory()) siblings(key);
        else if (!same(old, fingerprint(path.join(root, key)))) keys.add(key);
        if (sweep) return;
      }
    } finally { stream.closeSync(); }
    for (const row of direct.iterate(dir + '/', dir + '0', dir.length + 2)) {
      if (present.has(row.path)) continue;
      if (row.directory) { sweep = true; return; }
      gone.push(row.path);
    }
    directory(dir, info);
  }
  // Inspect each ancestor before touching a hinted file. Hints never grant
  // access to an absolute, redirected or unrelated path.
  for (const key of request.paths) {
    check();
    if (sweep) break;
    const parts = key.split('/');
    if (parts.some(p => !p || p === '..' || p === '.' || p.includes('\\'))) fail('UNSAFE_PATH', key);
    if (parts.some(p => p.startsWith('.'))) continue;
    if (!rootEntry(parts[0], parts.length > 1)) continue;
    for (let i = 1; i < parts.length; i++) {
      const prefix = parts.slice(0, i).join('/');
      if (touched.has(prefix)) continue;
      const dir = path.join(root, prefix);
      if (i > 64 || !stat(dir)?.isDirectory() || fs.realpathSync.native(dir) !== dir) {
        sweep = true;
        break;
      }
      const info = fingerprint(dir);
      if (request.parents.has(prefix) && !matchesReceipt(prefix, info)) {
        sweep = true;
        break;
      }
      directory(prefix, info);
    }
    if (sweep) break;
    const file = path.join(root, key);
    const type = stat(file);
    if (type?.isDirectory() && find.get(key)?.directory && fs.realpathSync.native(file) === file) {
      if (request.parents.has(key) && !matchesReceipt(key, fingerprint(file))) sweep = true;
      else siblings(key);
    } else if (type?.isDirectory() || find.get(key)?.directory) sweep = true;
    else if (type?.isSymbolicLink()) fail('UNSAFE_PATH', key);
    else if (key.endsWith('.md')) keys.add(key);
  }
  const missing = [];
  if (sweep) {
    keys.clear();
    db.exec('CREATE TEMP TABLE seen (path TEXT PRIMARY KEY) WITHOUT ROWID');
    seen = db.prepare('INSERT INTO seen VALUES (?)');
    for (const key of walk(root, directory)) {
      check();
      seen.run(key);
      if (request.bytes || !same(find.get(key), fingerprint(path.join(root, key)))) keys.add(key);
    }
    for (const row of db.prepare('SELECT path FROM files WHERE NOT EXISTS (SELECT 1 FROM seen WHERE seen.path=files.path)').iterate()) {
      check();
      missing.push(row.path);
    }
  } else {
    directory('', fingerprint(root));
    for (const key of gone) keys.add(key);
    for (const key of keys) {
      if (!stat(path.join(root, key))) {
        missing.push(key);
        absent.add(key);
        keys.delete(key);
      }
    }
  }
  return {
    keys, missing, note, sweep, looked,
    verify() {
      if (sweep) return verify(root, db, check);
      for (const [key, before] of touched) {
        check();
        const after = fingerprint(path.join(root, key));
        if (before.id !== after.id || before.changed !== after.changed) conflict('Changed while reading ' + key);
      }
      for (const key of absent) if (stat(path.join(root, key))) conflict('Replaced ' + key);
    }
  };
}

async function refresh({ root, cacheDir, request, control, progress }) {
  const metrics = { reads: 0, reparsed: 0, entityWrites: 0, revalidated: 0, reviewCount: 0 };
  const changed = new Set(), removed = new Set(), affected = new Set(), propagate = new Set();
  const drafts = new Set(), before = new Map();
  const check = () => { if (Atomics.load(control, 0)) fail('ABORTED'); };
  const notify = phase => {
    check();
    if (!progress) return;
    Atomics.store(control, 1, 0);
    check();
    parentPort.postMessage({ progress: { phase, ...metrics } });
    Atomics.wait(control, 1, 0);
    check();
  };
  let stage, result, current;
  try {
    check();
    if (stat(path.join(root, '.lore-write.lock'))) fail('INDEX_PENDING');
    await reconcile(root, async (canonical, head, manifestHash) => {
      if (root !== canonical) conflict('Root replaced');
      const { projectId, fts5, base } = request;
      stage = startGeneration(cacheDir, root, projectId, { reset: false, fts5, cacheKiB: request.cacheKiB, check });
      const { db, index } = stage;
      const old = index.generation;
      // A restored cache, missed commit or a second publisher invalidates
      // the shortcut from a verified generation to a set of changed paths.
      if (base !== old.revision || head !== (request.receipt ?? base)) request.bytes = true;
      if (index.hash('project.md') !== manifestHash) request.paths.push('project.md');
      const inputs = inputRows(stage, projectId);
      let revision = old.revision;
      const generation = { ...old, counts: { ...old.counts } };
      const source = db.prepare('SELECT id,kind,hash FROM documents WHERE path=?');
      function account(doc, sign) {
        if (doc.kind === 'proposal') {
          delete generation.proposalDigest;
          return;
        }
        generation.docs += sign;
        if (doc.kind === 'entity') {
          const n = counts([doc]);
          for (const key of Object.keys(n)) generation.counts[key] += sign * n[key];
        }
      }
      function replace(key, file) {
        check();
        current = key;
        const row = source.get(key);
        if (row) {
          const previous = index.header(row.id);
          account(previous, -1);
          before.set(row.id, { kind: row.kind, category: previous.category, parent: previous.parent });
          removed.add(row.id);
        }
        inputs.remove(key);
        let doc;
        if (file) {
          metrics.reparsed++;
          doc = inputs.insert(file);
          if (doc) {
            changed.add(doc.id);
            if (doc.kind === 'proposal') drafts.add(doc.id);
            account(doc, 1);
            if (doc.kind === 'entity') metrics.entityWrites++;
          }
        }
        revision = revised(revision, [{ path: key, expectedHash: row?.hash ?? null, hash: doc ? file.hash : null }]);
      }
      notify('reading');
      const scan = observations(root, stage, request, check);
      metrics.sweep = scan.sweep;
      metrics.looked = scan.looked + scan.keys.size;
      for (const key of scan.missing) replace(key);
      // Process occupied destinations first, including a move that left an
      // ordinary, unmarked note behind at its previous location.
      for (const existing of [true, false]) {
        const batch = [];
        async function drain() {
          const files = await Promise.all(batch.splice(0).map(key => readPath(root, key, check)));
          for (const file of files) {
            const { key, hash, identity, changed } = file;
            metrics.reads++;
            if (hash !== index.hash(key)) replace(key, file);
            scan.note(key, { id: identity, changed }, 0, hash);
            if (metrics.reads % 128 === 0) notify('reading');
          }
        }
        for (const key of scan.keys) {
          check();
          if (existing && !source.get(key)) continue;
          if (existing) scan.keys.delete(key);
          batch.push(key);
          if (batch.length === 4) await drain();
        }
        if (batch.length) await drain();
      }
      current = null;
      const manifest = index.header(projectId);
      if (manifest?.kind !== 'project' || index.hash('project.md') !== manifestHash) conflict('Manifest changed');
      generation.title = manifest.name;
      for (const id of changed) removed.delete(id);
      for (const id of removed) propagate.add(id);
      for (const id of changed) {
        const prev = before.get(id);
        const doc = index.header(id);
        if (!prev || prev.kind !== doc.kind || prev.category !== doc.category ||
          ['type', 'field', 'category', 'relation'].includes(doc.kind)) propagate.add(id);
        affected.add(id);
      }
      // Read old usages before deleting any of them. A plain body edit to
      // a high-degree entity has no effect on its incoming targets.
      const kind = db.prepare('SELECT kind FROM documents WHERE id=?');
      const ancestryChanged = [...changed].some(id => before.get(id)?.kind === 'category' &&
        before.get(id).parent !== index.header(id)?.parent);
      for (const id of propagate) {
        check();
        for (const { id: source } of index.usages(id)) {
          check();
          // A directly edited entity is already affected, but an ancestry
          // change also needs to reach its incoming references.
          if (removed.has(source) || propagate.has(source)) continue;
          affected.add(source);
          const type = kind.get(source)?.kind;
          if (['type', 'field', 'category', 'relation'].includes(type) ||
            ancestryChanged && type === 'entity') propagate.add(source);
        }
      }
      if (affected.size || removed.size) {
        notify('validating');
        const schema = compileSchema(index.definitions());
        const get = projections(stage, changed);
        const derived = derivedRows(stage, schema, get, generation);
        stage.pairs?.adjust(before, changed, -1);
        for (const id of removed) { check(); derived.remove(id); }
        for (const id of affected) { check(); derived.remove(id, !changed.has(id)); }
        for (const id of affected) {
          check();
          const doc = get(id);
          if (!doc || doc.kind === 'proposal') continue;
          current = pathFor(doc);
          if (doc.kind === 'category') derived.ancestry(schema.categories.get(id));
          derived.insert(doc, !changed.has(id));
          if (++metrics.revalidated % 128 === 0) notify('validating');
        }
        stage.pairs?.adjust(before, changed, 1);
      }
      current = null;
      generation.entities = generation.counts.totalEntities;
      generation.edges = generation.counts.totalLinks;
      result = summary(db, generation, check);
      metrics.reviewCount = result.reviewCounts.review;
      notify('verifying');
      if (scan.sweep) revision = revisionFor(entries(db, check));
      scan.verify();
      check();
      return revision;
    }, revision => {
      check();
      result.revision = revision;
      stage.publish(result);
    });
    // Draft IDs participate in reverse validation, but never in the
    // published feed. A published document replaced by a draft disappears.
    for (const id of drafts) {
      changed.delete(id);
      affected.delete(id);
      if (before.has(id)) removed.add(id);
    }
    return {
      state: 'ready', complete: true, revision: result.revision, metrics, diagnostics: [],
      changedIds: [...changed].sort(), removedIds: [...removed].filter(id => before.get(id).kind !== 'proposal').sort(),
      invalidatedIds: [...affected].sort()
    };
  } catch (error) {
    const { message, path: field, ref, file } = error;
    const code = isCorrupt(error) ? 'INDEX_CORRUPT' : error.code ?? 'INDEX_FAILED';
    const pending = code === 'INDEX_PENDING' || code === 'ABORTED' || stat(path.join(root, '.lore-write.lock'));
    return { state: pending ? 'pending' : 'degraded', complete: false, revision: request.base,
      metrics, changedIds: [], removedIds: [], invalidatedIds: [], diagnostics: [{ code, message, file: file ?? current, path: field, ref }] };
  } finally { stage?.close(); }
}

// Whether every file is still as the index remembers it. Nothing is written and
// no lock is taken, so reading and saving go on meanwhile. Anything unexpected
// is left to a refresh, which looks again under the lock.
async function survey({ root, cacheDir, request, control }) {
  const check = () => { if (Atomics.load(control, 0)) fail('ABORTED'); };
  const metrics = { reads: 0 };
  let index;
  try {
    const head = await writerHead(root);
    if (head?.revision !== request.base) return { clean: false, metrics };
    index = openIndex(cacheDir, root, request.cacheKiB);
    const { db } = index;
    db.exec('BEGIN');
    if (index.generation.revision !== request.base || index.hash('project.md') !== head.manifestHash) return { clean: false, metrics };
    // An index made by an earlier version is completed by a refresh.
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='index' AND name='child_category'").get()) return { clean: false, metrics };
    const find = db.prepare('SELECT identity,changed,directory,hash FROM files WHERE path=?');
    let seen = 0, clean = true;
    const same = (key, info, directory) => {
      seen++;
      const old = find.get(key);
      // The lock of every save comes and goes in the root itself.
      if (!old || !!old.directory !== directory || old.identity !== info.id || key && old.changed !== info.changed) clean = false;
      return old;
    };
    const batch = [];
    async function drain() {
      for (const file of await Promise.all(batch.splice(0).map(key => readPath(root, key, check)))) {
        metrics.reads++;
        if (find.get(file.key)?.hash !== file.hash) clean = false;
      }
    }
    for (const key of walk(root, (key, info) => same(key, info, true))) {
      check();
      if (!clean) break;
      same(key, fingerprint(path.join(root, key)), false);
      if (request.bytes && batch.push(key) === 32) await drain();
    }
    if (batch.length && clean) await drain();
    if (clean) clean = seen === db.prepare('SELECT count(*) AS n FROM files').get().n;
    if (stat(path.join(root, '.lore-write.lock'))) clean = false;
    return { clean, metrics };
  } catch { return { clean: false, metrics }; }
  finally { index?.close(); }
}

function buildIndex(root, cacheDir, signal, onProgress, { fts5, manifestHash } = {}) {
  return runWorker('build', { root, cacheDir, options: { fts5, manifestHash } }, signal, onProgress);
}

function updateIndex(root, cacheDir, signal, onProgress, request) {
  return runWorker('refresh', { root, cacheDir, request }, signal, onProgress);
}

function surveyIndex(root, cacheDir, signal, request) {
  return runWorker('survey', { root, cacheDir, request }, signal);
}

// Starting a thread and loading the parser takes longer than taking in one
// edit. A root keeps its thread between two of them, for a minute at most.
const kept = new Map(), rest = 60000;
const keyOf = root => root + '\0' + (process.env.LORE_STATE_DIR ?? '');
function closeWorker(root) {
  const key = keyOf(root), entry = kept.get(key);
  kept.delete(key);
  clearTimeout(entry?.timer);
  return entry?.worker.terminate();
}

function runWorker(type, job, signal, onProgress) {
  const control = new Int32Array(new SharedArrayBuffer(8));
  const abort = () => {
    Atomics.store(control, 0, 1);
    Atomics.store(control, 1, 1);
    Atomics.notify(control, 1);
  };
  if (signal?.aborted) abort();
  // A full build is rare and leaves a large heap behind.
  const keep = type !== 'build', key = keyOf(job.root);
  return new Promise((resolve, reject) => {
    const waiting = keep && kept.get(key);
    if (waiting) { kept.delete(key); clearTimeout(waiting.timer); }
    const worker = waiting?.worker ?? new Worker(__filename, { workerData: { marker } });
    // A thread that dies at rest is not offered again.
    if (!waiting) worker.on('error', () => {}).on('exit', () => { if (kept.get(key)?.worker === worker) kept.delete(key); });
    worker.ref();
    signal?.addEventListener('abort', abort, { once: true });
    let failure, over = false;
    function end(result) {
      if (over) return;
      over = true;
      signal?.removeEventListener('abort', abort);
      for (const [name, listener] of Object.entries(listeners)) worker.off(name, listener);
      if (keep && result && !failure && !kept.has(key)) {
        worker.unref();
        const entry = { worker, timer: setTimeout(() => {
          if (kept.get(key) === entry) kept.delete(key);
          worker.terminate();
        }, rest) };
        entry.timer.unref?.();
        kept.set(key, entry);
      } else worker.terminate();
      if (failure || !result) reject(failure ?? Error('Index worker stopped'));
      else resolve(result);
    }
    const listeners = {
      async message(message) {
        if (message.result) return end(message.result);
        try { await onProgress(message.progress); }
        catch (error) { failure = error; abort(); }
        finally {
          Atomics.store(control, 1, 1);
          Atomics.notify(control, 1);
        }
      },
      error(error) { failure = error; end(); },
      exit(code) { failure ??= Error('Index worker exited ' + code); end(); }
    };
    for (const [name, listener] of Object.entries(listeners)) worker.on(name, listener);
    worker.postMessage({ type, job: { ...job, control, progress: !!onProgress } });
  });
}

if (!isMainThread && workerData?.marker === marker) {
  const jobs = { build, refresh, survey };
  parentPort.on('message', ({ type, job }) => jobs[type](job).then(result => parentPort.postMessage({ result })));
}

module.exports = { buildIndex, updateIndex, surveyIndex, closeWorker, walk, readPath };
