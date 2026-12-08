// The assistant's daily allowance for each business, paid for by the business's own subscription.
// A business may spend its plan's model budget (PLANS[plan].caps.aiRupees, worked out from the cost model so every plan keeps a
// 150% margin; docs/product/INDIA-PRICING-COST-MODEL.md) on model calls, spread evenly over the month. A plan without one uses
// MYCA_MODEL_BUDGET_SHARE (default 10%) of its monthly price, and what it used is kept per business per day in Postgres so every instance sees one count.
import { PLANS } from './billing.mjs';

const IST_OFFSET_MS = 330 * 60 * 1000;

function number(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function modelPricing(env = process.env) {
  return {
    share: Math.min(1, number(env, 'MYCA_MODEL_BUDGET_SHARE', 0.1)),
    rupeesPerUsd: Math.max(1, number(env, 'MYCA_MODEL_RUPEES_PER_USD', 88)),
    // Blended price per million tokens: most tokens are Haiku 5.5 routing ($0.10 in, $0.50 out, about $0.14), a few are Sonnet 5.5
    // document reads ($2 in, $10 out), so the blend used to size the daily allowance is higher.
    usdPerMillionTokens: Math.max(0.0001, number(env, 'MYCA_MODEL_USD_PER_MTOKEN', 0.3)),
    trialTokens: Math.floor(number(env, 'MYCA_MODEL_TRIAL_TOKENS', 100000)),
    householdTokens: Math.floor(number(env, 'MYCA_MODEL_HOUSEHOLD_TOKENS', 100000)),
    otherPlanTokens: Math.floor(number(env, 'MYCA_MODEL_DEFAULT_TOKENS', 270000)),
  };
}

// Tokens a day for a monthly price in rupees: share of the price, a thirtieth a day, converted at the blended token price.
export function tokensForMonthlyRupees(monthlyRupees, env = process.env, budgetRupees = null) {
  const price = modelPricing(env);
  const budget = Number.isFinite(budgetRupees) && budgetRupees >= 0 ? budgetRupees : Number(monthlyRupees) * price.share;
  const dollarsPerDay = budget / 30 / price.rupeesPerUsd;
  return Math.max(0, Math.floor((dollarsPerDay / price.usdPerMillionTokens) * 1e6));
}

// entitlement is what billing.entitlement(businessId) returns.
export function allowanceTokens(entitlement, env = process.env) {
  const price = modelPricing(env);
  if (!entitlement || entitlement.ok === false) return 0;
  if (entitlement.trial) return price.trialTokens;
  const plan = String(entitlement.plan || '');
  if (plan === 'lapsed') return 0;
  if (plan === 'household') return price.householdTokens;
  if (entitlement.demo) return price.trialTokens;
  const paid = PLANS[plan];
  if (paid && paid.monthlyRupees > 0) return tokensForMonthlyRupees(paid.monthlyRupees, env, paid.caps?.aiRupees ?? null);
  return price.otherPlanTokens;
}

export function modelDay(at = Date.now()) {
  return new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10);
}

// When today's count starts again: midnight India time, as an ISO instant.
export function nextResetAt(at = Date.now()) {
  const day = modelDay(at);
  return new Date(Date.parse(`${day}T00:00:00Z`) + 24 * 60 * 60 * 1000 - IST_OFFSET_MS).toISOString();
}

export function createModelLedger({ db, now = () => Date.now() }) {
  return {
    async used(businessId) {
      const found = await db.query('select tokens from model_usage where business_id = $1 and day = $2', [businessId, modelDay(now())]);
      return found.rows[0] ? Number(found.rows[0].tokens) : 0;
    },
    async add(businessId, tokens) {
      const n = Math.max(0, Math.floor(Number(tokens) || 0));
      if (!n) return;
      await db.query(
        `insert into model_usage (business_id, day, tokens, calls) values ($1, $2, $3, 1)
         on conflict (business_id, day) do update set tokens = model_usage.tokens + excluded.tokens, calls = model_usage.calls + 1, updated_at = now()`,
        [businessId, modelDay(now()), n],
      );
    },
    // Old rows are only history; keep 90 days.
    async prune() {
      await db.query(`delete from model_usage where day < $1`, [modelDay(now() - 90 * 24 * 60 * 60 * 1000)]);
    },
  };
}
