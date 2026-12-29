const { fail } = require('../query/access.cjs');
const byteCap = 6 * 1024;
const citationCap = 8;

// The receiver sees one JSON array. Counting fragments separately would
// miss escaping, separators, metadata and tokenizer merges at boundaries.
function fitEvidence(items, tokenizer, maxTokens = 2048) {
  if (!Number.isSafeInteger(maxTokens) || maxTokens < 1) fail('INVALID_QUERY');
  const exact = typeof tokenizer?.id === 'string' && !!tokenizer.id && typeof tokenizer.count === 'function';
  // A broken local adapter must never produce a spurious exact count.
  function measure(text) {
    if (!exact) return Buffer.byteLength(text);
    try {
      const n = tokenizer.count(text);
      if (Number.isSafeInteger(n) && n >= 0) return n;
    } catch { /* Fall back to labelled bytes for the entire array. */ }
  }
  const limit = exact ? maxTokens : byteCap;
  const evidence = [];
  let used = measure('[]');
  if (used === undefined) return fitEvidence(items);
  if (used > limit) fail('INVALID_QUERY');
  for (const item of items) {
    if (evidence.length === citationCap) break;
    const size = measure(JSON.stringify([...evidence, item]));
    if (!size) return fitEvidence(items);
    if (size > limit) continue;
    evidence.push(item);
    used = size;
  }
  return { evidence, used, unit: exact ? 'tokens' : 'bytes', exact, truncated: items.length > evidence.length };
}

module.exports = { fitEvidence, citationCap };
