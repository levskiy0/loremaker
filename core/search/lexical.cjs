const { z } = require('zod');
const { isId } = require('../v2/value.cjs');
const { sha } = require('../v2/recovery.cjs');
const { readScope, continuation, compileScope, fail } = require('../query/access.cjs');
const { summaries } = require('../query/page.cjs');
const { terms, tokens, fold } = require('./terms.cjs');

const searchFields = {
  targets: z.array(z.string().refine(isId)).max(100).optional(),
  text: z.string().max(8256).optional(), category: z.string().refine(isId).optional(),
  tags: z.array(z.string().min(1).max(256)).max(32).optional(),
  limit: z.int().positive().optional(), cursor: z.string().max(128).nullable().optional()
};
const schema = z.strictObject(searchFields);
const tooLong = word => Array.from(word).length > 128;

// Validate the caller's text independently of the search syntax. Technical
// names form one group of words. They can match as a unit or via all their
// parts. Ordinary question words contribute independently to ranking.
function parse(text) {
  const raw = text.split(/\s+/u);
  const { exact, parts } = terms(text);
  if (!text.isWellFormed() || text.includes('\0') || raw.length > 32 || raw.some(tooLong) ||
      parts.length > 32 || parts.some(tooLong)) fail('INVALID_QUERY');
  const groups = [...tokens(text)];
  // A qualified identifier inside a question outranks a near-identical
  // sentence about another product or column. Probe these keys first.
  const identifiers = new Set(groups.map(g => g.exact).filter(word =>
    /[._/-]/u.test(word) || /\p{L}/u.test(word) && /\p{N}/u.test(word)));
  const words = [...new Set([...identifiers, ...groups.map(g => g.exact), ...parts])];
  const prefix = groups.length === 1 && groups[0].exact === exact;
  return { exact, groups, words, prefix, identifiers };
}

// FTS only sees literal quoted words and our own operators. SQL inputs,
// including the complete MATCH expression, are always bound parameters.
function expression({ groups, prefix }) {
  const quote = word => '"' + word.replaceAll('"', '""') + '"';
  return groups.map(({ parts, exact }) => {
    const split = parts.map(quote).join(' AND ');
    if (/[._/-]/u.test(exact)) return '(' + split + ')';
    const plain = quote(exact) + (prefix ? '*' : '');
    return parts.length === 1 ? plain : '(' + plain + ' OR (' + split + '))';
  }).join(' OR ');
}

// Membership is checked in SQL before LIMIT, frequency collection or
// projection. Broad grants use the worker's revision-bound TEMP selection.
const seekLimit = 4096;

