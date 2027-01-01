const { createHash } = require('node:crypto');
const { z } = require('zod');
const { isMap, isId } = require('../v2/value.cjs');
const { readScope, fail } = require('../query/access.cjs');
const { accepts, validateExpr } = require('./conditions.cjs');
const { checkChanges, checkStart } = require('./changes.cjs');

const blocks = new Set(['start', 'step', 'input', 'condition', 'choice', 'action', 'subscenario', 'output', 'end']);
const maxFlows = 64, maxSteps = 1000;
const definitionKinds = new Set(['project', 'category', 'field', 'type', 'relation']);
const canonical = value => Array.isArray(value) ? value.map(canonical)
  : isMap(value) ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
const list = value => Array.isArray(value) ? value : [];
const map = value => isMap(value) ? value : {};

function categoryRole(catalog, id) {
  for (const seen = new Set(); id && !seen.has(id); ) {
    seen.add(id);
    const category = catalog.get(id);
    if (category?.role) return category.role;
    id = category?.parent;
  }
}

const edgesByRole = (catalog, doc, role) => list(doc.relations).filter(e => catalog.get(e.type)?.role === role);

// Converted v1 games keep choice requirements and quest prerequisites in attributes.
function legacyGuard({ key, min }) {
  if (!key) return;
  return { op: 'gte', left: { field: { ref: 'subject', path: key } },
    right: { value: typeof min === 'string' ? min : Number(min), type: typeof min === 'string' ? 'decimal' : 'number', anyUnit: true } };
}

function legacyRequires(catalog, doc) {
  const of = edgesByRole(catalog, doc, 'requires-completion').map(e =>
    ({ op: 'eq', left: { completed: e.target }, right: { value: true } }));
  const { minLevel, levelField } = map(doc.attributes);
  if (levelField && minLevel !== undefined) of.push(legacyGuard({ key: levelField, min: minLevel }));
  return of.length ? { op: 'all', of } : undefined;
}

function compileStep(catalog, doc, issue) {
  const data = map(doc.step);
  const kind = data.type ?? doc.attributes?.block ?? 'step';
  if (!blocks.has(kind)) issue('UNKNOWN_BLOCK', doc.id);
  const transitions = edgesByRole(catalog, doc, 'transition').map((edge, index) => {
    const attributes = map(edge.attributes);
    const outcome = edge.outcome !== undefined ? String(edge.outcome) : kind === 'choice' ? edge.id : 'next';
    const to = edge.target.project === catalog.projectId ? edge.target.id : edge.target.project + '/' + edge.target.id;
    const item = { id: edge.id, to, outcome, order: edge.order ?? attributes.order ?? index };
    const label = edge.label ?? attributes.label;
    if (label !== undefined) item.label = label;
    const when = edge.when ?? legacyGuard(attributes);
    if (when !== undefined) item.when = when;
    if (edge.changes !== undefined) item.changes = edge.changes;
    return item;
  }).sort((a, b) => a.order - b.order);
  const step = { id: doc.id, name: doc.name, kind, transitions };
  if (typeof doc.description === 'string' && doc.description) step.description = doc.description;
  // Who says it. A run only shows the name, so a missing record breaks nothing.
  if (isMap(data.speaker) && isId(data.speaker.id) && data.speaker.project === catalog.projectId) {
    step.speaker = { project: data.speaker.project, id: data.speaker.id };
  }
  if (data.when !== undefined) step.when = data.when;
  if (data.changes !== undefined) step.changes = data.changes;
  if (kind === 'input') step.inputs = list(data.inputs);
  if (kind === 'action') step.action = map(data.action);
  if (kind === 'subscenario') Object.assign(step, { call: data.call, inputs: map(data.inputs), outputs: map(data.outputs) });
  if (kind === 'output') step.outputs = map(data.outputs);
  if (kind === 'end' && data.result !== undefined) step.result = data.result;
  return step;
}

