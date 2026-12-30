const { z } = require('zod');
const { isDeepStrictEqual } = require('node:util');
const { isId, isMap } = require('../v2/value.cjs');
const { fail } = require('../query/access.cjs');
const { canReadDefinitions } = require('../query/definitions.cjs');
const { compileSchema } = require('../v2/schema.cjs');
const { evaluate, validateExpr, recordContext } = require('../scenarios/conditions.cjs');
const { categoryRole, edgesByRole, moduleRead, reference } = require('../scenarios/definition.cjs');

const maxNodes = 500, maxLog = 1000;
const sizes = ['small', 'notable', 'keystone'];

function reject(code, detail) {
  throw Object.assign(new Error(detail ? `${code}: ${detail}` : code), { code });
}

const whole = (value, min) => Number.isSafeInteger(Number(value)) && value !== null && value !== '' &&
  Number(value) >= min;

// Walk a saved condition for the ranks of this tree that it mentions.
function* mentioned(expr, tree) {
  if (!isMap(expr)) return;
  if (Array.isArray(expr.of)) for (const clause of expr.of) yield* mentioned(clause, tree);
  for (const side of ['left', 'right']) {
    const rank = expr[side]?.rank;
    if (rank?.tree.id === tree) {
      const other = expr[side === 'left' ? 'right' : 'left']?.value;
      const need = side === 'left' && ['gte', 'eq', 'gt'].includes(expr.op) && Number.isInteger(other)
        ? other + (expr.op === 'gt') : 0;
      yield { node: rank.node, rank: need };
    }
  }
}

// A prerequisite graph with its own rules. Link weights and sheets play no part.
function compileTree(ref, catalog) {
  const doc = ref.project === catalog.projectId ? catalog.get(ref.id) : undefined;
  if (doc?.kind !== 'entity' || categoryRole(catalog, doc.category) !== 'tree') fail('NOT_FOUND');
  const data = { ...doc.attributes, ...doc.progression };
  const points = data.points ?? 0;
  // A constellation opens from any learned neighbour, cards in their order.
  const web = data.look === 'web';
  if (!whole(points, 0)) reject('INVALID_RANK', doc.id);
  const nodes = {};
  let count = 0;
  for (const child of catalog.children(doc.id)) {
    if (categoryRole(catalog, child.category) !== 'rank') continue;
    if (++count > maxNodes) reject('TREE_LIMIT');
    const { maxRank = 1, cost = 1, field, requires } = { ...child.attributes, ...child.progression };
    if (!whole(maxRank, 1) || !whole(cost, 0) ||
        field !== undefined && (typeof field !== 'string' || field.includes('.'))) reject('INVALID_RANK', child.id);
    if (requires !== undefined && validateExpr(requires).length) reject('INVALID_EXPRESSION', child.id);
    const prerequisites = edgesByRole(catalog, child, 'prerequisite').map(edge => {
      const rank = edge.attributes?.rank ?? 1;
      if (edge.target.project !== catalog.projectId) reject('UNKNOWN_REQUIREMENT', child.id);
      if (!whole(rank, 1)) reject('INVALID_RANK', child.id);
      return { node: edge.target.id, rank: Number(rank), ...edge.group !== undefined && { group: String(edge.group) } };
    });
    nodes[child.id] = { id: child.id, name: child.name, maxRank: Number(maxRank), cost: Number(cost), prerequisites,
      ...field !== undefined && { field }, ...requires !== undefined && { requires } };
  }
  const asked = node => [...mentioned(node.requires, doc.id)];
  // Lines of a constellation run both ways, so only conditions can close a circle.
  const needs = node => web ? asked(node) : [...node.prerequisites, ...asked(node)];
  for (const node of Object.values(nodes)) {
    for (const need of [...node.prerequisites, ...asked(node)]) {
      if (!Object.hasOwn(nodes, need.node)) reject('UNKNOWN_REQUIREMENT', `${node.id} -> ${need.node}`);
      if (need.rank > nodes[need.node].maxRank) reject('IMPOSSIBLE_REQUIREMENT', `${node.id} -> ${need.node}`);
    }
  }
  const done = new Set(), path = [];
  function visit(id) {
    if (done.has(id)) return;
    if (path.includes(id)) reject('REQUIREMENT_CYCLE', [...path, id].join(' -> '));
    path.push(id);
    for (const need of needs(nodes[id])) visit(need.node);
    path.pop();
    done.add(id);
  }
  Object.keys(nodes).forEach(visit);
  return { ref, id: doc.id, name: doc.name, subjectCategory: data.subjectCategory, points: Number(points),
    ...web && { look: 'web', links: neighbours(nodes) }, nodes };
}

