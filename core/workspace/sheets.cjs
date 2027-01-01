// Saved sheets and their navigation links. Links are shortcuts for people:
// they never count as relations and following one reads a single target.
const { randomUUID } = require('node:crypto');
const { z } = require('zod');
const { isId } = require('../v2/value.cjs');
const { isDrawing } = require('../v2/drawing.cjs');
const { readScope, continuation, fail } = require('../query/access.cjs');
const { projectFolders, standsIn } = require('../query/places.cjs');
const { canReadDefinitions } = require('../query/definitions.cjs');

const id = z.string().refine(isId);
const ref = z.strictObject({ project: id, id });
const cursor = z.string().max(128).nullable().optional();
const scanLimit = 1000;

const sheetFields = {
  sheet: { ref },
  sheetPage: {
    mode: z.enum(['directory', 'incoming', 'outgoing', 'containing']), ref: ref.optional(),
    project: id.optional(), limit: z.int().min(1).max(100).optional(), cursor
  },
  sheetFollow: { sheet: ref, link: id },
  sheetDestination: { to: ref, focus: ref.optional() },
  drawings: { ref: ref.optional() },
  sheetDuplicate: { ref, name: z.string().min(1).max(256).optional() }
};

// Saved expressions can name private categories and literal values.
const unrestricted = grant => !grant.restricted && grant.allFields;

function stored(index, context, key) {
  if (!context.document(key)) return;
  const header = index.header(key);
  if (header.kind === 'sheet') return header;
}

function visible(context, value) {
  if (value.project !== context.project) return unrestricted(context.grant);
  return unrestricted(context.grant) || context.document(value.id);
}

function sheet(index, scope, { ref: target }) {
  return readScope(index, scope, context => {
    const { grant, project, revision } = context;
    const header = target.project === project && stored(index, context, target.id);
    if (!header) fail('NOT_FOUND');
    const result = { ref: target };
    for (const key of ['name', 'order']) {
      if (grant.field(key) && header[key] !== undefined) result[key] = header[key];
    }
    if (unrestricted(grant)) {
      for (const key of ['view', 'cohort']) if (header[key] !== undefined) result[key] = header[key];
    }
    if (isDrawing(header) && grant.field('drawing')) result.drawing = seen(context, header.drawing);
    const placements = grant.field('placements')
      ? (header.placements ?? []).filter(item => visible(context, item.ref)) : [];
    const shown = new Set(placements.map(item => item.id));
    result.placements = placements.map(({ parentPlacement, ...item }) =>
      shown.has(parentPlacement) ? { ...item, parentPlacement } : item);
    result.links = (grant.field('links') && header.links || []).flatMap(({ fromPlacement, focus, ...link }) => {
      if (!link.to || !visible(context, link.to)) return [];
      return [{ ...link, ...(shown.has(fromPlacement) && { fromPlacement }),
        ...(focus && visible(context, focus) && { focus }) }];
    });
    return { revision, state: 'ready', sheet: result };
  });
}

// A shape of a record that a reader may not know is left out as a whole.
function seen(context, { of, shapes = [], ...drawing }) {
  const known = value => !value || visible(context, value);
  return { ...drawing, ...(of && known(of) && { of }), shapes: shapes.flatMap(({ link, field, ...shape }) => known(shape.ref)
    ? [{ ...shape, ...(link && known(link.from) && known(link.to) && { link }), ...(field && known(field.ref) && { field }) }] : []) };
}
const same = (ref, target) => ref?.project === target.project && ref.id === target.id;
const standing = (header, target) => [...header.placements ?? [], ...header.drawing?.shapes ?? []].filter(item => same(item.ref, target)).map(item => item.id);
// Roads and sizes speak of a record too, and a drawing can be all about it.
const naming = (header, target) => (header.drawing?.shapes ?? [])
  .filter(({ ref, link, field }) => !same(ref, target) && [link?.from, link?.to, field?.ref].some(item => same(item, target))).map(shape => shape.id);

