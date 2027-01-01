const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { EventEmitter, once } = require('node:events');
const { execFileSync, spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { DatabaseSync } = require('node:sqlite');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { page } = require('../core/query/page.cjs');
const { preview } = require('../core/preview.cjs');

const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const entity = (id, data) => doc('entity', id, { category: 'items', ...data });
const ref = id => ({ project: 'shop', id });
const put = doc => [{ op: 'put', doc }];

function fixture(t, docs = [], basename = 'root') {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-session-'));
  const root = path.join(base, basename);
  const cacheDir = path.join(base, 'index');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  const profile = {
    principal: 'editor', roots: { shop: root }, allowedCategories: '*', allowedFields: '*',
    audiences: '*', operations: ['read', 'preview', 'commit'], epoch: 1
  };
  const sessions = new Set();
  t.after(async () => {
    await Promise.all([...sessions].map(s => s.close()));
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  function write(d) {
    const file = path.join(root, pathFor(d));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(d));
    return file;
  }
  write(doc('project', 'shop', { name: 'Магазин' }));
  for (const d of docs) write(d);
  async function open(scope = profile) {
    const session = await require('../core/session.cjs').openSession(root, scope, { cacheDir });
    sessions.add(session);
    return session;
  }
  return { root, base, cacheDir, profile, write, open, sessions };
}

async function until(fn) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await delay(20);
  }
  assert.fail('Timed out waiting for the session');
}

test('combined parent and category seek ignores over 1,000 unrelated siblings on old and new indexes', async t => {
  const { root, cacheDir, profile, open } = fixture(t, [
    doc('category', 'items'), doc('category', 'columns'),
    ...Array.from({ length: 1001 }, (_, n) => entity('a-' + n)),
    ...Array.from({ length: 54 }, (_, n) => entity('b-' + n, { category: 'columns', order: n }))
  ]);
  assert.ok((await buildIndex(root, cacheDir)).complete);
  const query = { category: 'columns', parent: null };
  function check() {
    const index = openIndex(cacheDir);
    try {
      const first = page(index, profile, query);
      assert.equal(first.items.length, 50);
      assert.equal(first.total, 54);
      const next = page(index, profile, { ...query, cursor: first.next });
      assert.deepEqual(next.items.map(item => item.ref.id), ['b-50', 'b-51', 'b-52', 'b-53']);
      assert.equal(next.next, null);
      assert.equal(page(index, profile, { ...query, category: 'absent' }).next, null);
    } finally { index.close(); }
  }
  check();
  const db = new DatabaseSync(path.join(cacheDir, 'index.sqlite'));
  try { db.exec('DROP INDEX child_category'); } finally { db.close(); }
  check();
  const session = await open();
  await session.ready();
  assert.equal((await session.query({ type: 'page', ...query })).items.length, 50);
  await session.close();
  check();
  const after = openIndex(cacheDir);
  try {
    const plan = after.db.prepare('EXPLAIN QUERY PLAN SELECT id,category,parent,position FROM entities ' +
      'WHERE project=? AND parent IS ? AND category=? ORDER BY position,id LIMIT 51').get('shop', null, 'columns');
    assert.match(plan.detail, /COVERING INDEX .*parent=.*category=/);
  } finally { after.close(); }
});

// Only Electron itself is replaced. Exercise both the real preload allowlist
// and main-process handlers, including frame checks and the folder picker.
async function desktop(f, initial) {
  const events = new EventEmitter(), handlers = new Map();
  const web = { mainFrame: {}, send: (name, data) => events.emit(name, {}, data) };
  const event = { sender: web, senderFrame: web.mainFrame };
  let api, opened = 0;
  class Window extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), web, { setWindowOpenHandler() {} });
    constructor() { super(); event.sender = this.webContents; }
    isDestroyed() { return false; }
    setDocumentEdited() {}
    loadFile(file) { event.senderFrame.url = pathToFileURL(file).href; }
  }
  const electron = {
    app: Object.assign(new EventEmitter(), { setName() {}, getPath: () => f.base, whenReady: async () => {} }),
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), on() {} },
    ipcRenderer: Object.assign(events, { invoke: (name, ...args) => handlers.get(name)(event, ...args) }),
    contextBridge: { exposeInMainWorld: (_, value) => { api = value; } },
    Menu: { setApplicationMenu() {}, buildFromTemplate() {} }, BrowserWindow: Window,
    session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} } },
    shell: { openExternal: async () => { opened++; } },
    dialog: { showOpenDialog: async () => ({ filePaths: [f.root] }) }
  };
  const name = require.resolve('electron'), previous = require.cache[name];
  require.cache[name] = { loaded: true, exports: electron };
  const argv = process.argv;
  if (initial) process.argv = [argv[0], argv[1], '--project', initial];
  delete require.cache[require.resolve('../desktop/main.cjs')];
  delete require.cache[require.resolve('../desktop/preload.cjs')];
  try {
    require('../desktop/main.cjs');
    require('../desktop/preload.cjs');
    await Promise.resolve();
  } finally {
    process.argv = argv;
    if (previous) require.cache[name] = previous;
    else delete require.cache[name];
  }
  f.sessions.add({ close: api.home });
  return { api, opened: () => opened, foreign: (op, payload) => handlers.get('project:v2:' + op)({ ...event, senderFrame: {} }, payload) };
}

function client(app) {
  const { origin, hash } = new URL(app.url);
  const headers = { Authorization: 'Bearer ' + hash.slice(1), Origin: origin, 'Content-Type': 'application/json' };
  const post = (op, body, extra) => fetch(origin + '/api/v2/' + op, {
    method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body)
  });
  const get = route => fetch(origin + route, { headers });
  return { post, get, origin };
}

test('same bounded response over IPC and HTTP', async t => {
  const f = fixture(t, [doc('category', 'items'), ...Array.from({ length: 102 }, (_, n) => entity('a-' + n))]);
  const { api, foreign } = await desktop(f);
  assert.equal(await api.load(), null);
  await assert.rejects(api.v2.query({ type: 'page' }));
  const initial = await api.open();
  assert.equal(initial.version, 2);
  assert.equal(initial.files, undefined);
  await until(async () => (await api.v2.query({ type: 'manifest' })).complete);
  const q = { type: 'page', category: 'items' };
  const ipc = await api.v2.query(q);
  assert.equal(ipc.items.length, 50);
  await assert.rejects(foreign('query', q), /Untrusted/);
  await assert.rejects(api.v2.query({ ...q, scope: f.profile }));
  await assert.rejects(api.save({ files: [] }));
  await assert.rejects(api.mcp());
  const app = await preview(f.root);
  f.sessions.add(app);
  const { post, get, origin } = client(app);
  assert.equal((await fetch(origin + '/api/v2/events')).status, 403);
  const http = await (await post('query', q)).json();
  assert.deepEqual(ipc.items, http.items);
  assert.equal((await post('query', { ...q, limit: 1000 }).then(r => r.json())).items.length, 100);
  const fullSnapshotStatus = (await get('/api/project')).status;
  assert.equal(fullSnapshotStatus, 404);
  assert.equal((await get('/api/events')).status, 404);
  assert.equal((await get('/api/v2/snapshot')).status, 404);
  const forgedStatus = (await post('query', { ...q, scope: f.profile })).status;
  assert.equal(forgedStatus, 403);
  assert.equal((await post('query', q, { Origin: 'https://other.invalid' })).status, 403);
  assert.equal((await post('query', q, { Origin: '' })).status, 403);
  assert.equal((await post('query', q, { Authorization: '' })).status, 403);
  assert.equal((await post('query', { ...q, root: f.root })).status, 403);
  const delivery = [];
  const first = api.v2.query({ ...q, requestId: 'first' }).then(r => delivery.push(r.requestId));
  const cancelled = assert.rejects(first, /ABORTED/);
  const newestId = 'second';
  const next = api.v2.query({ ...q, requestId: newestId }).then(r => delivery.push(r.requestId));
  await api.v2.cancel({ requestId: 'first' });
  await Promise.all([cancelled, next]);
  const deliveredRequestId = delivery.at(-1);
  assert.equal(deliveredRequestId, newestId);
  assert.equal(delivery.length, 1);
  const profile = await api.list();
  assert.equal(JSON.stringify(profile).includes(f.root), false);
  await api.home();
  await assert.rejects(api.v2.query(q));
  assert.equal((await api.openRecent(profile[0].id)).version, 2);
  await api.home();
  await app.close();
  const reopened = await preview(f.root);
  f.sessions.add(reopened);
  const warm = await client(reopened).post('query', q).then(r => r.json());
  assert.deepEqual(warm.items, ipc.items);
  await reopened.close();

  // A process-wide preload observes real Markdown opens in every worker.
  const monitor = path.join(f.base, 'reads.cjs'), reads = path.join(f.base, 'reads');
  fs.writeFileSync(monitor, `
    const fs = require('node:fs');
    for (const [owner, name] of [[fs, 'openSync'], [fs.promises, 'open']]) {
      const original = owner[name];
      owner[name] = function(file, ...args) {
        if (String(file).endsWith('.md')) fs.appendFileSync(process.env.LORE_READ_LOG, 'x');
        return original.call(this, file, ...args);
      };
    }
  `);
  const metrics = JSON.parse(execFileSync(process.execPath, ['--require', monitor, '-e', `
    const fs = require('node:fs'), log = process.env.LORE_READ_LOG;
    (async () => {
      const session = await require('./core/session.cjs').openSession(process.env.LORE_TEST_ROOT, JSON.parse(process.env.PROFILE));
      await session.ready();
      const before = fs.statSync(log).size;
      await session.query({ type: 'page' });
      await session.query({ type: 'get', ref: { project: 'shop', id: 'a-1' } });
      await session.query({ type: 'section', ref: { project: 'shop', id: 'a-1' } });
      console.log(JSON.stringify({ before, bodyReadsOnWarmQuery: fs.statSync(log).size - before }));
      await session.close();
    })();
  `], { env: { ...process.env, LORE_TEST_ROOT: f.root, LORE_READ_LOG: reads, PROFILE: JSON.stringify(f.profile) } }));
  assert.ok(metrics.before > 0 && metrics.before <= 8);
  assert.equal(metrics.bodyReadsOnWarmQuery, 0);
});