function filters(context, q) {
  const { db, grant, project } = context;
  const where = [], args = [];
  let selection = context.scoped ? 'temp.permitted e' : 'entities e';
  if (!context.scoped) {
    where.push('e.project=?');
    args.push(project);
  }
  if (q.category !== undefined) {
    where.push('e.category=?');
    args.push(q.category);
  }
  // Apply relation target constraints before browsing, ranking or computing
  // a continuation. Never filter an already paginated result in the renderer.
  if (q.targets && !q.targets.includes('entity')) {
    if (!grant.field('category')) return;
    const categories = q.targets.filter(id => id !== 'project' && grant.category(id) && context.document(id));
    if (!categories.length) return;
    where.push('e.category IN (SELECT category FROM ancestry WHERE project=? AND ancestor IN (SELECT value FROM json_each(?)))');
    args.push(project, JSON.stringify(categories));
  }
  // Probe the structural indexes alone, before adding any tag checks.
  // The join decision must be independent of the per-passage result cap.
  let narrow = grant.direct;
  if (!narrow && (context.scoped || q.category)) {
    const probe = 'SELECT 1 FROM ' + selection + (where.length ? ' WHERE ' + where.join(' AND ') : '');
    narrow = !db.prepare(probe + ' LIMIT 1 OFFSET ?').get(...args, seekLimit);
  }
  if (q.tags?.length) {
    // Keep the entity-first lookup on small grants. For multiple tags on
    // broad grants, raw counts can prove a tag is rare, but cannot prove
    // it is common among permitted entities.
    const tags = [...new Set(q.tags)];
    const intersect = context.scoped && !narrow && tags.length > 1;
    let seed, smallest = seekLimit + 1;
    const scoped = !intersect && (context.scoped || q.category);
    const join = scoped ? ' CROSS JOIN ' + selection + ' ON e.id=t.id' : '';
    const membership = scoped && where.length ? ' AND ' + where.join(' AND ') : '';
    const probe = narrow
      ? db.prepare('SELECT 1 FROM tags INDEXED BY tagged WHERE project=? AND tag=? LIMIT 1')
      : db.prepare('SELECT count(*) AS n FROM (SELECT 1 FROM tags t INDEXED BY tagged' + join +
          ' WHERE t.project=? AND t.tag=?' + membership + ' LIMIT ?)');
    for (const tag of tags) {
      if (narrow) {
        if (!probe.get(project, tag)) return;
        continue;
      }
      const { n } = probe.get(project, tag, ...(scoped ? args : []), smallest);
      if (!n) return;
      if (n < smallest) { seed = tag; smallest = n; }
    }
    if (seed) {
      narrow = true;
      selection = 'tags seed INDEXED BY tagged CROSS JOIN ' + selection + ' ON e.id=seed.id';
      where.push('seed.project=? AND seed.tag=?');
      args.push(project, seed);
    }
    const hasTag = 'EXISTS (SELECT 1 FROM tags t WHERE t.project=? AND t.id=e.id AND t.tag=?)';
    const structural = where.slice();
    const values = args.slice();
    for (const tag of tags) {
      if (tag === seed) continue;
      where.push(hasTag);
      args.push(project, tag);
    }
    if (intersect && !seed) {
      // Every raw list is long and may be almost entirely denied. Seek
      // memberships from the permitted side once, before passage probes.
      const from = ' FROM ' + selection + ' WHERE ';
      const matches = db.prepare('SELECT e.id' + from + where.join(' AND ') + ' LIMIT ?')
        .all(...args, seekLimit + 1);
      if (!matches.length) return;
      if (matches.length <= seekLimit) {
        // A small intersection alone must not switch the capped window
        // from term order to ID order. At least one tag must itself be rare.
        const broad = db.prepare('SELECT 1' + from + [...structural, hasTag].join(' AND ') + ' LIMIT 1 OFFSET ?');
        if (tags.some(tag => !broad.get(...values, project, tag, seekLimit))) {
          return { selection, where: ['e.id IN (SELECT value FROM json_each(?))'],
            args: [JSON.stringify(matches.map(row => row.id))], narrow: true };
        }
      }
    }
  }
  return { selection, where, args, narrow };
}

function browse(context, q, after) {
  const plan = filters(context, q);
  if (!plan) return [];
  const { selection, where, args } = plan;
  if (after) {
    where.push('(e.position,e.id)>(?,?)');
    args.push(after.position, after.id);
  }
  const rows = context.db.prepare('SELECT e.id,e.position FROM ' + selection + ' ' +
    (where.length ? 'WHERE ' + where.join(' AND ') : '') +
    ' ORDER BY e.position,e.id LIMIT ?').all(...args, q.limit + 1);
  return rows.map(({ id, position }) => ({ id, position, rank: 0, heading: null }));
}

// Score only a bounded window of permitted passages. FTS5's built-in
// bm25() uses the *entire* table for IDF and average length, including
// forbidden rows, and can walk every occurrence of a common term. Use
// BM25 (k1=1.2, b=0.75) over this window identically for both engines.
function rank(matches, words) {
  const frequency = new Map();
  let total = 0;
  for (const row of matches) {
    total += row.length;
    for (const term of row.counts.keys()) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  }
  const average = total / matches.length || 1;
  const best = new Map();
  for (const row of matches) {
    let score = 0;
    for (const [term, tf] of row.counts) {
      const df = frequency.get(term);
      const idf = Math.log(1 + (matches.length - df + 0.5) / (df + 0.5));
      score += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * row.length / average));
    }
    row.rank = row.tier * 100 + score / (words.length || 1);
    const previous = best.get(row.id);
    if (!previous || row.rank > previous.rank) best.set(row.id, row);
  }
  return [...best.values()].sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : 1));
}