// Who stands beside whom, and the rank that opens the way.
function neighbours(nodes) {
  const links = new Map(Object.keys(nodes).map(id => [id, []]));
  for (const { id, prerequisites } of Object.values(nodes)) {
    for (const { node, rank } of prerequisites) {
      links.get(id).push({ node, need: rank });
      links.get(node).push({ node: id, need: 1 });
    }
  }
  return links;
}
const starts = node => !node.prerequisites.length;

// Saved state is kept per tree on the subject. A trial replaces it wholesale.
function newProgress(tree, subject, stored = {}) {
  return {
    subject, tree: tree.ref, points: stored.points ?? tree.points, ranks: { ...stored.ranks },
    milestones: [...stored.milestones ?? []], commands: [...stored.commands ?? []], history: [...stored.history ?? []]
  };
}

// An earned rank, else the bound attribute of the subject, else zero.
function rankOf(node, ranks, catalog, subject) {
  if (ranks && Object.hasOwn(ranks, node.id)) return ranks[node.id];
  if (!node.field) return 0;
  const value = recordContext(catalog, { subject }).field('subject', node.field);
  return value ? Number(value.value) : 0;
}

function checkSubject(tree, progress, { catalog, subject, authorized }) {
  if (authorized === false) fail('ACCESS_DENIED');
  // A build for nobody in particular has no record to check.
  if (!subject && !progress.subject && progress.tree.id === tree.id) return;
  if (!subject || !isDeepStrictEqual(progress.subject, subject) || progress.tree.id !== tree.id) reject('SUBJECT_MISMATCH');
  const doc = subject.project === catalog.projectId ? catalog.get(subject.id) : undefined;
  if (doc?.kind !== 'entity') fail('NOT_FOUND');
  if (!tree.subjectCategory) return;
  for (let id = doc.category; id; id = catalog.get(id)?.parent) if (id === tree.subjectCategory) return;
  reject('SUBJECT_TYPE');
}

// Each entry is one thing that must hold. Edges sharing a group form one any-of entry.
function requirements(tree, node) {
  if (tree.look === 'web') return node.requires !== undefined ? [{ expr: node.requires, reason: { code: 'CONDITION' } }] : [];
  const clause = need => ({ op: 'gte', left: { rank: { tree: tree.ref, node: need.node } }, right: { value: need.rank } });
  const groups = Map.groupBy(node.prerequisites.filter(n => n.group !== undefined), n => n.group);
  return [
    ...node.prerequisites.filter(n => n.group === undefined)
      .map(need => ({ expr: clause(need), reason: { code: 'REQUIRES', node: need.node, need: need.rank } })),
    ...[...groups].map(([group, of]) => ({ expr: { op: 'any', of: of.map(clause) },
      reason: { code: 'REQUIRES_ANY', group, of: of.map(n => ({ node: n.node, need: n.rank })) } })),
    ...node.requires !== undefined ? [{ expr: node.requires, reason: { code: 'CONDITION' } }] : []
  ];
}