test('cold cancellation, retry, warm stale markers and writer barriers never report partial data as current', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('one', { body: 'Original' })]);
  const session = await f.open();
  assert.equal((await session.query({ type: 'manifest' })).complete, false);
  const progress = [];
  const off = session.subscribe(event => {
    if (event.phase) { progress.push(event.phase); session.cancel('index'); }
  });
  await assert.rejects(session.ready(), /ABORTED/);
  assert.ok(progress.length > 0);
  off();
  await assert.rejects(session.query({ type: 'page' }), /INDEX_PENDING/);
  await session.retry();
  assert.equal((await session.query({ type: 'manifest' })).complete, true);
  await session.close();
  await assert.rejects(session.query({ type: 'page' }), /CLOSED/);
  const warm = await f.open();
  const manifest = await warm.query({ type: 'manifest' });
  assert.equal(manifest.stale, true);
  assert.equal(manifest.editable, false);
  await assert.rejects(warm.query({ type: 'page', fresh: true }), /INDEX_PENDING/);
  const page = await warm.query({ type: 'page' });
  assert.equal(page.stale, true);
  await warm.ready();
  const lock = path.join(f.root, '.lore-write.lock');
  fs.writeFileSync(lock, 'unknown');
  await assert.rejects(warm.query({ type: 'page' }), /INDEX_PENDING/);
  assert.equal((await warm.query({ type: 'manifest' })).complete, false);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'unknown');
  fs.unlinkSync(lock);
  const file = f.write(entity('one', { name: 'Edited' }));
  const events = [];
  const stop = warm.subscribe(event => events.push(event));
  await until(() => events.some(event => event.changedIds?.includes('one')));
  assert.equal((await warm.query({ type: 'get', ref: ref('one') })).item.name, 'Edited');
  fs.writeFileSync(file, '---\nlore: 2\nkind: [\n---\n');
  await until(() => events.some(event => event.state === 'degraded'));
  await assert.rejects(warm.query({ type: 'page', fresh: true }), /INDEX_PENDING/);
  assert.equal((await warm.query({ type: 'page' })).stale, true);
  stop();
  f.write(entity('one'));
  await warm.verify();
  assert.equal((await warm.query({ type: 'page' })).stale, false);
});

test('a cold retry rechecks project identity and accepts a renamed manifest after cancellation', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('one')]);
  const session = await f.open();
  assert.equal(session.cancel('index'), true);
  await assert.rejects(session.ready(), /ABORTED/);
  f.write(doc('project', 'shop', { name: 'New title' }));
  const manifest = await session.query({ type: 'manifest', retry: true });
  assert.equal(manifest.complete, true);
  assert.equal(manifest.title, 'New title');
  assert.deepEqual((await session.query({ type: 'page', fresh: true })).items.map(item => item.ref), [ref('one')]);
});

test('a cold retry cannot redirect a grant to a different project or a replaced root', async t => {
  const f = fixture(t);
  const session = await f.open();
  assert.equal(session.cancel('index'), true);
  await assert.rejects(session.ready(), /ABORTED/);
  f.write(doc('project', 'other'));
  await assert.rejects(session.retry(), /ACCESS_DENIED/);
  fs.renameSync(f.root, path.join(f.base, 'old'));
  f.write(doc('project', 'shop', { name: 'Магазин' }));
  await assert.rejects(session.retry(), /ACCESS_DENIED|INDEX_PENDING/);
  fs.renameSync(f.root, path.join(f.base, 'replacement'));
  fs.renameSync(path.join(f.base, 'old'), f.root);
  f.write(doc('project', 'shop'));
  await session.retry();
  assert.equal((await session.query({ type: 'manifest', fresh: true })).title, 'shop');
});

test('a corrupt SQLite file cannot supply a current answer and a clean rebuild matches the Markdown', async t => {
  const f = fixture(t, [doc('category','items'), entity('one')]);
  assert.equal((await buildIndex(f.root, f.cacheDir)).complete, true);
  fs.writeFileSync(path.join(f.cacheDir, 'index.sqlite'), Buffer.alloc(4096, 0x55));
  const changed = f.write(entity('one', { name: 'From Markdown' }));
  const expected = fs.readFileSync(changed);
  const session = await f.open();
  const page = { type: 'page', fresh: true };
  assert.equal((await session.query({ type:'manifest' })).complete, false);
  await assert.rejects(session.query(page), { code:'INDEX_PENDING' });
  await session.ready();
  const saved = fs.readdirSync(f.cacheDir).filter(name => name.startsWith('index.sqlite.bad-'));
  assert.equal(saved.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(f.cacheDir, saved[0])), Buffer.alloc(4096, 0x55));
  assert.deepEqual((await session.query(page)).items.map(row => row.name), ['From Markdown']);
  assert.deepEqual(fs.readFileSync(changed), expected);
});

test('a complete obsolete cache upgrades before serving pages and follows incremental edits', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('one')]);
  assert.ok((await buildIndex(f.root, f.cacheDir)).complete);
  const db = new DatabaseSync(path.join(f.cacheDir, 'index.sqlite'));
  try { db.exec('ALTER TABLE edges DROP COLUMN position; PRAGMA user_version=1'); }
  finally { db.close(); }
  f.write(entity('one', { name: 'After upgrade' }));
  const session = await f.open();
  assert.equal((await session.query({ type: 'manifest' })).revision, null);
  await session.ready();
  const page = () => session.query({ type: 'page', fresh: true });
  assert.equal((await page()).items[0].name, 'After upgrade');
  f.write(entity('one', { name: 'After refresh' }));
  await session.verify();
  assert.equal((await page()).items[0].name, 'After refresh');
});

test('wildcard read-only subscribers see published changes and removals without draft IDs', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('one')]);
  manualWatch(t, f.root);
  const session = await f.open({ ...f.profile, principal: 'reader', operations: ['read'] });
  await session.ready();
  const events = [];
  session.subscribe(event => { if (event.complete) events.push(event); });
  const draft = doc('proposal', 'private-draft');
  const draftFile = f.write(draft);
  const itemFile = f.write(entity('one', { name: 'Published' }));
  await session.verify();
  await assert.rejects(session.query({ type: 'get', ref: ref(draft.id) }), /NOT_FOUND/);
  f.write({ ...draft, body: 'Pending' });
  await session.verify();
  fs.unlinkSync(draftFile);
  fs.unlinkSync(itemFile);
  await session.verify();
  assert.deepEqual(events.map(e => [e.changedIds, e.removedIds, e.invalidatedIds]), [
    [['one'], [], ['one']], [[], [], []], [[], ['one'], []]
  ]);
});

test('grant changes invalidate in-flight reads, continuations and previews without leaking restricted counts', async t => {
  const hidden = 'hidden-secret';
  const f = fixture(t, [
    doc('category', 'items'), doc('category', 'private'),
    entity(hidden, { category: 'private', body: hidden }),
    entity('a', { parent: hidden, tags: [hidden], body: hidden }), entity('b'),
    doc('proposal', 'draft', { body: hidden })
  ]);
  const narrow = { ...f.profile, principal: 'support', allowedCategories: ['items'], allowedFields: ['name', 'parent'] };
  const session = await f.open(narrow);
  const events = [];
  session.subscribe(event => events.push(event));
  await session.ready();
  const first = await session.query({ type: 'page', limit: 1 });
  assert.equal(first.total, 2);
  assert.deepEqual(first.items[0], { ref: ref('a'), name: 'a', parent: null });
  for (const type of ['neighbors', 'impact', 'get']) {
    const result = await session.query({ type, ref: ref('a') });
    assert.ok(!JSON.stringify(result).includes(hidden));
    assert.equal(result.header, undefined);
    await assert.rejects(session.query({ type, ref: ref(hidden) }), /NOT_FOUND/);
  }
  for (const id of ['a', 'draft', hidden]) {
    await assert.rejects(session.query({ type: 'section', ref: ref(id) }), /NOT_FOUND/);
  }
  await assert.rejects(session.preview(put(entity('b')), first.revision), /ACCESS_DENIED/);
  const pending = session.query({ type: 'page' });
  narrow.allowedDocuments = { shop: ['b'] };
  narrow.epoch++;
  await assert.rejects(pending, /ACCESS_DENIED/);
  await assert.rejects(session.query({ type: 'page', limit: 1, cursor: first.next }), /CURSOR_EXPIRED/);
  assert.deepEqual((await session.query({ type: 'page' })).items.map(i => i.name), ['b']);
  const editor = await f.open();
  const draft = await editor.preview(put(entity('b', { name: 'new' })), first.revision);
  assert.equal(draft.counts.blocking, 0);
  f.profile.epoch++;
  await assert.rejects(editor.commit(draft.reviewId), /UNREVIEWED|ACCESS_DENIED/);
  assert.equal((await editor.query({ type: 'page' })).total, 3);
  assert.equal((await session.query({ type: 'page' })).total, 1);
  const status = await session.query({ type: 'manifest' });
  assert.equal(status.editable, false);
  assert.doesNotMatch(JSON.stringify([events, status]), /hidden-secret|changedIds|docs|entities|counts|diagnostics|edges|reads/);
  narrow.operations.length = 0;
  await assert.rejects(session.query({ type: 'manifest' }), /ACCESS_DENIED/);
});

test('a pending response after a grant change has the same denial even for a missing document', async t => {
  const f = fixture(t, [doc('category','items'), entity('a')]);
  const session = await f.open();
  await session.ready();
  const get = id => session.query({ type: 'get', ref: ref(id) });
  for (const id of ['missing', 'a']) {
    const pending = get(id);
    f.profile.allowedDocuments = { shop: [] };
    await assert.rejects(pending, { code: 'ACCESS_DENIED' });
    await assert.rejects(get(id), { code: 'NOT_FOUND' });
    delete f.profile.allowedDocuments;
  }
});

