const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { openSession, dispatch } = require('../core/session.cjs');

async function fixture(t) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-repair-'));
  const root = path.join(base, 'root'), cacheDir = path.join(base, 'cache');
  const file = path.join(cacheDir, 'index.sqlite');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  const sessions = [];
  t.after(async () => {
    await Promise.all(sessions.map(session => session.close()));
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  const profile = {
    principal: 'editor', roots: { shop: root }, operations: ['read', 'preview', 'commit'],
    allowedCategories: '*', allowedFields: '*', audiences: '*', epoch: 1
  };
  async function open() {
    const session = await openSession(root, profile, { cacheDir });
    sessions.push(session);
    return session;
  }
  function write(kind, id, other) {
    const doc = { lore: 2, kind, id, name: id, body: '', ...other };
    const target = path.join(root, pathFor(doc));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, formatDoc(doc));
    return target;
  }
  write('project', 'shop');
  write('category', 'items');
  const item = name => write('entity', 'one', { category: 'items', name, body: 'Text' });
  item('Original');
  const initial = await buildIndex(root, cacheDir);
  assert.equal(initial.complete, true);
  function damage(table) {
    const db = new DatabaseSync(file);
    let offset;
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      const { rootpage } = db.prepare("SELECT rootpage FROM sqlite_schema WHERE type='table' AND name=?").get(table);
      assert.ok(rootpage > 1);
      offset = (rootpage - 1) * db.prepare('PRAGMA page_size').get().page_size;
    } finally { db.close(); }
    // Break only a table page, leaving the SQLite header and generation intact.
    const fd = fs.openSync(file, 'r+');
    try { fs.writeSync(fd, Buffer.from([0]), 0, 1, offset); }
    finally { fs.closeSync(fd); }
    const check = new DatabaseSync(file, { readOnly: true });
    try {
      assert.equal(check.prepare('SELECT revision FROM generation').get().revision, initial.revision);
      assert.throws(() => check.prepare('SELECT * FROM ' + table + ' NOT INDEXED').all(),
        error => (error.errcode & 255) === 11);
    } finally { check.close(); }
    return offset;
  }
  const saved = () => fs.readdirSync(cacheDir).filter(name => name.startsWith('index.sqlite.bad-'))
    .map(name => path.join(cacheDir, name));
  return { open, item, damage, saved, root, file, revision: initial.revision };
}

const page = { type: 'page', fresh: true };
const unaffected = { type: 'get', ref: { project: 'shop', id: 'items' } };
const draft = [{ op: 'put', doc: { lore: 2, kind: 'category', id: 'new', name: 'New', body: '' } }];

async function assertBlocked(session) {
  const manifest = await session.query({ type: 'manifest' });
  assert.equal(manifest.complete, false);
  assert.equal(manifest.editable, false);
  assert.equal(manifest.revision, null);
  assert.equal(manifest.error, 'INDEX_FAILED');
  await assert.rejects(session.query(unaffected), { code: 'INDEX_PENDING' });
}

test('a corrupt warm table retires the shared generation and both workers before retry rebuilds from Markdown', async t => {
  const f = await fixture(t);
  const offset = f.damage('entities');
  const session = await f.open(), peer = await f.open();
  assert.equal((await session.query({ type: 'manifest' })).revision, f.revision);
  assert.equal(await session.ready(), f.revision);
  assert.equal((await peer.query(unaffected)).item.name, 'items');
  const review = await session.preview(draft, f.revision);
  assert.equal(review.counts.blocking, 0);
  const updates = [];
  peer.subscribe(event => updates.push(event));
  await assert.rejects(dispatch(session, 'query', page), { code: 'INDEX_FAILED' });
  await assertBlocked(peer);
  assert.ok(updates.some(event => event.error === 'INDEX_FAILED' && !event.complete));
  const item = f.item('Rebuilt');
  const expected = fs.readFileSync(item);
  const [revision, manifest] = await Promise.all([session.retry(), peer.query({ type: 'manifest', retry: true })]);
  assert.equal(manifest.complete, true);
  assert.equal(manifest.revision, revision);
  assert.notEqual(revision, f.revision);
  assert.equal(f.saved().length, 1);
  assert.equal(fs.readFileSync(f.saved()[0])[offset], 0);
  assert.equal((await session.query(page)).items[0].name, 'Rebuilt');
  assert.equal((await peer.preview(draft, revision)).counts.blocking, 0);
  assert.deepEqual(fs.readFileSync(item), expected);
  await session.close();
  await peer.close();
  const reopened = await f.open();
  assert.equal(await reopened.ready(), revision);
  assert.equal((await reopened.query(page)).items[0].name, 'Rebuilt');
  assert.equal(f.saved().length, 1);
});

