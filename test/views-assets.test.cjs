const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { formatDoc, pathFor, parseDoc } = require('../core/v2/document.cjs');
const { openSession, dispatch } = require('../core/session.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { inspect, resolveImage, thumbnail, thumbnails } = require('../core/assets/library.cjs');

const doc = (kind, id, data) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const put = d => ({ op: 'put', doc: d });
const data = bytes => Buffer.from(bytes).toString('base64');
const svg = inner => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${inner}</svg>`;
const docker = Buffer.from(svg('<title>Docker</title><path fill="#2496ed" d="M2 8h20v10H2z"/>'));

function chunk(type, body) {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length);
  out.write(type, 4);
  body.copy(out, 8);
  out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + body.length)) >>> 0, 8 + body.length);
  return out;
}
function png(width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);
  const rows = width <= 4096 ? Buffer.alloc((width * 4 + 1) * height, 255) : Buffer.alloc(1);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
function webp(size, seed = 0) {
  const out = Buffer.alloc(size, seed);
  out.write('RIFF');
  out.writeUInt32LE(size - 8, 4);
  out.write('WEBPVP8X', 8);
  out.writeUInt32LE(10, 16);
  out.writeUIntLE(63, 24, 3);
  out.writeUIntLE(63, 27, 3);
  return out;
}

function fixture(t, docs = []) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-assets-'));
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(base, 'state');
  const root = path.join(base, 'shop');
  const scope = { principal: 'human', roots: { shop: root }, operations: ['read', 'preview', 'commit'], epoch: 1,
    allowedCategories: '*', allowedFields: '*', audiences: '*' };
  function write(d) {
    const file = path.join(root, pathFor(d));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatDoc(d));
  }
  for (const d of [doc('project', 'shop', {}), doc('category', 'items', {}),
    doc('category', 'services', { parent: 'items' }), ...docs]) write(d);
  const opened = [];
  t.after(async () => {
    await Promise.all(opened.map(s => s.close()));
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  async function open() {
    const session = await openSession(root, scope);
    opened.push(session);
    await session.ready();
    return session;
  }
  async function save(session, ...ops) {
    const diff = await session.preview(ops, await session.ready());
    assert.deepEqual(diff.blocking, []);
    await session.commit(diff.reviewId);
  }
  const upload = (session, bytes, name, extra) =>
    dispatch(session, 'asset', { action: 'import', collection: 'tech', name, data: data(bytes), ...extra });
  const manifest = () => parseDoc('assets/tech/collection.md', fs.readFileSync(path.join(root, 'assets/tech/collection.md')));
  const files = () => fs.readdirSync(path.join(root, 'assets/tech')).filter(f => f !== 'collection.md');
  return { base, root, scope, write, open, save, upload, manifest, files };
}

test('one picker for a service and a character', async t => {
  const service = doc('entity', 'api', { category: 'services' });
  const hero = doc('entity', 'hero', { category: 'items' });
  const f = fixture(t, [service, hero]);
  const session = await f.open();
  const icon = await f.upload(session, docker, 'docker.svg', { collectionName: 'Technologies', tags: ['container'] });
  const portrait = await f.upload(session, png(64, 32), 'ada.png');
  const again = await f.upload(session, png(64, 32), 'ada-copy.png');
  assert.deepEqual([again.asset, again.deduplicated], [portrait.asset, true]);
  assert.equal(f.files().length, 2);
  assert.equal(f.manifest().name, 'Technologies');
  assert.deepEqual(f.manifest().items.map(i => [i.name, i.type, i.width, i.height]),
    [['docker', 'svg', 24, 24], ['ada', 'png', 64, 32]]);

  const listed = await session.query({ type: 'assets', tag: 'container' });
  assert.deepEqual(listed.items.map(i => i.asset), [icon.asset]);
  assert.deepEqual(listed.collections, [{ id: 'tech', name: 'Technologies', count: 2 }]);
  assert.equal((await session.query({ type: 'assets', text: 'AD' })).items[0].name, 'ada');

  // Both entities and a placement reuse the stored copy.
  await f.save(session, put(doc('category', 'items', { asset: icon.asset })),
    put({ ...hero, asset: portrait.asset }),
    put(doc('sheet', 'map', { placements: [{ id: 'p', ref: { project: 'shop', id: 'api' }, asset: portrait.asset }] })));
  const images = () => session.query({ type: 'images', ids: ['api', 'hero'], sheet: 'map' });
  let shown = await images();
  assert.deepEqual(shown.items.map(i => [i.source, i.asset?.id]),
    [['category', icon.asset.id], ['entity', portrait.asset.id]]);
  assert.equal(shown.items[0].category, 'items');
  assert.deepEqual([shown.placements[0].source, shown.placements[0].asset], ['placement', portrait.asset]);
  await f.save(session, put(hero));
  shown = await images();
  assert.equal(shown.items[1].source, 'category');
  assert.equal(resolveImage({}, {}, []).source, 'glyph');

  // A referenced image cannot be removed by the command or by a raw patch.
  const usages = await session.query({ type: 'assetUsages', asset: portrait.asset });
  assert.deepEqual(usages.items.map(i => [i.ref.id, i.kind, i.placement]), [['map', 'sheet', 'p']]);
  const refused = await dispatch(session, 'asset', { action: 'delete', ...portrait.asset });
  assert.equal(refused.deleted, false);
  assert.deepEqual(refused.blocking.map(i => [i.code, i.ref.id]), [['ASSET_REFERENCED', 'map']]);
  const base = await session.ready();
  const manual = await session.preview([{ op: 'remove', id: 'tech' }], base);
  assert.equal(manual.blocking.every(i => i.code === 'ASSET_REFERENCED'), true);
  assert.equal(manual.counts.blocking, 2);
  const swapped = await session.preview([put({ ...f.manifest(), items: [] }), { op: 'remove', id: 'map' },
    put(doc('category', 'items'))], base);
  assert.deepEqual(swapped.blocking, []);
  assert.equal(f.files().length, 2);

  await f.save(session, { op: 'remove', id: 'map' });
  assert.equal((await dispatch(session, 'asset', { action: 'delete', ...portrait.asset })).deleted, true);
  assert.equal(f.files().length, 1);
  assert.equal(f.manifest().items.length, 1);
});

test('missing files fall back, can be repaired and can be replaced', async t => {
  const f = fixture(t);
  const session = await f.open();
  const { asset } = await f.upload(session, png(300, 100), 'hero.png');
  const get = async () => {
    await session.verify();
    return session.query({ type: 'thumbnail', asset, size: 64 });
  };
  const first = await get();
  assert.equal(first.state, 'ready');
  const rendered = inspect(Buffer.from(first.data, 'base64'));
  assert.equal(rendered.type, 'png');
  assert.ok(rendered.width <= 64 && rendered.height <= 64, 'needs @resvg/resvg-wasm on NODE_PATH');

  const [file] = f.files();
  fs.unlinkSync(path.join(f.root, 'assets/tech', file));
  assert.equal((await get()).state, 'missing');
  assert.equal((await session.query({ type: 'thumbnail', asset: { ...asset, id: 'gone' }, size: 64 })).state, 'missing');
  await f.upload(session, png(300, 100), 'hero.png');
  assert.equal((await get()).state, 'ready');

  fs.writeFileSync(path.join(f.root, 'assets/tech', file), svg('<script>1</script>'));
  assert.equal((await get()).state, 'invalid');

  await f.upload(session, docker, 'whale.svg', { assetId: asset.id });
  assert.equal(f.manifest().items[0].type, 'svg');
  assert.equal(f.files().length, 1);
  assert.equal((await get()).state, 'ready');
  await assert.rejects(f.upload(session, docker, 'x.svg', { assetId: 'gone' }), { code: 'NOT_FOUND' });
});

test('hostile, oversize and disguised images are refused and write nothing', async t => {
  const f = fixture(t);
  const session = await f.open();
  const bad = [
    ['ASSET_INVALID', svg('<script>alert(1)</script>'), 'a.svg'],
    ['ASSET_INVALID', svg('<rect onload="alert(1)"/>'), 'b.svg'],
    ['ASSET_INVALID', svg('<image href="https://example.com/x.png"/>'), 'c.svg'],
    ['ASSET_INVALID', svg('<use href="&#104;ttp://example.com/a.svg#x"/>'), 'd.svg'],
    ['ASSET_INVALID', svg('<foreignObject><p>x</p></foreignObject>'), 'e.svg'],
    ['ASSET_INVALID', svg('<style>@import "x.css";</style>'), 'f.svg'],
    ['ASSET_INVALID', svg('<rect style="fill:url(//example.com/x)"/>'), 'g.svg'],
    ['ASSET_INVALID', '<!DOCTYPE svg [<!ENTITY x "y">]>' + svg('&x;'), 'h.svg'],
    ['ASSET_INVALID', svg('<g id="a"><use href="#b"/></g><g id="b"><rect/></g><use href="#a"/>'), 'i.svg'],
    ['ASSET_INVALID', svg('<g>'), 'j.svg'],
    ['ASSET_INVALID', svg('<x:script xmlns:x="http://www.w3.org/2000/svg">1</x:script>'), 'k.svg'],
    ['ASSET_TOO_LARGE', png(4097, 1), 'wide.png'],
    ['ASSET_TOO_LARGE', webp(8 * 1024 * 1024 + 2), 'big.webp'],
    ['ASSET_TYPE', docker, 'icon.png'],
    ['ASSET_TYPE', Buffer.from('MZ\0\0binary'), 'tool.png'],
    ['ASSET_INVALID', png(8, 8).subarray(0, 20), 'cut.png']
  ];
  for (const [code, bytes, name] of bad) {
    await assert.rejects(f.upload(session, bytes, name), { code }, name);
  }
  assert.equal(fs.existsSync(path.join(f.root, 'assets')), false);
  assert.equal(inspect(docker).type, 'svg');
  assert.equal(inspect(Buffer.from('<?xml version="1.0"?>\n<!-- ok -->\n' +
    svg('<defs><linearGradient id="g"><stop offset="0"/></linearGradient></defs><rect fill="url(#g)"/>'))).type, 'svg');
  await assert.rejects(dispatch(session, 'asset', { action: 'import', collection: '../x', name: 'a', data: 'AA==' }),
    { code: 'INVALID_QUERY' });
  await assert.rejects(dispatch(session, 'asset', { action: 'import', collection: 'tech', name: 'a', path: '/etc/hosts' }),
    { code: 'ACCESS_DENIED' });
  f.scope.operations = ['read'];
  f.scope.epoch++;
  await assert.rejects(f.upload(session, docker, 'a.svg'), { code: 'ACCESS_DENIED' });
});

test('a collection item cannot escape its folder', async t => {
  assert.throws(() => formatDoc(doc('collection', 'tech', { items: [{ id: 'a', path: '../../secret.png' }] })),
    { code: 'INVALID_ASSET' });
  const f = fixture(t, [doc('collection', 'tech', { items: [{ id: 'a', path: 'a.png' }] })]);
  const cacheDir = path.join(f.base, 'index');
  assert.ok((await buildIndex(f.root, cacheDir)).complete);
  const index = openIndex(cacheDir);
  t.after(() => index.close());
  fs.writeFileSync(path.join(f.base, 'secret.png'), png(1, 1));
  fs.symlinkSync(path.join(f.base, 'secret.png'), path.join(f.root, 'assets/tech/a.png'));
  const result = await thumbnail(index, f.scope, { asset: { collection: 'tech', id: 'a' }, size: 32 });
  assert.equal(result.state, 'missing');
});

test('the thumbnail cache stays within 16 MiB', async t => {
  const items = Array.from({ length: 4 }, (_, i) => ({ id: 'w' + i, path: 'w' + i + '.webp' }));
  const f = fixture(t, [doc('collection', 'tech', { items })]);
  for (const [i, item] of items.entries()) {
    fs.writeFileSync(path.join(f.root, 'assets/tech', item.path), webp(5 * 1024 * 1024, i));
  }
  const cacheDir = path.join(f.base, 'index');
  assert.ok((await buildIndex(f.root, cacheDir)).complete);
  const index = openIndex(cacheDir);
  t.after(() => index.close());
  thumbnails.invalidate();
  for (const item of items) {
    const result = await thumbnail(index, f.scope, { asset: { collection: 'tech', id: item.id }, size: 256 });
    assert.equal(result.state, 'ready');
    assert.ok(thumbnails.bytes <= 16 * 1024 * 1024);
  }
  assert.ok(thumbnails.bytes > 5 * 1024 * 1024);
});

test('the browser transport uploads and views one image', async t => {
  const f = fixture(t);
  const { preview } = require('../core/preview.cjs');
  const app = await preview(f.root, 0, f.scope);
  t.after(() => app.close());
  const { origin, hash } = new URL(app.url);
  const post = async (route, body) => (await fetch(origin + '/api/v2/' + route, { method: 'POST', body: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + hash.slice(1), Origin: origin, 'Content-Type': 'application/json' } })).json();
  for (let i = 0; i < 200 && !(await post('query', { type: 'manifest' })).complete; i++) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  const large = png(1200, 1200);
  const { asset } = await post('asset', { action: 'import', collection: 'tech', name: 'large.png', data: data(large) });
  assert.equal((await post('query', { type: 'thumbnail', asset, size: 128 })).state, 'ready');
});

test('a character keeps art and a script in fields of their own', async t => {
  const f = fixture(t, [doc('category', 'people', { attributes: [{ key: 'art', name: 'Art', type: 'image' },
    { key: 'script', name: 'Script', type: 'file' }, { key: 'sketches', name: 'Sketches', type: 'list', items: 'image' }] }),
    doc('entity', 'mara', { category: 'people' })]);
  const s = await f.open();
  const art = await s.asset({ action: 'import', collection: 'pictures', name: 'Mara.png', data: data(png(20, 30)) });
  const script = await s.asset({ action: 'import', collection: 'papers', as: 'file', name: 'Scene one.MD', data: data('# Scene one') });
  const base = (await s.query({ type: 'get', ref: { project: 'shop', id: 'mara' } })).revision;
  const attributes = { art: art.asset, script: script.asset, sketches: [art.asset] };
  const review = await s.preview([put(doc('entity', 'mara', { category: 'people', attributes }))], base);
  assert.equal(review.counts.blocking, 0, JSON.stringify(review.blocking));
  await s.commit(review.reviewId);

  // The picker for pictures never offers papers, and the other way round.
  const names = async query => (await s.query({ type: 'assets', ...query })).items.map(item => item.name);
  assert.deepEqual(await names({}), ['Mara']);
  assert.deepEqual(await names({ kind: 'file' }), ['Scene one']);
  const { items } = await s.query({ type: 'assetInfo', assets: [art.asset, script.asset, { collection: 'papers', id: 'gone' }] });
  assert.deepEqual(items.map(({ name, extension, width, bytes, missing }) => ({ name, extension, width, bytes, missing })), [
    { name: 'Mara', extension: 'png', width: 20, bytes: png(20, 30).length, missing: undefined },
    { name: 'Scene one', extension: 'md', width: undefined, bytes: 11, missing: undefined },
    { name: undefined, extension: undefined, width: undefined, bytes: undefined, missing: true }]);
  // The original comes back byte for byte and never as something a browser runs.
  const file = await s.query({ type: 'assetFile', asset: script.asset });
  assert.deepEqual([file.state, file.name, file.type, Buffer.from(file.data, 'base64').toString()],
    ['ready', 'Scene one.md', 'application/octet-stream', '# Scene one']);

  // What a field shows cannot be deleted from under it, also inside a list.
  for (const target of [art.asset, script.asset]) {
    const result = await s.asset({ action: 'delete', collection: target.collection, id: target.id });
    assert.equal(result.deleted, false);
    assert.equal(result.blocking[0].code, 'ASSET_REFERENCED');
  }
  assert.equal((await s.query({ type: 'assetUsages', asset: art.asset })).total, 2);
});

test('a file field takes only a named file, and a file name stays inside its folder', async t => {
  const f = fixture(t, [doc('category', 'people', { attributes: [{ key: 'art', name: 'Art', type: 'image' }] })]);
  const s = await f.open();
  const { revision } = await s.query({ type: 'page' });
  for (const art of ['mara.png', { collection: 'pictures' }, { collection: 'pictures', id: '../x' }, { collection: 'a', id: 'b', url: 'http://x' }, []]) {
    const review = await s.preview([put(doc('entity', 'mara', { category: 'people', attributes: { art } }))], revision);
    assert.equal(review.counts.blocking, 1, JSON.stringify(art));
  }
  const send = (name, body, as = 'file') => s.asset({ action: 'import', collection: 'papers', as, name, data: data(body) });
  await assert.rejects(send('empty.txt', ''), /ASSET_INVALID/);
  await assert.rejects(send('big.bin', Buffer.alloc(8 * 1024 * 1024 + 1)), /ASSET_TOO_LARGE|INVALID/);
  await assert.rejects(send('page.html', '<html>', 'image'), /ASSET_/);
  await send('../../evil.sh', 'echo');
  await send('no ending', 'text');
  assert.deepEqual(fs.readdirSync(path.join(f.root, 'assets/papers')).map(name => name.split('.').pop()).sort(), ['bin', 'md', 'sh']);
  assert.equal(fs.existsSync(path.join(f.root, '../evil.sh')), false);
});

test('files keep the name they were added with, even when their bytes repeat', async t => {
  const f = fixture(t, [doc('entity', 'api', { category: 'services' })]);
  const session = await f.open();
  const add = (name, bytes = Buffer.from('same words')) => f.upload(session, bytes, name, { as: 'file' });
  const first = await add('Contract A.pdf'), second = await add('Contract B.pdf'), again = await add('Contract B.pdf');
  assert.notEqual(second.asset.id, first.asset.id);
  assert.deepEqual([again.asset, again.deduplicated], [second.asset, true]);
  const notes = await add('Notes.md', Buffer.from('# Notes'));
  const names = [];
  for (const { asset } of [first, second, notes]) names.push((await session.query({ type: 'assetFile', asset })).name);
  assert.deepEqual(names, ['Contract A.pdf', 'Contract B.pdf', 'Notes.md']);
});
