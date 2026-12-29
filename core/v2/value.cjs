const { isDeepStrictEqual } = require('node:util');
const { z } = require('zod');

const date = z.iso.date();
const datetime = z.iso.datetime({ offset: true });
const isMap = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = v => typeof v === 'string' && /^[a-z0-9][a-z0-9_-]*$/.test(v);
const isDecimal = v => typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v);
const isRef = v => isMap(v) && isId(v.project) && isId(v.id) && Object.keys(v).length === 2;
const absent = Symbol('absent');
const own = (obj, key) => Object.hasOwn(obj, key) ? obj[key] : absent;

// Compare signed digits at their original precision, even outside the safe integer range.
function compareDecimal(a, b) {
  function parts(value) {
    const [whole, fraction = ''] = String(value).replace(/^-?0*/, '').split('.');
    const sign = !whole && !/[1-9]/.test(fraction) ? 0 : String(value).startsWith('-') ? -1 : 1;
    return { sign, whole, fraction: fraction.replace(/0+$/, '') };
  }
  const x = parts(a), y = parts(b);
  if (x.sign !== y.sign) return x.sign - y.sign;
  if (x.whole.length !== y.whole.length) return x.sign * (x.whole.length - y.whole.length);
  const left = x.whole + '.' + x.fraction;
  const right = y.whole + '.' + y.fraction;
  return left === right ? 0 : x.sign * (left < right ? -1 : 1);
}

function accepts(doc, targets, schema) {
  if (doc.kind !== 'entity' && doc.kind !== 'project') return false;
  if (!targets || targets.includes(doc.kind)) return true;
  if (doc.kind !== 'entity') return false;
  for (let id = doc.category; id; id = schema.categories.get(id)?.parent?.id) {
    if (targets.includes(id)) return true;
  }
  return false;
}

function lookup(ref, schema, catalog) {
  const local = schema.projectId ?? catalog.projectId;
  if (ref.project !== local) return catalog.getRef?.(ref);
  return catalog.get(ref.id);
}

function targetError(ref, targets, ctx) {
  if (!isRef(ref)) return 'INVALID_REFERENCE';
  if (targets?.length && targets.every(t => t === 'project') && ref.project !== ref.id) return 'TARGET_TYPE';
  if (!ctx.catalog) return;
  const target = lookup(ref, ctx.schema, ctx.catalog);
  if (!target || target.kind === 'proposal') {
    const local = ctx.schema.projectId ?? ctx.catalog.projectId;
    if (local && ref.project !== local && ctx.catalog.unmounted?.(ref.project)) return 'UNRESOLVED_REFERENCE';
    return 'TARGET_MISSING';
  }
  if (target.id !== ref.id || (target.kind === 'project' && target.id !== ref.project) ||
      !accepts(target, targets, ctx.schema)) return 'TARGET_TYPE';
}

// An open list takes the person's own words beside what it offers.
const ownWords = (field, value) => field.open === true && typeof value === 'string' && value.trim() !== '';

function matches(field, value) {
  const { min, max, precision } = field.def;
  if (ownWords(field, value)) return true;
  switch (field.type) {
    case 'text': case 'markdown': return typeof value === 'string';
    case 'boolean': return typeof value === 'boolean';
    case 'date': return date.safeParse(value).success;
    case 'datetime': return datetime.safeParse(value).success;
    case 'url': return typeof value === 'string' && URL.canParse(value);
    case 'integer': case 'number':
      return (field.type === 'integer' ? Number.isSafeInteger(value) : Number.isFinite(value)) &&
        (min === undefined || value >= min) && (max === undefined || value <= max);
    case 'decimal':
      return isDecimal(value) && (precision === undefined || (value.split('.')[1]?.length ?? 0) <= precision) &&
        (min === undefined || compareDecimal(value, min) >= 0) &&
        (max === undefined || compareDecimal(value, max) <= 0);
    case 'enum': return field.keys.has(value);
    case 'map': case 'composite': return isMap(value);
    case 'list': return Array.isArray(value);
    case 'reference': return isRef(value);
    // A picture or a file is named by its collection. The bytes stay beside it.
    case 'image': case 'file': return isMap(value) && Object.keys(value).length === 2 && isId(value.collection) && isId(value.id);
  }
}

