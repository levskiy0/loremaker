const fs = require('node:fs');
const path = require('node:path');
const { z } = require('zod');
const { readScope, fail } = require('../query/access.cjs');
const { isSafeKey } = require('../v2/document.cjs');
const { isId, splitPath } = require('../v2/value.cjs');
const { read } = require('../v2/recovery.cjs');
const { fold } = require('./terms.cjs');
const { searchFields, parseSearch, rankedPassages } = require('./lexical.cjs');
const { fitEvidence, citationCap } = require('./budget.cjs');

const key = z.string().min(1).max(256).refine(k => isSafeKey(k) && !k.includes('.') && !k.includes('\0'));
const scalar = z.union([z.string().min(1).max(1024).refine(s => s.isWellFormed() && !s.includes('\0')),
  z.number(), z.boolean()]);
const timestamp = z.union([z.iso.date(), z.iso.datetime({ offset: true })])
  .refine(value => Number.isFinite(Date.parse(value)));
const contextFields = {
  text: z.string().max(8256).trim().min(1),
  filters: z.record(key, z.union([scalar, searchFields.tags.unwrap()])).optional(),
  asOf: timestamp.optional(), receiver: z.string().min(1).max(256).optional(),
  maxTokens: z.int().positive().optional()
};
const request = z.strictObject(contextFields);
const lexicalFilters = z.strictObject({ category: searchFields.category, tags: searchFields.tags });

// project.md can declare evidence: {category: policies, identity: sku,
// audience: {field: publication, value: public}, dimensions: [region],
// effectiveFrom: start, effectiveTo: end, value: window}. Query with
// filters: {sku: 'A-10', region: 'EU'}. These keys name category attributes,
// never grants. A mapping limits support context to this source even in
// mixed projects. Other entities remain available through scoped search.
const mapping = z.strictObject({
  category: z.string().refine(isId), identity: key, dimensions: z.array(key).max(16).default([]),
  audience: z.strictObject({ field: key, value: scalar }),
  effectiveFrom: key.optional(), effectiveTo: key.optional(), value: key
});

// Compare UTC seconds plus the original fractional digits. Date.parse
// alone drops sub-millisecond precision at a half-open interval boundary.
function instant(value) {
  const seconds = new Date(value).toISOString().split('.')[0];
  return seconds + '.' + (value.match(/\.(\d+)/)?.[1] ?? '').replace(/0+$/, '');
}

function sources(index, access) {
  const { db, project, grant } = access;
  const locate = db.prepare('SELECT path,hash FROM documents WHERE project=? AND id=?');
  const dependencies = new Set([project]);
  const bindings = new WeakMap();
  function citation(id, quote, heading, fieldPath, origin, binding) {
    const { path, hash } = locate.get(project, id);
    const visible = grant.field('category');
    const item = { ref: { project, id }, path: visible ? path : null, heading, revision: hash, quote };
    if (fieldPath !== undefined) {
      item.fieldPath = fieldPath;
      if (binding) bindings.set(item, binding);
      item.origin = visible && access.document(origin) ? origin : null;
    } else item.origin = origin;
    return item;
  }
  function verify(evidence) {
    for (const item of evidence) {
      dependencies.add(item.ref.id);
      // Mapped answers check the whole eligibility record together. For
      // generic hits, follow just the attributes that fit the final budget.
      const binding = bindings.get(item);
      if (binding) {
        const [key, ...path] = splitPath(item.fieldPath);
        const record = new Map([[key, { origin: binding.origin, path }]]);
        if (!bindingDefinitions(index, binding.category, record, dependencies)) fail('INDEX_PENDING');
      }
    }
    try {
      const root = index.root;
      for (const id of dependencies) {
        const source = locate.get(project, id);
        const file = path.join(root, source.path);
        if (!file.startsWith(root + path.sep) || fs.realpathSync.native(file) !== file ||
            read(file)?.hash !== source.hash || !index.observed(source.path)) fail('INDEX_PENDING');
      }
    } catch { fail('INDEX_PENDING'); }
  }
  return { citation, verify, dependencies };
}

const insufficient = (excluded = false) => ({ items: [], status: 'insufficient_evidence', excluded });

