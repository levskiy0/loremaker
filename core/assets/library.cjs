// Local image collections. A collection is one Markdown manifest beside its
// files. Bytes are checked on the way in and again before every rendering.
const fs = require('node:fs');
const path = require('node:path');
const { bases } = require('../v2/drawing.cjs');
const { createHash, randomUUID } = require('node:crypto');
const { isUtf8 } = require('node:buffer');
const { setTimeout: delay } = require('node:timers/promises');
const { z } = require('zod');
const { parseDoc, pathFor } = require('../v2/document.cjs');
const { isId } = require('../v2/value.cjs');
const { read } = require('../v2/recovery.cjs');
const { readScope, continuation, fail } = require('../query/access.cjs');
const { cache } = require('../query/cache.cjs');

const maxBytes = 8 * 1024 * 1024, maxSide = 4096;
const thumbnails = cache(16 * 1024 * 1024);
const extensions = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', svg: 'svg' };
const mime = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const invalid = () => fail('ASSET_INVALID');

// An allow list, not a repair pass: anything unfamiliar is refused.
const elements = new Set(('svg g defs symbol use path rect circle ellipse line polyline polygon text tspan textPath ' +
  'title desc metadata linearGradient radialGradient stop clipPath mask pattern marker style switch filter ' +
  'feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap ' +
  'feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feMerge feMergeNode ' +
  'feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence').split(' '));
