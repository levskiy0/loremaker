const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathFor, formatDoc } = require('../core/v2/document.cjs');
const { sha } = require('../core/v2/recovery.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { track } = require('../core/index/watch.cjs');
const { openSession } = require('../core/session.cjs');

const mapping = {
  category: 'policies', identity: 'sku', dimensions: ['region'], audience: { field: 'publication', value: 'public' },
  effectiveFrom: 'start', effectiveTo: 'end', value: 'window'
};
const policy = (id, attributes, extra) => ({
  kind: 'entity', category: 'policies', id,
  attributes: { sku: 'A-10', region: 'EU', window: '30 days', publication: 'public',
    start: '2026-01-01T00:00:00Z', end: '2027-01-01T00:00:00Z', ...attributes }, ...extra
});
const category = (window = { type: 'text' }) => ({
  kind: 'category', id: 'policies',
  attributes: ['sku', 'region', 'publication', 'start', 'end', 'window', 'body', 'name'].map(key =>
    ({ key, name: key, type: ['start', 'end'].includes(key) ? 'datetime' : 'text', ...key === 'window' && window }))
});
const request = { text: 'What is the return window for A-10?', filters: { sku: 'A-10', region: 'EU' },
  asOf: '2026-02-01T00:00:00Z' };

async function fixture(t, docs, evidence = mapping, fts5 = true) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-evidence-'));
  const root = path.join(dir, 'root'), cacheDir = path.join(dir, 'cache');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(dir, 'state');
  let index, watcher, session;
  t.after(async () => {
    await session?.close();
    await watcher?.close();
    index?.close();
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = doc => path.join(root, pathFor(doc));
  const write = doc => {
    fs.mkdirSync(path.dirname(file(doc)), { recursive: true });
    fs.writeFileSync(file(doc), formatDoc({ lore: 2, name: doc.id, body: '', ...doc }));
  };
  write({ kind: 'project', id: 'shop', ...evidence !== null && { evidence } });
  write(category());
  for (const doc of docs) write(doc);
  const generation = await buildIndex(root, cacheDir, undefined, undefined, { fts5 });
  assert.ok(generation.complete, JSON.stringify(generation.diagnostics));
  index = openIndex(cacheDir);
  const scope = { principal: 'support', roots: { shop: root }, epoch: 1, operations: ['read'],
    allowedFields: '*', audiences: ['public'], allowedCategories: '*' };
  return {
    scope, file, write, index,
    ask(query = request, grant = scope, receivers) {
      return require('../core/search/evidence.cjs').context(index, grant, query, receivers);
    },
    open: profile => openSession(root, profile ?? scope, { cacheDir }).then(s => session = s),
    watch: () => watcher = track(root, index, () => {}, { watch: false, fts5 })
  };
}

test('return policy at a point in time', async t => {
  const source = policy('eu');
  const f = await fixture(t, [
    source, policy('us', { region: 'US', window: '14 days' }),
    policy('later', { window: '10 days', start: '2026-05-01T00:00:00+03:00' }),
    policy('draft', { publication: 'draft', window: '999 days' }),
    policy('elsewhere', { sku: 'A10', window: '28 days' }),
    policy('private', { window: '1 day' }, { audience: 'staff' })
  ]);
  const eu = f.ask();
  assert.equal(eu.evidence[0].quote, '30 days');
  assert.equal(eu.status, 'ok');
  assert.equal(eu.revision, f.index.revision);
  assert.equal(eu.complete, true);
  assert.equal(eu.next, null);
  assert.deepEqual(eu.evidence[0], {
    ref: { project: 'shop', id: 'eu' }, path: pathFor(source), heading: null, fieldPath: 'window',
    origin: 'policies', revision: sha(fs.readFileSync(f.file(source))), quote: '30 days',
    effectiveFrom: source.attributes.start, effectiveTo: source.attributes.end,
    conditions: { sku: 'A-10', publication: 'public', region: 'EU' }
  });
  assert.equal(f.ask({ ...request, filters: { region: 'US' } }).evidence[0].quote, '14 days');
  const missing = f.ask({ ...request, filters: { sku: 'A-10' } });
  const overlap = f.ask({ ...request, asOf: '2026-04-30T21:00:00Z' });
  const expired = f.ask({ ...request, asOf: '2027-01-01T02:00:00+02:00' });
  assert.deepEqual([missing.status, overlap.status, expired.status], ['clarify', 'conflict', 'insufficient_evidence']);
  assert.equal(missing.evidence.length, 0);
  assert.deepEqual(overlap.evidence.map(e => e.quote).sort(), ['10 days', '30 days']);
  assert.equal(expired.complete, false);
  assert.equal(f.ask({ ...request, asOf: '2026-04-30T20:59:59.999Z' }).status, 'ok');
  assert.equal(f.ask({ ...request, text: 'A-10 or A10?', filters: { region: 'EU' } }).status, 'clarify');
  const allowedDocuments = { shop: ['draft', 'private'] };
  const none = f.ask(request, { ...f.scope, allowedDocuments });
  assert.equal(none.status, 'insufficient_evidence');
  assert.deepEqual(none.evidence, []);
  fs.appendFileSync(f.file(source), 'external change');
  assert.throws(() => f.ask(), { code: 'INDEX_PENDING' });
});

for (const fts5 of [true, false]) {
  const engine = fts5 ? 'FTS5' : 'postings';
  test(engine + ' never substitutes a piece of a punctuated identity for a policy', async t => {
    const f = await fixture(t, [
      policy('full', { sku: 'A+10' }), policy('short', { sku: 'A', window: '2 days' }),
      policy('other', { sku: 'A#10', window: '14 days' })
    ], mapping, fts5);
    const ask = (text, sku) => f.ask({ ...request, text, filters: { region: 'EU', ...sku && { sku } } });
    for (const text of ['What is the window for A+10?', 'A+10', 'Window for “a+10”?']) {
      assert.deepEqual(ask(text).evidence.map(item => item.quote), ['30 days']);
    }
    assert.equal(ask('Window for A#10?').evidence[0].quote, '14 days');
    assert.equal(ask('A+11?').status, 'insufficient_evidence');
    assert.equal(ask('Does A+11 have a return window?').status, 'insufficient_evidence');
    assert.equal(ask('Does X+11 have a return window?').status, 'insufficient_evidence');
    assert.equal(ask('Can I get a refund for NONEXISTENT?').status, 'insufficient_evidence');
    assert.equal(ask('A').evidence[0].quote, '2 days');
    assert.equal(ask('A?').evidence[0].quote, '2 days');
    assert.equal(ask('A+10 vs A?').status, 'clarify');
    assert.equal(ask('Window?', 'A+10').evidence[0].quote, '30 days');
    assert.equal(ask('Window?', 'A').evidence[0].quote, '2 days');
    assert.equal(ask('Window?', 'A+11').status, 'insufficient_evidence');
  });
}

test('checks every eligible ID independently of the lexical and evidence caps', async t => {
  const f = await fixture(t, Array.from({ length: 257 }, (_, n) =>
    policy('p' + String(n).padStart(3, '0'), { window: n === 256 ? '2 days' : '30 days' })));
  const result = f.ask();
  assert.equal(result.status, 'conflict');
  assert.ok(result.evidence.some(item => item.ref.id === 'p256'));
  assert.ok(result.evidence.length <= 8);
  assert.equal(result.truncated, true);
  assert.equal(result.complete, false);
  const limited = f.ask(request, { ...f.scope, allowedDocuments: { shop: ['p201'] } });
  assert.equal(limited.status, 'ok');
  assert.deepEqual(limited.evidence.map(item => item.ref.id), ['p201']);
});

test('counts the complete JSON array, skips whole values and uses bytes for unknown receivers', () => {
  const { fitEvidence } = require('../core/search/budget.cjs');
  const words = { id: 'words', count: text => text.split(/\s+/).length };
  const scalars = { id: 'scalars', count: text => [...text].length };
  const items = Array.from({ length: 12 }, (_, n) => ({ quote: 'Ж😀\"\n'.repeat(70), path: '🔍/' + n }));
  const exact = fitEvidence(items, scalars);
  assert.ok(exact.used <= 2048 && exact.evidence.length <= 8);
  assert.ok(exact.exact && exact.unit === 'tokens');
  assert.equal(exact.used, scalars.count(JSON.stringify(exact.evidence)));
  const other = fitEvidence(items, words);
  assert.equal(other.evidence.length, 8);
  assert.equal(other.used, words.count(JSON.stringify(other.evidence)));
  assert.ok(other.evidence.length > exact.evidence.length);
  const unknown = fitEvidence(items);
  assert.ok(!unknown.exact && unknown.unit === 'bytes' && unknown.used <= 6144);
  assert.equal(unknown.used, Buffer.byteLength(JSON.stringify(unknown.evidence)));
  assert.deepEqual(unknown.evidence, items.slice(0, unknown.evidence.length));
  const short = { quote: 'if unopened' };
  const size = scalars.count(JSON.stringify([short]));
  assert.deepEqual(fitEvidence([...items, short], scalars, size).evidence, [short]);
  assert.deepEqual(fitEvidence([short], scalars, size - 1).evidence, []);
  assert.throws(() => fitEvidence([short], scalars, 1), { code: 'INVALID_QUERY' });
  assert.equal(fitEvidence([], scalars, 2).used, 2);
  assert.equal(fitEvidence(items, { id: 'broken', count: () => NaN }).exact, false);
});

test('looks up only the trusted receiver and checks source bytes after tokenization', async t => {
  const source = policy('p');
  const f = await fixture(t, [source]);
  const receivers = new Map([
    ['a', { id: 'a', count: text => [...text].length }],
    ['b', { id: 'b', count: text => text.split(' ').length }]
  ]);
  assert.throws(() => f.ask({ ...request, receiver: 'a', maxTokens: 1 }, f.scope, receivers),
    { code: 'INVALID_QUERY' });
  const a = f.ask({ ...request, receiver: 'a' }, f.scope, receivers);
  const b = f.ask({ ...request, receiver: 'b' }, f.scope, receivers);
  assert.ok(a.exact && b.exact && a.used > b.used);
  const tooSmall = f.ask({ ...request, receiver: 'a', maxTokens: a.used - 1 }, f.scope, receivers);
  assert.equal(tooSmall.status, 'insufficient_evidence');
  assert.equal(tooSmall.truncated, true);
  receivers.set('a', receivers.get('b'));
  const mismatch = f.ask({ ...request, receiver: 'a' }, f.scope, receivers);
  assert.ok(!mismatch.exact && mismatch.unit === 'bytes');
  receivers.set('a', { id: 'a', count(text) {
    if (text.includes('30 days')) f.write(policy('p', { window: '31 days' }));
    return text.length;
  } });
  assert.throws(() => f.ask({ ...request, receiver: 'a' }, f.scope, receivers), { code: 'INDEX_PENDING' });
});

test('checks the uncited competing publication after fitting, even when the citation cap is full', async t => {
  const f = await fixture(t, Array.from({ length: 9 }, (_, i) => policy('p' + i)));
  const receivers = new Map([['reader', { id: 'reader', count(text) {
    if (text.includes('30 days')) f.write(policy('p8', { window: '31 days' }));
    return text.length;
  } }]]);
  assert.throws(() => f.ask({ ...request, receiver: 'reader' }, f.scope, receivers), { code: 'INDEX_PENDING' });
});

test('a prior draft, expired or other-region sibling can become a conflict before watcher delivery', async t => {
  const siblings = [
    policy('draft', { publication: 'draft' }), policy('other', { region: 'US' }),
    policy('expired', { end: '2026-02-01T00:00:00Z' })
  ];
  const f = await fixture(t, [policy('first'), ...siblings]);
  assert.equal(f.ask().status, 'ok');
  for (const doc of siblings) {
    f.write(policy(doc.id, { window: '4 days' }));
    const allowedDocuments = { shop: ['first', doc.id] };
    assert.throws(() => f.ask(request, { ...f.scope, allowedDocuments }), { code: 'INDEX_PENDING' });
    assert.equal(f.ask(request, { ...f.scope, allowedDocuments: { shop: ['first'] } }).status, 'ok');
  }
});

test('a newly added competitor invalidates the old answer before watcher delivery', async t => {
  const f = await fixture(t, [policy('first')]);
  assert.equal(f.ask().status, 'ok');
  f.write(policy('new', { window: '2 days' }));
  assert.throws(() => f.ask(), { code: 'INDEX_PENDING' });
});

for (const edited of ['ancestor', 'base', 'outer', 'inner', 'markets']) {
  test('verifies the inherited policy definition at ' + edited + ' after fitting', async t => {
    const docs = {
      ancestor: { kind: 'category', id: 'ancestor', parent: 'base' },
      base: { kind: 'category', id: 'base', bundles: ['outer'] },
      outer: { kind: 'field', id: 'outer', bundles: ['inner'] },
      inner: { kind: 'field', id: 'inner', key: 'region', name: 'Region', type: 'markets' },
      markets: { kind: 'type', id: 'markets', options: ['EU', 'US'] }
    };
    const schema = category();
    schema.parent = 'ancestor';
    schema.attributes = schema.attributes.filter(a => a.key !== 'region');
    const unrelated = { kind: 'field', id: 'unused', key: 'warehouse', name: 'Warehouse', type: 'text' };
    schema.bundles = ['unused'];
    const f = await fixture(t, [schema, ...Object.values(docs), unrelated, policy('one')]);
    const scope = { ...f.scope, allowedDocuments: { shop: ['one', 'policies'] }, allowedCategories: ['policies'] };
    f.write({ ...unrelated, name: 'Another warehouse' });
    assert.equal(f.ask(request, scope).status, 'ok');
    const receivers = new Map([['reader', { id: 'reader', count(text) {
      if (text.includes('30 days')) f.write({ ...docs[edited], name: 'Revised', ...edited === 'markets' && { options: ['US'] } });
      return text.length;
    } }]]);
    assert.throws(() => f.ask({ ...request, receiver: 'reader' }, scope, receivers), { code: 'INDEX_PENDING' });
  });
}

test('an inherited eligibility change invalidates policy evidence before the watcher runs', async t => {
  const schema = category();
  schema.parent = 'base';
  const base = { kind: 'category', id: 'base', attributes: schema.attributes.filter(a => a.key === 'region') };
  schema.attributes = schema.attributes.filter(a => a.key !== 'region');
  const f = await fixture(t, [base, schema, policy('one')]);
  assert.equal(f.ask().status, 'ok');
  f.write({ ...base, attributes: [{ key: 'region', name: 'Region', type: 'integer' }] });
  assert.throws(() => f.ask(), { code: 'INDEX_PENDING' });
});

test('compares offsets and fractional instants without rounding; arbitrary mappings preserve false and zero', async t => {
  const data = { kind: 'category', id: 'rules', attributes: [
    { key: 'code', name: 'Code', type: 'text' }, { key: 'visible', name: 'Visible', type: 'boolean' },
    { key: 'tier', name: 'Tier', type: 'integer' }, { key: 'eligible', name: 'Eligible', type: 'boolean' },
    { key: 'first', name: 'First', type: 'datetime' }, { key: 'last', name: 'Last', type: 'datetime' }
  ] };
  const first = '2026-06-10T04:00:00.00003+04:00', last = '2026-06-10T00:00:00.00004Z';
  const f = await fixture(t, [data, { kind: 'entity', id: 'rule', category: 'rules',
    attributes: { code: 'N.0', visible: true, tier: 0, eligible: false, first, last } }],
    { category: 'rules', value: 'eligible', audience: { field: 'visible', value: true }, identity: 'code',
      dimensions: ['tier'], effectiveFrom: 'first', effectiveTo: 'last' }, false);
  const ask = asOf => f.ask({ text: 'N.0', filters: { tier: 0 }, asOf });
  assert.equal(ask('2026-06-10T00:00:00Z').status, 'insufficient_evidence');
  const answer = ask('2026-06-10T00:00:00.0000300Z');
  assert.equal(answer.evidence[0].quote, 'false');
  assert.equal(answer.evidence[0].conditions.tier, 0);
  assert.equal(ask(last).status, 'insufficient_evidence');
});

for (const fts5 of [true, false]) {
  const engine = fts5 ? 'FTS5' : 'postings';
  test(engine + ' checks the named type of a generic citation before watcher delivery', async t => {
    const type = { kind: 'type', id: 'windows', options: ['thirty', 'sixty'] };
    const f = await fixture(t, [type, category({ type: 'windows' }), policy('one', { window: 'thirty' })], null, fts5);
    const ask = () => f.ask({ text: 'thirty' });
    assert.equal(ask().complete, true);
    f.write({ ...type, options: ['sixty'] });
    assert.throws(ask, { code: 'INDEX_PENDING' });
  });

  test(engine + ' verifies just the inherited binding and nested type path of a generic citation', async t => {
    const docs = [
      { kind: 'category', id: 'policies', parent: 'ancestor' },
      { kind: 'category', id: 'ancestor', parent: 'base' },
      { kind: 'category', id: 'base', bundles: ['outer'] },
      { kind: 'field', id: 'outer', bundles: ['inner'] },
      { kind: 'field', id: 'inner', key: 'rules', type: 'list', items: 'rule' },
      { kind: 'type', id: 'rule', attributes: [
        { key: 'region', name: 'Region', type: 'map', values: 'windows' },
        { key: 'other', name: 'Other', type: 'unrelated' }
      ] },
      { kind: 'type', id: 'windows', options: ['thirty', 'sixty'] }
    ];
    const other = { kind: 'type', id: 'unrelated', options: ['first', 'second'] };
    const f = await fixture(t, [...docs, other, {
      kind: 'entity', id: 'one', category: 'policies', attributes: { rules: [{ region: { 'E.U': 'thirty' } }] }
    }], null, fts5);
    const grant = { ...f.scope, allowedDocuments: { shop: ['one'] }, allowedCategories: ['policies'] };
    const watcher = f.watch();
    assert.equal((await watcher.flush()).state, 'ready');
    f.write({ ...other, options: ['first'] });
    const result = f.ask({ text: 'thirty' }, grant);
    assert.equal(result.evidence[0].fieldPath, 'rules.0.region.E\\.U');
    assert.equal(result.evidence[0].origin, null);
    assert.equal(result.evidence[0].quote, 'thirty');
    assert.doesNotMatch(JSON.stringify(result), /ancestor|base|outer|inner|windows|unrelated/);
    for (const doc of docs) {
      const receivers = new Map([['reader', { id: 'reader', count(text) {
        if (text.includes('thirty')) f.write({ ...doc, name: 'Changed' });
        return text.length;
      } }]]);
      assert.throws(() => f.ask({ text: 'thirty', receiver: 'reader' }, grant, receivers),
        { code: 'INDEX_PENDING' }, doc.id);
      // Only the dependency under test may have a changed filesystem fingerprint.
      f.write(doc);
      watcher.enqueue(pathFor(doc));
      assert.equal((await watcher.flush()).state, 'ready');
      assert.equal(f.ask({ text: 'thirty' }, grant).status, 'ok');
    }
  });
}

test('generic context skips physical cuts and never borrows an out-of-scope tag', async t => {
  const f = await fixture(t, [
    policy('split', {}, { body: ' '.repeat(65536) + 'warranty if approved' }),
    policy('visible', {}, { body: 'warranty for all', tags: ['allowed'] }),
    policy('missing', {}, { body: 'warranty if approved'.repeat(600) })
  ], null);
  const query = { text: 'warranty' };
  const result = f.ask(query);
  assert.deepEqual(result.evidence.map(item => item.ref.id), ['visible']);
  assert.ok(result.truncated && !result.complete);
  const byTag = { ...query, filters: { tags: ['allowed'] } };
  assert.equal(f.ask(byTag).complete, true);
  assert.equal(f.ask(byTag, { ...f.scope, allowedFields: ['body'] }).evidence.length, 0);
});

test('a condition at the end of a long heading survives lexical display clipping', async t => {
  const heading = 'For orders ' + '🛰'.repeat(270) + ' without prior authorization';
  const f = await fixture(t, [policy('one', {}, { body: '## ' + heading + '\nRefund denied.' })], null);
  const result = f.ask({ text: 'refund' });
  assert.equal(result.evidence[0].heading, heading);
  assert.equal(result.evidence[0].quote.trim(), 'Refund denied.');
});

for (const fts5 of [true, false]) {
  test((fts5 ? 'FTS5' : 'postings') + ' omits physically split headings and dependent passages', async t => {
    const prefix = '## Refunds ';
    const pad = 'x'.repeat(65536 - prefix.length - 1) + '\n';
    const f = await fixture(t, [
      policy('cut', {}, { body: pad + prefix + 'only on weekdays\nRefundable if unused.\n## Separate\nExchanges.' })
    ], null, fts5);
    for (const text of ['refunds', 'weekdays', 'refundable']) {
      const result = f.ask({ text });
      assert.equal(result.truncated, true);
      assert.equal(result.complete, false);
      assert.deepEqual(result.evidence, []);
    }
    const independent = f.ask({ text: 'exchanges' });
    assert.equal(independent.evidence[0].heading, 'Separate');
  });
}

test('a chunk starting mid-line cannot turn indentation into a heading or qualify the next paragraph', async t => {
  const f = await fixture(t, [policy('offset', {}, {
    body: 'x'.repeat(65536) + '   ## Rebates\nReimbursable on request.'
  })], null);
  for (const text of ['rebates', 'reimbursable']) {
    const result = f.ask({ text });
    assert.deepEqual(result.evidence, []);
    assert.equal(result.truncated, true);
  }
});

test('preserves whole headings at EOF and on both sides of physical newline boundaries', async t => {
  const near = '## Delivery';
  const pad = 'x'.repeat(65536 - near.length - 1) + '\n';
  const f = await fixture(t, [
    policy('newline', {}, { body: pad + near + '\r\nOvernight.' }),
    policy('eof', {}, { body: pad + '## Warranty' }),
    policy('whole', {}, { body: 'x'.repeat(65535) + '\n   ## Returns\nMail the item.' })
  ], null);
  for (const heading of ['Delivery', 'Warranty', 'Returns']) {
    const result = f.ask({ text: heading });
    assert.equal(result.evidence[0].heading, heading);
    assert.equal(result.evidence[0].quote, heading);
    assert.equal(result.truncated, false);
  }
});

for (const fts5 of [true, false]) {
  const engine = fts5 ? 'FTS5' : 'postings';
  for (const separator of ['\u2028', '\u2029']) {
    test(engine + ' handles clipped and whole headings around U+' + separator.codePointAt(0).toString(16), async t => {
      const pad = 'x'.repeat(65522) + separator;
      const f = await fixture(t, [
        policy('cut', {}, { body: pad + '## Refunds ' + 'only if sealed\nRefundable if unused.' }),
        policy('before', {}, { body: pad + '## Warranty' + separator + 'Plain text.' }),
        policy('after', {}, { body: 'x'.repeat(65533) + separator + '## Exchanges\nReplacements.' })
      ], null, fts5);
      for (const text of ['Refunds', 'Refundable']) {
        const result = f.ask({ text });
        assert.deepEqual(result.evidence, []);
        assert.equal(result.truncated, true);
      }
      for (const text of ['Warranty', 'Exchanges', 'Replacements']) {
        const result = f.ask({ text });
        assert.equal(result.truncated, false);
        assert.equal(result.evidence[0].heading, text === 'Warranty' ? text : 'Exchanges');
      }
    });
  }

  test(engine + ' distinguishes repeated heading occurrences around physical cuts', async t => {
    const first = '## Warranty\r\n';
    const last = '\r\n## Warranty ';
    const f = await fixture(t, [
      policy('repeated', {}, { body: 'x'.repeat(65536) + '   ## Rebates\nIgnore.\n## Rebates\nReimbursable.' }),
      policy('terminal', {}, { body: first + 'x'.repeat(65536 - first.length - last.length) + last + 'only if sealed.' })
    ], null, fts5);
    const invalid = f.ask({ text: 'ignore' });
    assert.deepEqual(invalid.evidence, []);
    assert.equal(invalid.truncated, true);
    const valid = f.ask({ text: 'reimbursable' });
    assert.equal(valid.evidence[0].heading, 'Rebates');
    assert.equal(valid.evidence[0].quote.trim(), 'Reimbursable.');
    assert.equal(valid.truncated, false);
    const original = f.ask({ text: 'warranty' });
    assert.equal(original.evidence[0].heading, 'Warranty');
    assert.equal(original.truncated, false);
  });

  test(engine + ' keeps a complete heading before an unindexed terminal heading', async t => {
    const f = await fixture(t, [policy('whole', {}, {
      body: '## Warranty\n## ' + 'x'.repeat(65521) + ' only if sealed\n'
    })], null, fts5);
    const result = f.ask({ text: 'warranty' });
    assert.deepEqual(result.evidence.map(item => item.quote), ['Warranty']);
    assert.equal(result.truncated, false);
  });
}

test('requires every mapped field grant without leaking the excluded key or value', async t => {
  const f = await fixture(t, [policy('one', {}, { body: '30 days', name: '30 days' })]);
  const fields = category().attributes.slice(0, 6).map(attr => attr.key);
  for (const denied of fields) {
    const allowedFields = ['category', 'name', 'body', ...fields.filter(key => key !== denied)];
    const result = f.ask(request, { ...f.scope, allowedFields });
    assert.deepEqual([result.status, result.complete, result.excluded], ['insufficient_evidence', false, true]);
    assert.deepEqual(result.evidence, []);
    assert.ok(!JSON.stringify(result).includes('30 days'));
    assert.ok(!JSON.stringify(result).includes('"' + denied + '"'));
  }
});

test('a category-only type change hides needs_review values, defaults and body fallbacks', async t => {
  const f = await fixture(t, [policy('eu', {}, { body: '30 days' })]);
  const watcher = f.watch();
  await watcher.flush();
  assert.equal(f.ask().status, 'ok');
  const schema = category({ type: 'integer', default: 121212 });
  f.write(schema);
  watcher.enqueue(pathFor(schema));
  const update = await watcher.flush();
  assert.equal(update.state, 'ready');
  assert.equal(update.metrics.reparsed, 1);
  const incompatible = f.ask();
  assert.equal(incompatible.status, 'insufficient_evidence');
  assert.equal(incompatible.evidence.length, 0);
  assert.ok(!incompatible.complete && incompatible.excluded);
  assert.doesNotMatch(JSON.stringify(incompatible), /30 days|121212/);
});

test('generic context preserves complete passages, aliases and attribute scopes', async t => {
  const quote = 'Limited warranty ' + '🍐'.repeat(380) + ' only if unopened.';
  const f = await fixture(t, [
    policy('one', { body: 'Classified', name: 'Real title' }, {
      name: 'Built in', aliases: ['Older label'], body: '## Условия\n' + quote
    }), policy('two', {}, { body: 'Limited warranty', audience: 'staff' })
  ], null, false);
  const ask = (text, allowedFields) => f.ask({ text }, { ...f.scope, allowedFields });
  const passage = ask('warranty', ['body', 'category']);
  assert.equal(passage.evidence.length, 1);
  assert.equal(passage.evidence[0].quote.trim(), quote);
  assert.equal(passage.evidence[0].heading, 'Условия');
  assert.equal(passage.evidence[0].part, 0);
  assert.equal(ask('label', ['aliases']).evidence[0].quote, 'Older label');
  assert.equal(ask('Classified', ['body']).evidence.length, 0);
  assert.equal(ask('warranty', ['attributes.body']).evidence.length, 0);
  const attr = ask('Classified', ['attributes.body']).evidence[0];
  assert.equal(attr.fieldPath, 'body');
  assert.equal(attr.path, null);
  assert.equal(attr.quote, 'Classified');
  assert.equal(ask('title', ['name']).evidence.length, 0);
  assert.equal(ask('title', ['attributes.name']).evidence[0].quote, 'Real title');
});

test('worker validates the request and replaces grants with each host epoch', async t => {
  const f = await fixture(t, [policy('one', { body: '90 days' })], { ...mapping, value: 'body' });
  let profile = f.scope;
  const session = await f.open(() => profile);
  const revision = await session.ready();
  const q = { type: 'context', ...request, requestId: 'evidence' };
  const result = await session.query(q);
  assert.equal(result.revision, revision);
  assert.equal(result.requestId, q.requestId);
  assert.equal(result.evidence[0].quote, '90 days');
  assert.equal(result.stale, false);
  const fields = ['category', 'sku', 'region', 'publication', 'start', 'end'];
  profile = { ...profile, epoch: 2, allowedFields: [...fields, 'body'] };
  assert.equal((await session.query(q)).status, 'insufficient_evidence');
  profile = { ...profile, epoch: 3, allowedFields: [...fields, 'attributes.body'] };
  assert.equal((await session.query(q)).evidence[0].quote, '90 days');
  for (const extra of [{ receiver: {} }, { tokenizer: 'untrusted' }, { maxTokens: 0 },
    { asOf: '2026-01-01T00:00:00' }, { filters: { sku: {} } }, { text: 'x'.repeat(129) }, { mapping }]) {
    await assert.rejects(session.query({ ...q, ...extra }), { code: 'INVALID_QUERY' });
  }
  await assert.rejects(session.query({ ...q, allowedFields: '*' }), { code: 'ACCESS_DENIED' });
});
