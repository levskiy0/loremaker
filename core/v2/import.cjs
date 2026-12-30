const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Lore = require('../../prototype/lore.js');
const { readProject, projectRoot } = require('../project.cjs');
const { manifest, pathFor, parseDoc, isSafeKey } = require('./document.cjs');
const { lead } = require('./texts.cjs');
const { previewPatch } = require('./patch.cjs');
const { commitPatch, revisionFor } = require('./commit.cjs');
const { read, sha, fingerprint, writeNew, conflict, receiptFor } = require('./recovery.cjs');

// Every copy gets its own project ID. Within the project a legacy identity
// always maps to the same UUID, even after a rename or a change of owner.
function stableId(prefix, role, key) {
  const h = sha(JSON.stringify(['lore-v1', role, key]));
  return prefix + '-' + [h.slice(0, 8), h.slice(8, 12), '8' + h.slice(13, 16),
    '8' + h.slice(17, 20), h.slice(20, 32)].join('-');
}

const rankKey = f => f.group + '/' + f.key;
const field = (key, name, type) => ({ key, name, type });
const fieldTypes = new Map(Lore.types.map((type, i) => [type, ['number', 'text', 'boolean', 'enum', 'reference'][i]]));

// Compare significant digits and the decimal point position without expanding
// exponents. A change in notation (0.10 to 0.1, 0.0000001 to 1e-7) is harmless.
function decimalParts(raw) {
  const [coefficient, power = 0] = raw.replace(/^[+-]/, '').split(/[eE]/);
  const [whole, fraction = ''] = coefficient.split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  let end = digits.length;
  while (digits[end - 1] === '0') end--;
  return digits.slice(0, end) + 'e' + (Number(power) + digits.length - fraction.length);
}

function losesDigits(input) {
  const raw = input.trim();
  if (!raw) return false;
  const value = Number(raw);
  if (Number.isInteger(value) && !Number.isSafeInteger(value)) return true;
  // The v1 validator also accepts binary, octal and hexadecimal integers.
  if (/^0[box]/i.test(raw)) return false;
  const converted = String(value);
  return raw !== converted && decimalParts(raw) !== decimalParts(converted);
}

function mappings(model) {
  function map(role, ids, prefix = 'ent') {
    return Object.fromEntries(ids.map(id => [id, stableId(prefix, role, id)]));
  }
  const ranks = model.fields.filter(f => +f.cost);
  const sceneOwners = new Map(model.scenes.map(s => [s.id, s.quest]));
  const ends = new Set(model.choices.filter(c => !c.to).map(c => sceneOwners.get(c.scene)));
  const ids = rows => rows.map(r => r.id);
  return {
    groups: map('category', ids(model.groups), 'cat'),
    objects: map('object', ids(model.objects)),
    quests: map('scenario', ids(model.quests)),
    scenes: map('step', ids(model.scenes)),
    ends: map('end', [...ends]),
    trees: map('tree', ranks.map(f => f.group)),
    ranks: map('rank', ranks.map(rankKey))
  };
}

