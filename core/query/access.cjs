const fs = require('node:fs');
const { createHash, randomBytes } = require('node:crypto');
const { isId, isMap } = require('../v2/value.cjs');
const { payloads } = require('./cache.cjs');

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const label = value => typeof value === 'string' && value.length > 0;
const list = (value, valid) => Array.isArray(value) && value.every(valid);

function allow(value, valid) {
  if (value === '*') return () => true;
  if (!list(value, valid)) fail('ACCESS_DENIED');
  const set = new Set(value);
  return key => set.has(key);
}

// Host only. roots maps project IDs to canonical absolute paths. Each
// allowlist is an array or explicit '*'. Optional allowedDocuments maps
// project IDs to allowlists. Absent projects in that map grant no rows.
function projectGrant(scope, project, operation) {
  if (!isMap(scope) || !isId(project) || !label(scope.principal) ||
      !(label(scope.epoch) || (Number.isSafeInteger(scope.epoch) && scope.epoch >= 0)) ||
      !isMap(scope.roots) || !Object.hasOwn(scope.roots, project) ||
      !list(scope.operations, label) || !scope.operations.includes(operation)) fail('ACCESS_DENIED');
  const root = scope.roots[project];
  try {
    if (!label(root) || fs.realpathSync.native(root) !== root) fail('ACCESS_DENIED');
  } catch { fail('ACCESS_DENIED'); }
  let documents = '*';
  if (Object.hasOwn(scope, 'allowedDocuments')) {
    if (!isMap(scope.allowedDocuments)) fail('ACCESS_DENIED');
    documents = Object.hasOwn(scope.allowedDocuments, project) ? scope.allowedDocuments[project] : [];
  }
  const field = allow(scope.allowedFields, label);
  const document = allow(documents, isId);
  const category = allow(scope.allowedCategories, isId);
  const audience = allow(scope.audiences, label);
  return {
    root, project, field, document, category, audience, documents, categories: scope.allowedCategories,
    allAudiences: scope.audiences === '*', allCategories: scope.allowedCategories === '*',
    key: digest([project, root, scope.principal, scope.epoch, scope.roots, scope.operations,
      scope.allowedCategories, scope.allowedFields, scope.audiences, scope.allowedDocuments])
  };
}

// A ref alone has no category or audience. Callers reading records must
// also use readScope's entity/document gate on the same SQLite snapshot.
function authorize(scope, ref, operation) {
  if (!isMap(ref) || Object.keys(ref).length !== 2 || !isId(ref.id)) fail('ACCESS_DENIED');
  const grant = projectGrant(scope, ref.project, operation);
  if (!grant.document(ref.id)) fail('ACCESS_DENIED');
  return grant;
}

// The client gets only a random handle. Even a scan ending on a hidden
// record never discloses its sort key. Eviction expires the continuation.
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
  function visible(id) {
    if (grant.allAudiences) return true;
    const { one, many } = labels.get(project, id);
    if (one === null && many === null) return true;
    if (one !== null && many !== null) return false;
    const value = JSON.parse(one ?? many);
    if (label(value)) return grant.audience(value);
    return list(value, label) && value.some(grant.audience);
  }
  function permitted(item) {
    return grant.document(item.id) && grant.category(item.category) && visible(item.id);
  }
  function entity(id) {
    if (!grant.document(id)) return;
    const item = row.get(project, id);
    if (item && permitted(item)) return item;
  }
  function document(id) {
    if (!grant.document(id)) return false;
    const type = kind.get(project, id)?.kind;
    if (!type || type === 'proposal') return false;
    if (type === 'entity') return !!entity(id);
    if (type === 'category') return grant.category(id) && visible(id);
    return (grant.allCategories || grant.documents !== '*') && visible(id);
  }
  return {
    grant, project, revision, db: index.db, permitted, entity, document,
    key: digest([grant.key, revision])
  };
}

function readScope(index, scope, fn, cursor) {
  if (!index.root) fail('INDEX_PENDING');
  try {
    return index.read(() => {
      const grant = projectGrant(scope, index.projectId, 'read');
      if (grant.root !== index.root) fail('ACCESS_DENIED');
      const revision = index.revision;
      if (!revision) fail('INDEX_PENDING');
      return fn(access(index, grant, revision));
    });
  } catch (error) {
    if (error.code === 'CONFLICT') fail('INDEX_PENDING');
    if (error.code === 'ACCESS_DENIED' && cursor != null) fail('CURSOR_EXPIRED');
    throw error;
  }
}

module.exports = { authorize, readScope, continuation, fail };
