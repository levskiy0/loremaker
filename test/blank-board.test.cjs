const { test } = require('node:test');
const assert = require('node:assert/strict');
const Lore = require('../prototype/lore.js');

test('A lone project.md reopens without generating any records', () => {
  const files = new Map([['project.md', '<!-- LORE 1 · project -->\n# Notebook ⚓\n']]);
  const world = Lore.unpack(files);
  assert.equal(world.title, 'Notebook ⚓');
  assert.equal(world.objects.length, 0);
  assert.equal(world.groups.length, 0);
  assert.deepEqual(Lore.pack(world), files);
  world.groups.push({ id:'ports', name:'Ports', single:'Port', color:'#ffaabb', parent:'' });
  assert.deepEqual(Lore.unpack(Lore.pack(world)), world);
});

test('Folder imports ignore unrelated notes while every Project files entry must parse', () => {
  const files = new Map([
    ['project.md', '<!-- LORE 1 · project -->\n# Notebook\n'],
    ['categories/notes/category.md', '# Category notes\n']
  ]);
  assert.deepEqual(Lore.unpack(files).groups, []);
  assert.throws(() => Lore.unpack(files, { managed:true }), /categories\/notes\/category\.md/);
});

test('Empty collections still reject dangling references and missing titles', () => {
  const blank = Lore.unpack(new Map([['project.md', '<!-- LORE 1 · project -->\n# Notes\n']]));
  for (const invalid of [
    { title:'  ' },
    { objects:[{ id:'page', group:'notes', name:'Page' }] },
    { groups:[{ id:'notes', parent:'other', name:'Notes', single:'Note', color:'#ffaabb' }] },
    { fields:[{ group:'missing', key:'date', name:'Date', type:'текст' }] },
    { values:[{ owner:'missing', key:'date', value:'today' }] },
    { links:[{ from:'a', to:'b', weight:'2' }] },
    { games:[{ hero:'missing', level:'rank' }] }
  ]) assert.throws(() => Lore.pack({ ...blank, ...invalid }));
});

test('Starters are fresh, editable projects with independent graphs', () => {
  const Starters = require('../prototype/starters.js');
  assert.deepEqual([...Lore.pack(Starters.create('Notebook')).keys()], ['project.md']);
  assert.throws(() => Starters.create('   '), /name|title/i);
  assert.throws(() => Starters.create('Notebook', 'unknown'), /starter/i);
  assert.deepEqual(Starters.list.map(s => s.id), ['blank', 'architecture', 'database', 'process', 'story']);
  const graphs = new Set();
  for (const { id, name } of Starters.list) {
    const w = Starters.create(name, id);
    const files = Lore.pack(w);
    assert.equal(w.title, name);
    assert.equal(w.games.length, 0);
    assert.deepEqual(Lore.unpack(files), w);
    if (id === 'blank') continue;
    assert.ok(w.links.length);
    graphs.add(JSON.stringify(w.links));
    w.groups[0].name = 'Edited';
    w.objects[0].name = 'Edited';
    w.links[0].verb = 'Edited';
    assert.notDeepEqual(Lore.pack(w), files);
    assert.deepEqual(Lore.pack(Starters.create(name, id)), files);
  }
  assert.equal(graphs.size, 4);
});

test('Starter relationships link real entities, with column ownership separate from categories', () => {
  const { create } = require('../prototype/starters.js');
  const architecture = create('A', 'architecture');
  assert.ok(architecture.objects.filter(o => o.group === 'services').length >= 2);
  assert.ok(architecture.objects.some(o => o.group === 'stores' && architecture.links.some(l => l.to === o.id)));
  const db = create('D', 'database');
  const tables = db.objects.filter(o => o.group === 'tables');
  const columns = db.objects.filter(o => o.group === 'columns');
  assert.equal(tables.length, 2);
  assert.ok(tables.every(t => columns.some(c => c.parent === t.id)));
  const fk = db.links.find(l => /foreign key/i.test(l.verb));
  assert.notEqual(Lore.byId(columns, fk.from).parent, Lore.byId(columns, fk.to).parent);
  const process = create('P', 'process');
  const decision = process.objects.find(o => o.group === 'decisions');
  const branches = process.links.filter(l => l.from === decision.id);
  assert.equal(new Set(branches.map(l => l.to)).size, 2);
  const story = create('S', 'story');
  for (const group of ['characters', 'places', 'items']) {
    assert.ok(story.objects.some(o => o.group === group && story.links.some(l => l.from === o.id || l.to === o.id)));
  }
});