function convert(model) {
  const project = manifest(model.title);
  const docs = [project], idMap = mappings(model), warnings = [];
  const ref = id => ({ project: project.id, id });
  const objectRef = id => ref(idMap.objects[id]);
  const relations = new Map();
  function add(kind, id, name, data = {}) {
    const doc = { lore: 2, kind, id, name, body: '', ...data };
    docs.push(doc);
    return doc;
  }
  function category(role, name, attributes, child) {
    const id = stableId('cat', 'module', role);
    add('category', id, name, { role, attributes, ...(child && { allowedChildren: [child] }) });
    return id;
  }
  function entity(role, id, name, category, order, attributes, parent) {
    const key = { object: 'objects', scenario: 'quests', step: 'scenes', end: 'ends', tree: 'trees', rank: 'ranks' }[role];
    return add('entity', idMap[key][id], name, {
      legacy: { role, id }, category, order, ...(parent && { parent }), attributes, relations: []
    });
  }
  function relation(role, name, source, target, attributes = [], acyclic = false) {
    const id = stableId('rel', 'relation', role);
    add('relation', id, name, { role, source, target, attributes, acyclic });
    relations.set(role, id);
  }
  function edge(source, role, id, attributes = {}, weight = 1) {
    const index = source.relations.length;
    const link = {
      id: stableId('edge', role, [source.id, index]), type: relations.get(role), target: ref(id), weight, attributes
    };
    source.relations.push(link);
    return link;
  }

  // Resolve a key against the defining branch, never against sibling fields.
  const branches = new Map(model.groups.map(g => [g.id, new Map(Lore.fields(model, g.id).map(f => [f.key, f]))]));
  const definitions = new Map();
  const groups = new Map(model.objects.map(o => [o.id, o.group]));
  const explicit = Map.groupBy(model.values, v => v.owner);
  const links = Map.groupBy(model.links, l => l.from);
  const textNumbers = new Set();
  for (const v of model.values) {
    const f = branches.get(groups.get(v.owner)).get(v.key);
    if (fieldTypes.get(f.type) === 'number' && losesDigits(v.value)) textNumbers.add(f);
  }
  function typed(f, raw) {
    const def = definitions.get(f);
    switch (def.type) {
      case 'number': return Number(raw);
      case 'boolean': return raw === 'да';
      case 'reference': return objectRef(raw);
      case 'enum':
        // Older editors stripped leading hashes from selected choices.
        if (!def.options.includes(raw)) def.options.push(raw);
    }
    return raw;
  }
  for (const f of model.fields) {
    const unsafe = !isSafeKey(f.key);
    const key = unsafe ? 'v1:' + f.key : f.key;
    const def = field(key, f.name, fieldTypes.get(f.type));
    definitions.set(f, def);
    if (unsafe) warnings.push('Renamed reserved attribute ' + rankKey(f) + ' to ' + key);
    if (f.kind) def.section = f.kind;
    if (f.unit) def.unit = f.unit;
    if (f.description) def.description = f.description;
    if (f.ref) def.article = objectRef(f.ref);
    if (def.type === 'enum') def.options = Lore.choices(f.options);
    if (def.type === 'number' && (textNumbers.has(f) || [f.min, f.max, f.initial].some(losesDigits))) {
      def.type = 'text';
      warnings.push('Preserved numbers as text to avoid rounding in ' + rankKey(f));
    }
    if (def.type === 'number') {
      if (f.min) def.min = +f.min;
      if (f.max) def.max = +f.max;
    }
    if (f.initial !== '') def.default = typed(f, f.initial);
    // Preserve the original wire metadata, including numeric spelling and
    // historical rank fields that have no direct schema counterpart.
    def.legacy = { key: f.key, type: f.type, initial: f.initial, min: f.min, max: f.max,
      options: f.options, cost: f.cost, needs: f.needs, rank: f.rank, ref: f.ref };
    if (!+f.cost && losesDigits(f.cost)) {
      warnings.push('Retained the rank cost rounded to zero by v1 in metadata for ' + rankKey(f));
    }
    if ((def.type !== 'number' && (f.min || f.max)) || (def.type !== 'enum' && f.options) ||
        (!+f.cost && (f.needs || f.rank))) warnings.push('Unsupported constraints retained as metadata for ' + rankKey(f));
  }
  const portraits = new Map();
  // Bound each collection's front matter even for a large gallery of tiny images.
  for (let start = 0; start < (model.images?.length || 0); start += portraitBatch) {
    const collection = portraitCollection(start);
    const items = model.images.slice(start, start + portraitBatch).map(image => {
      const id = stableId('image', 'portrait', image.id);
      portraits.set(image.id, { collection, id });
      return { id, name: image.name, path: id + '.webp' };
    });
    add('collection', collection, start ? 'Project images ' + (start / portraitBatch + 1) : 'Project images', { items });
  }
  for (const [i, g] of model.groups.entries()) {
    add('category', idMap.groups[g.id], g.name, {
      legacy: { role: 'category', id: g.id }, single: g.single, color: g.color, order: i + 1,
      ...(g.shape && { shape: g.shape }),
      ...(g.parent && { parent: idMap.groups[g.parent] }),
      attributes: model.fields.filter(f => f.group === g.id).map(f => definitions.get(f))
    });
  }
  if (model.links.length) relation('link', 'Link', 'entity', 'entity', [field('verb', 'Verb', 'text')]);
  for (const [i, o] of model.objects.entries()) {
    const attributes = {};
    const obj = entity('object', o.id, o.name, idMap.groups[o.group], i + 1, attributes,
      o.parent && idMap.objects[o.parent]);
    obj.art = o.art;
    if (o.image) obj.asset = portraits.get(o.image);
    if (o.symbol) obj.symbol = o.symbol;
    obj.tags = Lore.tags(o.tags);
    obj.legacy.tags = o.tags;
    Object.assign(obj, o.history ? { body: o.description } : lead(o.description));
    if (o.history) {
      obj.legacy.descriptionLength = o.description.length;
      obj.body += '\n\n## History\n\n' + o.history;
    }
    for (const { key, value } of explicit.get(o.id) ?? []) {
      const f = branches.get(o.group).get(key);
      const def = definitions.get(f);
      attributes[def.key] = typed(f, value);
      if (def.type === 'number' && String(+value) !== value) (obj.legacy.numeric ??= {})[def.key] = value;
    }
    for (const l of links.get(o.id) ?? []) {
      const link = edge(obj, 'link', idMap.objects[l.to], { verb: l.verb }, +l.weight);
      if (losesDigits(l.weight)) {
        link.legacy = { weight: l.weight };
        warnings.push('Retained the original weight in metadata for rounded link ' + link.id);
      }
    }
  }

  const game = model.games[0];
  if (game) {
    const group = Lore.byId(model.objects, game.hero).group;
    const subjectKey = key => definitions.get(branches.get(group).get(key)).key;
    project.legacy = { subject: objectRef(game.hero), levelField: subjectKey(game.level) };
    if (model.quests.length) scenarios(subjectKey);
  }
  if (model.views?.length) {
    project.legacy = { ...project.legacy, tableViews: model.views };
    warnings.push('Table view settings retained in project metadata with their original v1 IDs.');
  }
  if (Object.keys(idMap.ranks).length) progression();
  return { docs, idMap, warnings };

  // A shared field has one type for all of its instances. Preserve the
  // original strings for the entire field if any value would lose digits.
  function quantity(rows, key, name, source = key, type = 'integer') {
    const text = rows.some(row => losesDigits(row[source]));
    if (text) warnings.push('Preserved numbers as text to avoid rounding in ' + key);
    return {
      def: field(key, name, text ? 'text' : type),
      value: row => text ? row[source] : Number(row[source])
    };
  }

  function scenarios(subjectKey) {
    const level = quantity(model.quests, 'minLevel', 'Minimum level', 'level');
    const coins = quantity(model.quests, 'coins', 'Coins');
    const xp = quantity(model.quests, 'xp', 'Experience');
    const min = quantity(model.choices.filter(c => c.key), 'min', 'Minimum', 'min', 'number');
    const step = category('step', 'Steps', [field('block', 'Block', 'text')]);
    const scenario = category('scenario', 'Scenarios', [
      field('mode', 'Mode', 'text'), field('subject', 'Subject', 'reference'),
      field('levelField', 'Level field', 'text'), level.def, coins.def, xp.def
    ], step);
    relation('start', 'Start', scenario, step);
    relation('requires-completion', 'Requires completion', scenario, scenario, [], true);
    relation('giver', 'Giver', scenario, 'entity');
    relation('context', 'Context', step, 'entity');
    relation('transition', 'Transition', step, step, [
      field('label', 'Label', 'text'), field('order', 'Order', 'integer'),
      field('key', 'Subject field', 'text'), min.def
    ]);
    const choicesByScene = Map.groupBy(model.choices, c => c.scene);
    for (const [i, q] of model.quests.entries()) {
      const quest = entity('scenario', q.id, q.name, scenario, i + 1, {
        ...project.legacy, mode: q.mode, minLevel: level.value(q), coins: coins.value(q), xp: xp.value(q)
      });
      quest.tags = Lore.tags(q.tags);
      quest.legacy.tags = q.tags;
      const scenes = model.scenes.filter(s => s.quest === q.id);
      edge(quest, 'start', idMap.scenes[scenes[0].id]);
      if (q.prev) edge(quest, 'requires-completion', idMap.quests[q.prev]);
      if (q.giver) edge(quest, 'giver', idMap.objects[q.giver]);
      for (const [j, s] of scenes.entries()) {
        const choices = choicesByScene.get(s.id) ?? [];
        const scene = entity('step', s.id, s.name, step, j + 1, { block: choices.length ? 'choice' : 'end' }, quest.id);
        scene.body = s.text;
        if (s.ref) edge(scene, 'context', idMap.objects[s.ref]);
        for (const [k, c] of choices.entries()) {
          const attrs = { label: c.label, order: k + 1 };
          if (c.key) Object.assign(attrs, { key: subjectKey(c.key), min: min.value(c) });
          edge(scene, 'transition', c.to ? idMap.scenes[c.to] : idMap.ends[q.id], attrs);
        }
      }
      if (Object.hasOwn(idMap.ends, q.id)) {
        entity('end', q.id, 'End', step, scenes.length + 1, { block: 'end' }, quest.id);
      }
    }
  }

  function progression() {
    const ranks = model.fields.filter(f => +f.cost);
    const maximum = quantity(ranks, 'maxRank', 'Maximum rank', 'max');
    const cost = quantity(ranks, 'cost', 'Cost per rank');
    const required = quantity(ranks.filter(f => f.needs), 'rank', 'Minimum rank');
    const rank = category('rank', 'Rank definitions', [
      field('field', 'Subject field', 'text'), maximum.def, cost.def
    ]);
    const tree = category('tree', 'Progression trees', [field('subjectCategory', 'Subject category', 'text')], rank);
    relation('prerequisite', 'Prerequisite', rank, rank, [required.def], true);
    relation('article', 'Article', rank, 'entity');
    for (const [i, g] of model.groups.entries()) {
      const fields = ranks.filter(f => f.group === g.id);
      if (!fields.length) continue;
      const owner = entity('tree', g.id, g.name, tree, i + 1, { subjectCategory: idMap.groups[g.id] });
      for (const [j, f] of fields.entries()) {
        const node = entity('rank', rankKey(f), f.name, rank, j + 1, {
          field: definitions.get(f).key, maxRank: maximum.value(f), cost: cost.value(f)
        }, owner.id);
        node.body = f.description;
        if (f.ref) edge(node, 'article', idMap.objects[f.ref]);
        if (f.needs) {
          const source = branches.get(g.id).get(f.needs);
          edge(node, 'prerequisite', idMap.ranks[rankKey(source)], { rank: required.value(f) });
        }
      }
    }
  }
}

