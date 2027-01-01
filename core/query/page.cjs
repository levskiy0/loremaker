const { z } = require('zod');
const { isId } = require('../v2/value.cjs');
const { readScope, continuation, fail } = require('./access.cjs');
const { canReadDefinitions } = require('./definitions.cjs');
const { payloads } = require('./cache.cjs');
const { shelves } = require('./places.cjs');

const scanLimit = 1000;
const id = z.string().max(255).refine(isId);
const documentId = z.string().refine(isId);
const reference = z.strictObject({ project: documentId, id: documentId });
const query = z.strictObject({
  category: id.optional(), parent: id.nullable().optional(), seek: id.optional(),
  folder: id.nullable().optional(), related: id.optional(), exactName: z.string().max(4096).optional(),
  descending: z.boolean().optional(), ordered: z.boolean().optional(), children: z.boolean().optional(),
  ids: z.array(id).max(scanLimit).refine(ids => new Set(ids).size === ids.length).optional(),
  limit: z.int().positive().default(50), cursor: z.string().max(128).nullable().optional()
});

// List scans visit many records just once. Let SQLite cache those pages,
// reserving the payload LRU for costly sections and opaque continuations.
function projectSummary(context) {
  const { db, project, grant } = context;
  const columns = ['name', 'icon'].map(column => grant.field(column) ? column : 'NULL');
  const header = db.prepare('SELECT ' + columns.join(',') + ' FROM entities WHERE project=? AND id=?');
  header.setReturnArrays(true);
  const tags = grant.field('tags') && db.prepare('SELECT tag FROM tags WHERE project=? AND id=? ORDER BY tag');
  return row => {
    const { id } = row;
    const item = { ref: { project, id } };
    const [name, iconHint] = header.get(project, id);
    if (grant.field('name')) item.name = name;
    if (grant.field('category')) item.category = row.category;
    if (grant.field('parent')) item.parent = row.parent;
    if (tags) item.tags = tags.all(project, id).map(row => row.tag);
    if (grant.field('icon')) {
      // The single string hint may be a legacy art ID. It grants no asset access.
      const icon = JSON.parse(iconHint);
      item.icon = typeof icon === 'string' ? icon : null;
    }
    return item;
  };
}

// Create once per readScope for graph lookups. A raw structural row must
// never be returned or supplied as evidence of authorization.
function summaries(context) {
  const project = projectSummary(context);
  return id => {
    const row = context.entity(id);
    if (row) return project(row);
  };
}

const matches = (row, q, shelf) => row && (q.folder === undefined || (shelf.of(row) ?? null) === q.folder) && (q.category === undefined || row.category === q.category) &&
  (q.parent === undefined || row.parent === q.parent);

