const trees = new Set(['types', 'fields', 'categories', 'relations', 'cohorts', 'sheets', 'assets',
  'templates', 'plans', 'proposals']);

function rootEntry(name, nested = false) {
  return (!nested && name === 'project.md') || trees.has(name.toLowerCase());
}

module.exports = { rootEntry };
