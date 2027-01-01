// Dashboard data over the scoped index. Runs inside the session worker.
const { z } = require('zod');
const { isId, isMap, splitPath, childField, compareDecimal } = require('../v2/value.cjs');
const { readScope, continuation, fail } = require('../query/access.cjs');
const { projection, resolveCohort, validateFilter, scanLimit } = require('../query/cohort.cjs');
const { summaries } = require('../query/page.cjs');

const recordLimit = 20000;
const id = z.string().max(128).refine(isId);
const ref = z.strictObject({ project: id, id });
const field = z.string().min(1).max(512);
const columns = z.array(field).max(12).optional();
const count = z.int().min(0).max(1000);
const data = z.strictObject({ category: id, cohort: id.optional() });
const connector = z.strictObject({ connector: id });
const common = {
  id, title: z.string().max(200).optional(), predicate: z.unknown().optional(),
  refresh: z.int().min(5).max(86400).optional(), ttl: z.int().min(1).max(86400).optional(),
  grid: z.strictObject({ x: count, y: count, w: count, h: count }).optional(),
  threshold: z.strictObject({ warn: z.number().optional(), critical: z.number().optional(), below: z.boolean().optional() }).optional(),
  destination: z.union([z.strictObject({ sheet: ref }), z.strictObject({ ref })]).optional(),
  actions: z.array(z.strictObject({ provider: id, actionId: id })).max(20).optional()
};
const widget = (kind, binding, fields = {}) => z.strictObject({ ...common, kind: z.literal(kind), binding, ...fields });
const widgetSchema = z.union([
  widget('count', data),
  widget('list', data, { columns, sort: z.strictObject({ field, descending: z.boolean().optional() }).optional() }),
  widget('list', connector),
  widget('sum', data, { field, group: field.optional() }),
  widget('status', data, { group: field }),
  widget('trend', data, { date: field, interval: z.enum(['day', 'week', 'month', 'year']).optional(),
    field: field.optional(), group: field.optional() }),
  widget('graph', data),
  widget('approvals', data, { field, pending: z.array(z.string().max(256)).min(1).max(20), columns,
    decisions: z.strictObject({ approve: z.string().max(256), reject: z.string().max(256) }).optional() }),
  widget('approvals', z.strictObject({ outbox: z.literal(true) }))
]);

function parseWidget(input) {
  const result = widgetSchema.safeParse(input);
  if (!result.success || Buffer.byteLength(JSON.stringify(input)) > 16 * 1024) fail('INVALID_QUERY');
  if (result.data.predicate !== undefined) validateFilter(result.data.predicate);
  return result.data;
}

// Money must not drift: add integers scaled to the widest fraction seen.
function exact(value) {
  let text = String(value);
  if (typeof value === 'number' && /e/i.test(text)) {
    text = Math.abs(value) < 1 ? value.toFixed(20).replace(/0+$/, '') : BigInt(value).toString();
  }
  const [whole, fraction = ''] = text.split('.');
  return { digits: BigInt(whole + fraction), scale: fraction.length };
}
function add(total, value) {
  const next = exact(value);
  const scale = Math.max(total.scale, next.scale);
  return { scale, digits: total.digits * 10n ** BigInt(scale - total.scale) + next.digits * 10n ** BigInt(scale - next.scale) };
}
const zero = () => ({ digits: 0n, scale: 0 });
function decimal({ digits, scale }) {
  const text = String(digits < 0n ? -digits : digits).padStart(scale + 1, '0');
  return (digits < 0n ? '-' : '') + (scale ? text.slice(0, -scale) + '.' + text.slice(-scale) : text);
}

const numeric = new Set(['integer', 'number', 'decimal']);
const builtins = { name: 'text', category: 'reference', order: 'number' };

