const { isDeepStrictEqual } = require('node:util');
const { readScope, continuation, fail } = require('./access.cjs');
const { canReadDefinitions, categoryRole } = require('./definitions.cjs');
const { resolve, readBudget } = require('../v2/value.cjs');
const { pathFor } = require('../v2/document.cjs');

const bytes = value => Buffer.byteLength(JSON.stringify(value));
const maxBytes = 1024 * 1024;

function compact(value) {
  if (bytes(value) <= 512) return value;
  const preview = value.raw ?? value.value;
  return { state: value.state, explicit: value.explicit, truncated: true,
    value: (typeof preview === 'string' ? preview : JSON.stringify(preview)).slice(0, 128) + '…' };
}

// Keep named types as a shared dictionary. Expanding repeated nested type
// definitions in each cell would make a small type graph grow exponentially.
function collectTypes(field, index, types, pending) {
  const stack = [field];
  let size = 0;
  while (stack.length) {
    const item = stack.pop();
    if (item.item) stack.push(item.item);
    if (!item.members && !item.keys) continue;
    const id = item.def.type;
    if (types.has(id) || pending.has(id)) continue;
    if (item.members) stack.push(...item.members.values());
    if (id === 'enum' || id === 'composite') continue;
    const doc = index.header(id);
    pending.set(id, doc);
    size += bytes(doc);
    if (size > maxBytes || pending.size > 100) break;
  }
  return size;
}

// Resolve a page for one editor or an entire grid window in one consistent
// snapshot. No article body, unrelated schema or unrequested entity header
// crosses the bridge. Only an unrestricted raw-header editor may use this.
function editFields(index, scope, { cursor, ...query }) {
  return readScope(index, scope, context => {
    const { project, revision, grant } = context;
    if (!canReadDefinitions(grant, scope)) fail('ACCESS_DENIED');
    const resume = continuation(context, ['editFields', query], cursor);
    const { owner, ids = [] } = query;
    const schema = context.schema();
    const entry = schema.categories.get(owner) ?? schema.relations.get(owner);
    if (!entry) fail('NOT_FOUND');
    // Edge IDs are local to one source. Never resolve a stale or retargeted
    // edge under another relation's shape, even if the keys happen to match.
    const relation = query.source !== undefined;
    let edges;
    if (relation) {
      if (!schema.relations.has(owner) || !context.entity(query.source)) fail('NOT_FOUND');
      const list = index.header(query.source).relations;
      edges = new Map((Array.isArray(list) ? list : []).filter(edge => edge?.type === owner).map(edge => [edge.id, edge]));
    }
    const rows = ids.map(id => {
      if (relation) {
        if (!edges.has(id)) fail('NOT_FOUND');
        return edges.get(id);
      }
      if (context.entity(id)?.category !== owner) fail('NOT_FOUND');
      return index.header(id);
    });
    const types = new Map(), items = [], catalog = { get: index.header, unmounted: index.unmounted };
    const fields = query.keys ? [...new Set(query.keys)].map(key => entry.fields.get(key)).filter(Boolean) : [...entry.fields.values()];
    // A configured relation column is editable only for zero or one
    // outgoing edge of that type. Never choose among multiple matches.
    let links;
    if (!relation && query.link && schema.relations.has(query.link)) {
      links = { target: schema.relations.get(query.link).target, rows: Object.create(null) };
      for (const row of rows) {
        const matches = (row.relations ?? []).filter(edge => edge.type === query.link);
        links.rows[row.id] = matches.length > 1 ? { locked: true } : { target: matches[0]?.target };
      }
      if (bytes(links) > maxBytes) fail('INVALID_QUERY');
    }
    const indexOfField = query.seek ? fields.findIndex(item => item.def.key === query.seek) : 0;
    const start = resume.state?.after ?? Math.floor(Math.max(0, indexOfField) / 50) * 50;
    let after = start, size = links ? bytes(links) : 0;
    const budgets = rows.map(() => readBudget());
    const blank = relation ? { type: owner } : { category: owner };
    const defaults = readBudget();
    const options = { editor: true, catalog, relation };
    while (after < fields.length && items.length < 50) {
      const descriptor = fields[after], field = descriptor.def;
      const source = index.header(descriptor.origin);
      const pending = new Map();
      const cost = collectTypes(descriptor, index, types, pending);
      const item = { ref: { project, id: source.id }, origin: typeof source.name === 'string' ? source.name : source.id,
        file: pathFor(source), field, values: Object.create(null) };
      // Resolve the absence of an override once, including nested member
      // defaults. The grid needs this result even if every row overrides it.
      let fallback;
      if (field.default !== undefined && (query.compact || rows.length > 1)) {
        const resolved = resolve(blank, [field.key], schema, options, defaults);
        fallback = query.compact ? compact(resolved) : resolved;
        if (resolved.state === 'valid') {
          if (!isDeepStrictEqual(fallback.value, field.default)) item.resolvedDefault = fallback.value;
          // Keep large inherited values in the definition or resolvedDefault.
          // Explicit overrides and their original review data stay per row.
          if (!query.compact && bytes(resolved) > 512) {
            fallback = { state: 'valid', explicit: false, origin: resolved.origin, shared: true };
          }
        }
      }
      for (const [i, row] of rows.entries()) {
        if (fallback && !Object.hasOwn(row.attributes ?? {}, field.key)) {
          item.values[row.id] = fallback;
          continue;
        }
        const value = resolve(row, [field.key], schema, options, budgets[i]);
        item.values[row.id] = query.compact ? compact(value) : value;
      }
      size += cost + bytes(item);
      if (size > maxBytes || pending.size + types.size > 100) {
        if (!items.length) fail('INVALID_QUERY');
        break;
      }
      for (const [id, type] of pending) types.set(id, type);
      items.push(item);
      after++;
    }
    const next = after < fields.length ? resume.next({ after }) : null;
    const definition = index.header(owner);
    return { revision, items, ...(links && { links }), types: Object.fromEntries(types), start, next, complete: !next, total: fields.length,
      name: typeof definition.name === 'string' ? definition.name : owner,
      target: definition.kind === 'relation' ? entry.target : undefined };
  });
}

