const { isMap, compareDecimal } = require('../v2/value.cjs');
const { typed, accepts, operand, validOperand, staticType } = require('./conditions.cjs');

// What a step or an answer does to the values of a process: score, health,
// a charge. Numbers are reckoned digit by digit, so 0.1 and 0.2 make 0.3.
const numeric = new Set(['integer', 'number', 'decimal']);
const operations = new Set(['set', 'add', 'subtract', 'multiply']);
// Enough for any game or invoice, and short enough to read.
const maxDigits = 30, maxPlaces = 12;

function parts(value) {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!match) return;
  return { digits: BigInt(match[1] + match[2] + (match[3] ?? '')), places: match[3]?.length ?? 0 };
}
// Halves go away from zero, the way people round.
function rounded({ digits, places }, keep) {
  if (places <= keep) return { digits, places };
  const unit = 10n ** BigInt(places - keep), half = digits < 0n ? -unit / 2n : unit / 2n;
  return { digits: (digits + half) / unit, places: keep };
}
function written({ digits, places }) {
  const text = String(digits < 0n ? -digits : digits).padStart(places + 1, '0');
  const fraction = places ? text.slice(-places).replace(/0+$/, '') : '';
  return (digits < 0n ? '-' : '') + (places ? text.slice(0, -places) : text) + (fraction && '.' + fraction);
}

// The new value, or nothing when it cannot be told exactly.
function reckon(op, before, by, decl) {
  const a = op === 'set' ? { digits: 0n, places: 0 } : parts(before), b = parts(by);
  if (!a || !b) return;
  let result;
  if (op === 'multiply') result = { digits: a.digits * b.digits, places: a.places + b.places };
  else {
    const places = Math.max(a.places, b.places), even = n => n.digits * 10n ** BigInt(places - n.places);
    result = { digits: op === 'subtract' ? even(a) - even(b) : even(a) + even(b), places };
  }
  let text = written(rounded(result, decl.type === 'integer' ? 0 : maxPlaces));
  if (decl.min !== undefined && compareDecimal(text, String(decl.min)) < 0) text = String(decl.min);
  if (decl.max !== undefined && compareDecimal(text, String(decl.max)) > 0) text = String(decl.max);
  if (text.replace(/\D/g, '').length > maxDigits) return;
  if (decl.type === 'decimal') return text;
  const number = Number(text);
  return (decl.type === 'integer' ? Number.isSafeInteger(number) : Number.isFinite(number)) ? number : undefined;
}

// Every change in order, each on top of the one before. Nothing is written
// unless all of them can be told. `reasons` collects what is missing.
function applyChanges(changes, declarations, variables, contextOf, reasons) {
  const next = { ...variables }, context = contextOf(next), done = [];
  for (const { key, op, by } of changes) {
    const decl = declarations.find(d => d.key === key), source = operand(by, context, reasons);
    if (!decl || !source) return;
    const before = typed(decl, next[key]);
    let value;
    if (numeric.has(decl.type)) {
      if (op !== 'set' && !before) {
        reasons?.push({ input: key });
        return;
      }
      if (source.unit && source.unit !== decl.unit && op !== 'multiply') return;
      value = reckon(op, before?.value, source.value, decl);
    } else value = source.value;
    if (value === undefined || !accepts(decl, value)) return;
    done.push({ key, ...before && { from: before.value }, to: value });
    next[key] = value;
  }
  Object.assign(variables, next);
  return done;
}

const family = type => numeric.has(type) ? 'number' : ['text', 'markdown', 'enum', 'url'].includes(type) ? 'text' : type;
function checkChanges(changes, declarations, issue) {
  if (changes === undefined) return;
  if (!Array.isArray(changes)) return issue('INVALID_CHANGE');
  const known = new Map(declarations.map(d => [d.key, d]));
  for (const change of changes) {
    const { key, op, by } = isMap(change) ? change : {}, decl = known.get(key);
    if (!decl) {
      issue('UNDECLARED_VARIABLE', key);
      continue;
    }
    const source = validOperand(by), number = numeric.has(decl.type);
    // A number written as text is still a number. Other fixed values have to fit as they are.
    const fixed = source && Object.hasOwn(by, 'value') && by.type === undefined;
    const type = fixed && (number ? parts(by.value) : accepts(decl, by.value)) ? decl.type : source && staticType(by, known);
    const unit = source && (Object.hasOwn(by, 'input') ? known.get(by.input)?.unit : by.unit);
    if (!source || !operations.has(op) || !number && op !== 'set' || Object.hasOwn(by, 'input') && !known.has(by.input) ||
        type && family(type) !== family(decl.type) ||
        fixed && !number && !accepts(decl, by.value) || number && op !== 'multiply' && unit && unit !== decl.unit) issue('INVALID_CHANGE', key);
  }
}
// The value a process begins with has to fit, and so do its limits.
function checkStart(decl, issue) {
  const { value, min, max } = decl, limits = [min, max].filter(limit => limit !== undefined);
  const wrong = limits.length && (!numeric.has(decl.type) || limits.some(limit => !parts(limit))) ||
    min !== undefined && max !== undefined && compareDecimal(String(min), String(max)) > 0 ||
    value !== undefined && (!accepts(decl, value) ||
      min !== undefined && compareDecimal(String(typed(decl, value).value), String(min)) < 0 ||
      max !== undefined && compareDecimal(String(typed(decl, value).value), String(max)) > 0);
  if (wrong) issue('WRONG_START', decl.key);
}

module.exports = { reckon, applyChanges, checkChanges, checkStart };
