const fs = require('node:fs');
const { createHash, randomBytes } = require('node:crypto');
const { isId, isMap, childField } = require('../v2/value.cjs');
const { compileSchema } = require('../v2/schema.cjs');
const { payloads } = require('./cache.cjs');

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const label = value => typeof value === 'string' && value.length > 0;
const issued = new WeakMap();
const selections = new WeakMap();
const graphSelections = new WeakMap();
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

// Keep built-in permissions distinct from same-named category attributes.
// Existing unambiguous grants such as "sku" still authorize that attribute.
// "attributes.name" permits just the category value, never a document title.
// Likewise, "members" and "filter" refer to saved cohort metadata.
const reserved = new Set(['id', 'kind', 'lore', 'project', 'name', 'description', 'body', 'tags', 'aliases', 'category',
  'parent', 'order', 'icon', 'art', 'field', 'attributes', 'relations', 'links', 'members', 'filter', 'audience', 'audiences']);
function fieldRules(fields) {
  const allFields = fields === '*';
  const plain = allFields ? '*' : Object.freeze(fields.filter(key => !key.startsWith('attributes.')));
  const attributes = allFields ? '*' : Object.freeze(fields.flatMap(key => {
    if (key.startsWith('attributes.')) return [key.slice('attributes.'.length)];
    return reserved.has(key) ? [] : [key];
  }));
  return { allFields, fields: plain, field: allow(plain), attributes, attribute: allow(attributes) };
}

// Host only. Issue a new immutable snapshot whenever a grant changes.
// Only an object created here can reuse its compiled sets and fingerprint.
function issue(input, cursorOwner) {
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
    ...fieldRules(scope.allowedFields), category: allow(scope.allowedCategories),
    audience: allow(scope.audiences), categories: scope.allowedCategories,
    allAudiences: scope.audiences === '*',
    allCategories: scope.allowedCategories === '*'
  };
  const grants = new Map();
  for (const [project, root] of Object.entries(scope.roots)) {
    if (!isId(project) || !label(root)) fail('ACCESS_DENIED');
    const documents = !scope.allowedDocuments ? '*'
      : Object.hasOwn(scope.allowedDocuments, project) ? scope.allowedDocuments[project] : Object.freeze([]);
    const direct = documents !== '*' && documents.length <= directLimit;
    const restricted = documents !== '*' || !rules.allAudiences || !rules.allCategories;
    grants.set(project, Object.freeze({
      ...rules, project, root, documents, direct, restricted, cursorOwner,
      document: allow(documents), key: digest([project, root, key])
    }));
  }
  issued.set(scope, grants);
  return Object.freeze(scope);
}

