const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Lore = require('../prototype/lore.js');
const { create } = require('../prototype/starters.js');
const { importV1 } = require('../core/v2/import.cjs');
const { parseDoc } = require('../core/v2/document.cjs');

test('copying Unicode separator values keeps the full column and its foreign key', async t => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-unicode-'));
  const state = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(root, 'state');
  t.after(() => {
    if (state === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = state;
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function copy(label, value) {
    const source = path.join(root, label), dest = source + '-copy';
    const model = create('Store', 'database');
    model.values.push({ owner: 'orders-user', key: 'sqlType', value });
    const originals = [...Lore.pack(model)];
    for (const [key, text] of originals) {
      fs.mkdirSync(path.dirname(path.join(source, key)), { recursive: true });
      fs.writeFileSync(path.join(source, key), text);
    }
    const { idMap } = await importV1(source, dest);
    for (const [key, text] of originals) assert.equal(fs.readFileSync(path.join(source, key), 'utf8'), text);
    const read = key => parseDoc(key, fs.readFileSync(path.join(dest, key)));
    const relative = 'categories/' + idMap.groups.columns + '/objects/' + idMap.objects['orders-user'] + '.md';
    return { column: read(relative), project: read('project.md').id };
  }

  // Copies have different project IDs, but identical legacy identities and edge IDs.
  const reference = await copy('plain', 'BIGINT');
  assert.equal(reference.column.relations.length, 1);
  for (const separator of ['\u2028', '\u2029']) {
    const value = 'x' + separator + '---' + separator + 'y';
    const { column, project } = await copy(String(separator.codePointAt(0)), value);
    const expected = structuredClone(reference.column);
    expected.attributes.sqlType = value;
    expected.relations[0].target.project = project;
    assert.deepEqual(column, expected);
  }
});