function* candidates(context, q, after, anchor, shelf) {
  const { db, project, grant } = context;
  // Explicit IDs preserve caller order. A small grant can also seek directly
  // instead of walking an entire project to find its few permitted records.
  if (q.ids) {
    const start = after ? q.ids.indexOf(after.id) + 1 : anchor ? q.ids.indexOf(anchor.id) : 0;
    for (let i = start; i >= 0 && i < q.ids.length; i++) {
      const row = context.entity(q.ids[i]);
      if (row) yield row;
    }
    return;
  }
  if (grant.direct) {
    const rows = [...new Set(grant.documents)].map(context.entity).filter(row => matches(row, q, shelf));
    rows.sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));
    if (q.descending) rows.reverse();
    const start = after ? rows.findIndex(r => r.id === after.id) + 1
      : anchor ? rows.findIndex(r => r.id === anchor.id) : 0;
    if (start >= 0) yield* rows.slice(start);
    return;
  }
  const where = context.scoped ? [] : ['project=?'];
  const args = context.scoped ? [] : [project];
  let index = 'ordered';
  if (q.parent !== undefined) {
    index = 'children';
    where.push('parent IS ?');
    args.push(q.parent);
  }
  if (q.category !== undefined) {
    index = q.parent === undefined ? 'membership' : 'child_category';
    where.push('category=?');
    args.push(q.category);
  }
  // Optional editor sources are indexed exact-name and direct adjacency
  // lookups. UNION collapses repeated edges and reciprocal relations.
  if (q.related) {
    where.push(`id IN (SELECT target FROM edges WHERE project=? AND source=? AND targetProject=?
      UNION SELECT source FROM edges WHERE project=? AND targetProject=? AND target=?)`);
    args.push(project, q.related, project, project, project, q.related);
  }
  // Folders of a project are few. The rows they hold come from an index.
  if (q.folder) {
    where.push('id IN (SELECT id FROM placed WHERE project=? AND folder=?)');
    args.push(project, q.folder);
  } else if (q.folder === null && q.category !== undefined && shelf.fitting(q.category).size) {
    where.push('id NOT IN (SELECT id FROM placed WHERE project=? AND folder IN (SELECT value FROM json_each(?)))');
    args.push(project, JSON.stringify([...shelf.fitting(q.category)]));
  }
  if (q.exactName !== undefined) {
    where.push('name=?');
    args.push(q.exactName);
    index = 'names';
  }
  const key = after ?? anchor;
  if (key) {
    const operator = (q.descending ? '<' : '>') + (after ? '' : '=');
    where.push(`(position,id) ${operator} (?,?)`);
    args.push(key.position, key.id);
  }
  // Only eligible records can affect the scan limit or the continuation.
  // Older read-only v2 indexes acquire the covering index on the next
  // writer open. Let SQLite choose a fallback until then.
  const source = context.scoped ? 'temp.permitted INDEXED BY scoped_' + index
    : q.related || index === 'child_category' ? 'entities' : 'entities INDEXED BY ' + index;
  const sql = `SELECT id,category,parent,position FROM ${source}
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${q.descending ? 'position DESC,id DESC' : 'position,id'} LIMIT ?`;
  const scan = db.prepare(sql);
  scan.setReturnArrays(true);
  for (const [id, category, parent, position] of scan.iterate(...args, scanLimit + 1)) {
    yield { id, category, parent, position };
  }
}

// The structural rows this grant can read, straight from a covering index.
function structure(context) {
  const { db, project, grant } = context;
  if (grant.direct) {
    const rows = [...new Set(grant.documents)].map(context.entity).filter(Boolean);
    return {
      children: id => rows.filter(row => row.parent === id).length,
      roots: () => [...Map.groupBy(rows.filter(row => row.parent === null), row => row.category)]
        .map(([category, list]) => ({ category, total: list.length }))
    };
  }
  const source = context.scoped ? 'temp.permitted INDEXED BY scoped_children WHERE '
    : 'entities INDEXED BY children WHERE project=? AND ';
  const args = context.scoped ? [] : [project];
  const count = db.prepare('SELECT count(*) AS total FROM ' + source + 'parent=?');
  return {
    children: id => count.get(...args, id).total,
    roots: () => db.prepare('SELECT category,count(*) AS total FROM ' + source + 'parent IS NULL GROUP BY category').all(...args)
      .map(({ category, total }) => ({ category, total }))
  };
}

// Folders are the categories of records that start a branch. A record inside
// another one appears under its parent and never twice.
function folders(index, scope) {
  return readScope(index, scope, context => {
    const { grant, revision } = context;
    const readable = grant.categories.length && grant.field('category') && grant.field('parent');
    const items = readable ? structure(context).roots().filter(row => grant.category(row.category)) : [];
    items.sort((a, b) => a.category < b.category ? -1 : 1);
    const order = readable ? index.header(context.project)?.sections ?? [] : [];
    const sections = order.filter(key => !key.startsWith('category/') || grant.category(key.slice(9)));
    return { items, folders: readable ? visibleFolders(index, context, scope) : [], ...sections.length && { sections }, next: null, revision, complete: true };
  }, null, true);
}

