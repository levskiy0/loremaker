const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { z } = require('zod');
const { parseDoc, formatDoc, isSafeKey } = require('../v2/document.cjs');
const { isId, isMap, isDecimal } = require('../v2/value.cjs');
const { readScope, fail } = require('../query/access.cjs');
const { canReadDefinitions } = require('../query/definitions.cjs');

const library = path.join(__dirname, '../../templates');
const modules = ['scenarios', 'progression'];
// The preview host takes at most 100 operations, one of which is the installation record.
const maxDocuments = 99;
const prefixes = { category: 'cat', entity: 'ent', relation: 'rel', type: 'type', field: 'field', cohort: 'cohort', sheet: 'sheet' };
const definitions = new Set(['category', 'field', 'type', 'relation']);
const primitives = new Set(['text', 'markdown', 'integer', 'number', 'decimal', 'boolean', 'url',
  'date', 'datetime', 'image', 'file', 'enum', 'reference', 'list', 'map', 'composite']);
// These hold prose or renderer vocabulary, never a document ID.
const literal = new Set(['kind', 'lore', 'name', 'body', 'key', 'label', 'title', 'unit', 'description',
  'mode', 'layout', 'renderer', 'children', 'op', 'outcome']);
const unsafeKey = /^(script|exec|command|shell|eval|connectors?|webhooks?|credentials?|password|secrets?|api[_-]?key|(access|api|auth)[_-]?token|grants?|permissions?|principal|roots|epoch|allowed(Fields|Categories|Documents))$/i;
const secretValue = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,})/;
const marker = /^@[a-z0-9][a-z0-9_-]*$/;

const canonical = value => Array.isArray(value) ? value.map(canonical)
  : isMap(value) ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
function newId(kind, parts) {
  const h = digest(parts);
  return prefixes[kind] + '-' + [h.slice(0, 8), h.slice(8, 12), '8' + h.slice(13, 16),
    '8' + h.slice(17, 20), h.slice(20, 32)].join('-');
}
const isRefShape = v => isMap(v) && Object.keys(v).length === 2 && typeof v.project === 'string' && typeof v.id === 'string';

// One traversal for both directions, so export and import agree on what is an ID.
function rewrite(value, { text, ref, param }, values = false) {
  if (typeof value === 'string') return values ? value : text(value);
  if (Array.isArray(value)) return value.map(item => rewrite(item, { text, ref, param }, values));
  if (!isMap(value)) return value;
  if (param && Object.keys(value).length === 1 && Object.hasOwn(value, '$param')) return param(value.$param);
  if (isRefShape(value)) return ref(value);
  return Object.fromEntries(Object.entries(value).map(([key, child]) => {
    if (literal.has(key) || key === 'type' && primitives.has(child) || key === 'id' && typeof child === 'string') {
      return [key, param && isMap(child) ? rewrite(child, { text, ref, param }, true) : child];
    }
    return [key, rewrite(child, { text, ref, param }, values || key === 'attributes' && isMap(child))];
  }));
}

// Report every path that must not travel. Export drops them, import refuses them.
function scrub(value, path, omitted) {
  if (typeof value === 'string') {
    if (!secretValue.test(value)) return value;
    omitted.push(path);
    return undefined;
  }
  if (Array.isArray(value)) {
    return value.map((item, i) => scrub(item, path + '.' + i, omitted)).filter(item => item !== undefined);
  }
  if (!isMap(value)) return value;
  const result = {};
  for (const [key, child] of Object.entries(value)) {
    const at = path + '.' + key;
    if (unsafeKey.test(key)) omitted.push(at);
    else {
      const kept = scrub(child, at, omitted);
      if (kept !== undefined) result[key] = kept;
    }
  }
  return result;
}

