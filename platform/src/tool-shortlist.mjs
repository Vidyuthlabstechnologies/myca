// Picks the few tools worth showing the model for one message. The full list is ~370 tools (~60k tokens);
// a shortlist of ~30 cuts each fallback call roughly tenfold. A tool left out can only cause a safe
// "nothing matched", never a wrong action: the model may only call a tool that was offered.

const STOP = new Set(['a', 'an', 'the', 'to', 'of', 'for', 'and', 'or', 'in', 'on', 'at', 'is', 'are', 'was', 'be', 'me', 'my', 'i', 'it', 'this', 'that', 'with', 'from', 'by', 'please', 'can', 'you', 'do', 'did', 'what', 'show', 'give', 'get', 'make', 'want', 'need', 'now', 'all', 'any', 'how', 'much', 'many']);

// What owners say, mapped to the words the tool names and descriptions use.
const SYNONYMS = {
  owe: ['receivable', 'outstanding', 'overdue', 'unpaid'],
  owed: ['receivable', 'outstanding', 'overdue', 'unpaid'],
  due: ['outstanding', 'overdue', 'unpaid'],
  bill: ['invoice', 'purchase'],
  sale: ['invoice', 'sales'],
  sold: ['invoice', 'sales'],
  buy: ['purchase', 'bill'],
  bought: ['purchase', 'bill', 'expense', 'post'],
  spent: ['expense', 'payment', 'post'],
  spend: ['expense', 'payment', 'post'],
  lock: ['lock', 'period', 'close'],
  close: ['close', 'period', 'lock'],
  unlock: ['lock', 'period'],
  paid: ['payment', 'expense', 'receipt'],
  received: ['receipt', 'payment'],
  salary: ['payroll', 'employee'],
  wages: ['payroll', 'employee'],
  staff: ['employee', 'payroll'],
  tax: ['gst', 'tds', 'filing'],
  return: ['filing', 'gstr', 'return'],
  stock: ['inventory', 'sku'],
  item: ['sku', 'inventory'],
  customer: ['party', 'receivable'],
  client: ['party', 'receivable'],
  supplier: ['vendor', 'purchase', 'party'],
  vendor: ['supplier', 'purchase', 'party'],
  bank: ['statement', 'reconciliation', 'transfer'],
  cash: ['balance', 'forecast'],
  profit: ['report', 'pnl', 'statement'],
  loss: ['report', 'pnl', 'statement'],
  reminder: ['reminder', 'collection'],
  cancel: ['cancel', 'credit', 'note'],
  refund: ['credit', 'note'],
};

// Broad read tools offered whenever few tools match, so a vague ask ("how is the money situation?") still has somewhere to go.
const CORE = ['business_summary', 'list_invoices', 'gst_period_summary', 'cash_forecast', 'cash_flow_statement', 'list_expenses', 'list_employees', 'period_status', 'list_reminders', 'list_filings', 'tds_summary', 'list_quotes'];
const MIN_OFFERED = 12;
const CORE_ALWAYS = 6;

const indexes = new WeakMap();

function stem(word) {
  let w = word;
  if (w.length > 4 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 3 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w;
}

function words(text) {
  return String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
}

function indexOf(tools) {
  const cached = indexes.get(tools);
  if (cached) return cached;
  const docs = tools.map((tool) => ({
    name: new Set(words(String(tool.name).replace(/_/g, ' '))),
    body: new Set([...words(tool.description), ...words(Object.keys(tool.parameters?.properties || tool.input_schema?.properties || {}).join(' '))]),
  }));
  const seen = new Map();
  for (const doc of docs) for (const w of new Set([...doc.name, ...doc.body])) seen.set(w, (seen.get(w) || 0) + 1);
  const idf = (w) => Math.log(1 + tools.length / (1 + (seen.get(w) || 0)));
  const built = { docs, idf };
  indexes.set(tools, built);
  return built;
}

// MYCA_MODEL_TOOL_SHORTLIST=all offers every tool (the old behaviour, ~60k tokens a call); a number sets the size.
export function shortlistSize() {
  if (String(process.env.MYCA_MODEL_TOOL_SHORTLIST || '').toLowerCase() === 'all') return Infinity;
  const n = Number(process.env.MYCA_MODEL_TOOL_SHORTLIST);
  return Number.isInteger(n) && n >= 5 ? Math.min(n, 100) : 40;
}

// message weighs 1, its synonyms 0.6, the last turn of the conversation 0.25.
export function shortlistTools(message, tools, { history = [], limit = shortlistSize() } = {}) {
  const list = Array.isArray(tools) ? tools : [];
  if (list.length <= limit) return list;
  const { docs, idf } = indexOf(list);
  const weights = new Map();
  const add = (w, weight) => weights.set(w, Math.max(weights.get(w) || 0, weight));
  for (const w of words(message)) {
    add(w, 1);
    for (const extra of SYNONYMS[w] || []) add(stem(extra), 0.6);
  }
  for (const turn of (history || []).slice(-1)) {
    const text = typeof turn?.content === 'string' ? turn.content : '';
    for (const w of words(text)) add(w, 0.25);
  }
  const scored = list.map((tool, i) => {
    let score = 0;
    for (const [w, weight] of weights) {
      if (docs[i].name.has(w)) score += 3 * weight * idf(w);
      else if (docs[i].body.has(w)) score += weight * idf(w);
    }
    return { tool, score, i };
  }).filter((entry) => entry.score > 0);
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  // Always keep a few broad read tools in the offer: weak word matches ("day", "look") can fill a shortlist with noise.
  const reserve = CORE.slice(0, CORE_ALWAYS).filter((name) => list.some((tool) => tool.name === name));
  const picked = scored.map((entry) => entry.tool).filter((tool) => !reserve.includes(tool.name)).slice(0, Math.max(1, limit - reserve.length));
  const have = new Set(picked.map((tool) => tool.name));
  for (const name of CORE) {
    if (have.has(name) || (!reserve.includes(name) && picked.length >= MIN_OFFERED)) continue;
    const tool = list.find((entry) => entry.name === name);
    if (tool) { picked.push(tool); have.add(name); }
  }
  return picked.slice(0, limit);
}
