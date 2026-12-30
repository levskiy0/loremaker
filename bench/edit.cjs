// Time from a saved edit until its new value can be read, in a large project.
// Usage: node bench/edit.cjs [S|M|L]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openSession } = require('../core/session.cjs');
const { formatDoc, parseDoc, pathFor } = require('../core/v2/document.cjs');
const { writeCorpus } = require('./corpus.cjs');
const { summarize } = require('./stats.cjs');

async function main(size = 'M') {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-edit-'));
  let session;
  try {
    const root = path.join(base, 'project');
    fs.mkdirSync(root);
    await writeCorpus(root, size);
    const project = parseDoc('project.md', fs.readFileSync(path.join(root, 'project.md'))).id;
    const scope = { principal: 'bench', roots: { [project]: root }, allowedCategories: '*', allowedFields: '*', audiences: '*',
      operations: ['read', 'preview', 'commit'], epoch: 1 };
    const started = performance.now();
    session = await openSession(root, scope, { cacheDir: path.join(base, 'cache') });
    await session.ready();
    const index = Math.round(performance.now() - started), edit = [], find = [];
    const { items } = await session.query({ type: 'page', limit: 30 });
    for (const [at, { ref, category }] of items.entries()) {
      const file = path.join(root, pathFor({ kind: 'entity', id: ref.id, category }));
      const doc = parseDoc(path.relative(root, file), fs.readFileSync(file)), name = 'Renamed ' + at;
      const from = performance.now();
      const review = await session.preview([{ op: 'put', doc: { ...doc, name } }], await session.ready());
      if (review.counts.blocking) throw Error(JSON.stringify(review.blocking[0]));
      await session.commit(review.reviewId);
      const page = await session.query({ type: 'page', ids: [ref.id] });
      if (page.items[0].name !== name) throw Error('The new name is not visible');
      edit.push(performance.now() - from);
      const asked = performance.now();
      const found = await session.query({ type: 'search', text: name, limit: 10 });
      if (!found.items.some(item => item.ref.id === ref.id)) throw Error('The new name is not found');
      find.push(performance.now() - asked);
    }
    console.log(JSON.stringify({ size, index, edit: summarize(edit, 0, 0), find: summarize(find, 0, 0) }));
  } finally {
    await session?.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
}
main(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });
