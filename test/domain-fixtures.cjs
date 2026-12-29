// In-memory documents in the shape the reader index returns them.
const doc = (kind, id, data = {}) => ({ lore: 2, kind, id, name: id, body: '', ...data });
const ref = id => ({ project: 'demo', id });
const field = (key, type, data) => ({ key, name: key, type, ...data });

const definitions = [
  doc('project', 'demo', { modules: ['scenarios', 'progression'] }),
  doc('category', 'scenario', { role: 'scenario' }),
  doc('category', 'step', { role: 'step' }),
  doc('category', 'person', { attributes: [field('level', 'integer'), field('refunds', 'integer', { default: 0 })] }),
  doc('category', 'policy', { attributes: [field('windowDays', 'integer', { unit: 'day' })] }),
  doc('category', 'tree', { role: 'tree' }),
  doc('category', 'rank', { role: 'rank' }),
  doc('relation', 'start', { role: 'start' }),
  doc('relation', 'next', { role: 'transition' }),
  doc('relation', 'needs', { role: 'prerequisite', attributes: [field('rank', 'integer')] })
];

// Step IDs are local to their flow in these helpers.
const to = (target, outcome, extra) => ({ target, outcome, ...extra });
const choice = (target, outcome, extra) => to(target, outcome, extra);
const step = (key, data, ...transitions) => ({ key, data, transitions });
function flow(id, scenario, steps) {
  return [doc('entity', id, { category: 'scenario', scenario }), ...steps.map((s, order) =>
    doc('entity', `${id}-${s.key}`, { category: 'step', parent: id, order, step: s.data,
      relations: s.transitions.map((t, i) => {
        const { target, outcome, ...extra } = t;
        return { id: `t${i}`, type: 'next', weight: 1, target: ref(`${id}-${target}`),
          ...outcome !== undefined && { outcome }, ...extra };
      }) }))];
}

function world({ flows = [], people = [], records = [] } = {}) {
  const docs = [...definitions, ...flows.flat(), ...records,
    ...people.map(p => doc('entity', p.id, { category: 'person', ...p }))];
  const byId = new Map(docs.map(d => [d.id, d]));
  return {
    projectId: 'demo',
    get: id => byId.get(id),
    put: d => byId.set(d.id, d),
    children: id => [...byId.values()].filter(d => d.kind === 'entity' && d.parent === id),
    definitions: () => [...byId.values()].filter(d => ['project', 'category', 'field', 'type', 'relation'].includes(d.kind))
  };
}

module.exports = { doc, ref, field, definitions, to, choice, step, flow, world };
