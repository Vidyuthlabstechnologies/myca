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

// Caches of model answers register here so a change of model transport (and the tests) can empty them all at once.
const registry = new Set();

export function modelCache(options) {
  const cache = new LruCache(options);
  registry.add(cache);
  return cache;
}

export function clearModelCaches() {
  for (const cache of registry) cache.clear();
}
