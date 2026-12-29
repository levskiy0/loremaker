// Host side of operations for one session: configured connectors, the private
// ledger and live state. Indexed project data is read by the session worker.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { z } = require('zod');
const { isId } = require('../v2/value.cjs');
const { connect } = require('./provider.cjs');
const { openLedger, createEvents } = require('./events.cjs');

const id = z.string().max(128).refine(isId);
const ref = z.strictObject({ project: id, id });
const fail = code => { throw Object.assign(new Error(code), { code }); };

const queries = {
  connectors: {},
  observations: { refs: z.array(ref).max(100).optional(), ttl: z.int().min(1).max(86400).optional() }
};
const variants = variant => Object.entries(queries).map(([type, fields]) => variant(type, fields));

function configured(state, root) {
  let text;
  try { text = fs.readFileSync(path.join(state, 'connectors.json'), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  let list;
  try { list = JSON.parse(text)[root] ?? []; }
  catch { fail('INVALID_CONFIG'); }
  if (!Array.isArray(list)) fail('INVALID_CONFIG');
  return list;
}

function createService({ root, project, connectors, credentials, authorize, changed, now = Date.now }) {
  const state = process.env.LORE_STATE_DIR || path.join(os.homedir(), '.lore', 'state');
  const lifetime = new AbortController();
  const links = new Map();
  let db, events, closed;

  function open() {
    if (closed) fail('CLOSED');
    if (events) return;
    const key = createHash('sha256').update(JSON.stringify([root, project])).digest('hex');
    db = openLedger(path.join(state, 'ops', key + '.sqlite'));
    events = createEvents({ db, project, now });
    for (const config of connectors ?? configured(state, root)) {
      if (isId(config?.id)) links.set(config.id, { config });
    }
    for (const link of links.values()) watch(link);
  }
  // Connect on demand and retry after a failure. A handshake is not activity.
  function provider(providerId) {
    const link = links.get(providerId);
    if (!link) return Promise.reject(Object.assign(new Error('UNAVAILABLE'), { code: 'UNAVAILABLE', delivery: 'not_sent' }));
    return link.pending ??= connect(link.config, { check: () => authorize(), secret: credentials }).then(
      value => link.provider = value,
      error => {
        link.pending = undefined;
        link.error = error.code;
        throw error;
      });
  }
  async function watch(link) {
    const { id } = link.config;
    let wait = 30000;
    while (!lifetime.signal.aborted) {
      try {
        const source = await provider(id);
        if (source.capabilities().read) await events.sync(source, lifetime.signal, { changed });
        return;
      } catch (error) {
        if (lifetime.signal.aborted) return;
        events.fail(id, error.code || 'UNAVAILABLE');
        changed();
        if (['INVALID_CONFIG', 'FORBIDDEN', 'NO_CREDENTIAL'].includes(error.code)) return;
        await new Promise(resolve => {
          const timer = setTimeout(resolve, wait);
          timer.unref();
          lifetime.signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
        });
        wait = Math.min(wait * 2, 300000);
      }
    }
  }
  function connectorList() {
    return [...links.values()].map(link => {
      const { cursor, ...health } = events.health(link.config.id);
      return { id: link.config.id, type: link.config.type, connected: !!link.provider && !health.error,
        capabilities: link.provider?.capabilities() ?? null, ...health, error: health.error ?? link.error ?? null };
    });
  }
  function observe(target, ttl = 60) {
    const state = events.observe(target, now(), ttl * 1000);
    // History from a connector that this host no longer configures.
    if (state.provider && !links.has(state.provider)) return { ...state, state: 'unavailable', connected: false };
    return state;
  }
  function query(input) {
    authorize();
    open();
    if (input.type === 'connectors') return { items: connectorList() };
    return { items: (input.refs ?? []).map(target => observe(target, input.ttl)) };
  }
  async function close() {
    if (closed) return;
    closed = true;
    lifetime.abort();
    await Promise.all([...links.values()].map(link => link.pending?.then(source => source.close(), () => {})));
    db?.close();
    db = events = undefined;
  }
  return { query, close, handles: type => Object.hasOwn(queries, type) };
}

module.exports = { createService, variants };
