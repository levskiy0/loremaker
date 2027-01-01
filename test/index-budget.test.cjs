const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { writeCorpus } = require('../bench/corpus.cjs');
const { formatDoc, parseDoc } = require('../core/v2/document.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { track } = require('../core/index/watch.cjs');

// Counted, not timed: a busy computer changes how long a look at a file takes,
// never how many files a save has to look at.
test('one save in a project of a thousand records looks at its own folder only', async t => {
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-budget-'));
  const root = path.join(parent, 'root'), before = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(parent, 'state');
  fs.mkdirSync(root);
  await writeCorpus(root, 'S');
  const built = await buildIndex(root, path.join(parent, 'cache'));
  assert.ok(built.complete, JSON.stringify(built.diagnostics));
  const index = openIndex(path.join(parent, 'cache')), watcher = track(root, index, () => {}, { watch: false });
  t.after(async () => {
    await watcher.close();
    index.close();
    if (before === undefined) delete process.env.LORE_STATE_DIR; else process.env.LORE_STATE_DIR = before;
    fs.rmSync(parent, { recursive: true, force: true });
  });
  assert.equal((await watcher.flush()).state, 'ready');
  const folder = 'categories/group-3/objects', name = fs.readdirSync(path.join(root, folder))[0], key = folder + '/' + name;
  const doc = parseDoc(key, fs.readFileSync(path.join(root, key)));
  fs.writeFileSync(path.join(root, key), formatDoc({ ...doc, name: 'changed' }));
  watcher.enqueue(key);
  watcher.enqueue(folder);
  const delta = await watcher.flush();
  assert.deepEqual(delta.changedIds, [doc.id]);
  assert.equal(delta.metrics.sweep, false);
  assert.ok(delta.metrics.looked <= fs.readdirSync(path.join(root, folder)).length + 5, String(delta.metrics.looked));
});

test('taking in an edit never walks a table because every row has the same project', t => {
  const { DatabaseSync } = require('node:sqlite');
  const { startGeneration, inputRows, derivedRows, projections } = require('../core/index/store.cjs');
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-plans-')), root = path.join(parent, 'root');
  fs.mkdirSync(root);
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const stage = startGeneration(path.join(parent, 'cache'), root, 'shop', {});
  const { prepare } = DatabaseSync.prototype, walks = [];
  t.after(() => stage.close());
  stage.settle();
  t.mock.method(DatabaseSync.prototype, 'prepare', function (sql) {
    if (/^\s*DELETE/i.test(sql)) for (const { detail } of prepare.call(this, 'EXPLAIN QUERY PLAN ' + sql).all()) {
      if (/^SCAN (?!search)/.test(detail) || /\(project=\?\)/.test(detail)) walks.push(detail + ': ' + sql);
    }
    return prepare.call(this, sql);
  });
  inputRows(stage, 'shop');
  projections(stage, new Set());
  derivedRows(stage, { projectId: 'shop', categories: new Map() });
  require('../core/index/store.cjs').searchRows(stage.db, stage.fts5, 'shop', () => {});
  assert.deepEqual(walks, []);
});
