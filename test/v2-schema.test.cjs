const { test } = require('node:test');
const assert = require('node:assert/strict');
const { records } = require('../bench/corpus.cjs');
const { compileSchema } = require('../core/v2/schema.cjs');
const { validateEntity } = require('../core/v2/value.cjs');

const doc = (kind, id, data = {}) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const category = (id, attributes = [], data) => doc('category', id, { attributes, ...data });
const field = (key, type, data) => ({ key, name: key, type, ...data });
const entity = (id, category, attributes = {}, data) => doc('entity', id, { category, attributes, ...data });
const ref = (id, project = 'shop') => ({ project, id });
const shop = doc('project', 'shop');
const money = doc('type', 'type-money', { attributes: [
  field('amount', 'decimal', { precision: 2, required: true, min: '0' }),
  field('currency', 'currency-code', { default: 'USD' })
] });
const currency = doc('type', 'currency-code', { options: [{ key: 'USD', name: 'Dollar' }, 'EUR', 'GBP'] });

function catalog(...docs) {
  const byId = new Map(docs.map(d => [d.id, d]));
  return {
    get: id => byId.get(id),
    children: id => docs.filter(d => d.kind === 'entity' && d.parent === id),
    usages: id => docs.filter(d => d.category === id).map(d => ref(d.id))
  };
}

test('branch defaults', () => {
  const weapons = category('weapons', [
    field('count', 'integer', { default: 5 }), field('enabled', 'boolean', { default: true }),
    field('items', 'list', { items: 'integer', default: [1] }), field('note', 'text'),
    field('serial', 'text', { required: true })
  ]);
  const swords = category('swords', [], { parent: 'weapons' });
  const schema = compileSchema([swords, weapons, category('other', [field('count', 'text')])]);
  const e = entity('excalibur', 'swords', { count: 0, enabled: false, items: [] });
  assert.deepEqual(['count','enabled','items'].map(k=>schema.resolve(e,k).value),[0,false,[]]);
  assert.equal(schema.resolve(e, 'count').explicit, true);
  assert.deepEqual(schema.resolve(entity('plain', 'swords'), 'count'),
    { state: 'valid', value: 5, explicit: false, origin: 'weapons' });
  assert.equal(schema.resolve(e, 'note').state, 'unset');
  assert.equal(schema.resolve(e, 'serial').state, 'missing_required');
  assert.deepEqual(schema.validate(e, catalog()), [{ code: 'MISSING_REQUIRED', path: 'serial' }]);
  assert.equal(schema.fields('other')[0].type, 'text');
  assert.throws(() => compileSchema([weapons, category('swords', [field('count', 'text')],
    { parent: 'weapons' })]), /FIELD_COLLISION.*weapons.*count.*swords.*count/);
});

test('a new definition changes the default, preserves overrides and protects incompatible raw values', () => {
  const weapons = data => category('weapons', [field('damage', 'integer', data)]);
  const child = category('swords', [], { parent: 'weapons' });
  const e = entity('excalibur', 'swords', { damage: 150 });
  const plain = entity('plain', 'swords');
  for (const value of [10, 20]) {
    const schema = compileSchema([weapons({ default: value }), child]);
    assert.equal(schema.resolve(plain, 'damage').value, value);
    assert.equal(schema.resolve(e, 'damage').value, 150);
  }
  const newField = { type: 'type-money', name: 'New label', default: { amount: '20.00' } };
  const schema = compileSchema([weapons(newField), child, currency, money]);
  assert.equal(schema.fields('swords')[0].key, 'damage');
  assert.equal(schema.resolve(plain, 'damage.amount').value, '20.00');
  assert.deepEqual(schema.resolve(e, 'damage'), { state: 'needs_review', explicit: true, origin: 'weapons' });
  assert.equal(schema.resolve(e, 'damage.amount').value, undefined);
  assert.equal(schema.resolve(e, 'damage', { editor: true }).raw, 150);
  assert.equal(schema.validate(e, catalog())[0].path, 'damage');
  assert.equal(Object.hasOwn(schema.validate(e, catalog())[0], 'raw'), false);
  assert.deepEqual(e.attributes, { damage: 150 });
  assert.throws(() => compileSchema([weapons({ ...newField, default: 20 }), money, currency]), /INVALID_DEFAULT/);
});

