const { z } = require('zod');
const { isId } = require('../v2/value.cjs');
const { readScope, continuation, fail, usageVisible } = require('./access.cjs');
const { summaries, candidates } = require('./page.cjs');
const { shelves } = require('./places.cjs');
const { canReadDefinitions } = require('./definitions.cjs');

const id = z.string().refine(isId);
const reference = z.strictObject({ project: id, id });
const handle = z.string().max(128).nullable().optional();
const query = z.strictObject({
  ref: reference, depth: z.int().min(1).max(3).default(2),
  direction: z.enum(['in', 'out', 'both']).default('both'),
  minWeight: z.int().min(1).max(5).default(1),
  includeContainment: z.boolean().default(false),
  includeNavigation: z.boolean().default(false), cursor: handle
});
const size = value => Buffer.byteLength(JSON.stringify(value));
const visitLimit = Symbol('visit limit');
const maxBytes = 256 * 1024;
// A board is read whole. Past this many records a person chooses a part of it.
const boardNodes = 600, boardLinks = 3000, boardBytes = 1024 * 1024, boardVisits = 20000;
const maxState = 512 * 1024;
const prepared = new WeakMap();

// Each side is an ordered keyset stream. Edge IDs are only unique at
// their source, so ties also seek by source. Count both merge lookaheads.
function adjacency(context, q, window) {
  const { db, grant, project, graph } = context;
  // Fixed SQL forms only. Reuse statements, never results or bindings.
  if (!prepared.has(db)) prepared.set(db, new Map());
  const statements = prepared.get(db);
  function* scan(sql, ...args) {
    let statement = statements.get(sql);
    if (!statement) {
      statement = db.prepare(sql);
      statement.setReturnArrays(true);
      statements.set(sql, statement);
    }
    const rows = statement.iterate(...args);
    try {
      while (true) {
        if (window.visits >= (window.most ?? 4000)) throw visitLimit;
        const { done, value } = rows.next();
        if (done) return;
        window.visits++;
        yield value;
      }
    } finally { rows.return(); }
  }
  const prefix = graph ? 'temp.graph_' : '';
  const edges = prefix + 'edges';
  const links = prefix + 'shortcuts';
  const entities = graph ? 'temp.permitted' : 'entities';
  const header = db.prepare('SELECT header FROM documents WHERE id=?');
  header.setReturnArrays(true);

  // An equality seek handles ties in the interrupted weight bucket.
  // All lighter buckets then use a single ordered range scan.
  function* side(node, back, after) {
    const columns = back ? 'targetProject=? AND target=?' : 'project=? AND source=?';
    const sql = `SELECT id,source,target,type,targetProject,weight FROM ${edges} WHERE ${columns} AND `;
    const order = back ? ' ORDER BY weight DESC,id,project,source' : ' ORDER BY weight DESC,id';
    let high = 5;
    if (after) {
      const [, weight, id, source] = after;
      if (back) {
        yield* scan(sql + 'weight=? AND (id,project,source)>(?,?,?)' + order,
          project, node, weight, id, project, source);
      } else {
        yield* scan(sql + (source < node ? 'weight=? AND id>=?' : 'weight=? AND id>?') + order,
          project, node, weight, id);
      }
      high = weight - 1;
    }
    if (high >= q.minWeight) {
      yield* scan(sql + 'weight BETWEEN ? AND ?' + order, project, node, q.minWeight, high);
    }
  }
  function* relations(node, direction, after) {
    if (!grant.field('relations')) return;
    const out = direction !== 'in' && side(node, false, after);
    const back = direction !== 'out' && side(node, true, after);
    try {
      let a = out && out.next().value;
      let b = back && back.next().value;
      while (a || b) {
        const forward = !b || (a && (a[5] > b[5] || (a[5] === b[5] &&
          (a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1])))));
        const [id, source, target, type, targetProject, weight] = forward ? a : b;
        const key = [0, weight, id, source];
        if (targetProject !== project) yield { key };
        else if (forward || source !== target || !out) {
          yield { key, family: 'relation', id, source, target, type, weight };
        }
        if (forward) a = out.next().value;
        else b = back.next().value;
      }
    } finally {
      if (out) out.return();
      if (back) back.return();
    }
  }
  function* rows(node, after, boundary) {
    const step = after?.[0] ?? 0;
    const dir = boundary && q.direction === 'both' ? 'out' : q.direction;
    if (step === 0) yield* relations(node, dir, after);
    if (q.includeContainment && grant.field('parent')) {
      const condition = graph ? '' : 'project=? AND ';
      const args = graph ? [] : [project];
      if (dir !== 'in' && step < 1) {
        for (const [target] of scan(`SELECT parent FROM ${entities} WHERE ${condition}id=? AND parent IS NOT NULL`,
          ...args, node)) {
          yield { key: [1], family: 'containment', source: node, target, id: node };
        }
      }
      if (dir !== 'out' && step <= 2) {
        const seek = step === 2;
        for (const [position, source] of scan(`SELECT position,id FROM ${entities} WHERE ${condition}parent=?
            ${seek ? 'AND (position,id)>(?,?)' : ''} ORDER BY position,id`,
          ...args, node, ...(seek ? after.slice(1) : []))) {
          yield { key: [2, position, source], family: 'containment', source, target: node, id: source };
        }
      }
    }
    if (q.includeNavigation && grant.field('links')) {
      if (dir !== 'in' && step <= 3) {
        for (const [pos, link, target, root] of scan(`SELECT position,id,target,targetProject FROM ${links}
            WHERE project=? AND source=? AND position>? ORDER BY position`,
          project, node, step === 3 ? after[1] : -1)) {
          if (root !== project) yield { key: [3, pos] };
          else yield { key: [3, pos], family: 'navigation', source: node, target, id: link ?? '@' + pos };
        }
      }
      if (dir !== 'out' && step <= 4) {
        for (const [source, pos, link] of scan(`SELECT source,position,id FROM ${links}
            WHERE targetProject=? AND target=? AND project=? AND (source,position)>(?,?)
            ORDER BY source,position`, project, node, project, ...(step === 4 ? after.slice(1) : ['', -1]))) {
          if (source === node && dir !== 'in') yield { key: [4, source, pos] };
          else {
            yield { key: [4, source, pos], family: 'navigation', source, target: node, id: link ?? '@' + pos };
          }
        }
      }
    }
    if (q.impact) {
      for (const [source, field] of scan(`SELECT source,field FROM ${prefix}usages
          WHERE project=? AND target=? AND (source,field)>(?,?) ORDER BY source,field`,
        project, node, ...(step === 5 ? after.slice(1) : ['', '']))) {
        const key = [5, source, field];
        if (!graph && (!context.document(source) ||
            !usageVisible(context, JSON.parse(header.get(source)[0]), node, field))) {
          yield { key };
          continue;
        }
        yield { key, family: 'usage', id: source + ':' + node + ':' + field,
          source, target: node, field };
      }
    }
  }
  function* crossLinks(ids) {
    if (!grant.field('relations')) return;
    // Drive the ordered outgoing index from at most 199 visible IDs.
    // Do not push the target filter below the visit counter.
    const index = graph ? 'graph_outgoing' : 'outgoing';
    yield* scan(`SELECT e.id,e.source,e.target,e.type,e.weight,e.targetProject
      FROM json_each(?) n CROSS JOIN ${edges} e INDEXED BY ${index}
      ON e.project=? AND e.source=n.value AND e.weight>=?`, JSON.stringify(ids), project, q.minWeight);
  }
  return { rows, crossLinks };
}

