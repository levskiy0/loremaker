const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { pathFor, formatDoc } = require('./document.cjs');
const { compileSchema } = require('./schema.cjs');
const { isId, isMap, splitPath, childField, targetError } = require('./value.cjs');
const { checkAssetRemovals } = require('../assets/library.cjs');

const definitions = new Set(['project', 'category', 'field', 'type', 'relation']);
const privateChanges = new WeakMap();
const reviews = new WeakMap();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

// Only the original successful preview carries an installable change set. Never
// serialize payloads into the review or give out aliases to the retained bytes.
function changesFor(diff) {
  const changes = privateChanges.get(diff);
  if (!changes) fail('UNREVIEWED_PATCH');
  return changes.map(change => {
    // Avoid a pooled backing store shared with other host records.
    const bytes = change.bytes && Buffer.alloc(change.bytes.length);
    if (bytes) change.bytes.copy(bytes);
    return { ...change, bytes };
  });
}

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const field of Object.values(value)) freeze(field);
    Object.freeze(value);
  }
  return value;
}

function report(base, { offset = 0, limit = 50 }) {
  offset = Number.isSafeInteger(offset) ? Math.max(0, offset) : 0;
  limit = Number.isSafeInteger(limit) ? Math.min(100, Math.max(1, limit)) : 50;
  const counts = { affected: 0, needsReview: 0, missingRequired: 0, brokenShortcuts: 0, review: 0, blocking: 0 };
  const preview = [], review = [], blocking = [];
  const digest = createHash('sha256');
  function record(kind, entry, page, start) {
    digest.update(JSON.stringify([kind, entry]));
    const index = counts[kind]++;
    if (index >= start && page.length < limit) page.push(entry);
  }
  return {
    impact(ref) { record('affected', ref, preview, offset); },
    block(issue) { record('blocking', issue, blocking, 0); },
    review(issue) {
      if (issue.code === 'BROKEN_SHORTCUT') counts.brokenShortcuts++;
      else if (issue.code === 'MISSING_REQUIRED') counts.missingRequired++;
      else counts.needsReview++;
      record('review', issue, review, offset);
    },
    finish(changes) {
      const touchedPaths = changes.map(c => c.path);
      const expectedHashes = Object.fromEntries(changes.map(c => [c.path, c.expectedHash]));
      const hashes = changes.map(c => [c.path, c.expectedHash, c.hash]);
      const reviewId = digest.update(JSON.stringify([base, hashes])).digest('hex');
      const diff = freeze({ base, reviewId, touchedPaths, expectedHashes, counts, preview, review, blocking });
      if (!counts.blocking) privateChanges.set(diff, changes);
      return diff;
    }
  };
}

const operationKeys = {
  put: ['doc'], move: ['id', 'category', 'parent'], remove: ['id', 'acknowledgeBrokenShortcuts']
};

// Coalesce operations in order. Validation, usages and file moves all see the
// final project, irrespective of the order of writes to different documents.
function stage(catalog, ops) {
  if (!Array.isArray(ops)) fail('INVALID_OP');
  const docs = new Map(), acknowledgments = new Set();
  const get = id => docs.has(id) ? docs.get(id) : catalog.get(id);
  for (const op of ops) {
    if (!isMap(op) || typeof op.op !== 'string' || !Object.hasOwn(operationKeys, op.op) ||
        Object.keys(op).some(k => k !== 'op' && !operationKeys[op.op].includes(k))) fail('INVALID_OP');
    const id = op.op === 'put' ? op.doc?.id : op.id;
    if (!isId(id)) fail('INVALID_ID');
    const old = get(id);
    acknowledgments.delete(id);
    if (op.op === 'put') {
      const previous = old ?? catalog.get(id);
      if (previous && previous.kind !== op.doc.kind) fail('KIND_CHANGE');
      formatDoc(op.doc);
      docs.set(id, op.doc);
    } else if (!old) fail('UNKNOWN_ID');
    else if (op.op === 'remove') {
      if (old.kind === 'project') fail('MANIFEST');
      if (op.acknowledgeBrokenShortcuts !== undefined) {
        if (old.kind !== 'sheet' || typeof op.acknowledgeBrokenShortcuts !== 'boolean') fail('INVALID_OP');
        if (op.acknowledgeBrokenShortcuts) acknowledgments.add(id);
      }
      docs.set(id, undefined);
    } else {
      if (old.kind !== 'entity' || !isId(op.category) || (op.parent !== null && !isId(op.parent))) fail('INVALID_OP');
      const moved = { ...old, category: op.category };
      if (op.parent === null) delete moved.parent;
      else moved.parent = op.parent;
      docs.set(id, moved);
    }
  }
  return { docs, acknowledgments, get };
}

