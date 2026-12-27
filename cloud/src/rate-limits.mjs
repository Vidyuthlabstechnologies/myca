import { createHash } from 'node:crypto';

export const LIMITS = Object.freeze({
  signIn: { max: 60, windowSeconds: 600 },
  linkSession: { max: 30, windowSeconds: 600 },
  linkSessionAll: { max: 3000, windowSeconds: 600 },
  ask: { max: 120, windowSeconds: 3600 },
  guide: { max: 240, windowSeconds: 3600 },
  speak: { max: 400, windowSeconds: 3600 },
  askPaused: { max: 1, windowSeconds: 3600 },
  whatsappStranger: { max: 2, windowSeconds: 86400 },
  whatsappMenu: { max: 30, windowSeconds: 3600 },
  crash: { max: 30, windowSeconds: 3600 },
  funnel: { max: 120, windowSeconds: 3600 },
  referralClaim: { max: 10, windowSeconds: 3600 },
  privacyRequest: { max: 10, windowSeconds: 86400 },
  upload: { max: 200, windowSeconds: 3600 },
  bankFeed: { max: 30, windowSeconds: 3600 },
  ifsc: { max: 300, windowSeconds: 3600 },
  gstinCheck: { max: 120, windowSeconds: 3600 },
  quickoBusiness: { max: 300, windowSeconds: 3600 },
  quickoUser: { max: 200, windowSeconds: 3600 },
  portalSignInBusiness: { max: 10, windowSeconds: 3600 },
  portalSignInSubject: { max: 5, windowSeconds: 3600 },
  storeView: { max: 600, windowSeconds: 3600 },
  storeOrderIp: { max: 20, windowSeconds: 3600 },
  storeOrderStore: { max: 300, windowSeconds: 86400 },
  storeOrderAlert: { max: 1, windowSeconds: 900 },
});

function keyOf(kind, who) {
  return `${kind}:${createHash('sha256').update(String(who)).digest('hex').slice(0, 32)}`;
}

export function createMemoryLimiter({ max, windowMs, now = () => Date.now(), maxKeys = 50000 }) {
  const seen = new Map();
  return {
    take(key) {
      const at = now();
      const start = Math.floor(at / windowMs) * windowMs;
      let entry = seen.get(key);
      if (!entry || entry.start !== start) {
        if (seen.size >= maxKeys) for (const [other, value] of seen) if (value.start !== start) seen.delete(other);
        entry = { start, hits: 0 };
        seen.set(key, entry);
      }
      entry.hits += 1;
      if (entry.hits <= max) return { ok: true };
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((start + windowMs - at) / 1000)) };
    },
  };
}

export const USER_REQUESTS = Object.freeze({ max: 1500, windowMs: 10 * 60 * 1000 });

export function createRateLimits({ db, now = () => Date.now(), limits = LIMITS }) {
  async function take(kind, who) {
    const rule = limits[kind];
    if (!rule || !who) return { ok: true };
    const windowMs = rule.windowSeconds * 1000;
    const start = Math.floor(now() / windowMs) * windowMs;
    const found = await db.query(
      `insert into rate_limits (key, window_start, hits) values ($1, $2, 1)
       on conflict (key, window_start) do update set hits = rate_limits.hits + 1
       returning hits`,
      [keyOf(kind, who), new Date(start)],
    );
    if (found.rows[0].hits <= rule.max) return { ok: true };
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((start + windowMs - now()) / 1000)) };
  }

  async function prune() {
    const longest = Math.max(...Object.values(limits).map((rule) => rule.windowSeconds)) * 1000;
    return (await db.query('delete from rate_limits where window_start < $1', [new Date(now() - 2 * longest)])).rowCount;
  }

  return { take, prune };
}
