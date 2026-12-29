const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');
const { preview } = require('../core/preview.cjs');

const cli = path.join(__dirname, '../bin/lore.cjs');
const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const text = key => ({ key, name: key, type: 'text' });
const policy = (id, sku, publication, window, data) => doc('entity', id, {
  category: 'policies', attributes: { sku, publication, window }, ...data
});
const token = 'support-token-0123456789abcdef0123456789';

function fixture(t) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-agent-'));
  const root = path.join(base, 'shop'), state = path.join(base, 'state');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = state;
  const clients = [], apps = [];
  t.after(async () => {
    await Promise.all([...clients.map(c => c.close()), ...apps.map(a => a.close())]);
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  for (const d of [
    doc('project', 'shop', { evidence: { category: 'policies', identity: 'sku',
      audience: { field: 'publication', value: 'public' }, value: 'window' } }),
    doc('category', 'policies', { attributes: [text('sku'), text('publication'), text('window')] }),
    policy('public-policy', 'A-10', 'public', '30 days', { body: 'Returns are accepted for a month.',
      relations: [{ id: 'r1', type: 'related', weight: 3, target: { project: 'shop', id: 'staff-policy' } },
        { id: 'r2', type: 'related', weight: 2, target: { project: 'shop', id: 'public-second' } }] }),
    policy('public-second', 'B-20', 'public', '14 days', { body: 'Returns for the second item.' }),
    policy('staff-policy', 'A-10', 'staff', '90 secret days', { audiences: ['staff'], body: 'Returns quietly extended.' }),
    doc('relation', 'related', { source: 'entity', target: 'entity' }),
    doc('sheet', 'sheet-help', { links: [
      { id: 'l1', to: { project: 'shop', id: 'public-policy' } }, { id: 'l2', to: { project: 'shop', id: 'sheet-staff' } }] }),
    doc('sheet', 'sheet-staff', { audiences: ['staff'] })
  ]) {
    const file = path.join(root, pathFor(d));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(d));
  }
  const support = { token, epoch: 1, allowedCategories: '*', audiences: ['public'],
    allowedFields: ['name', 'body', 'category', 'parent', 'relations', 'links', 'tags', 'sku', 'publication', 'window'] };
  function grant(profiles) {
    fs.mkdirSync(state, { recursive: true });
    fs.writeFileSync(path.join(state, 'profiles.json'), JSON.stringify({ [root]: profiles }));
  }
  grant({ support });
  async function connect(args, list = clients) {
    const client = new Client({ name: 'agent-test', version: '1' });
    list.push(client);
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [cli, 'mcp', ...args], env: { ...process.env }, stderr: 'ignore'
    }));
    return client;
  }
  return { base, root, support, grant, connect, apps };
}