function faces(index, scope, { ids, targets }) {
  return readScope(index, scope, context => {
    const { grant, revision, project, db } = context;
    if (!canReadDefinitions(grant, scope)) fail('ACCESS_DENIED');
    const inherited = db.prepare(`SELECT d.header->>'shape' AS shape FROM ancestry a
      JOIN documents d ON d.id=a.ancestor WHERE a.project=? AND a.category=? AND a.depth>0
      AND d.header->>'shape' IN ('circle','square','diamond','hexagon') ORDER BY a.depth LIMIT 1`);
    const defaults = db.prepare(`SELECT substr(d.header->>'renderer',1,80) AS renderer,
      substr(d.header->>'children',1,80) AS children, substr(d.header->>'zoomDetail',1,80) AS zoomDetail,
      substr(d.header->>'symbol',1,80) AS symbol, d.header->'asset' AS asset,
      CASE WHEN json_type(d.header,'$.presentation')='object' AND length(d.header->'presentation')<=16384
        THEN d.header->'presentation' END AS presentation
      FROM ancestry a JOIN documents d ON d.id=a.ancestor WHERE a.project=? AND a.category=? ORDER BY a.depth`);
    const allowed = targets && db.prepare(`SELECT 1 FROM ancestry WHERE project=? AND category=?
      AND ancestor IN (SELECT value FROM json_each(?)) LIMIT 1`);
    const selected = JSON.stringify(targets);
    const categories = new Map();
    const items = [];
    for (const id of ids) {
      const doc = index.header(id);
      if (!doc || !['entity','category'].includes(doc.kind)) continue;
      const category = doc.kind === 'entity' ? doc.category : id;
      if (allowed && (doc.kind !== 'entity' || !allowed.get(project, category, selected))) continue;
      if (!categories.has(category)) {
        const { name, shape, parent, color } = index.header(category);
        const parentShape = parent ? inherited.get(project, category)?.shape ?? 'circle' : undefined;
        const ownShape = ['circle','square','diamond','hexagon'].includes(shape) ? shape : undefined;
        // Each appearance property inherits independently. Keep unknown keys
        // so an unavailable renderer can be explained and reset in the UI.
        const hints = {};
        for (const row of defaults.iterate(project, category)) {
          for (const [key, value] of Object.entries(row)) if (value) hints[key] ??= value;
          if (hints.renderer && hints.children && hints.zoomDetail && hints.symbol && hints.asset && hints.presentation) break;
        }
        if (hints.presentation) hints.presentation = JSON.parse(hints.presentation);
        if (hints.asset) hints.asset = JSON.parse(hints.asset);
        categories.set(category, {
          ...hints, role: categoryRole(index, category),
          category, categoryName: typeof name === 'string' ? name.slice(0,256) : category,
          ownShape, parentShape, shape: ownShape ?? parentShape ?? 'circle',
          color: typeof color === 'string' && /^#[\da-f]{6}$/i.test(color) ? color : undefined
        });
      }
      const { symbol, asset, ...face } = categories.get(category);
      const own = doc.art !== undefined || doc.symbol !== undefined || doc.asset !== undefined;
      items.push({ ref: { project, id }, ...face,
        art: typeof doc.art === 'number' || (typeof doc.art === 'string' && /^\d{1,2}$/.test(doc.art)) ? Number(doc.art) : undefined,
        asset: doc.asset ?? (own ? undefined : asset),
        mark: typeof doc.mark === 'string' ? doc.mark.slice(0,80) : undefined,
        symbol: typeof doc.symbol === 'string' ? doc.symbol.slice(0,80) : own ? undefined : symbol });
    }
    return { revision, items, next: null, complete: true, total: items.length };
  });
}
module.exports = { editFields, faces };
