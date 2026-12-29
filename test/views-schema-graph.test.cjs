const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');
const { openSession } = require('../core/session.cjs');

const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const ref = id => ({ project: 'shop', id });
const field = (key, type, extra) => ({ key, name: key, type, ...extra });

async function fixture(t, docs, grant = {}) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-schema-'));
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  const root = path.join(base, 'shop');
  const scope = { principal: 'human', roots: { shop: root }, operations: ['read', 'preview', 'commit'], epoch: 1,
    allowedCategories: '*', allowedFields: '*', audiences: '*' };
  const files = [doc('project', 'shop', {}), ...docs];
  for (const d of files) {
    const file = path.join(root, pathFor(d));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(d));
  }
  const session = await openSession(root, scope);
  t.after(async () => {
    await session.close();
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  await session.ready();
  const contents = () => files.map(d => fs.readFileSync(path.join(root, pathFor(d)), 'utf8'));
  return { session, root, scope, contents };
}

const money = doc('type', 'money', { attributes: [field('amount', 'decimal'), field('currency', 'enum', { options: ['USD'] })] });
const product = doc('category', 'product', {
  attributes: [field('purchase_price', 'money'), field('selling_price', 'money')]
});
const docs = [money, product, doc('category', 'perishable', { parent: 'product' }),
  doc('category', 'shelf', { allowedChildren: ['product'], attributes: [
    field('featured', 'reference', { target: 'product' }),
    field('history', 'list', { items: 'money' })
  ] }),
  doc('field', 'audit', { attributes: [field('note', 'text')] }),
  doc('relation', 'stores', { source: 'shelf', target: 'product', bundles: ['audit'] }),
  doc('category', 'unrelated', { role: 'tree' })];

test('Money reaches two attributes', async t => {
  const { session, contents } = await fixture(t, docs);
  const window = await session.query({ type: 'schemaWindow', id: 'money' });
  assert.equal(window.nodes.filter(n => n.ref.id === 'money').length, 1);
  const usages = window.edges.filter(e => e.family === 'field' && e.source.id === 'product');
  assert.deepEqual(new Set(usages.map(e => e.key)), new Set(['purchase_price', 'selling_price']));
  assert.equal(new Set(usages.map(e => e.id)).size, 2);
  assert.equal(window.edges.find(e => e.source.id === 'shelf' && e.family === 'field').key, 'history[]');
  const node = id => window.nodes.find(n => n.ref.id === id);
  const base = node('product').fields.find(f => f.key === 'purchase_price');
  const inherited = node('perishable').fields.find(f => f.key === 'purchase_price');
  assert.deepEqual(inherited.definitionRef, base.definitionRef);
  assert.deepEqual(base.typeRef, ref('money'));
  assert.deepEqual([base.inherited, inherited.inherited], [false, true]);
  assert.equal(node('unrelated'), undefined);
  assert.equal(window.complete, true);

  const whole = await session.query({ type: 'schemaWindow' });
  assert.equal(whole.nodes.length, 7);
  assert.deepEqual(whole.nodes.filter(n => n.role).map(n => [n.ref.id, n.role]), [['unrelated', 'tree']]);
  const has = (family, source, target) => whole.edges.some(e => e.family === family &&
    e.source.id === source && e.target.id === target);
  assert.equal(has('inherits', 'perishable', 'product'), true);
  assert.equal(has('reference', 'shelf', 'product'), true);
  assert.equal(has('children', 'shelf', 'product'), true);
  assert.equal(has('source', 'stores', 'shelf'), true);
  assert.equal(has('target', 'stores', 'product'), true);
  assert.equal(has('bundle', 'stores', 'audit'), true);

  // Previewing a required field reports impact and writes nothing.
  const before = contents();
  const diff = await session.preview([{ op: 'put', doc: { ...product,
    attributes: [...product.attributes, field('sku', 'text', { required: true })] } }], await session.ready());
  assert.deepEqual(diff.blocking, []);
  assert.deepEqual(contents(), before);
});

test('large schemas page within the window and never repeat an edge', async t => {
  const many = Array.from({ length: 260 }, (_, i) => doc('category', 'kind-' + i, { parent: 'root' }));
  const { session } = await fixture(t, [doc('category', 'root', {}), ...many]);
  const seen = new Set(), nodes = new Set();
  let cursor = null, pages = 0;
  do {
    const window = await session.query({ type: 'schemaWindow', id: 'root', cursor });
    assert.ok(window.nodes.length <= 200 && window.edges.length <= 400);
    assert.equal(window.nodes.some(n => n.ref.id === 'root'), true);
    for (const edge of window.edges) {
      assert.equal(seen.has(edge.id), false);
      seen.add(edge.id);
    }
    for (const n of window.nodes) nodes.add(n.ref.id);
    cursor = window.next;
    pages++;
  } while (cursor);
  assert.deepEqual([pages, seen.size, nodes.size], [2, 260, 261]);
  await assert.rejects(session.query({ type: 'schemaWindow', id: 'absent' }), { code: 'NOT_FOUND' });
});

test('a restricted reader never receives definitions', async t => {
  const { session, scope } = await fixture(t, docs);
  scope.allowedCategories = ['product'];
  scope.operations = ['read'];
  scope.epoch++;
  await assert.rejects(session.query({ type: 'schemaWindow' }), { code: 'ACCESS_DENIED' });
});