// The host may warm 'page' first, then call again with 'graph' on its
// owning worker once the first list is available. Reads also warm lazily.
function compileScope(input, index, prepare = 'graph') {
  const scope = issued.has(input) ? input : issue(input);
  if (index) readScope(index, scope, () => {}, null, prepare === 'page' ? true : 'graph');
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
function continuation(context, query, cursor, relay) {
  // A local cursor belongs to one uninterrupted grant. Relay cursors
  // already have an attachment-specific store that survives worker rotation.
  const prefix = 'cursor:' + context.key + ':' + digest([relay ? null : context.grant.cursorOwner, query]) + ':';
  // The host can keep a workspace continuation across worker rotation.
  // Its original binding still has to match this authorized snapshot.
  let state = null;
  if (cursor != null) {
    const key = prefix + cursor;
    state = relay ? (relay.previous?.key === key ? relay.previous.value : undefined) : payloads.get(key);
  }
  if (state === undefined) fail('CURSOR_EXPIRED');
  return {
    state,
    release() { if (cursor != null) payloads.invalidate(prefix + cursor); },
    next(value) {
      const token = randomBytes(24).toString('base64url');
      if (relay) relay.next = { key: prefix + token, value };
      else payloads.put(prefix + token, value);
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
  row.setReturnArrays(true);
  kind.setReturnArrays(true);
  labels.setReturnArrays(true);
  function visible(id, one, many) {
    if (grant.allAudiences) return true;
    if (one === undefined) [one, many] = labels.get(project, id);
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
    const data = row.get(project, id);
    if (!data) return;
    const item = { id, category: data[1], parent: data[2], position: data[3] };
    if (permitted(item)) return item;
  }
  function entity(id) {
    const item = permittedRow(id);
    if (item?.parent && !permittedRow(item.parent)) item.parent = null;
    return item;
  }
  function document(id) {
    if (!grant.document(id)) return false;
    const type = kind.get(project, id)?.[0];
    if (!type || type === 'proposal') return false;
    if (type === 'entity') return !!permittedRow(id);
    if (type === 'category') return grant.category(id) && visible(id);
    return (grant.allCategories || grant.documents !== '*') && visible(id);
  }
  // Resolve field origins once inside the same verified snapshot, and
  // only when a candidate contains a potentially reference-valued field.
  let compiled;
  return {
    grant, project, revision, db: index.db, permitted, entity, document,
    schema: () => compiled ??= compileSchema(index.definitions()),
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
    if (grant.direct) {
      for (const id of new Set(grant.documents)) {
        const row = context.entity(id);
        if (row) add.run(id, row.category, row.parent, row.position);
      }
    } else {
      const rows = grant.allAudiences
        ? db.prepare('SELECT id,category,parent,position FROM entities WHERE project=?')
        : db.prepare(`SELECT e.id,e.category,e.parent,e.position,d.header->'audience',d.header->'audiences'
            FROM documents d NOT INDEXED CROSS JOIN entities e ON e.id=d.id AND e.project=d.project
            WHERE d.project=? AND d.kind='entity'`);
      rows.setReturnArrays(true);
      for (const [id, category, parent, position, one, many] of rows.iterate(grant.project)) {
        if (context.permitted({ id, category }, one, many)) add.run(id, category, parent, position);
      }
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
    const graph = selection === 'graph' && (grant.restricted || !grant.allFields);
    // Search must constrain even a tiny allowlist by category and audience
    // before it reads passages. Use the same grant-keyed TEMP selection.
    const scoped = graph || selection && grant.restricted &&
      (!grant.direct || selection === 'search') && grant.categories.length > 0;
    const key = scoped && prepareSelection(index, grant);
    if (graph && graphSelections.get(index.db) !== key) prepareGraph(index, grant, key);
    return index.read(() => {
      const context = checkedAccess(index, grant);
      if (scoped && context.key !== key) fail('INDEX_PENDING');
      context.scoped = scoped;
      context.graph = graph;
      return fn(context);
    });
  } catch (error) {
    if (error.code === 'CONFLICT') fail('INDEX_PENDING');
    if (error.code === 'ACCESS_DENIED' && cursor != null) fail('CURSOR_EXPIRED');
    throw error;
  }
}

// An indexed (source, target, field) can have multiple origins. Recheck
// explicit values against the same compiled descriptors as ingestion.
// Map keys named project and id do not turn a map of text into a ref.
function typedReference(def, value, project, target, depth = 0) {
  if (!def || !value || typeof value !== 'object' || depth > 16) return false;
  if (def.type === 'reference') {
    return isMap(value) && Object.keys(value).length === 2 && value.project === project && value.id === target;
  }
  const list = def.type === 'list' && Array.isArray(value);
  const record = (def.type === 'map' || def.type === 'composite') && isMap(value);
  if (!list && !record) return false;
  return Object.keys(value).some(key =>
    typedReference(childField(def, key), value[key], project, target, depth + 1));
}

function entityUses(context, doc, target) {
  const { grant } = context;
  function attributes(values, type) {
    if (!values) return false;
    for (const [key, value] of Object.entries(values)) {
      if (!grant.attribute(key) || !value || typeof value !== 'object') continue;
      const schema = context.schema();
      const owner = type ? schema.relations.get(type) : schema.categories.get(doc.category);
      if (typedReference(owner?.fields.get(key), value, grant.project, target)) return true;
    }
    return false;
  }
  if (grant.field('category') && doc.category === target) return true;
  if (attributes(doc.attributes)) return true;
  return grant.field('relations') && doc.relations?.some(edge =>
    (edge.type === target || attributes(edge.attributes, edge.type)) &&
    edge.target.project === grant.project && context.document(edge.target.id));
}

function usageVisible(context, doc, target, field) {
  const { grant } = context;
  if (field && !grant.attribute(field)) return false;
  if (doc.kind === 'entity') return !field && entityUses(context, doc, target);
  if (['category', 'field', 'type', 'relation'].includes(doc.kind)) return grant.allFields;

  // Structured metadata allows both plain refs and category/field pairs,
  // including at the document root. Match the exact indexed tuple and
  // prune inaccessible top-level fields and navigation before recursing.
  function references(value) {
    if (!value || typeof value !== 'object') return false;
    const root = value === doc;
    if (!field && value.project === grant.project && value.id === target &&
        (!root || grant.field('project'))) return true;
    if (value.category === target && (value.field ?? '') === field &&
        (!root || (grant.field('category') && (!field || grant.field('field'))))) return true;
    return Object.entries(value).some(([key, child]) => {
      if (root && (!grant.field(key) || (doc.kind === 'sheet' && key === 'links'))) return false;
      return references(child);
    });
  }
  return references(doc);
}

// The graph cursor must seek *permitted* adjacency. Filtering a raw high-
// degree list after LIMIT would expose denied rows via visits and cutoffs.
// Keep only structural keys, on this reader, for one active grant. Tiny
// document grants drive the joins from the allowlist via source indexes.
function prepareGraph(index, grant, key) {
  const { db } = index;
  db.exec('BEGIN');
  try {
    const context = checkedAccess(index, grant);
    if (context.key !== key) fail('INDEX_PENDING');
    db.exec(`DROP TABLE IF EXISTS temp.graph_docs;
      DROP TABLE IF EXISTS temp.graph_edges;
      DROP TABLE IF EXISTS temp.graph_shortcuts;
      DROP TABLE IF EXISTS temp.graph_usages;
      CREATE TEMP TABLE graph_docs(id TEXT PRIMARY KEY) WITHOUT ROWID;
      INSERT INTO graph_docs SELECT id FROM temp.permitted;`);
    const add = db.prepare('INSERT OR IGNORE INTO temp.graph_docs VALUES (?)');
    const other = grant.direct ? grant.documents : db.prepare(
      "SELECT id FROM documents WHERE project=? AND kind!='entity' AND kind!='proposal'").iterate(grant.project);
    for (const row of other) {
      const id = grant.direct ? row : row.id;
      if (context.document(id)) add.run(id);
    }
    for (const [table, columns, field] of [
      ['edges', 'e.project,e.source,e.id,e.type,e.targetProject,e.target,e.weight', 'relations'],
      ['shortcuts', 'e.project,e.source,e.position,e.id,e.targetProject,e.target', 'links']
    ]) {
      db.prepare(`CREATE TEMP TABLE graph_${table} AS SELECT ${columns} FROM temp.graph_docs s
        CROSS JOIN ${table} e ON e.project=? AND e.source=s.id
        CROSS JOIN temp.graph_docs t ON t.id=e.target WHERE e.targetProject=? AND ?`)
        .run(grant.project, grant.project, +grant.field(field));
    }
    db.exec(`CREATE INDEX temp.graph_outgoing ON graph_edges(project,source,weight DESC,id);
      CREATE INDEX temp.graph_incoming ON graph_edges(targetProject,target,weight DESC,id,project,source);
      CREATE INDEX temp.graph_links ON graph_shortcuts(project,source,position);
      CREATE INDEX temp.graph_backlinks ON graph_shortcuts(targetProject,target,project,source,position);
      CREATE TEMP TABLE graph_usages(project TEXT,target TEXT,source TEXT,field TEXT,
        PRIMARY KEY(project,target,source,field)) WITHOUT ROWID;`);
    const uses = `SELECT u.project,u.target,u.source,u.field FROM temp.graph_docs s
      CROSS JOIN usages u INDEXED BY usage_source ON u.project=? AND u.source=s.id
      CROSS JOIN temp.graph_docs t ON t.id=u.target`;
    const insert = db.prepare('INSERT INTO temp.graph_usages VALUES (?,?,?,?)');
    const rows = db.prepare(uses);
    rows.setReturnArrays(true);
    const allowed = db.prepare('SELECT 1 FROM temp.graph_docs WHERE id=?');
    allowed.setReturnArrays(true);
    const visible = { grant, schema: context.schema, document: id => !!allowed.get(id) };
    let doc;
    for (const [project, target, source, field] of rows.iterate(grant.project)) {
      if (doc?.id !== source) doc = index.header(source);
      if (usageVisible(visible, doc, target, field)) insert.run(project, target, source, field);
    }
    db.exec('COMMIT');
    graphSelections.set(db, key);
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

module.exports = { authorize, compileScope, issue, readScope, continuation, fail, usageVisible };
