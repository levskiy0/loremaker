const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { parseDoc, formatDoc, pathFor } = require('../core/v2/document.cjs');
const { compileSchema } = require('../core/v2/schema.cjs');
const { previewPatch, changesFor } = require('../core/v2/patch.cjs');

const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const field = (key, type, data) => ({ key, name: key, type, ...data });
const category = (id, attributes = [], data) => doc('category', id, { attributes, ...data });
const entity = (id, category, attributes = {}, data) => doc('entity', id, { category, attributes, ...data });
const project = doc('project', 'shop');
const ref = (id, project = 'shop') => ({ project, id });
const put = doc => ({ op: 'put', doc });
const remove = id => ({ op: 'remove', id });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function catalog(docs, incoming = {}) {
  const files = new Map(docs.map(d => [pathFor(d), formatDoc(d)]));
  const byId = new Map(docs.map(d => [d.id, d]));
  const uses = new Map(Object.entries(incoming));
  for (const d of docs) {
    for (const id of [d.parent, d.category, ...d.bundles ?? []]) {
      if (!id) continue;
      if (!uses.has(id)) uses.set(id, []);
      uses.get(id).push(ref(d.id));
    }
  }
  return {
    revision: 'r1', files,
    definitions: () => docs.filter(d => ['project', 'category', 'field', 'type', 'relation'].includes(d.kind)),
    get: id => byId.get(id),
    hash: path => files.has(path) ? sha(files.get(path)) : null,
    usages: id => uses.get(id) ?? [],
    children: id => docs.filter(d => d.kind === 'entity' && d.parent === id)
  };
}

// Model installation using only the bytes handed to the transaction boundary.
function projectFiles(source, diff) {
  const files = new Map(source.files);
  for (const change of changesFor(diff)) {
    assert.equal(change.expectedHash, source.hash(change.path));
    if (change.bytes === null) files.delete(change.path);
    else {
      assert.equal(sha(change.bytes), change.hash);
      files.set(change.path, change.bytes);
    }
  }
  return files;
}

const weapons = f => category('weapons', [f, field('name', 'text')]);
const simple = n => weapons(field('damage', 'integer', { default: n }));
const composite = weapons(field('damage', 'composite', {
  attributes: [field('points', 'integer', { required: true })], default: { points: 20 }
}));
const swords = category('swords', [], { parent: 'weapons' });

