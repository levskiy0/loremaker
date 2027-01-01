const { z } = require('zod');
const { isId, isMap, splitPath } = require('../v2/value.cjs');
const { readScope, continuation, fail } = require('./access.cjs');
const { summaries } = require('./page.cjs');
const { projectFolders } = require('./places.cjs');

const id = z.string().refine(isId);
const ref = z.strictObject({ project: id, id });
const scalar = z.union([z.string(), z.boolean(), z.number()]);
const field = z.string().min(1).max(1024).refine(key => key !== 'attributes.');
const leaf = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('eq'), field, value: scalar }),
  z.strictObject({ op: z.literal('in'), field, values: z.array(scalar).min(1).max(100) }),
  z.strictObject({ op: z.literal('contains'), field, value: z.string().min(1).max(256) }),
  z.strictObject({ op: z.literal('range'), field, min: z.number().optional(), max: z.number().optional() })
    .refine(q => q.min !== undefined || q.max !== undefined)
    .refine(q => q.min === undefined || q.max === undefined || q.min <= q.max),
  z.strictObject({ op: z.literal('tag'), value: z.string().min(1) }),
  z.strictObject({ op: z.literal('descendant-of'), category: id }),
  z.strictObject({ op: z.literal('in-folder'), folder: id }),
  z.strictObject({ op: z.literal('relation'), type: id, direction: z.enum(['in', 'out']).optional(), target: ref.optional() })
]);
const group = z.strictObject({ op: z.enum(['all', 'any', 'none']), clauses: z.array(z.unknown()).min(1) });
const scanLimit = 1000;

// SQLite folds only Latin letters. Names here use any alphabet.
const fold = text => text.normalize('NFC').toLowerCase();
const folding = new WeakSet();
function addFold(db) {
  if (folding.has(db)) return;
  db.function('lore_fold', { deterministic: true }, value => typeof value === 'string' ? fold(value) : null);
  folding.add(db);
}

// Check depth and width before descending. An invalid branch must fail the
// whole request, even inside a disjunction or a denied part of the tree.
function validateFilter(filter) {
  let leaves = 0;
  function visit(node, depth) {
    if (depth > 8 || node?.clauses?.length > 64) fail('FILTER_LIMIT');
    if (group.safeParse(node).success) {
      for (const child of node.clauses) visit(child, depth + 1);
    } else {
      if (!leaf.safeParse(node).success) fail('INVALID_QUERY');
      if (++leaves > 64) fail('FILTER_LIMIT');
    }
  }
  visit(filter, 1);
}

function validateCohort(doc) {
  if (!isMap(doc) || (doc.kind !== undefined && doc.kind !== 'cohort') ||
      (doc.id !== undefined && !isId(doc.id)) || Object.hasOwn(doc, 'members') === Object.hasOwn(doc, 'filter')) {
    fail('INVALID_QUERY');
  }
  if (Object.hasOwn(doc, 'filter')) validateFilter(doc.filter);
  else if (!z.array(ref).safeParse(doc.members).success) fail('INVALID_QUERY');
}

function resolveCohort(index, context, input) {
  let doc = input;
  if (typeof input === 'string') {
    if (!isId(input)) fail('INVALID_QUERY');
    if (!context.document(input)) fail('NOT_FOUND');
    doc = index.header(input);
    // A document grant alone does not disclose a saved selection. Check
    // even malformed definitions before validation can reveal their shape.
    if (doc.kind !== 'cohort' || ['members', 'filter'].some(key =>
        Object.hasOwn(doc, key) && !context.grant.field(key))) fail('NOT_FOUND');
  }
  validateCohort(doc);
  return doc;
}

