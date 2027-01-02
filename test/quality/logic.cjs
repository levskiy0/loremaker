// Mutation testing of the current format's logic. Each run changes one
// operator in a private copy and expects the module's own tests to notice.
// Usage: npm run test:mutations:logic [-- --limit 40 --only layered --seed 2]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const ts = require('typescript');

const project = path.resolve(__dirname, '../..');
const node = (...files) => ['node', ['--test', ...files.map(name => 'test/' + name + '.test.cjs')]];
const vitest = (...files) => ['node', ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vite.config.ts', ...files.map(name => 'test/ui/' + name)]];
// A score is the share of changes that some test noticed. The floor is what
// the suite reaches now, less a small margin. Raise it, never lower it.
const targets = [
  { file: 'core/scenarios/conditions.cjs', run: node('domain-conditions'), floor: 85 },
  { file: 'core/scenarios/changes.cjs', run: node('domain-values'), floor: 85 },
  { file: 'core/scenarios/run.cjs', run: node('domain-execution', 'domain-values', 'domain-progression'), floor: 80 },
  { file: 'core/progression/tree.cjs', run: node('domain-progression'), floor: 70 },
  { file: 'core/templates/apply.cjs', run: node('domain-template'), floor: 75 },
  { file: 'core/ops/widgets.cjs', run: node('ops-widgets'), floor: 70 },
  { file: 'core/planning/tasks.cjs', run: node('agent-tasks'), floor: 70 },
  { file: 'core/v2/texts.cjs', run: node('v2-document', 'v2-import'), floor: 70 },
  { file: 'studio/entities/documents.ts', run: vitest('documents.test.ts'), floor: 75 },
  { file: 'studio/kit/layered.ts', run: vitest('layered.test.ts'), floor: 60 },
  { file: 'studio/views/Projection.ts', run: vitest('projection.test.tsx'), floor: 70 },
  { file: 'studio/views/visibility.ts', run: vitest('visibility.test.ts'), floor: 85 },
  { file: 'studio/views/scheduleModel.ts', run: vitest('schedule.test.ts'), floor: 70 },
  { file: 'studio/ops/widgets.ts', run: vitest('widgets.test.ts'), floor: 80 },
  { file: 'studio/presentations/model.ts', run: vitest('presentations.test.tsx'), floor: 75 },
  { file: 'studio/progression/model.ts', run: vitest('progression.test.ts'), floor: 85 },
  { file: 'studio/flow/model.ts', run: vitest('flow.test.ts'), floor: 75 },
  { file: 'studio/places/model.ts', run: vitest('folders.test.ts'), floor: 70 },
  { file: 'studio/progression/web.ts', run: vitest('constellation.test.ts'), floor: 60 },
  { file: 'studio/drawing/section.ts', run: vitest('drawing.test.ts'), floor: 85 },
  { file: 'studio/drawing/checks.ts', run: vitest('drawing.test.ts'), floor: 80 },
  { file: 'studio/drawing/exchange.ts', run: vitest('drawing.test.ts'), floor: 85 },
  { file: 'studio/drawing/model.ts', run: vitest('drawing.test.ts'), floor: 80 },
  { file: 'studio/pages/detach.ts', run: vitest('drawing.test.ts'), floor: 85 },
  { file: 'core/v2/drawing.cjs', run: node('drawings'), floor: 85 }
];

const K = ts.SyntaxKind;
const swaps = new Map([[K.EqualsEqualsEqualsToken, '!=='], [K.ExclamationEqualsEqualsToken, '==='], [K.LessThanToken, '<='], [K.LessThanEqualsToken, '<'],
  [K.GreaterThanToken, '>='], [K.GreaterThanEqualsToken, '>'], [K.AmpersandAmpersandToken, '||'], [K.BarBarToken, '&&'],
  [K.PlusToken, '-'], [K.MinusToken, '+'], [K.AsteriskToken, '/']]);
function mutants(source, name) {
  const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS), found = [];
  const add = (from, to, text) => found.push({ from, to, text, line: tree.getLineAndCharacterOfPosition(from).line + 1 });
  (function visit(at) {
    // Types vanish before the code runs.
    if (ts.isTypeNode(at) || ts.isImportDeclaration(at) || ts.isInterfaceDeclaration(at) || ts.isTypeAliasDeclaration(at)) return;
    if (ts.isBinaryExpression(at) && swaps.has(at.operatorToken.kind)) add(at.operatorToken.getStart(), at.operatorToken.end, swaps.get(at.operatorToken.kind));
    if (at.kind === K.TrueKeyword) add(at.getStart(), at.end, 'false');
    if (at.kind === K.FalseKeyword) add(at.getStart(), at.end, 'true');
    if (ts.isIfStatement(at)) add(at.expression.getStart(), at.expression.end, 'false');
    if (ts.isPrefixUnaryExpression(at) && at.operator === K.ExclamationToken) add(at.getStart(), at.operand.getStart(), '');
    ts.forEachChild(at, visit);
  })(tree);
  return found;
}
// A stable shuffle, so the same seed always tries the same changes.
function sample(list, limit, seed) {
  let state = seed >>> 0 || 1;
  const random = () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 2 ** 32; };
  const all = [...list];
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  return all.slice(0, limit);
}
function copy() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lore-logic-')));
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: project, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0').filter(Boolean);
  for (const name of listed) {
    if (/^(docs|test\/quality\/baselines)\//.test(name) || !fs.existsSync(path.join(project, name))) continue;
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.copyFileSync(path.join(project, name), path.join(root, name));
  }
  fs.symlinkSync(path.join(project, 'node_modules'), path.join(root, 'node_modules'));
  return root;
}
const running = new Set();
function execute(root, [command, args], limit) {
  return new Promise(resolve => {
    const child = spawn(command, args, { cwd: root, stdio: 'ignore', detached: true, env: { ...process.env, LORE_STATE_DIR: path.join(root, '.state') } });
    running.add(child);
    const stop = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Already finished. */ } };
    const timer = setTimeout(() => { stop(); resolve('timeout'); }, limit);
    child.on('error', () => resolve('error'));
    child.on('close', code => { clearTimeout(timer); running.delete(child); resolve(code === 0 ? 'survived' : 'killed'); });
  });
}

