// Write the bundled example projects as ordinary Markdown.
// Usage: node examples/build.cjs [--check] [--out <dir>]
const fs = require('node:fs');
const path = require('node:path');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');

const names = fs.readdirSync(path.join(__dirname, 'source')).filter(name => name !== 'kit.cjs').map(name => path.basename(name, '.cjs'));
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
}
module.exports = { names, files, write, difference };