// Bind every user value. Only the fixed structural column names below
// enter SQL. Scalar facets are populated by schema validation and include
// inherited defaults, never unresolved, invalid or absent values.
function projection(index, context) {
  const { grant, project, db, graph } = context;
  addFold(db);
  const args = [];
  let candidateIds;
  function bind(value) {
    args.push(value);
    return '?';
  }
  const columns = new Map([
    ['id', 'n.id'], ['category', 'n.category'], ['parent', 'n.parent'], ['order', 'n.position'],
    ['name', '(SELECT name FROM entities WHERE id=n.id)']
  ]);

  function value(key, compare) {
    if (!field.safeParse(key).success) fail('INVALID_QUERY');
    if (columns.has(key)) {
      if (!grant.field(key)) return 'NULL';
      const column = columns.get(key);
      if (compare) return compare(column, '0');
      return key === 'order' ? column : `json_quote(${column})`;
    }
    const path = key.replace(/^attributes\./, '');
    if (!grant.attribute(splitPath(path)[0])) return 'NULL';
    const where = 'f.project=' + bind(project) + ' AND f.id=n.id AND f.field=' + bind(path);
    const column = 'coalesce(f.text,f.number)';
    const boolean = "f.type='boolean'";
    if (compare) return 'EXISTS(SELECT 1 FROM facets f WHERE ' + where + ' AND ' + compare(column, boolean) + ')';
    // Encode text and booleans as JSON scalars while retaining numbers
    // as native SQLite doubles. Thus false, 0 and their text forms differ.
    return `(SELECT CASE WHEN ${boolean} THEN iif(f.number,'true','false')
      WHEN f.text IS NOT NULL THEN json_quote(f.text) ELSE f.number END FROM facets f WHERE ${where})`;
  }

  function predicate(q) {
    if (q.clauses) {
      const parts = q.clauses.map(predicate);
      return (q.op === 'none' ? 'NOT ' : '') + '(' + parts.join(q.op === 'all' ? ' AND ' : ' OR ') + ')';
    }
    if (q.op === 'tag') {
      if (!grant.field('tags')) return 'NULL';
      return `EXISTS(SELECT 1 FROM tags WHERE project=${bind(project)} AND id=n.id AND tag=${bind(q.value)})`;
    }
    if (q.op === 'descendant-of') {
      if (!grant.field('category') || !grant.category(q.category) || !context.document(q.category)) return 'NULL';
      return `EXISTS(SELECT 1 FROM ancestry WHERE project=${bind(project)} AND category=n.category
        AND ancestor=${bind(q.category)})`;
    }
    if (q.op === 'in-folder') {
      const known = projectFolders(index, context), folder = known.get(q.folder);
      if (folder?.kind !== 'records' || !grant.field('category') || !grant.field('parent')) return '0';
      const held = [...known.values()].filter(({ id }) => {
        for (let up = id; up !== undefined; up = known.get(up).parent) if (up === folder.id) return true;
        return false;
      }).map(item => item.id);
      // The same rule as in the tree: only a record that starts a branch lies
      // in a folder, and only when the folder belongs to its category.
      return `(n.parent IS NULL AND n.id IN (SELECT id FROM placed WHERE project=${bind(project)}
        AND folder IN (SELECT value FROM json_each(${bind(JSON.stringify(held))})))
        AND EXISTS(SELECT 1 FROM ancestry WHERE project=${bind(project)} AND category=n.category AND ancestor=${bind(folder.of)}))`;
    }
    if (q.op === 'relation') {
      if (!grant.field('relations') || !context.document(q.type)) return 'NULL';
      if (q.target && (q.target.project !== project || !context.entity(q.target.id))) return '0';
      const [from, to] = q.direction === 'in' ? ['target', 'source'] : ['source', 'target'];
      return `EXISTS(SELECT 1 FROM ${graph ? 'temp.graph_edges' : 'edges'} e
        WHERE e.project=${bind(project)} AND e.targetProject=${bind(project)}
        AND e.${from}=n.id AND e.type=${bind(q.type)}${q.target ? ' AND e.' + to + '=' + bind(q.target.id) : ''})`;
    }
    return value(q.field, (column, boolean) => {
      if (q.op === 'contains') return `coalesce(instr(lore_fold(${column}),${bind(fold(q.value))}),0)>0`;
      if (q.op === 'range') {
        const bounds = [`NOT (${boolean})`, `typeof(${column}) IN ('integer','real')`];
        if (q.min !== undefined) bounds.push(column + '>=' + bind(q.min));
        if (q.max !== undefined) bounds.push(column + '<=' + bind(q.max));
        return '(' + bounds.join(' AND ') + ')';
      }
      const values = q.op === 'eq' ? [q.value] : q.values;
      return `EXISTS(SELECT 1 FROM json_each(${bind(JSON.stringify(values))}) v
        WHERE (${boolean})=(v.type IN ('true','false')) AND +${column}=v.value)`;
    });
  }

  function selection(doc) {
    if (doc.filter) return predicate(doc.filter);
    const ids = doc.members.filter(r => r.project === project).map(r => r.id);
    return 'n.id IN (SELECT value FROM json_each(' + bind(JSON.stringify(ids)) + '))';
  }

  // A positive equality in a conjunction can seed the scan. Read at most
  // one budget of *permitted* matches from the scalar index. A common
  // value falls back to the ordered scan, never a partial IN predicate.
  function seed(q) {
    if (q.op === 'all') return q.clauses.forEach(seed);
    if (q.op !== 'eq' || columns.has(q.field)) return;
    const path = q.field.replace(/^attributes\./, '');
    if (!grant.attribute(splitPath(path)[0])) return;
    const numeric = typeof q.value !== 'string';
    const sql = `SELECT f.id FROM facets f INDEXED BY ${numeric ? 'numeric_values' : 'text_values'}
      ${graph ? 'CROSS JOIN temp.permitted p ON p.id=f.id' : ''}
      WHERE f.project=? AND f.field=? AND f.${numeric ? 'number' : 'text'}=? LIMIT ${scanLimit + 1}`;
    const matches = db.prepare(sql).all(project, path, numeric ? +q.value : q.value);
    if (matches.length <= scanLimit && (!candidateIds || matches.length < candidateIds.length)) {
      candidateIds = matches.map(row => row.id);
    }
  }

  // Bound candidates before evaluating filters, so even a filter with no
  // hits can advance by keyset without scanning the rest of the project.
  function rows(expressions, after, staticMembers) {
    const where = graph ? [] : ['project=?'];
    const params = graph ? [] : [project];
    if (staticMembers) candidateIds = staticMembers.filter(r => r.project === project).map(r => r.id);
    if (candidateIds) {
      where.push('id IN (SELECT value FROM json_each(?))');
      params.push(JSON.stringify(candidateIds));
    }
    if (after) {
      where.push('(position,id)>(?,?)');
      params.push(after.position, after.id);
    }
    const sql = `WITH candidates AS MATERIALIZED (
      SELECT id,category,parent,position FROM ${graph ? 'temp.permitted' : 'entities'}
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY position,id LIMIT ${scanLimit + 1}
    ) SELECT n.id,n.position,${expressions.join(',')} FROM candidates n ORDER BY n.position,n.id`;
    const scan = db.prepare(sql);
    scan.setReturnArrays(true);
    return scan.iterate(...params, ...args);
  }
  return { selection, predicate, value, rows, seed };
}

