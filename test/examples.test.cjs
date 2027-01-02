// The demo projects are promises to a newcomer: what the text says must work.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openSession } = require('../core/session.cjs');
const { parseDoc } = require('../core/v2/document.cjs');
const { compileFlow } = require('../core/scenarios/definition.cjs');
const { startRun, advance } = require('../core/scenarios/run.cjs');
const { names, files, difference } = require('../examples/build.cjs');

const docs = name => [...files(name)].map(([file, bytes]) => parseDoc(file, bytes));
async function open(t, name) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-demo-')), root = path.join(base, 'root');
  fs.cpSync(path.join(__dirname, '../examples', name), root, { recursive: true });
  const project = docs(name).find(d => d.kind === 'project').id;
  const session = await openSession(root, { principal: 'reader', roots: { [project]: root }, allowedCategories: '*', allowedFields: '*',
    audiences: '*', operations: ['read', 'preview', 'commit'], epoch: 1 }, { cacheDir: path.join(base, 'index') });
  const close = async () => { await session.close(); fs.rmSync(base, { recursive: true, force: true }); };
  t.after(close);
  await session.ready();
  return { ref: id => ({ project, id }), ask: query => session.query({ fresh: true, ...query }), close };
}
const catalogOf = name => {
  const all = new Map(docs(name).map(d => [d.id, d])), projectId = docs(name).find(d => d.kind === 'project').id;
  return { projectId, get: id => all.get(id), definitions: () => [...all.values()].filter(d => d.kind !== 'entity'),
    children: id => [...all.values()].filter(d => d.parent === id) };
};
const cents = value => { const [whole, part = ''] = String(value).split('.'); return Number(whole) * 100 + Number(part.padEnd(2, '0')); };

test('the written files are exactly what the sources describe', () => {
  assert.deepEqual(names, ['emberfall', 'ferry', 'market', 'northlight']);
  for (const name of names) assert.deepEqual(difference(path.join(__dirname, '../examples', name), files(name)), [], name);
});

test('every demo opens complete, without a broken link, a value to review or a dead page', async t => {
  for (const name of names) {
    const demo = await open(t, name), all = docs(name), ids = new Set(all.map(d => d.id));
    const text = JSON.stringify(all);
    for (const [, id] of text.matchAll(/"project":"project-[a-z]+","id":"([^"]+)"/g)) assert.ok(ids.has(id), name + ' → ' + id);
    for (const { id, view } of all.filter(d => d.kind === 'sheet')) for (const widget of view.widgets ?? []) {
      const found = await demo.ask({ type: 'widget', widget, limit: 10 });
      assert.equal(found.state, 'ok', name + '/' + id + '/' + widget.id + ' ' + found.reason);
    }
    // A picture that does not exist would quietly become a plain box.
    const { symbols } = require('../prototype/lore.js');
    for (const doc of all) for (const key of ['symbol', 'mark']) if (doc[key]) assert.ok(symbols.includes(doc[key]), doc.name + ' ' + doc[key]);
    // The first article names pages in bold. Each of them exists.
    const start = all.find(d => d.kind === 'project').body.split('## Start here')[1];
    for (const [, title] of start.matchAll(/\*\*(.+?)\*\*/g)) {
      if (title !== 'Try it') assert.ok(all.some(d => d.name === title), name + ' names ' + title);
    }
    await demo.close();
  }
});

test('every process of the demos can be stepped through', async t => {
  let seen = 0;
  for (const name of ['emberfall', 'northlight']) {
    const demo = await open(t, name);
    for (const doc of docs(name).filter(d => d.scenario)) {
      const found = await demo.ask({ type: 'scenarioValidate', flow: demo.ref(doc.id) });
      assert.deepEqual(found.issues, [], doc.name);
      seen++;
    }
  }
  assert.equal(seen, 5);
});

// Every answer of every process, down to each of its ends.
test('no answer in the demos leads into a dead end', async t => {
  const ends = {};
  for (const name of ['emberfall', 'northlight']) {
    const demo = await open(t, name);
    const context = { catalog: catalogOf(name) };
    for (const doc of docs(name).filter(d => d.scenario)) {
      const definition = compileFlow(demo.ref(doc.id), context.catalog), flow = definition.flows[doc.id];
      delete flow.requires;
      const full = { ...context, definition }, seen = new Set(), been = new Set();
      const inputs = Object.fromEntries((flow.inputs ?? []).filter(i => i.type === 'boolean').map(i => [i.key, true]));
      const walk = run => {
        // A fight comes back to the same question. The same question with the same values is settled.
        // What is counted anew in every round does not tell two of them apart.
        const kept = (flow.variables ?? []).filter(item => item.value !== undefined || item.key === 'move').map(item => run.variables[item.key]);
        const state = JSON.stringify([run.step, kept, flow.variables?.every(item => item.type !== 'integer') && run.variables]);
        if (been.has(state)) return;
        been.add(state);
        if (run.status !== 'waiting_choice') {
          // A question about real records waits for an answer. Everything else has to finish.
          assert.ok(['completed', 'waiting_input'].includes(run.status), doc.name + ' ' + run.current.name + ' ' + (run.stop ?? run.status));
          seen.add(run.status === 'completed' ? run.outcome : run.status);
          return;
        }
        for (const { key } of run.choices) {
          walk(advance(run, { id: 'e' + run.trace.length, type: 'choice', step: run.step, payload: key }, full).run);
        }
      };
      walk(startRun(definition, undefined, inputs, 'simulation', context));
      ends[doc.id] = seen.size;
    }
  }
  assert.equal(ends['qst-lighthouse'], 1);
  assert.equal(ends['qst-deep'], 2);
  // Won or lost, and nothing in between.
  assert.equal(ends['qst-hound'], 2);
  assert.equal(ends['qst-captain'], 2);
});