function unmet(tree, progress, node, { catalog, subject }) {
  const context = recordContext(catalog, {
    subject, progress,
    rank: (ref, target) => {
      if (ref.id === tree.id) {
        return Object.hasOwn(tree.nodes, target) ? rankOf(tree.nodes[target], progress.ranks, catalog, subject) : undefined;
      }
      return catalog.get(subject.id)?.progress?.[ref.id]?.ranks?.[target];
    }
  });
  const missing = requirements(tree, node).flatMap(({ expr, reason }) => {
    const result = evaluate(expr, context);
    // Nobody can tell what a condition on the person gives without a person.
    return result === 'true' || !subject && result === 'unknown' ? [] : [{ ...reason, result }];
  });
  if (tree.look !== 'web' || starts(node)) return missing;
  const learned = id => rankOf(tree.nodes[id], progress.ranks, catalog, subject);
  const beside = tree.links.get(node.id);
  if (learned(node.id) > 0 || beside.some(({ node: id, need }) => learned(id) >= need)) return missing;
  return [{ code: 'REQUIRES_ANY', of: beside, result: 'false' }, ...missing];
}

// In a constellation learned skills must still hold on to a start.
function adrift(tree, progress, { catalog, subject }) {
  const rank = id => rankOf(tree.nodes[id], progress.ranks, catalog, subject);
  const held = new Set(Object.values(tree.nodes).filter(node => starts(node) && rank(node.id) > 0).map(node => node.id));
  for (const id of held) {
    for (const { node } of tree.links.get(id)) {
      const need = tree.links.get(node).find(item => item.node === id && rank(id) >= item.need);
      if (need && rank(node) > 0) held.add(node);
    }
  }
  return progress.history.find(({ node }) => rank(node) > 0 && !held.has(node))?.node;
}

const nodeOf = (tree, id) => Object.hasOwn(tree.nodes, id) ? tree.nodes[id] : fail('NOT_FOUND');

function availability(tree, progress, nodeId, context) {
  checkSubject(tree, progress, context);
  const node = nodeOf(tree, nodeId);
  const rank = rankOf(node, progress.ranks, context.catalog, context.subject);
  const result = { node: node.id, name: node.name, rank, maxRank: node.maxRank, cost: node.cost,
    remaining: Math.max(0, node.maxRank - rank) * node.cost, reasons: [] };
  if (rank >= node.maxRank) return { ...result, state: 'maximum' };
  result.reasons = unmet(tree, progress, node, context);
  const locked = result.reasons.length > 0;
  if (progress.points < node.cost) result.reasons.push({ code: 'POINTS', need: node.cost - progress.points });
  return { ...result, state: !locked && progress.points >= node.cost ? 'ready' : rank > 0 ? 'learned' : 'locked' };
}

function upgrade(tree, progress, nodeId, commandId, context) {
  checkSubject(tree, progress, context);
  if (progress.commands.includes(commandId)) return progress;
  const status = availability(tree, progress, nodeId, context);
  if (status.state === 'maximum') reject('MAX_RANK');
  if (status.reasons.some(r => r.code !== 'POINTS')) reject('LOCKED');
  if (status.state !== 'ready') reject('INSUFFICIENT_POINTS');
  return {
    ...progress, points: progress.points - status.cost, ranks: { ...progress.ranks, [nodeId]: status.rank + 1 },
    commands: [...progress.commands, commandId].slice(-maxLog),
    history: [...progress.history, { command: commandId, node: nodeId, cost: status.cost }].slice(-maxLog)
  };
}

// Refund the latest purchase, or the latest one of a node, if nothing bought depends on it.
function undo(tree, progress, context, nodeId) {
  checkSubject(tree, progress, context);
  const at = progress.history.findLastIndex(h => nodeId === undefined || h.node === nodeId);
  if (at < 0) reject('NOTHING_TO_UNDO');
  const entry = progress.history[at];
  const node = nodeOf(tree, entry.node);
  const next = {
    ...progress, points: progress.points + entry.cost, history: progress.history.toSpliced(at, 1),
    ranks: { ...progress.ranks, [node.id]: rankOf(node, progress.ranks, context.catalog, context.subject) - 1 }
  };
  for (const { node: bought } of next.history) {
    if (unmet(tree, next, nodeOf(tree, bought), context).length) reject('DEPENDENT_RANK', bought);
  }
  if (tree.look === 'web') {
    const lost = adrift(tree, next, context);
    if (lost) reject('DEPENDENT_RANK', lost);
  }
  return next;
}

