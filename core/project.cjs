const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const Lore = require('../prototype/lore.js');
const { plan } = require('../prototype/folder.js');

function fail(message) { throw new Error(message); }
class PartialRollbackError extends Error {}
function conflict() {
  const error = new Error('Проект изменён на диске. Сохрани локальную копию или перечитай проект.');
  error.code = 'PROJECT_CONFLICT';
  throw error;
}
async function stat(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
function checkEntry(info, directory, relative) {
  if (!info || (directory ? !info.isDirectory() : !info.isFile()) || info.isSymbolicLink())
    fail('Ожидается обычный файл или папка без символических ссылок — ' + relative);
}

// Only the host selects a root. Paths for writes are derived from the validated model.
async function projectRoot(input) {
  const root = path.resolve(input);
  checkEntry(await stat(root), true, root);
  return fs.realpath(root);
}
async function readDoc(file, relative) {
  const info = await stat(file);
  if (!info) return;
  checkEntry(info, false, relative);
  if (info.size > 2000000) fail('Слишком большой документ — ' + relative);
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const current = await handle.stat();
    if (!current.isFile() || current.ino !== info.ino || current.size > 2000000) conflict();
    const data = await handle.readFile();
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  } finally { await handle.close(); }
}
async function filesAt(root) {
  const files = new Map();
  let size = 0, visited = 0;
  const metadata = await readDoc(path.join(root, 'project.md'), 'project.md');
  if (metadata === undefined) fail('Выбери каталог LORE с project.md в корне.');
  files.set('project.md', metadata);
  async function walk(relative) {
    const directory = path.join(root, relative);
    const info = await stat(directory);
    if (!info) return;
    checkEntry(info, true, relative);
    if (relative.split('/').length > 64) fail('Слишком глубокая вложенность папок.');
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      if (++visited > 15000) fail('Слишком много записей в проекте.');
      const key = relative + '/' + entry.name;
      if (entry.isSymbolicLink()) fail('Символические ссылки не поддерживаются — ' + key);
      if (entry.isDirectory()) await walk(key);
      else if (entry.name.endsWith('.md')) {
        const text = await readDoc(path.join(root, key), key);
        if (text === undefined) conflict();
        if (!text.replace(/^\uFEFF/, '').startsWith('<!-- LORE ')) continue;
        if ((size += text.length) > 4000000 || files.size >= 4000) fail('Проект превышает лимит LORE.');
        files.set(key, text);
      }
    }
  }
  await walk('categories');
  await walk('quests');
  await walk('images');
  return files;
}
function version(files) {
  const hash = createHash('sha256');
  for (const key of [...files.keys()].sort()) hash.update(JSON.stringify([key, files.get(key)]));
  return hash.digest('hex');
}
async function readProject(input) {
  const root = await projectRoot(input);
  const files = await filesAt(root);
  return { root, files, revision: version(files), model: Lore.unpack(files) };
}
function snapshot(project) {
  return { name: path.basename(project.root), files: [...project.files], revision: project.revision };
}

async function target(root, key) {
  const parts = key.split('/');
  const name = parts.pop();
  if (!/^[\p{L}\d_-]+\.md$/u.test(name)) fail('Неверное имя файла.');
  let dir = root;
  for (const part of parts) {
    if (!/^[\p{L}\d_-]+$/u.test(part)) fail('Неверный путь.');
    dir = path.join(dir, part);
    if (!await stat(dir)) await fs.mkdir(dir);
    checkEntry(await stat(dir), true, key);
  }
  if (await fs.realpath(dir) !== dir) fail('Недопустимый путь к документу.');
  return path.join(dir, name);
}

async function writeProject(input, payload, initialize = false) {
  const root = await projectRoot(input);
  if (!Array.isArray(payload?.files) || payload.files.length > 4000) fail('Неверный список файлов.');
  const proposed = new Map(payload.files);
  const model = Lore.unpack(proposed);
  const next = Lore.pack(model);
  if (proposed.size !== payload.files.length || next.size !== proposed.size ||
      [...proposed.keys()].some(key => !next.has(key))) fail('Обнаружены посторонние пути.');
  const lock = path.join(root, '.lore-write.lock');
  const guard = await fs.open(lock, 'wx').catch(error => {
    if (error.code === 'EEXIST') fail('Папка занята другой записью LORE.');
    throw error;
  });
  const prepared = [], applied = [];
  try {
    let raw = new Map(), base = new Map(), before;
    if (initialize) {
      const other = (await fs.readdir(root)).filter(name => !['.lore-write.lock','.DS_Store'].includes(name));
      if (other.length) fail('Для копии выбери пустую папку.');
    } else {
      before = await readProject(root);
      if (before.revision !== payload.revision) conflict();
      raw = before.files;
      base = Lore.pack(before.model);
    }
    const { write, remove } = plan(base, next);
    for (const key of remove) {
      const original = before.model.objects.find(o => Lore.objectPath(before.model, o) === key);
      if (original?.group === 'columns' && before.model.objects.some(o => o.id === original.parent && o.group === 'tables') &&
          !model.objects.some(o => o.id === original.id) && Array.isArray(payload.columnDeletes) &&
          payload.columnDeletes.includes(key)) continue;
      if (!original || !model.objects.some(o => o.id === original.id) || !payload.moves?.includes(key))
        fail('Нужен подтверждённый перенос объекта — ' + key);
    }
    // Never rewrite unchanged source. Prepare all changed files before the first rename.
    for (const key of [...write, ...remove]) {
      const file = await target(root, key);
      if (await readDoc(file, key) !== raw.get(key)) conflict();
      const tmp = file + '.' + randomUUID() + '.tmp';
      const item = { key, file, tmp, old: raw.get(key), text: next.get(key) };
      prepared.push(item);
      if (item.text !== undefined) {
        const mode = (await stat(file))?.mode ?? 0o644;
        await fs.writeFile(tmp, item.text, { flag: 'wx', mode: mode & 0o777 });
      }
    }
    if (!initialize && version(await filesAt(root)) !== before.revision) conflict();
    for (const item of prepared) {
      if (await readDoc(item.file, item.key) !== item.old) conflict();
      if (item.text === undefined) await fs.unlink(item.file);
      else await fs.rename(item.tmp, item.file);
      applied.push(item);
    }
    const saved = await readProject(root);
    const expected = new Map(raw);
    for (const item of applied) {
      if (item.text === undefined) expected.delete(item.key);
      else expected.set(item.key, item.text);
    }
    if (version(expected) !== saved.revision) conflict();
    return saved;
  } catch (error) {
    const missed = [];
    for (const item of applied.reverse()) {
      try {
        if (await readDoc(item.file, item.key) !== item.text) { missed.push(item.key); continue; }
        if (item.old === undefined) await fs.unlink(item.file);
        else {
          await fs.writeFile(item.tmp, item.old, { flag: 'wx' });
          await fs.rename(item.tmp, item.file);
        }
      } catch { missed.push(item.key); }
    }
    if (missed.length) throw new PartialRollbackError(error.message + ' Проверь файлы — ' + missed.join(', '));
    throw error;
  } finally {
    await Promise.allSettled(prepared.map(item => fs.unlink(item.tmp)));
    await guard.close();
    await fs.unlink(lock);
  }
}
module.exports = { readProject, writeProject, projectRoot, snapshot, PartialRollbackError };