function fileChanges(catalog, docs) {
  const changes = [];
  function add(path, existing, bytes) {
    const expectedHash = catalog.hash(path);
    const validHash = typeof expectedHash === 'string' && /^[a-f0-9]{64}$/.test(expectedHash);
    if (existing ? !validHash : expectedHash !== null) fail('PATH_CONFLICT');
    const hash = bytes && sha(bytes);
    if (hash !== expectedHash) changes.push({ path, expectedHash, hash, bytes });
  }
  for (const [id, doc] of docs) {
    const old = catalog.get(id);
    const before = old && pathFor(old);
    const after = doc && pathFor(doc);
    if (before && before !== after) add(before, true, null);
    if (after) add(after, before === after, formatDoc(doc));
  }
  return changes.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

function projection(catalog, staged) {
  const { docs, get } = staged;
  const table = new Map();
  let projectId = catalog.projectId;
  function include(doc) {
    if (doc.kind === 'project') {
      if (projectId && doc.id !== projectId) fail('MANIFEST');
      projectId = doc.id;
    }
    if (table.has(doc.id)) fail('DUPLICATE_ID');
    table.set(doc.id, doc);
  }
  for (const doc of catalog.definitions()) if (!docs.has(doc.id)) include(doc);
  let schemaEdit = false, ancestryEdit = false;
  for (const [id, doc] of docs) {
    const old = catalog.get(id);
    if (definitions.has(doc?.kind)) include(doc);
    if (definitions.has(doc?.kind ?? old?.kind)) schemaEdit = true;
    if (old?.kind === 'category' && doc?.parent !== old.parent) ancestryEdit = true;
  }
  if (!isId(projectId)) fail('MANIFEST');
  const schema = compileSchema(table.values());
  const ref = id => ({ project: projectId, id });
  const view = {
    projectId, get,
    getRef: r => catalog.getRef?.(r),
    unmounted: project => catalog.unmounted?.(project),
    *children(id) {
      for (const child of catalog.children(id)) if (!docs.has(child.id)) yield child;
      for (const d of docs.values()) if (d?.kind === 'entity' && d.parent === id) yield d;
    },
    *usages(id) {
      for (const r of catalog.usages(id)) if (!docs.has(r.id)) yield r;
      for (const d of docs.values()) if (d?.kind === 'entity' && d.category === id) yield ref(d.id);
    }
  };
  // The old unique index may omit rows whose inherited values just changed.
  if (catalog.uniqueCandidates && !schemaEdit) {
    view.uniqueCandidates = function* (...args) {
      for (const r of catalog.uniqueCandidates(...args)) if (!docs.has(r.id)) yield r;
      for (const d of docs.values()) if (d?.kind === 'entity') yield ref(d.id);
    };
  }
  return { ...staged, catalog, schema, view, ref, ancestryEdit };
}

function hasField(schema, target, path) {
  const [key, ...rest] = splitPath(path);
  const owner = target.kind === 'relation' ? schema.relations.get(target.id)
    : schema.categories.get(target.kind === 'entity' ? target.category : target.id);
  let field = owner?.fields.get(key);
  for (const part of rest) {
    if (!field) return false;
    field = childField(field, part);
  }
  return !!field;
}

// Saved expressions can be extended by the same host extractor that feeds
// usages(). Read structured metadata only. Article text is never a dependency.
function* references(doc, catalog, projectId) {
  if (catalog.references) yield* catalog.references(doc);
  if (doc.kind === 'entity' || definitions.has(doc.kind) && doc.kind !== 'project') return;
  // Match a shortcut to the same sheet, link and destination. Consume each
  // match once so a second copy cannot inherit the original's review state.
  const prior = doc.kind === 'sheet' && Array.isArray(doc.links) && catalog.get(doc.id)?.links;
  if (doc.kind === 'sheet' && Array.isArray(doc.links)) {
    const seen = new Set();
    for (const link of doc.links) {
      if (link?.id === undefined) continue;
      if (seen.has(link.id)) fail('DUPLICATE_SHORTCUT');
      seen.add(link.id);
    }
  }
  const destinations = { to: new Map(), focus: new Map() };
  if (Array.isArray(prior)) {
    for (const link of prior) if (isId(link?.id)) {
      destinations.to.set(link.id, link.to);
      if (link.focus) destinations.focus.set(link.id, link.focus);
    }
  }
  function retainedShortcut(path, value) {
    if (!Array.isArray(prior) || path.length !== 3 || path[0] !== 'links' ||
        !Object.hasOwn(destinations, path[2]) || Object.keys(value).length !== 2) return false;
    const link = doc.links[path[1]];
    // Without an ID only an unchanged link in its original slot can match.
    if (link.id === undefined) return isDeepStrictEqual(prior[path[1]], link);
    return isDeepStrictEqual(destinations[path[2]].get(link.id), value) && destinations[path[2]].delete(link.id);
  }
  function* visit(value, path) {
    if (!value || typeof value !== 'object') return;
    if (isId(value.project) && isId(value.id)) {
      yield { project: value.project, id: value.id, shortcut: retainedShortcut(path, value) && path[2] };
    }
    if (isId(value.category)) yield { project: projectId, id: value.category, field: value.field };
    for (const [key, child] of Object.entries(value)) yield* visit(child, [...path, key]);
  }
  if (doc.kind === 'sheet') {
    for (const id of [doc.cohort, doc.drawing?.relation]) if (isId(id)) yield { project: projectId, id };
  }
  yield* visit(doc, []);
}

function checkUse(ctx, result, source, targetId, field, shortcut) {
  const target = ctx.get(targetId);
  const issue = { ref: ctx.ref(source.id), file: pathFor(source), path: typeof field === 'string' ? field : targetId };
  if (target?.kind === 'proposal') {
    result.block({ ...issue, code: 'REFERENCED' });
  } else if (!target) {
    if (source.kind === 'sheet' && shortcut && field === undefined &&
        (shortcut === 'focus' || ctx.acknowledgments.has(targetId) || !ctx.catalog.get(targetId))) {
      result.review({ ...issue, code: 'BROKEN_SHORTCUT' });
    } else result.block({ ...issue, code: 'REFERENCED' });
  } else if (field !== undefined && (typeof field !== 'string' || !hasField(ctx.schema, target, field))) {
    result.block({ ...issue, code: 'REFERENCED_FIELD' });
  }
}

function impacted(ctx, result) {
  const { catalog, docs, get, view } = ctx;
  const ids = new Set(docs.keys());
  // Iterating a Set visits newly discovered users once. Retain IDs only,
  // including when a single definition has hundreds of thousands of users.
  for (const id of ids) {
    const doc = get(id);
    const old = docs.has(id) ? catalog.get(id) : doc;
    const moved = doc?.kind === 'entity' && old && (old.category !== doc.category || ctx.ancestryEdit);
    // A missing shortcut target can still have users. A draft reserves
    // its ID but cannot become the destination of a published reference.
    const published = doc && doc.kind !== 'proposal';
    if (published && (!definitions.has(doc.kind) || doc.kind === 'project') && !moved) continue;
    for (const r of catalog.usages(id)) {
      if (r.project !== view.projectId || docs.has(r.id)) continue;
      ids.add(r.id);
      if (published && r.field === undefined) continue;
      const source = get(r.id);
      if (source.kind === 'sheet' && r.field === undefined) {
        // A single reverse-index row may represent several shortcuts and
        // ordinary references. Apply the acknowledgment to each use separately.
        let matched = false;
        for (const use of references(source, catalog, view.projectId)) {
          if (use.project !== view.projectId || use.id !== id || use.field !== undefined) continue;
          matched = true;
          checkUse(ctx, result, source, id, use.field, use.shortcut);
        }
        if (matched) continue;
      }
      checkUse(ctx, result, source, id, r.field, false);
    }
  }
  return ids;
}

// Compare individual incompatible values, even inside maps and reordered
// relation arrays. A changed invalid value cannot inherit an old diagnostic.
function valueIssue(doc, issue) {
  const path = splitPath(issue.path);
  let raw = doc.attributes;
  let scope = [doc.category];
  if (issue.source === 'relations') {
    const edge = doc.relations[path[1]];
    scope = [edge.type, edge.id];
    raw = edge;
    path.splice(0, 2);
  }
  for (const key of path) raw = raw != null && Object.hasOwn(raw, key) ? raw[key] : undefined;
  return [JSON.stringify([scope, path, issue.code]), raw];
}

function reviewable(issue) {
  return ['NEEDS_REVIEW', 'MISSING_REQUIRED', 'TARGET_TYPE'].includes(issue.code);
}

function validateEntity(ctx, result, doc) {
  const { schema, view, catalog } = ctx;
  const old = ctx.docs.has(doc.id) ? catalog.get(doc.id) : doc;
  const options = { withSource: true };
  let original;
  for (const issue of schema.validate(doc, view, options)) {
    if (issue.code === 'UNRESOLVED_REFERENCE') continue;
    const item = { ...issue, file: pathFor(doc), ref: ctx.ref(doc.id) };
    if (old && reviewable(issue)) {
      // Only a definition change may introduce review. Apply the projected
      // schema to the original values and original reference targets first.
      original ??= new Map(schema.validate(old, catalog, options).filter(reviewable).map(i => valueIssue(old, i)));
      const [key, value] = valueIssue(doc, issue);
      if (original.has(key) && isDeepStrictEqual(original.get(key), value)) {
        result.review(item);
        continue;
      }
    }
    result.block(item);
  }
}

// CompileSchema checks the structure and primitive values of defaults. Resolve
// their references here against the final document set, even for empty branches.
function checkDefaults(doc, ctx) {
  function check(def, value) {
    const type = typeof def === 'string' ? def : def.type;
    if (type === 'reference' && def.open && typeof value === 'string') return;
    if (type === 'reference') {
      ctx.onReference?.(value);
      const target = def.target ?? 'entity';
      const code = targetError(value, Array.isArray(target) ? target : [target],
        { schema: ctx.schema, catalog: ctx.view });
      if (code && code !== 'UNRESOLVED_REFERENCE') fail(code);
    } else if (type === 'list' || type === 'map') {
      for (const item of Object.values(value)) check(type === 'list' ? def.items : def.values, item);
    } else if (isMap(value)) {
      const descriptor = type && type !== 'composite' ? ctx.get(type) : def;
      for (const f of descriptor.attributes ?? []) if (Object.hasOwn(value, f.key)) check(f, value[f.key]);
    }
  }
  function visit(def) {
    if (!isMap(def)) return;
    if (Object.hasOwn(def, 'default')) check(def, def.default);
    for (const field of def.attributes ?? []) visit(field);
    if (def.type === 'list') visit(def.items);
    if (def.type === 'map') visit(def.values);
  }
  visit(doc);
}

// Validate existing headers directly. Nothing here formats a replacement,
// binds an installable diff or retains the articles for a later review.
function validateStored(doc, schema, catalog, result, onValue) {
  const ctx = {
    schema, catalog, view: catalog, get: id => catalog.get(id), acknowledgments: new Set(),
    onReference: result.use,
    ref: id => ({ project: schema.projectId, id })
  };
  if (doc.kind === 'entity') {
    for (const issue of schema.validate(doc, catalog, { withSource: true, onValue, onReference: result.use })) {
      if (issue.code === 'UNRESOLVED_REFERENCE') continue;
      const item = { ...issue, file: pathFor(doc), ref: ctx.ref(doc.id) };
      if (reviewable(issue)) result.review(item);
      else result.block(item);
    }
  } else if (definitions.has(doc.kind) && doc.kind !== 'project') {
    checkDefaults(doc, ctx);
  } else {
    for (const use of references(doc, catalog, schema.projectId)) {
      if (use.project === schema.projectId) checkUse(ctx, result, doc, use.id, use.field, use.shortcut);
      result.use(use);
    }
  }
}

async function previewPatch(catalog, base, ops, options = {}) {
  const result = report(base, options);
  let changes = [], projectId;
  try {
    if (typeof base !== 'string' || catalog.revision !== base) fail('STALE_BASE');
    const staged = stage(catalog, ops);
    const ctx = projection(catalog, staged);
    projectId = ctx.view.projectId;
    changes = fileChanges(catalog, staged.docs);
    checkAssetRemovals(ctx, result);
    for (const id of impacted(ctx, result)) {
      const doc = ctx.get(id);
      result.impact(ctx.ref(id));
      if (!doc) continue;
      if (doc.kind === 'entity') validateEntity(ctx, result, doc);
      if (definitions.has(doc.kind) && doc.kind !== 'project') checkDefaults(doc, ctx);
      if (ctx.docs.has(id)) {
        for (const use of references(doc, catalog, ctx.view.projectId)) {
          if (use.project === ctx.view.projectId) checkUse(ctx, result, doc, use.id, use.field, use.shortcut);
        }
      }
    }
    if (catalog.revision !== base) fail('STALE_BASE');
  } catch (error) {
    if (!error.code || error.code === 'ERR_SQLITE_ERROR' && [11, 26].includes(error.errcode & 255)) throw error;
    result.block({ code: error.code, message: error.message });
  }
  const diff = result.finish(changes);
  if (privateChanges.has(diff)) reviews.set(diff, { catalog, projectId, ops: structuredClone(ops) });
  return diff;
}

// The writer calls this while holding the project lock. Neither operations nor
// the catalog behind a review cross the host boundary.
async function verifyReview(diff) {
  const review = reviews.get(diff);
  if (!review) fail('UNREVIEWED_PATCH');
  const { catalog, projectId, ops } = review;
  const fresh = await previewPatch(catalog, diff.base, ops);
  if (fresh.reviewId !== diff.reviewId || reviews.get(fresh)?.projectId !== projectId) fail('CONFLICT');
  return { projectId, checkBase() { if (catalog.revision !== diff.base) fail('CONFLICT'); } };
}

module.exports = { previewPatch, changesFor, verifyReview, validateStored };