for (const reason of ['missing', 'exception', 'older epoch']) {
  test('an observed ' + reason + ' grant retires pending reads and approvals even after restoration', async t => {
    const f = fixture(t, [doc('category','items'), entity('a')]);
    let available = true;
    const session = await f.open(() => {
      if (available) return f.profile;
      if (reason === 'exception') throw Error('Provider unavailable');
      if (reason === 'older epoch') return { ...f.profile, epoch: 0 };
      return null;
    });
    const base = await session.ready();
    const approved = await session.preview(put(entity('b')), base);
    const pending = session.query({ type: 'get', ref: ref('a') });
    available = false;
    await assert.rejects(session.query({ type: 'manifest' }), { code: 'ACCESS_DENIED' });
    available = true;
    await assert.rejects(pending, { code: 'ACCESS_DENIED' });
    await assert.rejects(session.commit(approved.reviewId), { code: 'UNREVIEWED_PATCH' });
    const rows = await session.query({ type: 'page' });
    assert.deepEqual(rows.items.map(i => i.ref.id), ['a']);
    assert.equal(rows.revision, base);
    assert.equal(fs.existsSync(path.join(f.root, pathFor(entity('b')))), false);
  });
}

test('a restored same-epoch grant issues new continuations without reviving retired ones', async t => {
  const f = fixture(t, [doc('category','items'), entity('a'), entity('b')]);
  const session = await f.open();
  await session.ready();
  const query = { type: 'page', limit: 1 };
  const first = await session.query(query);
  f.profile.allowedDocuments = { shop: ['a'] };
  assert.equal((await session.query(query)).total, 1);
  delete f.profile.allowedDocuments;
  await assert.rejects(session.query({ ...query, cursor: first.next }), { code: 'CURSOR_EXPIRED' });
  const restored = await session.query(query);
  assert.equal((await session.query({ ...query, cursor: restored.next })).items[0].ref.id, 'b');
});

test('a change of principal needs a new session and never transfers an existing subscription', async t => {
  const f = fixture(t, [doc('category','items'), entity('a')]);
  let profile = { ...f.profile, principal:'reader', operations:['read'], allowedDocuments:{shop:['a']} };
  const reader = await f.open(() => profile);
  await reader.ready();
  const events = [];
  reader.subscribe(event => events.push(event));
  profile = f.profile;
  f.write(entity('b'));
  const editor = await f.open();
  await editor.verify();
  assert.equal((await editor.query({ type:'page' })).total, 2);
  assert.deepEqual(events, []);
  await assert.rejects(reader.query({ type:'manifest' }), { code:'ACCESS_DENIED' });
});

test('loopback verifies the grant at the response boundary for payloads and errors', async t => {
  const f = fixture(t, [doc('category','items'), entity('a')]);
  const api = require('../core/session.cjs');
  // Keep the real worker, but pause at the return from dispatch, before HTTP sends the result.
  const dispatch = api.dispatch;
  let revoke = false, busy = false;
  t.mock.method(api, 'dispatch', async (...args) => {
    try {
      if (busy) throw Object.assign(Error('BUSY'), { code: 'BUSY' });
      return await dispatch(...args);
    }
    finally {
      if (revoke) {
        revoke = false;
        f.profile.allowedDocuments = { shop: [] };
      }
    }
  });
  const app = await preview(f.root, 0, f.profile);
  f.sessions.add(app);
  const { post } = client(app);
  await until(async () => (await (await post('query', { type: 'manifest' })).json()).complete);
  for (const id of ['a', 'missing']) {
    delete f.profile.allowedDocuments;
    revoke = true;
    const res = await post('query', { type: 'get', ref: ref(id) });
    assert.equal(revoke, false);
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: 'ACCESS_DENIED' });
  }
  for (const simulateFailure of [false, true]) {
    busy = simulateFailure;
    delete f.profile.allowedDocuments;
    revoke = true;
    const initial = await client(app).get('/api/v2/events');
    assert.equal(initial.status, 403);
    assert.deepEqual(await initial.json(), { error: 'ACCESS_DENIED' });
  }
});

for (const phase of ['before', 'after']) {
  test('revocation ' + phase + ' the final writer grant withholds the receipt and respects the publication decision', async t => {
    const f = fixture(t);
    manualWatch(t, f.root);
    const file = path.join(f.root, 'project.md');
    const original = fs.readFileSync(file);
    let armed = false, observed = false;
    const editor = await f.open(() => {
      if (armed && !observed && fs.existsSync(path.join(f.root, '.lore-write.lock')) &&
          fs.readFileSync(file, 'utf8').includes('Updated project')) {
        observed = true;
        const revoke = () => { f.profile.operations = ['read']; };
        if (phase === 'before') revoke();
        else queueMicrotask(revoke);
      }
      return f.profile;
    });
    const base = await editor.ready();
    const change = doc('project','shop', { name: 'Updated project' });
    const diff = await editor.preview(put(change), base);
    armed = true;
    await assert.rejects(editor.commit(diff.reviewId), { code: 'ACCESS_DENIED' });
    assert.equal(observed, true);
    assert.equal(fs.existsSync(path.join(f.root,'.lore-write.lock')), false);
    assert.deepEqual(fs.readFileSync(file), phase === 'before' ? original : Buffer.from(formatDoc(change)));
    const saved = await editor.verify();
    assert.equal(saved === base, phase === 'before');
    assert.equal((await editor.query({ type: 'manifest' })).editable, false);
  });
}

test('event slots include pending connections and disconnects during setup free all slots', async t => {
  const f = fixture(t, [doc('category','items'), entity('a')]);
  const api = require('../core/session.cjs');
  const { Server } = require('node:http');
  const emit = Server.prototype.emit, dispatch = api.dispatch;
  const closed = [], resume = Promise.withResolvers();
  t.mock.method(Server.prototype, 'emit', function (name, ...args) {
    if (name === 'request' && args[0].url === '/api/v2/events') {
      closed.push(once(args[1], 'close'));
    }
    return emit.call(this, name, ...args);
  });
  let hold = false, entered = 0, finished = 0, subscriptions = 0;
  t.mock.method(api, 'dispatch', async (...args) => {
    const result = await dispatch(...args);
    if (hold && entered < 16) {
      if (!entered) {
        const subscribe = args[0].subscribe;
        t.mock.method(args[0], 'subscribe', function (fn) {
          subscriptions++;
          return subscribe(fn);
        });
      }
      entered++;
      await resume.promise;
      finished++;
    }
    return result;
  });
  const app = await preview(f.root, 0, f.profile);
  f.sessions.add(app);
  const { post, get } = client(app);
  await until(async () => (await (await post('query', { type:'manifest' })).json()).complete);
  const { origin, hash } = new URL(app.url);
  const ctrl = new AbortController();
  hold = true;
  const clients = Array.from({length:16}, () => fetch(origin + '/api/v2/events', {
    headers: { Authorization: 'Bearer ' + hash.slice(1) }, signal: ctrl.signal
  }).catch(error => error.name));
  let overflow;
  try {
    await until(() => entered === 16);
    overflow = await get('/api/v2/events');
    await overflow.body.cancel();
    hold = false;
    ctrl.abort();
    await Promise.all(closed);
    assert.equal(subscriptions, 0);
    // A stalled manifest must not block a new live listener.
    const replacement = await get('/api/v2/events');
    await replacement.body.cancel();
    await closed.at(-1);
    assert.equal(replacement.status, 200);
  } finally {
    ctrl.abort();
    resume.resolve();
  }
  assert.deepEqual(await Promise.all(clients), Array(16).fill('AbortError'));
  await until(() => finished === 16);
  assert.equal(subscriptions, 1);
  const reopened = await get('/api/v2/events');
  await reopened.body.cancel();
  assert.equal(subscriptions, 2);
  assert.deepEqual([overflow.status, reopened.status], [429, 200]);
});

test('cancelled waiting reads free their queue slots before an active worker returns', async t => {
  const f = fixture(t, [doc('category','items'), entity('a')]);
  const a = await f.open(), b = await f.open(), c = await f.open();
  await Promise.all([a.ready(), b.ready(), c.ready()]);
  const query = { type:'page' };
  const active = a.query(query);
  const cancelled = Array.from({ length:32 }, (_, i) => {
    const requestId = 'queued-' + i;
    const pending = b.query({ ...query, requestId });
    return { requestId, checked: assert.rejects(pending, { code:'ABORTED' }) };
  });
  for (const {requestId} of cancelled) assert.equal(b.cancel(requestId), true);
  const replacement = c.query(query);
  let first, second;
  await assert.doesNotReject(async () => {
    [first, second] = await Promise.all([active, replacement, ...cancelled.map(j => j.checked)]);
  });
  assert.equal(first.total, 1);
  assert.deepEqual(second, first);
});

test('strict query tags and typed review approval over authenticated loopback', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('one', { body: 'A'.repeat(66000) })]);
  const app = await preview(f.root, 0, f.profile, { cacheDir: f.cacheDir });
  f.sessions.add(app);
  const { post, get } = client(app);
  const stream = await get('/api/v2/events');
  assert.equal(stream.status, 200);
  const streamReader = stream.body.getReader();
  const query = q => post('query', q).then(r => r.json());
  const status = await until(async () => {
    const value = await query({ type: 'manifest' });
    return value.complete && value;
  });
  assert.equal(status.title, 'Магазин');
  assert.equal(status.editable, true);
  for (const bad of [{ type: 'snapshot' }, { type: 'page', offset: 1 }, { type: 'get', ref: ref('../bad') },
    { type: 'neighbors', ref: ref('one'), depth: 4 }, { type: 'impact', ref: ref('one'), includeNavigation: true },
    { type: 'section', ref: ref('one'), cursor: 4 }]) {
    assert.equal((await post('query', bad)).status, 400);
  }
  const q = { type: 'section', ref: ref('one') };
  const body = await query(q);
  assert.equal(body.items[0].length, 65536);
  assert.equal((await query({ ...q, cursor: body.next })).items[0].length, 464);
  const edit = { ops: put(entity('one', { name: 'After', body: 'Updated article' })), base: status.revision };
  const diff = await post('preview', edit).then(r => r.json());
  assert.equal(diff.counts.blocking, 0);
  assert.equal(fs.readFileSync(path.join(f.root, pathFor(edit.ops[0].doc)), 'utf8').includes('After'), false);
  assert.doesNotMatch(JSON.stringify(diff), /Updated article|private\/|file:\/\//);
  assert.equal((await post('commit', { reviewId: diff.reviewId, scope: f.profile })).status, 403);
  assert.equal((await post('commit', { reviewId: 'f'.repeat(64) })).status, 409);
  assert.equal((await post('commit', { reviewId: diff.reviewId }, { Origin: 'https://other.invalid' })).status, 403);
  const commit = await post('commit', { reviewId: diff.reviewId }).then(r => r.json());
  assert.deepEqual(commit.changedIds, ['one']);
  assert.notEqual(commit.revision, edit.base);
  assert.equal((await post('commit', { reviewId: diff.reviewId })).status, 409);
  assert.equal((await query({ type: 'get', ref: ref('one') })).header.name, 'After');
  assert.deepEqual((await query(q)).items, ['Updated article']);
  const messages = await streamReader.read();
  assert.ok(new TextDecoder().decode(messages.value).includes('data: '));
  await streamReader.cancel();
  assert.equal((await post('preview', edit)).status, 409);
  const readonly = await preview(f.root, 0, { ...f.profile, operations: ['read'] }, { cacheDir: f.cacheDir });
  f.sessions.add(readonly);
  const readerManifest = await client(readonly).post('query', { type: 'manifest' }).then(r => r.json());
  assert.equal(readerManifest.editable, false);
  assert.equal((await client(readonly).post('preview', { ...edit, base: commit.revision })).status, 403);
  assert.equal((await client(readonly).post('commit', { reviewId: diff.reviewId })).status, 403);
});

