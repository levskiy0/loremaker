const fs = require('node:fs');
const { createHash, randomBytes } = require('node:crypto');
const { isId, isMap } = require('../v2/value.cjs');
const { payloads } = require('./cache.cjs');

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const label = value => typeof value === 'string' && value.length > 0;
const issued = new WeakMap();
const selections = new WeakMap();
const directLimit = 1000;

function copyList(value, valid) {
  if (value === '*') return value;
  if (!Array.isArray(value)) fail('ACCESS_DENIED');
  const copy = [...value];
  if (!copy.every(valid)) fail('ACCESS_DENIED');
  return Object.freeze(copy);
}

function allow(value) {
  if (value === '*') return () => true;
  const set = new Set(value);
  return key => set.has(key);
}

// Host only. Issue a new immutable snapshot whenever a grant changes.
// Only an object created here can reuse its compiled sets and fingerprint.
function issue(input) {
  if (!isMap(input) || !label(input.principal) || !isMap(input.roots) ||
      !(label(input.epoch) || (Number.isSafeInteger(input.epoch) && input.epoch >= 0)) ||
      !Array.isArray(input.operations)) fail('ACCESS_DENIED');
  const scope = {
    principal: input.principal, epoch: input.epoch, roots: Object.freeze({ ...input.roots }),
    operations: copyList(input.operations, label),
    allowedFields: copyList(input.allowedFields, label),
    allowedCategories: copyList(input.allowedCategories, isId),
    audiences: copyList(input.audiences, label)
  };
  if (Object.hasOwn(input, 'allowedDocuments')) {
    if (!isMap(input.allowedDocuments)) fail('ACCESS_DENIED');
    scope.allowedDocuments = Object.freeze(Object.fromEntries(
      Object.entries(input.allowedDocuments).map(([project, ids]) => [project, copyList(ids, isId)])
    ));
  }
  const key = digest(scope);
  const rules = {
    field: allow(scope.allowedFields), category: allow(scope.allowedCategories),
    audience: allow(scope.audiences), categories: scope.allowedCategories,
    allAudiences: scope.audiences === '*', allCategories: scope.allowedCategories === '*'
  };
  const grants = new Map();
  for (const [project, root] of Object.entries(scope.roots)) {
    if (!isId(project) || !label(root)) fail('ACCESS_DENIED');
    const documents = !scope.allowedDocuments ? '*'
      : Object.hasOwn(scope.allowedDocuments, project) ? scope.allowedDocuments[project] : Object.freeze([]);
    const direct = documents !== '*' && documents.length <= directLimit;
    const restricted = documents !== '*' || !rules.allAudiences || !rules.allCategories;
    grants.set(project, Object.freeze({
      ...rules, project, root, documents, direct, restricted,
      document: allow(documents), key: digest([project, root, key])
    }));
  }
  issued.set(scope, grants);
  return Object.freeze(scope);
}

function compileScope(input, index) {
  const scope = issued.has(input) ? input : issue(input);
  if (index) readScope(index, scope, () => {}, null, true);
  return scope;
}

function projectGrant(input, project, operation) {
  const scope = compileScope(input);
  const grant = issued.get(scope).get(project);
  if (!grant || !scope.operations.includes(operation)) fail('ACCESS_DENIED');
  try {
    if (fs.realpathSync.native(grant.root) !== grant.root) fail('ACCESS_DENIED');
  } catch { fail('ACCESS_DENIED'); }
  return grant;
}

// A ref alone has no category or audience. Callers reading records must
// also use readScope's entity/document gate on the same SQLite snapshot.
function authorize(scope, ref, operation) {
  if (!isMap(ref) || Object.keys(ref).length !== 2 || !isId(ref.id)) fail('ACCESS_DENIED');
  const grant = projectGrant(scope, ref.project, operation);
  if (!grant.document(ref.id)) fail('ACCESS_DENIED');
  return grant;
}

// Keep sort keys on the host. Eviction expires the opaque continuation.
function continuation(context, query, cursor) {
  const prefix = 'cursor:' + context.key + ':' + digest(query) + ':';
  const state = cursor == null ? null : payloads.get(prefix + cursor);
  if (state === undefined) fail('CURSOR_EXPIRED');
  return {
    state,
    next(value) {
      const token = randomBytes(24).toString('base64url');
      payloads.put(prefix + token, value);
      return token;
    }
  };
}

