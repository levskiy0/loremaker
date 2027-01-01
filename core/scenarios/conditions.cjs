const { z } = require('zod');
const { compileSchema } = require('../v2/schema.cjs');
const { compareDecimal, isDecimal, isMap, isId, splitPath, childField } = require('../v2/value.cjs');

// S5 limits for saved expressions.
const maxDepth = 8, maxClauses = 64;
const date = z.iso.date();
const datetime = z.iso.datetime({ offset: true });
const comparisons = {
  eq: n => n === 0, gt: n => n > 0, gte: n => n >= 0, lt: n => n < 0, lte: n => n <= 0
};
const numeric = new Set(['integer', 'number', 'decimal']);
const textual = new Set(['text', 'markdown', 'enum', 'url']);
const orderable = type => numeric.has(type) || type === 'date' || type === 'datetime';
const family = type => numeric.has(type) ? 'number' : textual.has(type) ? 'text' : type;
const isRef = v => isMap(v) && isId(v.project) && isId(v.id) && Object.keys(v).length === 2;

function matches(type, value, decl) {
  switch (type) {
    case 'integer': return Number.isSafeInteger(value);
    case 'number': return Number.isFinite(value);
    case 'decimal': return isDecimal(value) || Number.isSafeInteger(value);
    case 'boolean': return typeof value === 'boolean';
    case 'date': return date.safeParse(value).success;
    case 'datetime': return datetime.safeParse(value).success;
    case 'reference': return isRef(value);
    case 'enum': return typeof value === 'string' &&
      (!decl?.options || decl.open || decl.options.some(o => (o?.key ?? o) === value));
    default: return textual.has(type) && typeof value === 'string';
  }
}

function infer(value) {
  return typeof value === 'boolean' ? 'boolean' : typeof value === 'string' ? 'text'
    : Number.isSafeInteger(value) ? 'integer' : Number.isFinite(value) ? 'number'
    : isRef(value) ? 'reference' : undefined;
}

// Attach a declared type and unit to a raw value. Undefined means unusable.
function typed(decl, raw) {
  let value = raw, unit = decl.unit;
  if (isMap(raw) && Object.keys(raw).length === 2) {
    if (typeof raw.currency === 'string' && raw.amount !== undefined) {
      return isDecimal(raw.amount) && (!unit || unit === raw.currency)
        ? { value: raw.amount, type: 'decimal', unit: raw.currency } : undefined;
    }
    if (typeof raw.unit === 'string' && raw.value !== undefined) ({ value, unit } = raw);
  }
  // Own words in a list of records compare as words.
  const type = decl.type === 'reference' && decl.open && typeof value === 'string' ? 'text' : decl.type ?? infer(value);
  if (value === undefined || value === null || !matches(type, value, decl)) return;
  return { value, type, unit };
}

const accepts = (decl, value) => !!typed(decl, value) &&
  (!decl.unit || typed(decl, value).unit === decl.unit);

function compare(op, a, b) {
  if (!a || !b || family(a.type) !== family(b.type) || (op !== 'eq' && !orderable(a.type))) return 'unknown';
  if (!a.anyUnit && !b.anyUnit && (a.unit ?? '') !== (b.unit ?? '')) return 'unknown';
  let order;
  if (numeric.has(a.type)) {
    const x = String(a.value), y = String(b.value);
    if (!isDecimal(x) || !isDecimal(y)) return 'unknown';
    order = compareDecimal(x, y);
  } else if (a.type === 'datetime') order = Date.parse(a.value) - Date.parse(b.value);
  else if (a.type === 'date') order = a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
  else if (a.type === 'reference') order = a.value.project === b.value.project && a.value.id === b.value.id ? 0 : 1;
  else order = a.value === b.value ? 0 : 1;
  return String(comparisons[op](order));
}

// Resolve one operand against a context. `reasons` collects what was missing.
function operand(source, context, reasons) {
  if (!isMap(source)) return;
  let result, reason;
  if (Object.hasOwn(source, 'input')) {
    result = context.input(source.input);
    reason = { input: source.input };
  } else if (Object.hasOwn(source, 'field')) {
    result = context.field(source.field.ref, source.field.path);
    reason = { field: source.field };
  } else if (Object.hasOwn(source, 'completed')) {
    const value = context.completed(source.completed);
    if (value !== undefined) result = { value, type: 'boolean' };
    reason = { completed: source.completed };
  } else if (Object.hasOwn(source, 'rank')) {
    const value = context.rank(source.rank.tree, source.rank.node);
    if (value !== undefined) result = { value, type: 'integer' };
    reason = { rank: source.rank };
  } else {
    result = typed(source, source.value);
    if (result && source.anyUnit) result.anyUnit = true;
    reason = { literal: source.value };
  }
  if (!result) reasons?.push(reason);
  return result;
}

