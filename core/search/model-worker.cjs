// Offline setup for a trusted, separately provisioned Node installation.
// Install @huggingface/transformers (AutoTokenizer) and onnxruntime-node
// from a prepared offline distribution on this module's resolution path.
// No install script here, no optional import in the editor or lexical path.
//
// Supply one self-contained export per directory with these four files:
// config.json, tokenizer_config.json, tokenizer.json and model.onnx.
// Add lore-model.json containing model (the upstream ID below), revision,
// tokenizerRevision (same upstream revision), dimensions, promptVersion,
// and files (map of those four names to trusted lowercase SHA-256 digests).
// Use the same export's tokenizer. These checks detect mixed artifacts and
// changes, they do not establish the provenance of an untrusted manifest.
// The graph takes int64 input_ids and attention_mask, optionally token_type_ids.
// Export E5 with last_hidden_state or the masked mean sentence_embedding.
// EmbeddingGemma requires the complete 768-dimensional sentence_embedding,
// including projection. Never substitute pooled hidden states for it.

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const families = {
  e5: {
    model: 'intfloat/multilingual-e5-small', dimensions: 384, version: 'e5-v1',
    query: 'query: ', document: 'passage: ', types: ['bert', 'xlm-roberta'],
    tokenizer: /^XLMRobertaTokenizer(Fast)?$/, vocabulary: 'Unigram'
  },
  embeddinggemma: {
    model: 'google/embeddinggemma-300m', dimensions: 768, version: 'embeddinggemma-v1',
    query: 'task: search result | query: ', document: 'title: none | text: ',
    types: ['gemma3_text'], tokenizer: /^GemmaTokenizer(Fast)?$/, vocabulary: 'BPE'
  }
};
function check(valid) {
  if (!valid) throw Error('Incompatible model');
}

// Split complete paragraphs and headings, then split an oversized block
// at Unicode scalar boundaries. Zero overlap keeps block hashes independent.
// Always remeasure the full prompted text including special tokens.
function* paragraphs(text) {
  let lines = [];
  for (const line of text.split(/\r\n|[\r\n\u2028\u2029]/u)) {
    const heading = /^ {0,3}#{1,6}\s/u.test(line);
    if (line.trim() && !heading) {
      lines.push(line);
      continue;
    }
    if (lines.length) yield lines.join('\n');
    lines = [];
    if (heading) yield line;
  }
  if (lines.length) yield lines.join('\n');
}

function* chunks(excerpt, prefix, count) {
  for (const block of paragraphs(excerpt)) {
    let rest = block.trim();
    while (rest) {
      if (count(prefix + rest) <= 384) { yield prefix + rest; break; }
      const chars = Array.from(rest);
      let low = 0, high = chars.length;
      while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (count(prefix + chars.slice(0, middle).join('')) <= 384) low = middle;
        else high = middle;
      }
      check(low > 0);
      yield prefix + chars.slice(0, low).join('');
      rest = chars.slice(low).join('');
    }
  }
}

function normalized(vector, size) {
  check(vector instanceof Float32Array && vector.length === size);
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  check(Number.isFinite(norm) && norm > 0);
  return vector.map(value => value / norm);
}