function access(index, grant, revision) {
  const { project } = grant;
  const row = index.db.prepare('SELECT id,category,parent,position FROM entities WHERE project=? AND id=?');
  const kind = index.db.prepare('SELECT kind FROM documents WHERE project=? AND id=?');
  const labels = index.db.prepare(`SELECT header->'audience' AS one, header->'audiences' AS many
    FROM documents WHERE project=? AND id=?`);
  function visible(id, one, many) {
    if (grant.allAudiences) return true;
    if (one === undefined) ({ one, many } = labels.get(project, id));
    if (one === null && many === null) return true;
    if (one !== null && many !== null) return false;
    const value = JSON.parse(one ?? many);
    if (label(value)) return grant.audience(value);
    return Array.isArray(value) && value.every(label) && value.some(grant.audience);
  }
  function permitted(item, one, many) {
    return grant.document(item.id) && grant.category(item.category) && visible(item.id, one, many);
  }
  function permittedRow(id) {
    if (!grant.document(id)) return;
    const item = row.get(project, id);
    if (item && permitted(item)) return item;
  }
  function entity(id) {
    const item = permittedRow(id);
    if (item?.parent && !permittedRow(item.parent)) item.parent = null;
    return item;
  }
  function document(id) {
    if (!grant.document(id)) return false;
    const type = kind.get(project, id)?.kind;
    if (!type || type === 'proposal') return false;
    if (type === 'entity') return !!permittedRow(id);
    if (type === 'category') return grant.category(id) && visible(id);
    return (grant.allCategories || grant.documents !== '*') && visible(id);
  }
  return {
    grant, project, revision, db: index.db, permitted, entity, document,
    key: digest([grant.key, revision])
  };
}

function checkedAccess(index, grant) {
  if (index.root !== grant.root || index.projectId !== grant.project) fail('ACCESS_DENIED');
  const revision = index.revision;
  if (!revision) fail('INDEX_PENDING');
  return access(index, grant, revision);
}

// One connection-local, file-backed TEMP selection per restricted reader.
// Populate only structural keys once at issuance or revision change. The
// regular read transaction rolls back, so publish TEMP data separately,
// then verify the same grant and generation again inside index.read().
function prepareSelection(index, grant) {
  const { db } = index;
  const key = digest([grant.key, index.revision]);
  if (selections.get(db) === key) return key;
  db.exec('BEGIN');
  try {
    const context = checkedAccess(index, grant);
    db.exec(`DROP TABLE IF EXISTS temp.permitted;
      CREATE TEMP TABLE permitted (
        id TEXT PRIMARY KEY, category TEXT, parent TEXT, position REAL) WITHOUT ROWID;`);
    const add = db.prepare('INSERT INTO temp.permitted VALUES (?,?,?,?)');
    // On audience-restricted builds, stream authorization labels in
    // document storage order. Probing each large header by ID thrashes
    // the SQLite page cache. CROSS JOIN keeps the smaller ID lookup inner.
    const rows = grant.allAudiences
      ? db.prepare('SELECT id,category,parent,position FROM entities WHERE project=?')
      : db.prepare(`SELECT e.id,e.category,e.parent,e.position,d.header->'audience',d.header->'audiences'
          FROM documents d NOT INDEXED CROSS JOIN entities e ON e.id=d.id AND e.project=d.project
          WHERE d.project=? AND d.kind='entity'`);
    rows.setReturnArrays(true);
    for (const [id, category, parent, position, one, many] of rows.iterate(grant.project)) {
      if (context.permitted({ id, category }, one, many)) add.run(id, category, parent, position);
    }
    db.exec(`UPDATE temp.permitted SET parent=NULL WHERE parent IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM temp.permitted p WHERE p.id=permitted.parent);
      CREATE INDEX temp.scoped_ordered ON permitted(position,id);
      CREATE INDEX temp.scoped_membership ON permitted(category,position,id);
      CREATE INDEX temp.scoped_children ON permitted(parent,position,id);
      CREATE INDEX temp.scoped_child_category ON permitted(parent,category,position,id);
      COMMIT`);
    selections.set(db, context.key);
    return context.key;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function readScope(index, scope, fn, cursor, selection = false) {
  if (!index.root) fail('INDEX_PENDING');
  try {
    const grant = projectGrant(scope, index.projectId, 'read');
    const scoped = selection && grant.restricted && !grant.direct && grant.categories.length > 0;
    const key = scoped && prepareSelection(index, grant);
    return index.read(() => {
      const context = checkedAccess(index, grant);
      if (scoped && context.key !== key) fail('INDEX_PENDING');
      context.scoped = scoped;
      return fn(context);
    });
  } catch (error) {
    if (error.code === 'CONFLICT') fail('INDEX_PENDING');
    if (error.code === 'ACCESS_DENIED' && cursor != null) fail('CURSOR_EXPIRED');
    throw error;
  }
}

module.exports = { authorize, compileScope, readScope, continuation, fail };