test('one definition, 500 swords', async () => {
  const items = Array.from({ length: 500 }, (_, i) => entity('sword-' + i, 'swords', i % 2 ? { damage: 150 } : {}));
  const index = catalog([project, simple(10), swords, ...items]);
  const hashes = files => items.map(e => sha(files.get(pathFor(e))));
  const originalHashes = hashes(index.files);
  const next = await previewPatch(index, 'r1', [put(simple(20))]);
  assert.deepEqual(next.touchedPaths, ['categories/weapons/category.md']);
  const projected = projectFiles(index, next);
  assert.deepEqual(hashes(projected), originalHashes);
  const changed = parseDoc(pathFor(simple(20)), projected.get(pathFor(simple(20))));
  const schema = compileSchema([changed, swords]);
  const inherited = schema.resolve(items[0], 'damage');
  const explicit = schema.resolve(items[1], 'damage');
  assert.deepEqual([inherited.value, explicit.value], [20, 150]);

  const current = catalog([project, changed, swords, ...items]);
  const diff = await previewPatch(current, 'r1', [put(composite)]);
  assert.deepEqual(diff.touchedPaths, ['categories/weapons/category.md']);
  assert.equal(diff.counts.needsReview, 250);
  assert.equal(diff.preview.length, 50);
  assert.equal(diff.review.length, 50);
  assert.deepEqual(diff.review[0], {
    ref: ref('sword-1'), file: pathFor(items[1]), path: 'damage', code: 'NEEDS_REVIEW', source: 'attributes'
  });
  assert.equal(diff.blocking.length, 0);
  const files = projectFiles(current, diff);
  const hashesAfterDefinitionEdit = hashes(files);
  assert.deepEqual(hashesAfterDefinitionEdit, originalHashes);
  const updated = compileSchema([parseDoc(pathFor(composite), files.get(pathFor(composite))), swords]);
  const unresolved = updated.resolve(items[1], 'damage', { editor: true });
  assert.equal(unresolved.state, 'needs_review');
  assert.equal(unresolved.raw, 150);
  assert.equal(unresolved.value, undefined);
  assert.equal(updated.resolve(items[0], 'damage.points').value, 20);
  const page = await previewPatch(current, 'r1', [put(composite)], { offset: 50, limit: 500 });
  assert.equal(page.reviewId, diff.reviewId);
  assert.equal(page.preview.length, 100);
  assert.equal(page.review.length, 100);
  assert.deepEqual(page.review[0].ref, ref('sword-101'));
  assert.ok(!page.preview.some(r => diff.preview.find(f => f.id === r.id)));

  const owner = entity('holder', 'swords', {}, { parent: 'sword-1' });
  const after = catalog([project, composite, swords, ...items, owner]);
  const selected = items[1];
  const edit = attributes => previewPatch(after, 'r1', [put({ ...selected, attributes })]);
  const unrelated = await edit({ damage: 150, name: 'Épée' });
  assert.equal(unrelated.counts.needsReview, 1);
  assert.equal(parseDoc(pathFor(selected), projectFiles(after, unrelated).get(pathFor(selected))).attributes.damage, 150);
  assert.ok((await edit({ damage: 151 })).blocking.length);
  assert.ok((await previewPatch(after, 'r1', [remove(selected.id)])).blocking.length);
  for (const attributes of [{ damage: { points: 30 } }, {}]) {
    const fix = await edit(attributes);
    assert.deepEqual(fix.preview, [ref(selected.id)]);
    assert.deepEqual(fix.touchedPaths, [pathFor(selected)]);
    assert.equal(fix.counts.needsReview, 0);
    const repaired = updated.resolve(parseDoc(pathFor(selected), projectFiles(after, fix).get(pathFor(selected))), 'damage');
    assert.equal(repaired.state, 'valid');
    assert.equal(repaired.value.points, attributes.damage ? 30 : 20);
    assert.equal(repaired.explicit, !!attributes.damage);
  }
});

test('manifest initialization and reviewed bytes stay private, deterministic and bound to the base', async () => {
  const index = catalog([]);
  const first = await previewPatch(index, 'r1', [put(project)]);
  assert.deepEqual(first.expectedHashes, { 'project.md': null });
  assert.deepEqual(first.preview, [ref('shop')]);
  assert.deepEqual(parseDoc('project.md', changesFor(first)[0].bytes), project);
  assert.equal(first.reviewId, (await previewPatch(index, 'r1', [put(project)])).reviewId);
  const next = await previewPatch(index, 'r1', [put({ ...project, body: 'private text' })]);
  assert.notEqual(first.reviewId, next.reviewId);
  assert.ok(!JSON.stringify(next).includes('private text'));
  assert.throws(() => changesFor(structuredClone(next)));
  changesFor(next)[0].bytes.fill(0);
  assert.equal(parseDoc('project.md', changesFor(next)[0].bytes).body, 'private text');
  assert.throws(() => next.touchedPaths.push('foreign.md'));
  index.revision = 'r2';
  const stale = await previewPatch(index, 'r1', [put(project)]);
  assert.equal(stale.blocking[0].code, 'STALE_BASE');
  assert.throws(() => changesFor(stale));
  assert.notEqual((await previewPatch(index, 'r2', [put(project)])).reviewId, first.reviewId);
  const existing = catalog([project]);
  existing.files.set('project.md', Buffer.from(formatDoc(project).toString().replaceAll('\n', '\r\n')));
  const revision = await previewPatch(existing, 'r1', [put({ ...project, name: 'Edited' })]);
  assert.equal(revision.expectedHashes['project.md'], sha(existing.files.get('project.md')));
  existing.files.set('project.md', formatDoc(project));
  assert.notEqual((await previewPatch(existing, 'r1', [put({ ...project, name: 'Edited' })])).reviewId, revision.reviewId);
});

