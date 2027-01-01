const { lead } = require('../../core/v2/texts.cjs');
// Shared vocabulary for the bundled examples. A presentation binds a layout to
// field keys, so renaming a category or a field label never changes the page.
const text = (key, name, more) => ({ key, name, type: 'text', ...more });
const field = (key, name, type, more) => ({ key, name, type, ...more });
const choice = (key, name, options, more) => ({ key, name, type: 'enum',
  options: options.map(option => typeof option === 'string' ? { key: option.toLowerCase().replaceAll(' ', '-'), name: option } : option), ...more });

function project(id, name, body, graph, modules = []) {
  const docs = [{ lore: 2, kind: 'project', id, name, modules, ...(graph && { graph }), body }];
  let edges = 0;
  const add = (kind, itemId, title, data = {}, article = '') => {
    docs.push({ lore: 2, kind, id: itemId, name: title, ...data, body: article });
    return itemId;
  };
  return {
    docs,
    ref: target => ({ project: id, id: target }),
    category: (itemId, title, data) => add('category', itemId, title, data),
    type: (itemId, title, attributes, data) => add('type', itemId, title, { attributes, ...data }),
    relation: (itemId, title, data) => add('relation', itemId, title, data),
    // Where things stand in the panel: [id, name, kind, { of, parent }] and the
    // documents inside. Call it last, when everything is there.
    folders: list => {
      docs[0].folders = list.map(([folderId, name, kind, more]) => ({ id: folderId, name, kind, ...more }));
      for (const [folderId, , , , held = []] of list) for (const itemId of held) docs.find(doc => doc.id === itemId).folder = folderId;
    },
    sheet: (itemId, title, order, view, placements = [], links = []) => add('sheet', itemId, title, { order,
      view: { layout: 'manual', ...view },
      placements: placements.map(([target, x, y], i) => ({ id: 'place-' + (i + 1), ref: { project: id, id: target }, x, y })), links }),
    // Shapes are written short: [sheet, type, id, geometry]. A line that names
    // two records is the relation which already stands between them.
    drawing: (itemId, title, order, { of, road, ...drawing }, shapes) => add('sheet', itemId, title, { order, view: { mode: 'drawing', layout: 'manual' },
      drawing: { ...(of && { of: { project: id, id: of } }), ...drawing, shapes: shapes.map(([sheet, type, shapeId, { ref, link, field: bound, ...rest }]) => {
        const to = target => ({ project: id, id: target }), edge = link && docs.find(doc => doc.id === link[0]).relations.find(item => item.target.id === link[1] && (!road || item.type === road));
        return { id: shapeId, type, ...(sheet && { sheet }), ...rest, ...(ref && { ref: to(ref) }), ...(link && { link: { from: to(link[0]), to: to(link[1]), edge: edge.id } }),
          ...(bound && { field: { ref: to(bound[0]), path: [bound[1]] } }) };
      }) } }),
    plan: (itemId, title, tasks) => add('plan', itemId, title, { tasks: tasks.map(([taskId, name, owner, status, due, requires = [], targets = []]) =>
      ({ id: taskId, title: name, owner, status, due, ...(requires.length && { requires }),
        ...(targets.length && { targets: targets.map(target => ({ project: id, id: target })) }) })) }),
    entity: (itemId, title, category, { links = [], ...data } = {}, article = '') => {
      // Steps and skills show their notes on the page of the process. Everything
      // else opens with a short description, and longer texts follow it.
      const { description, body } = data.step || data.progression ? { body: article } : lead(article);
      return add('entity', itemId, title, {
      category, ...description && { description }, ...data,
      ...(links.length && { relations: links.map(([type, target, attributes = {}, weight = 2]) =>
        ({ id: 'edge-' + ++edges, type, target: { project: id, id: target }, weight, attributes })) })
      }, body);
    }
  };
}

