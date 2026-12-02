import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createBooksRunner } from '../src/books-runner.mjs';
import { createModelLedger, modelDay } from '../src/model-ledger.mjs';
import { reserveModelBudget } from '../../platform/src/model-budget.mjs';
import { startApi, BOOKS_KEY } from './helpers.mjs';

let api;
let ledger;
let allowance;
let runner;
const clock = { at: Date.parse('2026-12-03T10:00:00Z') };

before(async () => {
  api = await startApi();
  ledger = createModelLedger({ db: api.db, now: () => clock.at });
  const vault = { read: async () => [], write: async () => {} };
  runner = createBooksRunner({ db: api.db, now: () => clock.at, vault, booksKey: BOOKS_KEY, modelBudget: { ledger, allowanceFor: async () => allowance } });
});
after(() => api.close());

let counter = 0;
async function business() {
  counter += 1;
  const who = await api.ownerWithBusiness(`+9198000009${String(counter).padStart(2, '0')}`);
  const device = (await api.db.query('select id, user_id from devices order by created_at desc limit 1')).rows[0];
  return { businessId: who.businessId, context: { userId: device.user_id, deviceId: device.id, requestId: `req-${counter}` } };
}

const rowOf = async (businessId) => (await api.db.query('select tokens, calls from model_usage where business_id = $1 and day = $2', [businessId, modelDay(clock.at)])).rows[0];

test('tokens spent inside a request land on that business and accumulate across requests', async () => {
  allowance = 10000;
  const { businessId, context } = await business();
  await runner.withBooks(businessId, context, async () => { reserveModelBudget(1500).settle(1200); });
  await runner.withBooks(businessId, context, async () => { reserveModelBudget(900).settle(800); });
  const row = await rowOf(businessId);
  assert.equal(Number(row.tokens), 2000);
  assert.equal(Number(row.calls), 2);
});

test('a business that used its allowance is refused on the next request, another business is not', async () => {
  allowance = 3000;
  const a = await business();
  const b = await business();
  await runner.withBooks(a.businessId, a.context, async () => { reserveModelBudget(2900).settle(2900); });
  let refused = null;
  await runner.withBooks(a.businessId, a.context, async () => { refused = reserveModelBudget(500); });
  assert.equal(refused.ok, false);
  assert.equal(refused.limit, 'business');
  let other = null;
  await runner.withBooks(b.businessId, b.context, async () => { other = reserveModelBudget(500); other.settle(0); });
  assert.equal(other.ok, true);
});

test('tokens spent are kept even when the request fails and its books change rolls back', async () => {
  allowance = 10000;
  const { businessId, context } = await business();
  await assert.rejects(() => runner.withBooks(businessId, context, async () => { reserveModelBudget(1000).settle(600); throw new Error('later step failed'); }), /later step failed/);
  assert.equal(Number((await rowOf(businessId)).tokens), 600);
});

test('the next day starts again from zero', async () => {
  allowance = 1000;
  const { businessId, context } = await business();
  await runner.withBooks(businessId, context, async () => { reserveModelBudget(900).settle(900); });
  let blocked = null;
  await runner.withBooks(businessId, context, async () => { blocked = reserveModelBudget(500); });
  assert.equal(blocked.ok, false);
  clock.at += 24 * 60 * 60 * 1000;
  let fresh = null;
  await runner.withBooks(businessId, context, async () => { fresh = reserveModelBudget(500); fresh.settle(0); });
  assert.equal(fresh.ok, true);
  clock.at -= 24 * 60 * 60 * 1000;
});

test('when the allowance cannot be read the assistant stops and the books still work', async () => {
  const broken = createBooksRunner({ db: api.db, now: () => clock.at, vault: { read: async () => [], write: async () => {} }, booksKey: BOOKS_KEY, modelBudget: { ledger, allowanceFor: async () => { throw new Error('billing down'); } } });
  const { businessId, context } = await business();
  let slot = null;
  const out = await broken.withBooks(businessId, context, async () => { slot = reserveModelBudget(10); return 'books ok'; });
  assert.equal(out, 'books ok');
  assert.equal(slot.ok, false);
});

test('if the count cannot be read the assistant is paused even though the allowance was read', async () => {
  const broken = createBooksRunner({ db: api.db, now: () => clock.at, vault: { read: async () => [], write: async () => {} }, booksKey: BOOKS_KEY, modelBudget: { ledger: { used: async () => { throw new Error('ledger down'); }, add: async () => {} }, allowanceFor: async () => 1000000000 } });
  const { businessId, context } = await business();
  let slot = null;
  await broken.withBooks(businessId, context, async () => { slot = reserveModelBudget(10); });
  assert.equal(slot.ok, false);
});

test('provider-journal requests are metered too, so /ask cannot bypass the allowance', async () => {
  allowance = 10000;
  const { businessId, context } = await business();
  await runner.withProviderBooks(businessId, context, async () => { reserveModelBudget(900).settle(777); }, {});
  assert.equal(Number((await rowOf(businessId)).tokens), 777);
  allowance = 500;
  let refused = null;
  await runner.withProviderBooks(businessId, context, async () => { refused = reserveModelBudget(100); }, {});
  assert.equal(refused.ok, false);
});

test('read-only and shared-view opens are metered', async () => {
  allowance = 10000;
  const { businessId, context } = await business();
  await runner.withReadOnlyBooks(businessId, context, async () => { reserveModelBudget(400).settle(350); });
  assert.equal(Number((await rowOf(businessId)).tokens), 350);
});

test('the ledger is read before the transaction opens and not again for nested work', async () => {
  allowance = 10000;
  let reads = 0;
  let readOutsideTransaction = true;
  const counting = createBooksRunner({
    db: api.db, now: () => clock.at, vault: { read: async () => [], write: async () => {} }, booksKey: BOOKS_KEY,
    modelBudget: { ledger: { used: async () => { reads += 1; return 0; }, add: async () => {} }, allowanceFor: async () => { readOutsideTransaction = readOutsideTransaction && reads === 0; return 10000; } },
  });
  const { businessId, context } = await business();
  await counting.withBooks(businessId, context, async (_session, q) => {
    await counting.withReadOnlyBooks(businessId, context, async () => {}, { q });
  });
  assert.equal(reads, 1, 'one read for the outer request, none for the nested one');
  assert.equal(readOutsideTransaction, true);
});

test('work that runs inside a caller\'s transaction never reads the ledger through the pool and gets no model calls', async () => {
  let reads = 0;
  const counting = createBooksRunner({
    db: api.db, now: () => clock.at, vault: { read: async () => [], write: async () => {} }, booksKey: BOOKS_KEY,
    modelBudget: { ledger: { used: async () => { reads += 1; return 0; }, add: async () => {} }, allowanceFor: async () => { reads += 1; return 10000; } },
  });
  const { businessId, context } = await business();
  let slot = null;
  await api.db.tx(async (q) => {
    await counting.withBooks(businessId, context, async () => { slot = reserveModelBudget(10); }, { q });
  });
  assert.equal(reads, 0, 'no ledger or allowance read while the caller holds a transaction');
  assert.equal(slot.ok, false);
});
