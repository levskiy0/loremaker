const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { formatDoc, parseDoc, pathFor } = require('../core/v2/document.cjs');
const { initProject } = require('../core/v2/import.cjs');
const { openSession, localSession, identify } = require('../core/session.cjs');

const rule = limit => ({ lore: 2, kind: 'entity', id: 'rule', name: 'Approval rule', category: 'rules',
  attributes: { limit }, body: 'Directors approve above the limit.' });
const rules = { lore: 2, kind: 'category', id: 'rules', name: 'Rules', body: '',
  attributes: [{ key: 'limit', name: 'Limit', type: 'integer' }] };

// An agent has a program of its own. Here it is a real second process.
async function agent(root, action, cacheDir) {
  const project = parseDoc('project.md', fs.readFileSync(path.join(root, 'project.md'))).id;
  const info = await identify(root), options = cacheDir ? { cacheDir } : {};
  if (action === 'edit') {
    const session = await localSession(info, undefined, options);
    const review = await session.preview([{ op: 'put', doc: rule(70000) }], await session.ready());
    await session.commit(review.reviewId);
    return session.close();
  }
  const session = await openSession(root, { principal: 'profile:planner', roots: { [project]: root },
    operations: ['read', 'plan', 'propose'], allowedCategories: '*', allowedFields: '*', audiences: '*', epoch: 1 }, options);
  await session.ready();
  await session.propose({ base: (await session.query({ type: 'manifest' })).revision, project,
    ops: [{ op: 'put', doc: rule(70000) }], rationale: 'Raise the approval limit.', assumptions: [],
    evidence: [{ ref: { project, id: 'rule' }, quote: 'Directors approve' }] });
  await session.close();
}
if (process.argv[2] === 'agent') {
  agent(...process.argv.slice(3)).then(() => process.exit(0), error => { console.error(error); process.exit(1); });
  return;
}

for (const action of ['suggest', 'edit']) for (const shared of [true, false]) {
  test('an open project hears about a ' + action + ' from another process with ' +
    (shared ? 'the same index' : 'an index of its own'), async t => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lore-other-')));
    const old = process.env.LORE_STATE_DIR;
    process.env.LORE_STATE_DIR = path.join(dir, 'state');
    const root = path.join(dir, 'project');
    await initProject(root, 'Shared');
    for (const doc of [rules, rule(50000)]) {
      const file = path.join(root, pathFor(doc));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, formatDoc(doc));
    }
    const session = await localSession(await identify(root));
    t.after(async () => {
      await session.close();
      if (old === undefined) delete process.env.LORE_STATE_DIR; else process.env.LORE_STATE_DIR = old;
      fs.rmSync(dir, { recursive: true, force: true });
    });
    await session.ready();
    await new Promise(done => setTimeout(done, 1500));
    // Nobody asks anything from here on. A window that is only looked at must
    // be told that the project is ready again, or it stays closed for edits.
    const heard = [];
    session.subscribe(event => heard.push(event));
    const child = fork(__filename, ['agent', root, action, ...(shared ? [] : [path.join(dir, 'other-index')])]);
    assert.deepEqual(await once(child, 'exit'), [0, null]);
    for (let left = 60; left && !heard.at(-1)?.complete; left--) await new Promise(done => setTimeout(done, 100));
    assert.ok(heard.length, 'the change is announced');
    assert.equal(heard.at(-1).state, 'ready', JSON.stringify(heard.at(-1)));
    if (action === 'suggest') assert.equal((await session.query({ type: 'proposals' })).items.length, 1);
    else assert.equal(heard.at(-1).revision, (await session.query({ type: 'manifest' })).revision);
  });
}
