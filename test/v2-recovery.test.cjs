const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const { pathFor, parseDoc, formatDoc } = require('../core/v2/document.cjs');
const { previewPatch } = require('../core/v2/patch.cjs');
const { revisionFor, reconcile, commitPatch } = require('../core/v2/commit.cjs');
const { recover, recoveryPath, receiptFor } = require('../core/v2/recovery.cjs');

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const put = doc => ({ op: 'put', doc });
const project = doc('project', 'shop');
const a = doc('sheet', 'a');
const b = doc('sheet', 'b');
const updated = d => ({ ...d, name: '雪' });
const pair = [project, a, b];
const edit = [put(updated(a)), put(updated(b))];
const file = (root, d) => path.join(root, pathFor(d));
const read = (root, d) => fs.readFileSync(file(root, d));

function catalog(root, docs) {
  const hashes = new Map(docs.map(d => [pathFor(d), sha(read(root, d))]));
  const byId = new Map(docs.map(d => [d.id, d]));
  return {
    revision: revisionFor(hashes),
    definitions: () => docs.filter(d => ['project', 'category'].includes(d.kind)),
    get: id => byId.get(id),
    hash: key => hashes.get(key) ?? null,
    usages: id => docs.filter(d => d.parent === id || d.category === id).map(d => ({ project: 'shop', id: d.id })),
    children: id => docs.filter(d => d.kind === 'entity' && d.parent === id)
  };
}

async function preview(index, ops = edit) {
  const diff = await previewPatch(index, index.revision, ops);
  assert.deepEqual(diff.blocking, []);
  return diff;
}

