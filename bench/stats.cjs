function summarize(samples, warmups, errors) {
  if (!Number.isInteger(warmups) || warmups < 0 || warmups >= samples.length) {
    throw new RangeError('Expected a nonnegative warmup count and at least one measured sample.');
  }
  const sorted = samples.slice(warmups).sort((a, b) => a - b);
  const count = sorted.length;
  const rank = fraction => sorted[Math.ceil(count * fraction) - 1];
  return { count, errors, ok: errors === 0, p50: rank(0.5), p95: rank(0.95), p99: rank(0.99) };
}

module.exports = { summarize };