function counts(docs) {
  const result = { objects: 0, links: 0, scenarios: 0, steps: 0, ends: 0, trees: 0, ranks: 0,
    totalEntities: 0, totalLinks: 0 };
  const roles = new Map(['scenario', 'step', 'end', 'tree', 'rank'].map(role => [role, role + 's']));
  for (const d of docs) {
    if (d.kind !== 'entity') continue;
    const count = roles.get(d.legacy?.role) ?? 'objects';
    result[count]++;
    result.totalEntities++;
    result.totalLinks += d.relations?.length ?? 0;
    if (count === 'objects') result.links += d.relations?.length ?? 0;
  }
  return result;
}

// New imports have no prior values that could be accepted for review.
async function review(docs, verify) {
  if (new Set(docs.map(d => d.id)).size !== docs.length) throw Error('DUPLICATE_ID');
  const base = revisionFor([]);
  const catalog = {
    get revision() { verify(); return base; },
    definitions: () => [], usages: () => [], children: () => [],
    get: () => undefined, hash: () => null
  };
  const diff = await previewPatch(catalog, base, docs.map(doc => ({ op: 'put', doc })));
  if (diff.counts.blocking) throw Error('Invalid project ' + JSON.stringify(diff.blocking));
  return diff;
}

const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const canonical = file => fs.realpathSync.native(file);
const fold = file => file.normalize('NFC').toLowerCase();
const lock = '.lore-write.lock';