// Which drawing shows a record and how it lies in the world. A record without
// a drawing of its own is looked up on the one it is marked on, then on that
// of the record it is part of.
function drawings(index, scope, { ref: target }) {
  return readScope(index, scope, context => {
    const { db, grant, project, revision } = context;
    const result = { revision, items: [], path: [] };
    if (!grant.field('drawing')) return result;
    const rows = db.prepare(`SELECT id, header->>'$.name' AS name, header->>'$.drawing.of.id' AS record, header->>'$.drawing.of.project' AS home, header->>'$.drawing.component' AS component
      FROM documents WHERE project=? AND kind='sheet' AND header->'$.drawing' IS NOT NULL
      ORDER BY coalesce(header->>'order', 1e300), id LIMIT ${scanLimit}`).all(project);
    const own = new Map(), order = new Map(), { items, path } = result;
    for (const row of rows) {
      const of = row.record !== null && { project: row.home, id: row.record };
      if (!context.document(row.id) || of && !visible(context, of)) continue;
      order.set(row.id, items.length);
      items.push({ ref: { project, id: row.id }, ...(grant.field('name') && row.name !== null && { name: row.name }), ...(of && { of }), ...(row.component && { component: true }) });
      if (of && row.home === project && !own.has(row.record)) own.set(row.record, row.id);
    }
    // A drawing also refers to the record it belongs to. That is no mark on it.
    const uses = db.prepare('SELECT DISTINCT source FROM usages WHERE project=? AND target=?');
    const marked = (id, not) => uses.all(project, id).map(row => row.source).filter(key => key !== not && order.has(key))
      .sort((a, b) => order.get(a) - order.get(b)).find(key => standing(index.header(key), { project, id }).length);
    function shown(id, not) {
      const met = new Set();
      for (let row = context.entity(id); row && !met.has(row.id); row = row.parent === null ? undefined : context.entity(row.parent)) {
        met.add(row.id);
        const above = row.id !== id && own.get(row.id);
        if (above && above !== not) return { drawing: above };
        const on = marked(row.id, not);
        if (on) return { drawing: on, focus: row.id };
      }
    }
    // A component is a part of other drawings and never the world.
    const world = items.find(item => !item.of && !item.component)?.ref.id;
    let current;
    if (!target) current = world;
    else if (target.project === project && order.has(target.id)) current = target.id;
    else if (target.project === project && context.entity(target.id)) {
      const mine = own.get(target.id), found = mine ? { drawing: mine } : shown(target.id);
      current = found?.drawing;
      if (mine) result.own = { project, id: mine };
      if (found?.focus) result.focus = { project, id: found.focus };
    }
    if (current) result.drawing = { project, id: current };
    for (const met = new Set(); current && !met.has(current);) {
      met.add(current);
      const item = items[order.get(current)];
      path.unshift(item);
      if (item.of?.project !== project) break;
      current = shown(item.of.id, current)?.drawing ?? world;
    }
    return result;
  });
}

// The authorized half of one hop. Only the source is read here.
function sheetLink(index, scope, { sheet: source, link }) {
  return readScope(index, scope, context => {
    const header = source.project === context.project && context.grant.field('links') &&
      stored(index, context, source.id);
    const found = header && header.links?.find(item => item.id === link && item.to);
    if (!found) fail('NOT_FOUND');
    return { revision: context.revision, to: found.to, ...(found.focus && { focus: found.focus }) };
  });
}

function sheetDestination(index, scope, { to, focus }) {
  return readScope(index, scope, context => {
    const { project, revision, grant } = context;
    if (to.project !== project) fail('NOT_FOUND');
    if (!context.document(to.id)) {
      // A restricted reader cannot tell a hidden target from a deleted one.
      return grant.restricted ? { revision, state: 'denied' } : { revision, state: 'unavailable', reason: 'missing' };
    }
    if (index.header(to.id).kind !== 'sheet') return { revision, state: 'unavailable', reason: 'unsupported' };
    const result = { revision, state: 'ready', sheetRef: to };
    if (focus?.project === project) {
      result.focusState = context.document(focus.id) ? 'ready' : 'unavailable';
      if (result.focusState === 'ready') result.focus = focus;
    }
    return result;
  });
}