test('a catalog with a project ID still blocks removal of its manifest', async () => {
  const index = catalog([project]);
  index.projectId = project.id;
  const diff = await previewPatch(index, 'r1', [remove(project.id)]);
  assert.equal(diff.blocking[0]?.code, 'MANIFEST');
  assert.throws(() => changesFor(diff), { code: 'UNREVIEWED_PATCH' });
});

test('malformed operations, definitions, missing targets and invalid new values block the whole patch', async () => {
  const index = catalog([project, simple(10), swords, entity('e', 'swords')]);
  for (const [op, code] of [
    [{ op: 'put', doc: project, path: 'x' }, 'INVALID_OP'],
    [{ op: 'save', id: 'e' }, 'INVALID_OP'],
    [remove('absent'), 'UNKNOWN_ID'],
    [remove('shop'), 'MANIFEST'],
    [put(doc('project', 'new')), 'MANIFEST'],
    [put(category('e')), 'KIND_CHANGE'],
    [put(category('../x')), 'INVALID_ID'],
    [put({ ...swords, parent: 'swords' }), 'CATEGORY_CYCLE'],
    [put(simple('20')), 'INVALID_DEFAULT'],
    [put(category('c', [field('r', 'reference', { default: ref('absent') })])), 'TARGET_MISSING'],
    [put(entity('new', 'swords', { damage: false })), 'NEEDS_REVIEW']
  ]) {
    const diff = await previewPatch(index, 'r1', [op]);
    assert.equal(diff.blocking[0]?.code, code, JSON.stringify(op));
    assert.throws(() => changesFor(diff));
  }
  const requireDamage = put(weapons(field('damage', 'integer', { required: true })));
  const review = await previewPatch(index, 'r1', [requireDamage]);
  assert.equal(review.review[0].code, 'MISSING_REQUIRED');
  assert.equal(review.blocking.length, 0);
  const diff = await previewPatch(index, 'r1', [requireDamage, put(entity('new', 'swords'))]);
  assert.equal(diff.blocking[0].code, 'MISSING_REQUIRED');
  assert.equal(diff.counts.blocking, 1);
});

test('only unchanged incompatible values survive nested edits at escaped map paths', async () => {
  const definition = category('gear', [field('rows', 'map', {
    values: { type: 'composite', attributes: [field('qty', 'integer'), field('note', 'text')] }
  })]);
  const row = (qty, note) => entity('item', 'gear', { rows: { 'new\\.list': { qty, note } } },
    { body: 'Ünicode article\r\n' });
  const index = catalog([project, definition, row(false, 'before')]);
  const ok = await previewPatch(index, 'r1', [put(row(false, 'after'))]);
  assert.deepEqual(ok.blocking, []);
  assert.deepEqual(parseDoc(pathFor(row()), changesFor(ok)[0].bytes), row(false, 'after'));
  const diff = await previewPatch(index, 'r1', [put(row('bad', 'after'))]);
  assert.equal(diff.blocking[0].path, 'rows.new\\\\\\.list.qty');
  const changed = category('gear', [field('rows', 'text')]);
  const both = await previewPatch(index, 'r1', [put(changed), put(row(2, 'new'))]);
  assert.equal(both.blocking[0].code, 'NEEDS_REVIEW');
});