// Scalar facets identify the category that attached the definition. A
// bundle can attach through several other bundles, so retain the actual
// binding path and named types without compiling every schema.
function bindingDefinitions(index, category, record, dependencies) {
  const fields = new Set(record.keys());
  const needed = origin => [...fields].some(key => record.get(key).origin === origin);
  const named = index.db.prepare("SELECT header FROM documents WHERE kind='type' AND id=?");
  // An indexed scalar can sit under named composites, lists and maps.
  // Follow the escaped path through the actual member and item types.
  function types(field, path = []) {
    for (let i = 0; i <= path.length; i++) {
      if (!field || i > 16) return false;
      const type = typeof field === 'string' ? field : field.type;
      const doc = named.get(type);
      if (doc) {
        dependencies.add(type);
        field = JSON.parse(doc.header);
      }
      if (i === path.length) return true;
      if (type === 'list') field = field.items;
      else if (type === 'map') field = field.values;
      else field = field.attributes?.find(child => child.key === path[i]);
    }
  }
  const pending = [{ id: category }];
  const seen = new Set();
  while (pending.length && fields.size) {
    const current = pending.pop();
    if (seen.has(current.id) || current.origin && !needed(current.origin)) continue;
    // Bound work even for deep or very wide inheritance. An unresolved
    // definition path cannot support a confident response.
    if (seen.size >= 256) return false;
    seen.add(current.id);
    const doc = index.header(current.id);
    if (doc.kind === 'category' && doc.parent) pending.push({ id: doc.parent, parent: current });
    const origin = current.origin ?? doc.id;
    const attributes = doc.kind === 'field' && doc.key !== undefined ? [doc] : doc.attributes ?? [];
    for (const field of attributes) {
      if (!fields.delete(field.key)) continue;
      for (let step = current; step; step = step.parent) dependencies.add(step.id);
      if (!types(field, record.get(field.key).path)) return false;
    }
    if (needed(origin)) for (const id of doc.bundles ?? []) {
      if (pending.length >= 256) return false;
      pending.push({ id, parent: current, origin });
    }
  }
  return fields.size === 0;
}