// Private bounded LRU for this model process. Scope fingerprints include
// principal, canonical root and grant epoch. Only chunk hashes and vectors
// survive a request. Project revision changes need not re-encode other text.
function createScorer(provider) {
  const cache = new Map();
  let bytes = 0;
  return async (excerpts, query, scopeKey, signal) => {
    const { name, dimensions, revision, tokenizer } = provider;
    const family = families[name];
    const version = JSON.stringify([name, revision, tokenizer, dimensions, family.version, scopeKey]);
    const count = input => {
      signal?.throwIfAborted();
      const n = provider.count(input);
      check(Number.isSafeInteger(n) && n > 0);
      return n;
    };
    const encode = async (texts, role) => {
      check(texts.every(input => count(input) <= 384));
      const output = await provider.encode(texts, role);
      signal?.throwIfAborted();
      check(Array.isArray(output) && output.length === texts.length);
      return output.map(vector => normalized(vector, dimensions));
    };
    const [target] = await encode([family.query + query], 'query');
    const pending = new Map(), vectors = new Map();
    let total = 0;
    const keys = excerpts.map(excerpt => {
      const parts = [];
      for (const text of chunks(excerpt, family.document, count)) {
        check(++total <= 512);
        const key = createHash('sha256').update(version).update(text).digest('hex');
        const found = cache.get(key);
        if (found) {
          cache.delete(key);
          cache.set(key, found);
          vectors.set(key, found);
        } else pending.set(key, text);
        parts.push(key);
      }
      check(parts.length);
      return parts;
    });
    const missing = [...pending];
    for (let i = 0; i < missing.length; i += 8) {
      const batch = missing.slice(i, i + 8);
      const encoded = await encode(batch.map(([, input]) => input), 'document');
      encoded.forEach((vector, j) => {
        const key = batch[j][0];
        vectors.set(key, vector);
        while (bytes + vector.byteLength + 512 > 8 * 1024 ** 2 && cache.size) {
          const oldest = cache.keys().next().value;
          bytes -= cache.get(oldest).byteLength + 512;
          cache.delete(oldest);
        }
        cache.set(key, vector);
        bytes += vector.byteLength + 512;
      });
    }
    return keys.map(parts => Math.max(...parts.map(key =>
      vectors.get(key).reduce((dot, value, i) => dot + value * target[i], 0))));
  };
}

const files = ['config.json', 'tokenizer_config.json', 'tokenizer.json', 'model.onnx'];
function fingerprint(dir) {
  return ['lore-model.json', ...files].map(file => {
    const st = fs.lstatSync(path.join(dir, file), { bigint: true });
    const limit = file === 'model.onnx' ? 1024 : file === 'tokenizer.json' ? 64 : 1;
    check(st.isFile() && st.size > 0 && st.size <= limit * 1024 ** 2);
    return [st.ino, st.ctimeNs, st.mtimeNs, st.size].join('/');
  }).join('|');
}

function readExport(name, dir) {
  const family = families[name];
  const stamp = fingerprint(dir);
  const file = key => path.join(dir, key);
  const manifest = JSON.parse(fs.readFileSync(file('lore-model.json'), 'utf8'));
  const { model, revision, tokenizerRevision, dimensions, promptVersion } = manifest;
  check(model === family.model && dimensions === family.dimensions && promptVersion === family.version &&
    typeof revision === 'string' && revision.trim() && tokenizerRevision === revision);
  let diskBytes = fs.statSync(file('lore-model.json')).size;
  const data = {};
  for (const key of files) {
    const buffer = fs.readFileSync(file(key));
    diskBytes += buffer.byteLength;
    check(createHash('sha256').update(buffer).digest('hex') === manifest.files[key]);
    data[key] = key === 'model.onnx' ? buffer : JSON.parse(buffer.toString('utf8'));
  }
  const config = data['config.json'], settings = data['tokenizer_config.json'], tokens = data['tokenizer.json'];
  check(!config.auto_map && !settings.auto_map && !config.trust_remote_code && !settings.trust_remote_code);
  check(family.types.includes(config.model_type) && config.hidden_size === dimensions &&
    family.tokenizer.test(settings.tokenizer_class) && tokens.model.type === family.vocabulary);
  check(Number.isInteger(config.vocab_size) && config.vocab_size > 0 && !tokens.truncation);
  const vocabulary = Object.keys(tokens.model.vocab).length;
  check(vocabulary > 0 && vocabulary <= config.vocab_size && config.vocab_size - vocabulary < 1024);
  const current = () => check(fingerprint(dir) === stamp);
  current();
  return { name, revision, dimensions, current, diskBytes, graph: data['model.onnx'],
    tokenizer: manifest.files['tokenizer.json'] + manifest.files['tokenizer_config.json'] };
}