// Each row is [sortKey, item]. Rows arrive in key order after the cursor.
// A scan budget keeps a filtered directory from walking the whole project.
function collect(context, resume, limit, rows, describe) {
  const items = [];
  let after, visited = 0, found = 0, more = false;
  for (const row of rows) {
    if (++visited > scanLimit) { more = true; break; }
    const item = describe(row);
    if (item) {
      found++;
      if (items.length === limit) { more = true; if (resume.state) break; continue; }
      items.push(item);
    }
    if (items.length < limit || item) after = row.key;
  }
  const total = resume.state ? resume.state.total : visited > scanLimit ? null : found;
  const next = more ? resume.next({ after, total }) : null;
  return { items, next, total, complete: !next, revision: context.revision };
}

function pageRows(index, context, mode, target, after) {
  const { db, project } = context;
  if (mode === 'directory') {
    const order = "coalesce(header->>'order', 1e300)";
    return db.prepare(`SELECT id, ${order} AS position FROM documents WHERE project=? AND kind='sheet'
      ${after ? `AND (${order}, id) > (?,?)` : ''} ORDER BY position, id LIMIT ${scanLimit + 1}`)
      .all(project, ...after ?? []).map(row => ({ key: [row.position, row.id], id: row.id }));
  }
  if (mode === 'incoming') {
    return db.prepare(`SELECT source, position FROM shortcuts WHERE targetProject=? AND target=? AND project=?
      AND (source, position) > (?,?) ORDER BY source, position LIMIT ${scanLimit + 1}`)
      .all(target.project, target.id, project, ...after ?? ['', -1])
      .map(row => ({ key: [row.source, row.position], id: row.source, position: row.position }));
  }
  if (mode === 'outgoing') {
    const links = stored(index, context, target.id)?.links ?? [];
    return links.flatMap((link, position) => link.to ? [{ key: position, id: target.id, position }] : [])
      .filter(row => after === undefined || row.key > after);
  }
  const sql = target.project === project
    ? 'SELECT DISTINCT source FROM usages WHERE project=? AND target=? AND source>?'
    : 'SELECT source FROM unresolved WHERE project=? AND target=? AND source>? AND targetProject=?';
  return db.prepare(sql + ` ORDER BY source LIMIT ${scanLimit + 1}`)
    .all(project, target.id, after ?? '', ...target.project === project ? [] : [target.project])
    .map(row => ({ key: row.source, id: row.source }));
}

function sheetPage(index, scope, { cursor: handle, mode, ref: target, limit = 50 }) {
  if ((mode === 'directory') === !!target) fail('INVALID_QUERY');
  return readScope(index, scope, context => {
    const { grant, project, revision } = context;
    if (mode === 'outgoing' && (target.project !== project || !stored(index, context, target.id))) fail('NOT_FOUND');
    if (target && !visible(context, target)) return { items: [], next: null, total: 0, complete: true, revision };
    const resume = continuation(context, ['sheetPage', mode, target, limit], handle);
    const named = (header, key) => ({ ref: { project, id: key }, ...(grant.field('name') && { name: header.name }) });
    const known = mode === 'directory' ? projectFolders(index, context) : new Map();
    function describe(row) {
      if (mode !== 'directory' && mode !== 'containing' && !grant.field('links')) return;
      const header = stored(index, context, row.id);
      if (!header) return;
      if (mode === 'directory') {
        const item = named(header, row.id);
        // Earlier versions kept drawings among the boards, so both are right for one.
        if (standsIn(known, header.folder, 'pages', ...header.view?.mode === 'drawing' ? ['drawings'] : [])) item.folder = header.folder;
        if (grant.field('order') && header.order !== undefined) item.order = header.order;
        if (grant.field('view') && typeof header.view?.mode === 'string') item.mode = header.view.mode;
        if (grant.field('drawing') && header.drawing?.component) item.component = true;
        return item;
      }
      if (mode === 'containing') {
        if (!grant.field('placements')) return;
        const placements = standing(grant.field('drawing') ? header : { placements: header.placements }, target);
        const shapes = unrestricted(grant) ? naming(header, target) : [], of = unrestricted(grant) && same(header.drawing?.of, target);
        return placements.length || shapes.length || of ? { ...named(header, row.id), placements, ...(shapes.length && { shapes }), ...(of && { of }) } : undefined;
      }
      const { focus, ...link } = header.links[row.position];
      if (mode === 'incoming') {
        return { ...named(header, row.id), link: { ...link, ...(focus && visible(context, focus) && { focus }) } };
      }
      const local = link.to.project === project;
      const destination = local && stored(index, context, link.to.id);
      const state = !local ? 'external' : destination ? 'ready' : grant.restricted ? 'denied' : 'missing';
      if (!visible(context, link.to)) return { ...named(header, row.id), target: { state: 'denied' } };
      return { ...named(header, row.id), link: { ...link, ...(focus && visible(context, focus) && { focus }) },
        target: { state, ...(destination && grant.field('name') && { name: destination.name }) } };
    }
    return collect(context, resume, limit, pageRows(index, context, mode, target, resume.state?.after), describe);
  }, handle);
}

