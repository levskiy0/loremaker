const fs = require('node:fs');
const { parseDoc } = require('./document.cjs');
const { changesFor, verifyReview } = require('./patch.cjs');
const {
  withWriter, target, names, read, check, writeNew, syncDirectory, evacuate, discard,
  conflict, sha, fingerprint, verifyOwner
} = require('./recovery.cjs');

const digest = /^[a-f0-9]{64}$/;
const hex = n => BigInt.asUintN(256, n).toString(16).padStart(64, '0');

// Additive fingerprint over the set of published paths. Streaming rebuilds
// and updates of just the changed rows have exactly the same result.
function contribution(key, hash) {
  if (hash === null || key.startsWith('proposals/')) return 0n;
  if (!digest.test(hash)) conflict('Invalid document hash');
  return BigInt('0x' + sha(JSON.stringify([key, hash])));
}

function revisionFor(entries) {
  let sum = 0n;
  for (const [key, hash] of entries) sum += contribution(key, hash);
  return hex(sum);
}

function revised(base, changes) {
  let sum = BigInt('0x' + base);
  for (const change of changes) {
    sum += contribution(change.path, change.hash) - contribution(change.path, change.expectedHash);
  }
  return hex(sum);
}

function manifest(root) {
  const record = read(target(root, 'project.md'));
  if (!record) return { projectId: null, manifestHash: null };
  const project = parseDoc('project.md', record.bytes);
  if (!project) conflict('Missing v2 manifest');
  return { projectId: project.id, manifestHash: record.hash };
}

// A host has to finish its independent source verification under this lock.
// Never infer a new head from the base supplied with a stale edit.
async function reconcile(input, verify) {
  return withWriter(input, async ctx => {
    const before = manifest(ctx.root);
    const revision = await verify(ctx.root);
    if (!digest.test(revision) || (!before.projectId && revision !== revisionFor([]))) conflict('Invalid revision');
    check(target(ctx.root, 'project.md'), before.manifestHash);
    verifyOwner(ctx);
    ctx.set('head', { ...before, revision });
    return revision;
  });
}

function prepare(ctx, diff, projectId, changes, head) {
  const current = manifest(ctx.root);
  if (head ? head.revision !== diff.base || head.projectId !== current.projectId ||
      head.manifestHash !== current.manifestHash : current.projectId || diff.base !== revisionFor([])) {
    conflict('Stale generation');
  }
  const modified = new Set(), deleted = new Set();
  let manifestHash = current.manifestHash;
  const directories = new Map();
  const entries = changes.map(({ path, expectedHash, hash, bytes }, index) => {
    const old = check(target(ctx.root, path, false, directories), expectedHash);
    const previous = old && parseDoc(path, old.bytes);
    if (old && !previous || (bytes && sha(bytes)) !== hash) conflict(path);
    const next = bytes && parseDoc(path, bytes);
    if (next && previous && next.id !== previous.id) conflict(path);
    if (path === 'project.md') manifestHash = hash;
    if (next) modified.add(next.id);
    else deleted.add(previous.id);
    return { index, path, expectedHash, hash, mode: old?.mode ?? 0o644 };
  });
  if (!manifestHash || current.projectId && current.projectId !== projectId) conflict('Wrong project');
  const revision = revised(diff.base, changes);
  const receipt = {
    revision, changedIds: [...modified].sort(), removedIds: [...deleted].filter(id => !modified.has(id)).sort()
  };
  const journal = {
    version: 1, transactionId: ctx.transactionId, projectId, previous: head?.revision ?? null,
    revision, manifestHash, directory: fingerprint(ctx.root).id, entries
  };
  return { journal, receipt };
}

function install(ctx, entry) {
  verifyOwner(ctx);
  const { file, dir, before, after } = names(ctx, entry);
  check(file, entry.expectedHash);
  if (entry.expectedHash) {
    target(ctx.root, entry.path);
    evacuate(file, before, entry.expectedHash);
  }
  if (entry.hash) {
    target(ctx.root, entry.path);
    check(after, entry.hash);
    if (fingerprint(after).id !== entry.staged.id) conflict(after);
    target(ctx.root, entry.path);
    // Exclusive link publishes complete staged bytes without replacing a
    // manual file created after we checked the destination.
    fs.linkSync(after, file);
    syncDirectory(dir);
    discard(after, entry.hash, file);
  }
}

async function commitPatch(input, diff, { verifyInitial } = {}) {
  const changes = changesFor(diff);
  return withWriter(input, async ctx => {
    const { projectId, checkBase } = await verifyReview(diff);
    const head = ctx.get('head');
    // Only init and copy import verify the entire empty destination under
    // this lock. An ordinary patch must still match the last generation.
    const creating = verifyInitial && changes.some(e => e.path === 'project.md' && e.expectedHash === null);
    if (creating) {
      if (head?.projectId === projectId || changes.some(e => e.expectedHash !== null)) conflict('Invalid initial save');
      verifyInitial(ctx.root, ctx.transactionId, false);
    }
    const { journal, receipt } = prepare(ctx, diff, projectId, changes, creating ? null : head);
    const { entries, manifestHash, revision, transactionId } = journal;
    verifyOwner(ctx);
    ctx.atomic(() => {
      // A vacated path may have belonged to a different project. Recovery
      // must see the empty base and the new journal together.
      if (creating && head) ctx.set('head', null);
      ctx.set('journal', journal);
    });
    for (const entry of entries) {
      if (entry.hash) {
        const { after } = names(ctx, entry, { create: true });
        writeNew(after, changes[entry.index].bytes, entry.mode);
        entry.staged = fingerprint(after);
      }
    }
    ctx.set('journal', journal);
    checkBase();
    for (const entry of entries) install(ctx, entry);
    const directories = new Map();
    for (const entry of entries) {
      const { file, before } = names(ctx, entry, { cache: directories });
      check(file, entry.hash);
      if (entry.hash && fingerprint(file).id !== entry.staged.id) conflict(file);
      check(before, entry.expectedHash);
    }
    check(target(ctx.root, 'project.md'), manifestHash);
    checkBase();
    if (creating) verifyInitial(ctx.root, transactionId, true);
    verifyOwner(ctx);
    ctx.atomic(() => {
      ctx.set('receipt/' + transactionId, receipt);
      ctx.set('head', { projectId, revision, manifestHash });
    });
    return receipt;
  });
}

module.exports = { commitPatch, reconcile, revisionFor };