test('support scope stays inside the catalog', async t => {
  const f = fixture(t);
  const client = await f.connect([f.root, '--profile', 'support']);
  const responses = [];
  async function call(name, args = {}) {
    const result = await client.callTool({ name, arguments: args });
    responses.push(result);
    return result.structuredContent;
  }
  const tools = (await client.listTools()).tools.map(tool => tool.name).sort();
  assert.deepEqual(tools, ['graph.impact', 'graph.neighbors', 'knowledge.context', 'objects.get',
    'objects.search', 'project.describe', 'project.validate']);

  const mcpAnswer = await call('knowledge.context', { text: 'A-10' });
  const app = await preview(f.root);
  f.apps.push(app);
  const { origin, hash } = new URL(app.url);
  const post = (route, body, bearer = token) => fetch(origin + route, {
    method: 'POST', headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const response = await post('/api/v2/knowledge', { text: 'A-10' });
  assert.equal(response.status, 200);
  const apiAnswer = await response.json();
  responses.push(apiAnswer);
  assert.equal(mcpAnswer.status, 'ok');
  assert.equal(mcpAnswer.evidence[0].quote, '30 days');
  assert.deepEqual(mcpAnswer, apiAnswer);
  assert.equal((await post('/api/v2/knowledge', { text: 'A-10' }, hash.slice(1))).status, 403);
  assert.equal((await post('/api/v2/knowledge', { text: 'A-10' }, 'x'.repeat(40))).status, 403);
  assert.equal((await post('/api/v2/query', { type: 'manifest' })).status, 403);
  const widened = await post('/api/v2/knowledge', { text: 'A-10', scope: { audiences: '*' } });
  assert.equal(widened.status, 400);
  assert.deepEqual(await widened.json(), { error: { code: 'INVALID_QUERY' } });

  const search = await call('objects.search', { query: 'returns' });
  assert.equal(search.total, 2);
  const bogus = await call('objects.search', { query: 'returns', audiences: ['staff'] });
  assert.equal(bogus.total, 2);
  const got = await call('objects.get', { id: 'public-policy' });
  assert.equal(got.attributes.find(a => a.field === 'window').value, '30 days');
  assert.match(got.body, /accepted for a month/);
  assert.equal((await call('objects.get', { id: 'staff-policy' })).error.code, 'NOT_FOUND');
  const neighbors = await call('graph.neighbors', { id: 'public-policy' });
  assert.deepEqual(neighbors.nodes.map(n => n.ref.id), ['public-policy', 'public-second']);
  const impact = await call('graph.impact', { id: 'public-policy' });
  assert.equal(impact.edges.some(e => e.family === 'navigation'), false);
  const scopeResult = await call('project.describe');
  assert.deepEqual(scopeResult.sheets.map(s => s.ref.id), ['sheet-help']);
  assert.deepEqual(scopeResult.sheetLinks.map(l => l.target), ['public-policy']);
  assert.equal(scopeResult.sheetLinks.some(l => l.target === 'sheet-staff'), false);
  assert.deepEqual(Object.keys(await call('project.validate')).sort(), ['complete', 'revision', 'valid']);

  const privatePath = 'categories/policies/objects/staff-policy.md';
  const all = JSON.stringify(responses);
  for (const hidden of [privatePath, 'staff-policy', '90 secret days', 'quietly extended', 'sheet-staff', f.root, token]) {
    assert.equal(all.includes(hidden), false, hidden);
  }
});

test('a cursor replayed after the owner narrows or removes a profile returns no content', async t => {
  const f = fixture(t);
  const client = await f.connect([f.root, '--profile', 'support']);
  const call = async args => (await client.callTool({ name: 'objects.search', arguments: args })).structuredContent;
  const query = { query: 'returns', limit: 1 };
  const first = await call(query);
  assert.ok(first.next);
  assert.equal((await call({ ...query, cursor: first.next })).items.length, 1);
  const again = await call(query);
  f.grant({ support: { ...f.support, epoch: 2, allowedFields: f.support.allowedFields.filter(k => k !== 'tags') } });
  const replayed = await call({ ...query, cursor: again.next });
  assert.equal(replayed.error.code, 'CURSOR_EXPIRED');
  assert.equal(replayed.items, undefined);
  f.grant({});
  const revoked = await call(query);
  assert.deepEqual(revoked, { error: { code: 'ACCESS_DENIED' } });
});

test('profiles default to no access and v1 keeps its seven tools', async t => {
  const f = fixture(t);
  const run = (...args) => promisify(execFile)(process.execPath, [cli, 'mcp', ...args], { env: process.env, timeout: 15000 });
  await assert.rejects(run(f.root), /--profile/);
  await assert.rejects(run(f.root, '--profile', 'planner'), /ACCESS_DENIED/);
  f.grant({ support: { ...f.support, operations: ['read', 'commit'] } });
  await assert.rejects(run(f.root, '--profile', 'support'), /ACCESS_DENIED/);
  const v1 = path.join(__dirname, '../examples/approval');
  await assert.rejects(run(v1, '--profile', 'support'), /v2 project/);
  const client = await f.connect([v1]);
  const v1Tools = (await client.listTools()).tools;
  assert.equal(v1Tools.length, 7);
  assert.equal((await client.callTool({ name: 'project.validate', arguments: {} })).structuredContent.valid, true);
});