test('definitions reject keys that cannot be written to an attributes map', () => {
  for (const key of ['constructor', 'prototype', '__proto__', '<<']) {
    const reserved = field(key, 'text', { required: true });
    for (const definition of [
      category('items', [reserved]),
      doc('field', 'single', reserved),
      doc('field', 'bundle', { attributes: [reserved] }),
      doc('relation', 'edge', { attributes: [reserved] }),
      doc('type', 'part', { attributes: [reserved] }),
      category('rows', [field('parts', 'list', { items: { type: 'composite', attributes: [reserved] } })])
    ]) {
      assert.throws(() => compileSchema([definition]), /INVALID_FIELD/, definition.id + '.' + key);
    }
  }
});

test('typed composition', () => {
  const goods = category('goods', [
    field('selling_price', 'type-money'), field('purchase_price', 'type-money'),
    field('history', 'list', { items: { type: 'map', values: 'type-money' } })
  ]);
  const schema = compileSchema([goods, money, currency]);
  const e = entity('sale', 'goods', { selling_price: { amount: '1299.00', currency: 'USD' },
    history: [{ 'new.list': { amount: '12.00' } }, { old: { amount: '13.00', currency: 'GBP' } }] });
  assert.equal(schema.resolve(e,'selling_price.amount').value,'1299.00');
  assert.equal(schema.resolve(e, 'purchase_price.amount').state, 'unset');
  assert.equal(schema.resolve(e, 'purchase_price.currency').state, 'unset');
  assert.equal(schema.resolve(e, ['history', 0, 'new.list', 'currency']).value, 'USD');
  assert.equal(schema.resolve(e, 'history.1.old.amount').value, '13.00');
  assert.equal(schema.resolve(e, 'history').value[0]['new.list'].currency, 'USD');
  assert.deepEqual(schema.validate(e, catalog()), []);
  e.attributes.selling_price = { currency: 'Dollar' };
  assert.deepEqual(schema.validate(e, catalog()).map(i => i.path).sort(),
    ['selling_price.amount', 'selling_price.currency']);
  assert.equal(schema.resolve(e, 'selling_price').state, 'needs_review');
  assert.equal(schema.resolve(e, 'selling_price.currency').state, 'needs_review');
  assert.throws(() => compileSchema([doc('type', 'bad', { options: ['EUR', { key: 'EUR', name: 'Euro' }] })]),
    /ENUM/);
  const recursive = [
    doc('type', 'a', { attributes: [field('foo', 'list', { items: 'b' })] }),
    doc('type', 'b', { attributes: [field('bar', 'a')] })
  ];
  assert.throws(()=>compileSchema(recursive),/TYPE_CYCLE/);
});

test('bundles opt in, inherit, and report both paths for conflicting keys', () => {
  const sku = doc('field', 'sku-field', field('sku', 'text'));
  const bundle = doc('field', 'stock', { bundles: ['sku-field'], attributes: [field('count', 'integer')] });
  const goods = category('goods', [], { bundles: ['stock'] });
  const other = category('other');
  const schema = compileSchema([bundle, sku, goods, other]);
  assert.deepEqual(schema.fields('goods').map(f => f.key), ['sku', 'count']);
  assert.deepEqual(schema.fields('other'), []);
  assert.throws(() => compileSchema([sku, bundle, category('goods', [], { bundles: ['stock', 'sku-field'] })]),
    /FIELD_COLLISION.*goods.*stock.*sku-field.*sku.*goods.*sku-field.*sku/);
  assert.throws(() => compileSchema([bundle, { ...sku, bundles: ['stock'] }]), /BUNDLE_CYCLE/);
  assert.throws(() => compileSchema([category('a', [], { parent: 'b' }), category('b', [], { parent: 'a' })]),
    /CATEGORY_CYCLE/);
  assert.throws(() => compileSchema([goods]), /BUNDLE/);
  assert.throws(() => compileSchema([category('bad', [field('x', 'absent')])]), /TYPE/);
  assert.throws(() => compileSchema([other, doc('relation', 'other')]), /DUPLICATE_ID/);
});

