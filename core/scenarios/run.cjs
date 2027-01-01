const { randomUUID } = require('node:crypto');
const { z } = require('zod');
const { isMap } = require('../v2/value.cjs');
const { fail } = require('../query/access.cjs');
const { evaluate, recordContext, accepts, operand } = require('./conditions.cjs');
const { applyChanges } = require('./changes.cjs');
const { compileFlow, moduleRead, reference } = require('./definition.cjs');
const { compileTree, rankOf } = require('../progression/tree.cjs');

// S5a limits.
const maxTransitions = 1000, maxUninterrupted = 100, maxFrames = 8, maxRuns = 32;

const declarations = flow => [...flow.inputs, ...flow.variables];
const wrap = result => result.unit ? { value: result.value, unit: result.unit } : result.value;

// `progress` is keyed by tree ID: the subject's saved state, or a trial replacing it.
function contextFor(run, flow, frame, context) {
  const { catalog } = context;
  const { subject } = run;
  const progress = run.progress ?? (subject && catalog.get(subject.id)?.progress) ?? {};
  return recordContext(catalog, {
    subject, variables: frame.variables, declarations: declarations(flow),
    progress: { milestones: Object.values(progress).flatMap(t => t?.milestones ?? []) },
    rank(ref, id) {
      // Ranks are unknown while the module is off or the tree is broken.
      if (!subject || !catalog.get(catalog.projectId).modules?.includes('progression')) return;
      try {
        const tree = compileTree(ref, catalog);
        if (Object.hasOwn(tree.nodes, id)) return rankOf(tree.nodes[id], progress[tree.id]?.ranks, catalog, subject);
      } catch { /* Read as missing. */ }
    }
  });
}

function assign(flow, variables, values) {
  if (!isMap(values)) fail('INVALID_INPUT');
  for (const [key, value] of Object.entries(values)) {
    const decl = declarations(flow).find(d => d.key === key);
    if (!decl || !accepts(decl, value)) fail('INVALID_INPUT');
    variables[key] = value;
  }
}

// What a process counts begins at its first value, unless it was given another.
const begins = flow => Object.fromEntries(flow.variables.filter(d => d.value !== undefined).map(d => [d.key, d.value]));
const frameFor = (flow, variables = {}) => ({ flow: flow.id, step: flow.start, variables: { ...begins(flow), ...variables }, outputs: {}, visited: [] });
const change = (run, flow, frame, context, changes = [], reasons) =>
  applyChanges(changes, declarations(flow), frame.variables, variables => contextFor(run, flow, { variables }, context), reasons);
// These do their own work first: an answer, an action or another process brings
// the value that is counted with. Every other step changes its values on arrival.
const afterwards = new Set(['input', 'action', 'subscenario']);
// A step is over: what it and the answer changed belongs to its line of the story.
function enter(frame, id) {
  frame.step = id;
  delete frame.changed;
  delete frame.values;
}
const lineOf = ({ changed = [], values }, more) =>
  ({ ...changed.length + more.length && { changes: [...changed, ...more] }, ...values && { values } });
// A line may show a value. The story keeps the one of its moment.
const told = frame => Object.keys(frame.variables).length ? { values: { ...frame.variables } } : {};

function stop(run, code) {
  run.status = 'failed';
  run.stop = code;
}