test('corruption first encountered in the refresh worker blocks stale answers until retry', async t => {
  const f = await fixture(t);
  f.damage('documents');
  const session = await f.open();
  await assert.rejects(session.ready(), { code: 'INDEX_FAILED' });
  await assertBlocked(session);
  assert.equal(await session.retry(), f.revision);
  assert.equal((await session.query(page)).items[0].name, 'Original');
  assert.equal(f.saved().length, 1);
});

test('an unrelated host SQLite I/O error never quarantines or rebuilds a healthy index', async t => {
  const f = await fixture(t);
  const session = await f.open();
  await session.ready();
  const inode = fs.statSync(f.file).ino;
  const prepare = DatabaseSync.prototype.prepare;
  const mock = t.mock.method(DatabaseSync.prototype, 'prepare', function (sql) {
    if (sql === 'SELECT path FROM documents WHERE id=?') {
      throw Object.assign(new Error('I/O'), { code: 'ERR_SQLITE_ERROR', errcode: 10 });
    }
    return prepare.call(this, sql);
  });
  await assert.rejects(session.refreshTarget('one'), { errcode: 10 });
  mock.mock.restore();
  assert.equal(await session.retry(), f.revision);
  assert.equal(fs.statSync(f.file).ino, inode);
  assert.equal(f.saved().length, 0);
  assert.equal((await session.query(page)).items[0].name, 'Original');
});

test('host navigation retires the same corrupted catalog before the first refresh', async t => {
  const f = await fixture(t);
  f.damage('documents');
  const session = await f.open();
  await assert.rejects(session.refreshTarget('one'), { code: 'INDEX_FAILED' });
  await assertBlocked(session);
  assert.equal(await session.retry(), f.revision);
  assert.equal((await session.query(page)).items[0].name, 'Original');
  assert.equal(f.saved().length, 1);
});

test('a failed watcher observation cannot escape an OS callback', async t => {
  const f = await fixture(t);
  f.damage('files');
  let notify;
  const watch = fs.watch;
  t.mock.method(fs, 'watch', (dir, options, callback) => {
    if (dir !== f.root) return watch(dir, options, callback);
    notify = callback;
    return Object.assign(new EventEmitter(), { close() {} });
  });
  const session = await f.open();
  const ready = assert.rejects(session.ready(), { code: 'INDEX_FAILED' });
  notify('change', 'project.md');
  await ready;
  await assertBlocked(session);
  assert.equal(await session.retry(), f.revision);
  assert.equal(f.saved().length, 1);
});

test('a cancelled read still invalidates the corrupt generation before a queued read can escape', async t => {
  const f = await fixture(t);
  f.damage('entities');
  const session = await f.open();
  await session.ready();
  const first = session.query({ ...page, requestId: 'cancel-me' });
  const next = session.query(unaffected);
  assert.equal(session.cancel('cancel-me'), true);
  await Promise.all([assert.rejects(first, { code: 'ABORTED' }), assert.rejects(next, { code: 'INDEX_FAILED' })]);
  await assertBlocked(session);
  assert.equal(await session.retry(), f.revision);
  assert.equal((await session.query(page)).items[0].name, 'Original');
});

test('a damaged article encountered in the editor cannot masquerade as a validation issue', async t => {
  const f = await fixture(t);
  f.damage('chunks');
  const session = await f.open();
  const base = await session.ready();
  const ops = [{ op: 'put', doc: { lore: 2, kind: 'entity', category: 'items', id: 'one', name: 'Preview', body: '' } }];
  await assert.rejects(session.preview(ops, base), { code: 'INDEX_FAILED' });
  await assertBlocked(session);
  assert.equal(await session.retry(), f.revision);
  assert.equal((await session.preview(ops, base)).counts.blocking, 0);
  assert.equal(f.saved().length, 1);
});
