const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathFor, formatDoc } = require('../core/v2/document.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { page, folders } = require('../core/query/page.cjs');

const entity = (id, category, fields) => ({ kind: 'entity', id, category, ...fields });
async function project(t, docs) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-outline-'));
  const root = path.join(base, 'root');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  for (const item of [{ kind: 'project', id: 'shop' }, { kind: 'category', id: 'tables' }, { kind: 'category', id: 'columns' }, ...docs]) {
    const doc = { lore: 2, name: item.id, body: '', ...item }, file = path.join(root, pathFor(doc));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(doc));
  }
  const built = await buildIndex(root, path.join(base, 'index'));
  if (previous === undefined) delete process.env.LORE_STATE_DIR; else process.env.LORE_STATE_DIR = previous;
  assert.equal(built.complete, true, JSON.stringify(built.diagnostics));
  const index = openIndex(path.join(base, 'index'));
  t.after(() => { index.close(); fs.rmSync(base, { recursive: true, force: true }); });
  return { index, scope: { principal: 'reader', roots: { shop: root }, allowedCategories: '*', allowedFields: '*',
    audiences: '*', operations: ['read'], epoch: 1 } };
}
const docs = [
  entity('orders', 'tables', { order: 1 }), entity('users', 'tables', { order: 2 }),
  entity('order-id', 'columns', { parent: 'orders', order: 1 }),
  entity('order-user', 'columns', { parent: 'orders', order: 2, audience: 'staff' }),
  entity('loose', 'columns', { order: 3 })
];
const totals = result => Object.fromEntries(result.items.map(item => [item.category, item.total]));
const nested = result => Object.fromEntries(result.items.map(item => [item.ref.id, item.children]));

test('folders count only the records that start a branch', async t => {
  const { index, scope } = await project(t, docs);
  assert.deepEqual(totals(folders(index, scope)), { tables: 2, columns: 1 });
});

test('a page says how many records each row holds, and only when asked', async t => {
  const { index, scope } = await project(t, docs);
  assert.deepEqual(nested(page(index, scope, { parent: null, category: 'tables', children: true })), { orders: 2, users: 0 });
  assert.equal('children' in page(index, scope, { parent: null }).items[0], false);
});

test('an outline never reveals records outside the grant', async t => {
  const { index, scope } = await project(t, docs);
  const guest = { ...scope, audiences: ['guest'] };
  assert.deepEqual(nested(page(index, guest, { parent: null, category: 'tables', children: true })), { orders: 1, users: 0 });
  // A hidden parent makes its visible child the start of a branch.
  const picked = { ...scope, allowedDocuments: { shop: ['order-id', 'users'] } };
  assert.deepEqual(totals(folders(index, picked)), { tables: 1, columns: 1 });
  assert.deepEqual(totals(folders(index, { ...scope, allowedCategories: ['tables'] })), { tables: 2 });
  const blind = { ...scope, allowedFields: ['name', 'category'] };
  assert.deepEqual(folders(index, blind).items, []);
  assert.equal('children' in page(index, blind, { children: true }).items[0], false);
});