function parseTemplate(source) {
  let template;
  try {
    const id = /^id:[ \t]*([a-z0-9][a-z0-9_-]*)[ \t]*\r?$/m.exec(source)?.[1];
    template = id && parseDoc(`templates/${id}.md`, Buffer.from(source));
  } catch { fail('INVALID_TEMPLATE'); }
  if (template?.kind !== 'template' || typeof template.name !== 'string') fail('INVALID_TEMPLATE');
  const { documents = [], samples = [], parameters = [], requires = [] } = template;
  if (![documents, samples, parameters, requires].every(Array.isArray)) fail('INVALID_TEMPLATE');
  const all = [...documents, ...samples];
  if (all.length > maxDocuments) fail('TEMPLATE_LIMIT');
  if (!all.every(d => isMap(d) && Object.hasOwn(prefixes, d.kind) && isId(d.id)) ||
      new Set(all.map(d => d.id)).size !== all.length ||
      !parameters.every(p => isMap(p) && isSafeKey(p.key) && ['text', 'integer', 'number', 'decimal', 'boolean'].includes(p.type)) ||
      !requires.every(key => modules.includes(key))) fail('INVALID_TEMPLATE');
  const unsafe = [];
  scrub({ documents, samples, parameters }, '', unsafe);
  if (unsafe.length) fail('TEMPLATE_UNSAFE');
  return { ...template, documents, samples, parameters, requires };
}

function shipped() {
  return fs.readdirSync(library).filter(name => name.endsWith('.md')).sort()
    .map(name => parseTemplate(fs.readFileSync(path.join(library, name), 'utf8')));
}

function fits(type, value) {
  return type === 'text' ? typeof value === 'string' : type === 'boolean' ? typeof value === 'boolean'
    : type === 'integer' ? Number.isSafeInteger(value) : type === 'number' ? Number.isFinite(value) : isDecimal(value);
}

function resolveParameters(template, given, recorded) {
  const known = new Set(template.parameters.map(p => p.key));
  if (Object.keys(given).some(key => !known.has(key))) fail('INVALID_PARAMETER');
  const previous = new Map((recorded ?? []).map(p => [p.key, p.value]));
  return new Map(template.parameters.map(p => {
    const value = Object.hasOwn(given, p.key) ? given[p.key] : previous.has(p.key) ? previous.get(p.key) : p.default;
    if (!fits(p.type, value)) fail('INVALID_PARAMETER');
    return [p.key, value];
  }));
}

// Plans never touch project.md. A repeated plan keeps every local edit or removal.
function planImport(template, catalog, { parameters = {}, samples = false } = {}) {
  const record = catalog.get('tpl-' + template.id);
  if (record && record.kind !== 'template') fail('INVALID_TEMPLATE');
  const values = resolveParameters(template, parameters, record?.installed?.parameters);
  const entries = new Map((record?.installed?.docs ?? []).map(e => [e.local, e]));
  const { projectId } = catalog;
  const ids = new Map([...template.documents, ...template.samples].map(d =>
    [d.id, entries.get(d.id)?.id ?? newId(d.kind, ['lore-template', projectId, template.id, d.id])]));
  function text(value) {
    if (!marker.test(value)) return value;
    if (value === '@project') return projectId;
    return ids.get(value.slice(1)) ?? fail('INVALID_TEMPLATE');
  }
  const rules = {
    text,
    ref: ({ project, id }) => ({ project: text(project), id: text(id) }),
    param: key => values.has(key) ? values.get(key) : fail('INVALID_TEMPLATE')
  };
  const ops = [], issues = [];
  const counts = { created: 0, updated: 0, unchanged: 0, skipped: 0 };
  for (const source of [...template.documents, ...samples ? template.samples : []]) {
    const { id: local, ...rest } = source;
    const id = ids.get(local);
    const doc = { lore: 2, kind: source.kind, id, ...rewrite(rest, rules), body: source.body ?? '' };
    try { formatDoc(doc); } catch { fail('INVALID_TEMPLATE'); }
    const current = catalog.get(id);
    const previous = entries.get(local)?.hash;
    const hash = digest(doc);
    const found = current && digest(current);
    if (current && found === hash) counts.unchanged++;
    else if (!current && !previous) {
      counts.created++;
      ops.push({ op: 'put', doc });
    } else if (current && found === previous) {
      counts.updated++;
      ops.push({ op: 'put', doc });
    } else {
      counts.skipped++;
      issues.push({ code: current ? 'LOCAL_CHANGE' : 'LOCAL_REMOVAL', local, id, kind: doc.kind,
        name: current?.name ?? doc.name });
      continue;
    }
    entries.set(local, { local, id, hash });
  }
  // Arrays keep local IDs and parameter keys from looking like references to the patch validator.
  const next = { lore: 2, kind: 'template', id: 'tpl-' + template.id, name: template.name,
    installed: { docs: [...entries.values()], parameters: [...values].map(([key, value]) => ({ key, value })) },
    body: '' };
  if (!record || digest(record) !== digest(next)) ops.push({ op: 'put', doc: next });
  return { template: template.id, ops, counts, issues, requires: template.requires,
    missingModules: template.requires.filter(key => !catalog.get(projectId).modules?.includes(key)) };
}