function period(value, interval) {
  if (interval === 'week') {
    const date = new Date(value.slice(0, 10) + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    return date.toISOString().slice(0, 10);
  }
  return value.slice(0, { day: 10, month: 7, year: 4 }[interval]);
}

function level(threshold, value) {
  if (!threshold) return {};
  const passed = bound => bound !== undefined && (threshold.below ? value <= bound : value >= bound);
  return { level: passed(threshold.critical) ? 'critical' : passed(threshold.warn) ? 'warn' : 'ok' };
}

function widgetData(index, scope, input, { cursor, limit = 50 } = {}) {
  const def = parseWidget(input);
  const { category } = def.binding;
  if (!category) fail('INVALID_QUERY');
  return readScope(index, scope, context => {
    const { grant, revision, project } = context;
    const head = { id: def.id, kind: def.kind, revision };
    // Keep the definition and say why, rather than showing an empty total.
    const unavailable = reason => ({ ...head, state: 'unavailable', reason, complete: true, next: null });
    if (!grant.field('category') || !context.document(category) || index.header(category)?.kind !== 'category') {
      return unavailable('CATEGORY');
    }

    const owner = context.schema().categories.get(category);
    const fields = new Map();
    const keys = [...new Set([...def.columns ?? [], def.sort?.field, def.field, def.group, def.date]
      .filter(key => key !== undefined))];
    for (const key of keys) {
      if (Object.hasOwn(builtins, key)) {
        if (!grant.field(key)) return unavailable('FIELD');
        fields.set(key, { name: key, type: builtins[key], builtin: true });
        continue;
      }
      const [first, ...rest] = splitPath(key);
      let found = owner.fields.get(first);
      for (const part of rest) found = found && childField(found, part);
      if (!found || !grant.attribute(first)) return unavailable('FIELD');
      fields.set(key, { name: found.def.name ?? key, type: found.type, unit: found.def.unit, open: found.def.open, options: found.def.options, path: [first, ...rest] });
    }
    const type = key => fields.get(key).type;
    if ((['sum', 'trend'].includes(def.kind) && def.field && !numeric.has(type(def.field))) ||
        (def.date && !['date', 'datetime'].includes(type(def.date))) ||
        (def.group && ['list', 'map', 'composite'].includes(type(def.group)))) return unavailable('FIELD_TYPE');

    const clauses = [{ op: 'descendant-of', category }];
    if (def.predicate) clauses.push(def.predicate);
    if (def.kind === 'approvals') clauses.push({ op: 'in', field: def.field, values: def.pending });
    const filter = { op: 'all', clauses };
    const scan = projection(index, context);
    const expressions = [scan.predicate(filter)];
    if (def.binding.cohort) expressions.push(scan.selection(resolveCohort(index, context, def.binding.cohort)));
    const stored = keys.filter(key => fields.get(key).builtin || type(key) !== 'reference');
    const referenced = keys.filter(key => !stored.includes(key));
    const offset = expressions.length;
    for (const key of stored) expressions.push(scan.value(key));
    if (def.predicate) scan.seed(filter);

    const targets = new Map();
    function target(value) {
      if (!targets.has(value)) {
        const row = context.entity(value);
        targets.set(value, row ? { ref: { project, id: value },
          ...grant.field('name') && { name: index.header(value)?.name } } : null);
      }
      return targets.get(value);
    }
    const records = [];
    let after, visited = 0;
    for (;;) {
      let batch = 0;
      for (const [recordId, position, ...cells] of scan.rows(expressions, after)) {
        if (++batch > scanLimit) break;
        after = { id: recordId, position };
        if (!cells.slice(0, offset).every(Boolean)) continue;
        const values = {};
        stored.forEach((key, i) => {
          const cell = cells[offset + i];
          values[key] = typeof cell === 'string' ? JSON.parse(cell) : cell;
        });
        // References are not scalar facets. Read them from the header and
        // reveal only a permitted local target.
        if (referenced.length) {
          const header = index.header(recordId);
          for (const key of referenced) {
            const value = fields.get(key).path.reduce((node, part) => node?.[part], header.attributes);
            values[key] = isMap(value) && value.project === project ? target(value.id) : typeof value === 'string' && fields.get(key).open ? value : null;
          }
        }
        records.push({ id: recordId, values });
      }
      visited += Math.min(batch, scanLimit);
      if (batch <= scanLimit) break;
      // A partial scan is never presented as a total.
      if (visited >= recordLimit) return unavailable('TOO_LARGE');
    }

    const described = Object.fromEntries(keys.map(key => {
      const { name, type, unit, options } = fields.get(key);
      return [key, { name, type, ...unit && { unit }, ...options && {
        options: options.map(o => typeof o === 'string' ? { key: o, label: o } : { key: o.key, label: o.name ?? o.key }) } }];
    }));
    const result = { ...head, state: 'ok', total: records.length, complete: true, next: null, fields: described };

    function group(value, key) {
      if (value === undefined || value === null) return { key: null, label: null };
      if (type(key) === 'reference' && value.ref) return { key: value.ref.id, label: value.name ?? value.ref.id };
      if (key === 'category') return { key: value, label: index.header(value)?.name ?? value };
      return { key: value, label: described[key].options?.find(o => o.key === value)?.label ?? String(value) };
    }
    // Declared enum options first and in order, then observed keys, missing last.
    function buckets(rows, key, sumField) {
      const found = new Map();
      const entry = item => {
        if (!found.has(item.key)) found.set(item.key, { ...item, count: 0, ...sumField && { total: zero() } });
        return found.get(item.key);
      };
      for (const { values } of rows) {
        const bucket = entry(group(values[key], key));
        bucket.count++;
        if (sumField && values[sumField] !== null) bucket.total = add(bucket.total, values[sumField]);
      }
      const declared = (described[key].options ?? []).map(o => o.key);
      const rank = bucket => bucket.key === null ? Infinity : declared.includes(bucket.key) ? declared.indexOf(bucket.key) : declared.length;
      return [...found.values()].sort((a, b) => rank(a) - rank(b) || String(a.label).localeCompare(String(b.label)))
        .map(({ total, ...bucket }) => total ? { ...bucket, sum: decimal(total) } : bucket);
    }
    function capped(list, max, latest) {
      if (list.length <= max) return list;
      result.truncated = true;
      return latest ? list.slice(-max) : list.slice(0, max);
    }
    const sumOf = rows => decimal(rows.reduce((total, { values }) =>
      values[def.field] === null ? total : add(total, values[def.field]), zero()));
    const amounts = () => {
      result.missing = records.filter(r => r.values[def.field] === null).length;
      result.sum = sumOf(records);
      if (described[def.field].unit) result.unit = described[def.field].unit;
    };

    if (def.kind === 'count') return Object.assign(result, level(def.threshold, records.length));
    if (def.kind === 'sum') {
      amounts();
      if (def.group) {
        const all = buckets(records, def.group, def.field);
        // Enumerated groups stay visible at zero.
        for (const option of described[def.group].options ?? []) {
          if (!all.some(b => b.key === option.key)) all.push({ ...option, count: 0, sum: '0' });
        }
        result.buckets = capped(all, 100);
      }
      return Object.assign(result, level(def.threshold, Number(result.sum)));
    }
    if (def.kind === 'status') {
      const all = buckets(records, def.group);
      const options = described[def.group].options;
      if (options) {
        const rest = all.filter(b => !options.some(o => o.key === b.key));
        result.buckets = capped([...options.map(o => all.find(b => b.key === o.key) ?? { ...o, count: 0 }), ...rest], 100);
      } else result.buckets = capped(all, 100);
      return result;
    }
    if (def.kind === 'trend') {
      const periods = new Map();
      result.undated = 0;
      for (const record of records) {
        const date = record.values[def.date];
        if (typeof date !== 'string') { result.undated++; continue; }
        const key = period(date, def.interval ?? 'month');
        if (!periods.has(key)) periods.set(key, []);
        periods.get(key).push(record);
      }
      if (def.field) amounts();
      result.buckets = capped([...periods].sort(([a], [b]) => a < b ? -1 : 1).map(([key, rows]) => ({
        key, count: rows.length, ...def.field && { sum: sumOf(rows) },
        ...def.group && { groups: capped(buckets(rows, def.group, def.field), 20) }
      })), 120, true);
      return result;
    }

    // list, graph and approvals share one paged row shape.
    if (def.sort) {
      const { field: key, descending } = def.sort;
      const text = value => String(value?.name ?? value?.ref?.id ?? value);
      records.sort((a, b) => {
        const x = a.values[key], y = b.values[key];
        if (x === null || y === null) return (x === null) - (y === null);
        const order = numeric.has(type(key)) ? compareDecimal(x, y) : text(x).localeCompare(text(y));
        return descending ? -order : order;
      });
    }
    const size = Math.min(100, limit);
    const resume = continuation(context, ['widget', def, size], cursor);
    const start = resume.state?.offset ?? 0;
    const summarize = summaries(context);
    const shown = [...def.columns ?? [], ...def.kind === 'approvals' ? [def.field] : []];
    result.items = records.slice(start, start + size).map(record => ({
      ...summarize(record.id),
      ...shown.length && { values: Object.fromEntries(shown.map(key => [key, record.values[key]])) }
    }));
    if (start + size < records.length) {
      result.next = resume.next({ offset: start + size });
      result.complete = false;
    }
    return Object.assign(result, level(def.threshold, records.length));
  }, cursor, 'graph');
}

function sheetWidgets(header) {
  const list = header.view?.widgets;
  return (Array.isArray(list) ? list.slice(0, 100) : []).map(definition => {
    try { return parseWidget(definition); }
    catch { return { id: definition?.id ?? null, error: 'INVALID_WIDGET', definition }; }
  });
}
const isDashboard = header => header?.kind === 'sheet' && header.view?.mode === 'dashboard';

function dashboards(index, scope, cursor) {
  return readScope(index, scope, context => {
    const { grant, project, db, revision } = context;
    const resume = continuation(context, ['dashboards'], cursor);
    const items = [];
    let next = null, after = resume.state?.after ?? '';
    if (grant.field('view')) {
      const rows = db.prepare(`SELECT id,name FROM documents INDEXED BY kinds
        WHERE project=? AND kind='sheet' AND id>? AND header->>'$.view.mode'='dashboard' ORDER BY id LIMIT 201`)
        .all(project, after);
      for (const row of rows) {
        if (items.length === 100) { next = resume.next({ after }); break; }
        after = row.id;
        if (context.document(row.id)) items.push({ ref: { project, id: row.id }, ...grant.field('name') && { name: row.name } });
      }
      if (!next && rows.length === 201) next = resume.next({ after });
    }
    return { items, next, complete: !next, revision };
  }, cursor);
}

function dashboard(index, scope, target) {
  return readScope(index, scope, context => {
    const { grant, project, revision } = context;
    const header = target.project === project && grant.field('view') && context.document(target.id) && index.header(target.id);
    if (!header || !isDashboard(header)) fail('NOT_FOUND');
    return { ref: target, ...grant.field('name') && { name: header.name }, widgets: sheetWidgets(header), revision };
  });
}

// The version a command's subject must still have when it is confirmed.
function documentVersion(index, scope, target) {
  return readScope(index, scope, context => {
    if (target.project !== context.project || !context.document(target.id)) fail('NOT_FOUND');
    const row = context.db.prepare('SELECT hash FROM documents WHERE id=?').get(target.id);
    return { version: row.hash, revision: context.revision };
  });
}

module.exports = { widgetData, dashboards, dashboard, documentVersion, parseWidget, level };