// Walk until a person is needed or the run ends.
function resume(run, context, answered = false) {
  const { flows } = context.definition;
  let moved = 0;
  delete run.choices;
  delete run.waiting;
  run.status = 'running';
  while (run.status === 'running') {
    const frame = run.stack.at(-1);
    const flow = flows[frame.flow];
    const step = flow.steps[frame.step];
    const ctx = contextFor(run, flow, frame, context);
    const reasons = [];
    const trace = (result, more = []) => run.trace.push({ seq: run.trace.length + 1, flow: flow.id, step: step.id, kind: step.kind,
      ...result !== undefined && { result }, ...lineOf(frame, more) });
    const follow = (outcome, result) => {
      if (run.transitions >= maxTransitions) return stop(run, 'RUN_LIMIT');
      if (moved >= maxUninterrupted) return stop(run, 'STEP_LIMIT');
      const way = step.transitions.find(t => t.outcome === outcome);
      const own = afterwards.has(step.kind) ? step.changes ?? [] : [];
      const more = change(run, flow, frame, context, [...own, ...way.changes ?? []], reasons);
      if (!more) return unknown();
      run.transitions++;
      moved++;
      trace(result, more);
      enter(frame, way.to);
    };
    const wait = keys => {
      run.status = 'waiting_input';
      run.waiting = { inputs: declarations(flow).filter(d => keys.includes(d.key)), reasons };
    };
    const waitForReasons = () => wait(reasons.map(r => r.input).filter(Boolean));
    const unknown = () => reasons.some(r => r.input) ? waitForReasons() : stop(run, 'UNKNOWN_VALUE');
    // Once per visit, however often the run waits here.
    if (!frame.changed) {
      const done = change(run, flow, frame, context, afterwards.has(step.kind) ? [] : step.changes, reasons);
      if (!done) {
        unknown();
        break;
      }
      Object.assign(frame, { changed: done, ...told(frame) });
    }
    switch (step.kind) {
      case 'input': {
        const first = !frame.visited.includes(step.id);
        if (first) frame.visited.push(step.id);
        const missing = step.inputs.filter(key => !Object.hasOwn(frame.variables, key));
        if (!missing.length && (first || answered)) follow('next');
        else wait(missing.length ? missing : step.inputs);
        answered = false;
        break;
      }
      case 'condition': {
        const result = evaluate(step.when, ctx, reasons);
        if (result === 'unknown' && !step.transitions.some(t => t.outcome === 'unknown')) waitForReasons();
        else follow(result, result);
        break;
      }
      case 'choice': {
        const offered = step.transitions.filter(t => t.when === undefined || evaluate(t.when, ctx, reasons) === 'true');
        if (offered.length) {
          run.status = 'waiting_choice';
          run.choices = offered.map(t => ({ key: t.outcome, ...t.label !== undefined && { label: t.label } }));
        } else if (reasons.length) waitForReasons();
        else stop(run, 'NO_CHOICE');
        break;
      }
      case 'action': {
        // Nothing is dispatched here. The reviewed outbox of plan 08 is not configured.
        if (run.mode === 'interactive') {
          run.status = 'unavailable';
          run.pendingAction = { run: run.id, step: step.id, name: step.action.name };
          break;
        }
        assign(flow, frame.variables, step.action.simulate ?? {});
        const done = `${run.id}:${step.id}:${run.transitions}`;
        follow('next');
        if (run.status === 'running') run.completed.push(done);
        break;
      }
      case 'output': {
        for (const [key, source] of Object.entries(step.outputs)) {
          const result = operand(source, ctx, reasons);
          if (result) frame.outputs[key] = wrap(result);
        }
        if (reasons.length) waitForReasons();
        else follow('next');
        break;
      }
      case 'subscenario': {
        if (run.stack.length >= maxFrames) {
          stop(run, 'STACK_LIMIT');
          break;
        }
        const child = flows[step.call.id];
        const variables = {};
        for (const [key, source] of Object.entries(step.inputs)) {
          const result = operand(source, ctx, reasons);
          if (result) variables[key] = wrap(result);
        }
        if (reasons.length) {
          waitForReasons();
          break;
        }
        if (child.requires !== undefined &&
            evaluate(child.requires, contextFor(run, child, { variables }, context)) !== 'true') {
          stop(run, 'BLOCKED');
          break;
        }
        trace();
        run.stack.push(frameFor(child, variables));
        break;
      }
      case 'end': {
        trace(step.result);
        if (run.stack.length === 1) {
          run.status = 'completed';
          run.outcome = step.result ?? step.id;
          run.output = frame.outputs;
          break;
        }
        run.stack.pop();
        const caller = run.stack.at(-1);
        const parent = flows[caller.flow];
        const call = parent.steps[caller.step];
        for (const [key, variable] of Object.entries(call.outputs)) {
          delete caller.variables[variable];
          if (Object.hasOwn(frame.outputs, key)) assign(parent, caller.variables, { [variable]: frame.outputs[key] });
        }
        if (run.transitions >= maxTransitions) stop(run, 'RUN_LIMIT');
        else {
          const way = call.transitions.find(t => t.outcome === 'next');
          const more = change(run, parent, caller, context, [...call.changes ?? [], ...way.changes ?? []]);
          if (!more) {
            stop(run, 'UNKNOWN_VALUE');
            break;
          }
          // The call already has its line in the story.
          if (more.length) run.trace.findLast(item => item.flow === parent.id && item.step === call.id).changes = more;
          run.transitions++;
          enter(caller, way.to);
        }
        break;
      }
      default: follow('next');
    }
  }
  const frame = run.stack.at(-1);
  run.step = frame.step;
  run.current = { flow: frame.flow, step: frame.step, name: flows[frame.flow].steps[frame.step].name,
    ...frame.changed && frame.values && { values: frame.values } };
  run.variables = frame.variables;
  run.seq++;
  return run;
}

