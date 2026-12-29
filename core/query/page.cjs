const { z } = require('zod');
const { isId } = require('../v2/value.cjs');
const { readScope, continuation, fail } = require('./access.cjs');
const { payloads } = require('./cache.cjs');

const scanLimit = 1000;
const id = z.string().max(255).refine(isId);
const documentId = z.string().refine(isId);
const reference = z.strictObject({ project: documentId, id: documentId });
const query = z.strictObject({
  category: id.optional(), parent: id.nullable().optional(), seek: id.optional(),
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

const matches = (row, q) => row && (q.category === undefined || row.category === q.category) &&
  (q.parent === undefined || row.parent === q.parent);

function* candidates(context, q, after, anchor) {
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
    const rows = [...new Set(grant.documents)].map(context.entity).filter(row => matches(row, q));
    rows.sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));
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
  const key = after ?? anchor;
  if (key) {
    where.push(after ? '(position,id) > (?,?)' : '(position,id) >= (?,?)');
    args.push(key.position, key.id);
  }
  // Only eligible records can affect the scan limit or the continuation.
  // Older read-only v2 indexes acquire the covering index on the next
  // writer open. Let SQLite choose a fallback until then.
  const source = context.scoped ? 'temp.permitted INDEXED BY scoped_' + index
    : index === 'child_category' ? 'entities' : 'entities INDEXED BY ' + index;
  const sql = `SELECT id,category,parent,position FROM ${source}
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY position,id LIMIT ?`;
  const scan = db.prepare(sql);
  scan.setReturnArrays(true);
  for (const [id, category, parent, position] of scan.iterate(...args, scanLimit + 1)) {
    yield { id, category, parent, position };
  }
}

function page(index, scope, input = {}) {
  if (Array.isArray(input?.ids) && input.ids.length > scanLimit) fail('INVALID_QUERY');
  const parsed = query.safeParse(input);
  if (!parsed.success) fail('INVALID_QUERY');
  const { cursor, ...q } = parsed.data;
  return readScope(index, scope, context => {
    const { grant, revision } = context;
    const resume = continuation(context, ['page', q], cursor);
    const empty = { items: [], next: null, revision, complete: true, total: 0 };
    if (!grant.categories.length) return empty;
    if (q.category !== undefined && (!grant.field('category') || !grant.category(q.category))) return empty;
    if (q.parent !== undefined && (!grant.field('parent') || (q.parent && !context.entity(q.parent)))) return empty;
    const anchor = q.seek && context.entity(q.seek);
    if (q.seek && !matches(anchor, q)) return empty;
    const limit = Math.min(100, q.limit);
    const summary = projectSummary(context);
    const items = [];
    let visited = 0, found = 0, bytes = 0;
    let last, more = false, truncated = false;
    for (const row of candidates(context, q, resume.state?.after, anchor)) {
      if (++visited > scanLimit) { truncated = true; break; }
      if (matches(row, q)) {
        found++;
        if (items.length === limit) more = true;
        if (!more) {
          const item = summary(row);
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

module.exports = { page, section, summaries };
