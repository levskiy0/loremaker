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
  const { DatabaseSync, StatementSync } = require('node:sqlite');
  let { docs, ops, count } = JSON.parse(args);
  let transactionId, transaction = 'claimed';
  function pause(name) {
    if (name !== point || --count) return;
    process.send({ point, transactionId });
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15000);
  }
  function after(object, method, observe) {
    const original = object[method];
    object[method] = function (...args) {
      const result = original.apply(this, args);
      observe(result, ...args);
      return result;
    };
  }
  // The receipt and head become durable together at COMMIT.
  after(StatementSync.prototype, 'run', (_, key, data) => {
    if (key === 'journal') {
      const journal = JSON.parse(data);
      if (!journal) pause('journal cleared');
      else if (journal.entries.every(e => e.staged)) pause('staging recorded');
      else transaction = 'journaled';
    } else if (key.startsWith('receipt/')) {
      transaction = 'committed';
      pause('receipt pending');
    } else if (key === 'head') pause('head pending');
  });
  after(DatabaseSync.prototype, 'exec', (_, sql) => {
    if (sql !== 'COMMIT') return;
    transactionId ??= JSON.parse(fs.readFileSync(path.join(root, '.lore-write.lock'))).transactionId;
    pause(transaction);
  });
  const staging = new Set();
  after(fs, 'openSync', (fd, name, flags) => {
    if (flags !== 'wx') return;
    if (name.endsWith('.lore-write.lock')) pause('empty lock');
    if (name.endsWith('.after')) {
      pause('empty stage');
      staging.add(fd);
    }
  });
  after(fs, 'closeSync', (_, fd) => { if (staging.delete(fd)) pause('staged'); });
  after(fs, 'renameSync', (_, from, to) => { if (to.endsWith('.before')) pause('evacuated'); });
  after(fs, 'linkSync', (_, from, to) => { if (to.endsWith('.md')) pause('installed'); });
  after(fs, 'unlinkSync', (_, name) => {
    if (name.endsWith('.after')) pause('staging link removed');
    if (name.endsWith('.before')) pause('backup removed');
    if (name.endsWith('.lore-write.lock')) pause('released');
  });
  preview(catalog(root, docs), ops).then(diff => commitPatch(root, diff));
  return;
}

async function interrupt(root, { docs = pair, ops = edit, point = 'installed', count = 1, during } = {}) {
  const child = fork(__filename, ['publish', root, point, JSON.stringify({ docs, ops, count })]);
  const exited = once(child, 'exit');
  try {
    const [message] = await Promise.race([once(child, 'message'), exited]);
    assert.equal(message?.point, point);
    await during?.();
    return message.transactionId;
  } finally {
    child.kill('SIGKILL');
    assert.deepEqual(await exited, [null, 'SIGKILL']);
  }
}

const rollback = [
  ['claimed'], ['journaled'], ['staged', 1], ['staged', 2], ['staging recorded'],
  ['evacuated', 1], ['installed', 1], ['staging link removed', 1],
  ['evacuated', 2], ['installed', 2], ['staging link removed', 2],
  ['receipt pending'], ['head pending']
];
const published = [['committed'], ['backup removed', 1], ['backup removed', 2], ['journal cleared'], ['released']];

async function pendingCopies(root) {
  const { DatabaseSync } = require('node:sqlite');
  const dir = path.dirname(await recoveryPath(root));
  const db = new DatabaseSync(path.join(dir, 'transactions.sqlite'), { readOnly: true });
  try { return db.prepare('SELECT COUNT(*) AS n FROM staged').get().n; }
  finally { db.close(); }
}

for (const phase of [...rollback, ...published]) {
  const [point, count] = phase;
  const committed = published.includes(phase);
  test('interrupted publication at ' + phase.join(' '), async t => {
    const { root } = await fixture(t);
    const transactionId = await interrupt(root, { point, count });
    assert.ok(transactionId);
    const expected = committed ? [project, updated(a), updated(b)] : pair;
    const revision = revisionFor(expected.map(d => [pathFor(d), sha(formatDoc(d))]));
    const receipt = committed ? { revision, changedIds: ['a', 'b'], removedIds: [] } : null;
    assert.deepEqual(await receiptFor(root, transactionId), receipt);
    for (const status of [point === 'released' ? 'clean' : 'recovered', 'clean']) {
      assert.equal(await recover(root), status);
      assert.equal(await pendingCopies(root), 0);
      assert.deepEqual(await receiptFor(root, transactionId), receipt);
      for (const d of expected) assert.deepEqual(read(root, d), formatDoc(d));
      assert.deepEqual(fs.readdirSync(root).sort(), ['project.md', 'sheets']);
      assert.deepEqual(fs.readdirSync(path.join(root, 'sheets')).sort(), ['a.md', 'b.md']);
    }
    // A new write must accept this exact generation without reconciling the head.
    await commitPatch(root, await preview(catalog(root, expected), [put({ ...a, name: 'Next' })]));
  });
}