function startRun(definition, subject, inputs = {}, mode = 'simulation', context = {}) {
  if (!definition.valid) fail('INVALID_FLOW');
  const flow = definition.flows[definition.root];
  const variables = {};
  assign(flow, variables, inputs);
  const run = {
    id: context.id ?? 'run-' + randomUUID(), flow: definition.ref, digest: definition.digest, revision: context.revision,
    mode, ...context.force && { force: true }, ...subject && { subject }, ...context.progress && { progress: context.progress },
    status: 'blocked', transitions: 0, seq: 0, inputs, stack: [frameFor(flow, variables)],
    trace: [], completed: [], events: []
  };
  const reasons = [];
  const full = { ...context, definition };
  // A rehearsal may begin where a real run has to wait.
  if (flow.requires !== undefined && !(context.force && mode === 'simulation') &&
      evaluate(flow.requires, contextFor(run, flow, run.stack[0], full), reasons) !== 'true') {
    return { ...run, step: flow.start, variables: run.stack[0].variables, waiting: { inputs: [], reasons } };
  }
  return resume(run, full);
}

// One command. Repeating its ID returns the run unchanged.
function advance(previous, event, context) {
  if (previous.events.includes(event.id)) return { run: previous };
  const { definition } = context;
  if (definition.digest !== previous.digest || !definition.valid) {
    return { run: { ...previous, status: 'review_required', seq: previous.seq + 1 } };
  }
  const waiting = event.type === 'choice' ? 'waiting_choice' : 'waiting_input';
  if (previous.status !== waiting) fail('RUN_NOT_WAITING');
  if (event.step !== previous.step) fail('STALE_STEP');
  const run = structuredClone(previous);
  run.events.push(event.id);
  const frame = run.stack.at(-1);
  const flow = definition.flows[frame.flow];
  if (event.type === 'input') assign(flow, frame.variables, event.payload);
  else {
    if (!run.choices.some(c => c.key === event.payload)) fail('INVALID_CHOICE');
    const step = flow.steps[frame.step];
    if (run.transitions >= maxTransitions) {
      stop(run, 'RUN_LIMIT');
      run.seq++;
      return { run };
    }
    const way = step.transitions.find(t => t.outcome === event.payload), more = change(run, flow, frame, context, way.changes);
    if (!more) {
      stop(run, 'UNKNOWN_VALUE');
      run.seq++;
      return { run };
    }
    run.transitions++;
    run.trace.push({ seq: run.trace.length + 1, flow: flow.id, step: step.id, kind: step.kind, result: event.payload, ...lineOf(frame, more) });
    enter(frame, way.to);
  }
  resume(run, context, event.type === 'input');
  return { run, ...run.pendingAction && { pendingAction: run.pendingAction } };
}