test('reverse usages cover named types, bundles, branches and saved expressions without other entities', async () => {
  const money = doc('type', 'money', { attributes: [field('amount', 'integer')] });
  const bundle = doc('field', 'prices', field('price', 'money'));
  const shop = category('goods', [], { bundles: ['prices'] });
  const leaf = category('toys', [], { parent: 'goods' });
  const toy = entity('car', 'toys', { price: { amount: 10 } });
  const sheet = doc('sheet', 'reports', { view: { rules: [{ category: 'toys', field: 'price.amount' }] } });
  const index = catalog([project, money, bundle, shop, leaf, toy, sheet, category('other'), entity('other-item', 'other')],
    { money: [ref('prices')], toys: [{ ...ref('reports'), field: 'price.amount' }] });
  const original = index.get;
  index.get = id => {
    if (id === 'other-item') throw new Error('Unexpected unrelated read');
    return original(id);
  };
  const diff = await previewPatch(index, 'r1', [put({ ...money, attributes: [field('amount', 'text')] })]);
  assert.deepEqual(diff.blocking, []);
  assert.deepEqual(diff.review.map(x => x.path), ['price.amount']);
  assert.deepEqual(new Set(diff.preview.map(r => r.id)), new Set(['money', 'prices', 'goods', 'toys', 'car', 'reports']));
  for (const op of [remove('prices'), remove('money'), put(category('goods')), put({ ...money, attributes: [] })]) {
    assert.ok((await previewPatch(index, 'r1', [op])).blocking.length);
  }
  const clear = [put(category('goods')), put(entity('car', 'toys'))];
  assert.equal((await previewPatch(index, 'r1', clear)).blocking[0].code, 'REFERENCED_FIELD');
  assert.equal((await previewPatch(index, 'r1', [...clear, put({ ...sheet, name: 'New' })])).blocking[0].code,
    'REFERENCED_FIELD');
  const clean = await previewPatch(index, 'r1', [...clear, put(doc('sheet', 'reports')), remove('prices'), remove('money')]);
  assert.deepEqual(clean.blocking, []);
});

test('composed moves check incoming typed references and both paths against final membership', async () => {
  const source = category('source', [field('owner', 'reference', { target: 'old' })]);
  const old = category('old');
  const other = category('other');
  const a = entity('a', 'source', { owner: ref('b') });
  const b = entity('b', 'old');
  const index = catalog([project, source, old, other, a, b], { b: [ref('a')] });
  const move = { op: 'move', id: 'b', category: 'other', parent: null };
  assert.ok((await previewPatch(index, 'r1', [remove('b')])).blocking.length);
  assert.equal((await previewPatch(index, 'r1', [move])).blocking[0].code, 'TARGET_TYPE');
  const next = entity('new', 'old');
  const replace = put(entity('a', 'source', { owner: ref('new') }));
  const fixed = await previewPatch(index, 'r1', [remove('b'), replace, put(next)]);
  assert.deepEqual(fixed.blocking, []);
  assert.equal(projectFiles(index, fixed).has(pathFor(b)), false);
  const moved = await previewPatch(index, 'r1', [put({ ...b, body: 'text' }), move, put(next), replace]);
  assert.deepEqual(moved.blocking, []);
  const paths = projectFiles(index, moved);
  assert.equal(paths.has(pathFor(b)), false);
  const destination = 'categories/other/objects/b.md';
  assert.deepEqual(parseDoc(destination, paths.get(destination)), entity('b', 'other', {}, { body: 'text' }));
  assert.equal(moved.expectedHashes[destination], null);
  assert.equal(moved.expectedHashes[pathFor(b)], index.hash(pathFor(b)));
  const incoming = put(entity('new', 'source', { owner: ref('b') }));
  assert.equal((await previewPatch(index, 'r1', [remove('b'), remove('a'), incoming])).blocking[0].code,
    'TARGET_MISSING');
});

test('acknowledgment applies only to incoming sheet shortcuts and survives no replacement', async () => {
  const target = doc('sheet', 'target');
  const from = doc('sheet', 'from', { links: [{ id: 'go', to: ref('target') }] });
  const index = catalog([project, target, from], { target: [ref('from')] });
  const removeSheet = { ...remove('target'), acknowledgeBrokenShortcuts: true };
  assert.equal((await previewPatch(index, 'r1', [remove('target')])).blocking[0].code, 'REFERENCED');
  const broken = await previewPatch(index, 'r1', [removeSheet]);
  assert.deepEqual(broken.blocking, []);
  assert.equal(broken.review[0].code, 'BROKEN_SHORTCUT');
  assert.deepEqual(broken.touchedPaths, ['sheets/target.md']);
  const detached = await previewPatch(index, 'r1', [remove('target'), put(doc('sheet', 'from'))]);
  assert.deepEqual(detached.blocking, []);
  const plan = doc('plan', 'p', { targets: [ref('target')] });
  assert.equal((await previewPatch(index, 'r1', [put(plan), removeSheet])).blocking[0].code, 'REFERENCED');
  assert.equal((await previewPatch(index, 'r1', [removeSheet, put(target)])).counts.brokenShortcuts, 0);
});

