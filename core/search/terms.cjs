// Retrieval keys never replace authored text. Fold after splitting camel
// case so both the original identifier and its constituent words survive.
function fold(text) {
  return text.normalize('NFC').toLowerCase().replace(/ß/g, 'ss').replace(/ς/g, 'σ').normalize('NFC');
}

function terms(text) {
  const split = text.replace(/(\p{Ll}|\p{N})(?=\p{Lu})|(\p{Lu})(?=\p{Lu}\p{Ll})/gu, '$& ');
  return { exact: fold(text), parts: fold(split).match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [] };
}

// Includes qualified columns, paths and SKUs embedded in paragraphs.
// Do not treat sentence punctuation as part of the next or previous word.
function* tokens(text) {
  const words = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:[._/-][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*/gu;
  for (const match of text.matchAll(words)) {
    const raw = match[0];
    if (/^[a-z0-9]+$/.test(raw)) yield { exact: raw, parts: [raw], offset: match.index };
    else yield { ...terms(raw), offset: match.index };
  }
}

module.exports = { terms, tokens, fold };