// Run state lives in the host session and belongs to the grant that started it.
// The stateless reader receives it with each command and returns the next one.
function createRuns() {
  const runs = new Map();
  return {
    attach(query, owner) {
      if (!query.type.startsWith('scenario') || query.run === undefined) return query;
      const entry = runs.get(query.run);
      if (entry?.owner !== owner) fail('NOT_FOUND');
      return { ...query, state: entry.state };
    },
    keep(query, result, owner) {
      // Other reads have a state of their own, such as an image or a widget.
      if (!query.type.startsWith('scenario')) return;
      if (query.type === 'scenarioReset') runs.delete(query.run);
      const { state } = result;
      if (!state) return;
      delete result.state;
      const stored = runs.get(state.id);
      if (stored && query.state && stored.state.seq !== query.state.seq) fail('CONFLICT');
      runs.set(state.id, { owner, state });
      if (runs.size > maxRuns) runs.delete(runs.keys().next().value);
    }
  };
}

const run = z.string().max(128);
const command = { run, eventId: z.string().min(1).max(128), step: z.string().max(255) };
const values = z.record(z.string(), z.unknown());
const queries = {
  scenarioStart: {
    flow: reference, subject: reference.optional(), inputs: values.optional(), progress: values.optional(),
    mode: z.enum(['simulation', 'interactive']).optional(), force: z.boolean().optional()
  },
  scenarioStep: { ...command, inputs: values },
  scenarioChoose: { ...command, choice: z.string().max(255) },
  scenarioRestart: { run },
  scenarioInspect: { run },
  scenarioReset: { run }
};
const codes = ['INVALID_FLOW', 'INVALID_INPUT', 'INVALID_CHOICE', 'STALE_STEP', 'RUN_NOT_WAITING'];

const view = ({ stack, events, inputs, progress, seq, ...shown }) =>
  ({ ...shown, depth: stack.length });
const reply = state => ({ run: view(state), ...state.pendingAction && { pendingAction: state.pendingAction }, state });

function read(index, scope, type, params) {
  const { state } = params;
  if (type === 'scenarioReset') return { reset: true, revision: index.revision };
  if (type === 'scenarioInspect') return moduleRead(index, scope, undefined, () => ({ run: view(state) }));
  // Turning the module off ends live runs instead of leaving them to resume later.
  if (state && !index.header(index.projectId).modules?.includes('scenarios')) {
    const stopped = { ...state, status: 'stopped', stop: 'FEATURE_DISABLED', seq: state.seq + 1 };
    delete stopped.choices;
    delete stopped.waiting;
    return moduleRead(index, scope, undefined, () => reply(stopped));
  }
  return moduleRead(index, scope, 'scenarios', (catalog, access) => {
    const start = (flow, subject, inputs, mode, progress, force) => {
      if (subject && (subject.project !== catalog.projectId || catalog.get(subject.id)?.kind !== 'entity')) {
        fail('NOT_FOUND');
      }
      return reply(startRun(compileFlow(flow, catalog), subject, inputs, mode,
        { catalog, progress, force, revision: access.revision }));
    };
    if (type === 'scenarioStart') {
      return start(params.flow, params.subject, params.inputs, params.mode, params.progress, params.force);
    }
    if (type === 'scenarioRestart') {
      return start(state.flow, state.subject, state.inputs, state.mode, state.progress, state.force);
    }
    const event = { id: params.eventId, step: params.step,
      ...type === 'scenarioChoose' ? { type: 'choice', payload: params.choice } : { type: 'input', payload: params.inputs } };
    return reply(advance(state, event, { catalog, definition: compileFlow(state.flow, catalog) }).run);
  });
}

module.exports = { startRun, advance, createRuns, queries, codes, read };