// Keep excerpts as original plain text. Render them with textContent,
// never innerHTML. No highlighting markup or raw FTS snippet directives.
function excerpt(text, offset) {
  let start = Math.max(0, offset - 72);
  if (start && /[\uDC00-\uDFFF]/.test(text[start])) start--;
  return Array.from(text.slice(start, start + 640)).slice(0, 320).join('');
}

function evaluate(row, query) {
  const text = Buffer.from(row.value).toString('utf8');
  const { exact, groups, words, prefix } = query;
  const counts = new Map();
  let length = 0, offset, full, partial, identifier;
  const normalized = fold(text.trim());
  const whole = normalized === exact;
  for (const token of tokens(text)) {
    if (token.exact === exact) full ??= token.offset;
    if (query.identifiers.has(token.exact)) identifier ??= token.offset;
    if (token.parts.length > 1 && words.includes(token.exact)) {
      counts.set(token.exact, (counts.get(token.exact) ?? 0) + 1);
      offset ??= token.offset;
    }
    if (prefix && token.exact.startsWith(exact)) partial ??= token.offset;
    for (let i = 0; i < token.parts.length; i++) {
      const word = token.parts[i];
      length++;
      if (prefix && word.startsWith(exact)) partial ??= token.offsets[i];
      if (!words.includes(word)) continue;
      counts.set(word, (counts.get(word) ?? 0) + 1);
      offset ??= token.offsets[i];
    }
  }
  const split = groups.some(group => counts.has(group.exact) || group.parts.every(word => counts.has(word)));
  if (!whole && full === undefined && !split && partial === undefined) return;
  const { kind, id, field, part, heading } = row;
  let tier = 0;
  if (whole && kind === 'id') tier = 10;
  else if (kind !== 'body' && (whole || query.identifiers.has(normalized))) tier = kind === 'heading' ? 8 : 9;
  else if (identifier !== undefined) tier = 7;
  else if (whole) tier = 6;
  else if (split || full !== undefined) tier = kind === 'body' ? 2 : kind === 'heading' ? 4 : 5;
  else tier = 1;
  return { id, kind, field, part, heading, source: row.rowid,
    excerpt: excerpt(text, full ?? identifier ?? offset ?? partial ?? 0), tier, counts, length };
}