// A whole way at once: either every step of it or none. A saved build may be
// older than its tree. Then what is no longer possible is left out.
function walk(tree, progress, steps, commandId, context, partial) {
  const skipped = [];
  steps.forEach((id, i) => {
    try {
      progress = upgrade(tree, progress, id, `${commandId}/${i}`, context);
    } catch (error) {
      if (!partial) throw error;
      skipped.push(id);
    }
  });
  return { progress, skipped };
}

function award(progress, milestoneId, amount) {
  if (!isId(milestoneId) || !Number.isSafeInteger(amount) || amount < 0 ||
      !Number.isSafeInteger(progress.points + amount)) reject('INVALID_AWARD');
  if (progress.milestones.includes(milestoneId)) return progress;
  return { ...progress, points: progress.points + amount, milestones: [...progress.milestones, milestoneId] };
}

// Bound ranks go to their declared attribute, so that attribute stays the one source.
function savedSubject(tree, progress, catalog, doc) {
  const attributes = { ...doc.attributes };
  const ranks = {};
  for (const [id, rank] of Object.entries(progress.ranks)) {
    const field = tree.nodes[id]?.field;
    if (!field) ranks[id] = rank;
    else attributes[field] = typeof attributes[field] === 'string' ? String(rank) : rank;
  }
  const { points, milestones, commands, history } = progress;
  return { ...doc, attributes,
    progress: { ...doc.progress, [tree.id]: { points, ranks, milestones, commands, history } } };
}

const id = z.string().max(255).refine(isId);
const trial = z.strictObject({
  subject: reference.optional(), tree: reference.optional(), points: z.int().nonnegative().optional(),
  ranks: z.record(id, z.int().nonnegative()).optional(), milestones: z.array(id).max(maxLog).optional(),
  commands: z.array(z.string().max(128)).max(maxLog).optional(),
  history: z.array(z.strictObject({ command: z.string().max(128), node: id, cost: z.int().nonnegative() }))
    .max(maxLog).optional()
}).optional();
const target = { tree: reference, subject: reference, trial };
const queries = {
  // Without a subject it is the tree itself, as its author draws it.
  progression: { ...target, subject: reference.optional() },
  progressionUpgrade: { ...target, node: id, commandId: z.string().min(1).max(128) },
  progressionWalk: { ...target, subject: reference.optional(), steps: z.array(id).min(1).max(maxNodes),
    commandId: z.string().min(1).max(120), partial: z.boolean().optional() },
  progressionUndo: { ...target, subject: reference.optional(), node: id.optional() },
  progressionAward: { ...target, milestone: id, amount: z.int().nonnegative() }
};
const codes = ['LOCKED', 'MAX_RANK', 'INSUFFICIENT_POINTS', 'DEPENDENT_RANK', 'NOTHING_TO_UNDO', 'SUBJECT_TYPE',
  'SUBJECT_MISMATCH', 'INVALID_AWARD', 'INVALID_RANK', 'INVALID_EXPRESSION', 'UNKNOWN_REQUIREMENT',
  'IMPOSSIBLE_REQUIREMENT', 'REQUIREMENT_CYCLE', 'TREE_LIMIT'];

