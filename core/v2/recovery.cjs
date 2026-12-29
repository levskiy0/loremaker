const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { projectRoot } = require('../project.cjs');

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const conflict = detail => { throw Object.assign(new Error('CONFLICT: ' + detail), { code: 'CONFLICT' }); };
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const key = '[a-z0-9][a-z0-9_-]*';
const documentPath = new RegExp('^(?:project|categories/' + key + '/(?:category|objects/' + key +
  ')|assets/' + key + '/collection|(?:types|fields|relations|cohorts|sheets|templates|plans|proposals)/' + key + ')\\.md$');

// Share a bounded set of all-lowercase directories within one read-only
// validation pass. Never reuse a scan across a mutation or during install.
function checkCase(dir, part, relative, cache) {
  const version = cache && fingerprint(dir);
  const prior = cache?.get(dir);
  if (prior && prior.id === version.id && prior.changed === version.changed) return;
  const entries = fs.opendirSync(dir, { bufferSize: 128 });
  let lowercase = true;
  try {
    for (let e; (e = entries.readSync());) {
      const folded = e.name.toLowerCase();
      if (folded === e.name) continue;
      if (folded === part) conflict(relative);
      lowercase = false;
    }
  } finally { entries.closeSync(); }
  if (cache && lowercase && cache.size < 64) cache.set(dir, version);
}

// Resolve each component separately. Never realpath through a link inside a
// project, or treat a case-only alias as the intended entry on another volume.
function target(root, relative, create = false, cache) {
  if (!documentPath.test(relative) || fs.realpathSync.native(root) !== root) conflict(relative);
  const insensitive = sameFile(stat(path.join(root, '.lore-write.lock')), stat(path.join(root, '.LORE-WRITE.LOCK')));
  const parts = relative.split('/');
  let dir = root;
  for (const [i, part] of parts.entries()) {
    const child = path.join(dir, part);
    if (!insensitive) checkCase(dir, part, relative, cache);
    let info = stat(child);
    const last = i === parts.length - 1;
    if (!info && create && !last) {
      fs.mkdirSync(child);
      syncDirectory(dir);
      info = stat(child);
    }
    if (!info) return path.join(root, relative);
    if (last ? !info.isFile() : !info.isDirectory()) conflict(relative);
    if (insensitive && fs.realpathSync.native(child) !== child) conflict(relative);
    dir = child;
  }
  return dir;
}