test('primitive validation is strict, including dates, offsets and exact decimal bounds', () => {
  const examples = [
    ['text', 'Ω', false], ['markdown', '## Heading', []],
    ['integer', 0, 0.5, { min: 0 }], ['number', -2.1, 4, { max: 3, unit: 'm' }],
    ['boolean', false, 0], ['date', '2024-02-29', '2023-02-29'],
    ['datetime', '2024-12-30T12:00:00-05:00', '2024-12-30T12:00:00'],
    ['url', 'https://example.org', './relative'], ['decimal', '1.00', 1, { precision: 2 }],
    ['decimal', '0.01', '0.001', { precision: 2 }],
    ['decimal', '9007199254740993.99', '9007199254740994.00', { max: '9007199254740993.99' }],
    ['decimal', '-0.00002', '-0.00003', { min: '-0.000020' }],
    ['map', { first: 0 }, { first: '0' }, { values: 'integer' }],
    ['list', [0], 0, { items: 'number' }]
  ];
  for (const [type, good, bad, extra] of examples) {
    const f = field('x', type, extra);
    const schema = compileSchema([category('c', [f])]);
    assert.deepEqual(schema.validate(entity('ok', 'c', { x: good }), catalog()), [], type);
    assert.equal(schema.resolve(entity('bad', 'c', { x: bad }), 'x').state, 'needs_review', type);
    assert.throws(() => compileSchema([category('c', [{ ...f, default: bad }])]), /INVALID_DEFAULT/, type);
  }
  for (const f of [field('x', 'number', { min: 5, max: 1 }), field('x', 'decimal', { precision: -1 }),
    field('x', 'text', { required: 'true' }), field('x', 'list'), field('x', 'reference', { target: 'absent' })]) {
    assert.throws(() => compileSchema([category('bad', [f])]));
  }
});

test('containment and category ancestry are independent', () => {
  const schema = compileSchema([category('table', [field('title', 'text')], { allowedChildren: ['column'] }),
    category('column', [], { allowedChildren: [] }), category('id-column', [], { parent: 'column' })]);
  const table = entity('t', 'table', { title: 'Catalog' });
  const child = entity('c', 'id-column', {}, { parent: 't', order: 0 });
  const selfParent = { ...child, parent: 'c' };
  assert.equal(validateEntity(selfParent,schema,catalog())[0].code,'PARENT_CYCLE');
  assert.deepEqual(validateEntity(child, schema, catalog(table)), []);
  assert.equal(schema.resolve(child, 'title').state, 'unset');
  assert.equal(schema.validate(child, catalog({ ...table, parent: 'c' }))[0].code, 'PARENT_CYCLE');
  assert.equal(schema.validate(child, catalog(category('t')))[0].code, 'PARENT_TYPE');
  assert.equal(schema.validate(child, catalog())[0].code, 'PARENT_MISSING');
  const invalidChild = { ...child, category: 'table' };
  assert.equal(schema.validate(invalidChild, catalog(table))[0].code, 'CHILD_CATEGORY');
  assert.equal(schema.validate(table, catalog(invalidChild))[0].code, 'CHILD_CATEGORY');
  assert.equal(schema.validate({ ...child, category: 'absent' }, catalog())[0].code, 'UNKNOWN_CATEGORY');
});

