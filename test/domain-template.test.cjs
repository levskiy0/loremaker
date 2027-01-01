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

for (const id of ['company', 'database', 'design-system', 'game', 'shop', 'software']) for (const samples of [false, true])
  test(`${id} joins an empty project ${samples ? 'with' : 'without'} its samples`, async t => {
    const f = await fixture(t);
    const plan = await f.ask({ type: 'templatePlan', template: id, samples });
    const on = await f.ask({ type: 'features', set: Object.fromEntries(plan.missingModules.map(key => [key, true])) });
    await f.apply([...plan.ops, ...on.ops]);
  });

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

test('a removed record stays removed, a reinstall fills only what is missing', async t => {
  const f = await fixture(t);
  const plan = () => f.ask({ type: 'templatePlan', template: 'shop', samples: true });
  const first = await plan();
  await f.apply(first.ops);
  const { items } = await f.ask({ type: 'page' });
  const all = await Promise.all(items.map(async ({ ref }) => (await f.ask({ type: 'get', ref })).header));
  const gone = all.find(item => !all.some(other => other.relations?.some(link => link.target.id === item.id)));
  await f.apply([{ op: 'remove', id: gone.id }]);
  const again = await plan();
  assert.deepEqual(again.issues.map(i => [i.code, i.id]), [['LOCAL_REMOVAL', gone.id]]);
  assert.deepEqual([again.ops, again.counts.skipped], [[], 1]);
});

test('a source is exactly one whole template', async t => {
  const f = await fixture(t);
  const source = (extra, documents = '[]') => `---\nlore: 2\nkind: template\nid: own\nname: Own\ndocuments: ${documents}\n${extra}---\n`;
  const plan = query => f.ask({ type: 'templatePlan', ...query });
  assert.equal((await plan({ source: source('') })).counts.created, 0);
  await assert.rejects(plan({}), { code: 'INVALID_QUERY' });
  await assert.rejects(plan({ template: 'shop', source: source('') }), { code: 'INVALID_QUERY' });
  await assert.rejects(plan({ template: 'nothing' }), { code: 'NOT_FOUND' });
  const things = count => '[' + Array.from({ length: count }, (_, i) => `{kind: category, id: c${i}, name: C}`).join(', ') + ']';
  assert.equal((await plan({ source: source('', things(99)) })).counts.created, 99);
  await assert.rejects(plan({ source: source('', things(100)) }), { code: 'TEMPLATE_LIMIT' });
  for (const [extra, documents] of [['', '{}'], ['samples: 1\n'], ['requires: [magic]\n'], ['parameters: [{key: a, type: list}]\n'], ['parameters: [{key: __proto__, type: text}]\n'],
    ['parameters: [1]\n'], ['', '[{kind: category, id: a, name: A}, {kind: category, id: a, name: B}]'], ['', '[{kind: category, name: A}]'], ['', '[1]']]) {
    await assert.rejects(plan({ source: source(extra, documents) }), { code: 'INVALID_TEMPLATE' }, extra + documents);
  }
  // Every parameter type takes its own values and nothing else.
  const typed = (type, value) => plan({ source: source(`parameters: [{key: p, type: ${type}}]\n`), parameters: { p: value } }).then(() => true, error => error.code);
  const no = 'INVALID_PARAMETER';
  assert.deepEqual(await Promise.all([typed('text', 'a'), typed('text', 1), typed('integer', 1), typed('integer', 1.5), typed('number', 1.5), typed('number', '1.5'),
    typed('decimal', '1.50'), typed('decimal', 'x'), typed('boolean', false), typed('boolean', 'false')]), [true, no, true, no, true, no, true, no, true, no]);
});

test('an exported record keeps a parent that travels and drops one that stays', async t => {
  const f = await fixture(t, [doc('category', 'tools'), doc('entity', 'box', { category: 'tools' }), doc('entity', 'drill', { category: 'tools', parent: 'box', folder: 'shelf' })]);
  const samples = async ids => parseDoc('templates/kit.md', Buffer.from((await f.ask({ type: 'templateExport', id: 'kit', name: 'Kit', ids })).source)).samples;
  assert.equal((await samples(['drill'])).find(item => item.id === 'drill').parent, undefined);
  assert.equal((await samples(['drill', 'box'])).find(item => item.id === 'drill').parent, '@box');
  // A folder belongs to the project it was made in.
  assert.equal((await samples(['drill'])).find(item => item.id === 'drill').folder, undefined);
  await assert.rejects(samples(['blank']), { code: 'INVALID_TEMPLATE' });
  await assert.rejects(samples(['ghost']), { code: 'NOT_FOUND' });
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
