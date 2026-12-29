// Own serialized JSON, never references to mutable caller objects. Use
// independent buffers so eviction also releases the backing allocation.
function cache(maxBytes) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError('Invalid cache capacity');
  const entries = new Map();
  let bytes = 0;
  function invalidate(key) {
    if (key === undefined) {
      entries.clear();
      bytes = 0;
    } else if (entries.has(key)) {
      bytes -= entries.get(key).cost;
      entries.delete(key);
    }
  }
  return {
    get bytes() { return bytes; },
    invalidate,
    invalidatePrefix(prefix) {
      for (const key of entries.keys()) if (key.startsWith(prefix)) invalidate(key);
    },
    get(key) {
      const entry = entries.get(key);
      if (!entry) return;
      entries.delete(key);
      entries.set(key, entry);
      return JSON.parse(entry.data.toString());
    },
    put(key, value) {
      if (typeof key !== 'string') throw new TypeError('Expected a string cache key');
      invalidate(key);
      const json = JSON.stringify(value);
      const size = Buffer.byteLength(json);
      // Include UTF-16 key storage and an allowance for each Map entry.
      const cost = size + key.length * 2 + 256;
      if (cost > maxBytes) return;
      while (bytes + cost > maxBytes) invalidate(entries.keys().next().value);
      const data = Buffer.alloc(size);
      data.write(json);
      entries.set(key, { cost, data });
      bytes += cost;
    }
  };
}

// Leave 512 KiB of the 32 MiB budget on the host for workspace cursors
// that outlive a rotated reader. At most two readers share the rest.
const cursorBytes = 512 * 1024;
const payloads = cache((32 * 1024 * 1024 - cursorBytes) / 2);
module.exports = { cache, payloads, cursorBytes };