function encodePath(segments) {
  return segments.map(key => key.replace(/[.\\]/g, '\\$&')).join('.');
}

function splitPath(path) {
  if (Array.isArray(path)) return path.map(String);
  const segments = [''];
  for (let i = 0; i < path.length; i++) {
    if (path[i] === '.') segments.push('');
    else {
      if (path[i] === '\\' && (path[i + 1] === '.' || path[i + 1] === '\\')) i++;
      segments[segments.length - 1] += path[i];
    }
  }
  return segments;
}

function childField(field, key) {
  if (field.type === 'list' && !/^(0|[1-9]\d*)$/.test(key)) return;
  return field.members?.get(key) ?? field.item;
}

function issue(ctx, code, path) {
  const item = { code, path: Array.isArray(path) ? encodePath(path) : path };
  if (ctx.source) item.source = ctx.source;
  ctx.issues.push(item);
}

// Share one counter across all roots of a read, including repeated named defaults.
function readBudget() {
  return { remaining: 128 * 1024 };
}

class ValueLimit extends Error {
  constructor(path) {
    super('VALUE_LIMIT: ' + encodePath(path));
    this.code = 'VALUE_LIMIT';
    this.path = path;
  }
}

// One typed read for definition defaults, validation and user-facing resolution.
// Descend into an optional composite only if an explicit value or default exists.
function read(field, raw, ctx, path, depth, explicit, segments = []) {
  if (--ctx.budget.remaining < 0) throw new ValueLimit(path);
  const present = raw !== absent;
  const result = { explicit: explicit && present, origin: ctx.origin };
  const value = present ? raw : own(field.def, 'default');
  if (value === absent) {
    if (field.def.required) issue(ctx, 'MISSING_REQUIRED', path);
    return { ...result, state: field.def.required ? 'missing_required' : 'unset' };
  }

  function invalid(code) {
    if (code) issue(ctx, code, path);
    if (ctx.editor === true && result.explicit) result.raw = raw;
    return { ...result, state: 'needs_review' };
  }
  if (depth > 16) return invalid('DEPTH');
  if (!matches(field, value)) return invalid('NEEDS_REVIEW');
  if (field.type === 'reference' && isMap(value)) {
    if (result.explicit) ctx.onReference?.(value);
    const error = targetError(value, field.targets, ctx);
    // Only the editor may display an unresolved, structurally valid Ref.
    // It is not a validated value for filters, defaults or computations.
    if (error === 'UNRESOLVED_REFERENCE' && ctx.editor && depth === 0) {
      return { ...result, state: 'unresolved', value };
    }
    if (error) return invalid(error);
  }
  if (segments.length) {
    const [key, ...rest] = segments;
    const child = childField(field, key);
    if (!child || (!field.members && !Object.hasOwn(value, key))) {
      return { ...result, explicit: false, state: 'unset' };
    }
    return read(child, own(value, key), ctx, [...path, key], depth + 1, result.explicit, rest);
  }
  const count = ctx.issues.length;
  let resolved = value;
  if (field.members) {
    resolved = attributes(field.members, value, ctx, path, depth + 1, result.explicit);
  } else if (field.item) {
    const entries = Object.keys(value).map(key => {
      const item = read(field.item, value[key], ctx, [...path, key], depth + 1, result.explicit);
      return [key, item.value];
    });
    resolved = Array.isArray(value) ? entries.map(([, item]) => item) : Object.fromEntries(entries);
  }
  if (ctx.issues.length > count) return invalid();
  // Only category fields carry a defining origin. Relation attributes have
  // a separate scope, even when their escaped paths happen to coincide.
  if (ctx.origin && ctx.onValue) ctx.onValue(field, encodePath(path), resolved, ctx.origin, result.explicit);
  return { ...result, state: 'valid', value: resolved };
}