async function checkConflict(root, checkFiles, copies = []) {
  const lock = path.join(root, '.lore-write.lock');
  const owner = fs.readFileSync(lock);
  const guide = await recoveryPath(root);
  assert.ok(guide.startsWith(fs.realpathSync(process.env.LORE_STATE_DIR) + path.sep));
  const versions = [];
  for (let i = 0; i < 2; i++) {
    assert.equal(await recover(root), 'conflict');
    assert.deepEqual(fs.readFileSync(lock), owner);
    checkFiles();
    versions.push(fs.existsSync(guide) && fs.readFileSync(guide, 'utf8'));
  }
  const [text, repeated] = versions;
  assert.ok(text, 'Missing recovery guide at ' + guide);
  assert.equal(repeated, text);
  assert.ok(text.includes(root));
  assert.match(text, /lock/i);
  assert.match(text, /copy|back up/i);
  for (const bytes of copies) {
    const dir = path.dirname(guide);
    const name = fs.readdirSync(dir).find(f => f.includes(sha(bytes)));
    assert.ok(name && text.includes(' → ' + name + '\n'));
    assert.deepEqual(fs.readFileSync(path.join(dir, name)), bytes);
  }
  return text;
}

for (const phase of [['empty lock'], ['empty stage', 1], ['empty stage', 2]]) {
  test('interrupted creation preserves an unknown ' + phase.join(' '), async t => {
    const { root } = await fixture(t);
    const [point, count] = phase;
    await interrupt(root, { point, count });
    const sheets = path.join(root, 'sheets');
    const snapshot = () => fs.readdirSync(sheets).sort().map(name => [name, fs.readFileSync(path.join(sheets, name))]);
    const before = snapshot();
    const partial = before.find(([name, bytes]) => name.endsWith('.after') && !bytes.length);
    if (point === 'empty lock') assert.equal(fs.statSync(path.join(root, '.lore-write.lock')).size, 0);
    else assert.ok(partial);
    const text = await checkConflict(root, () => {
      for (const d of pair) assert.deepEqual(read(root, d), formatDoc(d));
      assert.deepEqual(snapshot(), before);
    }, partial ? [partial[1]] : []);
    if (partial) assert.ok(text.includes(partial[0]));
  });
}

test('a truncated lock never displaces an existing recovery guide', async t => {
  const { root } = await fixture(t);
  const lock = path.join(root, '.lore-write.lock');
  const guide = await recoveryPath(root);
  fs.writeFileSync(lock, '{"pid":');
  fs.writeFileSync(guide, 'Preserve the previous incident');
  for (let i = 0; i < 2; i++) {
    assert.equal(await recover(root), 'conflict');
    assert.equal(fs.readFileSync(lock, 'utf8'), '{"pid":');
    assert.equal(fs.readFileSync(guide, 'utf8'), 'Preserve the previous incident');
  }
});

for (const point of ['installed', 'head pending', 'committed', 'backup removed']) {
  test('a divergent manual edit survives interrupted publication at ' + point, async t => {
    const { root } = await fixture(t);
    await interrupt(root, { point });
    const other = read(root, b);
    const committed = point === 'committed' || point === 'backup removed';
    const manual = formatDoc({ ...a, body: 'Human edit' });
    fs.writeFileSync(file(root, a), manual);
    await checkConflict(root, () => {
      assert.deepEqual(read(root, a), manual);
      assert.deepEqual(read(root, b), other);
      assert.deepEqual(read(root, project), formatDoc(project));
    }, [manual, formatDoc(updated(a)), ...(committed ? [] : [formatDoc(a)])]);
    assert.equal(await pendingCopies(root), 2);
    // Repair from bytes the user can actually recover after a crash.
    const dir = path.dirname(await recoveryPath(root));
    const digest = sha(formatDoc(updated(a)));
    const copy = fs.readdirSync(dir).find(name => name.endsWith(digest + '.quarantine'));
    fs.writeFileSync(file(root, a), fs.readFileSync(path.join(dir, copy)));
    assert.equal(await recover(root), 'recovered');
    assert.equal(await pendingCopies(root), 0);
    assert.equal(await recover(root), 'clean');
    assert.ok(!fs.existsSync(path.join(root, '.lore-write.lock')));
    for (const d of [a, b]) assert.deepEqual(read(root, d), formatDoc(committed ? updated(d) : d));
  });
}

