const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { records, writeCorpus } = require('../bench/corpus.cjs');
const { parseDoc, formatDoc, pathFor, manifest } = require('../core/v2/document.cjs');

const file = 'categories/column/objects/col-orders-user.md';
const header = 'lore: 2\nkind: entity\nid: col-orders-user\ncategory: column\nname: user_id\n';
const source = (extra = '') => Buffer.from('---\n' + header + extra + '\n---\n');

test('portable document', () => {
  assert.equal(parseDoc('notes.md', Buffer.from('# Private')), null);
  const doc = {
    lore: 2, kind: 'entity', id: 'col-orders-user', category: 'column', name: 'user_id',
    parent: 'tbl-orders', order: 20, attributes: { sqlType: 'uuid', nullable: false },
    relations: [{
      id: 'fk-orders-user', type: 'foreign-key', target: { project: 'shop', id: 'col-users-id' },
      weight: 4, attributes: { onDelete: 'restrict' }
    }],
    body: '## API\n\n```\n---\n```\n'
  };
  assert.equal(pathFor(doc), file);
  assert.equal(parseDoc(pathFor(doc), formatDoc(doc)).body, '## API\n\n```\n---\n```\n');
  assert.deepEqual(parseDoc(file, formatDoc(doc)), doc);
  const duplicateKeys = source('attributes: {nullable: false, nullable: true}');
  assert.throws(() => parseDoc(file, duplicateKeys), /DUPLICATE_KEY/);
  assert.equal(manifest('Blank').kind, 'project');
});

test('preserves BOM-prefixed input bytes, Unicode, CRLF and intentional body whitespace', () => {
  const body = '\r\n## Заказ  \r\n---\r\n\t終';
  const text = '\uFEFF' + source('attributes: {sku: "１２", price: "1.00"}').toString().replaceAll('\n', '\r\n') + body;
  const bytes = Buffer.from(text);
  const doc = parseDoc(file, bytes);
  assert.deepEqual(doc.attributes, { sku: '１２', price: '1.00' });
  assert.equal(doc.body, body);
  assert.deepEqual(bytes, Buffer.from(text));
  assert.deepEqual(parseDoc(file, formatDoc(doc)), doc);
});

test('only LF and CRLF lines delimit a header, including when a field contains three dashes', () => {
  for (const sep of ['\u2028', '\u2029', '\r']) {
    const text = 'x' + sep + '---' + sep + 'y';
    const sheet = { lore: 2, kind: 'sheet', id: 'a', name: 'A', note: text, links: [], body: 'B' };
    assert.deepEqual(parseDoc('sheets/a.md', formatDoc(sheet)), sheet);
    const entity = { lore: 2, kind: 'entity', category: 'column', id: 'col-orders-user', name: text,
      attributes: { fields: [{ label: text }] }, relations: [], body: '\n---\r\nEnd' };
    assert.deepEqual(parseDoc(file, formatDoc(entity)), entity);
    if (sep === '\r') continue; // Use the serializer's escaped CR in YAML strings.
    for (const eol of ['\n', '\r\n']) {
      const yaml = ['\uFEFF---', 'lore: 2', 'kind: sheet', 'id: a', 'name: A', 'note: ' + text,
        'links: []', '---'].join(eol);
      for (const suffix of ['', eol, eol + 'B']) {
        assert.deepEqual(parseDoc('sheets/a.md', Buffer.from(yaml + suffix)),
          { ...sheet, body: suffix.endsWith('B') ? 'B' : '' });
      }
    }
  }
  for (const sep of ['\u2028', '\u2029', '\r']) {
    const bytes = Buffer.from('---\n' + header + '---' + sep + 'extra');
    assert.throws(() => parseDoc(file, bytes), { code: 'UNCLOSED_HEADER' });
    const prefix = Buffer.from('---\n' + header + 'note: x' + sep + '---\nextra: y');
    assert.throws(() => parseDoc(file, prefix), { code: 'UNCLOSED_HEADER' });
  }
});

test('ignores unmarked notes, even with front matter or a marker in prose', () => {
  for (const note of [
    '# Private\n---\nlore: 2\n---\n',
    '---\nA story, lore: chapter two\n',
    '---\nmetadata: {lore: 2}\n#' + 'x'.repeat(129 * 1024) + '\n---\n',
    '---\n{"metadata":{"lore":2}}\n',
    '---\n[{"lore":2}]\n',
    '---\ntitle: other\n---\n```yaml\nlore: 2\n```',
    '---\ntitle: [unfinished\n---\n',
    '---\nmeta:\n  lore: 2\n---\n',
    '---\ntags: [!private note]\n---\n'
  ]) assert.equal(parseDoc(file, Buffer.from(note)), null);
});

