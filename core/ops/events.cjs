const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');

const day = 86400000;

// Private host state. It is not an index: rebuilding or deleting the search
// cache must not lose cursors, history or decisions.
function openLedger(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;
    CREATE TABLE IF NOT EXISTS events (provider TEXT, eventId TEXT, subject TEXT, received INTEGER,
      PRIMARY KEY(provider,eventId)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS event_age ON events(received);
    CREATE TABLE IF NOT EXISTS current (provider TEXT, subject TEXT, eventId TEXT, kind TEXT, sourceTime INTEGER,
      sequence INTEGER, received INTEGER, summary TEXT, PRIMARY KEY(provider,subject)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS current_subject ON current(subject);
    CREATE TABLE IF NOT EXISTS feeds (provider TEXT PRIMARY KEY, cursor TEXT, lastSuccess INTEGER,
      lastAttempt INTEGER, error TEXT, gap INTEGER DEFAULT 0, schedule TEXT) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS actions (id TEXT PRIMARY KEY, state TEXT, created INTEGER, record TEXT) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS audit (action TEXT, at INTEGER, actor TEXT, event TEXT, digest TEXT);`);
  return db;
}

function createEvents({ db, project, now = Date.now, days = 30, limit = 100000 }) {
  const insert = db.prepare('INSERT OR IGNORE INTO events VALUES (?,?,?,?)');
  const previous = db.prepare('SELECT eventId,sourceTime,sequence FROM current WHERE provider=? AND subject=?');
  const replace = db.prepare('INSERT OR REPLACE INTO current VALUES (?,?,?,?,?,?,?,?)');
  const feed = db.prepare('SELECT * FROM feeds WHERE provider=?');
  const success = db.prepare(`INSERT INTO feeds VALUES (?,?,?,?,NULL,?,?) ON CONFLICT(provider) DO UPDATE SET
    cursor=coalesce(excluded.cursor,cursor), lastSuccess=excluded.lastSuccess, lastAttempt=excluded.lastAttempt,
    error=NULL, gap=max(gap,excluded.gap), schedule=coalesce(excluded.schedule,schedule)`);
  const failure = db.prepare(`INSERT INTO feeds(provider,lastAttempt,error) VALUES (?,?,?)
    ON CONFLICT(provider) DO UPDATE SET lastAttempt=excluded.lastAttempt, error=excluded.error`);
  const latest = db.prepare('SELECT * FROM current WHERE subject=? ORDER BY sourceTime DESC, eventId DESC LIMIT 1');

  function sweep(time = now()) {
    db.prepare('DELETE FROM events WHERE received<?').run(time - days * day);
    db.prepare('DELETE FROM current WHERE received<?').run(time - days * day);
    db.prepare(`DELETE FROM events WHERE (provider,eventId) IN
      (SELECT provider,eventId FROM events ORDER BY received DESC, eventId DESC LIMIT -1 OFFSET ?)`).run(limit);
  }
  // Sequence wins when both sides carry one. Otherwise source time, then ID.
  function newer(next, old) {
    if (!old) return true;
    if (next.sequence !== undefined && old.sequence !== null) return next.sequence > old.sequence;
    const time = Date.parse(next.sourceTime);
    return time > old.sourceTime || time === old.sourceTime && next.eventId > old.eventId;
  }
  // Cursor and summaries commit together, so a crash replays instead of losing.
  function ingest(provider, page) {
    const received = now();
    let accepted = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const event of page.events) {
        if (event.subject.project !== project) continue;
        const subject = event.subject.id;
        if (!insert.run(provider, event.eventId, subject, received).changes) continue;
        accepted++;
        if (newer(event, previous.get(provider, subject))) {
          replace.run(provider, subject, event.eventId, event.kind, Date.parse(event.sourceTime),
            event.sequence ?? null, received, event.summary);
        }
      }
      success.run(provider, page.next ?? null, page.lastSuccess ?? received, received, +!!page.gap,
        page.schedule ? JSON.stringify(page.schedule) : null);
      if (accepted) sweep(received);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return { accepted, cursor: feed.get(provider).cursor };
  }
  function health(provider) {
    const row = feed.get(provider);
    return { provider, cursor: row?.cursor ?? null, lastSuccess: row?.lastSuccess ?? null,
      lastAttempt: row?.lastAttempt ?? null, error: row?.error ?? null, gap: !!row?.gap,
      ...row?.schedule && { schedule: JSON.parse(row.schedule) } };
  }
  const fail = (provider, code) => failure.run(provider, now(), code);
  // A last known status is never reported as a live measurement.
  function observe(ref, time = now(), ttl = 60000) {
    const row = ref.project === project && latest.get(ref.id);
    if (!row) return { ref, state: 'unknown', connected: false, lastSuccess: null };
    const source = health(row.provider);
    const connected = !source.error;
    const state = source.lastSuccess === null || time - source.lastSuccess > ttl ? 'stale'
      : connected ? 'live' : 'disconnected';
    return { ref, state, connected, lastSuccess: source.lastSuccess, provider: row.provider, eventId: row.eventId,
      kind: row.kind, sourceTime: new Date(row.sourceTime).toISOString(), receivedAt: row.received,
      ...row.sequence !== null && { sequence: row.sequence }, summary: row.summary };
  }
  const subjects = db.prepare('SELECT subject FROM current WHERE provider=? ORDER BY subject LIMIT 101');
  const current = provider => subjects.all(provider).map(row => ({ ref: { project, id: row.subject } }));
  // Poll while the dashboard service runs. Back off from 30 s to 5 min.
  async function sync(provider, signal, { sleep = (ms, signal) => delay(ms, undefined, { signal, ref: false }),
    changed } = {}) {
    let failures = 0;
    while (!signal.aborted) {
      let wait = 30000;
      try {
        const page = await provider.read(health(provider.id).cursor, signal);
        if (signal.aborted) return;
        const before = health(provider.id);
        const { accepted } = ingest(provider.id, page);
        failures = 0;
        if (page.retryAfter) wait = Math.max(wait, page.retryAfter);
        if (accepted || before.error || before.lastSuccess === null) changed?.();
      } catch (error) {
        if (signal.aborted || ['CLOSED', 'FORBIDDEN', 'UNSUPPORTED'].includes(error.code)) return;
        fail(provider.id, error.code || 'UNAVAILABLE');
        wait = Math.max(error.retryAfter ?? 0, Math.min(30000 * 2 ** failures++, 300000));
        if (failures === 1) changed?.();
      }
      try { await sleep(wait, signal); }
      catch { return; }
    }
  }
  return { ingest, observe, health, current, fail, sweep, sync };
}

module.exports = { openLedger, createEvents };