// Selected records plus the definitions they need. References that leave the
// selection stay qualified to their project and import as unresolved.
function exportTemplate({ id, name, ids }, catalog) {
  if (!isId(id)) fail('INVALID_TEMPLATE');
  const { projectId } = catalog;
  const selected = new Map();
  const queue = [...ids];
  const omitted = [];
  for (const next of queue) {
    if (selected.has(next)) continue;
    const doc = catalog.get(next);
    if (!doc) fail('NOT_FOUND');
    if (!Object.hasOwn(prefixes, doc.kind)) fail('INVALID_TEMPLATE');
    // A folder is a place in this project and means nothing in another one.
    const { lore, legacy, body, folder, ...header } = scrub(doc, next, omitted);
    selected.set(next, body ? { ...header, body } : header);
    if (selected.size > maxDocuments) fail('TEMPLATE_LIMIT');
    const need = value => {
      if (definitions.has(catalog.get(value)?.kind)) queue.push(value);
      return value;
    };
    rewrite(header, { text: need, ref: value => value });
  }
  const text = value => selected.has(value) ? '@' + value : value;
  const rules = {
    text,
    ref: ref => ref.project === projectId && selected.has(ref.id) ? { project: '@project', id: '@' + ref.id } : ref
  };
  const documents = [], samples = [];
  for (const [local, doc] of selected) {
    const { id: _, ...rest } = doc;
    if (rest.parent !== undefined && doc.kind === 'entity' && !selected.has(rest.parent)) delete rest.parent;
    (definitions.has(doc.kind) ? documents : samples).push({ kind: doc.kind, id: local, ...rewrite(rest, rules) });
  }
  const template = { lore: 2, kind: 'template', id, name, documents, samples, body: '' };
  const source = formatDoc(template).toString('utf8');
  return { template: parseTemplate(source), source, omitted };
}

// An explicit switch. Unknown module keys written by someone else are kept.
function toggleModules(catalog, set) {
  const project = catalog.get(catalog.projectId);
  const enabled = project.modules ?? [];
  const next = [...enabled.filter(key => set[key] !== false),
    ...modules.filter(key => set[key] === true && !enabled.includes(key))];
  const ops = digest(next) === digest(enabled) ? [] : [{ op: 'put', doc: { ...project, modules: next } }];
  return { modules: enabled, ops };
}

const id = z.string().refine(isId);
const queries = {
  templates: {},
  templatePlan: {
    template: id.optional(), source: z.string().max(256 * 1024).optional(), samples: z.boolean().optional(),
    parameters: z.record(z.string(), z.union([z.string().max(4096), z.number(), z.boolean()])).optional()
  },
  templateExport: { id, name: z.string().min(1).max(256), ids: z.array(id).min(1).max(maxDocuments) },
  features: { set: z.strictObject({ scenarios: z.boolean().optional(), progression: z.boolean().optional() }).optional() }
};
const codes = ['INVALID_TEMPLATE', 'TEMPLATE_UNSAFE', 'TEMPLATE_LIMIT', 'INVALID_PARAMETER'];

function read(index, scope, type, params) {
  return readScope(index, scope, context => {
    // Plans carry whole documents, so they need the same grant as the schema editor.
    if (!canReadDefinitions(context.grant, scope)) fail('ACCESS_DENIED');
    const { revision } = context;
    if (type === 'templates') {
      const items = shipped().map(t => ({
        id: t.id, name: t.name, description: t.body.trim(), requires: t.requires, parameters: t.parameters,
        documents: t.documents.length, samples: t.samples.length,
        installed: index.header('tpl-' + t.id)?.kind === 'template'
      }));
      return { items, revision };
    }
    if (type === 'features') return { ...toggleModules(index, params.set ?? {}), revision };
    if (type === 'templateExport') {
      const { source, omitted } = exportTemplate(params, index);
      return { source, omitted, revision };
    }
    if (!params.template === !params.source) fail('INVALID_QUERY');
    const template = params.source ? parseTemplate(params.source)
      : shipped().find(t => t.id === params.template) ?? fail('NOT_FOUND');
    return { ...planImport(template, index, params), revision };
  });
}

module.exports = { parseTemplate, exportTemplate, planImport, toggleModules, queries, codes, read };
