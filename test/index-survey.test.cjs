const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { track } = require('../core/index/watch.cjs');

const docs = [{ kind: 'project', id: 'shop' }, { kind: 'category', id: 'items' },
  { kind: 'entity', id: 'one', category: 'items' }, { kind: 'entity', id: 'two', category: 'items' }]
  .map(doc => ({ lore: 2, name: doc.id, body: '', ...doc }));
async function fixture(t) {
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-survey-'));
  const root = path.join(parent, 'root'), cache = path.join(parent, 'cache'), before = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(parent, 'state');
  const file = doc => path.join(root, pathFor(doc));
  const put = doc => { fs.mkdirSync(path.dirname(file(doc)), { recursive: true }); fs.writeFileSync(file(doc), formatDoc(doc)); };
  docs.forEach(put);
  assert.ok((await buildIndex(root, cache)).complete);
  const index = openIndex(cache), locks = [], open = [];
  // Each lock leaves a trace in the folder of the project, however short it is.
  const seen = fs.watch(root, (_, name) => { if (String(name).includes('lore-write')) locks.push(name); });
  t.after(async () => {
    for (const watcher of open) await watcher.close();
    seen.close();
    index.close();
    if (before === undefined) delete process.env.LORE_STATE_DIR; else process.env.LORE_STATE_DIR = before;
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const start = options => { const watcher = track(root, index, () => {}, { watch: false, ...options }); open.push(watcher); return watcher; };
  await new Promise(done => setTimeout(done, 300));
  locks.length = 0;
  return { root, index, put, file, locks, start, settle: () => new Promise(done => setTimeout(done, 300)) };
}

test('opening an unchanged project takes no lock, so its pages can be read meanwhile', async t => {
  const { start, locks, settle } = await fixture(t);
  const first = await start().flush();
  assert.equal(first.state, 'ready');
  assert.equal(first.metrics.reparsed, 0);
  await settle();
  assert.deepEqual(locks, []);
});

test('whatever changed while the project was closed is found', async t => {
  const { start, put, file, index } = await fixture(t);
  put({ ...docs[2], name: 'edited' });
  fs.rmSync(file(docs[3]));
  put({ ...docs[2], id: 'three', name: 'three' });
  const delta = await start().flush();
  assert.equal(delta.state, 'ready', JSON.stringify(delta.diagnostics));
  assert.deepEqual([delta.changedIds, delta.removedIds], [['one', 'three'], ['two']]);
  assert.equal(index.header('one').name, 'edited');
});

test('a look around each minute leaves the project open for work and still finds a missed change', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { start, put, index, locks, settle } = await fixture(t), watcher = start();
  await watcher.flush();
  await settle();
  t.mock.timers.tick(60000);
  assert.equal(watcher.state, 'ready');
  await settle();
  assert.equal(watcher.state, 'ready');
  assert.deepEqual(locks, []);
  put({ ...docs[2], name: 'missed' });
  t.mock.timers.tick(60000);
  await watcher.flush();
  assert.equal(index.header('one').name, 'missed');
});

test('a save that is reported by its folder reads that folder, not the whole project', async t => {
  const { start, put, root, file, index } = await fixture(t);
  const progress = [];
  const watcher = start({ onProgress: ({ phase }) => progress.push(phase) });
  await watcher.flush();
  const folder = path.dirname(path.relative(root, file(docs[2])));
  // A stranger far away is not noticed by this hint. Its own hint, or the next look around, finds it.
  put({ ...docs[1], name: 'elsewhere' });
  put({ ...docs[2], name: 'saved' });
  put({ ...docs[2], id: 'new', name: 'new' });
  fs.rmSync(file(docs[3]));
  watcher.enqueue(folder);
  const delta = await watcher.flush();
  assert.equal(delta.state, 'ready', JSON.stringify(delta.diagnostics));
  assert.deepEqual([delta.changedIds, delta.removedIds], [['new', 'one'], ['two']]);
  assert.equal(index.header('items').name, 'items');
  assert.equal(watcher.state, 'ready');
  watcher.enqueue({ metadata: true });
  assert.deepEqual((await watcher.flush()).changedIds, ['items']);
});

test('a folder that arrives or leaves as a whole is read as a whole', async t => {
  const { start, root } = await fixture(t), watcher = start();
  await watcher.flush();
  const from = path.join(root, 'categories/items/objects'), away = path.join(root, '..', 'away');
  fs.renameSync(from, away);
  watcher.enqueue('categories/items');
  assert.deepEqual((await watcher.flush()).removedIds, ['one', 'two']);
  fs.renameSync(away, from);
  watcher.enqueue('categories/items');
  assert.deepEqual((await watcher.flush()).changedIds, ['one', 'two']);
});

test('files written in place are found when only a folder above them is named', async t => {
  const { start, put, index } = await fixture(t), watcher = start();
  await watcher.flush();
  put({ ...docs[2], name: 'in place' });
  watcher.enqueue('categories/items');
  assert.deepEqual((await watcher.flush()).changedIds, ['one']);
  assert.equal(index.header('one').name, 'in place');
});

test('an index is called complete only after everything in it is on the disk', async t => {
  const { DatabaseSync } = require('node:sqlite');
  const { startGeneration } = require('../core/index/store.cjs');
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-first-')), root = path.join(parent, 'root'), cache = path.join(parent, 'cache');
  fs.mkdirSync(root);
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const stage = startGeneration(cache, root, 'shop', {}), { fsyncSync } = fs, seen = [];
  t.mock.method(fs, 'fsyncSync', fd => {
    fsyncSync(fd);
    const file = fs.readdirSync(cache, { recursive: true }).find(name => String(name).endsWith('index.sqlite'));
    const other = new DatabaseSync(path.join(cache, file), { readOnly: true });
    seen.push(!!other.prepare('SELECT 1 FROM generation').get());
    other.close();
  });
  stage.settle();
  stage.publish({ complete: true, revision: 'r', projectId: 'shop' });
  stage.close();
  assert.deepEqual(seen, [false]);
  const index = openIndex(cache, root);
  assert.equal(index.generation.revision, 'r');
  index.close();
});

test('a save during the look around stops it instead of waiting for it', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { start, put, index } = await fixture(t), watcher = start();
  await watcher.flush();
  t.mock.timers.tick(900000);
  put({ ...docs[2], name: 'meanwhile' });
  watcher.enqueue('categories/items/objects/one.md');
  const delta = await watcher.flush();
  assert.deepEqual(delta.changedIds, ['one']);
  assert.equal(index.header('one').name, 'meanwhile');
  assert.equal(watcher.state, 'ready');
});