// What a skill looks like and what it gives: its picture, or that of its
// category, its size and its numbers.
function appearance(catalog, tree) {
  let schema;
  return id => {
    const doc = catalog.get(id);
    // Only what is there, so a reply reads the same in a browser and on the desktop.
    const pictured = doc => Object.fromEntries(['art', 'symbol', 'asset'].flatMap(key => doc[key] === undefined ? [] : [[key, doc[key]]]));
    let face = pictured(doc);
    if (!Object.keys(face).length) {
      for (let at = catalog.get(doc.category); at && !face.symbol && !face.asset; at = at.parent && catalog.get(at.parent)) {
        const { art: _, ...own } = pictured(at);
        face = own;
      }
    }
    schema ??= compileSchema(catalog.definitions());
    const fields = schema.categories.get(doc.category)?.fields ?? new Map();
    const gives = Object.entries(doc.attributes ?? {}).flatMap(([key, value]) => {
      const field = fields.get(key);
      if (!['integer', 'number', 'decimal'].includes(field?.type) || ['maxRank', 'cost'].includes(key)) return [];
      const number = Number(value);
      return value === '' || value === null || !number ? [] : [{ key, name: field.def.name ?? key, ...field.def.unit !== undefined && { unit: field.def.unit }, value: number }];
    });
    const size = { ...doc.attributes, ...doc.progression }.size;
    return { face, ...typeof doc.description === 'string' && { description: doc.description.slice(0, 1000) },
      ...sizes.includes(size) && tree.look === 'web' && { size }, ...gives.length && { gives } };
  };
}

// Places of the constellation and builds somebody saved. Neither changes a rule.
function kept(doc, tree) {
  const { places, builds } = doc.progression ?? {};
  const spots = Object.entries(isMap(places) ? places : {}).filter(([id, at]) => Object.hasOwn(tree.nodes, id) &&
    Array.isArray(at) && at.length === 2 && at.every(Number.isFinite));
  const saved = (Array.isArray(builds) ? builds : []).filter(build => isMap(build) && isId(build.id) &&
    typeof build.name === 'string' && whole(build.points, 0) && Array.isArray(build.steps) && build.steps.every(isId));
  return { ...spots.length && { places: Object.fromEntries(spots) },
    ...saved.length && { builds: saved.map(({ id, name, points, steps }) => ({ id, name, points: Number(points), steps })) } };
}

function read(index, scope, type, params) {
  return moduleRead(index, scope, 'progression', (catalog, access) => {
    const tree = compileTree(params.tree, catalog);
    const { subject } = params;
    const drawn = node => ({ prerequisites: node.prerequisites, ...node.field !== undefined && { field: node.field },
      ...node.requires !== undefined && { requires: node.requires } });
    const { nodes: _, links: __, ...rules } = tree;
    const summary = { ...rules, ...kept(catalog.get(tree.id), tree) };
    const look = appearance(catalog, tree);
    if (!subject && !params.trial) {
      return { tree: summary, ops: [], nodes: Object.values(tree.nodes).map(node => ({ node: node.id, name: node.name, rank: 0,
        maxRank: node.maxRank, cost: node.cost, state: 'plain', reasons: [], ...drawn(node), ...look(node.id) })) };
    }
    const context = { catalog, subject };
    const saved = subject?.project === catalog.projectId ? catalog.get(subject.id)?.progress?.[tree.id] : undefined;
    const before = newProgress(tree, subject, params.trial ?? saved);
    checkSubject(tree, before, context);
    const walked = type === 'progressionWalk' &&
      walk(tree, before, params.steps, params.commandId, context, params.partial);
    const progress = walked ? walked.progress : type === 'progressionUpgrade'
      ? upgrade(tree, before, params.node, params.commandId, context)
      : type === 'progressionUndo' ? undo(tree, before, context, params.node)
      : type === 'progressionAward' ? award(before, params.milestone, params.amount) : before;
    const ops = [];
    if (!params.trial && progress !== before) {
      // The patch carries the whole subject, so it needs the editor's grant.
      if (!canReadDefinitions(access.grant, scope)) fail('ACCESS_DENIED');
      ops.push({ op: 'put', doc: savedSubject(tree, progress, catalog, index.get(subject.id)) });
    }
    // Recompute from the proposed records, as they will read after the save.
    const nodes = Object.values(tree.nodes).map(node => ({
      ...availability(tree, progress, node.id, context), ...drawn(node), ...look(node.id)
    }));
    return { tree: summary, progress, nodes, ops, ...walked && { skipped: walked.skipped } };
  });
}

module.exports = { compileTree, availability, upgrade, walk, undo, award, newProgress, rankOf, queries, codes, read };