test('unique fields share the defining branch and skip unrelated categories and the edited row', () => {
  const f = field('sku', 'text', { unique: true });
  const schema = compileSchema([shop, category('goods', [f]), category('toys', [], { parent: 'goods' }),
    category('books', [], { parent: 'goods' }), category('other', [f])]);
  const one = entity('a', 'toys', { sku: 'A' });
  const two = entity('b', 'books', { sku: 'A' });
  const other = entity('c', 'other', { sku: 'A' });
  assert.deepEqual(schema.validate(one, catalog(one, other)), []);
  assert.equal(schema.validate(one, catalog(one, two, other))[0].code, 'NOT_UNIQUE');
  assert.deepEqual(schema.validate({ ...one, attributes: { sku: 'B' } }, catalog(one, two)), []);
});

test('references resolve nested targets and never confuse an external ID with a local one', () => {
  const schema = compileSchema([shop, category('users'), category('orders', [
    field('owners', 'list', { items: { type: 'reference', target: 'users' } })
  ])]);
  const user = entity('user-1', 'users');
  const e = entity('order-1', 'orders', { owners: [ref('user-1')] });
  assert.deepEqual(schema.validate(e, catalog(user)), []);
  assert.equal(schema.resolve(e, 'owners.0').value.id, 'user-1');
  assert.equal(schema.validate(e, catalog({ ...user, category: 'orders' }))[0].path, 'owners.0');
  assert.equal(schema.validate(e, catalog())[0].code, 'TARGET_MISSING');
  e.attributes.owners = [ref('user-1', 'external')];
  assert.equal(schema.validate(e, catalog(user))[0].code, 'TARGET_MISSING');
  assert.deepEqual(schema.validate(e, { ...catalog(), getRef: () => user }), []);
  e.attributes.owners = [{ id: 'user-1' }];
  assert.equal(schema.resolve(e, 'owners').state, 'needs_review');
});

test('outgoing edges carry stable IDs, category constraints, typed fields and optional cycle rules', () => {
  const relation = doc('relation', 'fk', { source: 'column', target: 'column',
    attributes: [field('onDelete', 'enum', { required: true, options: ['restrict', 'cascade'] })] });
  const definitions = [shop, category('table'), category('column')];
  const schema = compileSchema([...definitions, relation]);
  const edge = { id: 'fk-1', type: 'fk', weight: 5, attributes: { onDelete: 'restrict' }, target: ref('col-b') };
  const a = entity('col-a', 'column', {}, { relations: [edge] });
  const b = entity('col-b', 'column', {}, { relations: [{ ...edge, id: 'fk-2', target: ref(a.id) }] });
  assert.deepEqual(schema.validate(a, catalog(a, b)), []);
  const acyclic = compileSchema([...definitions, { ...relation, acyclic: true }]);
  assert.equal(acyclic.validate(a, catalog(a, b))[0].code, 'RELATION_CYCLE');
  assert.equal(schema.validate({ ...a, category: 'table' }, catalog(b))[0].code, 'RELATION_SOURCE');
  assert.equal(schema.validate(a, catalog({ ...b, category: 'table' }))[0].code, 'TARGET_TYPE');
  for (const [change, path] of [
    [{ id: '' }, 'id'], [{ type: 'missing' }, 'type'], [{ weight: 6 }, 'weight'],
    [{ weight: 0 }, 'weight'], [{ weight: 1.5 }, 'weight'],
    [{ attributes: { onDelete: 'unknown' } }, 'attributes.onDelete'],
    [{ attributes: {} }, 'attributes.onDelete']
  ]) {
    assert.equal(schema.validate({ ...a, relations: [{ ...edge, ...change }] }, catalog(b))[0].path,
      'relations.0.' + path);
  }
  assert.equal(schema.validate({ ...a, relations: [edge, edge] }, catalog(b))[0].code, 'DUPLICATE_EDGE');
});

test('S corpus validates with unrestricted relation endpoints, containment and cycles', () => {
  const docs = [...records('S')];
  const schema = compileSchema(docs.filter(d => d.kind !== 'entity'));
  const index = catalog(...docs);
  for (const d of docs) if (d.kind === 'entity') assert.deepEqual(schema.validate(d, index), [], d.id);
});