// Structure checks that need only this flow.
function checkFlow(flow, issue) {
  const declared = [...flow.inputs, ...flow.variables];
  const keys = new Set(declared.map(d => d.key));
  if (keys.size !== declared.length || declared.some(d => typeof d.key !== 'string')) issue('DUPLICATE_VARIABLE');
  for (const decl of flow.variables) checkStart(decl, (code, detail) => issue(code, undefined, detail));
  const outputs = new Set(flow.outputs.map(d => d.key));
  const expression = (expr, step) => {
    for (const found of validateExpr(expr, declared)) issue('INVALID_EXPRESSION', step, found.code);
  };
  const operandValue = (source, step) => expression({ op: 'eq', left: source, right: source }, step);
  if (flow.requires !== undefined) expression(flow.requires);
  for (const step of Object.values(flow.steps)) {
    const changed = (code, detail) => issue(code, step.id, detail);
    checkChanges(step.changes, declared, changed);
    const seen = new Set();
    for (const t of step.transitions) {
      checkChanges(t.changes, declared, changed);
      if (!Object.hasOwn(flow.steps, t.to)) issue('UNKNOWN_TARGET', step.id, t.to);
      if (seen.has(t.outcome)) issue('DUPLICATE_BRANCH', step.id, t.outcome);
      seen.add(t.outcome);
      if (t.when !== undefined) expression(t.when, step.id);
    }
    const required = step.kind === 'condition' ? ['true', 'false'] : ['end', 'choice'].includes(step.kind) ? [] : ['next'];
    const allowed = step.kind === 'condition' ? [...required, 'unknown'] : step.kind === 'choice' ? seen : required;
    for (const outcome of required) if (!seen.has(outcome)) issue('MISSING_OUTCOME', step.id, outcome);
    for (const outcome of seen) if (![...allowed].includes(outcome)) issue('UNKNOWN_OUTCOME', step.id, outcome);
    if (step.kind === 'choice' && !seen.size) issue('MISSING_OUTCOME', step.id);
    if (step.kind === 'condition') expression(step.when, step.id);
    if (step.kind === 'input') {
      if (!step.inputs.length) issue('MISSING_INPUT', step.id);
      for (const key of step.inputs) if (!keys.has(key)) issue('UNDECLARED_VARIABLE', step.id, key);
    }
    if (step.kind === 'action') {
      for (const [key, value] of Object.entries(map(step.action.simulate))) {
        if (!keys.has(key)) issue('UNDECLARED_VARIABLE', step.id, key);
        // Found here, not in the middle of a run.
        else if (!accepts(declared.find(d => d.key === key), value)) issue('WRONG_VALUE', step.id, key);
      }
    }
    if (step.kind === 'output') {
      for (const [key, source] of Object.entries(step.outputs)) {
        if (!outputs.has(key)) issue('UNKNOWN_OUTPUT', step.id, key);
        operandValue(source, step.id);
      }
    }
    if (step.kind === 'subscenario') for (const source of Object.values(step.inputs)) operandValue(source, step.id);
  }
}

function checkGraph(flow, starts, issue) {
  const seen = new Set();
  const queue = [...starts];
  for (const id of queue) {
    if (seen.has(id) || !Object.hasOwn(flow.steps, id)) continue;
    seen.add(id);
    queue.push(...flow.steps[id].transitions.map(t => t.to));
  }
  for (const id of Object.keys(flow.steps)) if (!seen.has(id)) issue('UNREACHABLE', id);
  // Input and choice wait for a person. A cycle avoiding both never stops by itself.
  const automatic = id => Object.hasOwn(flow.steps, id) && !['input', 'choice'].includes(flow.steps[id].kind);
  const state = new Map();
  for (const root of Object.keys(flow.steps).filter(automatic)) {
    const stack = [{ id: root }];
    while (stack.length) {
      const { id, exit } = stack.pop();
      if (exit) state.set(id, 2);
      else if (state.get(id) === 1) issue('UNCONDITIONAL_LOOP', id);
      else if (!state.has(id)) {
        state.set(id, 1);
        stack.push({ id, exit: true });
        for (const t of flow.steps[id].transitions) if (automatic(t.to)) stack.push({ id: t.to });
      }
    }
  }
}

function checkCalls(flows, issue) {
  const visited = new Set(), active = new Set();
  function visit(id) {
    if (visited.has(id)) return;
    active.add(id);
    const flow = flows[id];
    for (const step of Object.values(flow.steps)) {
      if (step.kind !== 'subscenario') continue;
      const child = flows[step.call?.id];
      if (!child) continue;
      if (active.has(child.id)) issue('RECURSIVE_CALL', id, step.id, child.id);
      else visit(child.id);
      const given = new Set(Object.keys(step.inputs));
      for (const input of child.inputs) {
        if (input.required && !given.has(input.key)) issue('MISSING_INPUT_MAPPING', id, step.id, input.key);
      }
      for (const [key, source] of Object.entries(step.inputs)) {
        const target = child.inputs.find(d => d.key === key);
        if (!target) issue('UNKNOWN_INPUT', id, step.id, key);
        else if (isMap(source) && Object.hasOwn(source, 'input')) {
          const from = [...flow.inputs, ...flow.variables].find(d => d.key === source.input);
          if (from && (from.type !== target.type || from.unit !== target.unit)) issue('TYPE_MISMATCH', id, step.id, key);
        }
      }
      for (const [key, variable] of Object.entries(step.outputs)) {
        if (!child.outputs.some(d => d.key === key)) issue('UNKNOWN_OUTPUT', id, step.id, key);
        if (![...flow.inputs, ...flow.variables].some(d => d.key === variable)) {
          issue('UNDECLARED_VARIABLE', id, step.id, variable);
        }
      }
    }
    active.delete(id);
    visited.add(id);
  }
  Object.keys(flows).forEach(visit);
}

