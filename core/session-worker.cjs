// One reader owns the TEMP projections and cursors for a root. A separate,
// short-lived editor owns the original diff and can do large validations
// without blocking the renderer or competing with the reader's heap limit.
const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');
const path = require('node:path');
const { fingerprint } = require('./v2/recovery.cjs');
const { rootEntry } = require('./index/paths.cjs');
const { isCorrupt, openIndex, sessionCache } = require('./index/store.cjs');
const { readScope, compileScope, issue, fail } = require('./query/access.cjs');
const { page, folders, section, summaries, locateChild, rowLinks } = require('./query/page.cjs');
const { members, validateCohort } = require('./query/cohort.cjs');
const { aggregate } = require('./query/aggregate.cjs');
const { editFields, faces } = require('./query/edit-fields.cjs');
const { definitions, definitionFields, canReadDefinitions } = require('./query/definitions.cjs');
const profiles = require('./query/profile.cjs');
const planning = require('./planning/tasks.cjs');
const proposals = require('./planning/proposals.cjs');
const { search } = require('./search/lexical.cjs');
const { context } = require('./search/evidence.cjs');
const { neighbors, impact, links, around } = require('./query/graph.cjs');
const { schemaWindow } = require('./query/schema-graph.cjs');
const { assetReads } = require('./assets/library.cjs');
const { sheetReads } = require('./workspace/sheets.cjs');
const { previewPatch, changesFor } = require('./v2/patch.cjs');
const { commitPatch, ownsReview, revised } = require('./v2/commit.cjs');
const domains = [
  require('./templates/apply.cjs'),
  require('./scenarios/definition.cjs'),
  require('./scenarios/run.cjs'),
  require('./progression/tree.cjs')
];
const { widgetData, dashboards, dashboard, documentVersion } = require('./ops/widgets.cjs');

const { root, cacheDir, project, editor } = workerData;
const index = openIndex(cacheDir, root, editor ? sessionCache.editor : sessionCache.reader);
if (index.root !== root || index.projectId !== project) fail('ACCESS_DENIED');

// Atomic saves can report just a directory. Check the immediate entries of
// directories on the journal paths, without loading Markdown or
// scanning unrelated subtrees. Only the journal can account for a change to
// a touched file, a new directory on its path, or a hidden staging file.
function unchangedSiblings(paths) {
  const files = new Set(paths), dirs = new Set();
  for (const file of files) {
    for (let dir = path.posix.dirname(file); dir !== '.'; dir = path.posix.dirname(dir)) dirs.add(dir);
  }
  if (files.has('project.md')) dirs.add('');
  const original = index.db.prepare('SELECT identity,directory FROM files WHERE path=?');
  for (const dir of dirs) {
    const folder = path.join(root, dir);
    const old = original.get(dir);
    const stat = fs.lstatSync(folder, { throwIfNoEntry: false });
    if (!stat && !old) continue;
    if (!stat?.isDirectory() || fs.realpathSync.native(folder) !== folder) return false;
    const before = fingerprint(folder);
    if (old && (!old.directory || before.id !== old.identity)) return false;
    let remaining = index.entryCount(dir);
    for (const file of files) {
      if (path.posix.dirname(file) === (dir || '.') && original.get(file)) remaining--;
    }
    const stream = fs.opendirSync(folder);
    try {
      for (let item; (item = stream.readSync());) {
        if (item.name.startsWith('.') || (!dir && !rootEntry(item.name))) continue;
        if (item.isSymbolicLink() || item.name.includes('\\')) return false;
        if (!item.isDirectory() && !item.name.endsWith('.md')) continue;
        const key = dir ? dir + '/' + item.name : item.name;
        if (files.has(key)) continue;
        if (dirs.has(key)) {
          if (!item.isDirectory()) return false;
          if (original.get(key)) remaining--;
        } else {
          if (!index.observed(key, true)) return false;
          remaining--;
        }
      }
    } finally { stream.closeSync(); }
    const after = fingerprint(folder);
    if (remaining !== 0 || before.id !== after.id || before.changed !== after.changed) return false;
  }
  return true;
}

let scope, owner, review, request;
index.guard(revision => {
  if (request?.revision !== revision) return false;
  if (!ownsReview(root)) return true;
  // Recheck the grant and watcher observations under the lock, including
  // the last check before installation. Never block the host thread.
  // Recheck on the host after walking siblings. A new directory hint
  // during that walk invalidates its result. Fail closed on a busy source.
  let verified = request.verified ?? 0;
  for (let pass = 0; pass < 3; pass++) {
    const gate = new Int32Array(new SharedArrayBuffer(8));
    parentPort.postMessage({ gate, verified });
    Atomics.wait(gate, 0, 0, 5000);
    const permission = Atomics.load(gate, 0);
    if (permission === 1) {
      request.verified = verified;
      return true;
    }
    if (permission !== 2) return false;
    try { if (!unchangedSiblings(request.paths)) return false; }
    catch (error) {
      if (isCorrupt(error)) throw error;
      return false;
    }
    verified = Atomics.load(gate, 1);
  }
  return false;
});