function unchanged(file, before) {
  const after = fingerprint(file);
  if (before.id !== after.id || before.changed !== after.changed) conflict('Changed while reading ' + file);
}

function readBarrier(root) {
  const before = fingerprint(root);
  function check() {
    if (stat(path.join(root, lock))) conflict('Pending project write');
    unchanged(root, before);
  }
  check();
  return check;
}

// Legacy import alone stages a bounded copy of unmanaged notes and files.
function scan(root, warnings, visit) {
  const seen = new Map();
  const skipped = { hidden: 0, special: 0 };
  let budget = 64 * 1024 * 1024, entries = 50000;
  function walk(dir, prefix, depth) {
    if (depth > 64) throw Error('Directory nesting exceeds the scan limit');
    if (!stat(dir)?.isDirectory() || canonical(dir) !== dir) conflict(dir);
    seen.set(dir, fingerprint(dir));
    const entriesHere = fs.opendirSync(dir);
    try {
      for (let e; (e = entriesHere.readSync());) {
        if (--entries < 0) throw Error('Project exceeds the scan limit');
        if (e.name.startsWith('.')) { skipped.hidden++; continue; }
        if (!e.isFile() && !e.isDirectory() && !e.isSymbolicLink()) { skipped.special++; continue; }
        const key = prefix + e.name;
        if (e.isSymbolicLink() || e.name.includes('\\')) throw Error('Unsafe link or name ' + key);
        const file = path.join(dir, e.name);
        if (e.isDirectory()) {
          walk(file, key + '/', depth + 1);
        } else if (e.isFile()) {
          const size = stat(file).size;
          if ((budget -= size) < 0) throw Error('Project exceeds the scan byte budget');
          seen.set(file, fingerprint(file));
          visit(key, file);
        }
      }
    } finally { entriesHere.closeSync(); }
  }
  walk(root, '', 0);
  for (const [kind, count] of Object.entries(skipped)) {
    if (count) warnings.push('Skipped ' + count + ' ' + kind + (count === 1 ? ' entry' : ' entries'));
  }
  return () => {
    for (const [file, before] of seen) unchanged(file, before);
  };
}

