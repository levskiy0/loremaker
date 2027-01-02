// Write the bundled example projects as ordinary Markdown.
// Usage: node examples/build.cjs [--check] [--out <dir>]
const fs = require('node:fs');
const path = require('node:path');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');

const names = fs.readdirSync(path.join(__dirname, 'source')).filter(name => name !== 'kit.cjs' && !name.includes('-')).map(name => path.basename(name, '.cjs'));
const files = name => new Map(require('./source/' + name + '.cjs')().map(doc => [pathFor(doc), formatDoc(doc)]));

function write(root, content) {
  for (const [file, bytes] of content) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes);
  }
}
function difference(root, content) {
  const actual = fs.existsSync(root) ? fs.readdirSync(root, { recursive: true }).filter(file => file.endsWith('.md')) : [];
  return [...new Set([...actual, ...content.keys()])].filter(file => !content.has(file) || !actual.includes(file) ||
    !fs.readFileSync(path.join(root, file)).equals(content.get(file)));
}

// The same demos as sets that join an existing project. Boards and drawings name
// records, so they travel with the samples. Other pages are part of the structure.
const sets = { game: ['emberfall', 'Game world', 'Characters, places, items, quests with choices and upgrade trees.'],
  database: ['market', 'Database', 'Tables with columns and keys, business rules and migrations on a calendar.'],
  company: ['northlight', 'Small company', 'A staffing table, people, invoices, payroll, a ledger, a payment process and a dashboard with decisions.'],
  software: ['ferry', 'Software project', 'Services, API methods with their answers, databases, screens, infrastructure and a pipeline.'] };
const templates = path.join(__dirname, '../templates');
function set(id) {
  const { exportTemplate } = require('../core/templates/apply.cjs');
  const [name, title, about] = sets[id];
  const docs = new Map(require('./source/' + name + '.cjs')().map(doc => [doc.id, doc]));
  const project = [...docs.values()].find(doc => doc.kind === 'project');
  // A set joins a project in one change of at most 99 documents. The duel stays in the demo, the shorter fight comes along.
  const ids = [...docs.values()].filter(doc => doc.kind !== 'project' && doc.kind !== 'plan' && !doc.id.startsWith('qst-captain')).map(doc => doc.id);
  const { template } = exportTemplate({ id, name: title, ids }, { projectId: project.id, get: key => docs.get(key) });
  const page = doc => doc.kind === 'sheet' && !doc.placements?.length && !doc.drawing;
  const { documents, samples, parameters: _, ...head } = template;
  return formatDoc({ ...head, requires: project.modules ?? [], documents: [...documents, ...samples.filter(page)], samples: samples.filter(doc => !page(doc)), body: about });
}
const setFile = id => path.join(templates, id + '.md');

if (require.main === module) {
  const { values } = require('node:util').parseArgs({ options: { check: { type: 'boolean' }, out: { type: 'string' } } });
  for (const name of names) {
    const root = path.join(values.out ?? __dirname, name), content = files(name);
    const changed = difference(root, content);
    if (values.check) {
      if (changed.length) { console.error(name + ': run npm run examples:build. ' + changed.slice(0, 5).join(', ')); process.exitCode = 1; }
      continue;
    }
    for (const file of changed) if (!content.has(file)) fs.rmSync(path.join(root, file));
    write(root, content);
    console.log(name + ' · ' + content.size + ' documents');
  }
  if (!values.out) for (const id of Object.keys(sets)) {
    if (!values.check) fs.writeFileSync(setFile(id), set(id));
    else if (!fs.existsSync(setFile(id)) || !fs.readFileSync(setFile(id)).equals(set(id))) { console.error('templates/' + id + '.md: run npm run examples:build.'); process.exitCode = 1; }
  }
}
module.exports = { sets, set, setFile, names, files, write, difference };