function retrieve(context, q, query, fts5) {
  const { db, project, grant } = context;
  const plan = filters(context, q);
  if (!plan) return { rows: [], truncated: false };
  const { selection, where, args, narrow } = plan;
  const found = [], visited = new Set();
  let truncated = false, bytes = 0;
  const cap = 256;
  function collect(source, condition, bindings, limit) {
    const tables = narrow ? selection + ' CROSS JOIN ' + source : source + ' CROSS JOIN ' + selection;
    const sql = 'SELECT s.rowid,s.id,s.kind,s.field,s.part,s.heading,s.value FROM ' + tables +
      ' WHERE ' + [condition, ...where].join(' AND ') + ' LIMIT ?';
    let n = 0;
    for (const row of db.prepare(sql).iterate(...bindings, ...args, limit + 1)) {
      if (++n > limit || visited.size === 512 || bytes >= 2 * 1024 * 1024) {
        truncated = true;
        break;
      }
      if (visited.has(row.rowid)) continue;
      visited.add(row.rowid);
      bytes += row.value.length;
      const match = evaluate(row, query);
      if (match) found.push(match);
    }
    return n;
  }
  function key(term, limit, prefix = false) {
    const columns = narrow ? 'postings p INDEXED BY posting_source'
      : prefix && !grant.allFields ? 'postings p INDEXED BY posting_field' : 'postings p';
    const source = columns + ' CROSS JOIN passages s ON s.rowid=p.source';
    const condition = ['p.project=?', 'p.id=e.id', prefix ? 'p.term>? AND p.term<?' : 'p.term=?'];
    const bindings = [project, term];
    if (prefix) bindings.push(term + '\u{10ffff}');
    if (!grant.allFields) {
      // Probe the field dimension of the covering key before any passage
      // reads. The empty field denotes the stable entity ID, always visible.
      condition.push('p.field IN (SELECT value FROM json_each(?))');
      // A term key in existing caches can name both a built-in and an
      // attribute. Resolve that ambiguity by passage kind before LIMIT.
      condition.push("((s.kind='attribute' AND p.field IN (SELECT value FROM json_each(?))) OR " +
        "(s.kind!='attribute' AND p.field IN (SELECT value FROM json_each(?))))");
      bindings.push(JSON.stringify(['', ...grant.fields, ...grant.attributes]),
        JSON.stringify(grant.attributes), JSON.stringify(['', ...grant.fields]));
    }
    const base = condition.join(' AND ');
    if (prefix) return collect(source, base, bindings, limit);
    // Reserve whole metadata and whole headings in ranking order before
    // any embedded mentions can exhaust the window. Every scan spends
    // the same budget. A negative balance means we saw the lookahead.
    limit -= collect(source, base + " AND p.priority IN (0,1) AND s.kind!='heading'", bindings, limit);
    if (limit >= 0 && grant.field('body')) {
      limit -= collect(source, base + " AND p.priority=1 AND p.field='body' AND s.kind='heading'", bindings, limit);
    }
    if (limit >= 0) collect(source, base + ' AND p.priority IN (2,3)', bindings, limit);
  }
  // An earlier entity can have hundreds of headings equal to a later ID.
  // Seek the authorized ID before it can be crowded out of the window.
  if (isId(query.exact)) {
    collect('postings p CROSS JOIN passages s ON s.rowid=p.source',
      "p.project=? AND p.term=? AND p.priority=0 AND p.field='' AND p.id=e.id AND e.id=?",
      [project, query.exact, query.exact], 1);
  }
  key(query.exact, cap);
  // A resolved ID or punctuated key is a direct lookup. Do not widen
  // it with unrelated documents containing only its component words.
  const technical = query.prefix && /[._/-]/u.test(query.exact);
  if (!found.some(row => row.tier === 10) && !(technical && found.length)) {
    const lookups = query.words.filter(word => word !== query.exact);
    for (const word of lookups) key(word, Math.floor(cap / lookups.length));
    if (fts5 && grant.field('body') && query.groups.length) {
      const source = narrow
        ? 'passages s INDEXED BY passage_source CROSS JOIN search ON search.rowid=s.rowid'
        : 'search CROSS JOIN passages s ON s.rowid=search.rowid';
      // Prefix expansion over the entire vocabulary is expensive once
      // per rowid. For a small selection check its normalized token stream
      // directly, using the rowid index and literal word boundaries.
      const literal = narrow && query.prefix && query.groups[0].parts.length === 1;
      const predicate = literal ? "instr(' ' || search.text, ' ' || ?) > 0" : 'search MATCH ?';
      collect(source, predicate + " AND s.project=? AND e.id=s.id AND s.kind='body'",
        [literal ? query.exact : expression(query), project], cap);
    }
    // SQL range bounds preserve punctuation and never treat input as LIKE.
    if (query.prefix) key(query.exact, cap, true);
  }
  return { rows: rank(found, query.words), truncated };
}

// Browse uses normal (position, ID) keysets. Ranked pages use opaque
// continuations within a bounded, deterministic result window. Exhausting
// that window leaves truncated=true, complete=false and total=null: clients
// can narrow an overly broad query without mistaking it for an exhaustive one.
function search(index, scope, input = {}, relay) {
  return readSearch(index, scope, input, undefined, relay);
}