function database(p) {
  p.category('cat-database', 'Databases', { color: '#73cdb5', shape: 'hexagon', symbol: 'database',
    attributes: [text('engine', 'Engine'), text('host', 'Host')],
    presentation: { kind: 'profile', subtitle: 'engine', facts: ['host'] } });
  p.category('cat-table', 'Tables', { color: '#77c8ef', shape: 'square', symbol: 'table-2', renderer: 'table', children: 'rows', allowedChildren: ['cat-column'],
    attributes: [text('purpose', 'Purpose')],
    presentation: { kind: 'table', rows: 'cat-column', noun: 'column', columns: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'sqlType', label: 'Type', type: 'sql', origin: 'cat-column' },
      { key: 'primaryKey', label: 'Key', type: 'key', origin: 'cat-column' },
      { key: 'nullable', label: 'Nullable', type: 'boolean', origin: 'cat-column' },
      { key: 'defaultValue', label: 'Default', type: 'text', origin: 'cat-column' },
      { key: 'rel-references', label: 'References', type: 'relation' },
      { key: 'note', label: 'Note', type: 'text', origin: 'cat-column' }] } });
  p.category('cat-column', 'Columns', { color: '#80d6ad', symbol: 'columns-3', attributes: [
    text('sqlType', 'SQL type', { default: 'text' }), field('primaryKey', 'Primary key', 'boolean', { default: false }),
    field('nullable', 'Nullable', 'boolean', { default: false }), text('defaultValue', 'Default'), text('note', 'Note')],
    presentation: { kind: 'column', type: 'sqlType', primaryKey: 'primaryKey', nullable: 'nullable',
      default: 'defaultValue', note: 'note', references: 'rel-references' } });
  p.relation('rel-references', 'references', { source: 'cat-column', target: 'cat-column', attributes: [
    choice('onDelete', 'On delete', ['Restrict', 'Cascade', 'Set null'])] });
  const table = (id, title, parent, purpose, columns, article = '', data = {}) => {
    p.entity(id, title, 'cat-table', { parent, attributes: { purpose }, ...data }, article);
    columns.forEach(([name, sqlType, more = {}], i) => {
      const { to, onDelete = 'restrict', pk, ...attributes } = more;
      p.entity(id.replace('tbl', 'col') + '-' + name.replaceAll('_', '-'), name, 'cat-column', {
        parent: id, order: i + 1,
        attributes: { sqlType, ...(pk && { primaryKey: true }), ...attributes },
        ...(to && { links: [['rel-references', 'col-' + to.replace('.', '-').replaceAll('_', '-'), { onDelete }]] })
      });
    });
  };
  return { table };
}

function api(p) {
  p.type('type-parameter', 'Parameter', [text('name', 'Name', { required: true }),
    choice('in', 'In', ['Path', 'Query', 'Header', 'Cookie'], { default: 'query' }), text('type', 'Type', { default: 'string' }),
    field('required', 'Required', 'boolean', { default: false }), text('description', 'Description')]);
  p.type('type-body-field', 'Body field', [text('name', 'Name', { required: true }), text('type', 'Type', { default: 'string' }),
    field('required', 'Required', 'boolean', { default: false }), text('description', 'Description')]);
  p.type('type-request', 'Request body', [text('contentType', 'Content type', { default: 'application/json' }),
    field('fields', 'Fields', 'list', { items: 'type-body-field' }), text('example', 'Example')]);
  p.type('type-response', 'Response', [field('status', 'Status', 'integer', { required: true, min: 100, max: 599 }),
    text('title', 'Title'), text('headers', 'Headers'), field('fields', 'Fields', 'list', { items: 'type-body-field' }), text('example', 'Example')]);
  p.category('cat-endpoint', 'API methods', { color: '#7bc5f6', shape: 'square', symbol: 'braces', attributes: [
    choice('method', 'Method', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map(key => ({ key, name: key })), { default: 'GET' }),
    text('path', 'Path'), text('auth', 'Authorization'), field('parameters', 'Parameters', 'list', { items: 'type-parameter' }),
    field('request', 'Request body', 'type-request'), field('responses', 'Responses', 'list', { items: 'type-response' })],
    presentation: { kind: 'endpoint', method: 'method', path: 'path', auth: 'auth', parameters: 'parameters',
      request: 'request', responses: 'responses' } });
  const json = value => JSON.stringify(value, null, 2);
  const fields = rows => rows.map(([name, type, required, description]) => ({ name, type, required, description }));
  const endpoint = (id, title, parent, method, path, spec, article) => p.entity(id, title, 'cat-endpoint', {
    parent, order: spec.order, links: spec.links,
    attributes: { method, path, ...(spec.auth && { auth: spec.auth }),
      parameters: (spec.parameters ?? []).map(([name, where, type, required, description]) => ({ name, in: where, type, required, description })),
      ...(spec.request && { request: { contentType: 'application/json', fields: fields(spec.request.fields), example: json(spec.request.example) } }),
      responses: spec.responses.map(({ fields: rows, example, ...response }) => ({ ...response,
        ...(rows && { fields: fields(rows) }), ...(example !== undefined && { example: json(example) }) })) }
  }, article);
  return { endpoint };
}

