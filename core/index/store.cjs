const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { isId, isMap } = require('../v2/value.cjs');
const { parseDoc } = require('../v2/document.cjs');
const { documentLine } = require('../v2/texts.cjs');
const { validateStored } = require('../v2/patch.cjs');
const { DatabaseSync } = require('node:sqlite');
const { categoryPairs } = require('./category-pairs.cjs');
const { fingerprint, sha, conflict, writeNew, syncDirectory } = require('../v2/recovery.cjs');
const { fold: searchKey, tokens, spans } = require('../search/terms.cjs');

const version = 5;
const headings = new RegExp('^(?: {0,3}#{1,6}[ \\t]+([^\\r\\n]+)|' + documentLine + '$)', 'gm');
const schema = `
  CREATE TABLE IF NOT EXISTS generation (
    slot INTEGER PRIMARY KEY CHECK(slot=1), root TEXT, project TEXT, revision TEXT, summary TEXT);
  CREATE TABLE IF NOT EXISTS files (
    path TEXT PRIMARY KEY, identity TEXT, changed TEXT, directory INTEGER, hash TEXT) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY, project TEXT, kind TEXT, path TEXT UNIQUE, hash TEXT, name TEXT, header TEXT);
  CREATE INDEX IF NOT EXISTS kinds ON documents(project,kind,id);
  CREATE TABLE IF NOT EXISTS entities (
    id TEXT PRIMARY KEY, project TEXT, category TEXT, parent TEXT, position REAL, name TEXT, icon TEXT);
  CREATE INDEX IF NOT EXISTS membership ON entities(project,category,position,id);
  CREATE INDEX IF NOT EXISTS children ON entities(project,parent,position,id);
  CREATE INDEX IF NOT EXISTS ordered ON entities(project,position,id);
  CREATE INDEX IF NOT EXISTS names ON entities(project,name,id);
  CREATE TABLE IF NOT EXISTS ancestry (
    project TEXT, category TEXT, ancestor TEXT, depth INTEGER, PRIMARY KEY(project,category,ancestor)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS descendants ON ancestry(project,ancestor,category);
  CREATE TABLE IF NOT EXISTS bindings (
    project TEXT, id TEXT, field TEXT, value TEXT, PRIMARY KEY(project,id,field)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS facets (
    project TEXT, id TEXT, field TEXT, origin TEXT, type TEXT, text TEXT, number REAL, explicit INTEGER,
    PRIMARY KEY(project,id,field)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS text_values ON facets(project,field,text,id);
  CREATE INDEX IF NOT EXISTS numeric_values ON facets(project,field,number,id);
  CREATE TABLE IF NOT EXISTS unique_values (
    project TEXT, origin TEXT, field TEXT, digest TEXT, id TEXT,
    PRIMARY KEY(project,origin,field,digest,id)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS unique_owner ON unique_values(project,id);
  CREATE TABLE IF NOT EXISTS tags (
    project TEXT, id TEXT, tag TEXT, PRIMARY KEY(project,id,tag)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS tagged ON tags(project,tag,id);
  CREATE TABLE IF NOT EXISTS placed (
    project TEXT, id TEXT, folder TEXT, PRIMARY KEY(project,id)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS shelf ON placed(project,folder,id);
  CREATE TABLE IF NOT EXISTS edges (
    project TEXT, source TEXT, id TEXT, type TEXT, targetProject TEXT, target TEXT, weight INTEGER, attributes TEXT, position INTEGER,
    PRIMARY KEY(project,source,id)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS outgoing ON edges(project,source,weight DESC,id);
  CREATE INDEX IF NOT EXISTS incoming ON edges(targetProject,target,weight DESC,id,project,source);
  CREATE INDEX IF NOT EXISTS typed ON edges(project,type,source,id);
  CREATE TABLE IF NOT EXISTS usages (
    project TEXT, target TEXT, source TEXT, field TEXT, PRIMARY KEY(project,target,source,field)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS usage_source ON usages(project,source);
  CREATE TABLE IF NOT EXISTS shortcuts (
    project TEXT, source TEXT, position INTEGER, id TEXT, targetProject TEXT, target TEXT,
    PRIMARY KEY(project,source,position)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS backlinks ON shortcuts(targetProject,target,project,source,position);
  CREATE TABLE IF NOT EXISTS plans (
    project TEXT, id TEXT, name TEXT, PRIMARY KEY(project,id)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS issues (
    project TEXT, id TEXT, code TEXT, issue TEXT);
  CREATE INDEX IF NOT EXISTS review ON issues(project,id);
  CREATE TABLE IF NOT EXISTS unresolved (
    project TEXT, source TEXT, targetProject TEXT, target TEXT,
    PRIMARY KEY(project,source,targetProject,target)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS chunks (
    project TEXT, id TEXT, part INTEGER, text BLOB, PRIMARY KEY(project,id,part));
  CREATE TABLE IF NOT EXISTS passages (
    project TEXT, id TEXT, kind TEXT, field TEXT, part INTEGER, heading TEXT, value BLOB);
  CREATE INDEX IF NOT EXISTS passage_source ON passages(project,id);
  CREATE TABLE IF NOT EXISTS postings (
    project TEXT, term TEXT, priority INTEGER, field TEXT, id TEXT, source INTEGER, part INTEGER,
    PRIMARY KEY(project,term,priority,field,id,source)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS posting_source ON postings(project,id);
  CREATE INDEX IF NOT EXISTS posting_field ON postings(project,field,term);
  PRAGMA user_version=${version};
`;