const editorElement = /^(?:sodipodi|inkscape|rdf|cc|dc):[\w.-]+$/;
const token = /<!--[\s\S]*?-->|<\/([A-Za-z][\w.:-]*)\s*>|<([A-Za-z][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|[^<]+/y;
const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text) {
  return text.replace(/&([^;&]{0,10};)?/g, (all, body) => {
    const key = body?.slice(0, -1);
    if (Object.hasOwn(named, key)) return named[key];
    const code = /^#(?:x[0-9a-fA-F]+|\d+)$/.test(key) &&
      Number(key[1] === 'x' ? '0' + key.slice(1) : key.slice(1));
    if (!code || code > 0x10ffff) invalid();
    return String.fromCodePoint(code);
  });
}

function checkStyle(value) {
  const css = value.replace(/\/\*[\s\S]*?\*\//g, '').toLowerCase();
  if (/\\|@import|javascript:|expression\s*\(|image-set|(?:^|[^\w-])src\s*\(/.test(css) ||
      /url\s*\(\s*(?!["']?\s*#)/.test(css)) invalid();
}

function length(value) {
  const match = /^\s*(\d*\.?\d+(?:e\d+)?)\s*(?:px)?\s*$/i.exec(value ?? '');
  return match ? Number(match[1]) : undefined;
}

function inspectSvg(bytes) {
  if (!isUtf8(bytes)) invalid();
  const source = bytes.toString('utf8').replace(/^\uFEFF/, '').replace(/^<\?xml\s[^<>]*\?>/, '');
  const stack = [], referenced = [], expanding = new Set();
  let root, count = 0;
  token.lastIndex = 0;
  while (token.lastIndex < source.length) {
    const match = token.exec(source);
    if (!match) invalid();
    const [all, closing, name, attributes, empty] = match;
    if (all.startsWith('<!--')) continue;
    if (closing) {
      if (stack.pop()?.name !== closing) invalid();
      continue;
    }
    if (!name) {
      const text = decode(all);
      if (!stack.length && text.trim()) invalid();
      if (stack.at(-1)?.name === 'style') checkStyle(text);
      continue;
    }
    if (++count > 20000 || stack.length >= 64 || (!elements.has(name) && !editorElement.test(name)) ||
        (!stack.length && (root || name !== 'svg'))) invalid();
    const values = new Map();
    for (const [, key, double, single] of attributes.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const value = decode(double ?? single);
      const lower = key.toLowerCase();
      if (values.has(key) || lower.startsWith('on') || lower === 'xml:base') invalid();
      values.set(key, value);
      if (lower.startsWith('xmlns')) {
        // A prefixed SVG or HTML namespace would rename an active element.
        if (lower !== 'xmlns' && /\/(?:2000\/svg|1999\/xhtml)/.test(value)) invalid();
        continue;
      }
      if (lower === 'href' || lower.endsWith(':href')) {
        if (!value.startsWith('#')) invalid();
        if (name === 'use') referenced.push(value.slice(1));
      }
      checkStyle(value);
    }
    const node = { name, id: values.get('id') };
    root ??= values;
    if (name === 'use') for (const item of [...stack, node]) if (item.id) expanding.add(item.id);
    if (!empty) stack.push(node);
  }
  // Nested <use> expands exponentially. Allow one level of reuse.
  if (!root || stack.length || referenced.some(id => expanding.has(id))) invalid();
  const box = root.get('viewBox')?.trim().split(/[\s,]+/).map(Number);
  return { type: 'svg', width: length(root.get('width')) ?? box?.[2], height: length(root.get('height')) ?? box?.[3] };
}

function inspectPng(bytes) {
  let at = 8, size;
  while (at + 12 <= bytes.length) {
    const end = at + 12 + bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (end > bytes.length) invalid();
    if (at === 8) {
      if (type !== 'IHDR' || end !== 33) invalid();
      size = { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    }
    if (type === 'IEND') return { type: 'png', ...size };
    at = end;
  }
  invalid();
}

function inspectJpeg(bytes) {
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
    const marker = bytes[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (bytes.lastIndexOf(Buffer.from([0xff, 0xd9])) < at) invalid();
      return { type: 'jpeg', height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    }
    if (marker === 0xda) break;
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  invalid();
}

function inspectWebp(bytes) {
  if (bytes.length < 30 || bytes.readUInt32LE(4) + 8 > bytes.length) invalid();
  const chunk = bytes.toString('latin1', 12, 16);
  if (chunk === 'VP8X') return { type: 'webp', width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  if (chunk === 'VP8L' && bytes[20] === 0x2f) {
    const bits = bytes.readUInt32LE(21);
    return { type: 'webp', width: (bits & 0x3fff) + 1, height: (bits >>> 14 & 0x3fff) + 1 };
  }
  if (chunk === 'VP8 ') return { type: 'webp', width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  invalid();
}

// The bytes decide the type. A supplied file name may only agree with them.
function inspect(bytes, name) {
  if (bytes.length > maxBytes) fail('ASSET_TOO_LARGE');
  const start = bytes.toString('latin1', 0, 12);
  const parse = start.startsWith('\x89PNG\r\n\x1a\n') ? inspectPng
    : start.startsWith('\xff\xd8\xff') ? inspectJpeg
    : start.startsWith('RIFF') && start.endsWith('WEBP') ? inspectWebp
    : /^(?:\xef\xbb\xbf)?\s*</.test(start) ? inspectSvg : fail('ASSET_TYPE');
  const info = parse(bytes);
  const extension = /\.([^./\\]*)$/.exec(name ?? '')?.[1].toLowerCase();
  if (extension !== undefined && extensions[extension] !== info.type) fail('ASSET_TYPE');
  if (!(info.width > 0 && info.height > 0)) invalid();
  if (info.width > maxSide || info.height > maxSide) fail('ASSET_TOO_LARGE');
  return info;
}

// Any other file is kept as it is and never opened by the project. Its ending
// only names it, and one that the index would read becomes a longer word.
function inspectFile(bytes, name) {
  if (bytes.length > maxBytes) fail('ASSET_TOO_LARGE');
  if (!bytes.length) invalid();
  const extension = /\.([a-z0-9]{1,12})$/i.exec(name)?.[1].toLowerCase() ?? 'bin';
  return { type: 'file', extension: extension === 'md' ? 'markdown' : extension };
}

// Never follow a link out of the collection folder.
function assetFile(root, collection, name) {
  const file = path.join(root, 'assets', collection, name);
  try {
    const info = fs.lstatSync(file);
    if (!info.isFile() || fs.realpathSync.native(file) !== file) return;
    return { file, info };
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
  }
}

function load({ file, info }) {
  if (info.size > maxBytes) return;
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try { return fs.readFileSync(fd); }
  finally { fs.closeSync(fd); }
}

let rasterizer;
// Loaded on first use. Without the module, browsers still show raster originals.
function loadRasterizer() {
  return rasterizer ??= (async () => {
    const resvg = require('@resvg/resvg-wasm');
    await resvg.initWasm(fs.readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
    return resvg.Resvg;
  })().catch(() => null);
}

async function render(bytes, info, size) {
  // resvg cannot decode WebP. The browser can, within the same cache bound.
  const Resvg = info.type !== 'webp' && await loadRasterizer();
  if (!Resvg) return info.type === 'svg' ? null : { type: mime[info.type], data: bytes.toString('base64') };
  const scale = size / Math.max(info.width, info.height);
  const fit = info.type === 'svg' ? scale : Math.min(1, scale);
  const width = Math.max(1, Math.round(info.width * fit)), height = Math.max(1, Math.round(info.height * fit));
  const source = info.type === 'svg' ? bytes.toString('utf8')
    : `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<image width="${width}" height="${height}" href="data:${mime[info.type]};base64,${bytes.toString('base64')}"/></svg>`;
  let engine, image;
  try {
    engine = new Resvg(source, info.type === 'svg'
      ? { fitTo: { mode: info.width >= info.height ? 'width' : 'height', value: size } } : {});
    image = engine.render();
    return { type: 'image/png', data: Buffer.from(image.asPng()).toString('base64') };
  } catch { return null; }
  finally {
    image?.free();
    engine?.free();
  }
}

// Values of image and file fields, however deep a list or a group holds them.
function* attributeAssets(value, depth = 0) {
  if (value === null || typeof value !== 'object' || depth > 16) return;
  if (typeof value.collection === 'string' && typeof value.id === 'string') yield { collection: value.collection, id: value.id };
  for (const item of Object.values(value)) yield* attributeAssets(item, depth + 1);
}

// Asset refs on published documents: entity and category images, placement overrides.
function* assetRefs(doc) {
  if (doc.kind === 'entity' || doc.kind === 'category') yield* attributeAssets(doc.attributes);
  if ((doc.kind === 'entity' || doc.kind === 'category') && doc.asset) yield doc.asset;
  if (doc.kind === 'sheet') {
    for (const item of doc.placements ?? []) if (item.asset) yield item.asset;
    yield* bases(doc.drawing);
  }
}

// Patch validation. The final document set must not point at a removed image.
function checkAssetRemovals({ catalog, docs, ref }, result) {
  for (const [id, doc] of docs) {
    const old = catalog.get(id);
    if (old?.kind !== 'collection') continue;
    const kept = new Set((doc?.items ?? []).map(item => item.id));
    const removed = new Set((old.items ?? []).map(item => item.id).filter(item => !kept.has(item)));
    if (!removed.size) continue;
    const block = (source, asset) => result.block({
      code: 'ASSET_REFERENCED', ref: ref(source.id), file: pathFor(source), path: id + '/' + asset
    });
    for (const use of catalog.assetUsages?.(id) ?? []) {
      if (!docs.has(use.id) && removed.has(use.asset)) block(catalog.get(use.id), use.asset);
    }
    for (const other of docs.values()) {
      if (!other) continue;
      for (const asset of assetRefs(other)) {
        if (asset.collection === id && removed.has(asset.id)) block(other, asset.id);
      }
    }
  }
}

// Placement override, entity, nearest category with an image, generic glyph.
function resolveImage(placement, entity, ancestry) {
  if (placement?.asset) return { asset: placement.asset, source: 'placement' };
  if (entity?.asset) return { asset: entity.asset, source: 'entity' };
  const category = ancestry.find(item => item.asset);
  return category ? { asset: category.asset, source: 'category', category: category.id } : { source: 'glyph' };
}

const id = z.string().refine(isId);
const asset = z.strictObject({ collection: id, id });
const cursor = z.string().max(128).nullable().optional();
const limit = z.int().min(1).max(100).optional();
const assetFields = {
  assets: { collection: id.optional(), text: z.string().max(256).optional(), tag: z.string().max(64).optional(), kind: z.enum(['image', 'file']).optional(), limit, cursor },
  assetInfo: { assets: z.array(asset).min(1).max(100) },
  assetFile: { asset },
  assetUsages: { asset, limit, cursor },
  images: { ids: z.array(id).max(100), sheet: id.optional(), project: id.optional() },
  thumbnail: { asset, size: z.union([z.literal(32), z.literal(64), z.literal(128), z.literal(256)]), project: id.optional() }
};
const changes = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('import'), collection: id, collectionName: z.string().min(1).max(256).optional(),
    name: z.string().min(1).max(255), data: z.base64().max(Math.ceil(maxBytes / 3) * 4 + 8),
    as: z.enum(['image', 'file']).optional(),
    tags: z.array(z.string().min(1).max(64)).max(20).optional(), assetId: id.optional()
  }),
  z.strictObject({ action: z.literal('delete'), collection: id, id })
]);

// Image refs live in full headers, so only an unrestricted reader sees them.
function unrestricted(index, scope, fn, handle) {
  return readScope(index, scope, context => {
    if (context.grant.restricted || !context.grant.allFields) fail('ACCESS_DENIED');
    return fn(context);
  }, handle);
}

const collection = (index, key) => {
  const doc = index.header(key);
  return doc?.kind === 'collection' ? doc : undefined;
};

// What a page may show about a file without opening it.
function describe(key, { id: item, name, tags = [], type, width, height, bytes, path: file }) {
  const extension = file.split('.').pop();
  // Notes are stored under a longer ending and given back under their own.
  return { asset: { collection: key, id: item }, name: name ?? item, tags,
    ...(type && { type, width, height, bytes }), extension: type === 'file' && extension === 'markdown' ? 'md' : extension };
}

function assetInfo(index, scope, { assets: wanted }) {
  return unrestricted(index, scope, context => ({
    revision: context.revision,
    items: wanted.map(target => {
      const item = context.document(target.collection) &&
        collection(index, target.collection)?.items?.find(item => item.id === target.id);
      return item ? describe(target.collection, item) : { asset: target, missing: true };
    })
  }));
}

// The original, for a viewer or a copy on the person's disk.
function assetFileOf(index, scope, { asset: target }) {
  return unrestricted(index, scope, context => {
    const { revision } = context;
    const item = context.document(target.collection) &&
      collection(index, target.collection)?.items?.find(item => item.id === target.id);
    const source = item && assetFile(index.root, target.collection, item.path);
    const bytes = source && load(source);
    if (!bytes) return { revision, state: 'missing' };
    const { name, type, extension } = describe(target.collection, item);
    return { revision, state: 'ready', name: name + '.' + extension,
      type: type === 'svg' ? 'image/svg+xml' : mime[type] ?? 'application/octet-stream', data: bytes.toString('base64') };
  });
}

function assets(index, scope, { cursor: handle, limit: size = 50, ...query }) {
  return unrestricted(index, scope, context => {
    const { db, project, revision } = context;
    const resume = continuation(context, ['assets', query, size], handle);
    const needle = (query.text ?? '').trim().toLowerCase();
    const collections = db.prepare(`SELECT id,name,json_array_length(header,'$.items') AS count FROM documents
      WHERE project=? AND kind='collection' ORDER BY id LIMIT 100`).all(project)
      .map(row => ({ id: row.id, name: row.name, count: row.count ?? 0 }));
    const items = [];
    let at = resume.state?.at ?? 0, position = 0, next = null;
    outer: for (const { id: key } of collections) {
      if (query.collection && key !== query.collection) continue;
      for (const item of collection(index, key).items ?? []) {
        if (position++ < at) continue;
        if ((item.type === 'file') !== (query.kind === 'file')) continue;
        const tags = item.tags ?? [];
        if ((query.tag && !tags.includes(query.tag)) ||
            (needle && ![item.name ?? item.id, ...tags].some(text => text.toLowerCase().includes(needle)))) continue;
        if (items.length === size) { next = resume.next({ at: position - 1 }); break outer; }
        items.push(describe(key, item));
      }
    }
    return { items, collections, next, complete: !next, total: null, revision };
  }, handle);
}

function assetUsages(index, scope, { asset: target, cursor: handle, limit: size = 50 }) {
  return unrestricted(index, scope, context => {
    const { project, revision } = context;
    const resume = continuation(context, ['assetUsages', target, size], handle);
    const offset = resume.state?.offset ?? 0;
    const items = [];
    let total = 0;
    for (const use of index.assetUsages(target.collection)) {
      if (use.asset !== target.id || total++ < offset || items.length === size) continue;
      const { kind, name } = index.header(use.id);
      items.push({ ref: { project, id: use.id }, kind, name: name ?? use.id,
        ...(use.placement && { placement: use.placement }) });
    }
    const next = offset + items.length < total ? resume.next({ offset: offset + items.length }) : null;
    return { items, next, complete: !next, total, revision };
  }, handle);
}

function images(index, scope, { ids, sheet }) {
  return unrestricted(index, scope, context => {
    const { project, revision } = context;
    function ancestry(entity) {
      const chain = [];
      for (let key = entity.category; key;) {
        const category = index.header(key);
        if (!category) break;
        chain.push(category);
        key = category.parent;
      }
      return chain;
    }
    const entity = key => {
      const doc = context.document(key) && index.header(key);
      if (doc?.kind === 'entity') return doc;
    };
    const resolve = (key, placement) => {
      const doc = entity(key);
      return doc && resolveImage(placement, doc, ancestry(doc));
    };
    const result = { revision, items: [] };
    for (const key of ids) {
      const found = resolve(key);
      if (found) result.items.push({ ref: { project, id: key }, ...found });
    }
    if (sheet !== undefined) {
      const doc = context.document(sheet) && index.header(sheet);
      if (doc?.kind !== 'sheet') fail('NOT_FOUND');
      // A placement of another project keeps its override. Its owner resolves the rest.
      result.placements = (doc.placements ?? []).flatMap(item => {
        const found = item.ref.project === project ? resolve(item.ref.id, item)
          : item.asset && resolveImage(item, null, []);
        return found ? [{ placement: item.id, ref: item.ref, ...found }] : [];
      });
    }
    return result;
  });
}

async function thumbnail(index, scope, { asset: target, size }) {
  const found = unrestricted(index, scope, context => ({
    revision: context.revision, root: index.root,
    item: context.document(target.collection) &&
      collection(index, target.collection)?.items?.find(item => item.id === target.id)
  }));
  const { revision, root, item } = found;
  const source = item && assetFile(root, target.collection, item.path);
  if (!source) return { revision, state: 'missing' };
  const { dev, ino, ctimeMs, size: bytes } = source.info;
  const key = [source.file, dev, ino, ctimeMs, bytes, size].join(':');
  let image = thumbnails.get(key);
  if (!image) {
    try {
      const data = load(source);
      image = data && await render(data, inspect(data, item.path), size);
    } catch (error) {
      if (!error.code?.startsWith('ASSET_')) throw error;
    }
    if (!image) return { revision, state: 'invalid' };
    thumbnails.put(key, image);
  }
  return { revision, state: 'ready', ...image };
}

const assetReads = { assets, assetInfo, assetFile: assetFileOf, assetUsages, images, thumbnail };

// Read-only queries about another attached project go to its own session.
async function assetQuery({ project: target, ...query }, { project, primary, registry, signal }) {
  if (target === undefined || target === project) return primary(query);
  const { revision, stale, ...result } = await registry.visit(target,
    session => session.query({ ...query, fresh: true }, signal), signal);
  return { ...result, revision: null, stale: false };
}

function folder(root, key) {
  for (const dir of [path.join(root, 'assets'), path.join(root, 'assets', key)]) {
    const info = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (!info) fs.mkdirSync(dir);
    else if (!info.isDirectory() || fs.realpathSync.native(dir) !== dir) fail('CONFLICT');
  }
  return path.join(root, 'assets', key);
}

// Hidden until complete, so neither the watcher nor a reader sees half a file.
function install(root, key, name, bytes) {
  const dir = folder(root, key);
  const temp = path.join(dir, '.lore-asset-' + randomUUID());
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', flush: true });
    fs.renameSync(temp, path.join(dir, name));
  } finally { fs.rmSync(temp, { force: true }); }
}

// A late notification for an image written a moment ago retires a commit in
// flight. Each attempt rereads the manifest, so trying again is safe.
async function changeAsset(input, host) {
  const parsed = changes.parse(input);
  const bytes = parsed.action === 'import' && Buffer.from(parsed.data, 'base64');
  const info = bytes && (parsed.as === 'file' ? inspectFile(bytes, parsed.name) : inspect(bytes, parsed.name));
  for (let attempt = 1; ; attempt++) {
    try { return await applyAsset(parsed, bytes, info, host); }
    catch (error) {
      if (attempt === 8 || !['CONFLICT', 'STALE_BASE', 'INDEX_PENDING'].includes(error.code)) throw error;
      await delay(100 * attempt);
    }
  }
}

// The manifest is published through the ordinary reviewed commit. The image
// follows it: an interrupted import leaves a missing file, repaired by
// importing the same bytes again.
async function applyAsset(parsed, bytes, info, { root, preview, commit, verify }) {
  const base = await verify();
  const key = parsed.collection;
  const manifest = pathFor({ kind: 'collection', id: key });
  // Never read a manifest through a redirected folder.
  for (const dir of ['assets', 'assets/' + key]) {
    const entry = fs.lstatSync(path.join(root, dir), { throwIfNoEntry: false });
    if (entry && !entry.isDirectory()) fail('CONFLICT');
  }
  const file = read(path.join(root, manifest));
  const doc = file ? parseDoc(manifest, file.bytes) : parsed.action === 'import' &&
    { lore: 2, kind: 'collection', id: key, name: parsed.collectionName ?? key, items: [], body: '' };
  if (!doc) fail(file ? 'CONFLICT' : 'NOT_FOUND');
  const items = doc.items ?? [];
  let moved;
  const publish = async next => {
    const diff = await preview([{ op: 'put', doc: { ...doc, items: next } }], base);
    if (diff.counts.blocking) return diff.blocking;
    moved = { base, revision: (await commit(diff.reviewId)).revision };
  };
  const discard = name => {
    const old = assetFile(root, key, name);
    if (old) fs.unlinkSync(old.file);
  };

  if (parsed.action === 'delete') {
    const item = items.find(item => item.id === parsed.id);
    if (!item) fail('NOT_FOUND');
    const rest = items.filter(other => other !== item);
    const blocking = await publish(rest);
    if (blocking) return { deleted: false, blocking };
    if (!rest.some(other => other.path === item.path)) discard(item.path);
    await verify().catch(() => {});
    return { deleted: true, ...moved };
  }

  const hash = sha(bytes);
  const previous = parsed.assetId && items.find(item => item.id === parsed.assetId);
  if (parsed.assetId && !previous) fail('NOT_FOUND');
  const { extension: ending, ...details } = info;
  const title = parsed.name.replace(/\.[^.]*$/, '');
  const same = !previous && items.find(item => {
    if ((item.type === 'file') !== (info.type === 'file')) return false;
    // A file is known by its name as well: two contracts can hold the same text.
    if (info.type === 'file' && (item.name !== title || !item.path.endsWith('.' + ending))) return false;
    if (item.hash) return item.hash === hash;
    const source = assetFile(root, key, item.path);
    const data = source && load(source);
    return !!data && sha(data) === hash;
  });
  if (same) {
    const source = assetFile(root, key, same.path);
    if (!source || sha(load(source) ?? '') !== hash) {
      install(root, key, same.path, bytes);
      await verify().catch(() => {});
    }
    return { asset: { collection: key, id: same.id }, deduplicated: true };
  }
  const assetId = previous?.id ?? (info.type === 'file' ? 'file-' : 'img-') + randomUUID();
  const extension = ending ?? (info.type === 'jpeg' ? 'jpg' : info.type);
  const stem = previous ? assetId + '-' + hash.slice(0, 12) : assetId;
  const item = {
    ...previous, id: assetId, name: previous?.name ?? (title || assetId),
    path: stem + '.' + extension, ...(parsed.tags && { tags: parsed.tags }),
    ...details, bytes: bytes.length, hash
  };
  const blocking = await publish(previous ? items.map(other => other === previous ? item : other) : [...items, item]);
  if (blocking) fail(blocking[0].code);
  install(root, key, item.path, bytes);
  if (previous && previous.path !== item.path && !items.some(other => other !== previous && other.path === previous.path)) {
    discard(previous.path);
  }
  await verify().catch(() => {});
  return { asset: { collection: key, id: assetId }, deduplicated: false, ...moved };
}

module.exports = {
  inspect, resolveImage, assetRefs, checkAssetRemovals, assetFields, assetReads, assetQuery, changes, changeAsset,
  thumbnail, thumbnails
};
