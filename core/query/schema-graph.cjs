// Definition-only adjacency. No entity is read, created or counted here.
const { z } = require('zod');
const { isId, isMap } = require('../v2/value.cjs');
const { compileSchema } = require('../v2/schema.cjs');
const { readScope, continuation, fail } = require('./access.cjs');
const { canReadDefinitions } = require('./definitions.cjs');

const schemaGraphFields = {
  id: z.string().refine(isId).optional(), depth: z.int().min(1).max(3).optional(),
  cursor: z.string().max(128).nullable().optional()
};
const kinds = new Set(['category', 'type', 'field', 'relation']);
const list = value => Array.isArray(value) ? value : value === undefined ? [] : [value];
const size = value => Buffer.byteLength(JSON.stringify(value));
const maxBytes = 256 * 1024, maxFields = 50;

// One edge per declaration and key, so a type used by two fields has two.
function declarations(doc, docs) {
  const edges = [];
  function edge(family, target, key, name) {
    if (!docs.has(target)) return;
    edges.push({ id: [doc.id, family, key ?? '', target].join(':'), family, source: doc.id, target,
      ...(key && { key }), ...(name && { name }) });
  }
  function value(def, key, name) {
    if (typeof def === 'string') def = { type: def };
    if (!isMap(def)) return;
    if (def.type !== undefined && docs.get(def.type)?.kind === 'type') edge('field', def.type, key, name);
    else if (def.type === 'reference') for (const target of list(def.target)) edge('reference', target, key, name);
    else if (def.type === 'list') value(def.items, key + '[]', name);
    else if (def.type === 'map') value(def.values, key + '[]', name);
    else members(def.attributes, key);
  }
  function members(attributes, prefix) {
    for (const def of attributes ?? []) value(def, prefix ? prefix + '.' + def.key : def.key, def.name);
  }
  if (doc.kind === 'category') {
    edge('inherits', doc.parent);
    for (const target of list(doc.allowedChildren)) edge('children', target);
  }
  if (doc.kind === 'relation') {
    for (const side of ['source', 'target']) for (const target of list(doc[side])) edge(side, target);
  }
  for (const target of list(doc.bundles)) edge('bundle', target);
  if (doc.kind === 'type') value(doc, '', doc.name);
  else if (doc.kind === 'field' && doc.key !== undefined) value(doc, doc.key, doc.name);
  else members(doc.attributes);
  return edges;
}

function describe(doc, schema, docs, ref) {
  const node = { ref: ref(doc.id), kind: doc.kind, name: typeof doc.name === 'string' ? doc.name : doc.id,
    ...(typeof doc.role === 'string' && { role: doc.role }) };
  const owner = doc.kind === 'category' ? schema.categories.get(doc.id)
    : doc.kind === 'relation' ? schema.relations.get(doc.id) : null;
  if (!owner) {
    // A composite type or a bundle lists the members it declares itself.
    const own = (Array.isArray(doc.attributes) ? doc.attributes : []).filter(def => isMap(def) && typeof def.key === 'string');
    if (own.length) {
      node.fieldCount = own.length;
      node.fields = own.slice(0, maxFields).map(def => ({
        key: def.key, name: def.name ?? def.key, type: def.type ?? 'text', definitionRef: ref(doc.id),
        ...(docs.get(def.type)?.kind === 'type' && { typeRef: ref(def.type) }), inherited: false
      }));
    }
    return node;
  }
  node.fieldCount = owner.fields.size;
  node.fields = Array.from(owner.fields).slice(0, maxFields).map(([key, field]) => ({
    key, name: field.def.name, type: field.type, definitionRef: ref(field.origin),
    ...(docs.get(field.def.type)?.kind === 'type' && { typeRef: ref(field.def.type) }),
    inherited: !!owner.parent?.fields.has(key)
  }));
  return node;
}

// Order the whole picture once, then cut it into windows. A focused graph
// discovers breadth first; without a focus every definition is listed.
function order(docs, focus, depth) {
  const edges = [];
  for (const doc of docs.values()) edges.push(...declarations(doc, docs));
  if (!focus) return [...docs.keys()].map(id => ({ node: id })).concat(edges.map(edge => ({ edge })));
  const adjacent = new Map([...docs.keys()].map(id => [id, []]));
  for (const edge of edges) {
    adjacent.get(edge.source).push(edge);
    if (edge.target !== edge.source) adjacent.get(edge.target).push(edge);
  }
  const steps = [], emitted = new Set(), level = new Map([[focus, 0]]), queue = [focus];
  for (let i = 0; i < queue.length; i++) {
    const at = level.get(queue[i]);
    for (const edge of adjacent.get(queue[i])) {
      const other = edge.source === queue[i] ? edge.target : edge.source;
      if (emitted.has(edge.id) || (at === depth && !level.has(other))) continue;
      emitted.add(edge.id);
      steps.push({ edge });
      if (!level.has(other)) {
        level.set(other, at + 1);
        queue.push(other);
      }
    }
  }
  return steps;
}

function schemaWindow(index, scope, { id: focus, depth = 2, cursor }) {
  return readScope(index, scope, context => {
    const { grant, project, revision } = context;
    if (!canReadDefinitions(grant, scope)) fail('ACCESS_DENIED');
    const definitions = Array.from(index.definitions());
    const schema = compileSchema(definitions);
    const docs = new Map(definitions.filter(doc => kinds.has(doc.kind)).map(doc => [doc.id, doc]));
    if (focus !== undefined && !docs.has(focus)) fail('NOT_FOUND');
    const resume = continuation(context, ['schemaWindow', focus, depth], cursor);
    const steps = order(docs, focus, depth);
    const ref = id => ({ project, id });
    const nodes = new Map();
    const edges = [];
    let bytes = 0, at = resume.state?.at ?? 0;
    function add(ids, edge) {
      const fresh = [...new Set(ids)].filter(id => !nodes.has(id))
        .map(id => [id, describe(docs.get(id), schema, docs, ref)]);
      const link = edge && { ...edge, source: ref(edge.source), target: ref(edge.target) };
      const cost = size([fresh, link ?? null]);
      if (edges.length || nodes.size > (focus ? 1 : 0)) {
        if (nodes.size + fresh.length > 200 || (link && edges.length === 400) || bytes + cost > maxBytes) return false;
      }
      bytes += cost;
      for (const [id, node] of fresh) nodes.set(id, node);
      if (link) edges.push(link);
      return true;
    }
    if (focus) add([focus]);
    for (; at < steps.length; at++) {
      const { node, edge } = steps[at];
      if (!add(edge ? [edge.source, edge.target] : [node], edge)) break;
    }
    const complete = at === steps.length;
    return { nodes: [...nodes.values()], edges, next: complete ? null : resume.next({ at }), complete,
      total: null, revision };
  }, cursor);
}

module.exports = { schemaGraphFields, schemaWindow };
