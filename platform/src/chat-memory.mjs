// Short-term memory: the last few turns, sent to the model word for word.
// Long-term memory: every turn for two years, kept small, and the few that bear on a new message are recalled.
// Both live inside the books, so they are sealed, synced to every device and erased with the business.
const MAX_TURNS = 6;
const MAX_TEXT = 500;

export const ARCHIVE_DAYS = 730;
export const ARCHIVE_MAX = 1200;
const FRESH_DAYS = 90;
const FRESH_CHARS = 200;
const OLD_CHARS = 100;
const RECALL_TURNS = 4;
const RECALL_CHARS = 220;
const DAY_MS = 24 * 60 * 60 * 1000;

function turns(state) {
  if (!Array.isArray(state.chatRecent)) state.chatRecent = [];
  return state.chatRecent;
}

function archive(state) {
  if (!Array.isArray(state.chatArchive)) state.chatArchive = [];
  return state.chatArchive;
}

// Entries are { at: ms, u, a }. Older than 90 days they shrink; older than two years they go.
export function compactArchive(state, now = Date.now()) {
  const list = archive(state);
  const kept = [];
  for (const entry of list) {
    if (!entry || typeof entry.u !== 'string' || typeof entry.a !== 'string' || !Number.isFinite(entry.at)) continue;
    const age = now - entry.at;
    if (age > ARCHIVE_DAYS * DAY_MS) continue;
    const cap = age > FRESH_DAYS * DAY_MS ? OLD_CHARS : FRESH_CHARS;
    kept.push({ at: entry.at, u: entry.u.slice(0, cap), a: entry.a.slice(0, cap) });
  }
  state.chatArchive = kept.length > ARCHIVE_MAX ? kept.slice(kept.length - ARCHIVE_MAX) : kept;
}

export function rememberTurn(state, message, reply, now = Date.now()) {
  const text = String(message || '').trim().slice(0, MAX_TEXT);
  const answer = String(reply || '').trim().slice(0, MAX_TEXT);
  if (!text || !answer) return;
  const list = turns(state);
  list.push({ user: text, assistant: answer });
  if (list.length > MAX_TURNS) list.splice(0, list.length - MAX_TURNS);
  archive(state).push({ at: now, u: text.slice(0, FRESH_CHARS), a: answer.slice(0, FRESH_CHARS) });
  compactArchive(state, now);
}

export function recentTurns(state) {
  const out = [];
  for (const turn of Array.isArray(state.chatRecent) ? state.chatRecent : []) {
    if (!turn || typeof turn.user !== 'string' || typeof turn.assistant !== 'string') continue;
    out.push({ role: 'user', content: turn.user }, { role: 'assistant', content: turn.assistant });
  }
  return out;
}

const STOP = new Set(['the', 'and', 'for', 'was', 'what', 'with', 'this', 'that', 'from', 'have', 'has', 'you', 'your', 'are', 'how', 'did', 'does', 'show', 'tell', 'last', 'about', 'please', 'into', 'any']);

function words(text) {
  return String(text).toLowerCase().normalize('NFKC').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w));
}

// Past turns that share the most (rarer) words with this message, oldest first. Nothing that shares no word.
export function recallTurns(state, message, now = Date.now()) {
  const list = (Array.isArray(state.chatArchive) ? state.chatArchive : []).filter((e) => e && typeof e.u === 'string' && now - e.at <= ARCHIVE_DAYS * DAY_MS);
  const wanted = new Set(words(message));
  if (!wanted.size || !list.length) return [];
  const docs = list.map((e) => new Set(words(`${e.u} ${e.a}`)));
  const df = new Map();
  for (const d of docs) for (const w of d) df.set(w, (df.get(w) || 0) + 1);
  const scored = [];
  docs.forEach((d, i) => {
    let score = 0;
    for (const w of wanted) if (d.has(w)) score += Math.log(1 + list.length / df.get(w));
    if (score > 0) scored.push({ score, i });
  });
  scored.sort((a, b) => b.score - a.score || b.i - a.i);
  const recentCount = turns(state).length;
  const skip = new Set(); // the newest turns are already sent word for word
  for (let k = 1; k <= recentCount; k += 1) skip.add(list.length - k);
  return scored.filter((s) => !skip.has(s.i)).slice(0, RECALL_TURNS).map((s) => s.i).sort((a, b) => a - b).map((i) => list[i]);
}

function dayOf(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// What the assistant knows about this business before it reads the message: facts from the books, plus relevant past chats.
export function memoryBrief(state, message, now = Date.now()) {
  const company = state.company || {};
  const lines = [];
  const facts = [];
  if (company.name) facts.push(`name ${String(company.name).slice(0, 80)}`);
  if (company.businessType) facts.push(`type ${String(company.businessType).slice(0, 60)}`);
  if (company.state) facts.push(`state code ${String(company.state).slice(0, 4)}`);
  const counts = [['customers and suppliers', state.parties], ['invoices', state.invoices], ['bills', state.bills], ['employees', state.employees]]
    .filter(([, v]) => Array.isArray(v) && v.length).map(([label, v]) => `${v.length} ${label}`);
  if (counts.length) facts.push(counts.join(', '));
  if (facts.length) lines.push(`About this business: ${facts.join('; ')}.`);
  const past = recallTurns(state, message, now);
  if (past.length) {
    lines.push('Earlier conversations that may matter (old, so check the books before relying on a figure):');
    for (const e of past) lines.push(`- ${dayOf(e.at)} owner: ${e.u.slice(0, RECALL_CHARS)} | assistant: ${e.a.slice(0, RECALL_CHARS)}`);
  }
  return lines.join('\n');
}

export function forgetChats(state) {
  state.chatRecent = [];
  state.chatArchive = [];
}