test('root limit, no implicit session grant, abort and manual revision conflicts', async t => {
  const f = fixture(t), b = fixture(t), c = fixture(t);
  await assert.rejects(require('../core/session.cjs').openSession(f.root), /ACCESS_DENIED/);
  await assert.rejects(f.open({ ...f.profile, roots: { shop: b.root } }), /ACCESS_DENIED/);
  const first = await f.open();
  await first.ready();
  const second = await b.open();
  await second.ready();
  await assert.rejects(c.open(), /ROOT_LIMIT/);
  await first.close();
  const third = await c.open();
  await third.ready();
  const ctrl = new AbortController();
  const pending = third.query({ type: 'page' }, ctrl.signal);
  ctrl.abort();
  await assert.rejects(pending, /ABORTED/);
  const { revision } = await third.query({ type: 'manifest' });
  const review = await third.preview(put(doc('category', 'items')), revision);
  c.write(doc('category', 'changed'));
  await third.verify();
  await assert.rejects(third.commit(review.reviewId), /STALE_BASE|UNREVIEWED_PATCH/);
  assert.equal(fs.existsSync(path.join(c.root, 'categories/items/category.md')), false);
});

test('v2 CLI only prints a redacted URL and cleans up its private launcher file', async t => {
  const f = fixture(t);
  const proc = spawn(process.execPath, ['bin/lore.cjs', 'preview', f.root, '--no-open', '--json'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(proc, 'exit');
  f.sessions.add({ close: async () => { proc.kill('SIGTERM'); await exit; } });
  const [data] = await Promise.race([once(proc.stdout, 'data'), exit.then(() => assert.fail('Preview exited early'))]);
  const { url, urlFile, version } = JSON.parse(String(data));
  assert.equal(version, 2);
  assert.equal(new URL(url).hash.length, 0);
  assert.equal(fs.statSync(urlFile).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(urlFile)).mode & 0o777, 0o700);
  assert.ok(!urlFile.startsWith(f.root));
  const privateURL = fs.readFileSync(urlFile, 'utf8').trim();
  assert.ok(new URL(privateURL).hash.length > 32);
  assert.ok(!String(data).includes(new URL(privateURL).hash));
  assert.equal((await client({ url: privateURL }).post('query', { type: 'manifest' })).status, 200);
  proc.kill('SIGTERM');
  assert.deepEqual(await exit, [0, null]);
  assert.equal(fs.existsSync(urlFile), false);
});

test('idle sessions release their worker and reopen under the latest grant', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('one'), entity('two')]);
  const session = await f.open();
  await session.ready();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { next } = await session.query({ type: 'page', limit: 1 });
  t.mock.timers.tick(60000);
  t.mock.timers.reset();
  f.profile.allowedDocuments = { shop: ['two'] };
  f.profile.epoch++;
  f.write(entity('two', { name: 'Edited while idle' }));
  await session.ready();
  await assert.rejects(session.query({ type: 'page', limit: 1, cursor: next }), /CURSOR_EXPIRED/);
  const result = await session.query({ type: 'page' });
  assert.deepEqual(result.items.map(item => item.name), ['Edited while idle']);
});

test('one active read and 32 waiting reads fit a shared root, overflow is busy and retry succeeds', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('a')]);
  const a = await f.open(), b = await f.open();
  await Promise.all([a.ready(), b.ready()]);
  // Dispatch synchronously so the active worker cannot finish delivery
  // until both sessions have filled their shared queue.
  const read = client => client.query({ type: 'page' });
  const accepted = Array.from({ length: 33 }, (_, i) => read(i % 2 ? a : b));
  const rejected = assert.rejects(read(a), /BUSY/);
  const batches = await Promise.all(accepted);
  await rejected;
  for (const batch of batches) assert.equal(batch.total, 1);
  assert.equal((await read(b)).total, 1);
});

test('a revoked approval cannot install files while the editor worker is awaiting the writer lock', async t => {
  const f = fixture(t);
  const editor = await f.open();
  const revision = await editor.ready();
  const diff = await editor.preview(put(doc('category', 'items')), revision);
  const save = editor.commit(diff.reviewId);
  f.profile.epoch++;
  f.profile.operations = ['read'];
  await assert.rejects(save, /CONFLICT|ACCESS_DENIED|STALE_BASE/);
  assert.equal(fs.existsSync(path.join(f.root, 'categories/items/category.md')), false);
});

test('a narrower grant during event delivery cannot see an earlier listener’s full delta', async t => {
  const f = fixture(t);
  const session = await f.open();
  await session.ready();
  const events = [];
  let revoked = false;
  session.subscribe(event => {
    if (event.complete && event.changedIds?.length) {
      revoked = true;
      f.profile.allowedDocuments = { shop: [] };
      f.profile.epoch++;
    }
  });
  session.subscribe(event => { if (revoked) events.push(event); });
  f.write(doc('category', 'hidden-change'));
  await assert.rejects(session.verify(), /ACCESS_DENIED/);
  assert.equal(revoked, true);
  assert.doesNotMatch(JSON.stringify(events), /hidden-change|changedIds|invalidatedIds/);
});

test('files that arrive while a project opens for the first time are read, not reported as a broken index', async t => {
  const f = fixture(t, [doc('category', 'items'), ...Array.from({ length: 300 }, (_, i) => entity('item-' + i))]);
  const s = await f.open(), phases = [];
  let late = 0;
  s.subscribe(event => {
    phases.push(event.state);
    // Twice in a row: the second build is disturbed as well.
    if (event.phase === 'verifying' && late < 2) f.write(entity('late-' + ++late));
  });
  await s.ready();
  assert.equal(late, 2);
  assert.ok(!phases.includes('degraded'), phases.join());
  const page = await s.query({ type: 'page', ids: ['late-1', 'late-2'] });
  assert.deepEqual(page.items.map(item => item.ref.id).sort(), ['late-1', 'late-2']);
});

test('a damaged first build reports a safe diagnostic and can retry after repair', async t => {
  const f = fixture(t);
  const file = f.write(doc('category', 'broken'));
  fs.writeFileSync(file, '---\nlore: 2\nkind: category\nid: mismatch\n---\n');
  const session = await f.open();
  await assert.rejects(session.ready(), /INDEX_FAILED/);
  const status = await session.query({ type: 'manifest' });
  assert.equal(status.state, 'degraded');
  assert.equal(status.complete, false);
  assert.equal(status.revision, null);
  assert.deepEqual(status.diagnostics, [{ code: 'PATH_MISMATCH' }]);
  assert.equal(JSON.stringify(status).includes(f.root), false);
  f.write(doc('category', 'broken'));
  assert.equal((await session.query({ type: 'manifest', retry: true })).complete, true);
});

test('an interrupted reader rejects the pending request and the next request uses a new worker', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('one')]);
  const session = await f.open();
  await session.ready();
  const started = once(process, 'worker');
  const pending = session.query({ type: 'page' });
  const failed = assert.rejects(pending, /WORKER_FAILED/);
  const [reader] = await started;
  await reader.terminate();
  await failed;
  assert.equal((await session.query({ type: 'page' })).items[0].name, 'one');
});

test('lost roots do not escape the loopback error boundary, including on event subscription', async t => {
  const f = fixture(t);
  const app = await preview(f.root);
  f.sessions.add(app);
  const { post, get } = client(app);
  await until(async () => (await post('query', { type: 'manifest' }).then(r => r.json())).complete);
  fs.renameSync(f.root, path.join(f.base, 'moved'));
  for (const response of [await get('/api/v2/events'), await post('query', { type: 'page' })]) {
    assert.equal(response.status, 409);
    assert.equal((await response.text()).includes(f.root), false);
  }
});

test('a dependency edit observed under the writer lock blocks installation but own notifications do not', async t => {
  const category = doc('category', 'items'), item = entity('one', { body: 'original' });
  const f = fixture(t, [category, item]);
  const original = fs.watch;
  let changed, target, notify;
  t.mock.method(fs, 'watch', function (dir, options, listener) {
    if (dir === f.root) notify = listener;
    return original.call(this, dir, options, listener);
  });
  const editor = await f.open(() => {
    if (target && !changed && fs.existsSync(path.join(f.root, '.lore-write.lock'))) {
      changed = true;
      if (target === category) f.write({ ...category, body: 'New rule' });
      notify('change', pathFor(target));
      notify('rename', path.posix.dirname(pathFor(target)));
    }
    return f.profile;
  });
  const base = await editor.ready();
  const edit = put({ ...item, body: 'changed' });
  const draft = await editor.preview(edit, base);
  target = category;
  await assert.rejects(editor.commit(draft.reviewId), /CONFLICT|STALE_BASE/);
  assert.ok(changed);
  assert.ok(fs.readFileSync(path.join(f.root, pathFor(item))).equals(formatDoc(item)));
  assert.match(fs.readFileSync(path.join(f.root, pathFor(category)), 'utf8'), /New rule/);
  const fresh = await editor.ready();
  assert.notEqual(fresh, base);
  const next = await editor.preview(edit, fresh);
  changed = false;
  target = item;
  const receipt = await editor.commit(next.reviewId);
  assert.ok(changed);
  assert.deepEqual(receipt.changedIds, ['one']);
  assert.deepEqual((await editor.query({ type: 'section', ref: ref('one') })).items, ['changed']);
});