// Compile a scenario and everything it calls. Sheet links never enter a definition.
function compileFlow(ref, catalog) {
  const issues = [], flows = {};
  const add = (flow, code, step, detail) => issues.push({ code, flow, ...step && { step }, ...detail && { detail } });
  const queue = [ref];
  let steps = 0;
  for (const next of queue) {
    if (next.id in flows) continue;
    const doc = next.project === catalog.projectId ? catalog.get(next.id) : undefined;
    if (doc?.kind !== 'entity' || categoryRole(catalog, doc.category) !== 'scenario') {
      if (next === ref) fail('NOT_FOUND');
      add(ref.id, 'UNKNOWN_FLOW', undefined, next.id);
      continue;
    }
    const data = map(doc.scenario);
    const issue = (code, step, detail) => add(doc.id, code, step, detail);
    const flow = {
      id: doc.id, name: doc.name, inputs: list(data.inputs), variables: list(data.variables),
      outputs: list(data.outputs), requires: data.requires ?? legacyRequires(catalog, doc), steps: {}
    };
    for (const child of catalog.children(doc.id)) {
      if (categoryRole(catalog, child.category) !== 'step') continue;
      if (++steps > maxSteps) fail('FLOW_LIMIT');
      flow.steps[child.id] = compileStep(catalog, child, issue);
    }
    const starts = new Set([...edgesByRole(catalog, doc, 'start').map(e => e.target.id),
      ...Object.values(flow.steps).filter(s => s.kind === 'start').map(s => s.id)]);
    if (!starts.size) issue('MISSING_START');
    if (starts.size > 1) issue('DUPLICATE_START');
    for (const id of starts) if (!Object.hasOwn(flow.steps, id)) issue('UNKNOWN_TARGET', undefined, id);
    flow.start = [...starts][0];
    flows[doc.id] = flow;
    checkFlow(flow, issue);
    checkGraph(flow, starts, issue);
    for (const step of Object.values(flow.steps)) {
      if (step.kind !== 'subscenario') continue;
      if (isMap(step.call) && isId(step.call.id)) queue.push(step.call);
      else issue('UNKNOWN_FLOW', step.id);
    }
    if (Object.keys(flows).length > maxFlows) fail('FLOW_LIMIT');
  }
  checkCalls(flows, (code, flow, step, detail) => add(flow, code, step, detail));
  const digest = createHash('sha256').update(JSON.stringify(canonical(flows))).digest('hex');
  return { ref, root: ref.id, digest, flows, issues, valid: !issues.length };
}

// Definitions stay readable for typing. Records appear only if the grant allows them.
function scopedCatalog(index, context) {
  const visible = id => {
    const doc = index.header(id);
    if (doc && (definitionKinds.has(doc.kind) || context.document(id))) return doc;
  };
  return {
    projectId: index.projectId,
    get: visible,
    definitions: () => index.definitions(),
    *children(id) {
      for (const child of index.children(id)) if (context.document(child.id)) yield child;
    }
  };
}

// Shared gate for queries of an optional module.
function moduleRead(index, scope, module, fn) {
  return readScope(index, scope, context => {
    // Flow data lives in free header keys which field grants cannot describe.
    if (!context.grant.allFields) fail('ACCESS_DENIED');
    if (module && !index.header(index.projectId).modules?.includes(module)) fail('FEATURE_DISABLED');
    return { ...fn(scopedCatalog(index, context), context), revision: context.revision };
  });
}

const reference = z.strictObject({ project: z.string().refine(isId), id: z.string().refine(isId) });
const queries = { scenarioValidate: { flow: reference } };
const codes = ['FEATURE_DISABLED', 'FLOW_LIMIT'];

function read(index, scope, type, { flow }) {
  return moduleRead(index, scope, 'scenarios', catalog => {
    const { ref, ...definition } = compileFlow(flow, catalog);
    return { flow: ref, ...definition };
  });
}

module.exports = { compileFlow, categoryRole, edgesByRole, moduleRead, reference, queries, codes, read };
