// Scoped v2 tools and the matching read-only HTTP call. Every answer comes
// from a session, which rechecks the live grant before and after each read.
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { openSession } = require('../core/session.cjs');
const { profile, profileForToken } = require('../core/query/profile.cjs');
const { contextFields } = require('../core/search/evidence.cjs');
const { states } = require('../core/planning/tasks.cjs');
const { version } = require('../package.json');

const id = z.string().min(1).max(255);
const cursor = z.string().max(128).optional();
const knowledgeQuery = z.strictObject(contextFields);
// Proposal issues name codes and records, never file paths or YAML text.
const errorBody = error => ({ error: {
  code: /^[A-Z][A-Z_]{0,63}$/.test(error.code) ? error.code : 'SESSION_FAILED', ...error.issues && { issues: error.issues }
} });

function invalid() {
  throw Object.assign(new Error('INVALID_QUERY'), { code: 'INVALID_QUERY' });
}

// The one query shape shared by knowledge.context and POST /api/v2/knowledge.
async function knowledge(session, input, signal) {
  const parsed = knowledgeQuery.safeParse(input);
  if (!parsed.success) invalid();
  await session.ready();
  return session.query({ ...parsed.data, type: 'context' }, signal);
}

function createV2Server(session, scope) {
  const server = new McpServer({ name: 'lore', version });
  const current = () => typeof scope === 'function' ? scope() : scope;
  const granted = operation => current().operations.includes(operation);
  const project = () => Object.keys(current().roots)[0];
  const ref = key => ({ project: project(), id: key });
  const reply = (result, isError = false) => ({
    ...isError && { isError }, content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result
  });
  function tool(name, description, inputSchema, run, readOnly = true) {
    server.registerTool(name, {
      description, inputSchema,
      annotations: { readOnlyHint: readOnly, destructiveHint: false, idempotentHint: readOnly, openWorldHint: false }
    }, async (args, extra) => {
      try {
        const check = session.deliveryGuard();
        await session.ready();
        const result = await run(args, extra.signal);
        check();
        return reply(result);
      } catch (error) { return reply(errorBody(error), true); }
    });
  }
  const query = (input, signal) => session.query(input, signal);
  tool('project.describe', 'Permitted categories, then sheets and their direct navigation links. Follow next for more sheets.',
    { cursor, limit: z.int().min(1).max(100).optional() }, (args, signal) => query({ type: 'describe', ...args }, signal));
  tool('objects.search', 'Find permitted entities by ID, name, tag or text. Follow next for more.',
    { query: z.string().max(200).default(''), category: id.optional(), tags: z.array(z.string().min(1).max(256)).max(32).optional(),
      limit: z.int().min(1).max(100).default(25), cursor },
    ({ query: text, ...args }, signal) => query({ type: 'search', text, ...args }, signal));
  tool('objects.get', 'One entity: its short description, resolved attributes and article. A line like <!-- document: Name --> in the body starts another document. Follow next for the rest of the text.',
    { id, cursor }, async ({ id: key, cursor }, signal) => {
      const { requestId, ...result } = await query({ type: 'object', ref: ref(key) }, signal);
      let body;
      try { body = await query({ type: 'section', ref: ref(key), cursor }, signal); }
      catch (error) {
        if (error.code !== 'NOT_FOUND') throw error;
      }
      return { ...result, ...body && { body: body.items.join('') }, next: body?.next ?? null,
        complete: !result.truncated && (body?.complete ?? true) };
    });
  tool('graph.neighbors', 'Traverse permitted relations and return paths. Follow next when complete is false.',
    { id, depth: z.int().min(1).max(3).default(1), direction: z.enum(['both', 'in', 'out']).default('both'),
      minWeight: z.int().min(1).max(5).default(1), cursor },
    ({ id: key, ...args }, signal) => query({ type: 'neighbors', ref: ref(key), ...args }, signal));
  tool('graph.impact', 'Permitted incoming relations and field uses that a change could affect.', { id, cursor },
    ({ id: key, cursor }, signal) => query({ type: 'impact', ref: ref(key), cursor }, signal));
  tool('project.validate', 'Report whether the current Markdown is indexed and valid.', {}, async (_, signal) => {
    const { revision, complete, diagnostics } = await query({ type: 'manifest' }, signal);
    return { revision, complete, valid: complete && !diagnostics?.length, ...diagnostics?.length && { diagnostics } };
  });
  tool('knowledge.context', 'Cited evidence for a question. insufficient_evidence, clarify or conflict is not an answer.',
    contextFields, knowledge.bind(null, session));
  if (granted('plan')) {
    tool('plans.list', 'Plans you may read, with their task counts.', { cursor },
      (args, signal) => query({ type: 'plans', ...args }, signal));
    tool('plans.ready', 'Tasks of a plan as ready, blocked, review, cyclic or done, with their blockers.',
      { planId: id, state: z.enum(states).optional(), cursor, limit: z.int().min(1).max(100).optional() },
      (args, signal) => query({ type: 'planReady', ...args }, signal));
  }
  if (granted('propose')) {
    tool('documents.get', 'One whole document. A proposed put replaces a document, so start from this.', { id },
      ({ id: key }, signal) => query({ type: 'document', ref: ref(key) }, signal));
    tool('changes.list', 'Your proposals and their review state, newest first.', { cursor },
      (args, signal) => query({ type: 'proposals', ...args }, signal));
    // Loose on purpose: the host must see and refuse a claimed author or approval.
    tool('changes.propose', 'Queue a change for the owner to review. Nothing is published. base is the current revision.',
      z.looseObject({ base: z.string(), project: z.string(), ops: z.array(z.looseObject({ op: z.string() })),
        rationale: z.string(), assumptions: z.array(z.string()).optional(), evidence: z.array(z.looseObject({})).optional() }),
      args => session.propose(args), false);
  }
  return server;
}

