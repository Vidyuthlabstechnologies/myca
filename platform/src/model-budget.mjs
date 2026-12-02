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
