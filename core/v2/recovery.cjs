const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { promisify } = require('node:util');
const { createHash, randomUUID } = require('node:crypto');
const { projectRoot } = require('../project.cjs');

const confirm = promisify(fs.fsync);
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

function writeNew(file, bytes, mode = 0o600, settled = true) {
  const fd = fs.openSync(file, 'wx', mode);
  try {
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  if (settled) syncDirectory(path.dirname(file));
}

// Write several new files, then confirm their bytes together and each folder
// once. Nothing may rely on any of them before this returns.
async function writeAll(files) {
  for (let from = 0; from < files.length; from += 64) {
    const open = [];
    try {
      for (const { file, bytes, mode } of files.slice(from, from + 64)) {
        const fd = fs.openSync(file, 'wx', mode);
        open.push(fd);
        fs.writeFileSync(fd, bytes);
      }
      // Wait for every one, also after a failure: a descriptor in use must not be closed.
      const done = await Promise.allSettled(open.map(fd => confirm(fd)));
      const failed = done.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
    } finally { for (const fd of open) fs.closeSync(fd); }
  }
  syncDirectories(files.map(({ file }) => path.dirname(file)));
}

function syncDirectories(dirs) {
  for (const dir of new Set(dirs)) syncDirectory(dir);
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
function evacuate(file, backup, expectedHash, settled = true) {
  if (stat(backup)) conflict(backup);
  fs.renameSync(file, backup);
  if (settled) syncDirectory(path.dirname(file));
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

function discard(file, hash, sibling, settled = true) {
  if (!stat(file)) return;
  check(file, hash, sibling);
  fs.unlinkSync(file);
  if (settled) syncDirectory(path.dirname(file));
}

function fingerprint(file) {
  const { dev, ino, ctimeNs } = fs.lstatSync(file, { bigint: true });
  return { id: dev + '/' + ino, changed: String(ctimeNs) };
}

// While the writer is alive, a document that differs from both versions of the
// save was written by another program a moment ago. Those words are the latest.
// After a crash nobody knows when they came, and a person has to decide.
function written(ctx, file) {
  const info = ctx.live && stat(file);
  return !!info && info.isFile() && info.nlink === 1;
}

function ours(file, { expectedHash, hash, staged }) {
  let current;
  try { current = read(file).hash; } catch { return false; }
  return current === expectedHash || current === hash && staged?.id === fingerprint(file).id;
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
    if (!written(ctx, file)) check(file, hash, after);
    return;
  }
  if (written(ctx, file) && !ours(file, entry)) return { kept: true };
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

// For a moment the document and its staged copy are one file with two names. What
// another program writes then belongs to the document, so the other name goes.
function separate(ctx, entry) {
  const { file, dir, after } = names(ctx, entry);
  if (!entry.hash || !stat(after) || !sameFile(stat(file), stat(after)) || read(file, after).hash === entry.hash) return;
  fs.unlinkSync(after);
  syncDirectory(dir);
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
  if (!action?.kept && !(committed && written(ctx, file))) {
    check(file, committed ? hash : expectedHash, committed ? after : before);
  }
  // A finished save only sheds leftovers here, and any of them may outlive a
  // power cut. The caller confirms each folder once before the journal goes.
  const left = [after, before, undo].some(stat);
  discard(after, hash, file, !committed);
  discard(before, expectedHash, file, !committed);
  discard(undo, hash, undefined, !committed);
  if (committed && left) return dir;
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

// Only wrap operations on the writer database. The callback under its lock
// can itself read a disposable index, which has a different recovery path.
function writerSql(operation) {
  try { return operation(); }
  catch (error) {
    if (error.code !== 'ERR_SQLITE_ERROR' || ![11, 26].includes(error.errcode & 255)) throw error;
    throw Object.assign(new Error('Writer state is damaged', { cause: error }), { code: 'WRITER_STATE_CORRUPT' });
  }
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
  const db = writerSql(() => new DatabaseSync(file));
  const exec = sql => writerSql(() => db.exec(sql));
  try {
    // Another window may be looking at the last save just now. That takes a moment.
    exec(`PRAGMA busy_timeout=1000; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS state (name TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS staged (hash TEXT PRIMARY KEY, data BLOB NOT NULL);`);
    const get = key => JSON.parse(writerSql(() => db.prepare('SELECT data FROM state WHERE name=?').get(key))?.data ?? 'null');
    const set = (key, data) => writerSql(() => db.prepare('INSERT OR REPLACE INTO state VALUES (?,?)').run(key, JSON.stringify(data)));
    const atomic = action => {
      exec('BEGIN IMMEDIATE');
      try {
        const result = action();
        exec('COMMIT');
        return result;
      } catch (e) { if (db.isTransaction) exec('ROLLBACK'); throw e; }
    };
    // The .after file and the installed document can be the same inode.
    // An in-place edit can overwrite both. Retain one independent copy per
    // changed hash only while this root's single writer journal is active.
    const stage = (journal, changes) => atomic(() => {
      writerSql(() => {
        const insert = db.prepare('INSERT OR IGNORE INTO staged VALUES (?, ?)');
        for (const change of changes) if (change.bytes) insert.run(change.hash, change.bytes);
      });
      set('journal', journal);
    });
    const staged = hash => writerSql(() => db.prepare('SELECT data FROM staged WHERE hash=?').get(hash))?.data;
    const clear = () => {
      exec('DELETE FROM staged');
      set('journal', null);
    };
    function clearJournal() {
      if (!db.isTransaction) return atomic(clear);
      // Recovery records a suspended transaction on failure. Isolate the
      // cleanup so that recording that decision cannot commit half of it.
      exec('SAVEPOINT cleanup');
      try {
        clear();
        exec('RELEASE cleanup');
      } catch (e) {
        if (db.isTransaction) exec('ROLLBACK TO cleanup; RELEASE cleanup');
        throw e;
      }
    }
    return await fn({ root, dir, checkRoot, get, set, atomic, stage, staged, clearJournal,
      lock: path.join(root, '.lore-write.lock') });
  } catch (e) {
    if (e.code === 'ERR_SQLITE_ERROR' && [5, 6].includes(e.errcode)) conflict('Writer busy');
    throw e;
  } finally { writerSql(() => db.close()); }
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
  // Its name need not survive a power cut: the journal in the private state
  // tells of an interrupted save, and recovery then takes a lock of its own.
  writeNew(ctx.lock, JSON.stringify(record), undefined, false);
}

function verifyOwner(ctx) {
  if (owner(ctx)?.transactionId !== ctx.transactionId) conflict('Lock changed');
}

function release(ctx) {
  verifyOwner(ctx);
  fs.unlinkSync(ctx.lock);
  syncDirectory(ctx.root);
}

// Publish only completely written files, without replacing an earlier guide
// or overwriting a human copy. A failed write leaves the final name free.
function publishPrivate(file, bytes) {
  const info = stat(file);
  if (info) {
    // A crash between link and unlink leaves two names for one complete
    // copy. Recognize only our own temporary sibling and verify both in read().
    if (info.isFile() && info.nlink === 2) {
      const dir = path.dirname(file), prefix = path.basename(file) + '.';
      for (const name of fs.readdirSync(dir)) {
        if (!name.startsWith(prefix) || !uuid.test(name.slice(prefix.length))) continue;
        const sibling = path.join(dir, name);
        if (sameFile(info, stat(sibling))) return sibling;
      }
    }
    return;
  }
  const temp = file + '.' + randomUUID();
  writeNew(temp, bytes);
  try { fs.linkSync(temp, file); }
  finally { fs.unlinkSync(temp); }
  syncDirectory(path.dirname(file));
}

function quarantine(ctx, journal, error, verified, bound) {
  const guide = path.join(ctx.dir, 'RECOVERY.md');
  const copies = [];
  function preserve(label, hash, bytes) {
    const name = ctx.transactionId + '-' + hash + '.quarantine';
    const dest = path.join(ctx.dir, name);
    const sibling = publishPrivate(dest, bytes);
    check(dest, hash, sibling);
    copies.push(label + ' → ' + name);
  }
  if (verified) for (const entry of journal.entries) {
    if (entry.hash) {
      try {
        const bytes = ctx.staged(entry.hash);
        if (bytes && sha(bytes) === entry.hash) preserve(entry.path + ' (proposed)', entry.hash, bytes);
      } catch (e) { copies.push(entry.path + ' proposed copy unavailable (' + e.message + ')'); }
    }
    // A divergent manifest prevents reading other files in this project.
    // The host's own reviewed bytes remain available independently.
    if (!bound) continue;
    try {
      const { file, before, after, undo } = names(ctx, entry);
      const sibling = sameFile(stat(file), stat(before)) ? before : after;
      for (const source of [file, before, after, undo]) {
        const data = read(source, source === file ? sibling : file);
        if (!data) continue;
        preserve(path.relative(ctx.root, source), data.hash, data.bytes);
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
  let verified = false, bound = false;
  try {
    if (journal.version !== 1 || journal.transactionId !== ctx.transactionId) conflict('Unknown journal');
    if (fingerprint(ctx.root).id !== journal.directory) conflict('Root replaced');
    const receipt = ctx.get('receipt/' + journal.transactionId);
    const head = ctx.get('head');
    const expected = receipt ? journal.revision : journal.previous;
    if ((head?.revision ?? null) !== expected || (head?.projectId && head.projectId !== journal.projectId) ||
        (receipt && receipt.revision !== expected)) conflict('Generation changed');
    verified = true;
    if (ctx.live) for (const entry of journal.entries) separate(ctx, entry);
    const manifest = journal.entries.find(e => e.path === 'project.md');
    if (manifest) inspect(ctx, manifest, !!receipt);
    else if (!written(ctx, target(ctx.root, 'project.md'))) check(target(ctx.root, 'project.md'), journal.manifestHash);
    bound = true;
    // Before rolling any file back, reject unrecognized versions anywhere in
    // the interrupted generation. Recheck each path again at mutation time.
    if (!receipt) for (const entry of journal.entries) inspect(ctx, entry, false);
    const dirs = journal.entries.toReversed().map(entry => {
      verifyOwner(ctx);
      return settleEntry(ctx, entry, !!receipt);
    });
    syncDirectories(dirs.filter(Boolean));
    ctx.clearJournal();
  } catch (e) {
    quarantine(ctx, journal, e, verified, bound);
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
      ctx.live = true;
      const error = finish(ctx);
      if (error) throw error;
    }
  });
}

async function recover(input) {
  try {
    const result = await withState(input, ctx => ctx.atomic(() => {
      let lock;
      try { lock = owner(ctx); }
      catch (error) {
        // A crash can leave a partial lock before a journal exists. Never
        // adopt it, read project documents or replace a prior recovery guide.
        if (error.code === 'CONFLICT') {
          ctx.checkRoot();
          const guide = path.join(ctx.dir, 'RECOVERY.md');
          publishPrivate(guide, [
            '# Unverified writer in ' + ctx.root,
            '', 'The owner of .lore-write.lock could not be verified. Keep the folder closed.',
            'Check for active writers on all hosts. Do not delete or replace the lock.',
            'Back up the project and this private state directory, including hidden files.',
            'Preserve any manual edits. Verify the last complete version in a separate folder before resuming work.'
          ].join('\n'));
        }
        throw error;
      }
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

// What the last writer left, read without taking the lock.
async function writerHead(input) {
  return withState(input, ctx => ctx.atomic(() => ctx.get('journal') || stat(ctx.lock) ? null : ctx.get('head')));
}

async function receiptFor(input, transactionId) {
  return withState(input, ctx => ctx.get('receipt/' + transactionId));
}
async function recoveryPath(input) {
  return path.join(stateDir(await projectRoot(input)), 'RECOVERY.md');
}

module.exports = {
  recover, writerHead, receiptFor, recoveryPath, withWriter, target, names, read, check, writeNew, writeAll, syncDirectory, syncDirectories,
  evacuate, discard, conflict, sha, fingerprint, verifyOwner
};
