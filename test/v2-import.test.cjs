const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const Lore = require('../prototype/lore.js');
const Starters = require('../prototype/starters.js');
const { readProject } = require('../core/project.cjs');
const { parseDoc, pathFor, formatDoc } = require('../core/v2/document.cjs');
const { revisionFor } = require('../core/v2/commit.cjs');

function fixture(t) {
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-copy-'));
  const prev = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(parent, 'state');
  t.after(() => {
    if (prev === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = prev;
    fs.rmSync(parent, { recursive: true, force: true });
  });
  return name => path.join(parent, name);
}

function cli(...args) {
  const output = execFileSync(process.execPath, [path.join(__dirname, '../bin/lore.cjs'), ...args], { stdio: 'pipe' });
  return JSON.parse(output);
}

function put(root, key, bytes) {
  const file = path.join(root, key);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

function draft(root, model) {
  for (const [file, text] of Lore.pack(model)) put(root, file, text);
}

function files(root) {
  return fs.readdirSync(root, { recursive: true }).sort().filter(p => fs.statSync(path.join(root, p)).isFile());
}

function digest(root) {
  const hash = createHash('sha256');
  for (const p of files(root)) hash.update(JSON.stringify(p)).update(fs.readFileSync(path.join(root, p)));
  return hash.digest('hex');
}

function inspect(root) {
  const docs = new Map(), hashes = new Map();
  for (const p of files(root).filter(p => p.endsWith('.md'))) {
    const bytes = fs.readFileSync(path.join(root, p));
    const d = parseDoc(p, bytes);
    if (!d) continue;
    assert.ok(!docs.has(d.id));
    docs.set(d.id, d);
    hashes.set(p, createHash('sha256').update(bytes).digest('hex'));
  }
  const list = [...docs.values()];
  const edges = (d, role) => d.relations.filter(r => docs.get(r.type).role === role);
  const entities = list.filter(d => d.kind === 'entity' && d.legacy?.role === 'object');
  return {
    get: id => docs.get(id), edges, project: list.find(d => d.kind === 'project'),
    entities: entities.length, links: entities.reduce((sum, d) => sum + edges(d, 'link').length, 0),
    revision: revisionFor(hashes)
  };
}

test('copy existing examples', async t => {
  const at = fixture(t);
  const copies = {};
  for (const name of ['approval', 'sea-of-glass']) {
    const root = at(name), dest = at(name + '-copy');
    fs.cpSync(path.join(__dirname, '../examples', name), root, { recursive: true });
    const note = Buffer.from('\uFEFF# 手記\r\n\r\n~~~js\r\nconst answer = 42\r\n~~~\r\n');
    put(root, 'categories/notes/category.md', note);
    const sourceBefore = digest(root);
    const original = await readProject(root);
    const legacy = cli('validate', root);
    assert.equal(legacy.revision, original.revision);
    fs.mkdirSync(dest);
    const { receipt, idMap, warnings, counts } = cli('import-v1', root, '--out', dest);
    assert.deepEqual(warnings, []);
    const result = inspect(dest);
    const checked = cli('validate', dest);
    assert.equal(checked.valid, true);
    assert.deepEqual(checked.counts, counts);
    assert.equal(checked.revision, result.revision);
    assert.equal(receipt.revision, result.revision);
    assert.deepEqual(result.project.modules, []);
    assert.equal(result.project.name, original.model.title);
    assert.deepEqual(fs.readFileSync(path.join(dest, 'categories/notes/category.md')), note);
    for (const obj of original.model.objects) {
      const d = result.get(idMap.objects[obj.id]);
      assert.equal(d.legacy.id, obj.id);
      assert.equal(d.name, obj.name);
      assert.ok([d.description, d.body].filter(Boolean).join('\n\n').includes(obj.description.trim()) && d.body.includes(obj.history));
      assert.equal(d.art, obj.art);
      assert.deepEqual(d.tags, Lore.tags(obj.tags));
      const expected = original.model.links.filter(l => l.from === obj.id);
      assert.deepEqual(result.edges(d, 'link').map(r => [r.attributes.verb, r.target, r.weight]),
        expected.map(l => [l.verb, { project: result.project.id, id: idMap.objects[l.to] }, +l.weight]));
    }
    assert.equal(digest(root), sourceBefore);
    copies[name] = { ...result, idMap, counts };
  }
  const { approval, 'sea-of-glass': game } = copies;
  assert.deepEqual([approval.entities, game.entities, game.links], [6, 72, 255]);
  const { idMap, get, edges, counts } = game;
  assert.deepEqual([counts.scenarios, counts.steps, counts.ends, counts.trees, counts.ranks], [2, 7, 2, 1, 9]);
  assert.deepEqual([counts.totalEntities, counts.totalLinks], [93, 285]);
  const first = get(idMap.quests.stamp), second = get(idMap.quests.signal);
  assert.deepEqual([edges(second, 'requires-completion')[0].target.id, second.attributes.minLevel], [first.id, 3]);
  assert.equal(second.attributes.levelField, 'level');
  assert.equal(second.attributes.subject.id, idMap.objects.mara);
  assert.equal(second.attributes.coins, 80);
  const listen = get(idMap.scenes.listen);
  assert.equal(edges(second, 'start')[0].target.id, listen.id);
  assert.deepEqual([listen.parent, listen.order], [second.id, 1]);
  assert.equal(get(idMap.scenes.decode).order, 2);
  const branches = edges(listen, 'transition');
  assert.deepEqual(branches.map(e => e.target.id), [idMap.scenes.decode, idMap.scenes.climb]);
  assert.deepEqual([branches[0].attributes.key, branches[0].attributes.min], ['hearing', 2]);
  assert.equal(edges(get(idMap.scenes.decode), 'transition')[0].target.id, idMap.ends.signal);
  const hearing = get(idMap.ranks['people/hearing']);
  assert.equal(hearing.parent, idMap.trees.people);
  assert.deepEqual([hearing.attributes.cost, hearing.attributes.maxRank, hearing.attributes.field], [1, 2, 'hearing']);
  const prereq = edges(hearing, 'prerequisite')[0];
  assert.deepEqual([prereq.target.id, prereq.attributes.rank], [idMap.ranks['people/int'], 2]);
  assert.equal(edges(hearing, 'article')[0].target.id, idMap.objects.hearing);
  assert.equal(get(idMap.groups.swords).parent, idMap.groups.items);
});

test('init and import blank v1 projects without placeholder records', async t => {
  const at = fixture(t);
  const blank = at('Empty notebook');
  const receipt = cli('init', blank);
  assert.deepEqual(files(blank), ['project.md']);
  assert.equal(inspect(blank).project.name, 'Empty notebook');
  assert.equal(cli('validate', blank).revision, receipt.revision);
  const { initProject, importV1 } = require('../core/v2/import.cjs');
  await initProject(at('another'), '海 ⚓');
  assert.equal(inspect(at('another')).project.name, '海 ⚓');
  draft(at('v1'), Starters.create('Blank'));
  await importV1(at('v1'), at('v2'));
  assert.deepEqual(files(at('v2')), ['project.md']);
  assert.equal(cli('validate', at('v2')).objects, 0);
});

test('Home draft preserves ownership separately from inheritance and links, Unicode, old hashes and images', async t => {
  const at = fixture(t), root = at('source');
  const model = Starters.create('Catalog 🪶', 'database');
  model.groups[1].parent = 'tables';
  model.objects.push({ ...model.objects[0], id: 'Ü魚', name: 'Ü魚', tags: '#C#, #原稿', description: '# Hello\n\n## 手記' });
  model.fields.push({ ...model.fields[0], key: 'color', name: 'Color', type: Lore.types[3],
    options: '#red, #blue', initial: '#red' });
  model.values.push({ owner: 'orders-user', key: 'color', value: 'blue' });
  draft(root, model);
  const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  put(root, 'art/image.png', image);
  const { importV1 } = require('../core/v2/import.cjs');
  const { idMap } = await importV1(root, at('copy'));
  const again = await importV1(root, at('copy2'));
  assert.deepEqual(again.idMap, idMap);
  const { get, project } = inspect(at('copy'));
  assert.notEqual(project.id, inspect(at('copy2')).project.id);
  const column = get(idMap.objects['orders-user']);
  assert.equal(column.parent, idMap.objects.orders);
  assert.equal(get(column.category).parent, idMap.groups.tables);
  assert.deepEqual(column.relations.map(r => r.target.id), [idMap.objects['users-id']]);
  assert.equal(get(idMap.objects['orders-id']).attributes.primaryKey, true);
  assert.equal(get(column.category).attributes.find(a => a.key === 'nullable').default, false);
  assert.equal(column.attributes.color, 'blue');
  const options = get(column.category).attributes.find(a => a.key === 'color');
  assert.deepEqual(options.options, ['#red', '#blue', 'blue']);
  assert.equal(options.default, '#red');
  assert.equal(get(idMap.objects['Ü魚']).body, '# Hello\n\n## 手記');
  assert.deepEqual(fs.readFileSync(at('copy/art/image.png')), image);
});

test('copy report counts hidden entries without listing their names or descendants', t => {
  const at = fixture(t), root = at('source');
  draft(root, Starters.create('Notes'));
  put(root, 'notes/intro.md', 'Meeting notes\r\n');
  put(root, 'notes/手記.txt', 'Draft № 2');
  put(root, 'art/sample.png', Buffer.from([137, 80, 78, 71]));
  put(root, 'art/sketch.psd', 'Unsupported');
  put(root, 'extra.bin', 'Unsupported');
  put(root, '.private/private.md', 'Private');
  put(root, '.private/nested/file.md', 'Also private');
  put(root, 'notes/.draft.md', 'An unpublished note');
  const before = digest(root);
  const report = cli('import-v1', root, '--out', at('copy'));
  assert.deepEqual(report.copiedFiles, ['art/sample.png', 'notes/intro.md', 'notes/手記.txt']);
  assert.deepEqual(report.warnings.sort(), [
    'Skipped 2 hidden entries', 'Skipped unsupported file art/sketch.psd', 'Skipped unsupported file extra.bin'
  ]);
  assert.equal(digest(root), before);
  assert.deepEqual(files(at('copy')), [...report.copiedFiles, 'project.md']);
  for (const key of report.copiedFiles) assert.deepEqual(fs.readFileSync(at('copy/' + key)), fs.readFileSync(at('source/' + key)));
  assert.doesNotMatch(JSON.stringify(report), /private|nested|\.draft/);
});

test('copy report counts a hidden symlink and a special file without following or naming them', async t => {
  const at = fixture(t), root = at('source');
  draft(root, Starters.create('Notes'));
  fs.symlinkSync(at('missing'), at('source/.secret'));
  execFileSync('mkfifo', [at('source/personal.txt')]);
  const { importV1 } = require('../core/v2/import.cjs');
  const report = await importV1(root, at('copy'));
  assert.deepEqual(report.warnings.sort(), ['Skipped 1 hidden entry', 'Skipped 1 special entry']);
  assert.doesNotMatch(JSON.stringify(report), /secret|personal/);
  assert.deepEqual(files(at('copy')), ['project.md']);
  assert.ok(fs.lstatSync(at('source/personal.txt')).isFIFO());
});

test('copy rejects a Unicode normalization alias of the source even on normalization-sensitive volumes', async t => {
  const at = fixture(t);
  const root = at('Café'), alias = root.normalize('NFD');
  draft(root, Starters.create('Notes'));
  const before = digest(root);
  const { importV1 } = require('../core/v2/import.cjs');
  await assert.rejects(importV1(root, path.join(alias, 'child')), /independent/);
  assert.equal(digest(root), before);
  assert.ok(!fs.existsSync(path.join(alias, 'child')));
});

test('refuse occupied destinations, overlaps, aliased paths and collisions without damaging files', async t => {
  const at = fixture(t), root = at('source');
  const { importV1, initProject } = require('../core/v2/import.cjs');
  draft(root, Starters.create('Example', 'story'));
  put(at('busy'), 'keep.md', 'Do not replace');
  const before = digest(root), busy = digest(at('busy'));
  fs.symlinkSync(root, at('alias'), 'dir');
  for (const dir of ['source', 'source/new/deep', 'alias/new', 'busy', '.']) {
    await assert.rejects(importV1(root, at(dir)), /empty|overlap|independent/i);
  }
  assert.ok(!fs.existsSync(at('source/new')));
  await assert.rejects(initProject(at('busy'), 'Busy'), /empty/i);
  assert.equal(digest(root), before);
  assert.equal(digest(at('busy')), busy);
  const { idMap } = await importV1(root, at('clean'));
  const collision = 'categories/' + idMap.groups.items + '/category.md';
  put(root, collision, 'Unrelated note');
  await assert.rejects(importV1(root, at('collision')), /collision/i);
  assert.equal(fs.readFileSync(path.join(root, collision), 'utf8'), 'Unrelated note');
  assert.ok(!fs.existsSync(at('collision')) || !files(at('collision')).length);
  // Folders are read in no fixed order: leave the link as the only reason to refuse.
  fs.rmSync(path.join(root, collision));
  fs.symlinkSync(at('busy/keep.md'), at('source/unsafe.md'));
  await assert.rejects(importV1(root, at('unsafe')), /link|unsafe/i);
});

test('init and copy import can reuse a vacated path with independent identities and receipts', async t => {
  const at = fixture(t), root = at('workspace');
  const { initProject, importV1, validateProject } = require('../core/v2/import.cjs');
  await initProject(root, 'First');
  const first = inspect(root).project;
  const original = digest(root);
  fs.renameSync(root, at('first'));

  const second = await initProject(root, 'Second');
  assert.equal((await validateProject(root)).revision, second.revision);
  assert.deepEqual(files(root), ['project.md']);
  const next = inspect(root).project;
  assert.notEqual(next.id, first.id);
  const secondHash = digest(root);
  fs.renameSync(root, at('second'));

  fs.mkdirSync(root);
  draft(at('source'), Starters.create('Third', 'database'));
  put(at('source'), 'notes/memo.md', 'Keep this');
  const { receipt } = await importV1(at('source'), root);
  assert.equal((await validateProject(root)).revision, receipt.revision);
  assert.equal(new Set([first.id, next.id, inspect(root).project.id]).size, 3);
  assert.equal(fs.readFileSync(at('workspace/notes/memo.md'), 'utf8'), 'Keep this');
  assert.equal(digest(at('first')), original);
  assert.equal(digest(at('second')), secondHash);
});

test('validate detects marked errors and pending saves, preserves manual edits and original v1 behavior', async t => {
  const at = fixture(t);
  const { importV1 } = require('../core/v2/import.cjs');
  draft(at('old'), Starters.create('Old'));
  cli('init', at('new'));
  for (const dir of ['old', 'new']) {
    put(at(dir), '.lore-write.lock', 'unknown owner');
    assert.throws(() => cli('validate', at(dir)), /pending|conflict|busy/i);
    assert.equal(fs.readFileSync(at(dir + '/.lore-write.lock'), 'utf8'), 'unknown owner');
  }
  await assert.rejects(importV1(at('old'), at('another')), /pending|conflict|busy/i);
  fs.unlinkSync(at('new/.lore-write.lock'));
  const root = at('new');
  put(root, 'notes.md', '# ordinary');
  const original = inspect(root).project;
  const save = d => put(root, pathFor(d), formatDoc(d));
  const category = { lore: 2, kind: 'category', name: 'Items', id: 'items', body: '' };
  save(category);
  save({ ...category, kind: 'entity', id: 'one', category: 'items', parent: 'gone' });
  assert.throws(() => cli('validate', root), /PARENT_MISSING/);
  save({ ...category, kind: 'entity', id: 'one', category: 'items' });
  const before = digest(root);
  assert.equal(cli('validate', root).revision, inspect(root).revision);
  assert.equal(digest(root), before);
  save({ ...category, kind: 'sheet' });
  assert.throws(() => cli('validate', root), /DUPLICATE_ID/);
  put(root, 'project.md', formatDoc(original).toString().replace('lore: 2', 'lore: 7'));
  assert.throws(() => cli('validate', root), /VERSION/);
});

test('validate reports existing incompatible and missing required values separately from corruption', t => {
  const at = fixture(t);
  const root = at('shop');
  cli('init', root);
  const category = { lore: 2, kind: 'category', name: 'Items', id: 'items', body: '', attributes: [
    { key: 'amount', name: 'Amount', type: 'text', default: 'none' },
    { key: 'sku', name: 'SKU', type: 'text', required: true }
  ] };
  const entity = { lore: 2, kind: 'entity', category: 'items', name: 'One', id: 'one', body: '', attributes: { amount: 150 } };
  for (const d of [category, entity]) put(root, pathFor(d), formatDoc(d));
  const before = digest(root);
  const checked = cli('validate', root);
  assert.equal(checked.valid, true);
  assert.deepEqual(checked.review.map(i => [i.code, i.file, i.path]), [
    ['NEEDS_REVIEW', pathFor(entity), 'amount'], ['MISSING_REQUIRED', pathFor(entity), 'sku']
  ]);
  assert.equal(checked.reviewCounts.review, 2);
  assert.equal(digest(root), before);
  entity.attributes.unknown = 42;
  put(root, pathFor(entity), formatDoc(entity));
  assert.throws(() => cli('validate', root), /UNKNOWN_FIELD/);
});

test('retain large v1 numbers without rounding and warn about reserved field keys', async t => {
  const at = fixture(t), model = Starters.create('Sales', 'database');
  const key = 'constructor';
  model.fields.push({ ...model.fields[0], key, type: Lore.types[0], name: 'Invoice', initial: '000012' });
  model.values.push({ owner: 'orders-id', key, value: '9007199254740993' });
  draft(at('sales'), model);
  const { importV1 } = require('../core/v2/import.cjs');
  const { idMap, warnings } = await importV1(at('sales'), at('v2'));
  const { get } = inspect(at('v2'));
  const item = get(idMap.objects['orders-id']);
  const amount = get(item.category).attributes.find(f => f.name === 'Invoice');
  assert.notEqual(amount.key, key);
  assert.equal(amount.legacy.key, key);
  assert.equal(item.attributes[amount.key], '9007199254740993');
  assert.ok(warnings.some(w => w.includes('constructor')));
});

test('decimal transition thresholds use one lossless type and keep ordinary decimals numeric', async t => {
  const at = fixture(t), model = Starters.create('Gates', 'database');
  model.fields.push({ ...model.fields[0], key: 'level', name: 'Level', type: Lore.types[0], initial: '1' });
  model.games.push({ hero: 'users-id', level: 'level' });
  model.quests.push({ id: 'trial', name: 'Trial', mode: 'Текстовый', level: '1', coins: '0', xp: '0' });
  model.scenes.push({ quest: 'trial', id: 'start', name: 'Start' });
  const precise = '0.12345678901234567890';
  const { importV1 } = require('../core/v2/import.cjs');
  for (const [name, input, expected, type] of [
    ['precise', ['0.1', precise, '0.20\n'], ['0.1', precise, '0.20\n'], 'text'],
    ['ordinary', ['0.1', '1.00e-7', '0002.500', '2.5\n'], [0.1, 1e-7, 2.5, 2.5], 'number']
  ]) {
    model.choices = input.map((min, i) => ({ scene: 'start', label: 'Choice ' + i, to: '', key: 'level', min }));
    const source = at(name), copy = at(name + '-copy');
    draft(source, model);
    const { idMap, warnings } = await importV1(source, copy);
    const { get, edges } = inspect(copy);
    const transitions = edges(get(idMap.scenes.start), 'transition');
    assert.deepEqual(transitions.map(e => e.attributes.min), expected);
    assert.equal(get(transitions[0].type).attributes.find(f => f.key === 'min').type, type);
    assert.equal(warnings.some(w => w.includes('min') && w.includes('text')), type === 'text');
    assert.equal(cli('validate', copy).reviewCounts.review, 0);
  }
});

test('decimal attributes preserve rounded values, defaults and bounds across the defining branch', async t => {
  const at = fixture(t), model = Starters.create('Decimals', 'database');
  const precise = '0.12345678901234567890';
  const number = { ...model.fields[0], type: Lore.types[0], initial: '0.1' };
  model.fields.push(
    { ...number, key: 'price', name: 'Price' },
    { ...number, key: 'size', name: 'Size', initial: '-1.234567890123456789E-2' },
    { ...number, key: 'floor', name: 'Floor', min: '-1e-400' },
    { ...number, key: 'ceiling', name: 'Ceiling', max: precise },
    { ...number, key: 'ratio', name: 'Ratio', min: '-.1', max: '1e+1' }
  );
  model.values.push({ owner: 'orders-id', key: 'price', value: precise }, { owner: 'users-id', key: 'price', value: '0.20' });
  draft(at('source'), model);
  const { importV1 } = require('../core/v2/import.cjs');
  const { idMap, warnings } = await importV1(at('source'), at('copy'));
  const { get } = inspect(at('copy'));
  const field = key => get(idMap.groups.columns).attributes.find(f => f.key === key);
  assert.equal(get(idMap.objects['orders-id']).attributes.price, precise);
  assert.equal(get(idMap.objects['users-id']).attributes.price, '0.20');
  for (const key of ['price', 'size', 'floor', 'ceiling']) {
    assert.equal(field(key).type, 'text');
    assert.ok(warnings.some(w => w.includes('columns/' + key) && w.includes('text')));
  }
  assert.equal(field('price').default, '0.1');
  assert.equal(field('size').default, '-1.234567890123456789E-2');
  assert.equal(field('floor').legacy.min, '-1e-400');
  assert.equal(field('ceiling').legacy.max, precise);
  const ratio = field('ratio');
  assert.deepEqual([ratio.type, ratio.min, ratio.default, ratio.max], ['number', -0.1, 0.1, 10]);
  assert.equal(cli('validate', at('copy')).reviewCounts.review, 0);
});

test('a v1 rank cost rounded to zero stays inactive with a warning and its original spelling', async t => {
  const at = fixture(t), model = Starters.create('Progression', 'database');
  const number = { ...model.fields[0], type: Lore.types[0], initial: '1', max: '10' };
  model.fields.push({ ...number, key: 'skill', name: 'Skill', cost: '1e-400' },
    { ...number, key: 'other', name: 'Other', cost: '0.00' });
  draft(at('source'), model);
  const { importV1 } = require('../core/v2/import.cjs');
  const { idMap, warnings, counts } = await importV1(at('source'), at('copy'));
  const fields = inspect(at('copy')).get(idMap.groups.columns).attributes;
  assert.equal(fields.find(f => f.key === 'skill').legacy.cost, '1e-400');
  assert.deepEqual(idMap.ranks, {});
  assert.equal(counts.ranks, 0);
  assert.ok(warnings.some(w => w.includes('cost') && w.includes('columns/skill')));
  assert.ok(!warnings.some(w => w.includes('columns/other')));
});

test('a v1 weight rounded to an integer keeps its original spelling with a warning', async t => {
  const at = fixture(t), model = Starters.create('Weights', 'database');
  const raw = '1.00000000000000001';
  model.links[0].weight = raw;
  draft(at('source'), model);
  const { importV1 } = require('../core/v2/import.cjs');
  const { idMap, warnings } = await importV1(at('source'), at('copy'));
  const { get, edges } = inspect(at('copy'));
  const [edge] = edges(get(idMap.objects[model.links[0].from]), 'link');
  assert.equal(edge.weight, 1);
  assert.equal(edge.legacy?.weight, raw);
  assert.ok(warnings.some(w => w.includes('weight')));
});

test('unmanaged images can exceed the managed Markdown limit', async t => {
  const at = fixture(t), source = at('images');
  draft(source, Starters.create('Image notes'));
  const image = Buffer.alloc(3 * 1024 * 1024, 0xa9);
  put(source, 'images/travel.jpeg', image);
  const { importV1 } = require('../core/v2/import.cjs');
  await importV1(source, at('copy'));
  assert.deepEqual(fs.readFileSync(at('copy/images/travel.jpeg')), image);
});

test('validate excludes pending proposals and large ordinary notes from the revision but reserves each document ID', t => {
  const at = fixture(t), root = at('drafts');
  const { revision } = cli('init', root);
  const proposal = { lore: 2, kind: 'proposal', id: 'draft', name: 'Idea', body: 'Draft' };
  put(root, pathFor(proposal), formatDoc(proposal));
  put(root, 'categories/notes/sources.md', '# Plain text\n' + 'a'.repeat(2100000));
  assert.equal(cli('validate', root).revision, revision);
  const sheet = { ...proposal, kind: 'sheet' };
  put(root, pathFor(sheet), formatDoc(sheet));
  assert.throws(() => cli('validate', root), /DUPLICATE_ID/);
});

test('import rejects private state in source and copied note redirection through symlink directories', async t => {
  const at = fixture(t), root = at('input');
  draft(root, Starters.create('Unchanged'));
  const before = digest(root);
  const { importV1 } = require('../core/v2/import.cjs');
  process.env.LORE_STATE_DIR = at('input/.private');
  await assert.rejects(importV1(root, at('out')), /independent/i);
  assert.deepEqual(fs.readdirSync(root), ['project.md']);
  assert.equal(digest(root), before);
  process.env.LORE_STATE_DIR = at('state');
  put(at('private'), 'hidden.md', 'Personal');
  fs.symlinkSync(at('private'), at('input/notes'), 'dir');
  await assert.rejects(importV1(root, at('out')), /unsafe|link/i);
  assert.equal(fs.readlinkSync(at('input/notes')), at('private'));
  assert.equal(fs.existsSync(at('out')), false);
});

test('large v1 scenario gates, rewards, transition thresholds and progression ranks retain every digit', async t => {
  const at = fixture(t), model = Starters.create('Large values', 'database');
  const big = '9007199254740993';
  const number = { ...model.fields[0], type: Lore.types[0], initial: '1' };
  model.fields.push(
    { ...number, key: 'level', name: 'Level' },
    { ...number, key: 'skill', name: 'Skill', cost: big, max: big },
    { ...number, key: 'perk', name: 'Perk', cost: '1', max: '1', needs: 'skill', rank: big }
  );
  model.games.push({ hero: 'users-id', level: 'level' });
  model.quests.push({ id: 'trial', name: 'Trial', mode: 'Текстовый', level: big, coins: big, xp: big });
  model.scenes.push({ quest: 'trial', id: 'start', name: 'Start' });
  model.choices.push({ scene: 'start', label: 'Done', to: '', key: 'skill', min: big });
  draft(at('large'), model);
  const { importV1 } = require('../core/v2/import.cjs');
  const { idMap, warnings } = await importV1(at('large'), at('copy'));
  const { get, edges } = inspect(at('copy'));
  const q = get(idMap.quests.trial).attributes;
  assert.deepEqual([q.minLevel, q.coins, q.xp], [big, big, big]);
  assert.equal(edges(get(idMap.scenes.start), 'transition')[0].attributes.min, big);
  const skill = get(idMap.ranks['columns/skill']);
  assert.deepEqual([skill.attributes.maxRank, skill.attributes.cost], [big, big]);
  const perk = get(idMap.ranks['columns/perk']);
  assert.equal(edges(perk, 'prerequisite')[0].attributes.rank, big);
  assert.ok(warnings.some(w => w.includes('minLevel')));
  assert.equal(cli('validate', at('copy')).reviewCounts.review, 0);
});

test('import refuses a matching notes directory created after the initial destination check', async t => {
  const at = fixture(t), root = at('source'), dest = at('copy');
  draft(root, Starters.create('Safe'));
  put(root, 'notes/memo.md', 'Source note');
  const { importV1 } = require('../core/v2/import.cjs');
  const mkdir = fs.mkdirSync;
  t.mock.method(fs, 'mkdirSync', (dir, options) => {
    const result = mkdir(dir, options);
    if (dir === dest) mkdir(path.join(dest, 'notes'));
    return result;
  });
  await assert.rejects(importV1(root, dest), /empty/i);
  assert.deepEqual(fs.readdirSync(dest, { recursive: true }), ['notes']);
});

for (const stage of ['claim', 'install']) {
  test('a concurrent addition during ' + stage + ' blocks publication and survives rollback', async t => {
    const at = fixture(t), root = at('source'), dest = at('copy');
    draft(root, Starters.create('Safe'));
    put(root, 'note.md', 'Source note');
    const manual = formatDoc({ lore: 2, kind: 'sheet', id: 'x', name: 'Manual', body: 'Keep this' });
    const { importV1 } = require('../core/v2/import.cjs');
    const method = stage === 'claim' ? 'openSync' : 'linkSync';
    const original = fs[method];
    t.mock.method(fs, method, (...args) => {
      const result = original(...args);
      const intervene = stage === 'claim'
        ? args[0] === path.join(dest, '.lore-write.lock') && args[1] === 'wx'
        : args[1] === path.join(dest, 'project.md');
      if (intervene) put(dest, 'sheets/x.md', manual);
      return result;
    });
    await assert.rejects(importV1(root, dest), /CONFLICT/);
    assert.deepEqual(files(dest), ['sheets/x.md']);
    assert.deepEqual(fs.readFileSync(path.join(dest, 'sheets/x.md')), manual);
    assert.deepEqual(files(root), ['note.md', 'project.md']);
  });
}

test('a release error after unlink keeps copies referenced by an already published project', async t => {
  const at = fixture(t), root = at('source'), dest = at('copy');
  draft(root, Starters.create('Published'));
  put(root, 'notes/memo.md', 'Owned notes');
  const { importV1 } = require('../core/v2/import.cjs');
  const unlink = fs.unlinkSync;
  const failure = t.mock.method(fs, 'unlinkSync', file => {
    unlink(file);
    if (file === path.join(dest, '.lore-write.lock')) throw Error('release failed after unlink');
  });
  await assert.rejects(importV1(root, dest), /release failed after unlink/);
  failure.mock.restore();
  assert.deepEqual(files(dest), ['notes/memo.md', 'project.md']);
  assert.equal(fs.readFileSync(path.join(dest, 'notes/memo.md'), 'utf8'), 'Owned notes');
  assert.equal(cli('validate', dest).title, 'Published');
});

test('validate reads compact headers as authored and ignores large unmarked notes outside the old byte budget', t => {
  const root = fixture(t)('compact');
  cli('init', root);
  const category = { lore: 2, kind: 'category', id: 'rows', body: '' };
  const entity = { lore: 2, kind: 'entity', id: 'a', category: 'rows',
    tags: Array.from({ length: 9100 }, (_, i) => String(i).padStart(9, '0')) };
  const compact = Buffer.from('---\n' + JSON.stringify(entity) + '\n---\nArticle\n');
  put(root, pathFor(category), formatDoc(category));
  put(root, pathFor(entity), compact);
  assert.equal(cli('validate', root).objects, 1);
  const note = path.join(root, 'categories/rows/large.md');
  fs.writeFileSync(note, 'Ordinary text');
  fs.truncateSync(note, 65 * 1024 * 1024);
  assert.equal(cli('validate', root).objects, 1);
  assert.deepEqual(fs.readFileSync(path.join(root, pathFor(entity))), compact);
});