test('only existing shortcuts retain a broken destination after a sheet edit', async () => {
  const link = { id: 'go', to: ref('gone') };
  const other = { id: 'there', to: ref('elsewhere', 'remote') };
  const from = doc('sheet', 'from', { links: [link, other] });
  const index = catalog([project, from]);
  const edit = data => previewPatch(index, 'r1', [put({ ...from, ...data })]);
  const rename = await edit({ name: 'Renamed', links: [other, structuredClone(link)] });
  assert.deepEqual(rename.blocking, []);
  assert.deepEqual(rename.review.map(i => [i.code, i.path]), [['BROKEN_SHORTCUT', 'gone']]);
  for (const change of [
    { id: 'copy' }, { links: [{ ...link, id: 'new' }] },
    { links: [{ ...link, to: ref('different') }] }, { links: [{ ...other, to: ref('elsewhere') }] },
    { links: [{ ...link, focus: ref('gone') }] }, { 'links.0.to': ref('gone') }
  ]) {
    assert.equal((await edit(change)).blocking[0]?.code, 'REFERENCED');
  }
  assert.equal((await edit({ links: [link, link] })).blocking[0]?.code, 'DUPLICATE_SHORTCUT');
  assert.equal((await edit({ links: [] })).counts.brokenShortcuts, 0);
});

test('a shortcut without a link ID can be retained in place but cannot be copied', async () => {
  const target = doc('sheet', 'target');
  const link = { to: ref('target') };
  const from = doc('sheet', 'from', { links: [link] });
  const before = catalog([project, target, from], { target: [ref('from')] });
  const removeSheet = { ...remove('target'), acknowledgeBrokenShortcuts: true };
  assert.equal((await previewPatch(before, 'r1', [removeSheet])).counts.brokenShortcuts, 1);
  const after = catalog([project, from]);
  assert.equal((await previewPatch(after, 'r1', [put(from)])).counts.brokenShortcuts, 1);
  const copy = await previewPatch(after, 'r1', [put({ ...from, links: [link, link] })]);
  assert.equal(copy.blocking[0].code, 'REFERENCED');
});

test('acknowledging a deletion cannot authorize any new incoming shortcut', async () => {
  const target = doc('sheet', 'target');
  const link = { id: 'go', to: ref('target') };
  const from = doc('sheet', 'from', { links: [link] });
  const index = catalog([project, target, from], { target: [ref('from')] });
  const removeSheet = { ...remove('target'), acknowledgeBrokenShortcuts: true };
  const edit = data => previewPatch(index, 'r1', [removeSheet, put({ ...from, ...data })]);
  assert.equal((await edit({ id: 'copy' })).blocking[0]?.code, 'REFERENCED');
  assert.equal((await edit({ links: [link, { ...link, id: 'two' }] })).blocking[0]?.code, 'REFERENCED');
  const renamed = await edit({ name: 'Renamed' });
  assert.deepEqual(renamed.blocking, []);
  assert.equal(renamed.counts.brokenShortcuts, 1);
  const unconfirmed = await previewPatch(index, 'r1', [remove('target'), put(from)]);
  assert.equal(unconfirmed.blocking[0]?.code, 'REFERENCED');
});

test('projected ownership and unique candidates include new local writes and exclude moved rows', async () => {
  const group = category('group', [field('sku', 'text', { unique: true })], { allowedChildren: ['group'] });
  const old = entity('one', 'group', { sku: 'a' });
  const index = catalog([group, category('other'), old]);
  index.projectId = 'shop';
  index.uniqueCandidates = () => [ref('one')];
  const add = put(entity('two', 'group', { sku: 'a' }));
  const move = { op: 'move', id: 'one', category: 'other', parent: null };
  const swap = await previewPatch(index, 'r1', [add, move, put(entity('one', 'other'))]);
  assert.deepEqual(swap.blocking, []);
  const duplicate = await previewPatch(index, 'r1', [add, put(entity('one', 'group', { sku: 'a' }))]);
  assert.equal(duplicate.blocking[0].code, 'NOT_UNIQUE');
  const parent = put(entity('root', 'group'));
  const child = put(entity('child', 'other', {}, { parent: 'root' }));
  const denied = await previewPatch(index, 'r1', [parent, child]);
  assert.ok(denied.blocking.some(issue => issue.path === 'children.child'));
  const sameId = ref('one', 'remote');
  const source = category('source', [field('owner', 'reference')]);
  const assign = put(entity('user', 'source', { owner: sameId }));
  assert.equal((await previewPatch(index, 'r1', [put(source), assign])).blocking[0].code, 'TARGET_MISSING');
  index.getRef = r => r.project === 'remote' ? entity('one', 'other') : undefined;
  assert.deepEqual((await previewPatch(index, 'r1', [put(source), assign, remove('one')])).blocking, []);
});

