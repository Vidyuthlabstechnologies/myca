const LEAD = /(^|[.!?:]\s+|\n[ \t]*(?:[·•-][ \t]*)?)(Say|Reply|Type|Write|Send)\b/g;
const INLINE = /\s*[;,]\s*(?:say|reply|type)\s+["“][^"”]*["”][^.\n]*/gi;
const EMPTY_REPLY = 'More detail is needed to do that.';

function sentenceEnd(text, from) {
  let quoted = false;
  for (let i = from; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"' || ch === '“' || ch === '”') quoted = ch === '“' ? true : ch === '”' ? false : !quoted;
    else if (ch === '\n' && !quoted) return i;
    else if (!quoted && (ch === '.' || ch === '!' || ch === '?') && (i + 1 >= text.length || /\s/.test(text[i + 1]))) return i + 1;
  }
  return text.length;
}

export function withoutChatWordsIn(text) {
  const original = String(text);
  if (!/(Say|Reply|Type|Write|Send|say|reply|type)\b/.test(original) || !/["“]/.test(original)) return original;
  let out = original;
  let guard = 0;
  for (let again = true; again && guard < 40; guard += 1) {
    again = false;
    LEAD.lastIndex = 0;
    let found;
    while ((found = LEAD.exec(out))) {
      const start = found.index + found[1].length;
      const end = sentenceEnd(out, start + found[2].length);
      const sentence = out.slice(start, end);
      if (found[2] !== 'Reply' && !/["“]/.test(sentence)) continue;
      const before = out.slice(0, start).replace(/[ \t]+$/, found[1].includes('\n') ? '' : ' ');
      const after = out.slice(end).replace(/^[ \t]+/, '');
      out = `${before}${after}`;
      again = true;
      break;
    }
  }
  out = out.replace(INLINE, '');
  out = out.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return out || EMPTY_REPLY;
}

export function withoutChatWords(value) {
  if (typeof value === 'string') return withoutChatWordsIn(value);
  if (Array.isArray(value)) return value.map(withoutChatWords);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const next = {};
    for (const [key, item] of Object.entries(value)) next[key] = withoutChatWords(item);
    return next;
  }
  return value;
}