test('a failed journal clear preserves the independent copies until a successful retry', async t => {
  const { root } = await fixture(t);
  await interrupt(root, { point: 'committed' });
  const { StatementSync } = require('node:sqlite');
  const run = StatementSync.prototype.run;
  const hook = t.mock.method(StatementSync.prototype, 'run', function (...args) {
    if (args[0] === 'journal' && args[1] === 'null') throw Error('Journal update interrupted');
    return run.apply(this, args);
  });
  assert.equal(await recover(root), 'conflict');
  hook.mock.restore();
  assert.equal(await pendingCopies(root), 2);
  assert.equal(await recover(root), 'recovered');
  assert.equal(await pendingCopies(root), 0);
});

test('a failed quarantine write can be retried without losing the proposed copy', async t => {
  const { root } = await fixture(t);
  const id = await interrupt(root, { point: 'committed' });
  const manual = formatDoc({ ...a, body: 'Keep my changes' });
  fs.writeFileSync(file(root, a), manual);
  const expected = formatDoc(updated(a));
  const write = fs.writeFileSync;
  let failed = false;
  const hook = t.mock.method(fs, 'writeFileSync', (fd, data, ...args) => {
    if (expected.equals(Buffer.from(data))) {
      failed = true;
      throw Error('Copy interrupted');
    }
    return write(fd, data, ...args);
  });
  assert.equal(await recover(root), 'conflict');
  hook.mock.restore();
  assert.ok(failed);
  const dir = path.dirname(await recoveryPath(root));
  const dest = path.join(dir, id + '-' + sha(expected) + '.quarantine');
  assert.ok(!fs.existsSync(dest));
  await checkConflict(root, () => assert.deepEqual(read(root, a), manual), [expected, manual]);
});

test('recovery recognizes a flushed quarantine copy interrupted before temporary unlink', async t => {
  const { root } = await fixture(t);
  const id = await interrupt(root, { point: 'committed' });
  const manual = formatDoc({ ...a, body: 'Keep my changes' });
  fs.writeFileSync(file(root, a), manual);
  const expected = formatDoc(updated(a));
  const dir = path.dirname(await recoveryPath(root));
  const dest = path.join(dir, id + '-' + sha(expected) + '.quarantine');
  const unlink = fs.unlinkSync;
  let pending;
  const hook = t.mock.method(fs, 'unlinkSync', filename => {
    if (filename.startsWith(dest + '.')) {
      pending = filename;
      throw Error('Interrupted before unlink');
    }
    return unlink(filename);
  });
  assert.equal(await recover(root), 'conflict');
  hook.mock.restore();
  assert.ok(pending);
  assert.equal(fs.statSync(dest).nlink, 2);
  await checkConflict(root, () => assert.deepEqual(read(root, a), manual), [expected, manual]);
  assert.deepEqual(fs.readFileSync(dest), expected);
});

for (const point of ['installed', 'committed']) {
  test('the reviewed manifest remains recoverable after an in-place edit at ' + point, async t => {
    const { root } = await fixture(t);
    const expected = formatDoc(updated(project));
    const transaction = await interrupt(root, { point, ops: [put(updated(project)), ...edit] });
    const manual = formatDoc({ ...project, name: 'Manual' });
    fs.writeFileSync(file(root, project), manual);
    const dir = path.dirname(await recoveryPath(root));
    await checkConflict(root, () => assert.deepEqual(read(root, project), manual), [expected]);
    // A mismatched manifest blocks recovery reads from the project itself.
    assert.ok(!fs.readdirSync(dir).some(name => name.includes(sha(manual))));
    const copy = path.join(dir, transaction + '-' + sha(expected) + '.quarantine');
    fs.writeFileSync(file(root, project), fs.readFileSync(copy));
    assert.equal(await recover(root), 'recovered');
    assert.equal(await recover(root), 'clean');
    for (const d of pair) assert.deepEqual(read(root, d), formatDoc(point === 'committed' ? updated(d) : d));
  });
}

