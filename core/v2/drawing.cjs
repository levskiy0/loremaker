// A drawing is a sheet with shapes in real units: a map, a plan of a floor, a
// side view or an object. Its settings stay in the header. The shapes follow
// it as a block of JSON, one shape per line, since there can be thousands.
const units = ['mm', 'cm', 'm', 'km'];
const sides = ['top', 'front', 'back', 'left', 'right'];
const views = ['plan', 'section', 'facade', 'wall', 'view'];
const limits = { shapes: 5000, points: 500, sheets: 60, far: 1e7 };
const fence = '```lore-drawing\n';
const key = /^[a-z0-9][a-z0-9_-]*$/;

const isMap = value => !!value && typeof value === 'object' && !Array.isArray(value);
const isKey = value => typeof value === 'string' && key.test(value);
const isRef = value => isMap(value) && Object.keys(value).length === 2 && isKey(value.project) && isKey(value.id);
const isNumber = value => Number.isFinite(value) && Math.abs(value) <= limits.far;
const isSize = value => isNumber(value) && value > 0;
const isText = value => typeof value === 'string';
const isAt = value => Array.isArray(value) && value.length === 2 && value.every(isNumber);
// The third number bends the way to the next point into an arc.
const isPoint = value => Array.isArray(value) && (value.length === 2 || value.length === 3) && value.every(isNumber);
const isAsset = value => isMap(value) && Object.keys(value).length === 2 && isKey(value.collection) && isKey(value.id);
const optional = (value, valid) => value === undefined || valid(value);
const line = least => value => Array.isArray(value) && value.length >= least && value.length <= limits.points && value.every(isPoint);

const shapes = {
  place: { at: isAt },
  line: { points: line(2) },
  area: { points: line(3) },
  room: { points: line(3) },
  wall: { points: line(2) },
  door: { at: isAt },
  item: { at: isAt, size: value => Array.isArray(value) && value.length === 2 && value.every(isSize) },
  lift: { at: isAt },
  route: { points: line(2) },
  dimension: { from: isAt, to: isAt },
  text: { at: isAt, text: isText },
  picture: { at: isAt, size: value => Array.isArray(value) && value.length === 2 && value.every(isSize), asset: isAsset }
};
// A number of a record that a dimension speaks for.
const isField = value => isMap(value) && isRef(value.ref) && Array.isArray(value.path) && value.path.length > 0 &&
  value.path.length <= 16 && value.path.every(part => isText(part) || Number.isInteger(part));

