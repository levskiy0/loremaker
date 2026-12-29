const { isUtf8 } = require('node:buffer');
const { randomUUID } = require('node:crypto');
const YAML = require('yaml');

const MAX_DOCUMENT = 2 * 1024 * 1024;
const MAX_HEADER = 128 * 1024;
const MAX_DEPTH = 16;
const stableKey = /^[a-z0-9][a-z0-9_-]*$/;
const unsafeKeys = new Set(['__proto__', 'constructor', 'prototype', '<<']);

function fail(code, message) {
  const error = new Error(`${code}: ${message}`);
  error.code = code;
  throw error;
}

function identity(id) {
  if (typeof id !== 'string' || !stableKey.test(id)) fail('INVALID_ID', 'Expected a lowercase path-safe ID');
  return id;
}

function pathFor({ kind, id, category }) {
  identity(id);
  switch (kind) {
    case 'project': return 'project.md';
    case 'category': return `categories/${id}/category.md`;
    case 'entity': return `categories/${identity(category)}/objects/${id}.md`;
    case 'collection': return `assets/${id}/collection.md`;
    case 'type': case 'field': case 'relation': case 'cohort':
    case 'sheet': case 'template': case 'plan': case 'proposal':
      return `${kind}s/${id}.md`;
    default: fail('INVALID_KIND', 'Unknown document kind');
  }
}

function checkHeader(header) {
  if (header.lore !== 2) fail('VERSION', 'Expected lore: 2');
  if (Object.hasOwn(header, 'body')) fail('INVALID_HEADER', 'Write the article after the closing delimiter');
  if (header.kind === 'project') {
    if (typeof header.name !== 'string') fail('INVALID_HEADER', 'Expected a project name');
    const { modules = [] } = header;
    if (!Array.isArray(modules) || modules.some(key => typeof key !== 'string' || !stableKey.test(key))) {
      fail('INVALID_MODULES', 'Expected a list of stable module keys');
    }
  }
  if (header.kind === 'proposal') checkProposal(header);
  return pathFor(header);
}

// A plain draft note is allowed. A review envelope must be complete, so a
// copied or hand-edited state can never pass for a different shape.
function checkProposal({ state, principal, root, base, digest }) {
  if (state === undefined) return;
  const hash = /^[a-f0-9]{64}$/;
  if (!['pending', 'approved', 'rejected'].includes(state) || typeof principal !== 'string' ||
      !stableKey.test(root) || !hash.test(base) || !hash.test(digest)) {
    fail('INVALID_PROPOSAL', 'Expected a complete proposal envelope');
  }
}

function isSafeKey(key) {
  return typeof key === 'string' && !unsafeKeys.has(key);
}

function checkKey(key) {
  if (!isSafeKey(key)) fail('UNSAFE_KEY', 'Expected a safe string key');
}

function checkScalar(value) {
  if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
    fail('INVALID_VALUE', 'Quote integers outside the safe range to preserve their digits');
  }
  if (value !== null && typeof value !== 'string' && typeof value !== 'boolean' && !Number.isFinite(value)) {
    fail('INVALID_VALUE', 'Expected a string, boolean, finite number or null');
  }
}

// Check the syntax tree before allowing any alias resolution or object construction.
function checkNode(node, depth = 0) {
  if (YAML.isAlias(node)) fail('ALIAS', 'YAML aliases are not allowed');
  if (node?.tag) fail('TAG', 'Explicit YAML tags are not allowed');
  if (YAML.isScalar(node)) return checkScalar(node.value);
  if (depth > MAX_DEPTH) fail('DEPTH', 'Expected at most 16 nested value levels');
  if (YAML.isMap(node)) {
    for (const { key, value } of node.items) {
      checkNode(key, depth);
      checkKey(key.value);
      checkNode(value, depth + 1);
    }
  } else if (YAML.isSeq(node)) {
    for (const value of node.items) checkNode(value, depth + 1);
  } else fail('INVALID_YAML', 'Missing YAML node');
}

