const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { readProject, snapshot } = require('../core/project.cjs');
const { summarize } = require('../bench/stats.cjs');
const { measure } = require('../bench/baseline.cjs');

async function directoryHash(root) {
  const hash = createHash('sha256');
  for (const name of (await fs.readdir(root, { recursive: true })).sort()) {
    const file = path.join(root, name);
    const info = await fs.lstat(file);
    hash.update(JSON.stringify([name, info.isDirectory() ? null : info.size]));
    if (info.isFile()) hash.update(await fs.readFile(file));
  }
  return hash.digest('hex');
}

test('nearest ranks exclude warmups and preserve sample order', () => {
  const samples = [999, ...Array.from({ length: 20 }, (_, i) => i + 1)];
  const stats = summarize(Object.freeze(samples), 1, 0);
  assert.equal(stats.p50, 10);
  assert.equal(stats.p95, 19);
  assert.equal(stats.p99, 20);
  assert.equal(stats.ok, true);
  assert.equal(summarize([0, 20, 3, 1], 1, 0).p50, 3);
  assert.throws(() => summarize([1], 1, 0), RangeError);
});

test('a fast failure fails the run', async t => {
  assert.equal(summarize([1], 0, 1).ok, false);
  const empty = await fs.mkdtemp(path.join(os.tmpdir(), 'lore-baseline-'));
  t.after(() => fs.rm(empty, { recursive: true, force: true }));
  await assert.rejects(measure(empty), /project\.md/);
});

test('legacy baseline is repeatable', async () => {
  const examples = path.resolve(__dirname, '../examples');
  const beforeHash = await directoryHash(examples);
  for (const [name, counts] of [['sea-of-glass', [88, 72, 255]], ['approval', [10, 6, 6]]]) {
    const root = path.join(examples, name);
    const report = await measure(root);
    assert.equal(report.example, name);
    assert.deepEqual([report.docs, report.objects, report.links], counts);
    const json = JSON.stringify(snapshot(await readProject(root)));
    assert.equal(report.jsonBytes, Buffer.byteLength(json));
    assert.equal(report.node, process.version);
    assert.ok(report.os && report.cpu && report.arch);
    assert.equal(report.warmups, 3);
    assert.equal(report.trials, 30);
    for (const stats of [report.read, report.edit]) {
      assert.equal(stats.count, 30);
      assert.equal(stats.ok, true);
      assert.ok(stats.p50 >= 0 && stats.p50 <= stats.p95 && stats.p95 <= stats.p99);
    }
  }
  const afterHash = await directoryHash(examples);
  assert.equal(afterHash, beforeHash);
});