async function startV2(root, name) {
  if (name === undefined) throw Error('v2 projects require --profile support or --profile planner.');
  const scope = () => profile(name, root);
  const session = await openSession(root, scope);
  const server = createV2Server(session, scope);
  await server.connect(new StdioServerTransport());
  process.stdin.once('end', () => Promise.all([server.close(), session.close()]).catch(() => {}));
  return server;
}

// Read-only HTTP counterpart. Profile tokens are distinct from the editor
// token, and select the grant. The request body cannot widen it.
function knowledgeApi(root, options = {}) {
  const sessions = new Map();
  async function body(request) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 64 * 1024) invalid();
      chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { invalid(); }
  }
  function sessionFor(name) {
    let session = sessions.get(name);
    if (!session) {
      session = openSession(root, () => profile(name, root), { cacheDir: options.cacheDir });
      sessions.set(name, session);
      session.catch(() => sessions.delete(name));
    }
    return session;
  }
  return {
    async handle(request, response, send) {
      const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
      const name = token && profileForToken(token, root);
      if (!name) return send(403, { error: { code: 'ACCESS_DENIED' } });
      if (request.method !== 'POST' || request.headers['content-type'] !== 'application/json') {
        return send(400, { error: { code: 'INVALID_QUERY' } });
      }
      const controller = new AbortController();
      response.on('close', () => controller.abort());
      try {
        const input = await body(request);
        const session = await sessionFor(name);
        const check = session.deliveryGuard();
        const result = await knowledge(session, input, controller.signal);
        check();
        send(200, result);
      } catch (error) {
        send({ ACCESS_DENIED: 403, INVALID_QUERY: 400, BUSY: 429 }[error.code] || 409, errorBody(error));
      }
    },
    async close() {
      await Promise.allSettled([...sessions.values()].map(async session => (await session).close()));
    }
  };
}

module.exports = { createV2Server, startV2, knowledge, knowledgeApi };
