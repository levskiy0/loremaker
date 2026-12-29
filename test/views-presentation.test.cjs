const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { localSession, identify } = require('../core/session.cjs');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');

async function open(t, docs) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lore-presentation-')));
  const root = path.join(base, 'project');
  for (const doc of [{ kind: 'project', id: 'demo', name: 'Demo' }, ...docs]) {
    const file = path.join(root, pathFor(doc));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc({ lore: 2, body: '', ...doc }));
  }
  const session = await localSession(await identify(root), undefined, { cacheDir: path.join(base, 'cache') });
  t.after(async () => { await session.close(); fs.rmSync(base, { recursive: true, force: true }); });
  await session.ready();
  return session;
}

test('a category page layout and symbol reach every descendant until one replaces them', async t => {
  const endpoint = { kind: 'endpoint', method: 'verb', path: 'route' };
  const session = await open(t, [
    { kind: 'category', id: 'method', name: 'Methods', symbol: 'compass', presentation: endpoint },
    { kind: 'category', id: 'internal', name: 'Internal methods', parent: 'method' },
    { kind: 'category', id: 'event', name: 'Events', parent: 'method', symbol: 'flag', presentation: { kind: 'article' } },
    { kind: 'category', id: 'plain', name: 'Plain' },
    { kind: 'entity', id: 'get', name: 'Get', category: 'internal' },
    { kind: 'entity', id: 'sent', name: 'Sent', category: 'event' },
    { kind: 'entity', id: 'own', name: 'Own', category: 'method', symbol: 'crown', mark: 'star' },
    { kind: 'entity', id: 'art', name: 'Art', category: 'method', art: 3 },
    { kind: 'entity', id: 'note', name: 'Note', category: 'plain' }
  ]);
  const { items } = await session.query({ type: 'faces', ids: ['get', 'sent', 'own', 'art', 'note', 'internal'] });
  const pick = Object.fromEntries(items.map(({ ref, presentation, symbol, art }) => [ref.id, { presentation, symbol, art }]));
  assert.deepEqual(pick.get, { presentation: endpoint, symbol: 'compass', art: undefined });
  assert.deepEqual(pick.sent, { presentation: { kind: 'article' }, symbol: 'flag', art: undefined });
  assert.equal(pick.own.symbol, 'crown');
  // A mark belongs to one record. It is neither inherited nor a picture.
  assert.deepEqual(items.filter(item => item.mark).map(item => [item.ref.id, item.mark]), [['own', 'star']]);
  assert.deepEqual(pick.art, { presentation: endpoint, symbol: undefined, art: 3 });
  assert.deepEqual(pick.note, { presentation: undefined, symbol: undefined, art: undefined });
  assert.deepEqual(pick.internal.presentation, endpoint);
});

test('an oversized or malformed layout falls back to the plain page', async t => {
  const session = await open(t, [
    { kind: 'category', id: 'big', name: 'Big', presentation: { kind: 'table', columns: 'x'.repeat(20000) } },
    { kind: 'category', id: 'list', name: 'List', presentation: ['endpoint'] },
    { kind: 'entity', id: 'a', name: 'A', category: 'big' }, { kind: 'entity', id: 'b', name: 'B', category: 'list' }
  ]);
  const { items } = await session.query({ type: 'faces', ids: ['a', 'b'] });
  assert.deepEqual(items.map(item => item.presentation), [undefined, undefined]);
});
