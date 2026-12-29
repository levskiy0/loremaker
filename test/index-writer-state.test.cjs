const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { initProject } = require('../core/v2/import.cjs');
const { openSession } = require('../core/session.cjs');
const { parseDoc } = require('../core/v2/document.cjs');
const { recoveryPath } = require('../core/v2/recovery.cjs');

for (const phase of ['refresh', 'save']) {
  test('damaged private writer state during ' + phase + ' does not invalidate the read index', async t => {
    const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-state-test-'));
    const previous = process.env.LORE_STATE_DIR;
    const root = path.join(temp, 'root'), cacheDir = path.join(temp, 'cache');
    process.env.LORE_STATE_DIR = path.join(temp, 'state');
    let session;
    t.after(async () => {
      await session?.close();
      if (previous === undefined) delete process.env.LORE_STATE_DIR;
      else process.env.LORE_STATE_DIR = previous;
      fs.rmSync(temp, { recursive: true, force: true });
    });
    await initProject(root, 'Inventory');
    const file = path.join(root, 'project.md');
    const bytes = fs.readFileSync(file);
    const doc = parseDoc('project.md', bytes);
    session = await openSession(root, {
      principal: 'editor', roots: { [doc.id]: root }, allowedCategories: '*', allowedFields: '*',
      audiences: '*', operations: ['read', 'preview', 'commit'], epoch: 1
    }, { cacheDir });
    const revision = await session.ready();
    const review = await session.preview([{ op: 'put', doc: { ...doc, name: 'Updated' } }], revision);
    assert.equal(review.counts.blocking, 0);
    const journal = path.join(path.dirname(await recoveryPath(root)), 'transactions.sqlite');
    const healthy = fs.readFileSync(journal);
    const broken = Buffer.from('Not a SQLite file');
    fs.writeFileSync(journal, broken);
    if (phase === 'refresh') {
      await assert.rejects(session.verify(), { code: 'INDEX_PENDING' });
    } else {
      await assert.rejects(session.commit(review.reviewId), { code: 'WRITER_STATE_CORRUPT' });
    }
    const status = await session.query({ type: 'manifest' });
    assert.equal(status.revision, revision);
    if (phase === 'refresh') {
      assert.equal(status.editable, false);
      assert.deepEqual(status.diagnostics, [{ code: 'WRITER_STATE_CORRUPT' }]);
    }
    assert.deepEqual(fs.readFileSync(journal), broken);
    assert.deepEqual(fs.readFileSync(file), bytes);
    fs.writeFileSync(journal, healthy);
    assert.equal(await session.retry(), revision);
    assert.equal((await session.query({ type: 'manifest' })).complete, true);
    assert.equal(fs.readdirSync(cacheDir).some(name => name.includes('.bad-')), false);
  });
}