async function loadProvider(dir, metadata) {
  const { AutoTokenizer, env } = await import('@huggingface/transformers');
  const ort = require('onnxruntime-node');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useFSCache = false;
  env.useBrowserCache = false;
  env.localModelPath = path.dirname(dir) + path.sep;
  const tokenizer = await AutoTokenizer.from_pretrained(path.basename(dir), {
    local_files_only: true, trust_remote_code: false
  });
  const session = await ort.InferenceSession.create(metadata.graph, { executionProviders: ['cpu'], intraOpNumThreads: 2 });
  const { name, dimensions, revision } = metadata;
  const pooled = session.outputNames.includes('sentence_embedding');
  check(pooled || name === 'e5' && session.outputNames.includes('last_hidden_state'));
  check(session.inputNames.includes('input_ids') && session.inputNames.includes('attention_mask') &&
    session.inputNames.every(key => ['input_ids', 'attention_mask', 'token_type_ids'].includes(key)));
  return {
    name, dimensions, revision, tokenizer: metadata.tokenizer,
    count: text => tokenizer(text, { padding: false, truncation: false }).input_ids.dims[1],
    async encode(texts) {
      const inputs = tokenizer(texts, { padding: true, truncation: false });
      const dims = inputs.input_ids.dims;
      check(dims[0] === texts.length && dims[1] <= 384);
      const feeds = {};
      for (const key of session.inputNames) {
        const data = key === 'token_type_ids' && !inputs[key] ? new BigInt64Array(dims[0] * dims[1]) : inputs[key].data;
        feeds[key] = new ort.Tensor('int64', data, dims);
      }
      const output = await session.run(feeds);
      const tensor = pooled ? output.sentence_embedding : output.last_hidden_state;
      const shape = pooled ? [dims[0], dimensions] : [...dims, dimensions];
      check(tensor.type === 'float32' && tensor.dims.length === shape.length &&
        shape.every((size, i) => tensor.dims[i] === size));
      return texts.map((_, i) => {
        if (pooled) return tensor.data.slice(i * dimensions, (i + 1) * dimensions);
        const mean = new Float32Array(dimensions);
        let length = 0;
        for (let j = i * dims[1]; j < (i + 1) * dims[1]; j++) {
          if (!inputs.attention_mask.data[j]) continue;
          length++;
          for (let k = 0; k < dimensions; k++) mean[k] += tensor.data[j * dimensions + k];
        }
        return mean.map(value => value / length);
      });
    }
  };
}

if (require.main === module && process.send) {
  // Never allow a library fallback to HTTP, including during import.
  const offline = () => { throw Error('Offline worker'); };
  globalThis.fetch = offline;
  require('node:net').Socket.prototype.connect = offline;
  const reply = data => process.send({ ...data, rss: process.resourceUsage().maxRSS * 1024 });
  let score, current;
  process.on('disconnect', () => process.exit());
  process.on('message', async request => {
    if (!score) {
      let metadata;
      try { metadata = readExport(request.name, request.dir); }
      catch (error) {
        return reply({ ok: false, reason: error.code === 'ENOENT' ? 'missing-model' : 'incompatible-model' });
      }
      try {
        current = metadata.current;
        const provider = await loadProvider(request.dir, metadata);
        const ready = createScorer(provider);
        // Reject malformed graphs and prompt/tokenizer mismatches at load,
        // even when there are no candidates to rerank in the first query.
        await ready(['offline'], 'probe', 'initialization');
        current();
        score = ready;
        reply({ ok: true, revision: metadata.revision, diskBytes: metadata.diskBytes });
      } catch (error) {
        const missing = ['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND'].includes(error.code);
        reply({ ok: false, reason: missing ? 'adapter-unavailable' : 'incompatible-model' });
      }
      return;
    }
    try {
      current();
      const scores = await score(request.excerpts, request.text, request.scopeKey);
      current();
      reply({ ok: true, scores });
    } catch { reply({ ok: false }); }
  });
}

module.exports = { createScorer };