for (const from of [1, 2]) {
  test('desktop refuses a browser preview after the folder changes from v' + from + ' to v' + (3 - from), async t => {
    const f = fixture(t), swap = path.join(f.base, 'swap');
    const v1 = path.join(__dirname, '..', 'examples', 'approval');
    if (from === 1) {
      fs.renameSync(f.root, swap);
      fs.cpSync(v1, f.root, { recursive: true });
    } else fs.cpSync(v1, swap, { recursive: true });
    const { api, opened } = await desktop(f);
    await api.open();
    if (from === 2) await until(async () => (await api.v2.query({ type: 'manifest' })).complete);
    fs.renameSync(f.root, path.join(f.base, 'before'));
    fs.renameSync(swap, f.root);
    const allowed = await api.browser().then(() => true, () => false);
    assert.equal(allowed, false);
    assert.equal(opened(), 0);
  });
}

for (const action of ['home', 'open']) {
  test('a delayed initial load cannot replace a later ' + action + ' selection', async t => {
    const f = fixture(t), initial = path.join(f.base, 'initial');
    fs.mkdirSync(initial);
    fs.writeFileSync(path.join(initial, 'project.md'), formatDoc(doc('project', 'old')));
    const { api } = await desktop(f, initial);
    const realpath = fs.promises.realpath;
    let held, release, calls = 0;
    const paused = new Promise(resolve => { held = resolve; });
    t.mock.method(fs.promises, 'realpath', async function (dir, ...args) {
      const result = await realpath.call(this, dir, ...args);
      if (dir === initial && ++calls === 2) await new Promise(resolve => { release = resolve; held(); });
      return result;
    });
    const slow = api.load();
    await paused;
    try { await api[action](); } finally { release(); }
    assert.equal((await slow)?.project, undefined);
    if (action === 'home') {
      assert.equal(await api.load(), null);
      await assert.rejects(api.v2.query({ type: 'manifest' }));
    } else {
      assert.equal((await api.load()).project, 'shop');
      assert.equal((await api.v2.query({ type: 'manifest' })).project, 'shop');
    }
    assert.equal((await api.list()).some(item => item.name === 'old'), false);
  });
}

test('a lost warm root before verification cannot throw from the startup timer', async t => {
  const f = fixture(t);
  const first = await f.open();
  await first.ready();
  await first.close();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const warm = await f.open();
  const moved = path.join(f.base, 'moved');
  fs.renameSync(f.root, moved);
  try { t.mock.timers.tick(1500); } finally { t.mock.timers.reset(); }
  await assert.rejects(warm.query({ type: 'manifest' }), /INDEX_PENDING/);
  fs.renameSync(moved, f.root);
  await warm.ready();
  assert.equal((await warm.query({ type: 'manifest' })).complete, true);
});

test('a restricted reader cancels its own wait without aborting the editor’s cold build', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('one')]);
  const editor = await f.open();
  const reader = await f.open({ ...f.profile, principal: 'reader', operations: ['read'], allowedCategories: ['items'] });
  const waiter = assert.rejects(reader.ready(), /ABORTED/);
  assert.equal(reader.cancel('index'), true);
  await waiter;
  await editor.ready();
  assert.equal((await editor.query({ type: 'manifest' })).complete, true);
  assert.equal((await reader.query({ type: 'page' })).items.length, 1);
});

test('a subscribed idle client receives an external change without polling', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('one')]);
  const session = await f.open();
  const revision = await session.ready();
  const updates = [];
  const stop = session.subscribe(delta => updates.push(delta));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await session.query({ type: 'page' });
  t.mock.timers.tick(60000);
  t.mock.timers.reset();
  f.write(entity('one', { name: 'After idle' }));
  await until(() => updates.some(event => event.complete && event.revision !== revision));
  assert.equal((await session.query({ type: 'page' })).items[0].name, 'After idle');
  stop();
});

test('concurrent session connections share the SQLite budget while a cold builder keeps its independent cache', t => {
  const f = fixture(t, [doc('category', 'items'), entity('one')]);
  const monitor = path.join(f.base, 'sqlite-caches.cjs'), log = path.join(f.base, 'cache-log');
  fs.writeFileSync(monitor, `
    const { DatabaseSync } = require('node:sqlite');
    const { workerData, isMainThread, parentPort } = require('node:worker_threads');
    const fs = require('node:fs');
    let role = isMainThread ? 'host' : workerData.editor ? 'editor' : 'reader';
    // An index worker is told its job after it has started.
    if (workerData?.marker) parentPort.on('message', ({ type }) => { role = type === 'build' ? 'cold' : 'refresh'; });
    const exec = DatabaseSync.prototype.exec;
    DatabaseSync.prototype.exec = function (sql) {
      const result = exec.call(this, sql);
      if (/cache_size/i.test(sql) && this.prepare('PRAGMA database_list').get().file.endsWith('index.sqlite')) {
        const size = schema => -this.prepare('PRAGMA ' + schema + '.cache_size').get().cache_size;
        fs.appendFileSync(process.env.LOG, JSON.stringify([role, size('main'), size('temp')]) + '\\n');
      }
      return result;
    };
  `);
  execFileSync(process.execPath, ['--require', monitor, '-e', `
    const { openSession } = require('./core/session.cjs');
    (async () => {
      const profile = JSON.parse(process.env.PROFILE);
      const session = await openSession(profile.roots.shop, profile);
      try {
        const rev = await session.ready();
        await session.query({ type: 'page' });
        await session.preview([{op:'put', doc:{lore:2,kind:'category',id:'new',name:'New',body:''}}], rev);
        await session.verify();
      } finally { await session.close(); }
    })();
  `], { env: { ...process.env, LOG: log, PROFILE: JSON.stringify(f.profile) } });
  const caches = {};
  for (const line of fs.readFileSync(log, 'utf8').trim().split('\n')) {
    const [role, main, temp] = JSON.parse(line);
    caches[role] = { main, temp };
  }
  // A full build is rare and alone: it may use more, and gives it all back.
  assert.equal(caches.cold.main, 262144);
  let total = 0;
  for (const role of ['host', 'refresh', 'editor', 'reader']) {
    const { main, temp } = caches[role];
    assert.ok(main > 0 && temp >= 0);
    total += main + temp;
  }
  assert.ok(total <= 32768, JSON.stringify(caches));
});

test('a cached desktop preview is closed if its folder changes format', async t => {
  const f = fixture(t);
  const swap = path.join(f.base, 'version-two');
  fs.renameSync(f.root, swap);
  fs.cpSync(path.join(__dirname, '..', 'examples', 'approval'), f.root, { recursive: true });
  const { api, opened } = await desktop(f);
  await api.open();
  const { origin } = new URL(await api.browser());
  assert.equal((await fetch(origin + '/studio/')).status, 200);
  fs.renameSync(f.root, path.join(f.base, 'old'));
  fs.renameSync(swap, f.root);
  assert.equal(await api.browser().then(() => true, () => false), false);
  assert.equal(opened(), 1);
  await assert.rejects(fetch(origin + '/studio/'));
});

// Deliver exactly one OS hint. A second, more specific notification would
// hide a parent-only replacement or a lost debounce at the idle boundary.
function manualWatch(t, root) {
  const original = fs.watch, observers = new Set();
  t.mock.method(fs, 'watch', function (dir, options, listener) {
    if (dir !== root) return original.call(this, dir, options, listener);
    const observer = new EventEmitter();
    observers.add(listener);
    observer.close = () => observers.delete(listener);
    return observer;
  });
  return key => {
    assert.ok(observers.size > 0);
    for (const listener of observers) listener('rename', key);
  };
}

test('a parent-only hint before commit blocks a stale review of an in-place category edit', async t => {
  const category = doc('category', 'items'), item = entity('one');
  const f = fixture(t, [category, item]);
  const notify = manualWatch(t, f.root);
  const editor = await f.open();
  const before = await editor.ready();
  const diff = await editor.preview(put({ ...item, name: 'Obsolete' }), before);
  assert.equal(diff.counts.blocking, 0);
  f.write({ ...category, attributes: [{ key: 'price', name: 'Price', type: 'integer' }] });
  notify('categories/items');
  await assert.rejects(editor.commit(diff.reviewId), /STALE_BASE|CONFLICT|INDEX_PENDING/);
  assert.deepEqual(fs.readFileSync(path.join(f.root, pathFor(item))), formatDoc(item));
  assert.notEqual(await editor.ready(), before);
  const current = await editor.query({ type: 'get', ref: ref('items'), fresh: true });
  assert.equal(current.header.attributes[0].key, 'price');
});

for (const [sibling, atomic] of [[doc('category', 'items'), true], [entity('other'), true], [entity('other'), false]]) {
  const change = atomic ? 'an atomic replacement' : 'an in-place edit';
  test('a parent-only hint blocks ' + change + ' of ' + pathFor(sibling), async t => {
    const item = entity('one', { body: 'original' });
    const f = fixture(t, [doc('category', 'items'), item, sibling]);
    const notify = manualWatch(t, f.root);
    let armed = false, changed = false;
    const editor = await f.open(() => {
      if (armed && !changed && fs.existsSync(path.join(f.root, '.lore-write.lock'))) {
        changed = true;
        const file = path.join(f.root, pathFor(sibling));
        fs.writeFileSync(atomic ? file + '.tmp' : file, formatDoc({ ...sibling, body: 'updated' }));
        if (atomic) fs.renameSync(file + '.tmp', file);
        notify(path.posix.dirname(pathFor(sibling)));
      }
      return f.profile;
    });
    const before = await editor.ready();
    const edit = put({ ...item, body: 'obsolete' });
    const diff = await editor.preview(edit, before);
    armed = true;
    await assert.rejects(editor.commit(diff.reviewId), /STALE_BASE|CONFLICT/);
    assert.ok(changed);
    assert.ok(fs.readFileSync(path.join(f.root, pathFor(item))).equals(formatDoc(item)));
    assert.notEqual(await editor.ready(), before);
    assert.deepEqual((await editor.query({ type: 'section', ref: ref(sibling.id) })).items, ['updated']);
  });
}

