// Proposals are drafts in proposals/<id>.md. Queuing one publishes nothing.
const { randomUUID } = require('node:crypto');
const { z } = require('zod');
const { isId, isMap } = require('../v2/value.cjs');
const { parseDoc, pathFor } = require('../v2/document.cjs');
const { sha } = require('../v2/recovery.cjs');
const { readScope, continuation, fail } = require('../query/access.cjs');

const id = z.string().max(255).refine(isId);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const operation = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('put'), doc: z.looseObject({ lore: z.literal(2), kind: z.string(), id, body: z.string() }) }),
  z.strictObject({ op: z.literal('move'), id, category: id, parent: id.nullable() }),
  z.strictObject({ op: z.literal('remove'), id, acknowledgeBrokenShortcuts: z.boolean().optional() })
]);
const fields = {
  base: hash, project: id, ops: z.array(operation).min(1).max(100), rationale: z.string().trim().min(1).max(8192),
  assumptions: z.array(z.string().min(1).max(1024)).max(50).default([]),
  evidence: z.array(z.strictObject({
    ref: z.strictObject({ project: id, id }), quote: z.string().min(1).max(2048).optional(), revision: hash.optional()
  })).max(50).default([])
};
const request = z.strictObject(fields);
const opNames = new Set(['put', 'move', 'remove']);
const marker = '\n```json\n';
const target = op => op.op === 'put' ? op.doc.id : op.id;

// The same checks apply to a new request and to a draft read back from disk.
// Nothing here is trusted because it is already in the project folder.
function validate(input, project) {
  if (Array.isArray(input?.ops) && input.ops.some(op => !opNames.has(op?.op))) fail('INVALID_OP');
  const parsed = request.safeParse(input);
  if (!parsed.success) {
    // Extra keys try to claim an author, a state or an approval.
    fail(parsed.error.issues.some(i => i.code === 'unrecognized_keys' && !i.path.length) ? 'FORBIDDEN' : 'INVALID_QUERY');
  }
  if (input.project !== project) fail('FORBIDDEN');
  if (input.ops.some(op => op.op === 'put' && op.doc.kind === 'proposal')) fail('FORBIDDEN');
  if (Buffer.byteLength(JSON.stringify(input)) > 1024 * 1024) fail('INVALID_PROPOSAL');
  return { ...parsed.data, ops: input.ops };
}

function compose(payload) {
  const data = JSON.stringify(payload);
  const list = payload.assumptions.map(item => '- ' + item).join('\n');
  const body = payload.rationale + '\n\n' + (list && '## Assumptions\n\n' + list + '\n\n') +
    '## Proposal data\n' + marker + data + '\n```\n';
  return { body, digest: sha(data) };
}

function payloadOf(record) {
  const start = record.body.lastIndexOf(marker);
  const end = record.body.lastIndexOf('\n```');
  const data = start >= 0 && record.body.slice(start + marker.length, end);
  if (!data || sha(data) !== record.digest) fail('INVALID_PROPOSAL');
  const { principal, before, ...input } = JSON.parse(data);
  if (principal !== record.principal || !isMap(before)) fail('INVALID_PROPOSAL');
  return { ...validate(input, record.root), principal, before };
}

function reader(context, scope) {
  if (context.grant.restricted || !context.grant.allFields) fail('ACCESS_DENIED');
  return header => header?.state !== undefined &&
    (scope.operations.includes('commit') || header.principal === scope.principal);
}

function listProposals(index, scope, { cursor, limit = 50 } = {}) {
  return readScope(index, scope, context => {
    const { project, db, revision } = context;
    const own = reader(context, scope);
    const resume = continuation(context, ['proposals', limit], cursor);
    let after = resume.state?.after, next = null;
    const rows = db.prepare(`SELECT id,header,coalesce(header->>'created','') AS created FROM documents
      WHERE project=? AND kind='proposal' ${after ? "AND (coalesce(header->>'created',''),id)<(?,?)" : ''}
      ORDER BY created DESC,id DESC`).iterate(project, ...after ?? []);
    const items = [];
    for (const row of rows) {
      const header = JSON.parse(row.header);
      if (!own(header)) continue;
      if (items.length === limit) { next = resume.next({ after }); break; }
      const { name, state, principal, created, base, decision } = header;
      items.push({ ref: { project, id: row.id }, name, state, principal, created, base,
        stale: base !== revision, ...decision && { decision } });
      after = [row.created, row.id];
    }
    return { items, next, complete: !next, revision };
  }, cursor);
}