async function fixture(t, docs = pair) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-save-'));
  const root = path.join(dir, 'project');
  const old = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(dir, 'state');
  t.after(() => {
    if (old === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = old;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.mkdirSync(root);
  for (const d of docs) {
    fs.mkdirSync(path.dirname(file(root, d)), { recursive: true });
    fs.writeFileSync(file(root, d), formatDoc(d));
  }
  const index = catalog(root, docs);
  if (docs.length) assert.equal(await reconcile(root, () => index.revision), index.revision);
  return { root, index, dir };
}

// Interrupt real filesystem operations in a disposable subprocess. No crash
// switches or timing assumptions in the production writer.
if (process.argv[2] === 'publish') {
  const [root, point, args] = process.argv.slice(3);
  let { docs, ops, count } = JSON.parse(args);
  const method = point === 'evacuated' ? 'renameSync' : point === 'published' ? 'unlinkSync' : 'linkSync';
  const original = fs[method];
  fs[method] = function (...args) {
    const [from, to] = args;
    const result = original(...args);
    if (point === 'published' ? from.endsWith('.before') : (point === 'evacuated' ? from : to).endsWith('.md')) {
      if (--count) return result;
      process.send('paused');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15000);
    }
    return result;
  };
  preview(catalog(root, docs), ops).then(diff => commitPatch(root, diff));
  return;
}

async function interrupt(root, { docs = pair, ops = edit, point = 'installed', count = 1, during } = {}) {
  const child = fork(__filename, ['publish', root, point, JSON.stringify({ docs, ops, count })]);
  const exited = once(child, 'exit');
  try {
    const [message] = await Promise.race([once(child, 'message'), exited]);
    assert.equal(message, 'paused');
    await during?.();
  } finally {
    child.kill('SIGKILL');
    await exited;
  }
}

test('crash after first rename', async t => {
  const { root, index } = await fixture(t);
  const diff = await preview(index);
  await interrupt(root, { during: async () => {
    assert.deepEqual(read(root, a), formatDoc(updated(a)));
    assert.deepEqual(read(root, b), formatDoc(b));
    assert.equal(await recover(root), 'conflict');
    await assert.rejects(commitPatch(root, diff), /CONFLICT/);
    assert.ok(fs.existsSync(path.join(root, '.lore-write.lock')));
  } });
  assert.equal(await recover(root), 'recovered');
  assert.equal(await recover(root), 'clean');
  assert.deepEqual(read(root, a), formatDoc(a));
  assert.deepEqual(fs.readdirSync(path.join(root, 'sheets')).sort(), ['a.md', 'b.md']);
  await commitPatch(root, diff);
});

test('a manual replacement survives rollback and has an external recovery guide', async t => {
  const { root, dir } = await fixture(t);
  await interrupt(root);
  fs.writeFileSync(path.join(dir, 'replacement'), 'keep me');
  fs.renameSync(path.join(dir, 'replacement'), file(root, a));
  assert.equal(await recover(root), 'conflict');
  assert.ok(fs.existsSync(path.join(root, '.lore-write.lock')));
  assert.equal(await recover(root), 'conflict');
  assert.equal(read(root, a).toString(), 'keep me');
  const guide = await recoveryPath(root);
  assert.ok(guide.startsWith(fs.realpathSync(process.env.LORE_STATE_DIR) + path.sep));
  const text = fs.readFileSync(guide, 'utf8');
  assert.match(text, /sheets\/a.md/);
  const copies = fs.readdirSync(path.dirname(guide), { recursive: true });
  const copy = copies.find(name => name.includes(sha('keep me')));
  assert.ok(copy && text.includes(copy));
  assert.equal(fs.readFileSync(path.join(path.dirname(guide), copy), 'utf8'), 'keep me');
  fs.writeFileSync(file(root, a), formatDoc(a));
  assert.equal(await recover(root), 'recovered');
  assert.equal(fs.existsSync(path.join(root, '.lore-write.lock')), false);
});

test('crash in the middle of replacement restores an evacuated original', async t => {
  const { root } = await fixture(t);
  await interrupt(root, { point: 'evacuated' });
  assert.equal(fs.existsSync(file(root, a)), false);
  assert.equal(await recover(root), 'recovered');
  assert.deepEqual(read(root, a), formatDoc(a));
});

test('a published receipt survives interrupted cleanup and is keyed by transaction ID', async t => {
  const { root } = await fixture(t);
  await interrupt(root, { point: 'published' });
  const { transactionId } = JSON.parse(fs.readFileSync(path.join(root, '.lore-write.lock')));
  const receipt = await receiptFor(root, transactionId);
  assert.deepEqual(receipt, { changedIds: ['a', 'b'], removedIds: [], revision: catalog(root, pair).revision });
  assert.equal(await recover(root), 'recovered');
  assert.equal(await recover(root), 'clean');
  assert.deepEqual(await receiptFor(root, transactionId), receipt);
  assert.deepEqual(read(root, b), formatDoc(updated(b)));
});

test('an empty folder supports manifest creation, interrupted install, and deterministic rebuilds', async t => {
  const { root, index } = await fixture(t, []);
  const ops = [put(project), put(a)];
  const diff = await preview(index, ops);
  await interrupt(root, { docs: [], ops });
  assert.equal(await recover(root), 'recovered');
  assert.equal(fs.existsSync(file(root, project)), false);
  const receipt = await commitPatch(root, diff);
  assert.deepEqual(receipt, { changedIds: ['a', 'shop'], removedIds: [], revision: catalog(root, [a, project]).revision });
  assert.equal(await reconcile(root, () => catalog(root, [project, a]).revision), receipt.revision);
  assert.deepEqual(fs.readdirSync(root).sort(), ['project.md', 'sheets']);
  assert.equal(revisionFor([['proposals/draft.md', sha('draft')], ['sheets/missing.md', null]]), index.revision);
});

test('validation preserves an acknowledged broken shortcut after committing a sheet deletion', async t => {
  const { validateProject } = require('../core/v2/import.cjs');
  const from = { ...a, links: [{ id: 'go', to: { project: 'shop', id: 'b' } }] };
  const { root, index } = await fixture(t, [project, from, b]);
  index.usages = id => id === 'b' ? [{ project: 'shop', id: 'a' }] : [];
  const before = read(root, from);
  const diff = await preview(index, [{ op: 'remove', id: 'b', acknowledgeBrokenShortcuts: true }]);
  const receipt = await commitPatch(root, diff);
  assert.equal(fs.existsSync(file(root, b)), false);
  const checked = await validateProject(root);
  assert.equal(checked.revision, receipt.revision);
  assert.equal(checked.reviewCounts.brokenShortcuts, 1);
  assert.deepEqual(checked.review.map(i => [i.code, i.file, i.path]), [['BROKEN_SHORTCUT', 'sheets/a.md', 'b']]);
  assert.deepEqual(read(root, from), before);
  fs.writeFileSync(file(root, from), formatDoc({ ...from, placements: [{ ref: { project: 'shop', id: 'b' } }] }));
  await assert.rejects(validateProject(root), /REFERENCED/);
});

test('moves, additions and deletes are reversible and use identity rather than path in receipts', async t => {
  const item = doc('entity', 'item', { category: 'left', body: '\r\n```\r\n雪  \r\n```\r\n' });
  const moved = { ...item, category: 'right' };
  const left = doc('category', 'left'), right = doc('category', 'right');
  const docs = [project, item, left, right, a];
  const { root, index } = await fixture(t, docs);
  const ops = [{ op: 'move', id: 'item', category: 'right', parent: null }, { op: 'remove', id: 'a' }, put(b)];
  await interrupt(root, { docs, ops });
  assert.equal(await recover(root), 'recovered');
  assert.deepEqual(read(root, item), formatDoc(item));
  assert.equal(fs.existsSync(file(root, moved)), false);
  const receipt = await commitPatch(root, await preview(index, ops));
  assert.equal(fs.existsSync(file(root, item)), false);
  assert.equal(fs.existsSync(file(root, a)), false);
  assert.equal(parseDoc(pathFor(moved), read(root, moved)).body, item.body);
  assert.deepEqual(receipt, { changedIds: ['b', 'item'], removedIds: ['a'],
    revision: catalog(root, [project, left, right, moved, b]).revision });
});

test('stale disjoint revisions, changed bytes, forged reviews and a changed catalog fail closed', async t => {
  const { root, index } = await fixture(t);
  const stale = await preview(index, [put(updated(a))]);
  await assert.rejects(commitPatch(root, structuredClone(stale)), /UNREVIEWED/);
  await commitPatch(root, await preview(index, [put(updated(b))]));
  await assert.rejects(commitPatch(root, stale), /CONFLICT/);
  fs.writeFileSync(file(root, b), formatDoc(b));
  assert.equal(await reconcile(root, async () => catalog(root, pair).revision), stale.base);
  index.revision = 'newer';
  await assert.rejects(commitPatch(root, stale), /CONFLICT/);
  index.revision = stale.base;
  fs.writeFileSync(file(root, a), 'manual');
  await assert.rejects(commitPatch(root, stale), /CONFLICT/);
  assert.equal(read(root, a).toString(), 'manual');
});

test('an intervening edit between verification and installation cannot be overwritten', async t => {
  const { root, index } = await fixture(t);
  const original = fs.renameSync;
  const hook = t.mock.method(fs, 'renameSync', (from, to) => {
    if (from === file(root, b)) {
      hook.mock.restore();
      fs.writeFileSync(from, 'keep me');
    }
    return original(from, to);
  });
  await assert.rejects(commitPatch(root, await preview(index)), /CONFLICT/);
  assert.equal(read(root, b).toString(), 'keep me');
  assert.deepEqual(read(root, a), formatDoc(updated(a)));
  const lock = path.join(root, '.lore-write.lock');
  assert.ok(fs.existsSync(lock), 'readers must not see a mixed generation');
  await assert.rejects(reconcile(root, () => catalog(root, pair).revision), /CONFLICT/);
  assert.equal(await recover(root), 'conflict');
  assert.ok(fs.existsSync(lock));
  fs.writeFileSync(file(root, b), formatDoc(b));
  assert.equal(await recover(root), 'recovered', 'the failed writer process is still alive');
  assert.deepEqual(read(root, a), formatDoc(a));
  assert.deepEqual(read(root, b), formatDoc(b));
  assert.equal(fs.existsSync(lock), false);
  assert.equal(await recover(root), 'clean');
});

test('case aliases, hard links, symlink ancestors and an unknown lock are never followed', async t => {
  const { root, dir, index } = await fixture(t);
  const diff = await preview(index);
  const lock = path.join(root, '.lore-write.lock');
  fs.writeFileSync(lock, '');
  assert.equal(await recover(root), 'conflict');
  assert.ok(fs.existsSync(lock));
  fs.unlinkSync(lock);
  const external = path.join(dir, 'external');
  fs.linkSync(file(root, a), external);
  await assert.rejects(commitPatch(root, diff), /CONFLICT/);
  fs.unlinkSync(external);
  const folder = path.join(root, 'sheets');
  fs.renameSync(folder, external);
  fs.symlinkSync(external, folder, 'dir');
  await assert.rejects(commitPatch(root, diff), /CONFLICT/);
  assert.deepEqual(fs.readFileSync(path.join(external, 'a.md')), formatDoc(a));
  fs.unlinkSync(folder);
  fs.renameSync(external, folder);
  fs.renameSync(file(root, a), path.join(folder, 'A.md'));
  await assert.rejects(commitPatch(root, diff), /CONFLICT/);
});

test('one definition, 500 swords on disk with no entity reads during publication', async t => {
  const damage = { key: 'damage', name: 'damage', type: 'integer', default: 10 };
  const weapons = doc('category', 'weapons', { attributes: [damage] });
  const swords = doc('category', 'swords', { parent: 'weapons' });
  const items = Array.from({ length: 500 }, (_, i) => doc('entity', 'sword-' + i,
    { category: 'swords', attributes: i % 2 ? { damage: 150 } : {} }));
  const { root, index } = await fixture(t, [project, weapons, swords, ...items]);
  const hashes = () => items.map(item => sha(read(root, item)));
  const beforeEntityHashes = hashes();
  const changed = { ...weapons, attributes: [{ ...damage, type: 'composite',
    attributes: [{ key: 'points', name: 'points', type: 'integer' }], default: { points: 20 } }] };
  const diff = await preview(index, [put(changed)]);
  assert.equal(diff.counts.needsReview, 250);
  const open = fs.openSync;
  const guard = t.mock.method(fs, 'openSync', (file, ...args) => {
    assert.doesNotMatch(String(file), /objects/);
    return open(file, ...args);
  });
  const receipt = await commitPatch(root, diff);
  guard.mock.restore();
  assert.deepEqual(receipt.changedIds, ['weapons']);
  assert.deepEqual(read(root, weapons), formatDoc(changed));
  const onDiskEntityHashes = hashes();
  assert.deepEqual(onDiskEntityHashes, beforeEntityHashes);
});

test('an independently created file with the proposed bytes is not rolled back as ours', async t => {
  const { root, index } = await fixture(t, [project, a]);
  const diff = await preview(index, [put(b)]);
  const original = fs.linkSync;
  const hook = t.mock.method(fs, 'linkSync', (source, dest) => {
    if (dest === file(root, b)) {
      hook.mock.restore();
      fs.writeFileSync(dest, formatDoc(b), { flag: 'wx' });
    }
    return original(source, dest);
  });
  await assert.rejects(commitPatch(root, diff));
  assert.deepEqual(read(root, b), formatDoc(b));
  assert.equal(await recover(root), 'conflict');
});

test('a different project or redirected ancestor blocks restart recovery', async t => {
  const { root, dir } = await fixture(t);
  await interrupt(root);
  const other = doc('project', 'elsewhere');
  fs.writeFileSync(file(root, project), formatDoc(other));
  assert.equal(await recover(root), 'conflict');
  assert.deepEqual(read(root, project), formatDoc(other));
  assert.deepEqual(read(root, a), formatDoc(updated(a)));
  fs.writeFileSync(file(root, project), formatDoc(project));
  const outside = path.join(dir, 'outside');
  fs.renameSync(path.join(root, 'sheets'), outside);
  fs.symlinkSync(outside, path.join(root, 'sheets'), 'dir');
  assert.equal(await recover(root), 'conflict');
  assert.deepEqual(fs.readFileSync(path.join(outside, 'a.md')), formatDoc(updated(a)));
});

test('a manual delete of an installed replacement is a conflict, never an implicit restore', async t => {
  const { root } = await fixture(t);
  await interrupt(root);
  fs.unlinkSync(file(root, a));
  assert.equal(await recover(root), 'conflict');
  assert.equal(fs.existsSync(file(root, a)), false);
});

test('a second process cannot change the writer token and force publication', async t => {
  const { root, index } = await fixture(t);
  const diff = await preview(index);
  const original = fs.linkSync;
  const hook = t.mock.method(fs, 'linkSync', (source, dest) => {
    const result = original(source, dest);
    if (dest === file(root, a)) {
      hook.mock.restore();
      fs.writeFileSync(path.join(root, '.lore-write.lock'), 'other writer');
    }
    return result;
  });
  await assert.rejects(commitPatch(root, diff), /CONFLICT/);
  assert.deepEqual(read(root, b), formatDoc(b));
  assert.equal(fs.readFileSync(path.join(root, '.lore-write.lock'), 'utf8'), 'other writer');
});

test('state paths inside the project are refused before creating a journal', async t => {
  const { root } = await fixture(t, []);
  process.env.LORE_STATE_DIR = path.join(root, 'private');
  assert.equal(await recover(root), 'conflict');
  assert.deepEqual(fs.readdirSync(root), []);
});

test('review bytes stay private and re-review rejects new diagnostics under the lock', async t => {
  const { root, index } = await fixture(t);
  const op = put(updated(a));
  const diff = await preview(index, [op]);
  op.doc.name = 'unreviewed mutation';
  index.references = () => [{ project: 'shop', id: 'missing' }];
  await assert.rejects(commitPatch(root, diff), /CONFLICT/);
  delete index.references;
  await commitPatch(root, diff);
  assert.deepEqual(read(root, a), formatDoc(updated(a)));
});

test('recovery verifies a touched manifest before changing any other path', async t => {
  const { root } = await fixture(t);
  await interrupt(root, { ops: [put(updated(project)), ...edit], count: 2 });
  const other = doc('project', 'elsewhere');
  fs.writeFileSync(file(root, project), formatDoc(other));
  assert.equal(await recover(root), 'conflict');
  assert.deepEqual(read(root, project), formatDoc(other));
  assert.deepEqual(read(root, a), formatDoc(updated(a)));
  assert.deepEqual(read(root, b), formatDoc(b));
});

test('a reused directory cannot publish a stale review or bypass a pending journal', async t => {
  const { initProject } = require('../core/v2/import.cjs');
  const { root, dir, index } = await fixture(t);
  const stale = await preview(index, [put(doc('sheet', 'new'))]);
  const moved = path.join(dir, 'moved');
  await interrupt(root);
  fs.renameSync(root, moved);
  await assert.rejects(initProject(root, 'New'), /CONFLICT/);
  assert.deepEqual(fs.readdirSync(root), []);
  fs.rmdirSync(root);
  fs.renameSync(moved, root);
  assert.equal(await recover(root), 'recovered');
  assert.deepEqual(read(root, a), formatDoc(a));

  fs.renameSync(root, moved);
  await initProject(root, 'New');
  await assert.rejects(commitPatch(root, stale), /CONFLICT/);
  assert.deepEqual(fs.readdirSync(root), ['project.md']);
});

test('a competing install at a reused path rolls back a fresh manifest and keeps manual files', async t => {
  const { initProject } = require('../core/v2/import.cjs');
  const { root, dir } = await fixture(t);
  fs.renameSync(root, path.join(dir, 'moved'));
  const original = fs.linkSync;
  const manual = path.join(root, '.manual');
  const hook = t.mock.method(fs, 'linkSync', (from, to) => {
    const result = original(from, to);
    if (to === file(root, project)) {
      hook.mock.restore();
      fs.writeFileSync(manual, 'keep me');
    }
    return result;
  });
  await assert.rejects(initProject(root, 'New'), /CONFLICT/);
  assert.deepEqual(fs.readdirSync(root), ['.manual']);
  assert.equal(fs.readFileSync(manual, 'utf8'), 'keep me');
  assert.equal(await recover(root), 'clean');
  await assert.rejects(initProject(root, 'Another'), /empty/);
});

test('a root replaced by a symlink is a conflict for both publish and recovery', async t => {
  const { root, dir, index } = await fixture(t);
  const diff = await preview(index);
  const other = path.join(dir, 'other-root');
  fs.renameSync(root, other);
  fs.symlinkSync(other, root, 'dir');
  await assert.rejects(commitPatch(root, diff), /CONFLICT/);
  assert.equal(await recover(root), 'conflict');
  assert.deepEqual(read(other, a), formatDoc(a));
  assert.deepEqual(fs.readdirSync(other).sort(), ['project.md', 'sheets']);
});

test('a case-only rename after preparation is checked again before installation', async t => {
  const { root, index } = await fixture(t);
  const alias = path.join(root, 'sheets', 'B.md');
  const original = fs.linkSync;
  const hook = t.mock.method(fs, 'linkSync', (source, dest) => {
    const result = original(source, dest);
    if (dest === file(root, a)) {
      hook.mock.restore();
      fs.renameSync(file(root, b), alias);
    }
    return result;
  });
  await assert.rejects(commitPatch(root, await preview(index)), /CONFLICT/);
  assert.deepEqual(fs.readFileSync(alias), formatDoc(b));
  assert.ok(fs.existsSync(path.join(root, '.lore-write.lock')));
  fs.renameSync(alias, file(root, b));
  assert.equal(await recover(root), 'recovered');
  assert.deepEqual(read(root, a), formatDoc(a));
});

test('a post-receipt cleanup failure preserves copied notes and images through recovery', async t => {
  const { dir, root } = await fixture(t, []);
  const source = path.join(dir, 'legacy');
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, 'project.md'), '<!-- LORE 1 · project -->\n# Legacy\n');
  fs.writeFileSync(path.join(source, 'memo.md'), '# Keep me\r\n');
  fs.writeFileSync(path.join(source, 'portrait.png'), Buffer.from([137,80,78,71]));
  // Let a real writer exit while releasing its lock. The receipt and
  // manifest have been published and the next host may recover the lock.
  const child = require('node:child_process').spawnSync(process.execPath, ['-e', `
    const fs = require('node:fs');
    const { importV1 } = require('./core/v2/import.cjs');
    const original = fs.unlinkSync;
    fs.unlinkSync = file => {
      if (file.endsWith('.lore-write.lock')) throw Error('post-receipt lock release failed');
      return original(file);
    };
    importV1(process.argv[1], process.argv[2]).catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
  `, source, root], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /post-receipt lock release failed/);
  const { transactionId } = JSON.parse(fs.readFileSync(path.join(root, '.lore-write.lock')));
  const receipt = await receiptFor(root, transactionId);
  assert.equal(receipt.revision, revisionFor([['project.md', sha(read(root, project))]]));
  assert.equal(await recover(root), 'recovered');
  assert.equal(await recover(root), 'clean');
  assert.deepEqual(fs.readdirSync(root).sort(), ['memo.md', 'portrait.png', 'project.md']);
  for (const key of ['memo.md', 'portrait.png']) {
    assert.deepEqual(fs.readFileSync(path.join(root, key)), fs.readFileSync(path.join(source, key)));
  }
});
