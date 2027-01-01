const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { execFileSync } = require('node:child_process');
const { openIndex } = require('../core/index/store.cjs');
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
  return { open, item, damage, saved, root, file, cacheDir, revision: initial.revision };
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
  // The same text in a file that was written again has to be taken in once more.
  f.item('Original');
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

async function detectDamage(f) {
  f.damage('entities');
  const session = await f.open();
  await session.ready();
  await assert.rejects(session.query(page), { code: 'INDEX_FAILED' });
  await assertBlocked(session);
  return session;
}

test('one retry after idle expiry repairs the damaged generation before returning a revision', async t => {
  const f = await fixture(t);
  const session = await detectDamage(f);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await session.query({ type: 'manifest' });
  t.mock.timers.tick(60000);
  t.mock.timers.reset();
  assert.equal(await session.retry(), f.revision);
  assert.equal((await session.query({ type: 'manifest' })).complete, true);
  assert.equal((await session.query(page)).items[0].name, 'Original');
  assert.equal(f.saved().length, 1);
});

test('closing before retry cannot reattach the corrupt generation on reopen', async t => {
  const f = await fixture(t);
  const session = await detectDamage(f);
  await session.close();
  const reopened = await f.open();
  assert.equal((await reopened.query({ type: 'manifest' })).revision, null);
  await assert.doesNotReject(async () => assert.equal(await reopened.ready(), f.revision));
  assert.equal((await reopened.query(page)).items[0].name, 'Original');
  assert.equal(f.saved().length, 1);
  await reopened.close();
  const warm = await f.open();
  assert.equal((await warm.query({ type: 'manifest' })).revision, f.revision);
});

test('a fresh process and an interrupted reset both respect the persistent damage report', async t => {
  const f = await fixture(t);
  await (await detectDamage(f)).close();
  // The marker must survive the loss of all process-local bookkeeping.
  const probe = execFileSync(process.execPath, ['-e', `
    const { openIndex } = require('./core/index/store.cjs');
    try { openIndex(process.argv[1], process.argv[2]).close(); }
    catch (error) { process.stdout.write(error.code); }
  `, f.cacheDir, f.root], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  assert.equal(probe, 'INDEX_REBUILD_REQUIRED');
  const controller = new AbortController();
  const stopped = await buildIndex(f.root, f.cacheDir, controller.signal, () => controller.abort());
  assert.equal(stopped.complete, false);
  assert.equal(stopped.diagnostics[0].code, 'ABORTED');
  assert.throws(() => openIndex(f.cacheDir, f.root), { code: 'INDEX_REBUILD_REQUIRED' });
  const session = await f.open();
  assert.equal(await session.ready(), f.revision);
  assert.equal((await session.query(page)).items[0].name, 'Original');
  assert.equal(f.saved().length, 1);
});

test('a report arriving during repair cannot be cleared by the earlier rebuild', async t => {
  const f = await fixture(t);
  await (await detectDamage(f)).close();
  let reported = false;
  const result = await buildIndex(f.root, f.cacheDir, undefined, () => {
    if (reported) return;
    reported = true;
    fs.writeFileSync(f.file + '.repair', '', { flag: 'wx' });
  });
  assert.equal(reported, true);
  assert.equal(result.complete, false);
  assert.throws(() => openIndex(f.cacheDir, f.root), { code: 'INDEX_REBUILD_REQUIRED' });
  const session = await f.open();
  assert.equal(await session.ready(), f.revision);
  assert.equal((await session.query(page)).items[0].name, 'Original');
});

test('a marker creation failure blocks warm reattachment in the host until a reset succeeds', async t => {
  const f = await fixture(t);
  const open = fs.openSync;
  let denied = false;
  const mock = t.mock.method(fs, 'openSync', (file, ...options) => {
    if (file === f.file + '.repair') {
      denied = true;
      throw Object.assign(new Error('read-only cache'), { code: 'EROFS' });
    }
    return open(file, ...options);
  });
  await (await detectDamage(f)).close();
  mock.mock.restore();
  assert.equal(denied, true);
  const session = await f.open();
  assert.equal((await session.query({ type: 'manifest' })).revision, null);
  assert.equal(await session.ready(), f.revision);
  assert.equal((await session.query(page)).items[0].name, 'Original');
  assert.equal(f.saved().length, 1);
});

test('an unsafe marker never overwrites or removes an unrelated file', async t => {
  const f = await fixture(t);
  const unrelated = path.join(f.root, 'project.md');
  const before = fs.readFileSync(unrelated);
  fs.symlinkSync(unrelated, f.file + '.repair');
  const session = await f.open();
  await assert.rejects(session.ready(), { code: 'INDEX_FAILED' });
  await assertBlocked(session);
  assert.equal(fs.readlinkSync(f.file + '.repair'), unrelated);
  assert.deepEqual(fs.readFileSync(unrelated), before);
  assert.equal(f.saved().length, 0);
});

test('an in-flight reader still records damage while its last session closes', async t => {
  const f = await fixture(t);
  f.damage('entities');
  const session = await f.open();
  await session.ready();
  const read = assert.rejects(session.query(page), { code: 'CLOSED' });
  await Promise.all([session.close(), read]);
  const reopened = await f.open();
  assert.equal((await reopened.query({ type: 'manifest' })).revision, null);
  assert.equal(await reopened.ready(), f.revision);
  assert.equal((await reopened.query(page)).items[0].name, 'Original');
  assert.equal(f.saved().length, 1);
});

function peer(f, repair) {
  return execFileSync(process.execPath, ['-e', `
    const { openSession } = require('./core/session.cjs');
    const root = process.argv[1], cacheDir = process.argv[2];
    const profile = {
      principal: 'editor', roots: { shop: root }, operations: ['read','preview','commit'],
      allowedCategories: '*', allowedFields: '*', audiences: '*', epoch: 1
    };
    (async () => {
      const session = await openSession(root, profile, { cacheDir });
      await session.ready();
      const result = await session.query({ type: 'page', fresh: true }).catch(e => e.code);
      if (process.argv[3] === 'true') await session.retry();
      await session.close();
      process.stdout.write(String(result));
    })();
  `, f.root, f.cacheDir, String(repair)], { cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 20000 });
}

test('a peer damage report also blocks an attached host before explicit retry', async t => {
  const f = await fixture(t);
  f.damage('entities');
  const host = await f.open();
  await host.ready();
  assert.equal(peer(f, false), 'INDEX_FAILED');
  await assertBlocked(host);
  await assert.rejects(host.ready(), { code: 'INDEX_FAILED' });
});

for (const repair of [false, true]) test('peer ' + (repair ? 'repairs' : 'reports') + ' a live generation', async t => {
  const f = await fixture(t);
  f.damage('entities');
  const host = await f.open();
  await host.ready();
  assert.equal((await host.query(unaffected)).item.name, 'items');
  assert.equal(peer(f, repair), 'INDEX_FAILED');
  const revision = await host.retry();
  const manifest = await host.query({ type: 'manifest' });
  assert.equal(revision, f.revision);
  assert.equal(manifest.complete, true);
  assert.equal(manifest.editable, true);
  await assert.doesNotReject(async () => assert.equal((await host.query(page)).items[0].name, 'Original'));
  assert.equal(f.saved().length, 1);
});