const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const canonical = file => fs.realpathSync.native(file);
const fold = file => file.normalize('NFC').toLowerCase();

// Walk from an existing parent before creating anything. A cache alias must
// never cause SQLite to open a file or create a sidecar inside authored data.
function cacheFile(input, root) {
  let dir = path.resolve(input);
  const missing = [];
  while (!stat(dir)) {
    missing.unshift(path.basename(dir));
    dir = path.dirname(dir);
  }
  if (!stat(dir).isDirectory()) conflict('Invalid cache directory');
  dir = canonical(dir);
  const dest = path.join(dir, ...missing);
  if (root && (fold(dest) === fold(root) || fold(dest).startsWith(fold(root) + path.sep))) {
    conflict('Keep the cache outside the project');
  }
  for (const name of missing) {
    dir = path.join(dir, name);
    try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    if (!stat(dir)?.isDirectory() || canonical(dir) !== dir) conflict('Unsafe cache directory');
  }
  const file = path.join(dest, 'index.sqlite');
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const entry = stat(file + suffix);
    if (entry && (!entry.isFile() || entry.nlink !== 1)) conflict('Unsafe cache file');
  }
  return file;
}

// A live project shares its SQLite pages across four index connections.
// Leave room for the private writer-state connection. The standalone cold
// builder runs before readers open and retains its own cache size.
// A cold build writes one large transaction. Pages that do not fit are written
// twice and read back, so a project of ten thousand records waited for the disk.
const coldCache = 262144;
// Nothing looks these up during a cold build. Filling them afterwards in sorted
// order is far cheaper than keeping each of them up to date for every row.
const deferred = ['ordered', 'names', 'text_values', 'numeric_values', 'tagged', 'outgoing', 'incoming', 'typed', 'usage_source',
  'backlinks', 'review', 'passage_source', 'posting_source', 'posting_field', 'child_category'];
const sessionCache = Object.freeze({ reader: 20480, host: 1024, editor: 2048, refresh: 4096 });

function connect(file, readOnly, cacheKiB, first = false) {
  if (cacheKiB !== undefined && (!Number.isSafeInteger(cacheKiB) || cacheKiB < 1 || cacheKiB > coldCache)) {
    throw new RangeError('Invalid SQLite cache size');
  }
  const db = new DatabaseSync(file, { readOnly });
  try {
    db.exec(`PRAGMA cache_size=-${cacheKiB ?? 32768}; PRAGMA temp_store=FILE; PRAGMA trusted_schema=OFF;`);
    if (cacheKiB !== undefined) db.exec('PRAGMA temp.cache_size=-512');
    // The first index of a project has no reader and no earlier generation to
    // protect. A log would write all of it twice. A crash leaves a file that is
    // incomplete or fails its check, and either one is built again.
    if (first) db.exec('PRAGMA busy_timeout=10000; PRAGMA journal_mode=MEMORY; PRAGMA synchronous=OFF;');
    else if (!readOnly) db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
    return db;
  } catch (e) { db.close(); throw e; }
}

// SQLITE_CORRUPT and SQLITE_NOTADB, including their extended result codes.
function isCorrupt(error) {
  return error.code === 'ERR_SQLITE_ERROR' && [11, 26].includes(error.errcode & 255);
}

// A reader cannot take the writer lock to report damage: a refresh may
// already hold it. Publish an empty, exclusive sentinel outside SQLite.
function reportDamage(cacheDir, root) {
  const file = cacheFile(cacheDir, root);
  try { writeNew(file + '.repair', ''); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
}

const validMarker = item => item.isFile() && item.nlink === 1 && item.size === 0;

// Only a full build under the project writer lock can claim a report.
// A crash leaves the claim in place and a later report has its own name.
function claimRepair(file) {
  const pending = stat(file + '.repair'), active = stat(file + '.repairing');
  for (const item of [pending, active]) {
    if (item && !validMarker(item)) conflict('Unsafe repair marker');
  }
  if (pending) {
    fs.renameSync(file + '.repair', file + '.repairing');
    syncDirectory(path.dirname(file));
  }
  return pending ?? active;
}

function checkRepair(file, claim) {
  const pending = stat(file + '.repair'), active = stat(file + '.repairing');
  const expected = claim
    ? active && validMarker(active) && active.dev === claim.dev && active.ino === claim.ino
    : !active;
  if (pending || !expected) {
    throw Object.assign(new Error('Full rebuild required'), { code: 'INDEX_REBUILD_REQUIRED' });
  }
}

// The project writer lock serializes repair. Keep unknown bytes aside and
// never treat a busy database, permission error or low disk space as damage.
function writable(file, reset, cacheKiB) {
  let db;
  const first = reset && !stat(file)?.size && !stat(file + '-wal')?.size;
  try {
    db = connect(file, false, cacheKiB, first);
    db.first = first;
    const current = db.prepare('PRAGMA user_version').get().user_version;
    if (current > version) conflict('Newer index version');
    if (!reset && current !== version) conflict('Full rebuild required');
    if (!reset || db.prepare('PRAGMA quick_check(1)').get().quick_check === 'ok') return db;
    db.close();
  } catch (e) {
    db?.close();
    if (!reset || !isCorrupt(e)) throw e;
  }
  const suffix = '.bad-' + randomUUID();
  for (const key of [file, file + '-wal', file + '-shm', file + '-journal']) {
    if (stat(key)) fs.renameSync(key, key + suffix);
  }
  return connect(file, false, cacheKiB);
}

function uniqueKey(value, type) {
  if (type === 'decimal') {
    const [whole, fraction = ''] = value.replace(/^-?0*/, '').split('.');
    const tail = fraction.replace(/0+$/, '');
    return sha(((whole || tail) && value.startsWith('-') ? '-' : '') + whole + '.' + tail);
  }
  return sha(JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v));
}