test('validation bounds nested data even when the type spans many short documents', () => {
  const types = [];
  let value = 'end';
  for (let i = 0; i < 19; i++) {
    types.push(doc('type', 'type-' + i, {
      attributes: [field('next', i ? 'type-' + (i - 1) : 'text')]
    }));
    value = { next: value };
  }
  const schema = compileSchema([...types, category('c', [field('root', 'type-18')])]);
  const e = entity('e', 'c', { root: value });
  assert.equal(schema.validate(e, catalog())[0].code, 'DEPTH');
  assert.equal(schema.resolve(e, 'root').state, 'needs_review');
  assert.equal(schema.resolve(e, 'root', { editor: 'false' }).raw, undefined);
});

test('nested unique fields use the declaring branch and compare decimal values exactly', () => {
  const info = doc('type', 'info', { attributes: [field('serial', 'decimal', { unique: true })] });
  const schema = compileSchema([shop, info, category('a', [field('details', 'info')]),
    category('b', [], { parent: 'a' })]);
  const one = entity('one', 'a', { details: { serial: '9007199254740992.0' } });
  const two = entity('two', 'b', { details: { serial: '9007199254740992.00' } });
  const index = catalog(one);
  index.uniqueCandidates = (branch, path, value) =>
    branch === 'a' && path === 'details.serial' && value === '9007199254740992.00' ? [ref('one')] : [];
  index.usages = () => assert.fail('Indexed validation should not enumerate category members');
  assert.deepEqual(schema.validate(two, index), [{ code: 'NOT_UNIQUE', path: 'details.serial' }]);
  two.attributes.details.serial = '9007199254740993.0';
  assert.deepEqual(schema.validate(two, catalog(one)), []);
});

test('project references require the project identity and only expose a typed Ref', () => {
  const schema = compileSchema([shop, category('users', [field('home', 'reference', { target: 'project' })])]);
  const e = entity('user', 'users', { home: ref('shop') });
  assert.deepEqual(schema.validate(e, catalog(shop)), []);
  e.attributes.home = ref('user');
  assert.equal(schema.resolve(e, 'home', { catalog: catalog(e) }).state, 'needs_review');
  e.attributes.home = { ...ref('shop'), payload: 'untyped data' };
  assert.equal(schema.resolve(e, 'home').state, 'needs_review');
});

test('collisions distinguish different locations even when the field key and owner match', () => {
  const f = field('key', 'text');
  assert.throws(() => compileSchema([category('c', [f, f])]), /c.*0.*key.*c.*1.*key/);
});

test('an unknown project identity requires a scoped reference lookup', () => {
  const schema = compileSchema([category('users', [field('owner', 'reference')])]);
  const local = entity('same-id', 'users');
  const e = entity('item', 'users', { owner: ref(local.id, 'external') });
  const localOnly = catalog(local);
  assert.deepEqual(schema.validate(e, localOnly), [{ code: 'TARGET_MISSING', path: 'owner' }]);
  assert.equal(schema.resolve(e, 'owner', { catalog: localOnly }).state, 'needs_review');
  const scoped = { ...catalog(), getRef: r => r.project === 'external' && r.id === local.id ? local : undefined };
  assert.deepEqual(schema.validate(e, scoped), []);
  assert.deepEqual(schema.validate(e, { ...localOnly, projectId: 'external' }), []);
  assert.equal(schema.validate(e, { ...localOnly, projectId: 'shop' })[0].code, 'TARGET_MISSING');
});

test('typed project targets must repeat the manifest ID even without a catalog', () => {
  const home = field('home', 'reference', { target: 'project' });
  const e = entity('user', 'users', { home: ref('other') });
  assert.throws(() => compileSchema([category('users', [{ ...home, default: ref('other') }])]), /INVALID_DEFAULT/);
  const schema = compileSchema([category('users', [{ ...home, default: ref('shop') }])]);
  assert.equal(schema.resolve(e, 'home').state, 'needs_review');
  assert.deepEqual(schema.resolve(entity('ok', 'users'), 'home').value, ref('shop'));
});