function lookup(ref) {
  return readScope(index, scope, context => {
    if (ref.project !== project) fail('ACCESS_DENIED');
    if (!context.document(ref.id)) fail('NOT_FOUND');
    const header = index.header(ref.id);
    const { grant, revision } = context;
    const item = header.kind === 'entity' ? summaries(context)(ref.id) : { ref };
    item.kind = header.kind;
    if (grant.field('name') && typeof header.name === 'string') item.name = header.name;
    const result = { revision, item };
    // A raw header can include arbitrary nested references, hidden fields
    // and links. Only an unrestricted editor gets that representation.
    if (canReadDefinitions(grant, scope)) {
      result.header = header;
      result.file = context.db.prepare('SELECT path FROM documents WHERE id=?').get(ref.id).path;
    }
    return result;
  });
}

function read({ type, relay, ...params }) {
  if (Object.hasOwn(sheetReads, type)) return sheetReads[type](index, scope, params);
  if (Object.hasOwn(assetReads, type)) return assetReads[type](index, scope, params);
  switch (type) {
    case 'schemaWindow': return schemaWindow(index, scope, params);
    case 'editFields': return editFields(index, scope, params);
    case 'faces': return faces(index, scope, params);
    case 'describe': return profiles.describe(index, scope, params);
    case 'object': return profiles.object(index, scope, params);
    case 'plans': return planning.listPlans(index, scope, params);
    case 'planReady': return planning.readiness(index, scope, params.planId, params.cursor, params);
    case 'proposals': return proposals.listProposals(index, scope, params);
    case 'proposal': return proposals.readProposal(index, scope, params);
    case 'documents': return proposals.documents(index, scope, params);
    case 'definitionFields': return definitionFields(index, scope, params);
    case 'definitions': return definitions(index, scope, params);
    case 'search': return search(index, scope, params, relay);
    case 'context': return context(index, scope, params);
    case 'members': return members(index, scope, params.cohort, params.cursor, params.limit);
    case 'aggregate': return aggregate(index, scope, params.view);
    case 'widget': return widgetData(index, scope, params.widget, params);
    case 'dashboards': return dashboards(index, scope, params.cursor);
    case 'dashboard': return dashboard(index, scope, params.ref);
    case 'version': return documentVersion(index, scope, params.ref);
    case 'rowLinks': return rowLinks(index, scope, params.parents);
    case 'links': return links(index, scope, params.ids);
    case 'around': return around(index, scope, params);
    case 'locateChild': {
      const { ref, ...options } = params;
      return locateChild(index, scope, ref, options);
    }
    case 'folders': return folders(index, scope);
    case 'page': return page(index, scope, params);
    case 'get': return lookup(params.ref);
    case 'section': return section(index, scope, params.ref, params.cursor ?? 0, relay);
    case 'neighbors': return neighbors(index, scope, params);
    case 'impact': return impact(index, scope, params.ref, params.cursor);
    case 'warm':
      compileScope(scope, index, params.stage);
      return;
    default: {
      const domain = domains.find(d => Object.hasOwn(d.queries, type));
      if (!domain) fail('INVALID_QUERY');
      return domain.read(index, scope, type, params);
    }
  }
}

async function write({ type, ops, reviewId, offset, limit, predict }) {
  if (type === 'preview') {
    review = undefined;
    for (const change of ops) {
      if (change?.op === 'put' && change.doc?.kind === 'cohort') validateCohort(change.doc);
    }
    const diff = await index.read(() => previewPatch(index, request.revision, ops, { offset, limit }));
    if (!diff.counts.blocking) review = diff;
    // Validation errors may include local paths. Only typed issue data crosses.
    return { ...diff, blocking: diff.blocking.map(({ message, ...issue }) => issue),
      ...predict && !diff.counts.blocking && { resultRevision: revised(diff.base, changesFor(diff)) } };
  }
  if (type !== 'commit' || !review || review.reviewId !== reviewId) fail('UNREVIEWED_PATCH');
  const diff = review;
  review = undefined;
  if (diff.base !== request.revision) fail('STALE_BASE');
  request.paths = diff.touchedPaths;
  const receipt = await commitPatch(root, diff);
  return { receipt, paths: diff.touchedPaths, verified: request.verified };
}

parentPort.on('message', async message => {
  if (message.close) {
    index.close();
    parentPort.close();
    return;
  }
  try {
    request = message;
    index.held = message.held;
    if (owner !== message.owner) {
      review = undefined;
      if (!editor) scope = issue(message.scope, message.owner);
      owner = message.owner;
    }
    const result = await (editor ? write(message.query) : read(message.query));
    if (message.query.relay?.next) result.relay = message.query.relay.next;
    parentPort.postMessage({ result });
  } catch (error) {
    parentPort.postMessage({ error: isCorrupt(error) ? 'INDEX_CORRUPT' : error.code || 'SESSION_FAILED' });
  } finally { request = undefined; }
});
