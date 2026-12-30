// Derived readiness for authored plans. A plan is one Markdown document:
// tasks: [{id, title, owner, due, status, targets: [Ref], requires: [taskId | {plan, task}]}]
const { z } = require('zod');
const { isId, isMap } = require('../v2/value.cjs');
const { readScope, continuation, fail } = require('../query/access.cjs');
const { projectFolders, standsIn } = require('../query/places.cjs');

const limitSchema = z.int().min(1).max(100);
const statuses = new Set(['todo', 'doing', 'review', 'done']);
const states = ['ready', 'blocked', 'review', 'cyclic', 'done'];
const isRef = value => isMap(value) && isId(value.project) && isId(value.id) && Object.keys(value).length === 2;
const maxTasks = 10000;
const keyOf = (plan, task) => plan + '/' + task;
const text = value => typeof value === 'string' ? value : value instanceof Date ? value.toISOString() : undefined;

// Raw plan headers name owners and tasks, so they need unrestricted fields.
function loader(index, context) {
  const plans = new Map();
  let count = 0;
  return id => {
    if (plans.has(id)) return plans.get(id);
    const doc = context.grant.allFields && context.document(id) ? index.header(id) : undefined;
    let plan = null;
    if (doc?.kind === 'plan') {
      plan = { id, name: text(doc.name) ?? id, tasks: new Map() };
      for (const task of Array.isArray(doc.tasks) ? doc.tasks : []) {
        // A malformed or repeated entry is not a task. Its dependents see a missing prerequisite.
        if (!isMap(task) || !isId(task.id) || plan.tasks.has(task.id)) continue;
        if (++count > maxTasks) fail('FILTER_LIMIT');
        plan.tasks.set(task.id, task);
      }
    }
    plans.set(id, plan);
    return plan;
  };
}

// Resolve every prerequisite reachable from one plan. Hidden records are
// opaque leaves: walking through them would expose their structure.
function dependencies(load, context, plan) {
  const nodes = new Map();
  const restricted = context.grant.restricted;
  function visit(planId, task) {
    const key = keyOf(planId, task.id);
    let node = nodes.get(key);
    if (!node) nodes.set(key, node = { plan: planId, task, edges: [], opaque: new Set() });
    return node;
  }
  for (const task of plan.tasks.values()) visit(plan.id, task);
  // A Map visits entries added during iteration.
  for (const node of nodes.values()) {
    const { requires = [] } = node.task;
    for (const item of Array.isArray(requires) ? requires : [requires]) {
      const planId = typeof item === 'string' ? node.plan : item?.plan;
      const taskId = typeof item === 'string' ? item : item?.task;
      const source = isId(planId) && load(planId);
      const task = source && source.tasks.get(taskId);
      // Absent and denied must look alike to a restricted caller.
      if (task) node.edges.push(visit(planId, task));
      else node.opaque.add(restricted && !source && isId(planId) ? 'restricted' : 'missing');
    }
  }
  return nodes;
}

// Tarjan without recursion. A finished task no longer waits for anything.
function cycles(nodes) {
  const cyclic = new Set(), stack = [], open = new Set();
  const next = node => node.task.status === 'done' ? [] : node.edges;
  let order = 0;
  for (const root of nodes.values()) {
    if (root.order !== undefined) continue;
    const frames = [];
    function enter(node) {
      node.order = node.low = order++;
      stack.push(node);
      open.add(node);
      frames.push({ node, at: 0 });
    }
    enter(root);
    while (frames.length) {
      const frame = frames.at(-1);
      const { node } = frame;
      const child = next(node)[frame.at++];
      if (child) {
        if (child.order === undefined) enter(child);
        else if (open.has(child)) node.low = Math.min(node.low, child.order);
        continue;
      }
      frames.pop();
      const parent = frames.at(-1)?.node;
      if (parent) parent.low = Math.min(parent.low, node.low);
      if (node.low !== node.order) continue;
      const component = [];
      let member;
      do {
        member = stack.pop();
        open.delete(member);
        component.push(member);
      } while (member !== node);
      if (component.length > 1 || next(node).includes(node)) for (const item of component) cyclic.add(item);
    }
  }
  return cyclic;
}

