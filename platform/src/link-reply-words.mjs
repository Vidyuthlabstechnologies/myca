const SENTENCE_LEAD = /(^|[.!?]\s+|\n)(Say|Reply)\s+["“]/g;
const INLINE = /; (?:say|reply) "[^"\n]{1,120}"[^.\n]{0,160}/g;
const AFTER_QUOTE = /^\s*(?:to\b|first\b|followed\b|with\b|if\b|for\b|and\b|\.|,|$)/;
const FIELDS = new Set(['reply', 'hint', 'summary', 'effects', 'blockers']);
const LONGEST = 20000;

function sentenceEnd(text, from, inside) {
  let quoted = inside;
  for (let i = from; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === '“') quoted = true;
    else if (ch === '”') quoted = false;
    else if (ch === '\n' && !quoted) return i;
    else if (!quoted && (ch === '.' || ch === '!' || ch === '?') && (i + 1 >= text.length || /\s/.test(text[i + 1]))) return i + 1;
  }
  return text.length;
}

function tidy(text) {
  let result = '';
  let spaces = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t') {
      spaces += 1;
      continue;
    }
    if (spaces && ch !== '\n') result += text.slice(i - spaces, i);
    spaces = 0;
    result += ch;
  }
  return result.trim();
}

export function withoutChatWordsIn(text) {
  const original = String(text);
  if (original.length > LONGEST || !/(?:Say|Reply|say|reply)\s+["“]/.test(original)) return original;
  let out = '';
  let last = 0;
  SENTENCE_LEAD.lastIndex = 0;
  let found;
  while ((found = SENTENCE_LEAD.exec(original))) {
    const start = found.index + found[1].length;
    const opened = found.index + found[0].length;
    const closing = original.slice(opened).search(/["”]/);
    const after = closing < 0 ? '' : original.slice(opened + closing + 1, opened + closing + 12);
    if (closing < 0 || !AFTER_QUOTE.test(after)) continue;
    const end = sentenceEnd(original, opened, true);
    out += original.slice(last, start);
    last = end;
    while (original[last] === ' ' || original[last] === '\t') last += 1;
    SENTENCE_LEAD.lastIndex = Math.max(end, SENTENCE_LEAD.lastIndex);
  }
  out += original.slice(last);
  out = tidy(out.replace(INLINE, ''));
  return out || original;
}

export function withoutChatWords(value, key = '') {
  if (typeof value === 'string') return FIELDS.has(key) ? withoutChatWordsIn(value) : value;
  if (Array.isArray(value)) return value.map((item) => withoutChatWords(item, key));
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const next = {};
    for (const [name, item] of Object.entries(value)) next[name] = withoutChatWords(item, name);
    return next;
  }
  return value;
}