// Every folder for the editor, also an empty one. Any other reader learns only
// the names on the way to records they can open.
function visibleFolders(index, context, scope) {
  const shelf = shelves(index, context), totals = shelf.totals();
  const list = [...shelf.known.values()].map(item => ({ ...item, total: totals.get(item.id) ?? 0 }));
  if (canReadDefinitions(context.grant, scope)) return list;
  const shown = new Set();
  for (const id of totals.keys()) for (let up = id; up !== undefined; up = shelf.known.get(up).parent) shown.add(up);
  return list.filter(item => shown.has(item.id));
}

function page(index, scope, input = {}) {
  if (Array.isArray(input?.ids) && input.ids.length > scanLimit) fail('INVALID_QUERY');
  const parsed = query.safeParse(input);
  if (!parsed.success) fail('INVALID_QUERY');
  const { cursor, ...q } = parsed.data;
  return readScope(index, scope, context => {
    const { grant, revision } = context;
    if (q.related || q.exactName !== undefined) {
      if (!canReadDefinitions(grant, scope)) fail('ACCESS_DENIED');
      if (q.ids || (q.related && !context.entity(q.related))) fail('INVALID_QUERY');
    }
    const resume = continuation(context, ['page', q], cursor);
    const empty = { items: [], next: null, revision, complete: true, total: 0 };
    if (!grant.categories.length) return empty;
    if (q.category !== undefined && (!grant.field('category') || !grant.category(q.category))) return empty;
    if (q.parent !== undefined && (!grant.field('parent') || (q.parent && !context.entity(q.parent)))) return empty;
    const shelf = shelves(index, context);
    if (q.folder && shelf.known.get(q.folder)?.kind !== 'records') return empty;
    const anchor = resume.state?.anchor ?? (q.seek && context.entity(q.seek));
    if (q.seek && !matches(anchor, q, shelf)) return empty;
    const limit = Math.min(100, q.limit);
    const summary = projectSummary(context);
    const inside = q.children && grant.field('parent') && structure(context).children;
    const items = [];
    let visited = 0, found = 0, bytes = 0;
    let last, more = false, truncated = false;
    for (const row of candidates(context, q, resume.state?.after, anchor, shelf)) {
      if (++visited > scanLimit) { truncated = true; break; }
      if (matches(row, q, shelf)) {
        found++;
        if (items.length === limit) more = true;
        if (!more) {
          const item = summary(row);
          if (q.ordered && grant.field('order')) item.order = row.position;
          if (inside) item.children = inside(row.id);
          if (inside || q.ids) {
            const folder = shelf.of(row);
            if (folder) item.folder = folder;
          }
          bytes += Buffer.byteLength(JSON.stringify(item));
          if (items.length && bytes > 1024 * 1024) more = true;
          else items.push(item);
        }
      }
      if (!more) last = { position: row.position, id: row.id };
      if (more && resume.state) break;
    }
    // Totals cover the permitted selection from the seek anchor onward.
    // Never present a partial scan or a global index count as a scoped total.
    const total = resume.state ? resume.state.total : truncated ? null : found;
    const next = more || truncated ? resume.next({ after: last, total }) : null;
    return { items, next, revision, complete: next === null, total };
  }, cursor, !q.ids);
}

// A lookup and its inclusive first page share the same parent, ordering,
// grant and revision. Ties use the immutable ID, never the displayed offset.
function locateChild(index, scope, ref, options = {}) {
  if (!reference.safeParse(ref).success) fail('INVALID_QUERY');
  return readScope(index, scope, context => {
    const { project, grant, revision } = context;
    if (ref.project !== project) fail('ACCESS_DENIED');
    if (!grant.field('parent') || !grant.field('order')) fail('NOT_FOUND');
    const row = context.entity(ref.id);
    if (!row?.parent) fail('NOT_FOUND');
    const q = query.parse({ ...options, parent: row.parent });
    if (!matches(row, q) || (q.category && !grant.field('category'))) fail('NOT_FOUND');
    const anchor = { id: ref.id, position: row.position };
    const cursor = continuation(context, ['page', q]).next({ anchor, total: null });
    return { revision, parent: row.parent, order: row.position, cursor };
  });
}

