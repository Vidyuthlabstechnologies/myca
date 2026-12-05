import test from 'node:test';
import assert from 'node:assert/strict';
import { allowanceTokens, tokensForMonthlyRupees, modelDay, nextResetAt, createModelLedger } from '../src/model-ledger.mjs';

test('each plan gets about a tenth of its monthly price in model calls, spread over 30 days', () => {
  const essentials = tokensForMonthlyRupees(999, {});
  const pro = tokensForMonthlyRupees(1999, {});
  const firm = tokensForMonthlyRupees(5999, {});
  assert.ok(essentials > 250000 && essentials < 290000, `essentials ${essentials}`);
  assert.ok(pro > 2 * essentials - 5000 && pro < 2 * essentials + 5000, `pro ${pro}`);
  assert.ok(firm > 5.9 * essentials && firm < 6.1 * essentials, `firm ${firm}`);
  // the cost at the blended price never exceeds the share of the price
  const dollars = (tokens) => (tokens / 1e6) * 0.14 * 30 * 88;
  assert.ok(dollars(essentials) <= 99.9 + 1e-6, `monthly cost ${dollars(essentials)} rupees`);
});

test('the share, exchange rate and token price come from the environment', () => {
  const env = { MYCA_MODEL_BUDGET_SHARE: '0.05', MYCA_MODEL_RUPEES_PER_USD: '90', MYCA_MODEL_USD_PER_MTOKEN: '0.20' };
  const tokens = tokensForMonthlyRupees(999, env);
  assert.ok(tokens < tokensForMonthlyRupees(999, {}) / 2, String(tokens));
});

test('trial, lapsed, household, demo, paid and unknown plans each get what they should', () => {
  assert.equal(allowanceTokens({ ok: true, plan: 'pro', trial: { daysLeft: 5 } }, {}), 100000);
  assert.equal(allowanceTokens({ ok: true, plan: 'lapsed', trial: null }, {}), 0);
  assert.equal(allowanceTokens({ ok: true, plan: 'household', trial: null }, {}), 100000);
  assert.equal(allowanceTokens({ ok: true, plan: 'pro', trial: null, demo: true }, {}), 100000);
  assert.equal(allowanceTokens({ ok: true, plan: 'pro', trial: null }, {}), tokensForMonthlyRupees(1999, {}));
  assert.equal(allowanceTokens({ ok: true, plan: 'my-growth', trial: null }, {}), 270000);
  assert.equal(allowanceTokens({ ok: false }, {}), 0);
  assert.equal(allowanceTokens(null, {}), 0);
});

test('the day turns over at midnight India time, not UTC', () => {
  const at = Date.parse('2026-12-03T18:29:00Z'); // 23:59 IST on 3 December
  assert.equal(modelDay(at), '2026-12-03');
  assert.equal(modelDay(at + 2 * 60 * 1000), '2026-12-04');
  assert.equal(nextResetAt(at), '2026-12-03T18:30:00.000Z');
});

test('the ledger reads today and adds with one atomic upsert, ignoring zero and junk', async () => {
  const calls = [];
  const db = { query: async (text, params) => { calls.push({ text, params }); return { rows: [{ tokens: '1234' }], rowCount: 1 }; } };
  const at = Date.parse('2026-12-03T10:00:00Z');
  const ledger = createModelLedger({ db, now: () => at });
  assert.equal(await ledger.used('biz-1'), 1234);
  assert.deepEqual(calls[0].params, ['biz-1', '2026-12-03']);
  await ledger.add('biz-1', 0);
  await ledger.add('biz-1', 'x');
  assert.equal(calls.length, 1);
  await ledger.add('biz-1', 4321.9);
  assert.match(calls[1].text, /on conflict \(business_id, day\) do update set tokens = model_usage\.tokens \+ excluded\.tokens/);
  assert.deepEqual(calls[1].params, ['biz-1', '2026-12-03', 4321]);
});
