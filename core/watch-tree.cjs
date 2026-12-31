const fs = require('node:fs');
const path = require('node:path');

// Tells the path of whatever changes below a folder: listener(key), with `/`
// between names and undefined when only something unknown changed.
//
// macOS and Windows watch a whole tree themselves. On Linux, Node watches each
// file instead and stays with the old one after another is moved over it. Every
// save does exactly that, so a later edit of the same file went unseen. A
// folder keeps telling about its files whatever they are replaced with, so
// there we watch the folders.
function watchTree(root, listener, { folders = process.platform === 'linux' } = {}) {
  if (!folders) {
    const watcher = fs.watch(root, { recursive: true, persistent: false },
      (_, name) => listener(name?.split(path.sep).join('/')));
    return { close: () => watcher.close(), onError: act => { watcher.on('error', act); } };
  }
  const watched = new Map();
  let closed = false, failed = () => {};
  const full = key => path.join(root, key);
  const look = key => fs.lstatSync(full(key), { throwIfNoEntry: false, bigint: true });
  // Linux gives the number of a deleted folder to the next one at once.
  const identity = stat => stat.ino + '/' + stat.birthtimeNs;
  function drop(key) {
    for (const [other, { watcher }] of watched) {
      if (other !== key && !other.startsWith(key + '/')) continue;
      watched.delete(other);
      watcher.close();
    }
  }
  // `tell` names what is found: files may have come before their folder was watched.
  function add(key, tell) {
    const stat = look(key);
    if (!stat?.isDirectory()) return;
    const watcher = fs.watch(full(key), { persistent: false }, (_, name) => change(key, name));
    watcher.on('error', error => { if (!closed) { drop(key); failed(error); } });
    watched.set(key, { watcher, id: identity(stat) });
    for (const entry of fs.readdirSync(full(key), { withFileTypes: true })) {
      const child = key ? key + '/' + entry.name : entry.name;
      if (tell) listener(child);
      if (entry.isDirectory() && !entry.name.startsWith('.')) enter(child, tell);
    }
  }
  function enter(key, tell) {
    try { add(key, tell); }
    catch (error) {
      // A folder can go away while it is being read. Its parent tells of that.
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      drop(key);
    }
  }
  function change(folder, name) {
    if (closed) return;
    if (!name) return listener(undefined);
    const key = folder ? folder + '/' + name : name;
    try {
      // Linux tells of the folder itself, deleted or moved, by its own name.
      // The watcher is dead then, whatever stands under that name now.
      if (folder && name === path.posix.basename(folder) && !look(key)) {
        listener(key);
        listener(folder);
        drop(folder);
        return enter(folder, true);
      }
      listener(key);
      if (name.startsWith('.')) return;
      const stat = look(key), known = watched.get(key);
      // The same name can be another folder by now.
      if (known && (!stat?.isDirectory() || identity(stat) !== known.id)) drop(key);
      if (stat?.isDirectory() && !watched.has(key)) enter(key, true);
    } catch (error) { failed(error); }
  }
  const close = () => { closed = true; for (const { watcher } of watched.values()) watcher.close(); watched.clear(); };
  try { add('', false); }
  catch (error) { close(); throw error; }
  return { close, onError: act => { failed = act; } };
}

module.exports = { watchTree };