test('relations preserve reviewed attributes by edge ID and block newly invalid targets', async () => {
  const relation = doc('relation', 'r', { attributes: [field('rank', 'integer')] });
  const edge = (id, rank, target) => ({ id, type: 'r', attributes: { rank }, weight: 1, target: ref(target) });
  const owner = (...relations) => entity('owner', 'goods', {}, { relations });
  const a = edge('a', 'bad', 'one'), b = edge('b', 0, 'one');
  const index = catalog([project, category('goods'), category('other'), relation, owner(a, b),
    entity('one', 'goods'), entity('two', 'goods')], { r: [ref('owner')] });
  const ok = await previewPatch(index, 'r1', [put(owner(b, a))]);
  assert.deepEqual(ok.blocking, []);
  assert.equal(ok.review[0].path, 'relations.1.attributes.rank');
  const invalid = await previewPatch(index, 'r1', [
    put({ ...relation, target: 'other' }), put(owner(edge('a', 'bad', 'two'), b))
  ]);
  assert.ok(invalid.blocking.some(i => i.code === 'TARGET_TYPE' && i.path === 'relations.0.target'));
});

test('defaults check references inside named types including empty composites', async () => {
  const index = catalog([project]);
  const empty = field('nothing', 'composite', { default: {} });
  assert.deepEqual((await previewPatch(index, 'r1', [put(category('test', [empty]))])).blocking, []);
  const named = doc('type', 'nested', { attributes: [field('owner', 'reference')] });
  const cat = category('test', [field('assigned', 'list', { items: 'nested', default: [{ owner: ref('missing') }] })]);
  assert.equal((await previewPatch(index, 'r1', [put(named), put(cat)])).blocking[0].code, 'TARGET_MISSING');
});

test('preview rejects an occupied destination and an index that changes during review', async () => {
  const index = catalog([project, simple(10)]);
  const e = entity('new', 'weapons');
  index.files.set(pathFor(e), Buffer.from('Unmarked note'));
  const occupied = await previewPatch(index, 'r1', [put(e)]);
  assert.equal(occupied.blocking[0].code, 'PATH_CONFLICT');
  assert.throws(() => changesFor(occupied));
  index.files.delete(pathFor(e));
  const accepting = await previewPatch(index, 'r1', [put(e)]);
  const { bytes } = changesFor(accepting)[0];
  assert.equal(bytes.buffer.byteLength, bytes.length, 'backing store must contain only the returned file');
  const hash = index.hash;
  index.hash = path => { index.revision = 'r2'; return hash(path); };
  const stale = await previewPatch(index, 'r1', [put(e)]);
  assert.equal(stale.blocking[0].code, 'STALE_BASE');
  assert.throws(() => changesFor(stale));
});

test('an edited display expression uses its new field even when an older dependency disappeared', async () => {
  const view = field => doc('sheet', 'overview', { expression: field });
  const index = catalog([project, simple(10), view('damage')], {
    weapons: [{ ...ref('overview'), field: 'damage' }]
  });
  index.references = function* (d) {
    if (d.expression) yield { ...ref('weapons'), field: d.expression };
  };
  const edit = put(category('weapons', [field('size', 'integer')]));
  const bad = await previewPatch(index, 'r1', [edit, put(view('other'))]);
  assert.equal(bad.blocking[0].code, 'REFERENCED_FIELD');
  assert.equal(bad.blocking[0].path, 'other');
  const ok = await previewPatch(index, 'r1', [edit, put(view('size'))]);
  assert.deepEqual(ok.blocking, []);
});

