const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { readProject, snapshot } = require('../core/project.cjs');
const Lore = require('../prototype/lore.js');
const { summarize } = require('./stats.cjs');

const warmups = 3;
const trials = 30;

async function measure(root) {
  const reads = [], edits = [];
  let project;
  for (let i = 0; i < warmups + trials; i++) {
    const readStart = performance.now();
    project = await readProject(root);
    reads.push(performance.now() - readStart);

    const editStart = performance.now();
    Lore.unpack(Lore.pack(structuredClone(project.model)));
    edits.push(performance.now() - editStart);
  }

  const data = snapshot(project);
  return {
    example: data.name,
    os: `${os.type()} ${os.release()}`,
    arch: process.arch,
    cpu: os.cpus()[0]?.model || 'unknown',
    node: process.version,
    docs: project.files.size,
    objects: project.model.objects.length,
    links: project.model.links.length,
    jsonBytes: Buffer.byteLength(JSON.stringify(data)),
    warmups, trials,
    read: summarize(reads, warmups, 0),
    edit: summarize(edits, warmups, 0)
  };
}

async function main() {
  for (const name of ['approval', 'sea-of-glass']) {
    const report = await measure(path.join(__dirname, '../examples', name));
    console.log(JSON.stringify(report));
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { measure };