// Unmanaged notes and image files share the scan budget, independent of
// the smaller limit for a marked document. Never open a redirected file.
function readLocal(file) {
  const info = stat(file);
  if (!info?.isFile() || info.nlink !== 1 || info.size > 64 * 1024 * 1024 || canonical(file) !== file) conflict(file);
  if (info.size <= 2 * 1024 * 1024) return read(file) ?? conflict(file);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const current = fs.fstatSync(fd);
    if (current.dev !== info.dev || current.ino !== info.ino || current.size !== info.size) conflict(file);
    const bytes = Buffer.alloc(info.size);
    for (let pos = 0; pos < bytes.length;) {
      const n = fs.readSync(fd, bytes, pos, bytes.length - pos);
      if (!n) conflict(file);
      pos += n;
    }
    return { bytes, hash: sha(bytes) };
  } finally { fs.closeSync(fd); }
}

async function validateProject(input) {
  const root = await projectRoot(input);
  const stable = readBarrier(root);
  const marker = readLocal(path.join(root, 'project.md'));
  if (!parseDoc('project.md', marker.bytes)) {
    const { model, revision } = await readProject(root);
    stable();
    return { valid: true, title: model.title, revision, objects: model.objects.length, links: model.links.length };
  }
  stable();
  const { buildIndex } = require('../index/worker.cjs');
  const parent = canonical(os.tmpdir());
  if (inside(root, parent)) throw Error('Choose a temporary directory outside the project');
  const cache = fs.mkdtempSync(path.join(parent, 'lore-validate-'));
  try {
    const built = await buildIndex(root, cache, undefined, undefined, { manifestHash: marker.hash });
    if (!built.complete) throw Error('Invalid project ' + JSON.stringify(built.diagnostics));
    if (stat(path.join(root, lock))) conflict('Pending project write');
    const { title, revision, counts, reviewCounts, review } = built;
    return { valid: true, title, revision, objects: counts.objects, links: counts.links, counts, reviewCounts, review };
  } finally { fs.rmSync(cache, { recursive: true, force: true }); }
}

