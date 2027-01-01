// Named folders of a project. They live in project.md and only say where a
// record, a definition, a drawing or a page stands. Fields always come from the category.
const { isId, isMap } = require('../v2/value.cjs');

const kinds = ['pages', 'drawings', 'categories', 'records'];

// A folder of records belongs to one category and takes records of every
// category below it too. A lost, foreign or circular parent is ignored, so a
// hand-edited file can never hide a folder.
function directory(header) {
  const known = new Map();
  for (const item of Array.isArray(header?.folders) ? header.folders : []) {
    if (!isMap(item) || !isId(item.id) || known.has(item.id) || !kinds.includes(item.kind)) continue;
    if (item.kind === 'records' && !isId(item.of)) continue;
    known.set(item.id, { id: item.id, name: typeof item.name === 'string' ? item.name : '', kind: item.kind,
      ...item.kind === 'records' && { of: item.of }, ...isId(item.parent) && { parent: item.parent } });
  }
  for (const item of known.values()) {
    const seen = new Set([item.id]);
    for (let up = item.parent; up !== undefined; up = known.get(up).parent) {
      const above = known.get(up);
      if (seen.has(up) || above?.kind !== item.kind || above.of !== item.of) { delete item.parent; break; }
      seen.add(up);
    }
  }
  return known;
}

const projectFolders = (index, context) =>
  context.grant.field('folder') ? directory(index.header(context.project)) : new Map();

// The folder a definition, a drawing or a page stands in, or nothing.
const standsIn = (known, folder, ...kinds) => kinds.includes(known.get(folder)?.kind) ? folder : undefined;

// Where records stand. Only a record that starts a branch lies in a folder:
// one inside another record is found under its parent.
function shelves(index, context) {
  const { db, project } = context;
  const known = projectFolders(index, context);
  const records = [...known.values()].filter(item => item.kind === 'records');
  const above = db.prepare('SELECT ancestor FROM ancestry WHERE project=? AND category=?');
  const cached = new Map();
  // Folders that may hold a record of this category.
  function fitting(category) {
    let found = cached.get(category);
    if (!found) {
      const line = new Set(records.length ? above.all(project, category).map(row => row.ancestor) : []);
      cached.set(category, found = new Set(records.filter(item => line.has(item.of)).map(item => item.id)));
    }
    return found;
  }
  const lookup = records.length ? db.prepare('SELECT folder FROM placed WHERE project=? AND id=?') : undefined;
  function of(row) {
    const folder = row.parent === null ? lookup?.get(project, row.id)?.folder : undefined;
    return folder !== undefined && fitting(row.category).has(folder) ? folder : undefined;
  }
  // The folder a person finds a record under, also deep inside another record.
  function under(row) {
    let top = row;
    for (const seen = new Set(); top.parent !== null && !seen.has(top.id); top = context.entity(top.parent) ?? { parent: null }) seen.add(top.id);
    const folder = top.id === undefined ? undefined : of(top);
    return folder !== undefined && fitting(row.category).has(folder) ? folder : undefined;
  }
  function totals() {
    const counts = new Map();
    if (records.length) for (const { id } of db.prepare('SELECT id FROM placed WHERE project=?').iterate(project)) {
      const row = context.entity(id), folder = row && of(row);
      if (folder) counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
    return counts;
  }
  return { known, fitting, of, under, totals };
}

module.exports = { directory, projectFolders, standsIn, shelves };
