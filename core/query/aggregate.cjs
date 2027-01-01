const { createHash } = require('node:crypto');
const { isMap } = require('../v2/value.cjs');
const { readScope, fail } = require('./access.cjs');
const { payloads } = require('./cache.cjs');
const { hasCategoryPairs } = require('../index/category-pairs.cjs');
const { projection, resolveCohort, scanLimit, validateFilter } = require('./cohort.cjs');

// The unfiltered overview is a pair of indexed groupings. Both ends and
// the edge type must be present in this grant's projection. SQLite folds
// the rows, so no entity list or edge list enters the JS heap.
function categories({ db, graph, grant, project, revision }) {
  const buckets = [], pairs = [];
  const result = { buckets, pairs, pending: false, revision, total: 0, truncated: false };
  if (!grant.field('category')) return result;
  const source = graph ? 'temp.permitted' : 'entities';
  const groups = db.prepare(`SELECT category,COUNT(*) AS n FROM ${source}
    ${graph ? '' : 'WHERE project=?'} GROUP BY category ORDER BY category LIMIT 51`);
  const shown = new Map();
  for (const { category, n } of groups.iterate(...graph ? [] : [project])) {
    if (buckets.length === 50) { result.truncated = true; break; }
    const entry = { id: category, count: n, edges: 0 };
    shown.set(category, entry);
    buckets.push(entry);
  }
  if (!grant.field('relations') || !buckets.length) return result;
  const precomputed = !graph && !grant.restricted && grant.allFields && hasCategoryPairs(db, project, revision);
  const rows = precomputed ? db.prepare('SELECT source,target,n FROM category_pairs ORDER BY source,target').iterate()
    : db.prepare(`SELECT s.category AS source,t.category AS target,COUNT(*) AS n
    FROM ${graph ? 'temp.graph_edges' : 'edges'} e
    JOIN ${source} s ON s.id=e.source JOIN ${source} t ON t.id=e.target
    WHERE e.project=? AND e.targetProject=?
    ${graph ? 'AND EXISTS(SELECT 1 FROM temp.graph_docs d WHERE d.id=e.type)' : ''}
    GROUP BY s.category,t.category ORDER BY s.category,t.category`).iterate(project, project);
  for (const { source, target, n } of rows) {
    result.total += n;
    const from = shown.get(source), to = shown.get(target);
    if (from) from.edges += n;
    if (to && to !== from) to.edges += n;
    if (from && to && pairs.length < 50) pairs.push({ source, target, count: n });
    else result.truncated = true;
  }
  return result;
}

function aggregate(index, scope, view) {
  if (!isMap(view)) fail('INVALID_QUERY');
  const { groupBy = 'category', cohorts, filter, cohort } = view;
  if (filter !== undefined) validateFilter(filter);
  if (groupBy === 'cohort' ? !Array.isArray(cohorts) || cohorts.length > 50 : cohorts !== undefined) fail('INVALID_QUERY');
  return readScope(index, scope, context => {
    const { db, grant, graph, revision, project } = context;
    const scan = projection(index, context);
    const selection = cohort === undefined ? undefined : resolveCohort(index, context, cohort);
    const conditions = [filter ? scan.predicate(filter) : '1'];
    if (selection?.filter) conditions.push(scan.predicate(selection.filter));
    const columns = [conditions.join(' AND ')];
    const buckets = new Map();
    function bucket(id) {
      if (!buckets.has(id)) buckets.set(id, { id, count: 0, edges: 0 });
      return buckets.get(id);
    }
    let explicit = cohorts ? [] : undefined;
    if (cohorts) {
      for (const input of cohorts) {
        const doc = resolveCohort(index, context, input);
        if (!doc.id || buckets.has(doc.id)) fail('INVALID_QUERY');
        bucket(doc.id);
        if (doc.members) explicit?.push(...doc.members);
        else explicit = undefined;
        columns.push(scan.selection(doc));
      }
    } else columns.push(scan.value(groupBy));

    // Never reuse counts across a revision, scope change or different view.
    const key = 'aggregate:' + context.key + ':' + createHash('sha256').update(JSON.stringify(view)).digest('hex');
    const cached = payloads.get(key);
    if (cached) return cached;
    if (groupBy === 'category' && !filter && !selection) {
      const result = categories(context);
      payloads.put(key, result);
      return result;
    }
    if (selection?.members) explicit = selection.members;
    if (!explicit && filter) scan.seed(filter);
    if (!explicit && selection?.filter) scan.seed(selection.filter);
    const pending = { buckets: [], pairs: [], pending: true, total: null, revision };
    const groups = [...buckets.values()];
    const membership = new Map();
    let visited = 0;
    for (const [id, , selected, ...values] of scan.rows(columns, null, explicit)) {
      if (++visited > scanLimit) return pending;
      if (!selected) continue;
      const scalar = typeof values[0] === 'string' ? JSON.parse(values[0]) : values[0];
      const matches = cohorts ? groups.filter((_, i) => values[i]) : scalar === null ? [] : [bucket(scalar)];
      if (!matches.length) continue;
      membership.set(id, matches);
      for (const group of matches) group.count++;
    }

    let total = 0;
    const pairs = new Map();
    const visible = [...buckets.values()].slice(0, 50);
    const positions = new Map(visible.map((bucket, i) => [bucket, i]));
    let truncated = visible.length < buckets.size;
    if (grant.field('relations') && membership.size) {
      // The primary key is (project,source,id). Drive the edge index with
      // each selected source exactly once, then fan out to bucket pairs.
      const table = graph ? 'temp.graph_edges' : 'edges';
      const permittedType = graph ? 'AND EXISTS(SELECT 1 FROM temp.graph_docs d WHERE d.id=e.type)' : '';
      // Count every permitted outgoing candidate against the walk budget,
      // even when its target is outside the filter. Scoped edges already
      // restrict both endpoints, and permittedType gates the definition.
      const outgoing = graph ? 'graph_outgoing' : 'outgoing';
      const sql = `SELECT e.source,e.target FROM json_each(?) s
        CROSS JOIN ${table} e INDEXED BY ${outgoing} ON e.project=? AND e.source=s.value
        WHERE e.targetProject=? ${permittedType} LIMIT 4001`;
      let candidates = 0, visits = 0;
      for (const { source, target } of db.prepare(sql).iterate(JSON.stringify([...membership.keys()]), project, project)) {
        if (++candidates > 4000) return pending;
        const from = membership.get(source), to = membership.get(target);
        if (!to) continue;
        total++;
        for (const group of new Set([...from, ...to])) group.edges++;
        for (const a of from) for (const b of to) {
          if (++visits > 100000) return pending;
          if (!positions.has(a) || !positions.has(b)) continue;
          const key = positions.get(a) * 50 + positions.get(b);
          const pair = pairs.get(key);
          if (pair) pair.count++;
          else if (pairs.size < 50) pairs.set(key, { source: a.id, target: b.id, count: 1 });
          else truncated = true;
        }
      }
    }
    const result = { buckets: visible, pairs: [...pairs.values()], pending: false, revision, total, truncated };
    payloads.put(key, result);
    return result;
  }, null, 'graph');
}

module.exports = { aggregate };
