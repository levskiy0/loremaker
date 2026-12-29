const { isSafeKey } = require('./document.cjs');
const { compareDecimal, isDecimal, isId, isMap, readBudget, resolve, validDefault, validateEntity } = require('./value.cjs');

const primitives = new Set(['text', 'markdown', 'integer', 'number', 'decimal', 'boolean', 'url',
  'date', 'datetime', 'image', 'file', 'enum', 'reference', 'list', 'map', 'composite']);

function fail(code, path) {
  const error = new Error(`${code}: ${path}`);
  error.code = code;
  throw error;
}

function list(value, path) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail('INVALID_LIST', path);
  return value;
}

// Compile dependencies first. Keep deep category chains off the JS call stack.
function graph(docs, kind, dependencies, compile) {
  const result = new Map();
  const pending = new Map();
  const label = kind === 'field' ? 'BUNDLE' : kind.toUpperCase();
  function enter(id) {
    const doc = docs.get(id);
    if (doc?.kind !== kind) fail('UNKNOWN_' + label, [...pending.keys(), id].join(' -> '));
    if (pending.has(id)) fail(label + '_CYCLE', [...pending.keys(), id].join(' -> '));
    const frame = { doc, edges: dependencies(doc)[Symbol.iterator]() };
    pending.set(id, frame);
    return frame;
  }
  for (const doc of docs.values()) {
    if (doc.kind !== kind || result.has(doc.id)) continue;
    const stack = [enter(doc.id)];
    while (stack.length) {
      const frame = stack.at(-1);
      const { value, done } = frame.edges.next();
      if (!done) {
        if (!result.has(value)) stack.push(enter(value));
      } else {
        result.set(frame.doc.id, compile(frame.doc, result));
        pending.delete(frame.doc.id);
        stack.pop();
      }
    }
  }
  return result;
}

function typeName(def) {
  return def.type ?? (def.kind === 'type' ? (def.options ? 'enum' : 'composite') : undefined);
}

function itemOf(def) {
  const item = def.type === 'list' ? def.items : def.values;
  return typeof item === 'string' ? { type: item } : item;
}

function* typeDependencies(def, depth = 0) {
  if (!isMap(def) || depth > 16) fail('INVALID_TYPE', def?.id);
  const type = typeName(def);
  if (type === 'list' || type === 'map') yield* typeDependencies(itemOf(def), depth + 1);
  else if (type === 'composite') {
    for (const field of list(def.attributes, def.id)) yield* typeDependencies(field, depth + 1);
  } else if (!primitives.has(type)) yield type;
}

function constraints(def, type, path) {
  const { required, unique, precision, unit, min, max } = def;
  if ((required !== undefined && typeof required !== 'boolean') ||
      (unique !== undefined && typeof unique !== 'boolean') ||
      (unit !== undefined && typeof unit !== 'string') ||
      (def.open !== undefined && (typeof def.open !== 'boolean' || !['enum', 'reference'].includes(type)))) fail('INVALID_FIELD', path);
  if (precision !== undefined && (type !== 'decimal' || !Number.isSafeInteger(precision) || precision < 0)) {
    fail('INVALID_PRECISION', path);
  }
  if (min === undefined && max === undefined) return;
  for (const bound of [min, max]) {
    if (bound === undefined) continue;
    if (type === 'decimal' ? !isDecimal(bound) && !Number.isSafeInteger(bound)
      : type === 'integer' ? !Number.isSafeInteger(bound)
      : type !== 'number' || !Number.isFinite(bound)) fail('INVALID_BOUND', path);
  }
  if (min !== undefined && max !== undefined &&
      (type === 'decimal' ? compareDecimal(min, max) > 0 : min > max)) fail('INVALID_BOUND', path);
}

function add(fields, field) {
  const previous = fields.get(field.def.key);
  if (previous) fail('FIELD_COLLISION', previous.path + ' and ' + field.path);
  fields.set(field.def.key, field);
}

