// One reader owns the TEMP projections and cursors for a root. A separate,
// short-lived editor owns the original diff and can do large validations
// without blocking the renderer or competing with the reader's heap limit.
const { parentPort, workerData } = require('node:worker_threads');
const { openIndex } = require('./index/store.cjs');
const { readScope, compileScope, fail } = require('./query/access.cjs');
const { page, section, summaries } = require('./query/page.cjs');
const { neighbors, impact } = require('./query/graph.cjs');
const { previewPatch } = require('./v2/patch.cjs');
const { commitPatch, ownsReview } = require('./v2/commit.cjs');

const { root, cacheDir, project, editor } = workerData;
const index = openIndex(cacheDir, root);
if (index.root !== root || index.projectId !== project) fail('ACCESS_DENIED');
index.db.exec(editor ? 'PRAGMA cache_size=-4096' : 'PRAGMA cache_size=-24576');

let scope, owner, review, request;
index.guard(revision => {
  if (request?.revision !== revision) return false;
  if (!ownsReview(root)) return true;
  // Recheck the live grant on the host inside the writer's lock, including
  // the last check before installation. Never block the host thread.
  const gate = new Int32Array(new SharedArrayBuffer(4));
  parentPort.postMessage({ gate });
  Atomics.wait(gate, 0, 0, 5000);
  return Atomics.load(gate, 0) === 1;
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
    if (!grant.restricted && grant.allFields && scope.operations.includes('preview')) result.header = header;
    return result;
  });
}

function read({ type, ...params }) {
  switch (type) {
    case 'page': return page(index, scope, params);
    case 'get': return lookup(params.ref);
    case 'section': return section(index, scope, params.ref, params.cursor ?? 0);
    case 'neighbors': return neighbors(index, scope, params);
    case 'impact': return impact(index, scope, params.ref, params.cursor);
    case 'warm':
      compileScope(scope, index, params.stage);
      return;
    default: fail('INVALID_QUERY');
  }
}

async function write({ type, ops, reviewId }) {
  if (type === 'preview') {
    review = undefined;
    const diff = await index.read(() => previewPatch(index, request.revision, ops));
    if (!diff.counts.blocking) review = diff;
    // Validation errors may include local paths. Only typed issue data crosses.
    return { ...diff, blocking: diff.blocking.map(({ message, ...issue }) => issue) };
  }
  if (type !== 'commit' || !review || review.reviewId !== reviewId) fail('UNREVIEWED_PATCH');
  const diff = review;
  review = undefined;
  if (diff.base !== request.revision) fail('STALE_BASE');
  const receipt = await commitPatch(root, diff);
  return { receipt, paths: diff.touchedPaths };
}

parentPort.on('message', async message => {
  if (message.close) {
    index.close();
    parentPort.close();
    return;
  }
  try {
    request = message;
    if (owner !== message.owner) {
      review = undefined;
      if (!editor) scope = compileScope(message.scope);
      owner = message.owner;
    }
    const result = editor ? await write(message.query) : read(message.query);
    parentPort.postMessage({ result });
  } catch (error) {
    parentPort.postMessage({ error: error.code || 'SESSION_FAILED' });
  } finally { request = undefined; }
});
