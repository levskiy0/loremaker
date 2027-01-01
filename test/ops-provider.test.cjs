const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { z } = require('zod');
const { connect } = require('../core/ops/provider.cjs');

const scope = (extra = {}) => ({ check() {}, ...extra });
const action = (extra = {}) => ({ provider: 'mail', actionId: 'reply', target: 'ann@example.test',
  args: { text: 'Hello' }, expectedVersion: null, ...extra });
const event = (eventId, extra = {}) => ({ eventId, subject: { project: 'shop', id: 'agent' }, kind: 'mail.read',
  sourceTime: '2026-12-30T09:04:00Z', summary: 'Read 12 messages', ...extra });

async function serve(t, handler) {
  const requests = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    requests.push({ url: request.url, headers: request.headers, body });
    await handler({ request, response, body, json: (data, status = 200, headers = {}) => {
      response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      response.end(JSON.stringify(data));
    } });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { server, requests, endpoint: 'http://127.0.0.1:' + server.address().port };
}
const config = (endpoint, extra = {}) => ({ id: 'mail', type: 'http', endpoint, read: true,
  observations: ['mail.read'], actions: { reply: { effect: 'Sends one email', idempotent: true } }, ...extra });

test('a connection is not an invocation', async t => {
  const project = await serve(t, ({ json }) => json({}));
  const remote = await serve(t, ({ request, json }) => request.url === '/read'
    ? json({ events: [], next: 'c1', schedule: { owner: 'external', every: 'day' } }) : json({ state: 'succeeded' }));
  const provider = await connect(config(remote.endpoint, { auth: { env: 'MAIL' } }), scope({ secret: () => 'token-1' }));
  t.after(() => provider.close());
  assert.equal(remote.requests.length, 0);
  const connected = await provider.read(null);
  assert.deepEqual(connected.events, []);
  assert.equal(connected.schedule.owner, 'external');
  assert.ok(connected.lastSuccess > 0);
  assert.equal(remote.requests[0].headers.authorization, 'Bearer token-1');
  assert.deepEqual(provider.capabilities(), { observations: ['mail.read'], read: true, status: false,
    actions: [{ actionId: 'reply', effect: 'Sends one email', idempotent: true }] });
  assert.equal(provider.status, undefined);
  const denied = await provider.dispatch(action({ actionId: 'delete' }), 'k1').catch(e => e);
  assert.equal(denied.code, 'FORBIDDEN');
  assert.equal(denied.delivery, 'not_sent');
  // A payload cannot carry its own destination.
  const override = await provider.dispatch(action({ endpoint: project.endpoint }), 'k2').catch(e => e);
  assert.equal(override.code, 'INVALID_ACTION');
  assert.equal(project.requests.length, 0);
  assert.equal(remote.requests.length, 1);
});

test('unsafe or project-shaped configuration is refused', async () => {
  for (const bad of [config('http://example.test'), config('file:///tmp/x'), config('https://user:pw@example.test'),
    { ...config('https://example.test'), type: 'shell', command: 'rm' }, config('https://example.test', { id: '../x' })]) {
    await assert.rejects(connect(bad, scope()), { code: 'INVALID_CONFIG' });
  }
  await assert.rejects(connect(config('https://example.test', { auth: { env: 'MISSING' } }), scope({ secret: () => undefined })),
    { code: 'NO_CREDENTIAL' });
});

test('configured targets, event kinds and event shapes are enforced', async t => {
  const remote = await serve(t, ({ json }) => json({ next: null, events: [
    event('e1'), event('e2', { kind: 'other' }), event('e3', { raw: 'secret body' })] }));
  const provider = await connect(config(remote.endpoint,
    { actions: { reply: { effect: 'Sends one email', targets: ['bob@example.test'] } } }), scope());
  t.after(() => provider.close());
  const page = await provider.read(null);
  assert.deepEqual(page.events.map(e => e.eventId), ['e1', 'e3']);
  assert.ok(!JSON.stringify(page).includes('secret body'));
  await assert.rejects(provider.dispatch(action(), 'k'), { code: 'FORBIDDEN' });
  assert.equal(remote.requests.length, 1);
});

