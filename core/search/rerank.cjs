const { fork } = require('node:child_process');
const path = require('node:path');
const { fold } = require('./terms.cjs');

const supported = name => name === 'e5' || name === 'embeddinggemma';

// Only a trusted host can supply a profile. The lexical reader projects
// permitted fields before invoking this hook, and binds the request to
// its grant and generation. No model gets refs, headers or raw files.
async function rerank(hits, text, profile, signal) {
  const lexical = reason => ({ hits, mode: 'lexical', reason });
  const discard = () => ({ hits: [], mode: 'lexical', reason: signal?.aborted ? 'cancelled' : 'stale' });
  if (signal?.aborted) return discard();
  if (!profile?.enabled) return lexical(profile?.reason ?? 'disabled');
  const { current, scopeKey, name, score } = profile;
  if (!current || !scopeKey || !supported(name) || typeof score !== 'function') return lexical('unavailable');
  const valid = () => {
    try { return !signal?.aborted && current() === true; } catch { return false; }
  };
  if (!valid()) return discard();
  const key = fold(text.trim());
  const pinned = [], candidates = [];
  for (const hit of hits.slice(0, 100)) {
    if (profile.exact?.(hit) || fold(hit.ref.id) === key || fold(hit.excerpt.trim()) === key) pinned.push(hit);
    else candidates.push(hit);
  }
  if (candidates.length < 2) return { hits, mode: 'lexical' };
  const excerpts = candidates.map(hit => hit.excerpt);
  if (text.length > 8256 || excerpts.some(s => s.length > 65536) ||
      Buffer.byteLength(JSON.stringify(excerpts)) > 2 ** 20) return lexical('input-limit');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const deadline = performance.now() + 600;
  const timer = setTimeout(cancel, 600);
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const interrupted = new Promise(resolve => controller.signal.addEventListener('abort', () => resolve(null)));
    const scores = await Promise.race([interrupted, score(excerpts, text, scopeKey, controller.signal)]);
    if (!valid()) return discard();
    if (controller.signal.aborted || performance.now() >= deadline) return lexical('timeout');
    if (!Array.isArray(scores) || scores.length !== candidates.length || !scores.every(Number.isFinite)) {
      return lexical('bad-output');
    }
    // Stable ordinal ties preserve lexical order. Exact hits are outside
    // both rankings, so the reciprocal rank constant is identical in each.
    const rows = candidates.map((hit, index) => ({ hit, index }));
    rows.sort((a, b) => scores[b.index] - scores[a.index] || a.index - b.index);
    rows.forEach((row, i) => { row.fused = 1 / (60 + row.index + 1) + 1 / (60 + i + 1); });
    rows.sort((a, b) => b.fused - a.fused || a.index - b.index);
    return { hits: [...pinned, ...rows.map(row => row.hit), ...hits.slice(100)], mode: name };
  } catch {
    if (!valid()) return discard();
    return lexical(controller.signal.aborted ? 'timeout' : 'inference-failed');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

// Load separately so cold startup never consumes a search deadline. One
// in-flight request per process, no background queue. A stalled worker
// loses its process and all vectors on cancellation or timeout.
async function openProfile(name, dir) {
  const unavailable = reason => ({ enabled: false, name, reason });
  if (!supported(name)) return unavailable('unsupported-profile');
  if (!dir) return unavailable('missing-model-dir');
  let worker, pending, idle;
  const stats = { modelRssBytes: 0 };
  function close() {
    clearTimeout(idle);
    worker?.kill('SIGKILL');
    worker = null;
    pending?.(null);
  }
  function send(request, signal) {
    if (pending || !worker?.connected || signal?.aborted) return Promise.resolve(null);
    clearTimeout(idle);
    return new Promise(resolve => {
      pending = message => {
        signal?.removeEventListener('abort', close);
        pending = null;
        if (message) {
          stats.modelRssBytes = Math.max(stats.modelRssBytes, message.rss);
          idle = setTimeout(close, 60000);
          idle.unref();
        }
        resolve(message);
      };
      signal?.addEventListener('abort', close, { once: true });
      try { worker.send(request, error => { if (error) close(); }); }
      catch { close(); }
    });
  }
  try {
    worker = fork(require.resolve('./model-worker.cjs'), [], {
      env: { HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' },
      execArgv: ['--max-old-space-size=256'], stdio: ['ignore', 'ignore', 'ignore', 'ipc']
    });
    worker.on('error', close);
    worker.on('exit', close);
    worker.on('message', message => pending?.(message));
    const ready = await send({ name, dir: path.resolve(dir) }, AbortSignal.timeout(30000));
    if (!ready?.ok) {
      close();
      return unavailable(ready?.reason ?? 'load-failed');
    }
    stats.diskBytes = ready.diskBytes;
    stats.revision = ready.revision;
    const score = async (excerpts, text, scopeKey, signal) => {
      const reply = await send({ excerpts, text, scopeKey }, signal);
      if (!reply?.ok) throw Error('Unavailable');
      return reply.scores;
    };
    return { enabled: true, name, score, stats, close };
  } catch {
    close();
    return unavailable('load-failed');
  }
}

module.exports = { rerank, openProfile };
