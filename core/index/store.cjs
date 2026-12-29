const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { isId } = require('../v2/value.cjs');
const { parseDoc } = require('../v2/document.cjs');
const { validateStored } = require('../v2/patch.cjs');
const { DatabaseSync } = require('node:sqlite');
const { fingerprint, sha, conflict } = require('../v2/recovery.cjs');

const version = 1;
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
  CREATE TABLE IF NOT EXISTS edges (
    project TEXT, source TEXT, id TEXT, type TEXT, targetProject TEXT, target TEXT, weight INTEGER, attributes TEXT,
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
  CREATE TABLE IF NOT EXISTS postings (
    project TEXT, term TEXT, id TEXT, part INTEGER, PRIMARY KEY(project,term,id,part)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS posting_source ON postings(project,id);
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

function connect(file, readOnly) {
  const db = new DatabaseSync(file, { readOnly });
  try {
    db.exec('PRAGMA cache_size=-32768; PRAGMA temp_store=FILE; PRAGMA trusted_schema=OFF;');
    if (!readOnly) db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
    return db;
  } catch (e) { db.close(); throw e; }
}

// The project writer lock serializes repair. Keep unknown bytes aside and
// never treat a busy database, permission error or low disk space as damage.
function writable(file, reset) {
  let db;
  try {
    db = connect(file, false);
    const current = db.prepare('PRAGMA user_version').get().user_version;
    if (current > version) conflict('Newer index version');
    if (!reset || db.prepare('PRAGMA quick_check(1)').get().quick_check === 'ok') return db;
    db.close();
  } catch (e) {
    db?.close();
    if (!reset || ![11, 26].includes(e.errcode & 255)) throw e;
  }
  const suffix = '.bad-' + randomUUID();
  for (const key of [file, file + '-wal', file + '-shm', file + '-journal']) {
    if (stat(key)) fs.renameSync(key, key + suffix);
  }
  return connect(file, false);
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
function catalog(db, stagingProject) {
  const prepare = sql => db.prepare(sql);
  const meta = prepare('SELECT root,project,revision FROM generation');
  const summary = prepare('SELECT summary FROM generation');
  const occupied = prepare('SELECT hash FROM files WHERE path=?');
  const find = prepare('SELECT header FROM documents WHERE id=?');
  const article = prepare('SELECT text FROM chunks WHERE project=? AND id=? ORDER BY part');
  const definitions = prepare(`SELECT header FROM documents WHERE project=?
    AND kind IN ('project','category','field','type','relation') ORDER BY kind,id`);
  const children = prepare(`SELECT d.header FROM entities e JOIN documents d ON d.id=e.id
    WHERE e.project=? AND e.parent=? ORDER BY e.position,e.id`);
  const uses = prepare('SELECT source,field FROM usages WHERE project=? AND target=? ORDER BY source,field');
  const candidates = prepare('SELECT id FROM unique_values WHERE project=? AND origin=? AND field=? AND digest=? ORDER BY id');
  const local = () => stagingProject ?? meta.get()?.project;
  function header(id) {
    const row = find.get(id);
    if (row) return JSON.parse(row.header);
  }
  return {
    db, close: () => db.close(), header,
    get revision() { return meta.get()?.revision ?? null; },
    get projectId() { return local(); },
    get root() { return meta.get()?.root; },
    get generation() { return JSON.parse(summary.get()?.summary ?? 'null') ?? { ...absent }; },
    hash: key => occupied.get(key)?.hash ?? null,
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
    *uniqueCandidates(origin, field, value, type) {
      const project = local();
      for (const row of candidates.iterate(project, origin, field, uniqueKey(value, type))) yield { project, id: row.id };
    },
    // Pin multi-query paged reads to a WAL snapshot. A host that needs fresh
    // results must additionally require a verified watcher state.
    read(fn) {
      db.exec('BEGIN');
      try {
        const root = meta.get()?.root;
        if (!root) conflict('Index pending');
        const before = fingerprint(root);
        const lock = path.join(root, '.lore-write.lock');
        if (stat(lock)) conflict('Pending project write');
        const result = fn(this);
        const after = fingerprint(root);
        if (stat(lock) || before.id !== after.id || before.changed !== after.changed) conflict('Pending project write');
        return result;
      } finally { db.exec('ROLLBACK'); }
    }
  };
}

function openIndex(cacheDir) {
  const db = connect(cacheFile(cacheDir), true);
  try { return catalog(db); } catch (e) { db.close(); throw e; }
}

function startGeneration(cacheDir, root, project, { fts5 = true, reset = true } = {}) {
  const db = writable(cacheFile(cacheDir, root), reset);
  try {
    if (reset) db.exec(schema);
    // BEGIN IMMEDIATE is the one-writer lease. SQLite checks live OS locks,
    // discards abandoned transactions, and keeps previous WAL readers alive.
    db.exec('BEGIN IMMEDIATE');
    const index = catalog(db, project);
    if (index.root && (index.root !== root || index.generation.projectId !== project)) conflict('Cache identity mismatch');
    const old = index.generation;
    if (fts5) {
      try {
        db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(project UNINDEXED,id UNINDEXED,part UNINDEXED,text,tokenize='unicode61')");
      } catch (e) {
        if (!/no such module: fts5/.test(e.message)) throw e;
        fts5 = false;
      }
    }
    if (reset) {
      for (const table of ['files', 'documents', 'entities', 'ancestry', 'facets', 'unique_values',
        'tags', 'edges', 'usages', 'shortcuts', 'plans', 'issues', 'unresolved', 'chunks', 'postings']) {
        db.exec('DELETE FROM ' + table);
      }
      if (fts5) db.exec('DELETE FROM search');
    } else if (!old.complete || old.fts5 !== fts5) conflict('Full rebuild required');
    return {
      index, db, fts5,
      publish(generation) {
        db.prepare('INSERT OR REPLACE INTO generation VALUES (1,?,?,?,?)')
          .run(root, project, generation.revision, JSON.stringify(generation));
        db.exec('COMMIT');
      },
      close: () => db.close()
    };
  } catch (e) { db.close(); throw e; }
}

function* parts(body) {
  const bytes = Buffer.from(body);
  const words = /[\p{L}\p{N}\p{M}\p{Co}]+/gu;
  let word, offset = 0, start = 0;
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
      while (word !== null && (!word || words.lastIndex <= end)) word = words.exec(body);
      if (word && word.index < end) end = word.index > start ? word.index : words.lastIndex;
    }
    // A word longer than 64 KiB still has one lexical entry. Only the
    // article reader sees the continuation parts, each bounded in bytes.
    const text = body.slice(start, end);
    const limit = offset + Buffer.byteLength(text);
    let searchable = text;
    while (offset < limit) {
      const next = boundary(limit);
      yield { bytes: bytes.subarray(offset, next), searchable };
      searchable = '';
      offset = next;
    }
    start = end;
  }
}

function inputRows({ db, fts5 }, project) {
  const file = db.prepare('INSERT INTO files VALUES (?,?,?,?,?)');
  const document = db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?,?)');
  const entity = db.prepare('INSERT INTO entities VALUES (?,?,?,?,?,?,?)');
  const chunk = db.prepare('INSERT INTO chunks VALUES (?,?,?,?)');
  // Even FTS rowids point to document titles and odd rowids to chunks.
  // Deletes use those exact rowids instead of scanning unindexed FTS columns.
  const search = fts5 && db.prepare('INSERT INTO search(rowid,project,id,part,text) VALUES (?,?,?,?,?)');
  const unindex = fts5 ? db.prepare(`DELETE FROM search WHERE rowid IN (
    SELECT rowid*2 FROM documents WHERE project=? AND id=?
    UNION ALL SELECT rowid*2+1 FROM chunks WHERE project=? AND id=?)`)
    : db.prepare('DELETE FROM postings WHERE project=? AND id=?');
  const byPath = db.prepare('SELECT id FROM documents WHERE path=?');
  const delDoc = db.prepare('DELETE FROM documents WHERE path=?');
  const delEntity = db.prepare('DELETE FROM entities WHERE id=?');
  const delChunks = db.prepare('DELETE FROM chunks WHERE project=? AND id=?');
  const delFile = db.prepare('DELETE FROM files WHERE path=?');
  const posting = !fts5 && db.prepare('INSERT OR IGNORE INTO postings VALUES (?,?,?,?)');
  function lexical(id, part, text, row) {
    if (search) return search.run(2 * row.lastInsertRowid + (part >= 0 ? 1 : 0), project, id, part, text);
    const terms = new Set(text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu));
    for (const term of terms) posting.run(project, term, id, part);
  }
  return {
    remove(key) {
      const row = byPath.get(key);
      if (row) {
        const { id } = row;
        if (fts5) unindex.run(project, id, project, id);
        else unindex.run(project, id);
        delChunks.run(project, id);
        delEntity.run(id);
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
      let row;
      try {
        row = document.run(id, project, kind, key, hash, name, JSON.stringify({ id, kind, ...rest }));
      } catch (e) {
        if ((e.errcode & 255) === 19) {
          throw Object.assign(new Error('DUPLICATE_ID: ' + id), { code: 'DUPLICATE_ID' });
        }
        throw e;
      }
      if (kind === 'entity') {
        entity.run(id, project, doc.category, isId(doc.parent) ? doc.parent : null,
          Number.isFinite(doc.order) ? doc.order : 0, name, JSON.stringify(doc.icon ?? doc.art ?? null));
      }
      if (kind !== 'proposal') lexical(id, -1, name, row);
      let part = 0;
      for (const { bytes, searchable } of parts(body)) {
        const row = chunk.run(project, id, part, bytes);
        if (kind !== 'proposal' && searchable) lexical(id, part, searchable, row);
        part++;
      }
      return doc;
    }
  };
}

