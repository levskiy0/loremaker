const { readScope, continuation, fail } = require('./access.cjs');
const { projectFolders, standsIn } = require('./places.cjs');
const { fold } = require('../search/terms.cjs');

// What a category means to scenarios and progression, its own or inherited.
function categoryRole(index, id) {
  for (const seen = new Set(); id && !seen.has(id);) {
    seen.add(id);
    const category = index.header(id);
    if (typeof category?.role === 'string') return category.role;
    id = category?.parent;
  }
}

// Keep definition visibility identical to the full-header editor gate.
function canReadDefinitions(grant, scope) {
  return !grant.restricted && grant.allFields && scope.operations.includes('preview');
}

// Called with validated session parameters. Walk only the selected kind in
// ID order, bounding rare substring searches as well as the response bytes.
function definitions(index, scope, { cursor, ...query }) {
  return readScope(index, scope, context => {
    const { grant, project, db, revision } = context;
    if (!canReadDefinitions(grant, scope)) fail('ACCESS_DENIED');
    const resume = continuation(context, ['definitions', query], cursor);
    const { ids, kind, text = '', limit = 50, role } = query;
    const needle = fold(text.trim());
    const rows = db.prepare(`SELECT id,name,header->>'parent' AS parent,header->>'role' AS role,header->>'folder' AS folder FROM documents INDEXED BY kinds
        WHERE project=? AND kind=? AND id>? ${ids ? 'AND id IN (SELECT value FROM json_each(?))' : ''}
        ORDER BY id LIMIT 1001`)
      .iterate(project, kind, resume.state?.after ?? '', ...ids ? [JSON.stringify(ids)] : []);
    const known = kind === 'category' ? projectFolders(index, context) : new Map();
    const items = [];
    let visited = 0, bytes = 0, after, next = null;
    for (const { id, name, parent, role: own, folder } of rows) {
      if (++visited > 1000) { next = resume.next({ after }); break; }
      const found = own ?? (kind === 'category' && parent ? categoryRole(index, parent) : undefined);
      if (role && found !== role) { after = id; continue; }
      if (!needle || fold(name).includes(needle) || id.includes(needle)) {
        const item = { ref: { project, id }, name };
        if (kind === 'category' && typeof parent === 'string') item.parent = parent;
        if (typeof found === 'string') item.role = found;
        if (kind === 'category' && standsIn(known, folder, 'categories')) item.folder = folder;
        bytes += Buffer.byteLength(JSON.stringify(item));
        if (items.length === limit || (items.length && bytes > 1024 * 1024)) {
          next = resume.next({ after });
          break;
        }
        items.push(item);
      }
      after = id;
    }
    return { items, next, revision, complete: !next, total: null };
  });
}

// A proposed parent and directly selected bundles can be inspected before a
// category exists. Retain offsets, never the full definitions, in the cursor.
// The verified index already guarantees acyclic parent and bundle chains.
function definitionFields(index, scope, { cursor, ...query }) {
  return readScope(index, scope, context => {
    const { grant, project, revision } = context;
    if (!canReadDefinitions(grant, scope)) fail('ACCESS_DENIED');
    const resume = continuation(context, ['definitionFields', query], cursor);
    const frame = (id, kind) => ({ id, kind, field: 0, bundle: 0 });
    const stack = resume.state?.stack ?? [
      ...(query.bundles ?? []).toReversed().map(id => frame(id, 'field')),
      ...query.parent ? [frame(query.parent, 'category')] : []
    ];
    let bytes = 0, visited = 0;
    const items = [];
    outer: while (stack.length && ++visited <= 1000) {
      const current = stack.at(-1);
      const doc = index.header(current.id);
      if (doc?.kind !== current.kind) fail('NOT_FOUND');
      const fields = doc.kind === 'field' && doc.key !== undefined ? [doc] : doc.attributes ?? [];
      while (current.field < fields.length) {
        const { name, key, type } = fields[current.field];
        const item = { ref: { project, id: doc.id }, origin: typeof doc.name === 'string' ? doc.name : doc.id, name, key, type };
        bytes += Buffer.byteLength(JSON.stringify(item));
        if (items.length === 50 || (items.length && bytes > 1024 * 1024)) break outer;
        items.push(item);
        current.field++;
      }
      if (current.bundle < (doc.bundles?.length ?? 0)) {
        stack.push(frame(doc.bundles[current.bundle++], 'field'));
      } else {
        stack.pop();
        if (doc.kind === 'category' && doc.parent) stack.push(frame(doc.parent, 'category'));
      }
    }
    const next = stack.length ? resume.next({ stack }) : null;
    return { items, next, revision, complete: !next, total: null };
  });
}

module.exports = { categoryRole, definitions, definitionFields, canReadDefinitions };