test('rejects marked invalid data before it can overwrite or reinterpret metadata', () => {
  for (const [extra, code] of [
    ['copy: &a {n: 1}\nref: *a', 'ALIAS'],
    ['cycle: &a [*a]', 'ALIAS'],
    ['custom: !private data', 'TAG'],
    ['attributes: {__proto__: {polluted: true}}', 'UNSAFE_KEY'],
    ['attributes: [{constructor: {prototype: true}}]', 'UNSAFE_KEY'],
    ['body: shadow', 'INVALID_HEADER'],
    ['attributes: [unfinished', 'INVALID_YAML'],
    ['attributes: ' + '['.repeat(17) + '0' + ']'.repeat(17), 'DEPTH']
  ]) assert.throws(() => parseDoc(file, source(extra)), { code });
  for (const partial of ['lore: 2\nkind: entity', '{"id":"a","lore":2}', "{kind: entity, 'lore': 2}"]) {
    assert.throws(() => parseDoc(file, Buffer.from('---\n' + partial)), { code: 'UNCLOSED_HEADER' });
  }
  assert.throws(() => parseDoc(file, Buffer.from('---\nlore: 3\n---\n')), { code: 'VERSION' });
  assert.throws(() => parseDoc(file, Buffer.concat([source(), Buffer.of(0xff)])), { code: 'INVALID_UTF8' });
  assert.throws(() => parseDoc(file, Buffer.from('---\n{"lore":2,"id":"a","id":"b"}\n---\n')), /DUPLICATE_KEY/);
});

test('reports extreme YAML nesting without exposing a parser stack error', () => {
  const nested = source('attributes: ' + '['.repeat(2000) + '0' + ']'.repeat(2000));
  assert.throws(() => parseDoc(file, nested), { code: 'DEPTH' });
});

test('rejects integers that would lose precision and leaves exact text unchanged', () => {
  assert.throws(() => parseDoc(file, source('sku: 9007199254740993')), { code: 'INVALID_VALUE' });
  const doc = parseDoc(file, source('sku: "9007199254740993"'));
  assert.equal(parseDoc(file, formatDoc(doc)).sku, '9007199254740993');
  assert.throws(() => formatDoc({ ...doc, sku: Number.MAX_SAFE_INTEGER + 1 }), { code: 'INVALID_VALUE' });
});

test('limits front matter and total size by UTF-8 byte count on read and write', () => {
  const padding = 'é'.repeat(1024);
  const extra = '#' + padding + ' '.repeat(128 * 1024 - Buffer.byteLength(header + '#' + padding + '\n'));
  assert.equal(parseDoc(file, source(extra)).name, 'user_id');
  assert.throws(() => parseDoc(file, source(extra + ' ')), { code: 'HEADER_TOO_LARGE' });
  const lateMarker = Buffer.from('---\n#' + 'x'.repeat(129 * 1024) + '\n' + header + '---\n');
  assert.throws(() => parseDoc(file, lateMarker), { code: 'HEADER_TOO_LARGE' });
  const flow = Buffer.from('---\n{"name":"' + 'x'.repeat(129 * 1024) + '","lore":2}\n---\n');
  assert.throws(() => parseDoc(file, flow), { code: 'HEADER_TOO_LARGE' });
  const bytes = Buffer.alloc(2 * 1024 * 1024, 'a');
  source().copy(bytes);
  assert.equal(parseDoc(file, bytes).body.length, bytes.length - source().length);
  assert.throws(() => parseDoc(file, Buffer.concat([bytes, Buffer.of(10)])), { code: 'DOCUMENT_TOO_LARGE' });
  const doc = parseDoc(file, source());
  assert.throws(() => formatDoc({ ...doc, name: padding.repeat(65) }), { code: 'HEADER_TOO_LARGE' });
  assert.throws(() => formatDoc({ ...doc, body: padding.repeat(1024) }), { code: 'DOCUMENT_TOO_LARGE' });
});

