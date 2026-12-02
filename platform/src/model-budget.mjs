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
// Inside a hosted-API ledger scope (runWithModelBudget) the business already has its own account, so this keeps it.
export function withModelBudget(key, fn) {
  if (scope.getStore()?.allowance !== undefined) return fn();
  return key && typeof key === 'object' ? scope.run(key, fn) : fn();
}

// The hosted API runs each request for one business with that business's allowance for the day and what it already
// used (from the database). `allowance` is a hard number: 0 means no model calls. onSpent(tokens) is called once when the
// work ends, even if it threw, so the caller can write the spend back.
// Requests for the same business that are running at the same moment on this instance count each other's spend, so
// they cannot all start from the same stale database count. (Other instances are covered only by the database count.)
const active = new Map();

function peersSpent(account) {
  const set = account.id ? active.get(account.id) : null;
  if (!set) return 0;
  let sum = 0;
  for (const other of set) if (other !== account) sum += other.spent;
  return sum;
}

// `load` (optional) reads the allowance and the count from the database. The request is registered BEFORE it runs, so any
// request that finishes while this one is still reading is counted too; a small double count is the safe direction.
export async function runWithModelBudget({ id = '', allowance = 0, used = 0, load = null }, work, onSpent = null) {
  const account = { id, allowance: Math.max(0, Math.floor(Number(allowance) || 0)), base: Math.max(0, Math.floor(Number(used) || 0)), spent: 0, peerFinished: 0 };
  if (id) {
    if (!active.has(id)) active.set(id, new Set());
    active.get(id).add(account);
  }
  try {
    if (load) {
      const got = await load();
      account.allowance = Math.max(0, Math.floor(Number(got?.allowance) || 0));
      account.base = Math.max(0, Math.floor(Number(got?.used) || 0));
    }
    return await scope.run(account, work);
  } finally {
    try {
      if (onSpent) await onSpent(account.spent);
    } finally {
      if (id) {
        const set = active.get(id);
        if (set) {
          // What this request spent stays visible to every request that overlapped it, whether or not their database read caught it.
          for (const other of set) if (other !== account) other.peerFinished += account.spent;
          set.delete(account);
          if (!set.size) active.delete(id);
        }
      }
    }
  }
}

export function hasLedgerScope() {
  return scope.getStore()?.allowance !== undefined;
}

let scopeRequired = false;
// In a multi-tenant service a model call with no business attached is refused, not given an unlimited free ride.
export function requireModelScope(on = true) {
  scopeRequired = Boolean(on);
}

function accountFor(key) {
  if (!key) return null;
  if (key.allowance !== undefined) {
    return { cap: key.allowance, tokens: () => key.base + key.spent + key.peerFinished + peersSpent(key), add: (n) => { key.spent = Math.max(0, key.spent + n); }, valid: () => true };
  }
  const entry = entryFor(key);
  return { cap: budgetCaps().perBusiness, tokens: () => entry.tokens, add: (n) => { entry.tokens = Math.max(0, entry.tokens + n); }, valid: () => perScope.get(key) === entry };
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
  if (scopeRequired && key?.allowance === undefined) return { ok: false, error: 'MODEL_BUDGET_EXCEEDED', limit: 'unscoped' };
  const account = accountFor(key);
  if (account && account.cap !== 0 && account.tokens() >= account.cap) return { ok: false, error: 'MODEL_BUDGET_EXCEEDED', limit: 'business' };
  if (account && account.cap === 0 && key.allowance !== undefined) return { ok: false, error: 'MODEL_BUDGET_EXCEEDED', limit: 'business' };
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
  if (scopeRequired && key?.allowance === undefined) return { ok: false, error: 'MODEL_BUDGET_EXCEEDED', limit: 'unscoped' };
  const account = accountFor(key);
  // A ledger account (hosted API) treats 0 as "no calls"; the in-process cap treats 0 as "off".
  const hard = key && key.allowance !== undefined;
  if (account && (hard || account.cap) && account.tokens() + held > account.cap) return { ok: false, error: 'MODEL_BUDGET_EXCEEDED', limit: 'business' };
  total.tokens += held;
  if (account) account.add(held);
  const day = total.day;
  let settled = false;
  return {
    ok: true,
    settle(actual) {
      if (settled) return;
      settled = true;
      const delta = Math.max(0, Math.floor(Number(actual) || 0)) - held;
      if (total.day === day) total.tokens = Math.max(0, total.tokens + delta);
      if (account && account.valid()) account.add(delta);
    },
  };
}

export function recordModelUsage(usage, fallbackTokens = 0) {
  const tokens = tokensOf(usage) || fallbackTokens;
  if (!tokens) return;
  rollTotal();
  total.tokens += tokens;
  const account = accountFor(scope.getStore());
  if (account) account.add(tokens);
}

export function modelUsageToday() {
  rollTotal();
  const account = accountFor(scope.getStore());
  return { total: total.tokens, business: account ? account.tokens() : 0, caps: budgetCaps() };
}

export function resetModelBudgetForTests() {
  total.day = '';
  total.tokens = 0;
  scopeRequired = false;
}
