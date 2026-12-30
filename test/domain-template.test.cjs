const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { formatDoc, pathFor, parseDoc } = require('../core/v2/document.cjs');
const { openSession } = require('../core/session.cjs');

const doc = (kind, id, data = {}) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const localToken = 'sk-local0123456789abcdefghij';

async function fixture(t, docs = []) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-template-'));
  const root = path.join(base, 'root');
  const profile = { principal: 'editor', roots: { blank: root }, allowedCategories: '*', allowedFields: '*',
    audiences: '*', operations: ['read', 'preview', 'commit'], epoch: 1 };
  for (const d of [doc('project', 'blank', { modules: [] }), ...docs]) {
    const file = path.join(root, pathFor(d));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(d));
  }
  const session = await openSession(root, profile, { cacheDir: path.join(base, 'index') });
  t.after(async () => {
    await session.close();
    fs.rmSync(base, { recursive: true, force: true });
  });
  await session.ready();
  const ask = query => session.query({ fresh: true, ...query });
  async function apply(ops) {
    const diff = await session.preview(ops, await session.ready());
    assert.deepEqual(diff.blocking, []);
    await session.commit(diff.reviewId);
    await session.ready();
    return diff;
  }
  function files(dir = root) {
    return fs.readdirSync(dir, { recursive: true }).filter(name => name.endsWith('.md')).sort();
  }
  return { root, session, ask, apply, files };
}

test('repeat install and toggle features', async t => {
  const f = await fixture(t);
  const listed = await f.ask({ type: 'templates' });
  assert.deepEqual(listed.items.map(i => [i.id, i.installed]), ['company', 'database', 'design-system', 'game', 'shop', 'software'].map(id => [id, false]));

  const definitionsOnly = await f.ask({ type: 'templatePlan', template: 'shop' });
  assert.equal(definitionsOnly.ops.some(op => op.doc.kind === 'entity'), false);
  const first = await f.ask({ type: 'templatePlan', template: 'shop', samples: true });
  assert.ok(first.counts.created > 0);
  await f.apply(first.ops);
  const written = f.files();
  const second = await f.ask({ type: 'templatePlan', template: 'shop', samples: true });
  assert.equal(second.counts.created, 0);
  assert.deepEqual(second.ops, []);
  assert.deepEqual(f.files(), written);
  assert.equal(parseDoc('project.md', fs.readFileSync(path.join(f.root, 'project.md'))).modules.length, 0);

  const products = await f.ask({ type: 'page' });
  const sku = [];
  for (const item of products.items) {
    const { header } = await f.ask({ type: 'get', ref: item.ref });
    if (header.attributes.sku) sku.push(header);
  }
  assert.equal(sku[0].attributes.sku, 'A-10');
  assert.equal(products.items.length, 3);

  // A local edit survives a repeated import, and so does a local removal.
  const edited = (await f.ask({ type: 'get', ref: sku[0].relations[0].target })).header;
  await f.apply([{ op: 'put', doc: { ...edited, body: 'Local note', attributes: { ...edited.attributes, windowDays: 90 } } }]);
  const drift = await f.ask({ type: 'templatePlan', template: 'shop', samples: true });
  assert.equal(drift.issues[0].code, 'LOCAL_CHANGE');
  assert.equal(drift.issues[0].id, edited.id);
  assert.equal(drift.ops.some(op => op.doc.id === edited.id), false);

  const sets = [{ scenarios: false, progression: false }, { scenarios: true }, { scenarios: false, progression: true },
    { scenarios: true }];
  const moduleCounts = [], togglePaths = new Set();
  const before = f.files().map(name => [name, fs.readFileSync(path.join(f.root, name), 'utf8')]);
  for (const set of sets) {
    const plan = await f.ask({ type: 'features', set });
    if (plan.ops.length) (await f.apply(plan.ops)).touchedPaths.forEach(p => togglePaths.add(p));
    moduleCounts.push((await f.ask({ type: 'features' })).modules.length);
  }
  assert.deepEqual(moduleCounts, [0, 1, 1, 2]);
  assert.deepEqual([...togglePaths], ['project.md']);
  for (const [name, text] of before) {
    if (name !== 'project.md') assert.equal(fs.readFileSync(path.join(f.root, name), 'utf8'), text);
  }
});

