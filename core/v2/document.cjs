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

const drawing = require('./drawing.cjs').create(fail);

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

const isRef = value => !!value && typeof value === 'object' && Object.keys(value).length === 2 &&
  [value.project, value.id].every(key => typeof key === 'string' && stableKey.test(key));
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const optional = (value, valid) => value === undefined || valid(value);
const isKey = value => typeof value === 'string' && stableKey.test(value);

const extension = /^[a-z0-9][a-z0-9_-]*\.([a-z0-9]{1,12})$/, picture = /^(?:png|webp|jpe?g|svg)$/;
const isAsset = value => isObject(value) && Object.keys(value).length === 2 &&
  [value.collection, value.id].every(isKey);

// An item names a plain file in its own folder, never a path. A Markdown name
// is refused, because the index would read that file as a document.
function isFileName({ path, type }) {
  const [, end] = extension.exec(path) ?? [];
  return typeof path === 'string' && !!end && (type === 'file' ? end !== 'md' : picture.test(end));
}
function checkCollection({ items = [] }) {
  const ids = new Set();
  if (!Array.isArray(items)) fail('INVALID_ASSET', 'Expected a list of items');
  for (const item of items) {
    if (!isObject(item) || !isKey(item.id) || ids.has(item.id) || !isFileName(item) ||
        !optional(item.name, value => typeof value === 'string') ||
        !optional(item.tags, value => Array.isArray(value) && value.every(tag => typeof tag === 'string'))) {
      fail('INVALID_ASSET', 'Expected a unique ID and a plain file name in the collection folder');
    }
    ids.add(item.id);
  }
}

// Unknown keys stay. Check only what navigation and rendering depend on.
function checkSheet({ order, cohort, view, placements = [], links = [] }) {
  if (!optional(order, Number.isFinite) || !optional(cohort, isKey) || !optional(view, isObject)) {
    fail('INVALID_SHEET', 'Expected a numeric order, a cohort ID and a view map');
  }
  const parents = new Map();
  const place = 'Expected unique placement IDs, entity references and finite coordinates';
  if (!Array.isArray(placements)) fail('INVALID_PLACEMENT', place);
  for (const item of placements) {
    if (!isObject(item) || !optional(item.id, isKey) || parents.has(item.id) || !isRef(item.ref) ||
        !optional(item.x, Number.isFinite) || !optional(item.y, Number.isFinite) ||
        !optional(item.asset, isAsset)) fail('INVALID_PLACEMENT', place);
    if (item.id !== undefined) parents.set(item.id, item.parentPlacement);
  }
  const checked = new Set();
  for (const start of parents.keys()) {
    const chain = new Set();
    for (let key = start; key !== undefined && !checked.has(key); key = parents.get(key)) {
      if (chain.has(key) || !parents.has(key)) fail('INVALID_PLACEMENT', 'Expected an acyclic parent placement');
      chain.add(key);
    }
    for (const key of chain) checked.add(key);
  }
  if (!Array.isArray(links)) fail('INVALID_LINK', 'Expected a list of links');
  for (const link of links) {
    if (!isObject(link) || !optional(link.id, isKey) || !optional(link.to, isRef) || !optional(link.focus, isRef) ||
        !optional(link.label, value => typeof value === 'string') ||
        !optional(link.fromPlacement, key => parents.has(key))) {
      fail('INVALID_LINK', 'Expected a destination reference and a placement on this sheet');
    }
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
  if (header.kind === 'project') { checkFolders(header.folders); checkSections(header.sections); }
  if (header.kind === 'proposal') checkProposal(header);
  if (header.kind === 'sheet') { checkSheet(header); drawing.check(header.drawing); }
  if (header.kind === 'collection') checkCollection(header);
  if ((header.kind === 'entity' || header.kind === 'category') && !optional(header.asset, isAsset)) {
    fail('INVALID_ASSET', 'Expected a collection ID and an asset ID');
  }
  if (header.kind === 'entity' && !optional(header.description, value => typeof value === 'string')) {
    fail('INVALID_DESCRIPTION', 'Expected a short text');
  }
  return pathFor(header);
}

// Folders say where things stand. Records are kept by one category.
function checkFolders(folders) {
  if (folders === undefined) return;
  const seen = new Set();
  const valid = item => isObject(item) && isKey(item.id) && !seen.has(item.id) && !!seen.add(item.id) &&
    typeof item.name === 'string' && ['pages', 'drawings', 'categories', 'records'].includes(item.kind) &&
    (item.kind === 'records' ? isKey(item.of) : item.of === undefined) && optional(item.parent, isKey);
  if (!Array.isArray(folders) || !folders.every(valid)) fail('INVALID_FOLDERS', 'Expected folders with an ID, a name and a kind');
}

// The order of the sections in the panel, as a person has arranged them.
function checkSections(sections) {
  if (sections === undefined) return;
  if (!Array.isArray(sections) || sections.length > 200 || new Set(sections).size !== sections.length ||
      sections.some(key => typeof key !== 'string' || !/^(section|category)\/[a-z0-9][a-z0-9_-]*$/.test(key))) {
    fail('INVALID_SECTIONS', 'Expected a list of different sections');
  }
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
  let body = content.slice(end.index + end[0].length);
  if (header.kind === 'sheet') {
    body = drawing.read(header, body);
    if (header.drawing?.shapes) checkValue(header.drawing.shapes);
  }
  const expected = checkHeader(header);
  if (expected !== path) fail('PATH_MISMATCH', `Expected ${expected}, found ${path}`);
  return { ...header, body };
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
  const { header: front, block } = header.kind === 'sheet' ? drawing.write(header) : { header, block: '' };
  const source = YAML.stringify(front, { aliasDuplicateObjects: false, lineWidth: 0 });
  if (Buffer.byteLength(source) > MAX_HEADER) fail('HEADER_TOO_LARGE', 'Front matter exceeds 128 KiB');
  if (Buffer.byteLength(source) + Buffer.byteLength(block) + Buffer.byteLength(body) + 8 > MAX_DOCUMENT) {
    fail('DOCUMENT_TOO_LARGE', 'Document exceeds 2 MiB');
  }
  return Buffer.from(`---\n${source}---\n${block}${body}`);
}

function manifest(name) {
  return { lore: 2, kind: 'project', id: 'project-' + randomUUID(), name, modules: [], body: '' };
}

module.exports = { parseDoc, formatDoc, pathFor, manifest, isSafeKey };