function derivedRows({ db, index }, schema) {
  const project = schema.projectId;
  const use = db.prepare('INSERT OR IGNORE INTO usages VALUES (?,?,?,?)');
  const unresolved = db.prepare('INSERT OR IGNORE INTO unresolved VALUES (?,?,?,?)');
  const edge = db.prepare('INSERT INTO edges VALUES (?,?,?,?,?,?,?,?)');
  const shortcut = db.prepare('INSERT INTO shortcuts VALUES (?,?,?,?,?,?)');
  const tag = db.prepare('INSERT OR IGNORE INTO tags VALUES (?,?,?)');
  const plan = db.prepare('INSERT INTO plans VALUES (?,?,?)');
  const issue = db.prepare('INSERT INTO issues VALUES (?,?,?,?)');
  const scalar = db.prepare('INSERT INTO facets VALUES (?,?,?,?,?,?,?,?)');
  const unique = db.prepare('INSERT INTO unique_values VALUES (?,?,?,?,?)');
  const ancestor = db.prepare('INSERT INTO ancestry VALUES (?,?,?,?)');
  const deletes = Object.entries({
    facets: 'id', unique_values: 'id', tags: 'id', issues: 'id', plans: 'id', ancestry: 'category',
    edges: 'source', usages: 'source', shortcuts: 'source', unresolved: 'source'
  }).map(([table, key]) => db.prepare('DELETE FROM ' + table + ' WHERE project=? AND ' + key + '=?'));
  const catalog = {
    projectId: project, children: index.children, get: index.header,
    usages: index.usages, uniqueCandidates: index.uniqueCandidates, unmounted: index.unmounted
  };
  function usage(source, target, field = '') {
    if (isId(target)) use.run(project, target, source, field);
  }
  function reference(source, ref) {
    if (ref.project === project) usage(source, ref.id, ref.field);
    else unresolved.run(project, source, ref.project, ref.id);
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
    remove(id) { for (const stmt of deletes) stmt.run(project, id); },
    ancestry(category) {
      let depth = 0;
      for (let c = category; c; c = c.parent) ancestor.run(project, category.id, c.id, depth++);
    },
    insert(doc) {
      const { id, kind } = doc;
      validateStored(doc, schema, catalog, {
        review(item) { issue.run(project, id, item.code, JSON.stringify(item)); },
        block(item) { throw Object.assign(new Error(item.code), item); },
        use(ref) { reference(id, ref); }
      }, (field, key, value, origin, explicit) => {
        if (field.def.unique) unique.run(project, origin, key, uniqueKey(value, field.type), id);
        if (value && typeof value === 'object') return;
        const numeric = typeof value === 'boolean' || typeof value === 'number';
        scalar.run(project, id, key, origin, field.type, numeric ? null : value, numeric ? +value : null, +explicit);
      });
      if (kind === 'entity') {
        usage(id, doc.category);
        usage(id, doc.parent);
        if (Array.isArray(doc.tags)) for (const label of doc.tags) {
          if (typeof label === 'string') tag.run(project, id, label);
        }
        for (const e of doc.relations ?? []) {
          usage(id, e.type);
          reference(id, e.target);
          edge.run(project, id, e.id, e.type, e.target.project, e.target.id, e.weight, JSON.stringify(e.attributes ?? {}));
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
  const digest = createHash('sha256');
  for (const row of db.prepare("SELECT path,hash FROM documents WHERE kind='proposal' ORDER BY path").iterate()) {
    check();
    digest.update(JSON.stringify([row.path, row.hash]));
  }
  const proposalDigest = digest.digest('hex');
  const reviewCounts = { affected: generation.docs, needsReview: 0, missingRequired: 0, brokenShortcuts: 0, review: 0, blocking: 0 };
  for (const { code, n } of db.prepare('SELECT code,count(*) AS n FROM issues GROUP BY code').iterate()) {
    reviewCounts.review += n;
    if (code === 'BROKEN_SHORTCUT') reviewCounts.brokenShortcuts += n;
    else if (code === 'MISSING_REQUIRED') reviewCounts.missingRequired += n;
    else reviewCounts.needsReview += n;
  }
  const review = db.prepare('SELECT issue FROM issues ORDER BY rowid LIMIT 50').all().map(r => JSON.parse(r.issue));
  const unresolved = db.prepare('SELECT count(*) AS n FROM unresolved').get().n;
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

module.exports = { openIndex, startGeneration, inputRows, derivedRows, summary, entries, headers, verify };