const absent = { complete: false, revision: null, docs: 0, entities: 0, edges: 0, diagnostics: [] };

// This is a trusted host connection. Renderers and tools never receive db,
// unfiltered documents, file paths or the unrestricted validation catalog.
function catalog(db, stagingProject, cacheDir) {
  let fresh;
  const prepare = sql => db.prepare(sql);
  const meta = prepare('SELECT root,project,revision FROM generation');
  const summary = prepare('SELECT summary FROM generation');
  const occupied = prepare('SELECT hash FROM files WHERE path=?');
  const observed = prepare('SELECT identity,changed,directory FROM files WHERE path=?');
  // Skip whole subtrees by primary key. Root names are restricted to the
  // manifest and known trees. '0' immediately follows '/' in binary order.
  const nextRoot = prepare('SELECT path FROM files WHERE path > ? ORDER BY path LIMIT 1');
  function rootCount() {
    let count = 0;
    for (let row = nextRoot.get(''); row; row = nextRoot.get(row.path + '0')) count++;
    return count;
  }
  const entriesIn = prepare(`SELECT count(*) AS n FROM files
    WHERE path GLOB ? AND instr(substr(path, ?), '/')=0`);
  const find = prepare('SELECT header FROM documents WHERE id=?');
  const article = prepare('SELECT text FROM chunks WHERE project=? AND id=? ORDER BY part');
  const definitions = prepare(`SELECT header FROM documents WHERE project=?
    AND kind IN ('project','category','field','type','relation') ORDER BY kind,id`);
  const children = prepare(`SELECT d.header FROM entities e JOIN documents d ON d.id=e.id
    WHERE e.project=? AND e.parent=? ORDER BY e.position,e.id`);
  const uses = prepare('SELECT source,field FROM usages WHERE project=? AND target=? ORDER BY source,field');
  const candidates = prepare('SELECT id FROM unique_values WHERE project=? AND origin=? AND field=? AND digest=? ORDER BY id');
  const assetUses = prepare(`SELECT id, header->>'$.asset.id' AS asset, NULL AS placement FROM documents
      WHERE project=? AND kind IN ('category','entity') AND header->>'$.asset.collection'=?
    UNION ALL SELECT d.id, t.value->>'$.id', NULL FROM documents d, json_tree(d.header,'$.attributes') t
      WHERE d.project=? AND d.kind IN ('category','entity') AND instr(d.header,'"collection":')
        AND t.type='object' AND t.value->>'$.collection'=?
    UNION ALL SELECT d.id, p.value->>'$.asset.id', p.value->>'$.id' FROM documents d,
      json_each(d.header,'$.placements') p WHERE d.project=? AND d.kind='sheet' AND p.value->>'$.asset.collection'=?
    UNION ALL SELECT d.id, s.value->>'$.base.asset.id', NULL FROM documents d,
      json_each(d.header,'$.drawing.sheets') s WHERE d.project=? AND d.kind='sheet' AND s.value->>'$.base.asset.collection'=?
    UNION ALL SELECT d.id, s.value->>'$.asset.id', NULL FROM documents d,
      json_each(d.header,'$.drawing.shapes') s WHERE d.project=? AND d.kind='sheet' AND instr(d.header,'"type":"picture"') AND s.value->>'$.asset.collection'=?`);
  const local = () => stagingProject ?? meta.get()?.project;
  function header(id) {
    const row = find.get(id);
    if (row) return JSON.parse(row.header);
  }
  return {
    db, cacheDir, close: () => db.close(), header,
    guard(check) { fresh = check; },
    get revision() {
      const revision = meta.get()?.revision ?? null;
      return !fresh || fresh(revision) ? revision : null;
    },
    get projectId() { return local(); },
    get root() { return meta.get()?.root; },
    get generation() { return JSON.parse(summary.get()?.summary ?? 'null') ?? { ...absent }; },
    hash: key => occupied.get(key)?.hash ?? null,
    entryCount: dir => dir ? entriesIn.get(dir + '/*', dir.length + 2).n : rootCount(),
    observed(key, allowDirectory = false) {
      const row = observed.get(key);
      if (!row || row.directory && !allowDirectory) return false;
      const root = meta.get().root;
      try {
        const info = fingerprint(path.join(root, key));
        return info.id === row.identity && info.changed === row.changed;
      } catch { return false; }
    },
    unmounted: project => project !== local(),
    get(id) {
      const doc = header(id);
      if (!doc) return;
      let body = '';
      for (const row of article.iterate(local(), id)) body += Buffer.from(row.text).toString('utf8');
      return { ...doc, body };
    },
    *definitions() {
      for (const row of definitions.iterate(local())) yield JSON.parse(row.header);
    },
    *children(id) {
      for (const row of children.iterate(local(), id)) yield JSON.parse(row.header);
    },
    *usages(id) {
      const project = local();
      for (const { source, field } of uses.iterate(project, id)) {
        yield field ? { project, id: source, field } : { project, id: source };
      }
    },
    *assetUsages(collection) {
      yield* assetUses.iterate(...Array(5).fill([local(), collection]).flat());
    },
    *uniqueCandidates(origin, field, value, type) {
      const project = local();
      for (const row of candidates.iterate(project, origin, field, uniqueKey(value, type))) yield { project, id: row.id };
    },
    // Pin multi-query paged reads to a WAL snapshot. A host that needs fresh
    // results must additionally require a verified watcher state.
    // `held` is set for the reads beside a save of this program: what they see is
    // the revision before it, whole, whatever the files are doing.
    held: false,
    read(fn) {
      const { held } = this;
      db.exec('BEGIN');
      try {
        const root = meta.get()?.root;
        if (!root) conflict('Index pending');
        const before = fingerprint(root);
        const lock = path.join(root, '.lore-write.lock');
        if (!held && stat(lock)) conflict('Pending project write');
        const result = fn(this);
        const after = fingerprint(root);
        if (before.id !== after.id || !held && (stat(lock) || before.changed !== after.changed)) conflict('Pending project write');
        return result;
      } finally { db.exec('ROLLBACK'); }
    }
  };
}