test('only derives canonical paths from known kinds and safe identity components', () => {
  for (const [kind, expected] of Object.entries({
    project: 'project.md', category: 'categories/a/category.md', type: 'types/a.md',
    field: 'fields/a.md', relation: 'relations/a.md', cohort: 'cohorts/a.md',
    sheet: 'sheets/a.md', collection: 'assets/a/collection.md', template: 'templates/a.md',
    plan: 'plans/a.md', proposal: 'proposals/a.md'
  })) assert.equal(pathFor({ kind, id: 'a' }), expected);
  for (const id of ['', '../a', 'a/b', 'UPPER', 'a\\b', '..', 5]) {
    assert.throws(() => pathFor({ kind: 'type', id }), { code: 'INVALID_ID' });
    assert.throws(() => pathFor({ kind: 'entity', id: 'a', category: id }), { code: 'INVALID_ID' });
  }
  assert.throws(() => pathFor({ kind: 'constructor', id: 'a' }), { code: 'INVALID_KIND' });
  assert.throws(() => parseDoc(file.replace('column', 'table'), source()), { code: 'PATH_MISMATCH' });
  assert.throws(() => parseDoc(file.replace('user', 'other'), source()), { code: 'PATH_MISMATCH' });
});

test('a new manifest stands alone and can opt into modules by stable key', () => {
  const doc = manifest('Blank');
  assert.match(doc.id, /^project-[a-f0-9-]{36}$/);
  assert.notEqual(doc.id, manifest('Blank').id);
  assert.deepEqual(doc, { lore: 2, kind: 'project', id: doc.id, name: 'Blank', modules: [], body: '' });
  doc.modules = ['scenarios', 'progression'];
  assert.deepEqual(parseDoc('project.md', formatDoc(doc)), doc);
  assert.throws(() => formatDoc({ ...doc, modules: ['../x'] }), { code: 'INVALID_MODULES' });
  const recursive = {};
  recursive.self = recursive;
  assert.throws(() => formatDoc({ ...doc, recursive }), { code: 'CYCLE' });
});

test('reads JSON front matter from the workload without changing the source', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lore-v2-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await writeCorpus(root, 'S');
  for (const expected of records('S')) {
    const relative = pathFor(expected);
    const bytes = await fs.readFile(path.join(root, relative));
    assert.deepEqual(parseDoc(relative, bytes), expected);
  }
  const relative = 'categories/column/objects/ent-7.md';
  const bytes = await fs.readFile(path.join(root, relative));
  const doc = parseDoc(relative, bytes);
  assert.equal(doc.name, 'Запись');
  assert.equal(doc.order, 6);
  assert.deepEqual(doc.relations[0].target, { project: 'project-s-42', id: 'ent-8' });
  assert.equal(Buffer.byteLength(doc.body), 1024);
  assert.deepEqual(bytes, await fs.readFile(path.join(root, relative)));
});

test('an entity keeps a short description beside its article', () => {
  const doc = { lore: 2, kind: 'entity', category: 'c', id: 'e', name: 'E', description: 'One line.', body: 'Long' };
  assert.deepEqual(parseDoc(pathFor(doc), formatDoc(doc)), doc);
  for (const description of [7, null, ['a'], { text: 'a' }]) {
    assert.throws(() => formatDoc({ ...doc, description }), { code: 'INVALID_DESCRIPTION' });
  }
});

test('a plain opening line becomes the description, anything richer stays an article', () => {
  const { lead } = require('../core/v2/texts.cjs');
  assert.equal(lead('a'.repeat(280)).description.length, 280);
  assert.deepEqual(lead('Hard metal.\n'), { description: 'Hard metal.', body: '' });
  assert.deepEqual(lead('Hard metal.\n\nFound deep.\n\n- a'), { description: 'Hard metal.', body: 'Found deep.\n\n- a' });
  for (const text of ['', '# Title', '- item', 'Two\nlines', 'With `code`', 'A **bold** word', '| a |', '[x](y)', '1. one', '> quote',
    '<!-- document: A -->', 'a'.repeat(281)]) assert.deepEqual(lead(text), { body: text }, text.slice(0, 20));
});

test('the order of the sections is a list of different keys', () => {
  const project = sections => formatDoc({ lore: 2, kind: 'project', id: 'atlas', name: 'Atlas', body: '', sections });
  assert.deepEqual(parseDoc('project.md', Buffer.from(project(['section/lore', 'category/quests']))).sections, ['section/lore', 'category/quests']);
  for (const wrong of ['section/lore', ['lore'], ['section/lore', 'section/lore'], [3], ['section/Not a key']]) assert.throws(() => project(wrong), error => error.code === 'INVALID_SECTIONS');
});