for (const change of ['none', 'addition', 'removal', 'replacement', ...(path.sep === '/' ? ['literal backslash'] : [])]) {
  test('a root basename hint checks project.md siblings during publication: ' + change, async t => {
    const name = change === 'literal backslash' ? '.a\\b' : change === 'replacement' ? '.shop' : 'root';
    const f = fixture(t, [doc('category', 'items'), entity('one')], name);
    const manifest = path.join(f.root, 'project.md');
    const original = fs.readFileSync(manifest);
    const sibling = path.join(f.root, change === 'removal' ? 'categories' : 'templates');
    if (change === 'none' || change === 'replacement') fs.mkdirSync(sibling);
    fs.writeFileSync(path.join(f.root, 'README.md'), 'Unrelated notes');
    const notify = manualWatch(t, f.root);
    let armed = false, seen = false;
    const session = await f.open(() => {
      if (armed && !seen && fs.existsSync(path.join(f.root, '.lore-write.lock')) &&
          fs.readFileSync(manifest, 'utf8').includes('New graph')) {
        seen = true;
        if (change === 'removal' || change === 'replacement') fs.renameSync(sibling, sibling + '-old');
        if (change === 'addition' || change === 'replacement') fs.mkdirSync(sibling);
        notify(path.basename(f.root));
      }
      return f.profile;
    });
    const rev = await session.ready();
    const diff = await session.preview(put(doc('project', 'shop', { name: 'New graph' })), rev);
    armed = true;
    if (change === 'none' || change === 'literal backslash') {
      await session.commit(diff.reviewId);
      assert.equal((await session.query({ type: 'manifest' })).complete, true);
      assert.notEqual(await session.ready(), rev);
      assert.equal((await session.query({ type: 'get', ref: ref('shop'), fresh: true })).header.name, 'New graph');
    } else {
      await assert.rejects(session.commit(diff.reviewId), /STALE_BASE|CONFLICT/);
      assert.deepEqual(fs.readFileSync(manifest), original);
      assert.equal(fs.existsSync(sibling), change !== 'removal');
      if (change === 'removal') {
        assert.notEqual(await session.ready(), rev);
        await assert.rejects(session.query({ type: 'get', ref: ref('one'), fresh: true }), { code: 'NOT_FOUND' });
      }
    }
    assert.ok(seen);
    assert.ok(!fs.existsSync(path.join(f.root, '.lore-write.lock')));
  });
}

test('a root basename hint after the final gate is reconciled on publication', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('one')]);
  const notify = manualWatch(t, f.root);
  let armed = false, seen = false;
  const session = await f.open(() => {
    if (armed && !seen && fs.existsSync(path.join(f.root, '.lore-write.lock')) &&
        fs.readFileSync(path.join(f.root, 'project.md'), 'utf8').includes('New graph')) {
      seen = true;
      queueMicrotask(() => {
        fs.renameSync(path.join(f.root, 'categories'), path.join(f.root, 'old-categories'));
        notify(path.basename(f.root));
      });
    }
    return f.profile;
  });
  const rev = await session.ready();
  const diff = await session.preview(put(doc('project', 'shop', { name: 'New graph' })), rev);
  armed = true;
  await session.commit(diff.reviewId);
  assert.ok(seen);
  await session.ready();
  await assert.rejects(session.query({ type: 'get', ref: ref('one'), fresh: true }), { code: 'NOT_FOUND' });
});

test('a root basename hint matching a data tree cannot authorize a project.md write', async t => {
  const f = fixture(t, [doc('category', 'items'), entity('one')], 'categories');
  const notify = manualWatch(t, f.root);
  const manifest = path.join(f.root, 'project.md');
  const original = fs.readFileSync(manifest);
  let armed = false, seen = false;
  const session = await f.open(() => {
    if (armed && !seen && fs.existsSync(path.join(f.root, '.lore-write.lock'))) {
      seen = true;
      f.write(entity('one', { body: 'changed outside the editor' }));
      notify(path.basename(f.root));
    }
    return f.profile;
  });
  const rev = await session.ready();
  const diff = await session.preview(put(doc('project', 'shop', { name: 'New graph' })), rev);
  armed = true;
  await assert.rejects(session.commit(diff.reviewId), /STALE_BASE|CONFLICT/);
  assert.ok(seen);
  assert.deepEqual(fs.readFileSync(manifest), original);
});

test('an ambiguous directory hint for a journal staging file still permits a clean save', async t => {
  const item = entity('one', { body: 'initial' });
  const f = fixture(t, [doc('category', 'items'), item, entity('other')]);
  const notify = manualWatch(t, f.root);
  const dir = path.posix.dirname(pathFor(item));
  let armed = false, observed = false;
  const session = await f.open(() => {
    if (armed && !observed && fs.readdirSync(path.join(f.root, dir)).some(name => name.startsWith('.lore-'))) {
      observed = true;
      notify(dir);
    }
    return f.profile;
  });
  const rev = await session.ready();
  const diff = await session.preview(put({ ...item, body: 'saved' }), rev);
  armed = true;
  await session.commit(diff.reviewId);
  assert.equal(observed, true);
  assert.deepEqual((await session.query({ type: 'section', ref: ref('one') })).items, ['saved']);
});

for (const offset of [50, 200]) {
  test('a single edit ' + offset + ' ms before idle expiry survives debounce or in-flight refresh', async t => {
    const item = entity('one');
    const f = fixture(t, [doc('category', 'items'), item]);
    const notify = manualWatch(t, f.root);
    const session = await f.open();
    const rev = await session.ready();
    const updates = [];
    const off = session.subscribe(event => updates.push(event));
    t.mock.timers.enable({ apis: ['setTimeout'] });
    await session.query({ type: 'page' });
    t.mock.timers.tick(60000 - offset);
    f.write({ ...item, name: 'Before expiry' });
    notify(pathFor(item));
    if (offset > 150) {
      t.mock.timers.tick(150);
      t.mock.timers.tick(offset - 150);
    } else t.mock.timers.tick(offset);
    t.mock.timers.tick(1400);
    t.mock.timers.reset();
    const ready = await until(() => updates.find(e => e.complete && e.revision !== rev));
    assert.deepEqual(ready.changedIds, [item.id]);
    // A later edit must still reach this same subscription. No intervening
    // query wakes the root and no duplicate watcher hint assists delivery.
    await delay(50);
    f.write({ ...item, name: 'After expiry' });
    notify(pathFor(item));
    await until(() => updates.some(e => e.complete && ![rev, ready.revision].includes(e.revision)));
    assert.equal((await session.query({ type: 'page' })).items[0].name, 'After expiry');
    off();
  });
}

for (const change of ['addition', 'deletion', 'in-place edit']) {
  test('a parent-only hint detects a sibling ' + change + ' while staging a save', async t => {
    const one = entity('one'), two = entity('two');
    const f = fixture(t, [doc('category', 'items'), one, ...(change === 'deletion' ? [two] : [])]);
    const notify = manualWatch(t, f.root);
    const dir = path.posix.dirname(pathFor(one));
    let armed = false, observed = false;
    const editor = await f.open(() => {
      if (armed && !observed && fs.readdirSync(path.join(f.root, dir)).some(name => name.startsWith('.lore-'))) {
        observed = true;
        if (change === 'addition') f.write(two);
        else if (change === 'deletion') fs.unlinkSync(path.join(f.root, pathFor(two)));
        else f.write({ ...two, name: 'changed without a rename' });
        notify(dir);
      }
      return f.profile;
    });
    const rev = await editor.ready();
    const diff = await editor.preview(put({ ...one, name: 'obsolete' }), rev);
    armed = true;
    await assert.rejects(editor.commit(diff.reviewId), /CONFLICT|STALE_BASE/);
    assert.ok(observed);
    assert.ok(fs.readFileSync(path.join(f.root, pathFor(one))).equals(formatDoc(one)));
    assert.notEqual(await editor.ready(), rev);
    assert.equal((await editor.query({ type: 'page' })).total, change === 'deletion' ? 1 : 2);
  });
}

test('draining the final restricted delta releases its slot without another minute of warming', async t => {
  const item = entity('one');
  const first = fixture(t, [doc('category', 'items'), item]);
  const second = fixture(t), third = fixture(t);
  const notify = manualWatch(t, first.root);
  const reader = await first.open({ ...first.profile, allowedCategories: ['items'], operations: ['read'] });
  const revision = await reader.ready();
  const active = await second.open();
  await active.ready();
  await assert.rejects(third.open(), /ROOT_LIMIT/);
  const updates = [];
  const off = reader.subscribe(event => updates.push(event));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await reader.query({ type: 'page' });
  t.mock.timers.tick(59950);
  first.write({ ...item, name: 'Last change' });
  notify(pathFor(item));
  t.mock.timers.tick(50);
  t.mock.timers.reset();
  await until(() => updates.some(event => event.complete && event.revision !== revision));
  // Wait for worker shutdown without advancing the idle clock again.
  const next = await until(async () => {
    try { return await third.open(); }
    catch (error) { if (error.code !== 'ROOT_LIMIT') throw error; }
  });
  await next.ready();
  assert.equal((await active.query({ type: 'manifest' })).complete, true);
  await assert.rejects(reader.query({ type: 'page' }), /ROOT_LIMIT/);
  await next.close();
  assert.equal((await reader.query({ type: 'page' })).items[0].name, 'Last change');
  off();
});