// IF NOT EXISTS on a virtual table left by another runtime succeeds even
// when this SQLite build cannot read or update that table.
function supportsFts5(db) {
  return !!db.prepare("SELECT 1 FROM pragma_module_list WHERE name='fts5'").get();
}

function openIndex(cacheDir, root, cacheKiB) {
  const file = cacheFile(cacheDir, root);
  checkRepair(file);
  const identity = stat(file);
  const db = connect(file, true, cacheKiB);
  try {
    const current = db.prepare('PRAGMA user_version').get().user_version;
    if (current > version) conflict('Newer index version');
    const reader = current === version && catalog(db, undefined, path.dirname(file));
    if (!reader || reader.generation.fts5 && !supportsFts5(db)) {
      throw Object.assign(new Error('Full rebuild required'), { code: 'INDEX_REBUILD_REQUIRED' });
    }
    // An already-open SQLite connection follows its original inode even
    // when another process quarantines that file and publishes a new one.
    reader.sameFile = () => {
      const now = stat(file);
      return !!identity && now?.dev === identity.dev && now.ino === identity.ino;
    };
    reader.current = () => !stat(file + '.repair') && !stat(file + '.repairing') && reader.sameFile();
    if (!reader.current()) throw Object.assign(new Error('Index replaced'), { code: 'INDEX_REBUILD_REQUIRED' });
    return reader;
  } catch (e) {
    db.close();
    // The first build of another window holds the file until it is complete.
    if (e.code === 'ERR_SQLITE_ERROR' && (e.errcode & 255) === 5) {
      throw Object.assign(new Error('Index is being built'), { code: 'INDEX_REBUILD_REQUIRED' });
    }
    throw e;
  }
}