function create(fail) {
  function checkShape(shape, sheets, seen, where) {
    const bad = what => fail('INVALID_DRAWING', where + ': ' + what);
    if (!isMap(shape)) bad('expected a shape');
    if (!isKey(shape.id) || seen.has(shape.id)) bad('expected a unique shape ID');
    seen.add(shape.id);
    if (!Object.hasOwn(shapes, shape.type)) bad('unknown shape type');
    for (const [name, valid] of Object.entries(shapes[shape.type])) if (!valid(shape[name])) bad('expected a valid ' + name);
    const known = value => isKey(value) && sheets.has(value);
    if (!optional(shape.sheet, known)) bad('the sheet does not exist');
    if (!optional(shape.ref, isRef)) bad('expected a record reference');
    for (const name of ['name', 'look', 'color']) if (!optional(shape[name], isText)) bad('expected a text in ' + name);
    for (const name of ['turn', 'up', 'offset']) if (!optional(shape[name], isNumber)) bad('expected a number in ' + name);
    for (const name of ['high', 'width', 'step']) if (!optional(shape[name], isSize)) bad('expected a size in ' + name);
    if (!optional(shape.count, value => Number.isInteger(value) && value >= 1 && value <= 1000)) bad('expected a count from 1 to 1000');
    // A thing can be a copy of a component, which is a drawing of its own.
    if (!optional(shape.part, value => shape.type === 'item' && isKey(value))) bad('expected a component');
    for (const name of ['stretch', 'flip']) if (!optional(shape[name], value => typeof value === 'boolean')) bad('expected yes or no in ' + name);
    if (!optional(shape.opacity, value => Number.isFinite(value) && value >= 0 && value <= 1)) bad('expected an opacity from 0 to 1');
    if (!optional(shape.link, link => isMap(link) && isRef(link.from) && isRef(link.to) && isKey(link.edge))) bad('expected a relation between two records');
    if (!optional(shape.to, to => shape.type === 'dimension' || isMap(to) && known(to.sheet) && optional(to.at, isAt))) bad('expected another sheet');
    if (!optional(shape.field, isField)) bad('expected a field of a record');
    if (!optional(shape.sheets, list => Array.isArray(list) && list.length === shape.points?.length && list.every(known))) bad('expected a sheet for every step');
  }
  function checkSheet(sheet, seen) {
    if (!isMap(sheet) || !isKey(sheet.id) || seen.has(sheet.id) || !views.includes(sheet.kind) || !optional(sheet.name, isText) || !optional(sheet.side, value => sides.includes(value))) {
      fail('INVALID_DRAWING', 'Expected sheets with a unique ID, a name and a kind');
    }
    seen.add(sheet.id);
    if (!optional(sheet.level, isNumber) || !optional(sheet.height, isSize) || !optional(sheet.depth, isSize) || !optional(sheet.line, line(2)) ||
        !optional(sheet.base, base => isMap(base) && isAsset(base.asset) && isAt(base.at) && isSize(base.width) &&
          optional(base.opacity, value => Number.isFinite(value) && value >= 0 && value <= 1))) {
      fail('INVALID_DRAWING', 'Expected valid measures of sheet ' + sheet.id);
    }
  }
  function check(drawing) {
    if (drawing === undefined) return;
    if (!isMap(drawing) || !optional(drawing.of, isRef) || !units.includes(drawing.unit) ||
        !optional(drawing.component, value => typeof value === 'boolean') || !optional(drawing.category, isKey) || !optional(drawing.relation, isKey) ||
        !optional(drawing.grid, grid => isMap(grid) && isSize(grid.step) && optional(grid.snap, value => typeof value === 'boolean'))) {
      fail('INVALID_DRAWING', 'Expected a unit and valid settings');
    }
    const { sheets = [], shapes: list = [] } = drawing, known = new Set(), seen = new Set();
    if (!Array.isArray(sheets) || sheets.length > limits.sheets) fail('INVALID_DRAWING', 'Expected at most ' + limits.sheets + ' sheets');
    for (const sheet of sheets) checkSheet(sheet, known);
    if (!Array.isArray(list) || list.length > limits.shapes) fail('INVALID_DRAWING', 'Expected at most ' + limits.shapes + ' shapes');
    for (const [i, shape] of list.entries()) checkShape(shape, known, seen, 'Shape ' + (i + 1));
  }
  // Splits the shapes from the article after the header.
  function read(header, body) {
    if (!isMap(header.drawing)) return body;
    const open = /^```lore-drawing\r?\n/.exec(body);
    if (!open) return body;
    if (header.drawing.shapes !== undefined) fail('INVALID_DRAWING', 'Expected the shapes in one place');
    const rest = body.slice(open[0].length), end = /(?:^|(?<=\n))```(?:\r?\n|$)/.exec(rest);
    if (!end) fail('INVALID_DRAWING', 'Expected the end of the shapes');
    header.drawing.shapes = rest.slice(0, end.index).split('\n').flatMap((text, i) => {
      if (!text.trim()) return [];
      try { return [JSON.parse(text)]; } catch { fail('INVALID_DRAWING', 'Shape ' + (i + 1) + ': expected one JSON object per line'); }
    });
    return rest.slice(end.index + end[0].length);
  }
  function write(header) {
    if (!isMap(header.drawing)) return { header, block: '' };
    const { shapes: list = [], ...drawing } = header.drawing;
    return { header: { ...header, drawing }, block: fence + list.map(shape => JSON.stringify(shape) + '\n').join('') + '```\n' };
  }
  return { check, read, write };
}

// Every picture a drawing lies on or shows.
const list = value => Array.isArray(value) ? value : [];
const bases = drawing => [...list(drawing?.sheets).flatMap(sheet => sheet?.base?.asset ? [sheet.base.asset] : []),
  ...list(drawing?.shapes).flatMap(shape => shape?.type === 'picture' && shape.asset ? [shape.asset] : [])];
const isDrawing = header => header?.kind === 'sheet' && isMap(header.drawing);

module.exports = { create, bases, isDrawing, units, limits };
