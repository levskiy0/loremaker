const { conflict } = require('../v2/recovery.cjs');

// An older writer may update the same index without maintaining this
// optional table. Match the published generation, not just its schema.
function hasCategoryPairs(db, project, revision) {
  return !!db.prepare(`SELECT 1 FROM generation WHERE project=? AND revision=?
    AND json_extract(summary,'$.categoryPairRevision')=revision
    AND EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='category_pairs')`)
    .get(project, revision);
}

// One project per index. All mutations happen under the same transaction
// as the corresponding edges and generation, including the initial build.
function categoryPairs(db, project, reset, revision, check) {
  if (!reset && !hasCategoryPairs(db, project, revision)) return;
  if (reset) db.exec(`CREATE TABLE IF NOT EXISTS category_pairs (
    source TEXT, target TEXT, n INTEGER, PRIMARY KEY(source,target)) WITHOUT ROWID;
    DELETE FROM category_pairs`);

  const delta = new Map();
  const update = db.prepare(`INSERT INTO category_pairs VALUES (?,?,?)
    ON CONFLICT(source,target) DO UPDATE SET n=n+excluded.n RETURNING n`);
  const remove = db.prepare('DELETE FROM category_pairs WHERE source=? AND target=?');
  function flush() {
    for (const [from, to, amount] of delta.values()) {
      if (!amount) continue;
      const { n } = update.get(from, to, amount);
      if (n < 0) conflict('Inconsistent category counts');
      if (n === 0) remove.run(from, to);
    }
    delta.clear();
  }
  function add(from, to, amount) {
    if (!from || !to) return;
    const key = from + '/' + to;
    if (!delta.has(key)) delta.set(key, [from, to, 0]);
    delta.get(key)[2] += amount;
    if (delta.size >= 2048) flush();
  }
  function build() {
    const rows = db.prepare(`SELECT s.category,t.category FROM edges e
      JOIN entities s ON s.id=e.source JOIN entities t ON t.id=e.target
      WHERE e.project=? AND e.targetProject=?`);
    rows.setReturnArrays(true);
    for (const [source, target] of rows.iterate(project, project)) {
      check();
      add(source, target, 1);
    }
    flush();
  }

  const category = db.prepare('SELECT category FROM entities WHERE id=?');
  const outgoing = db.prepare(`SELECT e.target,t.category FROM edges e INDEXED BY outgoing
    LEFT JOIN entities t ON t.id=e.target WHERE e.project=? AND e.source=? AND e.targetProject=?`);
  const incoming = db.prepare(`SELECT e.source,s.category FROM edges e INDEXED BY incoming
    JOIN entities s ON s.id=e.source WHERE e.targetProject=? AND e.target=? AND e.project=?`);
  outgoing.setReturnArrays(true);
  incoming.setReturnArrays(true);

  // The new headers are already installed when the old edges are removed.
  // Resolve both old endpoints from 'before' whenever both changed. Touch
  // incoming links only for a move, insertion or removal. Edited sources
  // already own their entire outgoing list, including all self-links.
  function adjust(before, changed, amount) {
    function previous(id) {
      const doc = before.get(id);
      if (doc?.kind === 'entity') return doc.category;
    }
    const subtract = amount < 0;
    for (const id of subtract ? before.keys() : changed) {
      check();
      const old = previous(id), next = category.get(id)?.category;
      const current = subtract ? old : next;
      if (!current) continue;
      for (const [target, to] of outgoing.iterate(project, id, project)) {
        check();
        add(current, subtract && before.has(target) ? previous(target) : to, amount);
      }
      if (old === next) continue;
      for (const [source, from] of incoming.iterate(project, id, project)) {
        check();
        if (!changed.has(source) && !before.has(source)) add(from, current, amount);
      }
    }
    if (!subtract) flush();
  }
  return { build, adjust };
}

module.exports = { categoryPairs, hasCategoryPairs };
