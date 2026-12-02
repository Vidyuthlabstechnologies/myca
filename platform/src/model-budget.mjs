// A daily token budget for the assistant's model calls: one per business session and one for the whole
// process. Counts live in memory, so on a service with several instances each keeps its own count and the
// real ceiling is the cap times the instance count. 0 turns a cap off.
import { AsyncLocalStorage } from 'node:async_hooks';

const scope = new AsyncLocalStorage();
const perScope = new WeakMap();
const total = { day: '', tokens: 0 };

let clock = () => Date.now();
export function setBudgetClock(fn) {
  clock = typeof fn === 'function' ? fn : () => Date.now();
}

function capFrom(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export function budgetCaps() {
  return {
    perBusiness: capFrom('MYCA_MODEL_DAILY_TOKENS_PER_BUSINESS', 300000),
    total: capFrom('MYCA_MODEL_DAILY_TOKENS_TOTAL', 6000000),
  };
}

const today = () => new Date(clock()).toISOString().slice(0, 10);

// Run one owner's request with their budget attached; the key is the session state object.
export function withModelBudget(key, fn) {
  return key && typeof key === 'object' ? scope.run(key, fn) : fn();
}

function entryFor(key) {
  let entry = perScope.get(key);
  if (!entry || entry.day !== today()) {
    entry = { day: today(), tokens: 0 };
    perScope.set(key, entry);
  }
  return entry;
}

function rollTotal() {
  if (total.day !== today()) {
    total.day = today();
    total.tokens = 0;
  }
}

export function checkModelBudget() {
  const caps = budgetCaps();
  rollTotal();
  if (caps.total && total.tokens >= caps.total) return { ok: false, error: 'MODEL_BUDGET_EXCEEDED', limit: 'total' };
  const key = scope.getStore();
  if (key && caps.perBusiness && entryFor(key).tokens >= caps.perBusiness) return { ok: false, error: 'MODEL_BUDGET_EXCEEDED', limit: 'business' };
  return { ok: true };
}

// usage is the provider's own count: Anthropic input_tokens/output_tokens, OpenAI prompt_tokens/completion_tokens.
export function tokensOf(usage) {
  if (!usage || typeof usage !== 'object') return 0;
  const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
  return n(usage.input_tokens) + n(usage.cache_creation_input_tokens) + n(usage.cache_read_input_tokens) + n(usage.output_tokens) + n(usage.prompt_tokens) + n(usage.completion_tokens);
}

const IMAGE_TOKENS = 1600;
const PDF_PAGE_TOKENS = 2000;
const PDF_PAGE_BYTES = 40000;
const PDF_MAX_PAGES = 100;

// A deliberately high guess of what one request will cost to read. Text counts the larger of chars/4 and UTF-8 bytes/3, so
// Indian scripts (about a token a character) are not undercounted; base64 images and PDFs are priced by size, not by their characters.
export function estimateRequestTokens(request) {
  let text = 0;
  let extra = 0;
  const walk = (value) => {
    if (typeof value === 'string') {
      text += Math.max(Math.ceil(value.length / 4), Math.ceil(Buffer.byteLength(value, 'utf8') / 3));
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item);
    } else if (value && typeof value === 'object') {
      if (value.type === 'image' && value.source) { extra += IMAGE_TOKENS; return; }
      if (value.type === 'document' && value.source) {
        const bytes = Math.ceil(String(value.source.data || '').length * 0.75);
        extra += Math.min(PDF_MAX_PAGES, Math.max(1, Math.ceil(bytes / PDF_PAGE_BYTES))) * PDF_PAGE_TOKENS;
        return;
      }
      for (const [key, item] of Object.entries(value)) { text += Math.ceil(key.length / 4); walk(item); }
    }
  };
  walk(request);
  return text + extra;
}

// Hold an estimate before the call so concurrent requests cannot all pass the check and then overspend.
// Everything here is synchronous, so check and hold are one step. Call settle(tokens) with what the call really cost
// (0 for a failure that is known to be unbilled); until then the estimate stays charged.
export function reserveModelBudget(estimate) {
  const caps = budgetCaps();
  rollTotal();
  const key = scope.getStore();
  const held = Math.max(0, Math.floor(Number(estimate) || 0));
  if (caps.total && total.tokens + held > caps.total) return { ok: false, error: 'MODEL_BUDGET_EXCEEDED', limit: 'total' };
  const entry = key ? entryFor(key) : null;
  if (entry && caps.perBusiness && entry.tokens + held > caps.perBusiness) return { ok: false, error: 'MODEL_BUDGET_EXCEEDED', limit: 'business' };
  total.tokens += held;
  if (entry) entry.tokens += held;
  const day = total.day;
  let settled = false;
  return {
    ok: true,
    settle(actual) {
      if (settled) return;
      settled = true;
      const delta = Math.max(0, Math.floor(Number(actual) || 0)) - held;
      if (total.day === day) total.tokens = Math.max(0, total.tokens + delta);
      if (entry && entry.day === day) entry.tokens = Math.max(0, entry.tokens + delta);
    },
  };
}

export function recordModelUsage(usage, fallbackTokens = 0) {
  const tokens = tokensOf(usage) || fallbackTokens;
  if (!tokens) return;
  rollTotal();
  total.tokens += tokens;
  const key = scope.getStore();
  if (key) entryFor(key).tokens += tokens;
}

export function modelUsageToday() {
  rollTotal();
  const key = scope.getStore();
  return { total: total.tokens, business: key ? entryFor(key).tokens : 0, caps: budgetCaps() };
}

export function resetModelBudgetForTests() {
  total.day = '';
  total.tokens = 0;
}