function startGeneration(cacheDir, root, project, { fts5 = true, reset = true, cacheKiB, check = () => {} } = {}) {
  const file = cacheFile(cacheDir, root);
  const claim = reset ? claimRepair(file) : checkRepair(file);
  const db = writable(file, reset, cacheKiB);
  try {
    const current = reset && db.prepare('PRAGMA user_version').get().user_version;
    const upgrade = current && current < version;
    if (reset && !upgrade) db.exec(schema);
    // BEGIN IMMEDIATE is the one-writer lease. SQLite checks live OS locks,
    // discards abandoned transactions, and keeps previous WAL readers alive.
    db.exec('BEGIN IMMEDIATE');
    if (upgrade) {
      if (current === 1) db.exec('ALTER TABLE edges ADD COLUMN position INTEGER');
      db.exec('DROP TABLE IF EXISTS postings');
      db.exec(schema);
    }
    db.exec('CREATE INDEX IF NOT EXISTS child_category ON entities(project,parent,category,position,id)');
    const index = catalog(db, project);
    if (index.root && (index.root !== root || index.generation.projectId !== project)) conflict('Cache identity mismatch');
    const old = index.generation;
    if (fts5 && !supportsFts5(db)) fts5 = false;
    if (reset && fts5) {
      try {
        db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(project UNINDEXED,id UNINDEXED,part UNINDEXED,text,tokenize='unicode61')");
      } catch (e) {
        if (!/no such module: fts5/.test(e.message)) throw e;
        fts5 = false;
      }
    }
    if (reset) {
      for (const table of ['files', 'documents', 'entities', 'ancestry', 'bindings', 'facets', 'unique_values',
        'tags', 'placed', 'edges', 'usages', 'shortcuts', 'plans', 'issues', 'unresolved', 'chunks', 'postings', 'passages']) {
        db.exec('DELETE FROM ' + table);
      }
      if (fts5) db.exec('DELETE FROM search');
    } else if (!old.complete || old.fts5 !== fts5) conflict('Full rebuild required');
    const pairs = categoryPairs(db, project, reset, old.revision, check);
    const lexical = searchRows(db, fts5, project, check);
    const later = reset ? deferred.map(name => db.prepare('SELECT sql FROM sqlite_schema WHERE type=? AND name=?').get('index', name).sql) : [];
    if (reset) for (const name of deferred) db.exec('DROP INDEX ' + name);
    return {
      index, db, fts5, pairs, lexical,
      settle() { for (const sql of later.splice(0)) { check(); db.exec(sql); } },
      publish(generation) {
        const sync = () => {
          const fd = fs.openSync(file, 'r+');
          try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        };
        if (db.first) {
          // The row that calls the index complete is written once all it speaks
          // of is on the disk. A crash before that leaves an index to be built.
          checkRepair(file, claim);
          db.exec('COMMIT');
          sync();
          db.exec('PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE');
          // Another window can have finished the same work in between.
          if (db.prepare('SELECT 1 FROM generation').get()) { db.exec('ROLLBACK'); conflict('Index was built elsewhere'); }
        }
        db.prepare('INSERT OR REPLACE INTO generation VALUES (1,?,?,?,?)')
          .run(root, project, generation.revision, JSON.stringify({
            ...generation, categoryPairRevision: pairs ? generation.revision : undefined
          }));
        checkRepair(file, claim);
        db.exec('COMMIT');
        // A reader may hold the file just now. The next writer turns the log on then.
        if (db.first) try { db.exec('PRAGMA synchronous=NORMAL; PRAGMA journal_mode=WAL;'); } catch (e) { if ((e.errcode & 255) !== 5) throw e; }
        if (claim) fs.unlinkSync(file + '.repairing');
      },
      close: () => db.close()
    };
  } catch (e) { db.close(); throw e; }
}

function* parts(body) {
  const bytes = Buffer.from(body);
  // Use the same lexical boundaries as the retrieval tokenizer, including
  // private-use separators. Never move a token into an earlier physical part.
  const words = spans(body, 65536);
  let word = null, offset = 0, start = 0;
  function boundary(limit) {
    let end = Math.min(offset + 65536, limit);
    while ((bytes[end] & 0xc0) === 0x80) end--;
    return end;
  }
  while (offset < bytes.length) {
    const cut = boundary(bytes.length);
    let end = body.length;
    if (cut < bytes.length) {
      // Advance a single Unicode word cursor. Prefer ending the section
      // before a split word, keeping the search hit in its source section.
      end = start + bytes.toString('utf8', offset, cut).length;
      while (word === null || word?.end <= end) word = words.next().value;
      if (word && word.start < end) end = word.start > start ? word.start : word.end;
      // A word boundary can fall inside a qualified identifier. Retreat
      // across its previous components, bounded by the 128-scalar query
      // limit. Never retreat past the start of this physical part.
      if (/[._/-]/.test(body.slice(end - 1, end + 1))) {
        const tail = body.slice(Math.max(start, end - 257), end).match(/[\p{L}\p{N}\p{M}._/-]+$/u);
        if (tail?.index > 0) end -= tail[0].length;
      }
    }
    // A single word larger than a part exceeds the query limit too.
    // Store its bytes without inventing searchable prefix/suffix fragments.
    const text = body.slice(start, end);
    const limit = offset + Buffer.byteLength(text);
    let searchable = limit - offset > 65536 ? '' : text;
    while (offset < limit) {
      const next = boundary(limit);
      yield { bytes: bytes.subarray(offset, next), searchable };
      searchable = '';
      offset = next;
    }
    start = end;
  }
}