// A malformed envelope still needs a diagnostic if it belongs to LORE.
// Inspect only root keys, without composing or resolving any metadata values.
function hasMarker(source) {
  for (const token of new YAML.Parser().parse(source)) {
    if (token.type !== 'document') continue;
    const root = token.value;
    if (root?.type !== 'block-map' && root?.start?.type !== 'flow-map-start') return false;
    return root.items.some(({ key }) => YAML.CST.resolveAsScalar(key, true, () => {})?.value === 'lore');
  }
  return false;
}

function parseDoc(path, bytes) {
  const text = bytes.toString('utf8', 0, MAX_DOCUMENT + 1);
  const start = /^\uFEFF?---\r?\n/.exec(text);
  if (!start) return null;
  const content = text.slice(start[0].length);
  // Multiline anchors also match bare CR, U+2028 and U+2029 inside YAML values.
  const end = /(?:^|(?<=\n))---(?:\r?\n|$)/.exec(content);
  const source = end ? content.slice(0, end.index) : content;
  if (Buffer.byteLength(source) > MAX_HEADER) {
    if (!hasMarker(source)) return null;
    fail('HEADER_TOO_LARGE', 'Front matter exceeds 128 KiB');
  }
  if (!end) {
    if (!hasMarker(source)) return null;
    fail('UNCLOSED_HEADER', 'Expected a closing --- delimiter');
  }

  const doc = YAML.parseDocument(source, { prettyErrors: false, stringKeys: true, resolveKnownTags: false });
  if (!YAML.isMap(doc.contents) || !doc.has('lore')) {
    if (!doc.errors.length || !hasMarker(source)) return null;
  }
  if (bytes.length > MAX_DOCUMENT) fail('DOCUMENT_TOO_LARGE', 'Document exceeds 2 MiB');
  if (!isUtf8(bytes)) fail('INVALID_UTF8', 'Expected UTF-8');
  if (doc.errors.length) {
    const { code, message } = doc.errors[0];
    if (code === 'RESOURCE_EXHAUSTION') fail('DEPTH', 'Expected at most 16 nested value levels');
    fail(code === 'DUPLICATE_KEY' ? code : 'INVALID_YAML', message);
  }
  checkNode(doc.contents);
  if (doc.warnings.length) fail('INVALID_YAML', doc.warnings[0].message);
  const header = doc.toJS({ maxAliasCount: 0 });
  const expected = checkHeader(header);
  if (expected !== path) fail('PATH_MISMATCH', `Expected ${expected}, found ${path}`);
  return { ...header, body: content.slice(end.index + end[0].length) };
}

function checkValue(value, parents = new Set()) {
  if (value === null || typeof value !== 'object') return checkScalar(value);
  if (parents.has(value)) fail('CYCLE', 'Circular metadata');
  if (parents.size > MAX_DEPTH) fail('DEPTH', 'Expected at most 16 nested value levels');
  parents.add(value);
  if (Array.isArray(value)) {
    for (const child of value) checkValue(child, parents);
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) fail('INVALID_VALUE', 'Expected plain metadata');
    for (const key of Object.keys(value)) {
      checkKey(key);
      checkValue(value[key], parents);
    }
  }
  parents.delete(value);
}

function formatDoc({ body, ...header }) {
  checkHeader(header);
  checkValue(header);
  if (typeof body !== 'string') fail('INVALID_BODY', 'Expected a Markdown string');
  const source = YAML.stringify(header, { aliasDuplicateObjects: false, lineWidth: 0 });
  if (Buffer.byteLength(source) > MAX_HEADER) fail('HEADER_TOO_LARGE', 'Front matter exceeds 128 KiB');
  if (Buffer.byteLength(source) + Buffer.byteLength(body) + 8 > MAX_DOCUMENT) {
    fail('DOCUMENT_TOO_LARGE', 'Document exceeds 2 MiB');
  }
  return Buffer.from(`---\n${source}---\n${body}`);
}

function manifest(name) {
  return { lore: 2, kind: 'project', id: 'project-' + randomUUID(), name, modules: [], body: '' };
}

module.exports = { parseDoc, formatDoc, pathFor, manifest, isSafeKey };