// A process anyone can step through: named steps, typed answers, saved branches.
function processes(p, names = {}) {
  p.category('cat-process', names.many ?? 'Processes', { role: 'scenario', color: '#7f9bff', symbol: 'workflow', allowedChildren: ['cat-step'],
    attributes: names.attributes ?? [], ...(names.presentation && { presentation: names.presentation }) });
  p.category('cat-step', 'Steps', { role: 'step', color: '#8f96ab', symbol: 'bolt', attributes: names.step ?? [] });
  p.relation('rel-then', 'Then', { role: 'transition', source: 'cat-step', target: 'cat-step' });
  // Each step: [key, name, step data, [[target, outcome, extra]], entity data, article]
  const process = (id, title, { scenario = {}, ...data }, steps, article) => {
    p.entity(id, title, 'cat-process', { ...data, scenario }, article);
    steps.forEach(([key, name, step, next = [], extra = {}, text = ''], order) => p.entity(id + '-' + key, name, 'cat-step', {
      parent: id, order, step, ...extra,
      ...(next.length && { relations: next.map(([target, outcome, more], i) => ({ id: 'then-' + (i + 1), type: 'rel-then',
        target: p.ref(id + '-' + target), weight: 1, ...(outcome && { outcome }), ...more })) })
    }, text));
  };
  return { process };
}
function trees(p, many = 'Skill trees', one = 'Skills', attributes = []) {
  p.category('cat-tree', many, { role: 'tree', color: '#59c7a7', symbol: 'trending-up', allowedChildren: ['cat-rank'] });
  p.category('cat-rank', one, { role: 'rank', color: '#e2a55e', symbol: 'sparkles', attributes });
  p.relation('rel-needs', 'Needs', { role: 'prerequisite', source: 'cat-rank', target: 'cat-rank',
    attributes: [field('rank', 'Rank', 'integer', { min: 1, default: 1 })] });
  // Each skill: [key, name, max rank, cost, [[needed key, rank]], what it gives, { size, ...entity data }]
  const tree = (id, title, points, skills, article, data) => {
    p.entity(id, title, 'cat-tree', { ...data, progression: { points, subjectCategory: 'cat-hero', ...data?.progression } }, article);
    skills.forEach(([key, name, maxRank, cost, needs, gives, { size, ...extra } = {}], order) => p.entity(id + '-' + key, name, 'cat-rank', {
      parent: id, order, ...extra, progression: { maxRank, cost, ...(size && { size }) },
      links: needs.map(([need, rank]) => ['rel-needs', id + '-' + need, { rank }])
    }, gives));
  };
  return { tree };
}

module.exports = { processes, trees, project, database, api, text, field, choice };