test('every shipped set installs next to the others, complete and only once', async t => {
  const f = await fixture(t);
  const { items } = await f.ask({ type: 'templates' });
  for (const { id, requires, samples } of items) {
    const plan = await f.ask({ type: 'templatePlan', template: id, samples: true });
    assert.deepEqual(plan.issues, [], id);
    // One commit, together with the switch that turns its pages on.
    assert.ok(plan.ops.length < 100, id);
    assert.deepEqual(plan.missingModules, requires, id);
    assert.ok(samples > 0, id);
    const before = JSON.stringify(plan.ops);
    assert.doesNotMatch(before, /"project":"project-(emberfall|market|northlight|ferry)"/, id);
    await f.apply(plan.ops);
    assert.equal((await f.ask({ type: 'templatePlan', template: id, samples: true })).ops.length, 0, id);
    for (const { doc: page } of plan.ops) for (const widget of page.view?.widgets ?? []) {
      const found = await f.ask({ type: 'widget', widget, limit: 10 });
      assert.equal(found.state, 'ok', id + '/' + widget.id + ' ' + found.reason);
    }
  }
  assert.ok((await f.ask({ type: 'templates' })).items.every(i => i.installed));
});

test('the generated sets are exactly what the demo sources describe', () => {
  const { sets, set, setFile } = require('../examples/build.cjs');
  for (const id of Object.keys(sets)) assert.ok(fs.readFileSync(setFile(id)).equals(set(id)), 'run npm run examples:build for ' + id);
});

test('export keeps external refs, omits runtime configuration and reimports under new ids', async t => {
  const f = await fixture(t, [
    doc('category', 'tools', { attributes: [{ key: 'owner', name: 'Owner', type: 'reference' },
      { key: 'note', name: 'Note', type: 'text' }] }),
    doc('entity', 'drill', { category: 'tools', connector: { token: localToken },
      attributes: { owner: { project: 'elsewhere', id: 'ann' }, note: localToken } })
  ]);
  const exported = await f.ask({ type: 'templateExport', id: 'kit', name: 'Tool kit', ids: ['drill'] });
  assert.ok(!exported.source.includes(localToken));
  assert.deepEqual(exported.omitted.sort(), ['drill.attributes.note', 'drill.connector']);
  const target = await fixture(t);
  const plan = await target.ask({ type: 'templatePlan', source: exported.source, samples: true });
  const entity = plan.ops.find(op => op.doc.kind === 'entity').doc;
  assert.notEqual(entity.id, 'drill');
  assert.equal(entity.category, plan.ops.find(op => op.doc.kind === 'category').doc.id);
  assert.deepEqual(entity.attributes.owner, { project: 'elsewhere', id: 'ann' });
  await target.apply(plan.ops);
});

test('a template cannot carry code, credentials or grants', async t => {
  const f = await fixture(t);
  const template = extra => `---\nlore: 2\nkind: template\nid: bad\nname: Bad\ndocuments:\n` +
    `  - {kind: category, id: things, name: Things, ${extra}}\n---\n`;
  for (const extra of ['script: rm -rf', `password: hunter2`, 'permissions: [commit]',
    `note: "${localToken}"`, 'run: !!js/function "x"']) {
    await assert.rejects(f.ask({ type: 'templatePlan', source: template(extra) }), extra);
  }
  const project = template('a: 1').replace('kind: category, id: things', 'kind: project, id: things');
  await assert.rejects(f.ask({ type: 'templatePlan', source: project }), { code: 'INVALID_TEMPLATE' });
  assert.deepEqual(f.files(), ['project.md']);
});

test('parameters are typed and applied', async t => {
  const f = await fixture(t);
  const plan = await f.ask({ type: 'templatePlan', template: 'shop', samples: true, parameters: { euWindow: 21 } });
  const windows = plan.ops.map(op => op.doc.attributes?.windowDays).filter(Boolean);
  assert.deepEqual(windows.sort(), [21, 30]);
  await assert.rejects(f.ask({ type: 'templatePlan', template: 'shop', parameters: { euWindow: 'soon' } }),
    { code: 'INVALID_PARAMETER' });
  await assert.rejects(f.ask({ type: 'templatePlan', template: 'shop', parameters: { nope: 1 } }),
    { code: 'INVALID_PARAMETER' });
});