function members(index, scope, cohort, cursor, limit = 50) {
  if (!Number.isSafeInteger(limit) || limit <= 0 ||
      (cursor != null && (typeof cursor !== 'string' || cursor.length > 128))) fail('INVALID_QUERY');
  return readScope(index, scope, context => {
    const doc = resolveCohort(index, context, cohort);
    const resume = continuation(context, ['members', cohort, limit], cursor);
    const scan = projection(index, context);
    if (doc.filter) scan.seed(doc.filter);
    const summarize = summaries(context);
    const items = [];
    let after, visited = 0, found = 0, bytes = 0, more = false;
    for (const [id, position, matched] of scan.rows([doc.filter ? scan.predicate(doc.filter) : '1'],
      resume.state?.after, doc.members)) {
      if (++visited > scanLimit) break;
      if (matched) {
        found++;
        if (items.length >= Math.min(100, limit)) more = true;
        if (!more) {
          const item = summarize(id);
          bytes += Buffer.byteLength(JSON.stringify(item));
          if (items.length && bytes > 1024 * 1024) more = true;
          else items.push(item);
        }
      }
      if (!more) after = { id, position };
      if (more && resume.state) break;
    }
    const total = resume.state ? resume.state.total : visited > scanLimit ? null : found;
    const next = more || visited > scanLimit ? resume.next({ after, total }) : null;
    const result = { items, next, total, complete: !next, revision: context.revision };
    // A saved expression itself may contain private IDs and literal values.
    if (doc.filter && !context.grant.restricted && context.grant.allFields) {
      result.filter = doc.filter;
    }
    return result;
  }, cursor, 'graph');
}

module.exports = { members, validateFilter, validateCohort, resolveCohort, projection, scanLimit };
