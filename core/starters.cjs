// Ready starts are the bundled demos, copied under a new identity.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { parseDoc } = require('./v2/document.cjs');
const { initProject, createFrom } = require('./v2/import.cjs');

const starters = [
  { id: 'blank', name: 'Blank' },
  { id: 'game', name: 'Game world', folder: 'emberfall' },
  { id: 'database', name: 'Database', folder: 'market' },
  { id: 'company', name: 'Small company', folder: 'northlight' },
  { id: 'software', name: 'Software project', folder: 'ferry' }
];

function documents(folder) {
  const root = path.join(__dirname, '../examples', folder);
  return fs.readdirSync(root, { recursive: true }).filter(file => file.endsWith('.md')).sort()
    .map(file => parseDoc(file.split(path.sep).join('/'), fs.readFileSync(path.join(root, file)))).filter(Boolean);
}

// Without records only the settings of a drawing are of use.
function blank(drawing) {
  if (!drawing) return {};
  return { drawing: { ...drawing, shapes: [] } };
}

// Categories and pages stay. Everything a person would delete first goes, and so
// do the drawings of single records.
function structure(docs) {
  return docs.filter(doc => doc.kind !== 'entity' && doc.kind !== 'plan' && !doc.drawing?.of).map(doc =>
    doc.kind === 'sheet' ? { ...doc, placements: [], links: [], ...blank(doc.drawing) } : doc.kind === 'project' ? { ...doc, body: '' } : doc);
}

async function createProject(directory, name, id = 'blank', { samples = true } = {}) {
  const starter = starters.find(item => item.id === id);
  if (!starter) throw Error('Unknown start. Choose ' + starters.map(item => item.id).join(', ') + '.');
  if (typeof name !== 'string' || !name.trim()) throw Error('Enter a project name');
  if (!starter.folder) return initProject(directory, name.trim());
  const source = documents(starter.folder), old = source.find(doc => doc.kind === 'project').id, next = 'project-' + randomUUID();
  const docs = JSON.parse(JSON.stringify(samples ? source : structure(source)).replaceAll(old, next));
  docs.find(doc => doc.kind === 'project').name = name.trim();
  return createFrom(directory, docs);
}

module.exports = { starters, createProject };