// A passage belongs to one entity field. Its parent ID joins the same
// audience/category selection as ordinary pages. Keep verbatim UTF-8 bytes
// for evidence, separately from case-folded keys and unicode61 input.
function searchRows(db, fts5, project, check) {
  const passage = db.prepare('INSERT INTO passages VALUES (?,?,?,?,?,?,?)');
  const posting = db.prepare('INSERT INTO postings VALUES (?,?,?,?,?,?,?)');
  const fullText = fts5 && db.prepare('INSERT INTO search(rowid,project,id,part,text) VALUES (?,?,?,?,?)');
  const unindex = fts5 && db.prepare('DELETE FROM search WHERE rowid IN (SELECT rowid FROM passages WHERE project=? AND id=?)');
  const attributes = "SELECT rowid FROM passages WHERE project=? AND id=? AND kind='attribute'";
  // Every row has the same project, so the planner takes the primary key for as
  // good as the index that was made for this, and reads the whole vocabulary.
  const removeValues = db.prepare('DELETE FROM postings INDEXED BY posting_source WHERE project=? AND id=? AND source IN (' + attributes + ')');
  const clearValues = db.prepare("DELETE FROM passages WHERE project=? AND id=? AND kind='attribute'");
  const clearKeys = db.prepare('DELETE FROM postings INDEXED BY posting_source WHERE project=? AND id=?');
  const clearText = db.prepare('DELETE FROM passages WHERE project=? AND id=?');

  function add(id, kind, field, text, part = -1, heading = null) {
    if (!text) return;
    check();
    const keys = new Map(), words = [];
    const metadata = kind !== 'body';
    // Stable sort tiers: ID, whole title/alias/value, embedded identifiers,
    // then split words. Full prose is indexed by FTS5 or by word postings.
    if (metadata && text.length <= 8192) keys.set(searchKey(text.trim()), kind === 'id' ? 0 : 1);
    for (const { exact, parts } of tokens(text)) {
      if (exact.length <= 256 && (metadata || exact !== parts[0]) && !keys.has(exact)) keys.set(exact, 2);
      for (const word of parts) {
        if (word.length > 256) continue;
        if (fts5 && !metadata) words.push(word);
        if ((!fts5 || metadata) && !keys.has(word)) keys.set(word, 3);
      }
    }
    if (!keys.size && !words.length) return;
    const source = passage.run(project, id, kind, field, part, heading, Buffer.from(text)).lastInsertRowid;
    if (words.length) fullText.run(source, project, id, part, words.join(' '));
    for (const [term, priority] of keys) posting.run(project, term, priority, field, id, source, part);
  }

  return {
    remove(id) {
      if (unindex) unindex.run(project, id);
      clearKeys.run(project, id);
      clearText.run(project, id);
    },
    metadata(doc) {
      const { id } = doc;
      add(id, 'id', '', id);
      for (const key of ['name', 'description']) if (typeof doc[key] === 'string') add(id, key, key, doc[key]);
      for (const key of ['aliases', 'tags']) {
        const list = Array.isArray(doc[key]) ? doc[key] : [doc[key]];
        for (const text of list) if (typeof text === 'string') add(id, key, key, text);
      }
    },
    removeAttributes(id) {
      removeValues.run(project, id, project, id);
      clearValues.run(project, id);
    },
    attribute(id, field, value) {
      add(id, 'attribute', field, String(value));
    },
    article(id, text, part, heading) {
      // Record heading ranges within a physical section. Carry the heading
      // into following parts until another Markdown ATX heading replaces it.
      let start = 0;
      for (const match of text.matchAll(headings)) {
        add(id, 'body', 'body', text.slice(start, match.index), part, heading);
        const label = match[2] ?? match[1].replace(/[ \t]+#+[ \t]*$/, '').trim();
        heading = Array.from(label).slice(0, 256).join('');
        add(id, 'heading', 'body', label, part, heading);
        start = match.index + match[0].length;
      }
      add(id, 'body', 'body', text.slice(start), part, heading);
      return heading;
    }
  };
}

function inputRows({ db, lexical }, project) {
  const file = db.prepare('INSERT INTO files VALUES (?,?,?,?,?)');
  const document = db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?,?)');
  const entity = db.prepare('INSERT INTO entities VALUES (?,?,?,?,?,?,?)');
  const placed = db.prepare('INSERT INTO placed VALUES (?,?,?)');
  const delPlaced = db.prepare('DELETE FROM placed WHERE project=? AND id=?');
  const binding = db.prepare('INSERT INTO bindings VALUES (?,?,?,?)');
  const delBindings = db.prepare('DELETE FROM bindings WHERE project=? AND id=?');
  const chunk = db.prepare('INSERT INTO chunks VALUES (?,?,?,?)');
  const byPath = db.prepare('SELECT id FROM documents WHERE path=?');
  const delDoc = db.prepare('DELETE FROM documents WHERE path=?');
  const delEntity = db.prepare('DELETE FROM entities WHERE id=?');
  const delChunks = db.prepare('DELETE FROM chunks WHERE project=? AND id=?');
  const delFile = db.prepare('DELETE FROM files WHERE path=?');
  return {
    remove(key) {
      const row = byPath.get(key);
      if (row) {
        const { id } = row;
        lexical.remove(id);
        delChunks.run(project, id);
        delBindings.run(project, id);
        delEntity.run(id);
        delPlaced.run(project, id);
        delDoc.run(key);
      }
      delFile.run(key);
    },
    directory: (key, info) => file.run(key, info.id, info.changed, 1, null),
    insert({ key, bytes, hash, identity, changed }) {
      file.run(key, identity, changed, 0, hash);
      const doc = parseDoc(key, bytes);
      if (!doc) return;
      const { id, kind, body, ...rest } = doc;
      const name = typeof doc.name === 'string' ? doc.name : id;
      try {
        document.run(id, project, kind, key, hash, name, JSON.stringify({ id, kind, ...rest }));
      } catch (e) {
        if ((e.errcode & 255) === 19) {
          throw Object.assign(new Error('DUPLICATE_ID: ' + id), { code: 'DUPLICATE_ID' });
        }
        throw e;
      }
      if (kind === 'entity') {
        if (isMap(doc.attributes)) for (const [key, value] of Object.entries(doc.attributes)) {
          binding.run(project, id, key, JSON.stringify(value));
        }
        entity.run(id, project, doc.category, isId(doc.parent) ? doc.parent : null,
          Number.isFinite(doc.order) ? doc.order : 0, name, JSON.stringify(doc.icon ?? doc.art ?? null));
        if (isId(doc.folder)) placed.run(project, id, doc.folder);
        lexical.metadata(doc);
      }
      let part = 0, heading = null;
      for (const { bytes, searchable } of parts(body)) {
        chunk.run(project, id, part, bytes);
        if (kind === 'entity' && searchable) heading = lexical.article(id, searchable, part, heading);
        part++;
      }
      return doc;
    }
  };
}