function traverse(context, q, cursor) {
  const { project, revision, db, grant } = context;
  const resume = continuation(context, ['graph', q], cursor);
  const ref = id => ({ project, id });
  const summary = summaries(context);
  const name = db.prepare('SELECT name FROM documents WHERE project=? AND id=?');
  function describe(id) {
    const item = summary(id);
    if (item) return item;
    if (!context.document(id)) return;
    const node = { ref: ref(id) };
    if (grant.field('name')) node.name = name.get(project, id).name;
    return node;
  }

  const focus = describe(q.ref.id);
  if (!focus) fail('NOT_FOUND');
  const w = { nodes: [focus], edges: [], paths: [], next: null, complete: false,
    reason: null, revision, visits: 0, total: null };
  let bytes = size(w) + 128;
  if (bytes > maxBytes) return { ...w, nodes: [], reason: 'record_limit' };

  // A single append-only discovery order doubles as queue and visited
  // set. Numerical predecessors reconstruct witnesses across page cuts.
  const state = resume.state ?? { order: [q.ref.id], parent: [-1], depth: [0], at: 0, after: null, extra: [] };
  const { order, parent, depth } = state;
  const seen = new Map();
  for (let i = 0; i < order.length; i++) seen.set(order[i], i);
  const visibleTypes = new Map();
  const selected = new Set([q.ref.id]);
  const extra = new Set(state.extra);
  const { rows, crossLinks } = adjacency(context, q, w);
  function add(candidate, other, discover) {
    if (w.edges.length === 400) return 'edge_limit';
    const nodes = [];
    for (const id of new Set([candidate.source, candidate.target])) {
      if (selected.has(id)) continue;
      if (selected.size + nodes.length === 200) return 'node_limit';
      const node = describe(id);
      if (!node) return;
      nodes.push(node);
    }
    const { family, id, source, target, type, weight, field } = candidate;
    const edge = { family, id, source: ref(source), target: ref(target) };
    if (weight) edge.weight = weight;
    if (type && !visibleTypes.has(type)) visibleTypes.set(type, context.document(type));
    if (visibleTypes.get(type)) edge.type = type;
    if (field) edge.field = field;
    const path = [];
    if (discover) {
      path.push(ref(other));
      for (let i = state.at; i >= 0; i = parent[i]) path.push(ref(order[i]));
      path.reverse();
    }
    const cost = size([nodes, edge, path]);
    if (bytes + cost > maxBytes) return w.edges.length ? 'byte_limit' : 'record_limit';
    bytes += cost;
    for (const node of nodes) {
      w.nodes.push(node);
      selected.add(node.ref.id);
    }
    w.edges.push(edge);
    if (discover) {
      seen.set(other, order.length);
      order.push(other);
      parent.push(state.at);
      depth.push(depth[state.at] + 1);
      w.paths.push(path);
    }
  }

  // When the hub alone fills the node budget, use remaining visits for
  // links within this page. Remember only early emissions, and retire
  // them at their normal place in the BFS.
  function supplement() {
    const ids = [...selected].filter(node => seen.get(node) > state.at);
    for (const [id, source, target, type, weight, root] of crossLinks(ids)) {
      if (root !== project || !selected.has(target) || seen.get(target) <= state.at) continue;
      const key = source + '/' + id;
      if (extra.has(key)) continue;
      if (add({ family: 'relation', id, source, target, type, weight })) return;
      extra.add(key);
      if (w.edges.length === 400) return;
    }
  }

  let expanded = 0;
  try {
    outer: while (state.at < order.length) {
      if (++expanded > 1000) { w.reason = 'expansion_limit'; break; }
      const node = order[state.at];
      const boundary = depth[state.at] === q.depth;
      for (const edge of rows(node, state.after, boundary)) {
        // A collapsed use or an unmounted reference may not produce
        // an edge, but still advances the keyset across a visit cutoff.
        if (!edge.family) { state.after = edge.key; continue; }
        const other = edge.source === node ? edge.target : edge.source;
        const prior = seen.get(other);
        const duplicate = q.direction === 'both' && (boundary ? depth[prior] < q.depth : prior < state.at);
        // Directed cycles can return to the root from the last layer.
        // Both-way traversal already suppresses the repeated visit above.
        if (!(boundary && prior === undefined) && !duplicate &&
            !(edge.family === 'relation' && extra.delete(edge.source + '/' + edge.id))) {
          const reason = add(edge, other, prior === undefined);
          if (reason) { w.reason = reason; break outer; }
        }
        state.after = edge.key;
      }
      state.at++;
      state.after = null;
    }
    if (w.reason === 'node_limit') supplement();
  } catch (error) {
    if (error !== visitLimit) throw error;
    w.reason ??= 'visit_limit';
  }
  if (!w.reason) {
    w.complete = true;
    w.total = order.length;
  } else if (w.reason !== 'record_limit') {
    state.extra = [...extra];
    if (size(state) > maxState) w.reason = 'state_limit';
    else w.next = resume.next(state);
  }
  resume.release();
  return w;
}