test('a field named relations cannot borrow the review state of an edge at the same path', async () => {
  const goods = category('goods', [field('relations', 'list', {
    items: { type: 'composite', attributes: [field('target', 'integer')] }
  })]);
  const edge = { id: 'out', type: 'r', target: ref('item'), weight: 1 };
  const owner = target => entity('owner', 'goods', { relations: [{ target }] }, { relations: [edge] });
  const index = catalog([project, goods, doc('relation', 'r'), owner('old'), entity('item', 'goods')]);
  const bad = await previewPatch(index, 'r1', [put(owner('new'))]);
  assert.equal(bad.counts.blocking, 1);
  assert.equal(bad.blocking[0].path, 'relations.0.target');
  assert.equal(bad.blocking[0].source, 'attributes');
  assert.throws(() => changesFor(bad));
  const ok = await previewPatch(index, 'r1', [put({ ...owner('old'), name: 'Renamed' })]);
  assert.deepEqual(ok.blocking, []);
  assert.equal(ok.review[0].source, 'attributes');
});

test('saved and staged expressions must keep a valid index when a map becomes a list', async () => {
  const row = { type: 'composite', attributes: [field('qty', 'integer')] };
  const map = category('goods', [field('rows', 'map', { values: row })]);
  const list = category('goods', [field('rows', 'list', { items: row })]);
  const display = key => doc('sheet', 'overview', { view: { rules: [{ category: 'goods', field: 'rows.' + key + '.qty' }] } });
  const index = catalog([project, map, display('apple')], {
    goods: [{ ...ref('overview'), field: 'rows.apple.qty' }]
  });
  for (const ops of [[put(list)], [put(list), put(display('apple'))], [put(list), put(display('01'))]]) {
    const diff = await previewPatch(index, 'r1', ops);
    assert.equal(diff.blocking[0]?.code, 'REFERENCED_FIELD');
  }
  for (const ops of [[put(map)], [put(list), put(display('0'))], [put(list), put(display('12'))]]) {
    assert.deepEqual((await previewPatch(index, 'r1', ops)).blocking, []);
  }
});

test('malformed primitive members produce a blocked preview instead of a thrown traversal error', async () => {
  const index = catalog([project]);
  const bad = category('goods', [field('label', 'text', { attributes: {} })]);
  const diff = await previewPatch(index, 'r1', [put(bad)]);
  assert.equal(diff.blocking[0]?.code, 'INVALID_FIELD');
  assert.throws(() => changesFor(diff));
});

test('a sheet cannot reuse a shortcut ID even for a live or remote second destination', async () => {
  const target = doc('sheet', 'target');
  const link = { id: 'go', to: ref('target') };
  const from = doc('sheet', 'from', { links: [link] });
  const index = catalog([project, target, from], { target: [ref('from')] });
  const deletion = { ...remove('target'), acknowledgeBrokenShortcuts: true };
  for (const to of [ref('from'), ref('elsewhere', 'remote')]) {
    const other = { id: 'go', to };
    for (const links of [[link, other], [other, link]]) {
      const diff = await previewPatch(index, 'r1', [deletion, put({ ...from, links })]);
      assert.equal(diff.blocking[0]?.code, 'DUPLICATE_SHORTCUT');
      assert.throws(() => changesFor(diff));
    }
  }
});

test('acknowledging multiple shortcuts does not waive a separate non-shortcut use in that sheet', async () => {
  const target = doc('sheet', 'target');
  const links = ['go', 'again'].map(id => ({ id, to: ref('target') }));
  const from = doc('sheet', 'from', { links, selection: [ref('target')] });
  const index = catalog([project, target, from], { target: [ref('from')] });
  const diff = await previewPatch(index, 'r1', [{ ...remove('target'), acknowledgeBrokenShortcuts: true }]);
  assert.equal(diff.blocking[0]?.code, 'REFERENCED');
  assert.equal(diff.counts.brokenShortcuts, 2);
  assert.throws(() => changesFor(diff));
});