test('publication preserves Unicode separators and links across a full disk round trip', async t => {
  const { root, index } = await fixture(t);
  const sheet = { ...a, name: 'Section\u2028---\u2028A', metadata: { note: 'x\u2029---\u2029y' },
    links: [{ id: 'next', target: { project: project.id, id: b.id } }], body: 'B\n---\nMore' };
  const diff = await preview(index, [put(sheet)]);
  const receipt = await commitPatch(root, diff);
  assert.deepEqual(receipt.changedIds, [sheet.id]);
  assert.deepEqual(parseDoc(pathFor(sheet), read(root, sheet)), sheet);
});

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
  await interrupt(root, { point: 'backup removed' });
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

// Confirming a folder is the slowest step of a save on many disks. New files
// in one folder share it, and a crash between them still leaves nothing behind.
test('many new files confirm their folder once a step, not once a file', async t => {
  const { root, index } = await fixture(t);
  const ops = Array.from({ length: 12 }, (_, i) => put(doc('sheet', 'new-' + i)));
  const diff = await preview(index, ops), confirmed = [];
  const open = fs.openSync;
  const hook = t.mock.method(fs, 'openSync', (name, flags, ...args) => {
    if (flags & fs.constants.O_DIRECTORY) confirmed.push(path.relative(root, name));
    return open(name, flags, ...args);
  });
  await commitPatch(root, diff);
  hook.mock.restore();
  assert.equal(confirmed.filter(name => name === 'sheets').length, 3);
  for (const { doc: d } of ops) assert.deepEqual(read(root, d), formatDoc(d));
  assert.equal(fs.readdirSync(path.join(root, 'sheets')).length, 14);
});

test('many removed files confirm their folder once a step, and before the journal is cleared', async t => {
  const extra = Array.from({ length: 12 }, (_, i) => doc('sheet', 'old-' + i));
  const { root, index } = await fixture(t, [...pair, ...extra]);
  const diff = await preview(index, extra.map(({ id }) => ({ op: 'remove', id }))), steps = [];
  const { StatementSync } = require('node:sqlite');
  const open = fs.openSync, run = StatementSync.prototype.run;
  const hook = t.mock.method(fs, 'openSync', (name, flags, ...args) => {
    if (flags & fs.constants.O_DIRECTORY) steps.push(path.relative(root, name));
    return open(name, flags, ...args);
  });
  const journal = t.mock.method(StatementSync.prototype, 'run', function (key, data) {
    if (key === 'journal' && data === 'null') steps.push('cleared with ' + fs.readdirSync(path.join(root, 'sheets')).length);
    return run.apply(this, arguments);
  });
  await commitPatch(root, diff);
  hook.mock.restore();
  journal.mock.restore();
  assert.deepEqual(steps.filter(step => step === 'sheets' || step.startsWith('cleared')), ['sheets', 'sheets', 'cleared with 2']);
  assert.deepEqual(fs.readdirSync(path.join(root, 'sheets')).sort(), ['a.md', 'b.md']);
});

test('a replaced document is never without a name while the disk confirms a folder', async t => {
  const { root, index } = await fixture(t);
  const diff = await preview(index), missing = [], sync = fs.fsyncSync;
  const hook = t.mock.method(fs, 'fsyncSync', fd => {
    for (const d of pair) if (!fs.existsSync(file(root, d))) missing.push(d.id);
    return sync(fd);
  });
  await commitPatch(root, diff);
  hook.mock.restore();
  assert.ok(hook.mock.callCount() > 0);
  assert.deepEqual(missing, []);
});

for (const [point, count, saved] of [['evacuated', 1], ['evacuated', 3], ['receipt pending', 1],
  ['committed', 1, true], ['backup removed', 1, true], ['backup removed', 3, true]]) {
  test('several removed files interrupted at ' + point + ' ' + count + ' are all there or all gone', async t => {
    const extra = ['c', 'd', 'e'].map(id => doc('sheet', id)), docs = [...pair, ...extra];
    const { root } = await fixture(t, docs);
    await interrupt(root, { docs, ops: extra.map(({ id }) => ({ op: 'remove', id })), point, count });
    assert.equal(await recover(root), 'recovered');
    const kept = saved ? pair : docs;
    const left = fs.readdirSync(root, { recursive: true }).filter(name => fs.statSync(path.join(root, name)).isFile()).sort();
    assert.deepEqual(left, kept.map(pathFor).sort());
    for (const d of kept) assert.deepEqual(read(root, d), formatDoc(d));
  });
}