function attributes(fields, values = {}, ctx, prefix, depth = 0, explicit = true) {
  if (!isMap(values)) {
    issue(ctx, 'INVALID_ATTRIBUTES', prefix.length ? prefix : 'attributes');
    return;
  }
  const entries = [];
  for (const key of Object.keys(values)) {
    if (!fields.has(key)) issue(ctx, 'UNKNOWN_FIELD', [...prefix, key]);
  }
  for (const [key, field] of fields) {
    const path = [...prefix, key];
    const scope = ctx.entity && !prefix.length ? { ...ctx, origin: field.origin } : ctx;
    const result = read(field, own(values, key), scope, path, depth, explicit);
    if (result.state !== 'valid') continue;
    entries.push([key, result.value]);
    if (field.def.unique && scope.entity && scope.origin && duplicate(scope, field, path, result.value)) {
      issue(ctx, 'NOT_UNIQUE', path);
    }
  }
  return Object.fromEntries(entries);
}

function validDefault(field, budget) {
  return read(field, absent, { issues: [], budget }, [field.path], 0, false).state === 'valid';
}

function resolve(entity, path, schema, { editor = false, catalog, relation = false } = {}, budget) {
  const [key, ...rest] = splitPath(path);
  const owner = relation ? schema.relations.get(entity.type) : schema.categories.get(entity.category);
  const field = owner?.fields.get(key);
  if (!field) return { state: 'unset', explicit: false, origin: undefined };
  const ctx = { schema, catalog, editor, issues: [], origin: field.origin, budget: budget ?? readBudget() };
  const raw = own(entity.attributes ?? {}, key);
  try {
    return read(field, raw, ctx, [key], 0, true, rest);
  } catch (error) {
    if (!(error instanceof ValueLimit) || budget) throw error;
    return { state: 'needs_review', explicit: raw !== absent, origin: field.origin };
  }
}

function* branchUsages(category, catalog) {
  const stack = [category];
  while (stack.length) {
    const current = stack.pop();
    yield* catalog.usages(current.id);
    for (const child of current.children) stack.push(child);
  }
}

function duplicate({ schema, catalog, entity, origin, budget }, field, path, value) {
  // These candidates are local category members, independent of qualified reference resolution.
  const local = schema.projectId ?? catalog.projectId;
  const refs = catalog.uniqueCandidates?.(origin, encodePath(path), value, field.type) ??
    branchUsages(schema.categories.get(origin), catalog);
  for (const ref of refs) {
    if (ref.id === entity.id || (local && ref.project !== local)) continue;
    const doc = catalog.get(ref.id);
    if (doc?.kind !== 'entity' || !accepts(doc, [origin], schema)) continue;
    const other = resolve(doc, path, schema, {}, budget);
    if (other.state !== 'valid') continue;
    if (field.type === 'decimal' ? compareDecimal(value, other.value) === 0 : isDeepStrictEqual(value, other.value)) {
      return true;
    }
  }
  return false;
}

function containment(entity, category, ctx) {
  const { schema, catalog } = ctx;
  const seen = new Set([entity.id]);
  let id = entity.parent;
  while (id !== undefined) {
    if (seen.has(id)) return issue(ctx, 'PARENT_CYCLE', 'parent');
    if (!isId(id)) return issue(ctx, 'PARENT_TYPE', 'parent');
    const parent = catalog.get(id);
    if (!parent) return issue(ctx, 'PARENT_MISSING', 'parent');
    const owner = schema.categories.get(parent.category);
    if (parent.kind !== 'entity' || !owner) return issue(ctx, 'PARENT_TYPE', 'parent');
    if (id === entity.parent && !accepts(entity, owner.allowed, schema)) issue(ctx, 'CHILD_CATEGORY', 'parent');
    seen.add(id);
    id = parent.parent;
  }
  if (category.allowed) {
    for (const child of catalog.children(entity.id)) {
      if (!accepts(child, category.allowed, schema)) issue(ctx, 'CHILD_CATEGORY', 'children.' + child.id);
    }
  }
}