test('definition pages are fresh, grant and query bound, and contain only stable summaries', async t => {
  const f = fixture(t, [
    ...Array.from({ length: 53 }, (_, n) => doc('category', 'c-' + n)),
    doc('category', 'last', { name: 'Щука', parent: 'c-0', body: 'Private' }),
    doc('type', 'cost'), doc('field', 'bundle'), doc('relation', 'buys'),
    entity('apple', { category: 'last' })
  ]);
  const session = await f.open();
  const q = { type: 'definitions', kind: 'category' };
  await assert.rejects(session.query(q), { code: 'INDEX_PENDING' });
  await session.ready();
  const first = await session.query(q);
  assert.equal(first.items.length, 50);
  assert.equal(first.complete, false);
  const tail = await session.query({ ...q, cursor: first.next });
  assert.equal(tail.complete, true);
  assert.equal(tail.next, null);
  assert.equal(new Set([...first.items, ...tail.items].map(item => item.ref.id)).size, 54);
  assert.deepEqual(tail.items.at(-1), { ref: ref('last'), name: 'Щука', parent: 'c-0' });
  assert.deepEqual((await session.query({ ...q, text: 'щук' })).items, tail.items.slice(-1));
  assert.deepEqual((await session.query({ ...q, ids: ['last','apple'] })).items, tail.items.slice(-1));
  for (const kind of ['type','field','relation']) assert.equal((await session.query({ ...q, kind })).items.length, 1);
  await assert.rejects(session.query({ ...q, kind: 'entity' }), { code: 'INVALID_QUERY' });
  for (const overrides of [{ kind: 'type' }, { limit: 1 }, { text: 'Щука' }]) {
    await assert.rejects(session.query({ ...q, ...overrides, cursor: first.next }), { code: 'CURSOR_EXPIRED' });
  }
  f.profile.epoch++;
  await assert.rejects(session.query({ ...q, cursor: first.next }), { code: 'CURSOR_EXPIRED' });
  const { next } = await session.query(q);
  f.write(doc('category', 'added'));
  await session.verify();
  await assert.rejects(session.query({ ...q, cursor: next }), { code: 'CURSOR_EXPIRED' });
  for (const change of [{ allowedFields: ['name'] }, { operations: ['read'] },
    { allowedDocuments: { shop: ['last'] } }, { allowedCategories: ['last'] }, { audiences: ['public'] }]) {
    const restricted = await f.open({ ...f.profile, ...change });
    for (const text of ['Щука','unknown']) {
      await assert.rejects(restricted.query({ ...q, text }), { code: 'ACCESS_DENIED' });
    }
  }
  f.profile.allowedFields = [];
  await assert.rejects(session.query({ ...q, cursor: next }), { code: 'ACCESS_DENIED' });
});

test('preview pages keep the same review and commit only the definition', async t => {
  const f = fixture(t, [doc('category', 'items'), ...Array.from({ length: 53 }, (_, i) => entity('e-' + i))]);
  const session = await f.open();
  await session.ready();
  const { revision } = await session.query({ type: 'manifest' });
  const ops = put(doc('category', 'items', { attributes: [{ key: 'a', name: 'A', type: 'integer', required: true }] }));
  const first = await session.preview(ops, revision);
  assert.equal(first.review.length, 50);
  const { dispatch } = require('../core/session.cjs');
  const tail = await dispatch(session, 'preview', { ops, base: revision, offset: 50, limit: 50 });
  assert.equal(tail.reviewId, first.reviewId);
  assert.equal(tail.review.length, 3);
  assert.equal(tail.preview.length, 4);
  assert.equal(new Set([...first.review,...tail.review].map(issue => issue.ref.id)).size, 53);
  for (const page of [{ offset: -1 }, { limit: 101 }]) {
    await assert.rejects(dispatch(session, 'preview', { ops, base: revision, ...page }), { code: 'INVALID_QUERY' });
  }
  await session.commit(first.reviewId);
  assert.deepEqual((await session.query({ type: 'get', ref: ref('items') })).header.attributes, ops[0].doc.attributes);
});

test('definition fields include parent and bundle origins without exposing values, late searches continue', async t => {
  const fields = Array.from({ length: 51 }, (_, i) => ({ name: 'Field ' + i, key: 'f' + i, type: 'integer', default: 42 }));
  const f = fixture(t, [
    ...Array.from({ length: 1000 }, (_, n) => doc('category', 'c-' + n)),
    doc('category', 'weapons', { attributes: fields }),
    doc('field', 'size', { key: 'size', type: 'integer' }),
    doc('field', 'measure', { bundles: ['size'] }),
    doc('category', 'swords', { parent: 'weapons', bundles: ['measure'] })
  ]);
  const session = await f.open();
  await session.ready();
  const q = { type: 'definitionFields', parent: 'swords' };
  const first = await session.query(q);
  assert.equal(first.items.length, 50);
  const last = await session.query({ ...q, cursor: first.next });
  assert.equal(last.items.length, 2);
  const items = [...first.items, ...last.items];
  assert.deepEqual(items.find(item => item.key === 'f50'), {
    name: 'Field 50', key: 'f50', type: 'integer', ref: ref('weapons'), origin: 'weapons'
  });
  assert.equal(items.find(item => item.key === 'size').ref.id, 'size');
  const search = { type: 'definitions', kind: 'category', text: 'weapons' };
  const page = await session.query(search);
  assert.equal(page.items.length, 0);
  assert.ok(page.next);
  assert.deepEqual((await session.query({ ...search, cursor: page.next })).items.map(item => item.ref.id), ['weapons']);
  f.profile.operations = ['read'];
  await assert.rejects(session.query(q), { code: 'ACCESS_DENIED' });
});

test('editor fields bind one category or edge, keep raw overrides out of restricted pages and preserve defaults', async t => {
  const field = (key, type, value) => ({ key, name: key, type, default: value });
  const f = fixture(t, [
    doc('category', 'base', { name: 'Base', shape: 'diamond', attributes: [
      field('name', 'boolean', false), field('body', 'integer', 0), { key: 'price', name: 'Price', type: 'money' }
    ] }),
    doc('type', 'money', { attributes: [{ key: 'amount', name: 'Amount', type: 'decimal', precision: 2 }] }),
    doc('category', 'items', { parent: 'base', attributes: Array.from({ length: 48 }, (_, i) => field('f'+i,'integer',i)) }),
    doc('relation','uses',{ attributes: [field('note','text','Details')] }),
    entity('apple', { name: 'A', body: 'Not a field', art: 7, symbol: 'box', attributes: { name: 150, price: { amount: '0.10' } } }),
    entity('berry', { category: 'base' })
  ]);
  const query = { type: 'editFields', owner: 'items', ids: ['apple'] };
  const faces = { type: 'faces', ids: ['apple'] };
  const session = await f.open();
  await session.ready();
  const first = await session.query(query);
  assert.equal(first.items.length,50);
  const [name,body,price] = first.items;
  assert.equal(name.origin,'Base');
  assert.equal(name.ref.id,'base');
  assert.equal(name.file,'categories/base/category.md');
  assert.deepEqual(name.values.apple,{ explicit:true, state:'needs_review', raw:150, origin:'base' });
  assert.deepEqual(body.values.apple,{ explicit:false, state:'valid', value:0, origin:'base' });
  assert.equal(price.values.apple.value.amount,'0.10');
  assert.equal(first.types.money.attributes[0].precision,2);
  assert.ok(!JSON.stringify(first).includes('Not a field'));
  assert.equal((await session.query({...query,cursor:first.next})).items[0].field.key,'f47');
  await assert.rejects(session.query({...query,ids:[],cursor:first.next}),{code:'CURSOR_EXPIRED'});
  const relation = await session.query({type:'editFields',owner:'uses'});
  assert.equal(relation.items[0].field.default,'Details');
  const picture = (await session.query(faces)).items[0];
  assert.equal(picture.shape,'diamond');
  assert.equal(picture.categoryName,'items');
  assert.equal(picture.art,7);
  assert.equal(picture.symbol,'box');
  for (const q of [query, faces]) {
    await assert.rejects(session.query({...q,ids:Array(1001).fill('apple')}),{code:'INVALID_QUERY'});
    for (const change of [{allowedFields:['name','body']}, {allowedFields:['attributes.name']},
      {allowedCategories:['items']},{allowedDocuments:{shop:['apple']}},{operations:['read']},{audiences:['local']}]) {
      const restricted = await f.open({...f.profile,...change});
      await assert.rejects(restricted.query(q),{code:'ACCESS_DENIED'});
    }
  }
  await assert.rejects(session.query({...query,ids:['berry']}),{code:'NOT_FOUND'});
  f.profile.epoch++;
  await assert.rejects(session.query({...query,cursor:first.next}),{code:'CURSOR_EXPIRED'});
});

test('grid mode bounds 50 large values, keeping the original text available to the editor',async t=>{
  const text='x'.repeat(24000)+'Ω';
  const f=fixture(t,[doc('category','items',{attributes:[{key:'note',name:'Note',type:'text'}]}),
    ...Array.from({length:50},(_,i)=>entity('e-'+i,{attributes:{note:text}}))]);
  const session=await f.open();
  await session.ready();
  const query={type:'editFields',owner:'items',ids:Array.from({length:50},(_,i)=>'e-'+i)};
  const grid=await session.query({...query,compact:true});
  assert.equal(Object.keys(grid.items[0].values).length,50);
  assert.equal(grid.items[0].values['e-49'].truncated,true);
  assert.ok(Buffer.byteLength(JSON.stringify(grid))<1024*1024);
  assert.equal((await session.query({...query,ids:['e-49']})).items[0].values['e-49'].value,text);
});

test('editor field seek restores a late column and never crosses an owner or cursor boundary',async t=>{
  const f=fixture(t,[doc('category','items',{attributes:Array.from({length:105},(_,i)=>({
    key:'n'+i,name:'N'+i,type:'integer',default:i}))}),entity('record')]);
  const session=await f.open();
  await session.ready();
  const query={type:'editFields',owner:'items',ids:['record'],seek:'n78'};
  const result=await session.query(query);
  assert.equal(result.items[0].field.key,'n50');
  assert.equal(result.items[28].values.record.value,78);
  assert.equal(result.items.length,50);
  await assert.rejects(session.query({...query,seek:'n0',cursor:result.next}),{code:'CURSOR_EXPIRED'});
});

test('reference lookup includes a category and its descendants without leaking unrelated target hints',async t=>{
  const f=fixture(t,[doc('category','items'),doc('category','tools',{parent:'items'}),doc('category','staff'),
    entity('a'),entity('b',{category:'tools'}),entity('c',{category:'staff'})]);
  const session=await f.open();
  await session.ready();
  const q={type:'faces',ids:['a','b','c'],targets:['items']};
  assert.deepEqual((await session.query(q)).items.map(item=>item.ref.id),['a','b']);
  assert.deepEqual((await session.query({...q,targets:['tools','staff']})).items.map(item=>item.ref.id),['b','c']);
  const restricted=await f.open({...f.profile,allowedFields:['name']});
  await assert.rejects(restricted.query(q),{code:'ACCESS_DENIED'});
});