function syncDirectory(dir) {
  if (process.platform === 'win32') return;
  const fd = fs.openSync(dir, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW);
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function writeNew(file, bytes, mode = 0o600) {
  const fd = fs.openSync(file, 'wx', mode);
  try {
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  syncDirectory(path.dirname(file));
}

function sameFile(a, b) {
  return a && b && a.ino === b.ino && a.dev === b.dev;
}

// A crash between link and unlink can leave two names for the same file.
// Accept only this exact sibling, never an arbitrary external hard link.
function read(file, sibling) {
  const info = stat(file);
  if (!info) return null;
  if (!info.isFile() || info.size > 2 * 1024 * 1024 ||
      (info.nlink !== 1 && !(info.nlink === 2 && sibling && sameFile(info, stat(sibling))))) conflict(file);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const actual = fs.fstatSync(fd);
    if (!sameFile(info, actual) || actual.nlink !== info.nlink || actual.size !== info.size) conflict(file);
    const bytes = Buffer.alloc(actual.size);
    let offset = 0;
    while (offset < bytes.length) {
      const n = fs.readSync(fd, bytes, offset, bytes.length - offset);
      if (!n) conflict(file);
      offset += n;
    }
    const end = fs.fstatSync(fd);
    if (end.size !== info.size || end.mtimeMs !== info.mtimeMs || end.nlink !== info.nlink) conflict(file);
    return { hash: sha(bytes), bytes, mode: info.mode & 0o777 };
  } finally { fs.closeSync(fd); }
}

function check(file, expectedHash, sibling) {
  const actual = read(file, sibling);
  if ((actual?.hash ?? null) !== expectedHash) conflict(file);
  return actual;
}

function names(ctx, entry, { create = false, cache } = {}) {
  const file = target(ctx.root, entry.path, create, cache);
  const dir = path.dirname(file);
  const prefix = path.join(dir, '.lore-' + ctx.transactionId + '-' + entry.index);
  return { file, dir, before: prefix + '.before', after: prefix + '.after', undo: prefix + '.undo' };
}

// A rename can race a manual replacement. Capture the original name first,
// then verify the captured bytes. Link back exclusively if they are unfamiliar.
function evacuate(file, backup, expectedHash) {
  if (stat(backup)) conflict(backup);
  fs.renameSync(file, backup);
  syncDirectory(path.dirname(file));
  try {
    check(backup, expectedHash);
  } catch (error) {
    if (stat(backup)?.isFile() && !stat(file)) {
      fs.linkSync(backup, file);
      fs.unlinkSync(backup);
      syncDirectory(path.dirname(file));
    }
    throw error;
  }
}

function discard(file, hash, sibling) {
  if (!stat(file)) return;
  check(file, hash, sibling);
  fs.unlinkSync(file);
  syncDirectory(path.dirname(file));
}

function fingerprint(file) {
  const { dev, ino, ctimeNs } = fs.lstatSync(file, { bigint: true });
  return { id: dev + '/' + ino, changed: String(ctimeNs) };
}

function inspect(ctx, entry, committed) {
  const { file, before, after, undo } = names(ctx, entry);
  const { expectedHash, hash } = entry;
  const original = stat(before);
  const staged = stat(after);
  const saved = stat(undo);
  if (original) check(before, expectedHash, file);
  if (staged) {
    check(after, hash, file);
    const version = fingerprint(after);
    if (entry.staged && (entry.staged.id !== version.id ||
        (!stat(file) && entry.staged.changed !== version.changed))) conflict(after);
  }
  if (saved) check(undo, hash);
  if (committed) {
    check(file, hash, after);
    return;
  }
  const current = read(file, sameFile(stat(file), staged) ? after : before)?.hash ?? null;
  if (current === expectedHash) return;
  if (expectedHash !== null && !original) conflict(file);
  if (current !== null) {
    if (current !== hash || saved || entry.staged?.id !== fingerprint(file).id) conflict(file);
  } else if (hash !== null && !staged && !saved) {
    // A missing installed replacement is an unrecognized manual delete.
    conflict(file);
  }
  return { remove: current !== null, restore: !!original };
}

function settleEntry(ctx, entry, committed) {
  const action = inspect(ctx, entry, committed);
  const { file, dir, before, after, undo } = names(ctx, entry);
  const { expectedHash, hash } = entry;
  if (action?.remove) {
    discard(after, hash, file);
    target(ctx.root, entry.path);
    evacuate(file, undo, hash);
  }
  if (action?.restore) {
    target(ctx.root, entry.path);
    fs.linkSync(before, file);
    syncDirectory(dir);
  }
  check(file, committed ? hash : expectedHash, committed ? after : before);
  discard(after, hash, file);
  discard(before, expectedHash, file);
  discard(undo, hash);
}

function stateDir(root) {
  let base = path.resolve(process.env.LORE_STATE_DIR || path.join(os.homedir(), '.lore', 'state'));
  // macOS exposes the system temp directories through these two aliases.
  if (process.platform === 'darwin') base = base.replace(/^\/(tmp|var)(?=\/|$)/, '/private/$1');
  const dest = path.join(base, 'writers', sha(root));
  const { root: volume } = path.parse(dest);
  if (root === volume) conflict('State must be outside the project');
  let current = volume;
  for (const part of dest.slice(volume.length).split(path.sep)) {
    const next = path.join(current, part);
    if (next === root || next.startsWith(root + path.sep)) conflict('State must be outside the project');
    if (!stat(next)) {
      try { fs.mkdirSync(next, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    if (!stat(next).isDirectory()) conflict(next);
    current = fs.realpathSync.native(next);
    if (current === root) conflict('State must be outside the project');
  }
  return current;
}

// The per-root database serializes stale-lock adoption between processes.
// Its journal and receipts are private host state, independent of any index.
async function withState(input, fn) {
  const identity = stat(path.resolve(input));
  if (!identity?.isDirectory()) conflict('Invalid project root');
  const root = await projectRoot(input);
  const checkRoot = () => {
    if (!sameFile(identity, stat(root)) || fs.realpathSync.native(root) !== root) conflict('Root replaced');
  };
  checkRoot();
  const dir = stateDir(root);
  const file = path.join(dir, 'transactions.sqlite');
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const info = stat(file + suffix);
    if (info && (!info.isFile() || info.nlink !== 1)) conflict(file);
  }
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS state (name TEXT PRIMARY KEY, data TEXT NOT NULL);`);
    const get = key => JSON.parse(db.prepare('SELECT data FROM state WHERE name=?').get(key)?.data ?? 'null');
    const set = (key, data) => db.prepare('INSERT OR REPLACE INTO state VALUES (?,?)').run(key, JSON.stringify(data));
    const atomic = action => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = action();
        db.exec('COMMIT');
        return result;
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    };
    return await fn({ root, dir, checkRoot, get, set, atomic, lock: path.join(root, '.lore-write.lock') });
  } catch (e) {
    if (e.code === 'ERR_SQLITE_ERROR' && [5, 6].includes(e.errcode)) conflict('Writer busy');
    throw e;
  } finally { db.close(); }
}

function owner(ctx) {
  ctx.checkRoot();
  const record = read(ctx.lock);
  if (!record) return null;
  let value;
  try { value = JSON.parse(record.bytes); } catch { conflict('Unknown writer'); }
  if (!uuid.test(value?.transactionId) || value.host !== os.hostname() || !Number.isSafeInteger(value.pid) ||
      value.pid <= 0 || value.state !== sha(ctx.dir)) conflict('Unknown writer');
  return value;
}

function claim(ctx) {
  ctx.checkRoot();
  const record = { pid: process.pid, host: os.hostname(), transactionId: ctx.transactionId, state: sha(ctx.dir) };
  writeNew(ctx.lock, JSON.stringify(record));
}

function verifyOwner(ctx) {
  if (owner(ctx)?.transactionId !== ctx.transactionId) conflict('Lock changed');
}

function release(ctx) {
  verifyOwner(ctx);
  fs.unlinkSync(ctx.lock);
  syncDirectory(ctx.root);
}

function quarantine(ctx, journal, error, bound) {
  const guide = path.join(ctx.dir, 'RECOVERY.md');
  const copies = [];
  if (bound) for (const entry of journal.entries) {
    try {
      const { file, before, after, undo } = names(ctx, entry);
      const sibling = sameFile(stat(file), stat(before)) ? before : after;
      for (const source of [file, before, after, undo]) {
        const data = read(source, source === file ? sibling : file);
        if (!data) continue;
        const name = ctx.transactionId + '-' + data.hash + '.quarantine';
        const dest = path.join(ctx.dir, name);
        if (!stat(dest)) writeNew(dest, data.bytes);
        check(dest, data.hash);
        copies.push(path.relative(ctx.root, source) + ' → ' + name);
      }
    } catch (e) { copies.push(entry.path + ' could not be copied safely (' + e.message + ')'); }
  }
  const text = [
    '# Interrupted LORE save in ' + ctx.root,
    '', 'Keep the folder closed. Copy the project and this directory before resolving the conflict.',
    'Inspect the named paths and preserve any manual edits separately. Do not delete the writer lock.',
    'Restore recognized versions, then run recover(root) again before opening this project.',
    '', String(error), '', ...copies, '', JSON.stringify(journal, null, 2)
  ].join('\n');
  const temp = guide + '.' + randomUUID();
  writeNew(temp, text);
  fs.renameSync(temp, guide);
  syncDirectory(ctx.dir);
}

function settle(ctx) {
  const journal = ctx.get('journal');
  if (!journal) return;
  let bound = false;
  try {
    if (journal.version !== 1 || journal.transactionId !== ctx.transactionId) conflict('Unknown journal');
    if (fingerprint(ctx.root).id !== journal.directory) conflict('Root replaced');
    const receipt = ctx.get('receipt/' + journal.transactionId);
    const head = ctx.get('head');
    const expected = receipt ? journal.revision : journal.previous;
    if ((head?.revision ?? null) !== expected || (head?.projectId && head.projectId !== journal.projectId) ||
        (receipt && receipt.revision !== expected)) conflict('Generation changed');
    const manifest = journal.entries.find(e => e.path === 'project.md');
    if (manifest) inspect(ctx, manifest, !!receipt);
    else check(target(ctx.root, 'project.md'), journal.manifestHash);
    bound = true;
    // Before rolling any file back, reject unrecognized versions anywhere in
    // the interrupted generation. Recheck each path again at mutation time.
    if (!receipt) for (const entry of journal.entries) inspect(ctx, entry, false);
    for (const entry of journal.entries.toReversed()) {
      verifyOwner(ctx);
      settleEntry(ctx, entry, !!receipt);
    }
    ctx.set('journal', null);
  } catch (e) {
    quarantine(ctx, journal, e, bound);
    conflict('See ' + path.join(ctx.dir, 'RECOVERY.md'));
  }
}

// A failed settlement remains visible to readers via the original root lock.
// Record the handoff privately so a new recovery attempt can proceed even
// while the former owner's process is alive. Return the error across COMMIT.
function finish(ctx) {
  verifyOwner(ctx);
  try { settle(ctx); }
  catch (error) {
    ctx.set('suspended', ctx.transactionId);
    return error;
  }
  if (ctx.get('suspended')) ctx.set('suspended', null);
  release(ctx);
}

async function withWriter(input, fn) {
  return withState(input, async ctx => {
    ctx.transactionId = randomUUID();
    ctx.atomic(() => {
      if (stat(ctx.lock) || ctx.get('journal')) conflict('Writer busy or recovery needed');
      claim(ctx);
    });
    try {
      return await fn(ctx);
    } finally {
      const error = finish(ctx);
      if (error) throw error;
    }
  });
}

async function recover(input) {
  try {
    const result = await withState(input, ctx => ctx.atomic(() => {
      const lock = owner(ctx);
      const journal = ctx.get('journal');
      if (!lock && !journal) return 'clean';
      const suspended = journal && ctx.get('suspended') === journal.transactionId;
      if (lock && !suspended) {
        let dead = false;
        try { process.kill(lock.pid, 0); }
        catch (e) { dead = e.code === 'ESRCH'; }
        if (!dead) conflict('Live or unverified writer');
      }
      ctx.transactionId = lock?.transactionId ?? journal.transactionId;
      if (!uuid.test(ctx.transactionId) || journal && journal.transactionId !== ctx.transactionId) {
        conflict('Unknown transaction');
      }
      if (!lock) claim(ctx);
      return finish(ctx) ?? 'recovered';
    }));
    if (result instanceof Error) throw result;
    return result;
  } catch (e) {
    if (e.code === 'CONFLICT' || e.code === 'EEXIST') return 'conflict';
    throw e;
  }
}

async function receiptFor(input, transactionId) {
  return withState(input, ctx => ctx.get('receipt/' + transactionId));
}
async function recoveryPath(input) {
  return path.join(stateDir(await projectRoot(input)), 'RECOVERY.md');
}

module.exports = {
  recover, receiptFor, recoveryPath, withWriter, target, names, read, check, writeNew, syncDirectory,
  evacuate, discard, conflict, sha, fingerprint, verifyOwner
};
