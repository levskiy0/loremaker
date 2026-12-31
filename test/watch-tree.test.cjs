const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { watchTree } = require('../core/watch-tree.cjs');

// The way of Linux, one watcher for a folder, works on every system. It is
// tested everywhere, because no other system would show that it broke.
async function tree(t, folders = []) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-tree-'));
  for (const folder of folders) fs.mkdirSync(path.join(root, folder), { recursive: true });
  const seen = [];
  const watcher = watchTree(root, key => seen.push(key), { folders: true });
  t.after(() => { watcher.close(); fs.rmSync(root, { recursive: true, force: true }); });
  // Let the notices about the folders just made pass.
  await new Promise(done => setTimeout(done, 300));
  seen.length = 0;
  return { root, seen, watcher, put(key, text) { fs.writeFileSync(path.join(root, key), text); } };
}
async function until(what, seen, key) {
  for (let i = 0; i < 100; i++) {
    if (seen.includes(key)) return;
    await new Promise(done => setTimeout(done, 30));
  }
  assert.fail(what + ': no notice of ' + key + ', only ' + JSON.stringify(seen));
}

test('a file that was replaced is still watched, however many times', async t => {
  const { root, seen, put } = await tree(t, ['items/objects']);
  const key = 'items/objects/sword.md';
  put(key, 'one');
  await until('a new file', seen, key);
  for (const text of ['two', 'three']) {
    // A save of LORE: written beside and moved over the old file.
    put('items/objects/.next', text);
    fs.renameSync(path.join(root, 'items/objects/.next'), path.join(root, key));
    await until('a replaced file', seen, key);
    await new Promise(done => setTimeout(done, 200));
    seen.length = 0;
    // An agent then writes right into it.
    put(key, text + ' by an agent');
    await until('a file written after it was replaced', seen, key);
    await new Promise(done => setTimeout(done, 200));
    seen.length = 0;
  }
});

test('a folder made or moved later is watched with all it holds', async t => {
  const { root, seen, put } = await tree(t, ['old/deep']);
  fs.mkdirSync(path.join(root, 'new/deep'), { recursive: true });
  put('new/deep/early.md', 'written before anyone could look');
  await until('a file that came with its folder', seen, 'new/deep/early.md');
  put('new/deep/late.md', 'x');
  await until('a file in a new folder', seen, 'new/deep/late.md');
  fs.renameSync(path.join(root, 'old'), path.join(root, 'moved'));
  await until('a moved folder', seen, 'moved');
  await new Promise(done => setTimeout(done, 200));
  seen.length = 0;
  put('moved/deep/a.md', 'x');
  await until('a file in a moved folder', seen, 'moved/deep/a.md');
  assert.ok(!seen.some(key => key.startsWith('old')), 'the old name is forgotten: ' + seen);
  // Deleted and made again: another folder under the same name.
  fs.rmSync(path.join(root, 'moved'), { recursive: true });
  fs.mkdirSync(path.join(root, 'moved'));
  await new Promise(done => setTimeout(done, 400));
  seen.length = 0;
  put('moved/b.md', 'x');
  await until('a file in a folder made again', seen, 'moved/b.md');
});

test('hidden folders are left alone, and a closed watcher is silent', async t => {
  const { seen, watcher, put } = await tree(t, ['.git/objects', 'items']);
  put('.git/objects/pack', 'x');
  put('items/a.md', 'x');
  await until('a file beside a hidden folder', seen, 'items/a.md');
  assert.ok(!seen.some(key => key.startsWith('.git/')), String(seen));
  watcher.close();
  seen.length = 0;
  put('items/b.md', 'x');
  await new Promise(done => setTimeout(done, 300));
  assert.deepEqual(seen, []);
});