test('nested uniqueness and diagnostics preserve map keys with dots and backslashes', () => {
  const info = doc('type', 'info', { attributes: [field('serial', 'text', { unique: true })] });
  const schema = compileSchema([info, category('goods', [field('codes', 'map', { values: 'info' })])]);
  const a = entity('a', 'goods', { codes: { 'new.list': { serial: 'ABC' } } });
  const b = entity('b', 'goods', { codes: { 'new.list': { serial: 'ABC' } } });
  const duplicate = [{ code: 'NOT_UNIQUE', path: 'codes.new\\.list.serial' }];
  assert.deepEqual(schema.validate(b, catalog(a)), duplicate);
  assert.deepEqual(schema.validate(b, { ...catalog(a), uniqueCandidates: (_, path) =>
    path === 'codes.new\\.list.serial' ? [ref('a')] : [] }), duplicate);
  assert.equal(schema.resolve(b, duplicate[0].path).value, 'ABC');
  b.attributes.codes = { 'key\\.name': { serial: 1 } };
  const issues = schema.validate(b, catalog(a));
  assert.deepEqual(issues, [{ code: 'NEEDS_REVIEW', path: 'codes.key\\\\\\.name.serial' }]);
  assert.equal(schema.resolve(b, issues[0].path, { editor: true }).raw, 1);
});

test('repeated named defaults share one work limit per compilation, validation and resolution', () => {
  const types = Array.from({ length: 6 }, (_, i) => doc('type', 'group-' + i, {
    attributes: Array.from({ length: 8 }, (_, k) =>
      field('x' + k, i ? 'group-' + (i - 1) : 'text', { default: i ? {} : 'ok' }))
  }));
  assert.throws(() => compileSchema(types), /VALUE_LIMIT/);
  const schema = compileSchema([...types.slice(0, 5), category('c', [field('rows', 'list', { items: 'group-4' })])]);
  const e = entity('e', 'c', { rows: [{}, {}, {}, {}, {}] });
  assert.equal(schema.validate(e, catalog())[0].code, 'VALUE_LIMIT');
  assert.equal(schema.resolve(e, 'rows').state, 'needs_review');
  assert.equal(schema.resolve(e, 'rows.0.x0.x0.x0.x0.x0').value, 'ok');
});

test('scoped external edges with matching local IDs do not imply a cycle', () => {
  const schema = compileSchema([category('users'), doc('relation', 'depends', { acyclic: true })]);
  const target = entity('same-id', 'users');
  const source = entity('same-id', 'users', {}, {
    relations: [{ id: 'out', type: 'depends', target: ref('same-id', 'external'), weight: 2 }]
  });
  assert.deepEqual(schema.validate(source, { ...catalog(source), getRef: () => target }), []);
});

test('scoped acyclic relations detect self-loops even when each lookup returns a copy', () => {
  const schema = compileSchema([category('users'), doc('relation', 'depends', { acyclic: true })]);
  const source = entity('item', 'users', {}, {
    relations: [{ id: 'out', type: 'depends', target: ref('item'), weight: 2 }]
  });
  const index = catalog(source);
  index.getRef = r => r.project === 'shop' ? structuredClone(index.get(r.id)) : undefined;
  assert.deepEqual(schema.validate(source, index), [{ code: 'RELATION_CYCLE', path: 'relations.0.target' }]);
});

test('converging paths in a scoped diamond are valid until the leaf points back to an ancestor', () => {
  const schema = compileSchema([category('users'), doc('relation', 'depends', { acyclic: true })]);
  const node = (id, ...targets) => entity(id, 'users', {}, {
    relations: targets.map(to => ({ id: id + '-' + to, type: 'depends', target: ref(to), weight: 2 }))
  });
  const source = node('source', 'root');
  const index = catalog(source, node('root', 'a', 'b'), node('a', 'leaf'), node('b', 'leaf'), node('leaf'));
  index.getRef = r => r.project === 'shop' ? structuredClone(index.get(r.id)) : undefined;
  assert.deepEqual(schema.validate(source, index), []);
  index.get('leaf').relations = node('leaf', 'root').relations;
  assert.deepEqual(schema.validate(source, index), [{ code: 'RELATION_CYCLE', path: 'relations.0.target' }]);
});

