const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { records, writeCorpus } = require('../bench/corpus.cjs');

async function emptyRoot(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lore-corpus-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

function count(size) {
  let project, hub, entities = 0, edges = 0, columns = 0, hubDegree = 0;
  const categories = new Set();
  const uniqueTargetsPerSource = new Set();
  for (const doc of records(size)) {
    if (doc.kind === 'project') project = doc.id;
    if (doc.kind === 'category') categories.add(doc.id);
    if (doc.kind !== 'entity') continue;

    entities++;
    if (doc.category === 'table') hub = doc.id;
    if (doc.parent) {
      assert.equal(doc.parent, hub);
      assert.equal(doc.category, 'column');
      assert.equal(doc.order, ++columns);
    }
    assert.ok(categories.has(doc.category));
    assert.equal(Buffer.byteLength(doc.body), entities % 1000 === 0 ? 65536 : 1024);
    const targets = new Set();
    for (const { target, weight } of doc.relations) {
      assert.ok(Number.isInteger(weight) && weight >= 1 && weight <= 5);
      assert.equal(target.project, project);
      assert.notEqual(target.id, doc.id);
      targets.add(target.id);
      if (target.id === hub) hubDegree++;
      edges++;
    }
    if (entities % 10 === 0) assert.ok(targets.has(hub));
    uniqueTargetsPerSource.add(targets.size);
  }
  assert.deepEqual([...uniqueTargetsPerSource], [5]);
  return { entities, edges, columns, hubDegree, categories: categories.size };
}

test('same seed same content', async t => {
  const used = await emptyRoot(t);
  const a = await writeCorpus(used, 'S');
  const b = await writeCorpus(await emptyRoot(t), 'S');
  assert.equal(a.digest, b.digest);
  assert.deepEqual([a.entities, a.edges, a.columns], [1000, 5000, 500]);
  assert.ok(a.hubDegree >= 100);
  assert.equal(a.hubDegree, count('S').hubDegree);

  const m = count('M');
  assert.deepEqual([m.entities, m.edges, m.columns, m.categories], [10000, 50000, 5000, 30]);
  assert.ok(m.hubDegree >= 1000);
  const l = count('L');
  assert.deepEqual([l.entities, l.edges, l.columns, l.categories], [100000, 500000, 5000, 100]);
  assert.ok(l.hubDegree >= 10000);
  await assert.rejects(writeCorpus(used, 'S'), /NOT_EMPTY/);

  const hash = createHash('sha256');
  for (const doc of records('S', 42)) {
    const file = {
      project: 'project.md',
      relation: `relations/${doc.id}.md`,
      category: `categories/${doc.id}/category.md`,
      entity: `categories/${doc.category}/objects/${doc.id}.md`
    }[doc.kind];
    const bytes = await fs.readFile(path.join(used, file));
    hash.update(file).update('\0').update(bytes).update('\0');
    const [, header, body] = bytes.toString().split('---\n');
    assert.deepEqual({ ...JSON.parse(header), body }, doc);
  }
  assert.equal(a.digest, hash.digest('hex'));
});

test('fixture identities, cycles and search cases survive generation', () => {
  const docs = [...records('S')];
  const entities = docs.filter(doc => doc.kind === 'entity');
  const names = entities.map(doc => doc.name);
  const skus = entities.map(doc => doc.attributes.sku);
  assert.equal(docs.filter(doc => doc.kind === 'category').length, 10);
  assert.equal(new Set(docs.map(doc => doc.id)).size, docs.length);
  assert.ok(docs.every(doc => doc.lore === 2));
  assert.ok(new Set(names).size < names.length);
  assert.ok(names.some(name => /\p{Script=Cyrillic}/u.test(name)));
  assert.ok(skus.includes('A-10') && skus.includes('A10'));
  assert.equal(entities.filter(doc => doc.body.includes('zeugma')).length, 1);
  const edgeIds = new Set();
  const ids = new Set(entities.map(doc => doc.id));
  for (const [i, doc] of entities.entries()) {
    assert.ok(doc.relations.some(edge => edge.target.id === entities[(i + 1) % entities.length].id));
    for (const edge of doc.relations) {
      assert.ok(ids.has(edge.target.id));
      edgeIds.add(edge.id);
    }
  }
  assert.equal(edgeIds.size, 5000);
  const other = [...records('S', 7)];
  assert.notEqual(other[0].id, docs[0].id);
  const weights = docs => docs.find(doc => doc.kind === 'entity').relations.map(edge => edge.weight);
  assert.notDeepEqual(weights(docs), weights(other));
  assert.ok(other.some(doc => doc.kind === 'entity' && names.includes(doc.name)));
});

test('a stray file blocks generation before any write', async t => {
  const root = await emptyRoot(t);
  const sentinel = path.join(root, '.keep');
  await fs.writeFile(sentinel, 'original');
  await assert.rejects(writeCorpus(root, 'S'), /NOT_EMPTY/);
  assert.deepEqual(await fs.readdir(root), ['.keep']);
  assert.equal(await fs.readFile(sentinel, 'utf8'), 'original');
});