test('redirects, oversize replies, slow and offline sources fail closed', async t => {
  const other = await serve(t, ({ json }) => json({ events: [] }));
  let mode = 'redirect';
  const remote = await serve(t, ({ response, json }) => {
    if (mode === 'redirect') return json({}, 307, { Location: other.endpoint + '/read' });
    if (mode === 'large') return json({ events: [], next: 'x'.repeat(1024 * 1024) });
    if (mode === 'busy') return json({}, 429, { 'Retry-After': '120' });
    if (mode === 'denied') return json({}, 403);
  });
  const provider = await connect(config(remote.endpoint), scope({ timeout: 1000 }));
  t.after(() => provider.close());
  await assert.rejects(provider.read(null), { code: 'REDIRECT_REFUSED' });
  assert.equal(other.requests.length, 0);
  mode = 'large';
  await assert.rejects(provider.read(null), { code: 'REPLY_LIMIT' });
  mode = 'busy';
  await assert.rejects(provider.read(null), { code: 'UNAVAILABLE', retryAfter: 120000 });
  mode = 'denied';
  await assert.rejects(provider.dispatch(action(), 'k'), { code: 'FORBIDDEN', delivery: 'not_sent' });
  mode = 'silent';
  await assert.rejects(provider.dispatch(action(), 'k'), { code: 'UNAVAILABLE', delivery: 'unknown' });
  remote.server.closeAllConnections();
  await new Promise(resolve => remote.server.close(resolve));
  await assert.rejects(provider.dispatch(action(), 'k'), { code: 'UNAVAILABLE', delivery: 'not_sent' });
});

test('four reads at most are in flight and scope loss closes the connection', async t => {
  let active = 0, peak = 0, allowed = true;
  const remote = await serve(t, async ({ json }) => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 20));
    active--;
    json({ events: [] });
  });
  const provider = await connect(config(remote.endpoint), scope({ check() { if (!allowed) throw Error('gone'); } }));
  await Promise.all(Array.from({ length: 9 }, () => provider.read(null)));
  assert.equal(peak, 4);
  allowed = false;
  await assert.rejects(provider.read(null), { code: 'FORBIDDEN' });
  allowed = true;
  await assert.rejects(provider.read(null), { code: 'CLOSED' });
});

test('the MCP adapter calls only configured tools over loopback', async t => {
  const calls = [];
  function mcp() {
    const server = new McpServer({ name: 'fake', version: '1.0.0' });
    const tool = (name, inputSchema, result) => server.registerTool(name, { inputSchema }, async input => {
      calls.push([name, input]);
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    });
    tool('events_read', { cursor: z.string().nullable() }, { events: [event('m1')], next: 'c2' });
    tool('send', { key: z.string(), action: z.any() }, { state: 'succeeded', receipt: 'r-1' });
    tool('lookup', { key: z.string() }, { state: 'succeeded' });
    tool('delete_all', {}, {});
    return server;
  }
  const remote = await serve(t, async ({ request, response, body }) => {
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    response.on('close', () => transport.close());
    await mcp().connect(transport);
    await transport.handleRequest(request, response, body);
  });
  const provider = await connect({ id: 'mail', type: 'mcp', endpoint: remote.endpoint + '/mcp', read: 'events_read',
    status: 'lookup', observations: ['mail.read'],
    actions: { reply: { effect: 'Sends one email', tool: 'send' }, absent: { effect: 'Nothing', tool: 'missing' } } }, scope());
  t.after(() => provider.close());
  assert.deepEqual(provider.capabilities().actions.map(a => a.actionId), ['reply']);
  assert.equal((await provider.read(null)).events[0].eventId, 'm1');
  assert.deepEqual(await provider.dispatch(action(), 'cmd-1'), { state: 'succeeded', receipt: 'r-1' });
  assert.deepEqual(await provider.status('cmd-1'), { state: 'succeeded' });
  assert.deepEqual(calls.map(c => c[0]), ['events_read', 'send', 'lookup']);
  assert.equal(calls[1][1].key, 'cmd-1');
});
