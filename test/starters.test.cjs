// A ready start is a private copy of a demo. Two copies never share an identity.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { starters, createProject } = require('../core/starters.cjs');
const { parseDoc } = require('../core/v2/document.cjs');
const { validateProject } = require('../core/v2/import.cjs');
const { openSession } = require('../core/session.cjs');

const folder = t => {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-start-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  return base;
};
const read = root => fs.readdirSync(root, { recursive: true }).filter(file => file.endsWith('.md'))
  .map(file => parseDoc(file, fs.readFileSync(path.join(root, file))));

test('every ready start becomes a complete project with its own name and identity', async t => {
  const base = folder(t), seen = new Set();
  assert.deepEqual(starters.map(item => item.id), ['blank', 'game', 'database', 'company', 'software']);
  for (const { id, folder: source } of starters) for (const copy of ['one', 'two']) {
    const root = path.join(base, id + '-' + copy);
    await createProject(root, 'My ' + id, id);
    const docs = read(root), project = docs.find(doc => doc.kind === 'project');
    assert.equal(project.name, 'My ' + id);
    assert.ok(!seen.has(project.id), 'two projects share ' + project.id);
    seen.add(project.id);
    if (!source) continue;
    const original = read(path.join(__dirname, '../examples', source)), before = original.find(doc => doc.kind === 'project').id;
    assert.equal(docs.length, original.length);
    assert.ok(!JSON.stringify(docs).includes(before), 'a link still points at the bundled demo');
    assert.equal((await validateProject(root)).valid, true);
  }
});

test('a start without samples keeps the structure and opens every page that needs no record', async t => {
  const base = folder(t);
  for (const { id, folder: source } of starters.filter(item => item.folder)) {
    const root = path.join(base, id);
    await createProject(root, 'Mine', id, { samples: false });
    const docs = read(root), kinds = kind => docs.filter(doc => doc.kind === kind);
    assert.deepEqual([kinds('entity').length, kinds('plan').length], [0, 0]);
    assert.deepEqual(kinds('category').map(doc => doc.id).sort(),
      read(path.join(__dirname, '../examples', source)).filter(doc => doc.kind === 'category').map(doc => doc.id).sort());
    assert.ok(kinds('sheet').every(doc => !doc.placements.length));
    const project = kinds('project')[0].id;
    const session = await openSession(root, { principal: 'reader', roots: { [project]: root }, allowedCategories: '*', allowedFields: '*',
      audiences: '*', operations: ['read', 'preview', 'commit'], epoch: 1 }, { cacheDir: path.join(base, id + '-index') });
    try {
      await session.ready();
      assert.equal((await session.query({ fresh: true, type: 'definitions', kind: 'category', limit: 50 })).items.length, kinds('category').length);
      for (const { view } of kinds('sheet')) for (const widget of view.widgets ?? []) {
        const found = await session.query({ fresh: true, type: 'widget', widget, limit: 10 });
        assert.equal(found.state, 'ok', id + '/' + widget.id + ' ' + found.reason);
      }
    } finally { await session.close(); }
  }
});

test('a start never touches a folder with files, an unknown start or an empty name', async t => {
  const base = folder(t), busy = path.join(base, 'busy'), free = path.join(base, 'free');
  fs.mkdirSync(busy);
  fs.writeFileSync(path.join(busy, 'notes.txt'), 'mine');
  await assert.rejects(createProject(busy, 'Game', 'game'), /empty/i);
  assert.deepEqual(fs.readdirSync(busy), ['notes.txt']);
  await assert.rejects(createProject(free, 'Game', '../examples/market'), /Unknown start/);
  await assert.rejects(createProject(free, 'Game', 'constructor'), /Unknown start/);
  await assert.rejects(createProject(free, '  ', 'game'), /name/i);
  assert.equal(fs.existsSync(free), false);
});
