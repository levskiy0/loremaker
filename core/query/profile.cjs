// Owner-configured local principals, and the scoped catalog reads they need.
// Grants live in private host state. Nothing in a project can create one.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { timingSafeEqual } = require('node:crypto');
const { z } = require('zod');
const { parseDoc } = require('../v2/document.cjs');
const { isId, splitPath } = require('../v2/value.cjs');
const { read, sha } = require('../v2/recovery.cjs');
const { readScope, continuation, fail } = require('./access.cjs');
const { summaries } = require('./page.cjs');

// A role fixes its operations. Configuration can never add approval.
const roles = { support: ['read'], planner: ['read', 'plan', 'propose'] };
const list = z.union([z.literal('*'), z.array(z.string().min(1))]);
const entry = z.strictObject({
  role: z.enum(Object.keys(roles)).optional(), token: z.string().min(32).max(256).optional(),
  epoch: z.int().nonnegative().optional(), allowedCategories: list, allowedFields: list, audiences: list,
  allowedDocuments: z.array(z.string().refine(isId)).optional()
});

function profilesFile() {
  return path.join(process.env.LORE_STATE_DIR || path.join(os.homedir(), '.lore', 'state'), 'profiles.json');
}

// Read on every call, so removal, narrowing and token rotation apply at once.
function configured(input) {
  const root = fs.realpathSync.native(input);
  const file = fs.realpathSync.native(profilesFile());
  if (file.startsWith(root + path.sep)) fail('ACCESS_DENIED');
  const all = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { root, entries: Object.hasOwn(all, root) ? all[root] : {} };
}

function profile(name, input) {
  try {
    const { root, entries } = configured(input);
    if (!Object.hasOwn(entries, name)) fail('ACCESS_DENIED');
    const value = entry.parse(entries[name]);
    const role = value.role ?? name;
    if (!Object.hasOwn(roles, role)) fail('ACCESS_DENIED');
    const project = parseDoc('project.md', read(path.join(root, 'project.md')).bytes).id;
    const scope = {
      principal: 'profile:' + name, epoch: value.epoch ?? 0, roots: { [project]: root }, operations: [...roles[role]],
      allowedCategories: value.allowedCategories, allowedFields: value.allowedFields, audiences: value.audiences
    };
    if (value.allowedDocuments) scope.allowedDocuments = { [project]: value.allowedDocuments };
    return scope;
  } catch { fail('ACCESS_DENIED'); }
}

function profileForToken(token, input) {
  const digest = value => Buffer.from(sha(value));
  try {
    const presented = digest(token);
    for (const [name, value] of Object.entries(configured(input).entries)) {
      if (typeof value?.token === 'string' && value.token.length >= 32 &&
          timingSafeEqual(digest(value.token), presented)) return name;
    }
  } catch { /* No readable grant means no principal. */ }
}

// Categories on the first page, then sheets with their direct navigation
// links. No totals: a count would describe records the caller cannot see.
function describe(index, scope, { cursor, limit = 20 }) {
  return readScope(index, scope, context => {
    const { project, db, grant, revision } = context;
    const resume = continuation(context, ['describe', limit], cursor);
    const ref = id => ({ project, id });
    const title = context.document(project) && grant.field('name') && index.header(project).name;
    const result = { revision, project, ...title && { title }, categories: [], sheets: [], sheetLinks: [] };
    let truncated = false;
    if (!resume.state) {
      for (const { id } of db.prepare("SELECT id FROM documents WHERE project=? AND kind='category' ORDER BY id").iterate(project)) {
        if (!context.document(id)) continue;
        if (result.categories.length === 100) { truncated = true; break; }
        const { name, parent } = index.header(id);
        const item = { ref: ref(id) };
        if (grant.field('name')) item.name = name;
        if (parent && grant.field('parent') && context.document(parent)) item.parent = parent;
        result.categories.push(item);
      }
    }
    let after = resume.state?.after ?? '', next = null;
    for (const { id } of db.prepare("SELECT id FROM documents WHERE project=? AND kind='sheet' AND id>? ORDER BY id")
      .iterate(project, after)) {
      if (!context.document(id)) continue;
      if (result.sheets.length === limit) { next = resume.next({ after }); break; }
      const doc = index.header(id);
      result.sheets.push({ ref: ref(id), ...grant.field('name') && { name: doc.name ?? id } });
      after = id;
      for (const link of grant.field('links') && Array.isArray(doc.links) ? doc.links : []) {
        const target = link?.to?.id;
        if (link?.to?.project !== project || !isId(target) || !context.document(target)) continue;
        if (result.sheetLinks.length === 200) { truncated = true; break; }
        result.sheetLinks.push({ sheet: id, ...isId(link.id) && { id: link.id }, target });
      }
    }
    return { ...result, next, truncated, complete: !next && !truncated };
  }, cursor);
}

// One entity with its resolved scalar attributes. Facets hold only values
// that passed validation, and never nested references.
function object(index, scope, { ref }) {
  return readScope(index, scope, context => {
    const { project, db, grant, revision } = context;
    if (ref.project !== project) fail('ACCESS_DENIED');
    if (!context.entity(ref.id)) fail('NOT_FOUND');
    const attributes = [];
    let truncated = false, bytes = 0;
    for (const row of db.prepare('SELECT field,origin,type,text,number,explicit FROM facets WHERE project=? AND id=? ORDER BY field')
      .iterate(project, ref.id)) {
      if (!grant.attribute(splitPath(row.field)[0])) continue;
      const value = row.type === 'boolean' ? !!row.number : row.text ?? row.number;
      const item = { field: row.field, value, explicit: !!row.explicit };
      if (grant.field('category') && context.document(row.origin)) item.origin = row.origin;
      bytes += Buffer.byteLength(JSON.stringify(item));
      if (attributes.length === 200 || bytes > 256 * 1024) { truncated = true; break; }
      attributes.push(item);
    }
    const item = summaries(context)(ref.id), { description } = index.header(ref.id);
    if (description && grant.field('description')) item.description = description;
    return { revision, item, attributes, truncated };
  });
}

module.exports = { profile, profileForToken, describe, object, roles };