for (const [point, count] of [['staged', 2], ['installed', 1], ['installed', 3],
  ['staging link removed', 1], ['staging link removed', 3], ['receipt pending', 1]]) {
  test('several new files interrupted at ' + point + ' ' + count + ' leave the project as it was', async t => {
    const { root, index } = await fixture(t);
    const ops = [put(doc('sheet', 'c')), put(updated(a)), put(doc('category', 'd')), put(doc('sheet', 'e')), { op: 'remove', id: 'b' }];
    await interrupt(root, { ops, point, count });
    assert.equal(await recover(root), 'recovered');
    for (const d of pair) assert.deepEqual(read(root, d), formatDoc(d));
    const left = fs.readdirSync(root, { recursive: true }).filter(name => fs.statSync(path.join(root, name)).isFile()).sort();
    assert.deepEqual(left, pair.map(pathFor).sort());
    await commitPatch(root, await preview(index, ops));
    assert.deepEqual(read(root, a), formatDoc(updated(a)));
    assert.equal(fs.existsSync(file(root, b)), false);
  });
}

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
  // Nobody reads half of the save: the other document is as it was, and the folder is free.
  assert.deepEqual(read(root, a), formatDoc(a));
  assert.equal(fs.existsSync(path.join(root, '.lore-write.lock')), false);
  assert.equal(await recover(root), 'clean');
});

// Someone else, an agent or an editor, can write the same file while a save is
// under way. The save may be refused, but their words stay and the folder is free.
for (const [point, saved] of [['staging recorded'], ['installed'], ['staging link removed'], ['committed', true], ['backup removed', true]]) {
  for (const [who, target] of [['record', a], ['manifest', project]]) for (const swap of [false, true]) {
    test('another program ' + (swap ? 'replacing' : 'editing') + ' a ' + who + ' at ' + point + ' never leaves the project locked', async t => {
      const { StatementSync, DatabaseSync } = require('node:sqlite');
      const { root, index } = await fixture(t);
      const dest = file(root, target), manual = formatDoc({ ...target, name: 'Theirs' });
      let ready = false, done = false;
      const write = name => {
        if (name !== point || done) return;
        done = true;
        if (!swap) return fs.writeFileSync(dest, manual);
        fs.writeFileSync(dest + '.tmp', manual);
        fs.renameSync(dest + '.tmp', dest);
      };
      const wrap = (object, method, observe) => {
        const original = object[method];
        t.mock.method(object, method, function (...args) {
          const result = original.apply(this, args);
          observe(...args);
          return result;
        });
      };
      const diff = await preview(index);
      wrap(StatementSync.prototype, 'run', (key, data) => {
        if (key === 'journal' && JSON.parse(data)?.entries.every(e => e.staged)) write('staging recorded');
        if (String(key).startsWith('receipt/')) ready = true;
      });
      wrap(DatabaseSync.prototype, 'exec', sql => { if (sql === 'COMMIT' && ready) write('committed'); });
      wrap(fs, 'linkSync', (_, to) => { if (to.endsWith('.md')) write('installed'); });
      wrap(fs, 'unlinkSync', name => {
        if (name.endsWith('.after')) write('staging link removed');
        if (name.endsWith('.before')) write('backup removed');
      });
      if (saved) await commitPatch(root, diff);
      else await assert.rejects(commitPatch(root, diff), { code: 'CONFLICT' });
      t.mock.restoreAll();
      assert.ok(done);
      assert.ok(!fs.existsSync(path.join(root, '.lore-write.lock')));
      assert.equal(await recover(root), 'clean');
      assert.equal(fs.readFileSync(dest, 'utf8'), manual.toString());
      for (const d of pair) if (d !== target) assert.deepEqual(read(root, d), formatDoc(saved && d !== project ? updated(d) : d));
      assert.deepEqual(fs.readdirSync(root, { recursive: true }).filter(name => path.basename(name).startsWith('.lore-')), []);
    });
  }
}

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
  assert.equal(await recover(root), 'clean');
  assert.deepEqual(read(root, b), formatDoc(b));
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
