const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openSession } = require('../core/session.cjs');

// A project is its folder. Another computer has no index, no profile and no
// connections, and still has to show the same knowledge.
const demos = ['emberfall', 'market', 'northlight', 'ferry'];
const list = root => fs.readdirSync(root, { recursive: true }).map(String).filter(name => fs.statSync(path.join(root, name)).isFile()).sort();

async function picture(root, cacheDir) {
  const project = /^id:\s*"?([^"\s]+)/m.exec(fs.readFileSync(path.join(root, 'project.md'), 'utf8'))[1];
  const session = await openSession(root, { principal: 'reader', roots: { [project]: root }, allowedCategories: '*', allowedFields: '*',
    audiences: '*', operations: ['read'], epoch: 1 }, { cacheDir });
  try {
    await session.ready();
    const seen = [];
    const all = async (query, visit) => {
      for (let cursor; ;) {
        const page = await session.query({ ...query, ...cursor && { cursor } });
        for (const item of page.items) await visit(item);
        if (!(cursor = page.next)) return;
      }
    };
    await all({ type: 'page' }, async ({ ref }) => {
      const { header, revision, ...rest } = await session.query({ type: 'get', ref });
      const graph = await session.query({ type: 'neighbors', ref, depth: 1 });
      seen.push([ref.id, header, rest.body ?? rest.sections, graph.edges.map(edge => [edge.id, edge.weight])]);
    });
    const sheets = [];
    await all({ type: 'sheetPage', mode: 'directory' }, async item => { sheets.push(item); });
    return { seen: seen.sort((a, b) => a[0] < b[0] ? -1 : 1), sheets };
  } finally { await session.close(); }
}

for (const demo of demos) test(demo + ' moves to another computer as plain files and reads the same', async t => {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-portable-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const home = path.join(base, 'home'), away = path.join(base, 'другой компьютер', demo);
  fs.cpSync(path.join(__dirname, '../examples', demo), home, { recursive: true });
  const files = list(home), before = await picture(home, path.join(base, 'cache-a'));
  assert.ok(before.seen.length > 20, String(before.seen.length));
  // Reading leaves nothing behind in the folder.
  assert.deepEqual(list(home), files);
  fs.cpSync(home, away, { recursive: true });
  assert.deepEqual(await picture(away, path.join(base, 'cache-b')), before);
  // Losing the index loses nothing.
  fs.rmSync(path.join(base, 'cache-b'), { recursive: true, force: true });
  assert.deepEqual(await picture(away, path.join(base, 'cache-c')), before);
  for (const name of files) assert.ok(fs.readFileSync(path.join(home, name)).equals(fs.readFileSync(path.join(away, name))), name);
});