function readProposal(index, scope, { proposalId }) {
  return readScope(index, scope, context => {
    const { project, revision } = context;
    const own = reader(context, scope);
    const header = index.header(proposalId);
    if (header?.kind !== 'proposal' || !own(header)) fail('NOT_FOUND');
    const { state, principal, created, base, digest, decision, name } = header;
    const result = { revision, ref: { project, id: proposalId }, name, state, principal, created, base, digest,
      stale: base !== revision, ...decision && { decision } };
    try {
      const { rationale, assumptions, evidence, ops } = payloadOf(index.get(proposalId));
      return { ...result, valid: true, rationale, assumptions, evidence, ops };
    } catch { return { ...result, valid: false }; }
  });
}

// Whole documents, proposals included, for hosts that may see everything.
function documents(index, scope, { ids }) {
  return readScope(index, scope, context => {
    if (context.grant.restricted || !context.grant.allFields) fail('ACCESS_DENIED');
    const docs = {};
    for (const key of new Set(ids)) {
      const doc = index.get(key);
      if (doc) docs[key] = { doc, hash: index.hash(pathFor(doc)) };
    }
    return { revision: context.revision, docs };
  });
}

// Text must occur in the cited article or in one of its authored values.
function cites(doc, quote) {
  const found = value => typeof value === 'string' ? value.includes(quote)
    : !!value && typeof value === 'object' && Object.values(value).some(found);
  return found(doc);
}

// Host side. `work` runs one job on the session's workers under `token`.
function createProposals({ project, principal, authorize, ready, status, work }) {
  let queue = Promise.resolve();
  function serial(fn) {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  }
  async function open(needed) {
    const token = authorize(needed);
    await ready(true);
    const { revision, complete } = status();
    if (!complete || !revision) fail('INDEX_PENDING');
    const run = (query, paths) => work(query, revision, token, needed, paths);
    const load = async ids => (await run({ type: 'documents', ids })).docs;
    const patch = ops => run({ type: 'preview', ops, limit: 100 });
    return { revision, token, run, load, patch };
  }
  const commit = (job, diff) => job.run({ type: 'commit', reviewId: diff.reviewId }, diff.touchedPaths);

  async function draft(job, input) {
    const { base, ops, rationale, assumptions, evidence } = validate(input, project);
    if (base !== job.revision) fail('STALE_BASE');
    const ids = [...new Set(ops.map(target))];
    const current = await job.load([...ids, ...evidence.map(item => item.ref.id)]);
    if (ids.some(key => current[key]?.doc.kind === 'proposal')) fail('FORBIDDEN');
    const cited = evidence.map(({ ref, quote, revision }) => {
      const source = ref.project === project && current[ref.id];
      if (!source || source.doc.kind === 'proposal' || revision && revision !== source.hash ||
          quote !== undefined && !cites(source.doc, quote)) fail('INVALID_CITATION');
      return { ref, ...quote !== undefined && { quote }, revision: source.hash };
    });
    const diff = await job.patch(ops);
    if (diff.counts.blocking) {
      if (diff.blocking.some(issue => issue.code === 'STALE_BASE')) fail('STALE_BASE');
      throw Object.assign(new Error('INVALID_PROPOSAL'), {
        code: 'INVALID_PROPOSAL', issues: diff.blocking.map(({ code, ref, path }) => ({ code, ref, path }))
      });
    }
    const author = principal();
    const before = Object.fromEntries(ids.map(key => [key, current[key]?.doc ?? null]));
    const { body, digest } = compose({ project, base, principal: author, rationale, assumptions, evidence: cited, ops, before });
    const record = {
      lore: 2, kind: 'proposal', id: 'prop-' + randomUUID(), name: rationale.split(/[\r\n]/)[0].slice(0, 120),
      state: 'pending', principal: author, root: project, base, digest, created: new Date().toISOString(), body
    };
    const put = await job.patch([{ op: 'put', doc: record }]);
    if (put.counts.blocking) fail(put.blocking[0].code === 'DOCUMENT_TOO_LARGE' ? 'INVALID_PROPOSAL' : put.blocking[0].code);
    await commit(job, put);
    return { id: record.id, state: 'pending', digest, base, revision: job.revision };
  }

  return {
    propose: input => serial(async () => draft(await open('propose'), input)),
  };
}

module.exports = { createProposals, listProposals, readProposal, documents };