function read(index, scope, q, cursor) {
  if (index.projectId && q.ref.project !== index.projectId) fail('ACCESS_DENIED');
  return readScope(index, scope, context => {
    if (q.ref.project !== context.project) fail('ACCESS_DENIED');
    return traverse(context, q, cursor);
  }, cursor, 'graph');
}

function neighbors(index, scope, input) {
  const parsed = query.safeParse(input);
  if (!parsed.success) fail('INVALID_QUERY');
  const { cursor, ...q } = parsed.data;
  return read(index, scope, q, cursor);
}

function impact(index, scope, ref, cursor) {
  if (!reference.safeParse(ref).success || !handle.safeParse(cursor).success) fail('INVALID_QUERY');
  return read(index, scope, { ref, direction: 'in', minWeight: 1, impact: true }, cursor);
}

// Join records that a board already shows, without discovering more of them.
// The caller's IDs are never evidence of access or of a record's existence.
function links(index, scope, input) {
  const parsed = z.array(id).max(boardNodes + 200).safeParse(input);
  if (!parsed.success) fail('INVALID_QUERY');
  return readScope(index, scope, context => {
    const { project, revision, grant } = context;
    const ref = id => ({ project, id });
    const window = { visits: 0, most: boardVisits };
    const w = { revision, nodes: [], edges: [], complete: true, next: null };
    const rows = new Map();
    for (const id of new Set(parsed.data)) {
      const row = context.entity(id);
      if (row) rows.set(id, row);
    }
    const add = edge => {
      if (w.edges.length === boardLinks) return w.complete = false;
      w.edges.push({ ...edge, source: ref(edge.source), target: ref(edge.target) });
      return true;
    };
    const types = new Map(), headers = new Map();
    // A short wording such as "unlocks" says more than its generic type. Only
    // an unrestricted editor may read relation attributes.
    const wording = canReadDefinitions(grant, scope) && context.db.prepare('SELECT header FROM documents WHERE id=?');
    const notes = (source, id) => {
      if (!wording) return;
      if (!headers.has(source)) headers.set(source, JSON.parse(wording.get(source).header).relations ?? []);
      const values = Object.values(headers.get(source).find(edge => edge.id === id)?.attributes ?? {});
      return values.find(value => typeof value === 'string' && value.trim() && value.length <= 40)?.trim();
    };
    try {
      for (const [id, source, target, type, weight, root] of adjacency(context, { minWeight: 1 }, window).crossLinks([...rows.keys()])) {
        if (root !== project || !rows.has(target)) continue;
        if (!types.has(type)) types.set(type, !!context.document(type));
        const note = notes(source, id);
        if (!add({ family: 'relation', id, source, target, weight, ...types.get(type) && { type }, ...note && { note } })) return w;
      }
    } catch (error) {
      if (error !== visitLimit) throw error;
      w.complete = false;
    }
    if (grant.field('parent')) {
      for (const [id, { parent }] of rows) {
        if (rows.has(parent) && !add({ family: 'containment', id, source: id, target: parent })) break;
      }
    }
    return w;
  }, null, 'graph');
}

