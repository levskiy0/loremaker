// Retrieval keys never replace authored text. Fold after splitting camel
// case so both the original identifier and its constituent words survive.
function fold(text) {
  return text.normalize('NFC').toLowerCase().replace(/ß/g, 'ss').replace(/ς/g, 'σ').normalize('NFC');
}

// Keep offsets in the original UTF-16 string. Folding or NFC composition can
// change lengths. Sectioning keeps ordinary words together and only splits
// camel components when the entire word cannot fit in a physical chunk.
function* spans(text, keepBytes = 0) {
  const words = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu;
  const camel = /[\p{Ll}\p{N}](?=\p{Lu})|\p{Lu}(?=\p{Lu}\p{Ll})/gu;
  for (const run of text.matchAll(words)) {
    let start = run.index;
    if (!keepBytes || Buffer.byteLength(run[0]) > keepBytes) {
      for (const boundary of run[0].matchAll(camel)) {
        const end = run.index + boundary.index + boundary[0].length;
        yield { start, end };
        start = end;
      }
    }
    yield { start, end: run.index + run[0].length };
  }
}

function terms(text) {
  const parts = Array.from(spans(text), ({ start, end }) => fold(text.slice(start, end)));
  return { exact: fold(text), parts };
}

// Includes qualified columns, paths and SKUs embedded in paragraphs.
// Do not treat sentence punctuation as part of the next or previous word.
function* tokens(text) {
  const words = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:[._/-][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*/gu;
  for (const match of text.matchAll(words)) {
    const raw = match[0], offset = match.index;
    if (/^[A-Z]?[a-z0-9]+$/.test(raw)) {
      const exact = raw.toLowerCase();
      yield { exact, parts: [exact], offset, offsets: [offset] };
      continue;
    }
    const parts = [], offsets = [];
    for (const { start, end } of spans(raw)) {
      parts.push(fold(raw.slice(start, end)));
      offsets.push(offset + start);
    }
    yield { exact: fold(raw), parts, offset, offsets };
  }
}

module.exports = { terms, tokens, fold, spans };
