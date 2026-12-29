const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const sizes = new Map([['S', [1000, 10]], ['M', [10000, 30]], ['L', [100000, 100]]]);
const hub = 'ent-1';
const updated = '2026-01-01T00:00:00Z';
const paragraph = 'This entry describes a reference, its origin and its dependencies.\n';
const padding = paragraph.repeat(Math.ceil(65536 / paragraph.length));

function article(index, name, sku) {
  const bytes = index % 1000 === 0 ? 65536 : 1024;
  const heading = `## ${name}\n\nSKU ${sku}\n${index === 1 ? 'Rare term: zeugma\n' : ''}\n`;
  return heading + padding.slice(0, bytes - Buffer.byteLength(heading) - 1) + '\n';
}

// Advance a 32-bit linear congruential generator once per edge.
function weightGenerator(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return 1 + Math.floor(seed * 5 / 2 ** 32);
  };
}

function outgoing(project, index, total, nextWeight) {
  const relations = [];
  for (let offset = 1; offset <= 5; offset++) {
    let target = `ent-${1 + (index - 1 + offset) % total}`;
    // Preserve the +1 cycle. The last source already reaches the hub.
    if (offset === 5 && index % 10 === 0 && !relations.some(edge => edge.target.id === hub)) {
      target = hub;
    }
    relations.push({
      id: `edge-${index}-${offset}`, type: 'related', target: { project, id: target },
      weight: nextWeight()
    });
  }
  return relations;
}

function* records(size, seed = 42) {
  if (!sizes.has(size)) throw new RangeError('Expected corpus size S, M or L');
  if (!Number.isSafeInteger(seed)) throw new RangeError('Expected an integer seed');
  const [total, categoryCount] = sizes.get(size);
  const columns = Math.min(5000, total / 2);
  const project = `project-${size.toLowerCase()}-${seed}`;
  yield { lore: 2, kind: 'project', id: project, name: `Workload ${size}`, modules: [], body: '' };
  yield { lore: 2, kind: 'relation', id: 'related', name: 'Related to', attributes: [], body: '' };

  const categories = ['table', 'column'];
  for (let i = 3; i <= categoryCount; i++) categories.push(`group-${i}`);
  for (const id of categories) {
    yield {
      lore: 2, kind: 'category', id, name: id[0].toUpperCase() + id.slice(1),
      attributes: [
        { key: 'sku', name: 'SKU', type: 'text' },
        { key: 'updated', name: 'Updated', type: 'datetime' }
      ],
      body: ''
    };
  }

  const nextWeight = weightGenerator(seed);
  for (let i = 1; i <= total; i++) {
    const id = `ent-${i}`;
    const row = i > 1 && i <= columns + 1;
    let category = categories[2 + (i % (categoryCount - 2))];
    if (id === hub) category = 'table';
    if (row) category = 'column';
    const name = i % 7 === 0 ? 'Запись' : `Item ${i % 100}`;
    const sku = ['A-10', 'A10'][i - 1] ?? `B-${i}`;
    yield {
      lore: 2, kind: 'entity', id, category, name,
      ...(row ? { parent: hub, order: i - 1 } : {}),
      attributes: { sku, updated }, relations: outgoing(project, i, total, nextWeight),
      body: article(i, name, sku)
    };
  }
}

function fileFor(doc) {
  switch (doc.kind) {
    case 'project': return 'project.md';
    case 'relation': return `relations/${doc.id}.md`;
    case 'category': return `categories/${doc.id}/category.md`;
    case 'entity': return `categories/${doc.category}/objects/${doc.id}.md`;
  }
}

async function writeCorpus(dir, size) {
  for await (const entry of await fs.opendir(dir)) {
    throw new Error(`NOT_EMPTY: found ${entry.name}`);
  }
  const hash = createHash('sha256');
  let entities = 0, edges = 0, hubDegree = 0, columns = 0;
  for (const doc of records(size)) {
    const file = fileFor(doc);
    const { body, ...header } = doc;
    const bytes = Buffer.from(`---\n${JSON.stringify(header)}\n---\n${body}`);
    if (doc.kind === 'relation') await fs.mkdir(path.join(dir, 'relations'));
    if (doc.kind === 'category') {
      await fs.mkdir(path.join(dir, 'categories', doc.id, 'objects'), { recursive: true });
    }
    await fs.writeFile(path.join(dir, file), bytes, { flag: 'wx' });
    hash.update(file).update('\0').update(bytes).update('\0');
    if (doc.kind === 'entity') {
      entities++;
      edges += doc.relations.length;
      if (doc.parent === hub) columns++;
      if (doc.relations.some(edge => edge.target.id === hub)) hubDegree++;
    }
  }
  return { digest: hash.digest('hex'), entities, edges, hubDegree, columns };
}

module.exports = { records, writeCorpus };
