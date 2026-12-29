const { z } = require('zod');
const { isId } = require('../v2/value.cjs');
const { httpAdapter, opsError } = require('./http.cjs');
const { mcpAdapter } = require('./mcp.cjs');

const id = z.string().max(128).refine(isId);
const reference = z.strictObject({ project: id, id });
const loopback = new Set(['127.0.0.1', '[::1]', 'localhost']);
function safeEndpoint(value) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password && !url.search && !url.hash &&
    (url.protocol === 'https:' || url.protocol === 'http:' && loopback.has(url.hostname));
}

// Written by the person who runs the host, never by a project.
const configSchema = z.strictObject({
  id, type: z.enum(['http', 'mcp']), endpoint: z.string().max(2048).refine(safeEndpoint),
  auth: z.strictObject({ env: z.string().regex(/^[A-Z_][A-Z0-9_]*$/) }).optional(),
  observations: z.array(z.string().min(1).max(64)).max(100).default([]),
  read: z.union([z.boolean(), z.string().min(1).max(128)]).default(false),
  status: z.union([z.boolean(), z.string().min(1).max(128)]).default(false),
  actions: z.record(id, z.strictObject({
    effect: z.string().min(1).max(500), idempotent: z.boolean().default(false),
    targets: z.array(z.string().max(512)).max(1000).optional(), tool: z.string().min(1).max(128).optional()
  })).default({})
});

const actionSchema = z.strictObject({
  provider: id, actionId: id, target: z.string().min(1).max(512),
  args: z.record(z.string(), z.json()), expectedVersion: z.string().max(256).nullable(),
  subject: reference.optional()
}).refine(action => Buffer.byteLength(JSON.stringify(action)) <= 64 * 1024);

const observationSchema = z.object({
  eventId: z.string().min(1).max(256), subject: reference, kind: z.string().max(64),
  sourceTime: z.iso.datetime({ offset: true }), sequence: z.int().nonnegative().optional(),
  summary: z.string().max(500)
});
const pageSchema = z.object({
  events: z.array(z.unknown()).max(1000).default([]), next: z.string().max(2048).nullable().optional(),
  gap: z.boolean().optional(), retryAfter: z.number().positive().optional(),
  schedule: z.object({ owner: z.string().max(128), every: z.string().max(128).optional(),
    next: z.string().max(64).optional() }).optional()
});
const outcome = z.object({ state: z.enum(['succeeded', 'failed', 'unknown']), receipt: z.string().max(512).optional() });

function parsed(schema, value, code, delivery) {
  const result = schema.safeParse(value);
  if (!result.success) throw opsError(code, delivery);
  return result.data;
}

// `scope.check` throws once the host grant is gone. `scope.secret` is the
// host credential provider.
async function connect(input, scope) {
  const config = parsed(configSchema, input, 'INVALID_CONFIG', 'not_sent');
  const timeout = scope.timeout ?? 5000;
  const lifetime = new AbortController();
  let closed, adapter, opening, active = 0;
  const queue = [];
  async function close() {
    closed = true;
    lifetime.abort();
    await adapter?.close().catch(() => {});
    adapter = undefined;
  }
  function check() {
    if (closed) throw opsError('CLOSED', 'not_sent');
    try { scope.check(); }
    catch {
      close();
      throw opsError('FORBIDDEN', 'not_sent');
    }
  }
  check();
  const token = config.auth && (scope.secret ?? (name => process.env[name]))(config.auth.env);
  if (config.auth && !token) throw opsError('NO_CREDENTIAL', 'not_sent');
  function open(signal) {
    if (adapter) return adapter;
    return opening ??= (config.type === 'mcp' ? mcpAdapter(config, token, signal, timeout)
      : Promise.resolve(httpAdapter(config, token))).then(value => adapter = value)
      .finally(() => { opening = undefined; });
  }
  await open(lifetime.signal);

  async function call(operation, payload, caller) {
    check();
    const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(timeout), ...caller ? [caller] : []]);
    const current = await open(signal);
    const result = await current.call(operation, payload, signal);
    // The request left already, so losing the grant here proves nothing.
    try { check(); }
    catch (error) { throw Object.assign(error, { delivery: 'unknown' }); }
    return result;
  }
  // Four concurrent reads. Commands are never queued behind them.
  async function limited(fn) {
    if (active >= 4) await new Promise(resolve => queue.push(resolve));
    else active++;
    try { return await fn(); }
    finally {
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  }
  const actions = () => Object.entries(config.actions)
    .filter(([actionId]) => !adapter || adapter.supports('dispatch', actionId))
    .map(([actionId, { effect, idempotent, targets }]) => ({ actionId, effect, idempotent, ...targets && { targets } }));
  const readable = !!config.read && adapter.supports('read');
  const lookup = !!config.status && adapter.supports('status');
  const provider = {
    id: config.id,
    get closed() { return !!closed; },
    capabilities: () => ({ observations: [...config.observations], read: readable, status: lookup, actions: actions() }),
    read(cursor, signal) {
      if (!readable) return Promise.reject(opsError('UNSUPPORTED', 'not_sent'));
      return limited(async () => {
        const page = parsed(pageSchema, await call('read', { cursor: cursor ?? null }, signal), 'INVALID_REPLY');
        const events = [];
        let rejected = 0;
        for (const item of page.events) {
          // Unknown keys, including raw payloads, are dropped here.
          const event = observationSchema.safeParse(item);
          if (event.success && config.observations.includes(event.data.kind)) events.push(event.data);
          else rejected++;
        }
        return { ...page, events, rejected, next: page.next ?? null, lastSuccess: scope.now?.() ?? Date.now() };
      });
    },
    // Validate before any network activity. A refusal here is definite.
    validate(input) {
      const action = parsed(actionSchema, input, 'INVALID_ACTION', 'not_sent');
      const declared = action.provider === config.id && Object.hasOwn(config.actions, action.actionId) &&
        actions().find(a => a.actionId === action.actionId);
      if (!declared || declared.targets && !declared.targets.includes(action.target)) throw opsError('FORBIDDEN', 'not_sent');
      return { action, effect: declared.effect, idempotent: declared.idempotent };
    },
    async dispatch(input, key, signal) {
      const { action } = provider.validate(input);
      return parsed(outcome, await call('dispatch', { key, action }, signal), 'INVALID_REPLY');
    },
    close
  };
  if (lookup) {
    provider.status = async (key, signal) => parsed(outcome, await call('status', { key }, signal), 'INVALID_REPLY');
  }
  return provider;
}

module.exports = { connect, configSchema, actionSchema, safeEndpoint };