async function main() {
  const { values } = parseArgs({ options: { limit: { type: 'string', default: '20' }, seed: { type: 'string', default: '1' }, only: { type: 'string' }, workers: { type: 'string', default: '4' } } });
  const chosen = targets.filter(target => !values.only || target.file.includes(values.only));
  if (!chosen.length) throw Error('No module matches ' + values.only);
  const jobs = [], results = new Map(chosen.map(target => [target.file, []])), broken = new Set(), limits = new Map();
  for (const target of chosen) {
    const source = fs.readFileSync(path.join(project, target.file), 'utf8');
    jobs.push({ target }, ...sample(mutants(source, target.file), +values.limit, +values.seed).map(mutant => ({ target, source, mutant })));
  }
  await Promise.all(Array.from({ length: Math.min(+values.workers, jobs.length) }, async () => {
    const root = copy();
    try {
      for (let job; (job = jobs.shift());) {
        const { target, source, mutant } = job, file = path.join(root, target.file);
        // The untouched module has to pass first, or every result is a lie.
        if (!mutant) {
          const started = Date.now(), checked = execute(root, target.run, 600000);
          // A change may hang its tests. Slow tests are not a hang, so the
          // time a changed module gets follows the time the untouched one took.
          limits.set(target.file, checked.then(() => Math.max(60000, 3 * (Date.now() - started))));
          const status = await checked;
          if (status !== 'survived') { broken.add(target.file); console.log('BROKEN  ' + target.file + '  ' + status); }
          continue;
        }
        const limit = await limits.get(target.file);
        if (broken.has(target.file)) continue;
        fs.writeFileSync(file, source.slice(0, mutant.from) + mutant.text + source.slice(mutant.to));
        const status = await execute(root, target.run, limit);
        fs.writeFileSync(file, source);
        results.get(target.file).push({ line: mutant.line, was: source.slice(mutant.from, mutant.to), now: mutant.text, status, code: source.split('\n')[mutant.line - 1].trim().slice(0, 160) });
      }
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }));
  let failed = broken.size > 0;
  for (const { file, floor } of chosen) {
    const all = results.get(file), noticed = all.filter(item => item.status !== 'survived').length, score = all.length ? Math.round(100 * noticed / all.length) : 100;
    // Few samples say little, so the floor applies to a meaningful number.
    const low = all.length >= 10 && score < floor;
    failed ||= low;
    console.log(`${low ? 'LOW ' : 'ok  '} ${String(score).padStart(3)}%  ${noticed}/${all.length}  ${file}`);
    for (const item of all.filter(item => item.status === 'survived')) console.log(`        :${item.line}  ${item.was} → ${item.now || '(removed)'}   ${item.code}`);
  }
  fs.mkdirSync(path.join(project, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(project, 'dist/logic-mutations.json'), JSON.stringify(Object.fromEntries(results), null, 2));
  if (failed) process.exitCode = 1;
}
process.on('SIGINT', () => { for (const child of running) try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Already finished. */ } process.exit(130); });
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { mutants, sample, targets };