// Read a bounded structural window between child rows, including the far
// side of a relation when that child is outside the displayed page. Only
// the full editor can request this additional graph projection.
function rowLinks(index, scope, parents) {
  return readScope(index, scope, context => {
    const { project, db, revision, grant } = context;
    if (!canReadDefinitions(grant, scope)) fail('ACCESS_DENIED');
    const ids = JSON.stringify([...new Set(parents)].filter(context.entity));
    const rows = comparison => db.prepare(`SELECT e.source,e.id,e.type,e.weight,e.target,a.category AS ac,b.category AS bc,
      a.parent AS ap,a.position AS ao,b.parent AS bp,b.position AS bo
      FROM entities a INDEXED BY children
      CROSS JOIN edges e ON e.project=a.project AND e.source=a.id AND e.targetProject=a.project
      CROSS JOIN entities b ON b.project=e.targetProject AND b.id=e.target
      WHERE a.project=? AND a.parent IN (SELECT value FROM json_each(?))
        AND b.parent IN (SELECT value FROM json_each(?)) AND a.parent${comparison}b.parent LIMIT 401`);
    const nodes = new Map(), edges = [];
    let truncated = false;
    // Reserve capacity for inter-container links before local loops.
    scan: for (const op of ['!=','=']) {
      for (const {source,target,id,type,weight,ap,ao,bp,bo,ac,bc} of rows(op).iterate(project,ids,ids)) {
        const added = Number(!nodes.has(source)) + Number(source !== target && !nodes.has(target));
        if (edges.length === 400 || nodes.size + added > 200) {
          truncated = true;
          break scan;
        }
        nodes.set(source, { ref: { project, id: source }, parent: ap, order: ao, category: ac });
        nodes.set(target, { ref: { project, id: target }, parent: bp, order: bo, category: bc });
        edges.push({ id, family: 'relation', type, weight, source: nodes.get(source).ref, target: nodes.get(target).ref });
      }
    }
    return { revision, nodes: [...nodes.values()], edges, complete: !truncated, next: null };
  });
}

// 0 opens an article. Subsequent offsets are opaque continuation handles,
// never a caller-controlled byte position or an unbound chunk number.
function section(index, scope, ref, offset = 0, relay) {
  if (!reference.safeParse(ref).success ||
      (offset !== 0 && (typeof offset !== 'string' || offset.length > 128))) fail('INVALID_QUERY');
  const cursor = offset === 0 ? null : offset;
  return readScope(index, scope, context => {
    const { project, db, revision, grant } = context;
    if (ref.project !== project) fail('ACCESS_DENIED');
    const resume = continuation(context, ['section', ref.id], cursor, relay);
    if (!grant.field('body') || !context.document(ref.id)) fail('NOT_FOUND');
    const part = resume.state?.part ?? 0;
    const key = 'section:' + context.key + ':' + ref.id + ':' + part;
    let result = payloads.get(key);
    if (!result) {
      // Ingestion already split the UTF-8 bytes at legal boundaries. Read
      // just this BLOB and probe the next primary key without loading it.
      const row = db.prepare(`SELECT text, EXISTS (
        SELECT 1 FROM chunks WHERE project=? AND id=? AND part=?
      ) AS more FROM chunks WHERE project=? AND id=? AND part=?`)
        .get(project, ref.id, part + 1, project, ref.id, part);
      result = { items: row ? [Buffer.from(row.text).toString('utf8')] : [], more: !!row?.more };
      payloads.put(key, result);
    }
    const next = result.more ? resume.next({ part: part + 1 }) : null;
    return { items: result.items, next, revision, complete: next === null };
  }, cursor);
}

module.exports = { page, folders, section, summaries, candidates, locateChild, rowLinks };
