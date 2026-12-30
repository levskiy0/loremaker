// A record has a short plain description in its header and a Markdown body.
// The body is the article. Lines like <!-- document: Name --> start further
// documents. Any other Markdown reader simply skips such a line.
const documentLine = '<!--[ \\t]*document:[ \\t]*(\\S[^\\r\\n]*?)[ \\t]*-->[ \\t]*';

const rich = /[*`|<[\]\n\r]|^(?:#|>|[-+] |\d+[.)] |={3}|-{3}|~{3}| {4}|\t)/;
// A plain opening line works as the description. Anything richer stays put.
function lead(text) {
  const [first, ...rest] = text.split(/\n[ \t]*\n/);
  const description = first.trim();
  if (!description || description.length > 280 || rich.test(first.replace(/\s+$/, ''))) return { body: text };
  return { description, body: rest.join('\n\n').replace(/^\n+/, '') };
}

module.exports = { documentLine, lead };
