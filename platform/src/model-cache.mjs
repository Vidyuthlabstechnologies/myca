// Small in-memory caches for model answers that do not change: the same wording translated the same way, the same
// payee given the same expense head, the same document read the same way. Only successful answers are stored by callers
// (never a failure, a timeout or a refusal), entries expire, and the oldest-used entry goes first. Nothing is written to
// disk, and each service instance keeps its own cache.
import { createHash } from 'node:crypto';

export class LruCache {
  constructor({ max = 100, ttlMs = 60 * 60 * 1000, now = () => Date.now() } = {}) {
    this.max = Math.max(1, Math.floor(max));
    this.ttlMs = ttlMs;
    this.now = now;
    this.map = new Map();
  }

  get(key) {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (this.ttlMs > 0 && this.now() - hit.at >= this.ttlMs) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.value;
  }

  set(key, value) {
    this.map.delete(key);
    this.map.set(key, { value, at: this.now() });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
    return value;
  }

  get size() {
    return this.map.size;
  }

  clear() {
    this.map.clear();
  }
}

export const sha256Hex = (text) => createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex');

// Text that carries a personal identifier is never kept in any model cache: an Aadhaar-like 12-digit number, a US SSN or
// EIN, or any bare nine-digit number (a TIN written without separators).
export const PERSONAL_ID = /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b|\b\d{3}[ -]?\d{2}[ -]?\d{4}\b|\b\d{2}-?\d{7}\b/;

// Caches of model answers register here so a change of model transport (and the tests) can empty them all at once.
const registry = new Set();
let generation = 0;

export function modelCache(options) {
  const cache = new LruCache(options);
  registry.add(cache);
  return cache;
}

// One cache per business: entries live under the business's own state object (never shared between businesses, and gone
// with it). Without a business to scope to there is nothing to look in and nothing is stored.
export function scopedModelCache(options) {
  const byScope = new WeakMap();
  const forScope = (scope) => {
    if (!scope || typeof scope !== 'object') return null;
    let entry = byScope.get(scope);
    if (!entry || entry.generation !== generation) {
      entry = { generation, cache: new LruCache(options) };
      byScope.set(scope, entry);
    }
    return entry.cache;
  };
  return {
    get: (scope, key) => forScope(scope)?.get(key),
    set: (scope, key, value) => forScope(scope)?.set(key, value),
    clear: (scope) => { if (scope && typeof scope === 'object') byScope.delete(scope); },
  };
}

export function clearModelCaches() {
  generation += 1;
  for (const cache of registry) cache.clear();
}