function readSearch(index, scope, input, exact, relay) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) fail('INVALID_QUERY');
  const { cursor, ...q } = parsed.data;
  q.limit = Math.min(q.limit ?? 50, 100);
  q.text = (q.text ?? '').trim();
  const query = parse(q.text);
  return readScope(index, scope, context => {
    const { grant, db, revision } = context;
    const resume = continuation(context, ['search', q], cursor, relay);
    const allowed = grant.categories.length &&
      (q.category === undefined || grant.field('category') && grant.category(q.category)) &&
      (!q.tags?.length || grant.field('tags'));
    const offset = resume.state?.offset ?? 0;
    let rows = [], truncated = false, window;
    if (allowed && q.text) {
      const result = retrieve(context, q, query, index.generation.fts5);
      // Restoring the same Markdown restores its revision, but FTS rowids
      // can change which matches fit before the cap. Never reuse an offset
      // against a different ordered window.
      window = sha(JSON.stringify([result.truncated, result.rows.map(row => [row.id, row.rank])]));
      if (resume.state && resume.state.window !== window) fail('CURSOR_EXPIRED');
      rows = result.rows.slice(offset);
      truncated = result.truncated;
    } else if (allowed) rows = browse(context, q, resume.state?.after);
    const summary = summaries(context);
    const locate = db.prepare('SELECT path FROM documents WHERE id=?');
    const items = [];
    let bytes = 0, next = null;
    for (const row of rows) {
      const item = summary(row.id);
      if (!item) fail('INDEX_PENDING');
      item.path = grant.field('category') ? locate.get(row.id).path : null;
      item.revision = revision;
      item.rank = row.rank;
      item.heading = row.heading;
      item.excerpt = row.excerpt ?? excerpt(item.name ?? row.id, 0);
      if (row.part >= 0) item.part = row.part;
      if (row.kind === 'attribute') item.fieldPath = row.field;
      bytes += Buffer.byteLength(JSON.stringify(item));
      if (items.length === q.limit || (items.length && bytes > 1024 * 1024)) {
        const last = rows[items.length - 1];
        next = resume.next(q.text ? { offset: offset + items.length, window }
          : { after: { id: last.id, position: last.position } });
        break;
      }
      if (row.tier >= 6) exact?.add(item);
      items.push(item);
    }
    return { items, next, complete: !next && !truncated, truncated, revision,
      total: truncated || !q.text && (next || resume.state) ? null : offset + rows.length };
  }, cursor, 'search');
}

// Host-only experiment on one bounded page. A host changing principals or
// grants supplies a live scope getter. Neither settings nor model inputs
// are accepted from the public query. Do not hold a transaction across IPC.
async function rankedSearch(index, scope, input, profile, signal) {
  if (signal?.aborted) return { hits: [], candidates: [], mode: 'lexical', reason: 'cancelled' };
  const currentScope = typeof scope === 'function' ? scope : () => scope;
  const issued = compileScope(currentScope());
  const exact = new WeakSet();
  const page = readSearch(index, issued, input, exact);
  const candidates = page.items;
  const lexical = { hits: candidates, candidates, mode: 'lexical', revision: page.revision };
  if (!profile?.enabled || !input.text?.trim()) {
    if (profile?.reason) lexical.reason = profile.reason;
    return lexical;
  }
  // Compare capability fingerprints, including epoch, even for hosts
  // returning a fresh object per call. Fail closed on revocation.
  const identity = grant => readScope(index, grant, context => context.grant.key);
  const scopeKey = identity(issued);
  function current() {
    try { return index.revision === page.revision && identity(currentScope()) === scopeKey; }
    catch { return false; }
  }
  const result = await require('./rerank.cjs').rerank(candidates, input.text, {
    ...profile, current, scopeKey, exact: hit => exact.has(hit)
  }, signal);
  if (!current() || signal?.aborted) {
    return { hits: [], candidates: [], mode: 'lexical', reason: signal?.aborted ? 'cancelled' : 'stale' };
  }
  return { ...lexical, ...result };
}

// The evidence reader uses the same bounded, scoped window inside its
// transaction. Passage keys stay private to this generation of the index.
module.exports = { search, rankedSearch, searchFields, parseSearch: parse, rankedPassages: retrieve };