// A copy shares entities. It gets its own identity, placements and links.
function duplicate(sheet, project, name) {
  const fresh = prefix => prefix + '-' + randomUUID();
  const copy = { ...structuredClone(sheet), id: fresh('sheet'), name: name ?? sheet.name };
  const placements = new Map((copy.placements ?? []).map(item => [item.id, fresh('place')]));
  for (const item of copy.placements ?? []) {
    item.id = placements.get(item.id);
    if (item.parentPlacement) item.parentPlacement = placements.get(item.parentPlacement);
  }
  for (const shape of copy.drawing?.shapes ?? []) shape.id = fresh('shape');
  for (const link of copy.links ?? []) {
    if (link.id) link.id = fresh('link');
    if (link.fromPlacement) link.fromPlacement = placements.get(link.fromPlacement);
    for (const key of ['to', 'focus']) {
      if (link[key]?.project === project && link[key].id === sheet.id) link[key] = { project, id: copy.id };
    }
  }
  return copy;
}

function sheetDuplicate(index, scope, { ref: source, name }) {
  return readScope(index, scope, context => {
    const { grant, project, revision } = context;
    if (!canReadDefinitions(grant, scope)) fail('ACCESS_DENIED');
    if (source.project !== project || !stored(index, context, source.id)) fail('NOT_FOUND');
    return { revision, doc: duplicate(index.get(source.id), project, name) };
  });
}

const sheetReads = { sheet, drawings, sheetLink, sheetDestination, sheetPage, sheetDuplicate };

// Host side. Each query goes to the project that owns its target and the
// answer keeps the revision of the view that asked.
async function sheetQuery(q, { project, primary, registry, signal }) {
  const attached = (key, query) => registry.visit(key, session => session.query({ ...query, fresh: true }, signal), signal);
  if (q.type === 'sheetFollow') {
    const link = await primary({ type: 'sheetLink', sheet: q.sheet, link: q.link });
    const { to, focus } = link;
    const query = { type: 'sheetDestination', to, ...(focus && { focus }) };
    const { revision, stale, ...result } = to.project === project
      ? await primary(query) : await attached(to.project, query);
    if (result.state === 'ready' && focus && focus.project !== to.project) {
      let found;
      if (focus.project === project) {
        try { await primary({ type: 'get', ref: focus }); found = true; }
        catch (error) { if (error.code !== 'NOT_FOUND') throw error; }
      } else found = (await registry.resolve(focus, undefined, { signal })).state === 'ready';
      result.focusState = found ? 'ready' : 'unavailable';
      if (found) result.focus = focus;
    }
    return { revision: link.revision, stale: link.stale, ...result };
  }
  const target = q.type === 'sheet' ? q.ref.project : q.project;
  if (target === undefined || target === project) {
    const { project: _, ...query } = q;
    return primary(query);
  }
  if (q.type === 'sheetDestination' || q.type === 'sheetDuplicate') fail('ACCESS_DENIED');
  const { project: _, ...query } = q;
  const { revision, stale, ...result } = await attached(target, query);
  return { ...result, revision: null, stale: false };
}

module.exports = { sheetFields, sheetReads, sheetQuery, duplicate };