function closesCycle(entity, edge, ctx) {
  const local = ctx.schema.projectId ?? ctx.catalog.projectId;
  const stack = [{ ref: edge.target }];
  // Only an active ancestor closes a cycle. Two branches may share a finished descendant.
  const active = new Set();
  const finished = new Set();
  while (stack.length) {
    const { ref, exit } = stack.pop();
    if (exit) {
      active.delete(exit);
      finished.add(exit);
      continue;
    }
    if (ref.id === entity.id && ref.project === local) return true;
    const key = ref.project + '/' + ref.id;
    if (active.has(key)) return true;
    if (finished.has(key)) continue;
    active.add(key);
    stack.push({ exit: key });
    const target = lookup(ref, ctx.schema, ctx.catalog);
    if (!Array.isArray(target?.relations)) continue;
    for (const next of target.relations) {
      if (next?.type === edge.type && isRef(next.target)) stack.push({ ref: next.target });
    }
  }
  return false;
}

function relations(entity, ctx) {
  if (entity.relations === undefined) return;
  if (!Array.isArray(entity.relations)) return issue(ctx, 'INVALID_RELATIONS', 'relations');
  const seen = new Set();
  for (const [index, edge] of entity.relations.entries()) {
    const prefix = 'relations.' + index + '.';
    if (!isMap(edge) || !isId(edge.id)) {
      issue(ctx, 'INVALID_EDGE', prefix + 'id');
      continue;
    }
    if (seen.has(edge.id)) issue(ctx, 'DUPLICATE_EDGE', prefix + 'id');
    seen.add(edge.id);
    const def = ctx.schema.relations.get(edge.type);
    if (!def) {
      issue(ctx, 'UNKNOWN_RELATION', prefix + 'type');
      continue;
    }
    if (!Number.isInteger(edge.weight) || edge.weight < 1 || edge.weight > 5) issue(ctx, 'WEIGHT', prefix + 'weight');
    if (!accepts(entity, def.source, ctx.schema)) issue(ctx, 'RELATION_SOURCE', prefix + 'type');
    const error = targetError(edge.target, def.target, ctx);
    if (error) issue(ctx, error, prefix + 'target');
    else if (def.acyclic && closesCycle(entity, edge, ctx)) issue(ctx, 'RELATION_CYCLE', prefix + 'target');
    attributes(def.fields, edge.attributes, ctx, ['relations', String(index), 'attributes']);
  }
}

function validateEntity(entity, schema, catalog, { withSource = false, onValue, onReference } = {}) {
  const category = schema.categories.get(entity.category);
  if (!category) return [{ code: 'UNKNOWN_CATEGORY', path: 'category' }];
  const ctx = { schema, entity, catalog, onValue, onReference, issues: [], budget: readBudget() };
  containment(entity, category, ctx);
  if (entity.order !== undefined && !Number.isFinite(entity.order)) issue(ctx, 'INVALID_ORDER', 'order');
  try {
    // A user-defined field can have the same path as an outgoing edge.
    if (withSource) ctx.source = 'attributes';
    attributes(category.fields, entity.attributes, ctx, []);
    if (withSource) ctx.source = 'relations';
    relations(entity, ctx);
  } catch (error) {
    if (!(error instanceof ValueLimit)) throw error;
    issue(ctx, error.code, error.path);
  }
  return ctx.issues;
}

module.exports = {
  validateEntity, resolve, validDefault, readBudget, compareDecimal, isDecimal, isMap, isId, splitPath, childField, targetError
};