// Only bindings and structural columns are needed for schema validation.
// Lazy edge and value reads also keep parent and target checks inexpensive.
function projections({ db, index }, changed) {
  const entity = db.prepare('SELECT id,category,parent FROM entities WHERE id=?');
  const values = db.prepare('SELECT field,value FROM bindings WHERE project=? AND id=?');
  const edges = db.prepare('SELECT * FROM edges WHERE project=? AND source=? ORDER BY position');
  const project = index.projectId;
  return id => {
    if (changed.has(id)) return index.header(id);
    const row = entity.get(id);
    if (!row) return index.header(id);
    const doc = { kind: 'entity', id, category: row.category, parent: row.parent ?? undefined };
    let attributes, relations;
    Object.defineProperties(doc, {
      attributes: { get() {
        return attributes ??= Object.fromEntries(values.all(project, id).map(v => [v.field, JSON.parse(v.value)]));
      } },
      relations: { get() {
        return relations ??= edges.all(project, id).map(e => ({
          id: e.id, type: e.type, weight: e.weight, target: { project: e.targetProject, id: e.target },
          attributes: JSON.parse(e.attributes)
        }));
      } }
    });
    return doc;
  };
}

function addReview(counts, code, amount) {
  counts.review += amount;
  if (code === 'BROKEN_SHORTCUT') counts.brokenShortcuts += amount;
  else if (code === 'MISSING_REQUIRED') counts.missingRequired += amount;
  else counts.needsReview += amount;
}

function derivedRows({ db, index, lexical }, schema, get = index.header, totals) {
  const project = schema.projectId;
  const use = db.prepare('INSERT OR IGNORE INTO usages VALUES (?,?,?,?)');
  const unresolved = db.prepare('INSERT OR IGNORE INTO unresolved VALUES (?,?,?,?)');
  const edge = db.prepare('INSERT INTO edges VALUES (?,?,?,?,?,?,?,?,?)');
  const shortcut = db.prepare('INSERT INTO shortcuts VALUES (?,?,?,?,?,?)');
  const tag = db.prepare('INSERT OR IGNORE INTO tags VALUES (?,?,?)');
  const plan = db.prepare('INSERT INTO plans VALUES (?,?,?)');
  const issue = db.prepare('INSERT INTO issues VALUES (?,?,?,?)');
  const scalar = db.prepare('INSERT INTO facets VALUES (?,?,?,?,?,?,?,?)');
  const unique = db.prepare('INSERT INTO unique_values VALUES (?,?,?,?,?)');
  const ancestor = db.prepare('INSERT INTO ancestry VALUES (?,?,?,?)');
  const deletes = Object.entries({
    facets: 'id', unique_values: 'id', usages: 'source',
    ancestry: 'category', plans: 'id', shortcuts: 'source'
  }).map(([table, key]) => db.prepare('DELETE FROM ' + table + ' WHERE project=? AND ' + key + '=?'));
  const clearIssues = db.prepare('DELETE FROM issues WHERE project=? AND id=? RETURNING code');
  const clearUnresolved = db.prepare('DELETE FROM unresolved WHERE project=? AND source=?');
  const clearEdges = db.prepare('DELETE FROM edges WHERE project=? AND source=?');
  const clearTags = db.prepare('DELETE FROM tags WHERE project=? AND id=?');
  const children = db.prepare("SELECT id,category,'entity' AS kind FROM entities WHERE project=? AND parent=?");
  const catalog = {
    projectId: project, children: id => children.iterate(project, id), get,
    usages: index.usages, uniqueCandidates: index.uniqueCandidates, unmounted: index.unmounted
  };
  function usage(source, target, field = '') {
    if (isId(target)) use.run(project, target, source, field);
  }
  function reference(source, ref) {
    if (ref.project === project) usage(source, ref.id, ref.field);
    else {
      const { changes } = unresolved.run(project, source, ref.project, ref.id);
      if (totals) totals.unresolved += changes;
    }
  }
  function definition(source, def) {
    if (typeof def === 'string') def = { type: def };
    if (!def) return;
    if (isId(def.type) && index.header(def.type)?.kind === 'type') usage(source, def.type);
    for (const key of ['target', 'source', 'allowedChildren', 'bundles']) {
      const ids = def[key];
      if (!ids) continue;
      for (const id of Array.isArray(ids) ? ids : [ids]) {
        if (key === 'bundles' || key === 'allowedChildren' || !['entity', 'project'].includes(id)) usage(source, id);
      }
    }
    for (const field of def.attributes ?? []) definition(source, field);
    if (def.type === 'list') definition(source, def.items);
    if (def.type === 'map') definition(source, def.values);
  }
  return {
    remove(id, retainStructure = false) {
      for (const stmt of deletes) stmt.run(project, id);
      const { changes } = clearUnresolved.run(project, id);
      if (totals) totals.unresolved -= changes;
      for (const { code } of clearIssues.iterate(project, id)) {
        if (totals) addReview(totals.reviewCounts, code, -1);
      }
      if (retainStructure) lexical.removeAttributes(id);
      else {
        clearEdges.run(project, id);
        clearTags.run(project, id);
      }
    },
    ancestry(category) {
      let depth = 0;
      for (let c = category; c; c = c.parent) ancestor.run(project, category.id, c.id, depth++);
    },
    insert(doc, retainStructure = false) {
      const { id, kind } = doc;
      validateStored(doc, schema, catalog, {
        review(item) {
          issue.run(project, id, item.code, JSON.stringify(item));
          if (totals) addReview(totals.reviewCounts, item.code, 1);
        },
        block(item) { throw Object.assign(new Error(item.code), item); },
        use(ref) { reference(id, ref); }
      }, (field, key, value, origin, explicit) => {
        if (field.def.unique) unique.run(project, origin, key, uniqueKey(value, field.type), id);
        if (value && typeof value === 'object') return;
        // Only validated, explicit scalar values are eligible. Rebuild these
        // on schema changes as well, without reparsing an unchanged article.
        if (explicit && value != null) lexical.attribute(id, key, value);
        const numeric = typeof value === 'boolean' || typeof value === 'number';
        scalar.run(project, id, key, origin, field.type, numeric ? null : value, numeric ? +value : null, +explicit);
      });
      if (kind === 'entity') {
        usage(id, doc.category);
        usage(id, doc.parent);
        if (!retainStructure && Array.isArray(doc.tags)) for (const label of doc.tags) {
          if (typeof label === 'string') tag.run(project, id, label);
        }
        for (const [position, e] of (doc.relations ?? []).entries()) {
          usage(id, e.type);
          reference(id, e.target);
          if (!retainStructure) {
            edge.run(project, id, e.id, e.type, e.target.project, e.target.id, e.weight, JSON.stringify(e.attributes ?? {}), position);
          }
        }
      } else if (['category', 'field', 'type', 'relation'].includes(kind)) {
        if (kind === 'category') usage(id, doc.parent);
        definition(id, doc);
      } else if (kind === 'sheet' && Array.isArray(doc.links)) {
        for (const [i, link] of doc.links.entries()) {
          if (isId(link?.to?.id) && isId(link.to.project)) {
            shortcut.run(project, id, i, isId(link.id) ? link.id : null, link.to.project, link.to.id);
          }
        }
      } else if (kind === 'plan') plan.run(project, id, typeof doc.name === 'string' ? doc.name : id);
    }
  };
}