function describe(context, node, cyclic) {
  const { task } = node;
  const status = statuses.has(task.status) ? task.status : 'todo';
  const owner = text(task.owner)?.trim() || null;
  const blockers = new Map();
  const block = (reason, other) => blockers.set(reason + (other ? keyOf(other.plan, other.task.id) : ''),
    { reason, ...other && { plan: other.plan, task: other.task.id } });
  let state = status === 'done' ? 'done' : cyclic.has(node) ? 'cyclic' : undefined;
  if (!state) {
    for (const reason of node.opaque) block(reason);
    for (const other of node.edges) {
      if (other.task.status !== 'done') block(cyclic.has(other) ? 'cycle' : 'incomplete', other);
    }
    if (!owner && status !== 'review') block('owner');
    state = blockers.size ? 'blocked' : status === 'review' ? 'review' : 'ready';
  }
  const targets = (Array.isArray(task.targets) ? task.targets : [])
    .filter(ref => isRef(ref) && ref.project === context.project && context.document(ref.id));
  return {
    id: task.id, title: text(task.title) ?? task.id, owner, due: text(task.due) ?? null, status, state,
    blockers: [...blockers.values()], requires: node.edges.map(other => ({ plan: other.plan, task: other.task.id })), targets
  };
}

function readiness(index, scope, planId, cursor, { state, limit = 50 } = {}) {
  if (!isId(planId) || state !== undefined && !states.includes(state) || !limitSchema.safeParse(limit).success) {
    fail('INVALID_QUERY');
  }
  return readScope(index, scope, context => {
    const { revision } = context;
    const resume = continuation(context, ['plans.ready', planId, state, limit], cursor);
    const load = loader(index, context);
    const plan = load(planId);
    if (!plan) fail('NOT_FOUND');
    const nodes = dependencies(load, context, plan);
    const cyclic = cycles(nodes);
    const matching = [];
    for (const task of plan.tasks.keys()) {
      const item = describe(context, nodes.get(keyOf(planId, task)), cyclic);
      if (!state || item.state === state) matching.push(item);
    }
    const offset = resume.state?.offset ?? 0;
    const items = [];
    let bytes = 0;
    for (let i = offset; i < matching.length && items.length < limit; i++) {
      bytes += Buffer.byteLength(JSON.stringify(matching[i]));
      if (items.length && bytes > 1024 * 1024) break;
      items.push(matching[i]);
    }
    const end = offset + items.length;
    const next = end < matching.length ? resume.next({ offset: end }) : null;
    return { plan: { ref: { project: context.project, id: planId }, name: plan.name }, items, next,
      total: matching.length, complete: !next, revision };
  }, cursor);
}

function listPlans(index, scope, { cursor, limit = 50 }) {
  return readScope(index, scope, context => {
    const { project, db, revision } = context;
    const resume = continuation(context, ['plans', limit], cursor);
    const load = loader(index, context), known = projectFolders(index, context);
    const items = [];
    let after = resume.state?.after ?? '', next = null;
    for (const { id } of db.prepare("SELECT id FROM documents WHERE project=? AND kind='plan' AND id>? ORDER BY id")
      .iterate(project, after)) {
      const plan = load(id);
      if (!plan) continue;
      const folder = standsIn(known, index.header(id).folder, 'pages');
      if (items.length === limit) { next = resume.next({ after }); break; }
      items.push({ ref: { project, id }, name: plan.name, tasks: plan.tasks.size,
        ...folder && { folder } });
      after = id;
    }
    return { items, next, complete: !next, revision };
  }, cursor);
}

module.exports = { readiness, listPlans, states };