test('the duel is lost by blind blows and won by reading the captain', async t => {
  const demo = await open(t, 'emberfall'), context = { catalog: catalogOf('emberfall') };
  const definition = compileFlow(demo.ref('qst-captain'), context.catalog), full = { ...context, definition };
  const duel = answer => {
    let run = startRun(definition, undefined, {}, 'simulation', context), rounds = 0;
    while (run.status === 'waiting_choice') {
      rounds++;
      run = advance(run, { id: 'e' + run.trace.length, type: 'choice', step: run.step, payload: answer(run.variables) }, full).run;
    }
    return [run.outcome, rounds, run.variables.health, run.variables.captain];
  };
  assert.deepEqual(duel(() => 'strike'), ['failed', 4, 0, 12]);
  assert.deepEqual(duel(() => 'hard'), ['failed', 3, 0, 6]);
  assert.equal(duel(() => 'block')[0], 'failed');
  const read = ({ blow, guard, health, flasks }) => blow === 8 ? 'block' : guard === 5 && health <= 12 && flasks ? 'drink' : 'hard';
  assert.deepEqual(duel(read), ['won', 8, 12, 0]);
});

test('the second quest opens only after the first one and at level 3', async t => {
  const demo = await open(t, 'emberfall'), hero = demo.ref('hero-ash'), flow = demo.ref('qst-deep');
  const original = docs('emberfall').find(d => d.id === 'hero-ash');
  const { evaluate, recordContext } = require('../core/scenarios/conditions.cjs');
  const opened = [];
  for (const [level, done] of [[2, false], [3, false], [2, true], [3, true]]) {
    const all = new Map(docs('emberfall').map(d => [d.id, d]));
    all.set(hero.id, { ...original, attributes: { ...original.attributes, level } });
    const catalog = { projectId: hero.project, get: id => all.get(id), definitions: () => [...all.values()].filter(d => d.kind !== 'entity'),
      children: id => [...all.values()].filter(d => d.parent === id) };
    const requires = compileFlow(flow, catalog).flows['qst-deep'].requires;
    opened.push(evaluate(requires, recordContext(catalog, { subject: hero, progress: { milestones: done ? ['qst-lighthouse'] : [] } })));
  }
  assert.deepEqual(opened, ['false', 'false', 'false', 'true']);
});

test('all upgrade trees can be bought to the end and lock what comes later', async t => {
  const demo = await open(t, 'emberfall'), subject = demo.ref('hero-ash');
  for (const [id, last] of [['tree-ash', 'whisper'], ['tree-kestrel', 'cabin'], ['tree-lantern', 'deep']]) {
    const tree = demo.ref(id), states = (await demo.ask({ type: 'progression', tree, subject })).nodes;
    assert.equal(states.find(n => n.node === id + '-' + last).state, 'locked');
    let trial = { points: 100 };
    for (let left = 40; left--;) {
      const { nodes } = await demo.ask({ type: 'progression', tree, subject, trial });
      const next = nodes.find(n => n.state === 'ready');
      if (!next) break;
      trial = (await demo.ask({ type: 'progressionUpgrade', tree, subject, trial, node: next.node, commandId: 'buy-' + left })).progress;
    }
    const { nodes } = await demo.ask({ type: 'progression', tree, subject, trial });
    assert.ok(nodes.every(n => n.state === 'maximum'), id);
  }
});

test('the studio has five people, and its books agree with each other', () => {
  const all = docs('northlight'), of = category => all.filter(d => d.category === category);
  const people = of('cat-person'), positions = of('cat-position'), entries = of('cat-entry'), invoices = of('cat-invoice');
  assert.equal(people.length, 5);
  assert.equal(new Set(people.map(p => p.attributes.position.id)).size, 5);
  assert.equal(people.filter(p => !p.attributes.manager).length, 1);
  const payroll = positions.reduce((sum, p) => sum + cents(p.attributes.salary), 0);
  for (const pay of of('cat-pay')) assert.equal(cents(pay.attributes.total), payroll);
  assert.deepEqual(entries.filter(e => e.attributes.debit.id === 'acc-salaries').map(e => cents(e.attributes.amount)), [payroll, payroll]);
  for (const { name, attributes: { lines, total } } of invoices) {
    assert.equal(lines.reduce((sum, line) => sum + line.quantity * cents(line.price), 0), cents(total), name);
  }
  const balance = account => entries.reduce((sum, { attributes: a }) =>
    sum + (a.debit.id === account ? cents(a.amount) : 0) - (a.credit.id === account ? cents(a.amount) : 0), 0);
  assert.equal(of('cat-account').reduce((sum, a) => sum + balance(a.id), 0), 0);
  // What suppliers are owed in the ledger is what the approved invoices say.
  const owed = invoices.filter(i => i.attributes.state === 'approved').reduce((sum, i) => sum + cents(i.attributes.total), 0);
  assert.equal(-balance('acc-payables'), owed);
  for (const invoice of invoices) {
    const booked = entries.filter(e => e.attributes.invoice?.id === invoice.id).length;
    assert.equal(booked, { paid: 2, approved: 1 }[invoice.attributes.state] ?? 0, invoice.name);
  }
});