// Three-valued. A branch is taken only for `true` or `false`, never for `unknown`.
function evaluate(expr, context, reasons, depth = 1) {
  if (!isMap(expr) || depth > maxDepth) return 'unknown';
  if (expr.op === 'all' || expr.op === 'any') {
    if (!Array.isArray(expr.of) || !expr.of.length || expr.of.length > maxClauses) return 'unknown';
    const decisive = expr.op === 'all' ? 'false' : 'true';
    let unknown = false;
    for (const clause of expr.of) {
      const result = evaluate(clause, context, reasons, depth + 1);
      if (result === decisive) return decisive;
      if (result === 'unknown') unknown = true;
    }
    return unknown ? 'unknown' : String(expr.op === 'all');
  }
  if (!Object.hasOwn(comparisons, expr.op)) return 'unknown';
  return compare(expr.op, operand(expr.left, context, reasons), operand(expr.right, context, reasons));
}

// The type an operand is known to have before any run. Undefined if only data can tell.
function staticType(source, declarations) {
  if (Object.hasOwn(source, 'input')) return declarations.get(source.input)?.type;
  if (Object.hasOwn(source, 'field')) return;
  if (Object.hasOwn(source, 'completed')) return 'boolean';
  if (Object.hasOwn(source, 'rank')) return 'integer';
  return source.type ?? infer(source.value);
}

function validOperand(source) {
  if (!isMap(source)) return false;
  const kinds = ['input', 'value', 'field', 'completed', 'rank'].filter(k => Object.hasOwn(source, k));
  if (kinds.length !== 1) return false;
  switch (kinds[0]) {
    case 'input': return typeof source.input === 'string';
    case 'field': return isMap(source.field) && (source.field.ref === 'subject' || isRef(source.field.ref)) &&
      typeof source.field.path === 'string';
    case 'completed': return isRef(source.completed);
    case 'rank': return isMap(source.rank) && isRef(source.rank.tree) && isId(source.rank.node);
    default: return !!typed(source, source.value);
  }
}

function validateExpr(expr, declarations = []) {
  const known = new Map(declarations.map(d => [d.key, d]));
  const issues = [];
  let clauses = 0;
  const add = (code, detail) => issues.push(detail === undefined ? { code } : { code, detail });
  function visit(node, depth) {
    if (depth > maxDepth || ++clauses > maxClauses + 1) return false;
    if (!isMap(node)) add('INVALID_OPERAND');
    else if (node.op === 'all' || node.op === 'any') {
      if (!Array.isArray(node.of) || !node.of.length) add('EMPTY_CLAUSES');
      else return node.of.every(child => visit(child, depth + 1));
    } else if (!Object.hasOwn(comparisons, node.op)) add('UNKNOWN_OPERATOR', node.op);
    else {
      const sides = [node.left, node.right];
      if (!sides.every(validOperand)) add('INVALID_OPERAND');
      else {
        for (const s of sides) if (Object.hasOwn(s, 'input') && !known.has(s.input)) add('UNDECLARED_INPUT', s.input);
        const [a, b] = sides.map(s => staticType(s, known));
        if (a && b && family(a) !== family(b) || node.op !== 'eq' && [a, b].some(t => t && !orderable(t))) {
          add('TYPE_MISMATCH');
        }
      }
    }
    return true;
  }
  if (!visit(expr, 1)) return [{ code: 'EXPRESSION_LIMIT' }];
  return issues;
}

// Reads saved records through a catalog that returns only what the caller may see.
// Missing, hidden and needs_review values all read as undefined.
function recordContext(catalog, { subject, variables = {}, declarations = [], progress, rank } = {}) {
  const known = new Map(declarations.map(d => [d.key, d]));
  let schema;
  return {
    input(key) {
      const decl = known.get(key);
      if (decl && Object.hasOwn(variables, key)) return typed(decl, variables[key]);
    },
    field(target, path) {
      const ref = target === 'subject' ? subject : target;
      if (ref?.project !== catalog.projectId) return;
      const entity = catalog.get(ref.id);
      if (entity?.kind !== 'entity') return;
      schema ??= compileSchema(catalog.definitions());
      const result = schema.resolve(entity, path, { catalog });
      if (result.state !== 'valid') return;
      const [first, ...rest] = splitPath(path);
      let field = schema.categories.get(entity.category).fields.get(first);
      for (const key of rest) field = childField(field, key);
      return typed({ type: field.type, unit: field.def.unit }, result.value);
    },
    completed(ref) {
      if (subject) return !!progress?.milestones?.includes(ref.id);
    },
    rank: (tree, node) => rank?.(tree, node)
  };
}

module.exports = { evaluate, validateExpr, recordContext, typed, accepts, operand, validOperand, staticType };