// A board of chosen categories and folders. A folder follows its category until
// it is named itself. What is `linked` comes only where it touches a record
// that is shown for its own sake. Links are asked for like those of any board.
const listed = z.array(id).max(200).default([]);
const chosen = z.strictObject({ rest: z.enum(['all', 'linked', 'off']).default('off'), all: listed, linked: listed, off: listed });
function around(index, scope, input) {
  const parsed = chosen.safeParse(input);
  if (!parsed.success) fail('INVALID_QUERY');
  const { rest, ...lists } = parsed.data;
  const named = new Map(['off', 'linked', 'all'].flatMap(state => lists[state].map(id => [id, state])));
  return readScope(index, scope, context => {
    const { grant, revision, db, project } = context;
    const w = { revision, nodes: [], edges: [], complete: true, next: null };
    if (!grant.field('category')) return w;
    const shelf = shelves(index, context), folders = [...named.keys()].some(id => shelf.known.has(id));
    function stateOf(row) {
      if (folders) for (let up = shelf.under(row); up !== undefined; up = shelf.known.get(up).parent) if (named.has(up)) return named.get(up);
      return named.get(row.category) ?? rest;
    }
    // Only categories that can hold a shown record are walked.
    const wanted = new Set(lists.all.filter(id => !shelf.known.has(id)));
    const below = db.prepare('SELECT category FROM ancestry WHERE project=? AND ancestor=?');
    for (const id of lists.all) {
      const folder = shelf.known.get(id);
      if (folder?.kind === 'records') for (const { category } of below.all(project, folder.of)) wanted.add(category);
    }
    const sources = rest === 'all' ? [{}] : [...wanted].filter(id => grant.category(id)).map(category => ({ category }));
    const summary = summaries(context), found = new Set();
    let bytes = 0;
    function add(id) {
      if (found.has(id)) return true;
      const node = summary(id);
      bytes += size(node);
      if (found.size === boardNodes || bytes > boardBytes) return w.complete = false;
      found.add(id);
      w.nodes.push(node);
      return true;
    }
    let walked = 0;
    for (const source of sources) {
      for (const row of candidates(context, source, undefined, undefined, shelf)) {
        if (++walked > 20000) { w.complete = false; return w; }
        if (stateOf(row) === 'all' && !add(row.id)) return w;
      }
    }
    if (rest !== 'linked' && !lists.linked.length) return w;
    const { rows } = adjacency(context, { minWeight: 1, direction: 'both', includeContainment: true }, { visits: 0, most: boardVisits });
    try {
      for (const node of [...found]) {
        for (const { family, source, target } of rows(node, null, false)) {
          const other = family && context.entity(source === node ? target : source);
          if (other && !found.has(other.id) && stateOf(other) === 'linked' && !add(other.id)) return w;
        }
      }
    } catch (error) {
      if (error !== visitLimit) throw error;
      w.complete = false;
    }
    return w;
  }, null, 'graph');
}

module.exports = { neighbors, impact, links, around };