function compileSchema(definitions) {
  const docs = new Map();
  const defaults = readBudget();
  let projectId;
  for (const doc of definitions) {
    if (!isId(doc.id)) fail('INVALID_ID', doc.id);
    if (docs.has(doc.id)) fail('DUPLICATE_ID', doc.id);
    docs.set(doc.id, doc);
    if (doc.kind === 'project') projectId = doc.id;
  }

  function targets(value, path, kinds = []) {
    if (value === undefined) return;
    const ids = Array.isArray(value) ? value : [value];
    for (const id of ids) {
      if (!kinds.includes(id) && docs.get(id)?.kind !== 'category') fail('UNKNOWN_CATEGORY', path + '.' + id);
    }
    return ids;
  }

  function descriptor(def, path, types, depth = 0) {
    if (!isMap(def) || depth > 16) fail('INVALID_TYPE', path);
    const name = typeName(def);
    if (name !== 'composite' && def.attributes !== undefined) fail('INVALID_FIELD', path);
    const named = types.get(name);
    if (!named && !primitives.has(name)) fail('UNKNOWN_TYPE', path + '.' + name);
    const field = named ? { ...named, def, path } : { def, type: name, path };
    constraints(def, field.type, path);
    if (def.open !== undefined) field.open = def.open;
    if (name === 'enum') {
      const keys = new Set();
      for (const option of list(def.options, path)) {
        const key = typeof option === 'string' ? option : option?.key;
        if (typeof key !== 'string' || !key.length || keys.has(key)) fail('INVALID_ENUM', path);
        keys.add(key);
      }
      if (!keys.size) fail('INVALID_ENUM', path);
      field.keys = keys;
    } else if (name === 'reference') {
      field.targets = targets(def.target, path, ['entity', 'project']) ?? ['entity'];
    } else if (name === 'list' || name === 'map') {
      field.item = descriptor(itemOf(def), path + '[]', types, depth + 1);
    } else if (name === 'composite') {
      field.members = members(def.attributes, path, types, depth + 1);
    }
    if (Object.hasOwn(def, 'default') && !validDefault(field, defaults)) fail('INVALID_DEFAULT', path);
    return field;
  }

  function members(attributes, path, types, depth = 0) {
    const fields = new Map();
    for (const [index, def] of list(attributes, path).entries()) {
      if (!isMap(def) || !isSafeKey(def.key) || !def.key || def.key.includes('.') ||
          typeof def.name !== 'string' || !def.name) fail('INVALID_FIELD', path);
      add(fields, descriptor(def, `${path}.attributes[${index}].${def.key}`, types, depth));
    }
    return fields;
  }

  const types = graph(docs, 'type', doc => typeDependencies(doc), (doc, compiled) => {
    if (primitives.has(doc.id) || !['enum', 'composite'].includes(typeName(doc))) fail('INVALID_TYPE', doc.id);
    return descriptor(doc, doc.id, compiled);
  });

  function attach(doc, bundles, fields = new Map()) {
    for (const [index, id] of list(doc.bundles, doc.id).entries()) {
      if (!bundles.has(id)) fail('UNKNOWN_BUNDLE', doc.id + '.' + id);
      for (const f of bundles.get(id).values()) {
        add(fields, { ...f, origin: doc.id, path: `${doc.id}.bundles[${index}].${f.path}` });
      }
    }
    let attributes = doc.attributes;
    if (doc.kind === 'field' && doc.key !== undefined) {
      const { lore, kind, id, body, bundles, ...single } = doc;
      attributes = [single];
    }
    for (const f of members(attributes, doc.id, types).values()) add(fields, { ...f, origin: doc.id });
    return fields;
  }

  const bundles = graph(docs, 'field', doc => list(doc.bundles, doc.id), attach);
  const categories = graph(docs, 'category', doc => doc.parent === undefined ? [] : [doc.parent],
    (doc, compiled) => {
      const parent = compiled.get(doc.parent);
      const fields = attach(doc, bundles, new Map(parent?.fields));
      const allowed = targets(doc.allowedChildren, doc.id) ?? parent?.allowed;
      const category = { id: doc.id, fields, parent, allowed, children: [] };
      parent?.children.push(category);
      return category;
    });
  const relations = new Map();
  for (const doc of docs.values()) {
    if (doc.kind !== 'relation') continue;
    if (doc.acyclic !== undefined && typeof doc.acyclic !== 'boolean') fail('INVALID_RELATION', doc.id);
    relations.set(doc.id, {
      fields: attach(doc, bundles), acyclic: doc.acyclic,
      source: targets(doc.source, doc.id, ['entity', 'project']),
      target: targets(doc.target, doc.id, ['entity', 'project'])
    });
  }

  const schema = {
    projectId, categories, relations,
    fields(category) {
      const entry = categories.get(typeof category === 'string' ? category : category.id);
      if (!entry) fail('UNKNOWN_CATEGORY', category);
      return Array.from(entry.fields.values(), f => f.def);
    },
    resolve(entity, path, options) { return resolve(entity, path, schema, options); },
    validate(entity, catalog, options) { return validateEntity(entity, schema, catalog, options); }
  };
  return schema;
}

module.exports = { compileSchema };