test('edge fields use stable IDs on their source, preserving raw review data and editor grants',async t=>{
  const edges=[{id:'b',type:'owns',weight:2,target:ref('other'),attributes:{size:0}},
    {id:'a',type:'owns',weight:3,target:ref('other')}];
  const fields=[{key:'size',name:'Size',type:'integer',min:1,default:7}];
  const f=fixture(t,[doc('category','items'),entity('item',{relations:edges}),entity('other'),
    doc('relation','owns',{attributes:fields}),doc('relation','likes',{attributes:fields})]);
  const session=await f.open();
  await session.ready();
  const query={type:'editFields',owner:'owns',source:'item',ids:['a','b']};
  const result=await session.query(query);
  assert.deepEqual(result.items[0].values.b,{state:'needs_review',explicit:true,raw:0,origin:'owns'});
  assert.deepEqual(result.items[0].values.a,{state:'valid',explicit:false,value:7,origin:'owns'});
  for(const change of [{owner:'likes'},{source:'other'},{ids:['missing']},{owner:'items',ids:['other']}]){
    await assert.rejects(session.query({...query,...change}),{code:'NOT_FOUND'});
  }
  const reader=await f.open({...f.profile,allowedFields:['relations']});
  await assert.rejects(reader.query(query),{code:'ACCESS_DENIED'});
  await assert.rejects(session.query({...query,ids:Array(51).fill('a')}),{code:'INVALID_QUERY'});
});

test('same-revision reader grant changes drop article and list access without enabling editing',async t=>{
  const f=fixture(t,[doc('category','items'),entity('one',{body:'Hidden body'}),entity('two')]);
  const profile={...f.profile,operations:['read'],allowedFields:['name','body']};
  const session=await f.open(profile);
  await session.ready();
  const manifest=await session.query({type:'manifest'});
  assert.equal(manifest.editable,false);
  assert.deepEqual((await session.query({type:'section',ref:ref('one')})).items,['Hidden body']);
  assert.equal((await session.query({type:'page'})).items.length,2);
  profile.allowedFields=['name'];
  profile.allowedDocuments={shop:['one']};
  profile.epoch++;
  const fresh=await session.query({type:'manifest'});
  assert.equal(fresh.revision,manifest.revision);
  assert.equal(fresh.editable,false);
  await assert.rejects(session.query({type:'section',ref:ref('one')}),{code:'NOT_FOUND'});
  assert.deepEqual((await session.query({type:'page'})).items,[{ref:ref('one'),name:'one'}]);
});

test('shared 24 KiB edge defaults keep all 50 rows and explicit raw repairs within budget',async t=>{
  const note='x'.repeat(24*1024);
  const fields=[{key:'note',name:'Note',type:'text',default:note}];
  const relations=Array.from({length:50},(_,i)=>({id:'edge-'+i,type:'owns',weight:3,target:ref('other'),
    ...(i===49?{attributes:{note:17}}:{})}));
  const f=fixture(t,[doc('category','items'),entity('one',{relations}),entity('other'),
    doc('relation','owns',{attributes:fields})]);
  const session=await f.open();
  await session.ready();
  const result=await session.query({type:'editFields',owner:'owns',source:'one',ids:relations.map(edge=>edge.id)});
  const [item]=result.items;
  assert.equal(item.field.default,note);
  assert.equal(Object.keys(item.values).length,50);
  assert.equal(item.values['edge-0'].shared,true);
  assert.equal(item.values['edge-0'].explicit,false);
  assert.equal(item.values['edge-49'].state,'needs_review');
  assert.equal(item.values['edge-49'].raw,17);
  assert.ok(Buffer.byteLength(JSON.stringify(result))<40*1024);
});

test('compact category fields supply expanded member defaults even when all rows override them',async t=>{
  const field={key:'stats',name:'Stats',type:'composite',default:{},attributes:[{key:'score',name:'Score',type:'integer',default:5}]};
  const f=fixture(t,[doc('category','items',{attributes:[field]}),entity('one',{attributes:{stats:{score:8}}})]);
  const session=await f.open();
  await session.ready();
  const [item]=(await session.query({type:'editFields',owner:'items',ids:['one'],compact:true})).items;
  assert.deepEqual(item.field.default,{});
  assert.deepEqual(item.resolvedDefault,{score:5});
  assert.deepEqual(item.values.one.value,{score:8});
});

test('a project that is still being written opens once its files fit together', async t => {
  // A record arrives before its category, and another one is only half there.
  const f = fixture(t, [doc('category', 'items', { name: 'Items' }), doc('entity', 'early', { category: 'late' })]);
  const half = path.join(f.root, 'categories/items/objects/half.md');
  fs.mkdirSync(path.dirname(half), { recursive: true });
  fs.writeFileSync(half, '---\nlore: 2\nkind: ent');
  const session = await f.open(), opened = session.ready();
  await delay(700);
  f.write(doc('category', 'late', { name: 'Late' }));
  f.write(doc('entity', 'half', { category: 'items' }));
  await opened;
  const { items } = await session.query({ type: 'page' });
  assert.deepEqual(items.map(item => item.ref.id).sort(), ['early', 'half']);
  await session.close();

  // Files at rest are not coming. The mistake is named without a long wait.
  fs.rmSync(f.cacheDir, { recursive: true, force: true });
  fs.writeFileSync(half, '---\nlore: 2\nkind: ent');
  await delay(1600);
  // A busy disk slows any single attempt, so the best of three counts.
  let broken, best = Infinity;
  for (let i = 0; i < 3 && best >= 1500; i++) {
    await broken?.close();
    fs.rmSync(f.cacheDir, { recursive: true, force: true });
    broken = await f.open();
    const started = Date.now();
    await assert.rejects(broken.ready());
    best = Math.min(best, Date.now() - started);
  }
  assert.ok(best < 1500, 'named after ' + best + ' ms');
  assert.equal((await broken.query({ type: 'manifest' })).diagnostics[0].code, 'UNCLOSED_HEADER');
});

test('a manifest edited while the project opens is read again, and a replaced project is refused', async t => {
  const f = fixture(t, [doc('category', 'items', { name: 'Items' })]);
  const manifest = path.join(f.root, 'project.md');
  // The session has just identified the project and its first build has not read it yet.
  const session = await f.open();
  f.write(doc('project', 'shop', { name: 'Новый магазин' }));
  const opened = await until(async () => {
    const now = await session.query({ type: 'manifest' });
    assert.notEqual(now.state, 'degraded', JSON.stringify(now));
    return now.complete && now;
  });
  assert.equal(opened.title, 'Новый магазин');
  await session.close();

  // A save that empties the file first is still the same project.
  fs.rmSync(f.cacheDir, { recursive: true, force: true });
  const torn = await f.open();
  fs.writeFileSync(manifest, '');
  await delay(150);
  f.write(doc('project', 'shop', { name: 'После записи' }));
  assert.equal((await until(async () => {
    const now = await torn.query({ type: 'manifest' });
    return now.complete && now;
  })).title, 'После записи');
  await torn.close();

  // Another project in the same folder never inherits this session's grant.
  fs.rmSync(f.cacheDir, { recursive: true, force: true });
  const replaced = await f.open();
  f.write(doc('project', 'other', { name: 'Чужой' }));
  await assert.rejects(replaced.ready(), /ACCESS_DENIED/);
});

test('reads beside a save of this program answer from the revision before it, and a write from outside keeps its barrier', async t => {
  const f = fixture(t, [doc('category', 'items', { name: 'Items' }), entity('one', { name: 'One' }), entity('two', { name: 'Two' })]);
  const session = await f.open(), base = await session.ready();
  await session.query({ type: 'page' });
  const lock = path.join(f.root, '.lore-write.lock');
  const ask = [{ type: 'get', ref: { project: 'shop', id: 'two' } }, { type: 'page' }, { type: 'definitions', kind: 'category' },
    { type: 'editFields', owner: 'items', ids: ['two'] }, { type: 'faces', ids: ['one', 'two'] }, { type: 'section', ref: { project: 'shop', id: 'two' } },
    { type: 'drawings', ref: { project: 'shop', id: 'two' } }, { type: 'sheetPage', mode: 'directory' }, { type: 'manifest' }];
  const review = await session.preview([{ op: 'put', doc: entity('one', { name: 'New' }) }], base);
  const saving = session.commit(review.reviewId);
  const seen = new Set();
  let over = false, during = 0, locked = 0, refused = 0;
  saving.finally(() => { over = true; }).catch(() => {});
  while (!over) {
    for (const query of ask) {
      if (over) break;
      const busy = fs.existsSync(lock);
      try {
        const answer = await session.query(query);
        seen.add(answer.revision);
        if (answer.stale) { during++; if (busy) locked++; }
      } catch (error) {
        // Only the moment in which the revision itself changes is refused.
        if (error.code !== 'INDEX_PENDING') throw error;
        refused++;
      }
    }
  }
  const receipt = await saving;
  for (const revision of seen) assert.ok([base, receipt.revision].includes(revision));
  assert.ok(locked > 0 && refused < during / 2, during + ' answers, ' + locked + ' under the lock, ' + refused + ' refused');
  const after = await session.query({ type: 'page' });
  assert.equal(after.revision, receipt.revision);
  assert.deepEqual(after.items.map(item => item.name).sort(), ['New', 'Two']);
  fs.writeFileSync(lock, '{}');
  await assert.rejects(session.query({ type: 'page' }), { code: 'INDEX_PENDING' });
  fs.rmSync(lock);
});

test('a late notification about the folder of a save refuses nobody, and a foreign edit still counts', async t => {
  const f = fixture(t, [doc('category', 'items', { name: 'Items' }), entity('one', { name: 'One' })]);
  const session = await f.open(), base = await session.ready();
  const review = await session.preview([{ op: 'put', doc: entity('one', { name: 'New' }) }], base);
  const { revision } = await session.commit(review.reviewId);
  const until = Date.now() + 600;
  while (Date.now() < until) {
    assert.equal((await session.query({ type: 'page', fresh: true })).revision, revision);
    await new Promise(done => setTimeout(done, 5));
  }
  f.write(entity('one', { name: 'Foreign' }));
  let name;
  for (let i = 0; i < 100 && name !== 'Foreign'; i++) {
    await new Promise(done => setTimeout(done, 50));
    name = await session.query({ type: 'page', fresh: true }).then(page => page.items[0].name, () => undefined);
  }
  assert.equal(name, 'Foreign');
});