// Resolve the existing prefix before creating anything. In particular, a
// symlink in an ancestor must not turn --out into a child of the input.
function resolveNew(input) {
  let dir = path.resolve(input);
  const suffix = [];
  while (!stat(dir)) {
    suffix.unshift(path.basename(dir));
    dir = path.dirname(dir);
  }
  return path.join(canonical(dir), ...suffix);
}

function inside(root, file) {
  const relative = path.relative(fold(root), fold(file));
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

function destination(input, source) {
  const root = resolveNew(input);
  if (source) {
    const state = resolveNew(process.env.LORE_STATE_DIR || path.join(os.homedir(), '.lore', 'state'));
    if (inside(source, root) || inside(root, source) || inside(source, state)) {
      throw Error('The source, destination and private state must be independent');
    }
  }
  if (stat(path.resolve(input))?.isSymbolicLink() || (stat(root) && (!stat(root).isDirectory() || fs.readdirSync(root).length))) {
    throw Error('Choose an empty directory without symbolic links');
  }
  return root;
}

const portraitBatch = 96;
const portraitCollection = i => i < portraitBatch ? 'portraits' : 'portraits-' + (Math.floor(i / portraitBatch) + 1);

function extrasFor(source, docs, warnings) {
  const managed = new Set(docs.map(d => fold(pathFor(d))));
  const unseen = new Set(source.files.keys());
  const extras = [];
  for (const [i, image] of (source.model.images || []).entries()) {
    const key = 'assets/' + portraitCollection(i) + '/' + stableId('image', 'portrait', image.id) + '.webp';
    const bytes = Buffer.from(image.webp, 'base64');
    managed.add(fold(key));
    extras.push({ key, bytes, hash: sha(bytes) });
  }
  const verify = scan(source.root, warnings, (key, file) => {
    if (unseen.delete(key)) {
      if (readLocal(file).bytes.toString('utf8') !== source.files.get(key)) conflict(key);
      return;
    }
    if (!/\.(md|markdown|txt|png|jpe?g|gif|webp|avif|svg)$/i.test(key)) {
      warnings.push('Skipped unsupported file ' + key);
      return;
    }
    const { bytes, hash } = readLocal(file);
    if (managed.has(fold(key)) || (key.endsWith('.md') && parseDoc(key, bytes))) {
      throw Error('Document collision ' + key);
    }
    extras.push({ key, bytes, hash });
  });
  if (unseen.size) conflict('Source changed while reading');
  return { extras, verify };
}

// Compare the entire destination, including hidden entries and empty
// directories. Never descend into an unexpected or redirected directory.
function checkDestination(root, copied, installed) {
  const files = new Set([lock, ...copied.map(item => item.key), ...installed]);
  const dirs = new Set();
  for (const file of files) {
    for (let i = file.indexOf('/'); i !== -1; i = file.indexOf('/', i + 1)) dirs.add(file.slice(0, i));
  }
  function walk(dir, prefix) {
    if (canonical(dir) !== dir) conflict(dir);
    const before = fingerprint(dir);
    const stream = fs.opendirSync(dir);
    try {
      for (let entry; (entry = stream.readSync());) {
        const key = prefix + entry.name;
        if (entry.isDirectory() && dirs.delete(key)) walk(path.join(dir, entry.name), key + '/');
        else if (!entry.isFile() || !files.delete(key)) conflict('Unexpected destination entry ' + key);
      }
    } finally { stream.closeSync(); }
    unchanged(dir, before);
  }
  walk(root, '');
  if (files.size || dirs.size) conflict('Destination changed during creation');
  for (const item of copied) unchanged(item.file, item.before);
}

async function publish(root, docs, extras = [], verify = () => {}) {
  const diff = await review(docs, verify);
  fs.mkdirSync(root, { recursive: true });
  if (canonical(root) !== root || fs.readdirSync(root).length) throw Error('Choose an empty directory');
  const identity = fingerprint(root).id;
  const copied = [];
  let transaction;
  try {
    // These are unmanaged user files. Only the transaction writer installs
    // LORE documents, and the manifest cannot appear before notes are ready.
    for (const { key, bytes, hash } of extras) {
      const parts = key.split('/');
      const name = parts.pop();
      let dir = root;
      for (const part of parts) {
        dir = path.join(dir, part);
        if (!stat(dir)) fs.mkdirSync(dir);
        if (!stat(dir).isDirectory() || canonical(dir) !== dir) conflict(dir);
      }
      const file = path.join(dir, name);
      if (canonical(dir) !== dir) conflict(dir);
      writeNew(file, bytes);
      copied.push({ key, file, hash, before: fingerprint(file) });
    }
    verify();
    return await commitPatch(root, diff, {
      verifyInitial(dir, id, installed) {
        transaction = id;
        if (dir !== root || fingerprint(dir).id !== identity) conflict('Destination replaced');
        checkDestination(dir, copied, installed ? diff.touchedPaths : []);
      }
    });
  } catch (error) {
    // Lock release or directory syncing can fail after durable publication.
    // Only undo our own note copies after confirming no pending or committed save.
    if (transaction && copied.length) {
      let safeToUndo = false;
      try {
        safeToUndo = !stat(path.join(root, lock)) && !await receiptFor(root, transaction);
      } catch { /* Unknown outcome. Keep the copied files and report the original error. */ }
      if (!safeToUndo) throw error;
    }
    for (const { file, before, hash } of copied) {
      try {
        unchanged(file, before);
        if (readLocal(file).hash === hash) fs.unlinkSync(file);
      } catch { /* A manual change must survive even a failed copy. */ }
    }
    throw error;
  }
}

async function initProject(directory, name = path.basename(path.resolve(directory))) {
  if (typeof name !== 'string' || !name.trim()) throw Error('Enter a project name');
  return publish(destination(directory), [manifest(name)]);
}

async function createFrom(directory, docs) {
  return publish(destination(directory), docs);
}

async function importV1(source, destinationPath) {
  const root = await projectRoot(source);
  const dest = destination(destinationPath, root);
  const stable = readBarrier(root);
  const original = await readProject(root);
  const { docs, idMap, warnings } = convert(original.model);
  const { extras, verify } = extrasFor(original, docs, warnings);
  stable();
  const receipt = await publish(dest, docs, extras, () => { verify(); stable(); });
  const copiedFiles = extras.map(item => item.key).sort();
  return { receipt, idMap, warnings, counts: counts(docs), copiedFiles };
}

module.exports = { initProject, createFrom, importV1, validateProject, counts };