test('validation can disambiguate an entity field and an edge with identical issue codes and paths', () => {
  const rank = field('rank', 'integer');
  const goods = category('goods', [field('relations', 'list', {
    items: { type: 'composite', attributes: [field('attributes', 'composite', { attributes: [rank] })] }
  })]);
  const relation = doc('relation', 'r', { attributes: [rank] });
  const schema = compileSchema([shop, goods, relation]);
  const item = entity('item', 'goods', { relations: [{ attributes: { rank: false } }] }, {
    relations: [{ id: 'e', type: 'r', target: ref('item'), weight: 1, attributes: { rank: 'bad' } }]
  });
  const issue = { code: 'NEEDS_REVIEW', path: 'relations.0.attributes.rank' };
  assert.deepEqual(schema.validate(item, catalog(item)), [issue, issue]);
  assert.deepEqual(schema.validate(item, catalog(item), { withSource: true }), [
    { ...issue, source: 'attributes' }, { ...issue, source: 'relations' }
  ]);
});

test('only composite descriptors declare nested attributes', () => {
  for (const extra of [{}, [], [field('unused', 'integer')]]) {
    const label = field('label', 'text', { attributes: extra });
    assert.throws(() => compileSchema([category('goods', [label])]), /INVALID_FIELD/);
    assert.throws(() => compileSchema([category('goods', [field('rows', 'list', { items: label })])]), /INVALID_FIELD/);
  }
});

test('an open list accepts own words beside its options or records, a closed one does not', () => {
  const make = open => compileSchema([shop, category('materials'), category('places'), category('swords', [
    field('metal', 'reference', { target: 'materials', ...open }),
    field('grade', 'enum', { options: ['fine', { key: 'raw', name: 'Raw' }], ...open }),
    field('trims', 'list', { items: { type: 'reference', target: 'materials', ...open } })
  ])]);
  const files = catalog(entity('steel', 'materials'), entity('port', 'places'));
  const check = (schema, attributes) => schema.validate(entity('sabre', 'swords', attributes), files);
  const open = make({ open: true }), closed = make({});
  const own = { metal: 'Meteorite', grade: 'blessed', trims: [ref('steel'), 'Bone'] };
  assert.deepEqual(check(open, own), []);
  assert.deepEqual(open.resolve(entity('sabre', 'swords', own), 'metal', { catalog: files }),
    { state: 'valid', value: 'Meteorite', explicit: true, origin: 'swords' });
  assert.deepEqual(check(closed, own).map(i => i.path), ['metal', 'grade', 'trims.1']);
  assert.deepEqual(check(open, { metal: ref('steel'), grade: 'raw' }), []);
  // Own words are words. A wrong record, a number or an empty text is still a mistake.
  assert.deepEqual(check(open, { metal: ref('port') }), [{ code: 'TARGET_TYPE', path: 'metal' }]);
  assert.equal(check(open, { metal: '  ' }).length, 1);
  assert.equal(check(open, { metal: 5, grade: '' }).length, 2);
  // A shared list decides for all its fields, and a field may decide for itself.
  const shared = compileSchema([shop, doc('type', 'grades', { type: 'enum', options: ['fine'], open: true }),
    category('swords', [field('a', 'grades'), field('b', 'grades', { open: false })])]);
  assert.deepEqual(shared.validate(entity('sabre', 'swords', { a: 'odd', b: 'odd' }), files).map(i => i.path), ['b']);
  assert.throws(() => make({ open: 'yes' }), /INVALID_FIELD/);
  assert.throws(() => compileSchema([category('a', [field('n', 'integer', { open: true })])]), /INVALID_FIELD/);
});