function summary(db, generation, check = () => {}) {
  let { proposalDigest, reviewCounts, unresolved } = generation;
  if (!proposalDigest) {
    const digest = createHash('sha256');
    const drafts = db.prepare("SELECT path,hash FROM documents WHERE project=? AND kind='proposal' ORDER BY path");
    for (const row of drafts.iterate(generation.projectId)) {
      check();
      digest.update(JSON.stringify([row.path, row.hash]));
    }
    proposalDigest = digest.digest('hex');
  }
  if (!reviewCounts) {
    reviewCounts = { needsReview: 0, missingRequired: 0, brokenShortcuts: 0, review: 0, blocking: 0 };
    for (const { code, n } of db.prepare('SELECT code,count(*) AS n FROM issues GROUP BY code').iterate()) {
      addReview(reviewCounts, code, n);
    }
    unresolved = db.prepare('SELECT count(*) AS n FROM unresolved').get().n;
  }
  reviewCounts.affected = generation.docs;
  const review = db.prepare('SELECT issue FROM issues ORDER BY rowid LIMIT 50').all().map(r => JSON.parse(r.issue));
  return { ...generation, proposalDigest, reviewCounts, review, unresolved };
}

function headers(db) {
  return db.prepare("SELECT header,path FROM documents WHERE kind!='proposal' ORDER BY id").iterate();
}

function* entries(db, check = () => {}) {
  for (const row of db.prepare('SELECT path,hash FROM documents').iterate()) {
    check();
    yield [row.path, row.hash];
  }
}

function verify(root, db, check = () => {}) {
  // Include each directory to detect additions, replacements and renames,
  // even when no previously indexed document was modified.
  const paths = db.prepare('SELECT path,identity,changed FROM files WHERE directory=? ORDER BY path DESC');
  for (const directory of [0, 1]) {
    for (const row of paths.iterate(directory)) {
      check();
      const after = fingerprint(path.join(root, row.path));
      if (after.id !== row.identity || after.changed !== row.changed) conflict('Changed while reading ' + row.path);
    }
  }
}

module.exports = { isCorrupt, reportDamage, coldCache, searchRows, sessionCache, openIndex, startGeneration, inputRows, derivedRows, projections, summary, entries, headers, verify };