// A lexical group may be just one fragment of a SKU such as A+10.
// Strip surrounding quotes and sentence marks, never internal punctuation.
function identityKeys(text) {
  const keys = new Set([text]);
  for (const word of text.split(/\s+/u)) {
    const key = word.replace(/^[\p{Ps}\p{Pi}"'`]+|[\p{Pe}\p{Pf}"'`.,:;!?。！？、，]+$/gu, '');
    if (key) keys.add(key);
  }
  return keys;
}

// Seek the complete scoped identity posting, independently of lexical
// ranking. A built-in and a same-named attribute can share a posting key.
// Stream IDs in stable order and retain only a bounded set of witnesses.
function policy(index, access, source, map, q, query) {
  const { db, grant, project } = access;
  const { category, identity, dimensions, audience, effectiveFrom, effectiveTo, value } = map;
  const fields = [identity, ...dimensions, audience.field, effectiveFrom, effectiveTo, value].filter(Boolean);
  if (new Set(fields).size !== fields.length || !fields.every(grant.attribute)) return insufficient(true);
  if (!grant.category(category)) return insufficient();
  if (!db.prepare("SELECT 1 FROM documents WHERE id=? AND kind='category'").get(category)) return insufficient(true);
  source.dependencies.add(category);
  const filters = q.filters ?? {};
  if (Object.keys(filters).some(k => k !== identity && !dimensions.includes(k) || Array.isArray(filters[k]))) {
    fail('INVALID_QUERY');
  }
  const explicit = Object.hasOwn(filters, identity);
  const keys = explicit ? [fold(String(filters[identity]).trim())] : identityKeys(query.exact);
  const members = access.scoped ? 'temp.permitted e' : 'entities e';
  const join = grant.direct ? members + ' CROSS JOIN postings p' : 'postings p CROSS JOIN ' + members;
  const ids = db.prepare(`SELECT p.id, d.path FROM ${join}
    CROSS JOIN passages s ON s.rowid=p.source AND s.kind='attribute'
    CROSS JOIN documents d ON d.id=p.id
    WHERE e.category=? AND e.id=p.id AND p.project=? AND p.term=? AND p.priority=1 AND p.field=?
    ORDER BY p.id`);
  // An external edit can turn yesterday's draft or another region's policy
  // into a competitor. Check all permitted identities before trusting their
  // indexed filters and again after tokenization, without reading articles.
  function scan(visit) {
    for (const term of keys) {
      for (const { id, path } of ids.iterate(category, project, term, identity)) {
        if (!index.observed(path)) fail('INDEX_PENDING');
        visit?.(id, term);
      }
    }
  }
  const values = db.prepare(`SELECT field,origin,type,text,number FROM facets
    WHERE project=? AND id=? AND explicit=1 AND field IN (SELECT value FROM json_each(?))`);
  const requested = JSON.stringify(fields);
  const asOf = instant(q.asOf ?? new Date().toISOString());
  const items = [];
  let first, conflict = false, ambiguous = false, excluded = false, truncated = false;
  scan((id, term) => {
    const record = new Map();
    for (const row of values.iterate(project, id, requested)) {
      row.value = row.type === 'boolean' ? !!row.number : row.text ?? row.number;
      record.set(row.field, row);
    }
    const get = k => record.get(k)?.value;
    if (get(audience.field) !== audience.value || explicit && typeof get(identity) !== typeof filters[identity] ||
        dimensions.some(k => Object.hasOwn(filters, k) && get(k) !== filters[k])) return;
    if ([effectiveFrom, effectiveTo].some(k => k && !timestamp.safeParse(get(k)).success)) {
      excluded = true;
      return;
    }
    if (effectiveFrom && asOf < instant(get(effectiveFrom)) || effectiveTo && asOf >= instant(get(effectiveTo))) return;
    if (fields.some(k => get(k) == null || String(get(k)).trim() === '')) {
      excluded = true;
      return;
    }
    const group = JSON.stringify([term, ...dimensions.map(get)]);
    const answer = get(value);
    first ??= { group, term, answer, verified: bindingDefinitions(index, category, record, source.dependencies) };
    if (group !== first.group) ambiguous = true;
    const dissent = !conflict && answer !== first.answer;
    if (dissent) conflict = true;
    if (items.length === citationCap) {
      truncated = true;
      if (!dissent) return;
      items.pop();
    }
    const item = source.citation(id, String(answer), null, value, record.get(value).origin);
    item.conditions = Object.fromEntries([identity, ...dimensions, audience.field].map(k => [k, get(k)]));
    if (effectiveFrom) item.effectiveFrom = get(effectiveFrom);
    if (effectiveTo) item.effectiveTo = get(effectiveTo);
    if (dissent) items.splice(1, 0, item);
    else items.push(item);
  });
  if (first && !first.verified) return { ...insufficient(true), truncated: true };
  if (ambiguous) return { items: [], status: 'clarify' };
  if (!first || excluded && !conflict) return insufficient(excluded);
  // In prose a single letter can be an ordinary word. Require a direct
  // lookup or explicit filter before treating it as the only identity.
  if (!explicit && /\s/u.test(query.exact) && /^\p{L}\p{M}*$/u.test(first.term)) return insufficient();
  function verify() {
    scan();
    // A newly created policy has no posting yet. Notice additions and
    // renames via the indexed directory fingerprint, without enumerating it.
    if (!index.observed('categories/' + category + '/objects', true)) fail('INDEX_PENDING');
  }
  return { items, status: conflict ? 'conflict' : 'ok', truncated, excluded, verify };
}

// Match the index's multiline ATX syntax. U+2028 and U+2029 each need
// three UTF-8 bytes. Passage order disambiguates repeated display labels.
function headingCuts(db, project) {
  const earlier = db.prepare(`SELECT 1 FROM passages WHERE project=? AND id=? AND part=?
    AND kind='heading' AND rowid<? ORDER BY rowid DESC LIMIT 1 OFFSET ?`);
  const later = db.prepare(`SELECT 1 FROM passages WHERE project=? AND id=? AND part=?
    AND kind='heading' AND rowid>? LIMIT 1`);
  return ({ id, kind, part, source }, chunk, prev, next, quote) => {
    if (prev && !/[\r\n\u2028\u2029]$/.test(Buffer.from(prev).toString())) {
      const marker = /^ {0,3}#{1,6}[ \t]+([^\r\n]+)/.exec(chunk.toString());
      // The first heading starts mid-line. For a dependent body, skip
      // its owner and check whether there was an earlier heading too.
      if (marker) {
        const owner = kind === 'body' && marker[1].trim() ? 1 : 0;
        if (!earlier.get(project, id, part, source, owner)) return true;
      }
    }
    if (kind !== 'heading' || !next || /^[\r\n\u2028\u2029]/.test(Buffer.from(next).toString())) return false;
    const text = chunk.toString();
    for (const hit of text.matchAll(/^ {0,3}#{1,6}[ \t]+([^\r\n]+)/gm)) {
      if (hit.index + hit[0].length === text.length && hit[1].trim() && !/[\u2028\u2029]$/.test(hit[1])) {
        // An oversized terminal label may have produced no indexed row.
        const label = hit[1].replace(/[ \t]+#+[ \t]*$/, '').trim();
        return label === quote && !later.get(project, id, part, source);
      }
    }
    return false;
  };
}

function lexical(index, access, source, q, query) {
  const parsed = lexicalFilters.safeParse(q.filters ?? {});
  if (!parsed.success) fail('INVALID_QUERY');
  const { grant, project, db } = access;
  const { category, tags } = parsed.data;
  if (!grant.categories.length || category && !grant.category(category)) return insufficient();
  if (category && !grant.field('category') || tags?.length && !grant.field('tags')) return insufficient(true);
  const result = rankedPassages(access, parsed.data, query, index.generation.fts5);
  const passage = db.prepare('SELECT value FROM passages WHERE rowid=?');
  const label = db.prepare(`SELECT value FROM passages WHERE project=? AND id=? AND rowid<?
    AND kind='heading' ORDER BY rowid DESC LIMIT 1`);
  const facet = db.prepare(`SELECT f.origin,e.category FROM facets f JOIN entities e ON e.id=f.id
    WHERE f.project=? AND f.id=? AND f.field=? AND f.explicit=1`);
  const clipped = headingCuts(db, project);
  const edges = db.prepare(`SELECT text,
    (SELECT substr(p.text,-3) FROM chunks p WHERE p.project=c.project AND p.id=c.id AND p.part=c.part-1) AS prev,
    (SELECT substr(n.text,1,3) FROM chunks n WHERE n.project=c.project AND n.id=c.id AND n.part=c.part+1) AS next
    FROM chunks c WHERE project=? AND id=? AND part=?`);
  const items = [];
  let truncated = result.truncated;
  for (const row of result.rows) {
    const { id, kind, field, part } = row;
    const bytes = Buffer.from(passage.get(row.source).value);
    const quote = bytes.toString('utf8');
    let heading = kind === 'heading' ? quote : row.heading;
    // The search snippet and the physical chunk boundary can both split a
    // condition. Cite a whole authored passage or omit it altogether.
    if (kind === 'body' || kind === 'heading') {
      const { text, prev, next } = edges.get(project, id, part);
      const chunk = Buffer.from(text.buffer, text.byteOffset, text.byteLength);
      const cut = kind === 'body' && (prev && bytes.equals(chunk.subarray(0, bytes.length)) ||
        next && bytes.equals(chunk.subarray(-bytes.length)));
      if (cut || clipped(row, chunk, prev, next, quote)) {
        truncated = true;
        continue;
      }
      // Search stores at most 256 display characters on the body row.
      if (kind === 'body' && heading && Array.from(heading).length === 256) {
        const full = label.get(project, id, row.source);
        const text = full && Buffer.from(full.value).toString('utf8');
        if (!text?.startsWith(heading)) {
          truncated = true;
          continue;
        }
        heading = text;
      }
    }
    const binding = kind === 'attribute' && facet.get(project, id, field);
    if (kind === 'attribute' && !binding) fail('INDEX_PENDING');
    const item = binding ? source.citation(id, quote, heading, field, binding.origin, binding)
      : source.citation(id, quote, heading, undefined, kind);
    if (part >= 0) item.part = part;
    items.push(item);
  }
  return { items, status: 'ok', truncated };
}

function context(index, scope, input, tokenizers) {
  const parsed = request.safeParse(input);
  if (!parsed.success) fail('INVALID_QUERY');
  const q = parsed.data;
  const query = parseSearch(q.text);
  const tokenizer = q.receiver && tokenizers?.get(q.receiver);
  return readScope(index, scope, access => {
    const source = sources(index, access);
    const config = index.header(access.project).evidence;
    let result;
    if (config === undefined) result = lexical(index, access, source, q, query);
    else {
      const map = mapping.safeParse(config);
      result = map.success ? policy(index, access, source, map.data, q, query) : insufficient(true);
    }
    const budget = fitEvidence(result.items, tokenizer?.id === q.receiver ? tokenizer : undefined, q.maxTokens);
    const truncated = !!result.truncated || budget.truncated;
    const excluded = !!result.excluded || budget.evidence.some(item => !item.path || !item.origin);
    const status = result.status === 'ok' && !budget.evidence.length ? 'insufficient_evidence' : result.status;
    source.verify(budget.evidence);
    result.verify?.();
    return { status, ...budget, revision: access.revision, next: null, truncated, excluded,
      complete: status !== 'insufficient_evidence' && status !== 'clarify' && !truncated && !excluded };
  }, null, 'search');
}

module.exports = { context, contextFields };
