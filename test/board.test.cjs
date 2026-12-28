const { test } = require('node:test');
const assert = require('node:assert/strict');
const Lore = require('../prototype/lore.js');
const example = require('../prototype/world.js');

test('Parent metadata follows the owner ID across categories, leaving v1 documents intact', () => {
  const w = example();
  const before = Lore.pack(w);
  const selected = Lore.byId(w.objects, 'mara');
  const child = Lore.byId(w.objects, 'saber');
  child.parent = selected.id;
  const files = Lore.pack(w);
  const path = Lore.objectPath(w, child);
  assert.match(files.get(path), /^- Parent: mara$/m);
  const reopened = Lore.unpack(files);
  const reopenedChild = Lore.byId(reopened.objects, child.id);
  assert.equal(reopenedChild.parent, selected.id);
  assert.deepEqual(Lore.ancestry(reopened, reopenedChild.group), ['items', 'swords']);
  assert.deepEqual(reopened.links, Lore.unpack(before).links);
  assert.equal('parent' in Lore.byId(reopened.objects, selected.id), false);
  delete reopenedChild.parent;
  assert.deepEqual(Lore.pack(reopened), before);
});

test('An entity parent must be an entity, even if a category has that ID', () => {
  const w = example();
  const child = w.objects[0];
  const files = Lore.pack(w);
  const path = Lore.objectPath(w, child);
  for (const parent of ['missing', child.group]) {
    child.parent = parent;
    assert.throws(() => Lore.pack(w), /parent/i);
    files.set(path, files.get(path).replace(/^(# .+)$/m, '$1\n- Parent: ' + parent));
    assert.throws(() => Lore.unpack(files), /parent/i);
    files.set(path, Lore.pack(example()).get(path));
  }
});

test('Self and longer ownership cycles fail validation separately from category ancestry', () => {
  const w = example();
  const [a,b,c] = w.objects;
  a.parent = a.id;
  assert.throws(() => Lore.validate(w), /cycle/i);
  a.parent = b.id;
  b.parent = c.id;
  c.parent = a.id;
  assert.throws(() => Lore.validate(w), /cycle/i);
});
