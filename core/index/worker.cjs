const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { projectRoot } = require('../project.cjs');
const { parseDoc } = require('../v2/document.cjs');
const { compileSchema } = require('../v2/schema.cjs');
const { counts } = require('../v2/import.cjs');
const { reconcile, revisionFor } = require('../v2/commit.cjs');
const { read, conflict, fingerprint } = require('../v2/recovery.cjs');
const { startGeneration, inputRows, derivedRows, summary, entries, headers, verify } = require('./store.cjs');

const trees = new Set(['types', 'fields', 'categories', 'relations', 'cohorts', 'sheets', 'assets',
  'templates', 'plans', 'proposals']);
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
      if (!prefix && entry.name !== 'project.md' && !trees.has(entry.name.toLowerCase())) continue;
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
    const revision = await reconcile(root, async dir => {
      if (dir !== root) conflict('Root replaced');
      const manifest = read(path.join(root, 'project.md'));
      const project = manifest && parseDoc('project.md', manifest.bytes);
      if (!project || options.manifestHash && options.manifestHash !== manifest.hash) conflict('Manifest changed');
      stage = startGeneration(cacheDir, root, project.id, options);
      const { index, db, fts5 } = stage;
      const rows = inputRows(stage, project.id);
      notify('reading');
      const paths = walk(root, rows.directory);
      let batch = 0;
      try {
        while (true) {
          const keys = [];
          while (keys.length < 4) {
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
      const derived = derivedRows(stage, schema);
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
      notify('verifying');
      result = summary(db, { ...generation, root, projectId: project.id, title: project.name, fts5 }, check);
      const revision = revisionFor(entries(db, check));
      verify(root, db, check);
      check();
      return revision;
    });
    if (stat(lock)) conflict('Pending project write');
    result.revision = revision;
    result.complete = true;
    stage.publish(result);
    return result;
  } catch (error) {
    const { code = 'INDEX_FAILED', message, path, ref, file } = error;
    generation.diagnostics.push({ code, message, file: file ?? current, path, ref });
    return generation;
  } finally { stage?.close(); }
}

function buildIndex(root, cacheDir, signal, onProgress, { fts5, manifestHash } = {}) {
  const control = new Int32Array(new SharedArrayBuffer(8));
  const abort = () => {
    Atomics.store(control, 0, 1);
    Atomics.store(control, 1, 1);
    Atomics.notify(control, 1);
  };
  if (signal?.aborted) abort();
  return new Promise((resolve, reject) => {
    const data = { marker, root, cacheDir, control, progress: !!onProgress, options: { fts5, manifestHash } };
    const worker = new Worker(__filename, { workerData: data });
    signal?.addEventListener('abort', abort, { once: true });
    let result, failure;
    worker.on('message', async message => {
      if (message.result) result = message.result;
      else {
        try { await onProgress(message.progress); }
        catch (error) { failure = error; abort(); }
        finally {
          Atomics.store(control, 1, 1);
          Atomics.notify(control, 1);
        }
      }
    });
    worker.on('error', error => { failure = error; });
    worker.on('exit', code => {
      signal?.removeEventListener('abort', abort);
      if (failure || code || !result) reject(failure ?? Error('Index worker exited ' + code));
      else resolve(result);
    });
  });
}

if (!isMainThread && workerData?.marker === marker) {
  build(workerData).then(result => parentPort.postMessage({ result }));
}

module.exports = { buildIndex, walk, readPath };
