import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers.mjs';
import { setuProvider, summarize, aaConfig } from '../src/account-aggregator.mjs';
import { parseAaFiData } from '../../platform/src/aa-import.mjs';

const SESSION = {
  status: 'COMPLETED',
  fips: [{
    fipID: 'Setu-FIP',
    accounts: [{
      maskedAccNumber: 'XXXXXX4373',
      data: { account: {
        maskedAccNumber: 'XXXXXX4373', type: 'deposit',
        profile: { holders: { holder: { name: 'Asha Traders' } } },
        summary: { currentBalance: '101666.33', currency: 'INR', branch: 'Jayanagar', balanceDateTime: '2026-12-06T07:50:00+00:00', type: 'CURRENT', ifscCode: 'ICIC0001124' },
        transactions: { transaction: [
          { type: 'CREDIT', amount: '5000.00', currentBalance: '101666.33', narration: 'UPI/Kiran', txnId: 'T1', valueDate: '2026-12-05' },
          { type: 'DEBIT', amount: '1200.00', currentBalance: '96666.33', narration: 'NEFT/Rent', txnId: 'T2', valueDate: '2026-12-04' },
        ] },
      } },
    }],
  }],
};

const calls = [];
async function fakeSetu(url, init = {}) {
  const at = new URL(String(url));
  const body = init.body ? JSON.parse(init.body) : null;
  calls.push({ method: init.method, path: at.pathname, headers: init.headers, body });
  if (at.pathname === '/v2/consents' && init.method === 'POST') return new Response(JSON.stringify({ id: 'C-1', url: 'https://fiu-sandbox.setu.co/v2/consents/webview/C-1', status: 'PENDING' }), { status: 200 });
  if (at.pathname === '/v2/consents/C-1') return new Response(JSON.stringify({ id: 'C-1', status: 'ACTIVE' }), { status: 200 });
  if (at.pathname === '/v2/sessions' && init.method === 'POST') return new Response(JSON.stringify({ id: 'S-1', status: 'PENDING' }), { status: 200 });
  if (at.pathname === '/v2/sessions/S-1') return new Response(JSON.stringify(SESSION), { status: 200 });
  return new Response('{}', { status: 404 });
}

const ENV = { MYCA_AA_PROVIDER: 'setu', MYCA_AA_CLIENT_ID: 'id', MYCA_AA_CLIENT_SECRET: 'secret', MYCA_AA_PRODUCT_INSTANCE_ID: 'pi-1' };

test('config needs the provider and all three credentials, otherwise nothing is switched on', () => {
  assert.equal(aaConfig({}), null);
  assert.equal(aaConfig({ ...ENV, MYCA_AA_CLIENT_SECRET: '' }), null);
  assert.equal(aaConfig(ENV).baseUrl, 'https://fiu-sandbox.setu.co');
  assert.equal(aaConfig({ ...ENV, MYCA_AA_ENV: 'live' }).baseUrl, 'https://fiu.setu.co');
});

test('the provider asks the bank owner for consent, then reads balances and transactions', async () => {
  calls.length = 0;
  const provider = setuProvider(aaConfig(ENV), { fetchFn: fakeSetu, now: () => Date.parse('2026-12-07T00:00:00Z') });
  const made = await provider.createConsent({ mobile: '9876543210' });
  assert.deepEqual([made.ok, made.consentId], [true, 'C-1']);
  assert.equal(calls[0].body.vua, '9876543210');
  assert.equal(calls[0].body.dataRange.from.slice(0, 10), '2026-06-07');
  assert.equal(calls[0].headers['x-product-instance-id'], 'pi-1');
  const data = await provider.fetchData('C-1');
  assert.equal(data.ok, true);
});

test('a session that is not ready is reported, never filled with guesses', async () => {
  const provider = setuProvider(aaConfig(ENV), { fetchFn: async (url, init) => (String(url).endsWith('/v2/sessions') ? new Response(JSON.stringify({ id: 'S' }), { status: 200 }) : new Response(JSON.stringify({ status: 'PENDING' }), { status: 200 })) });
  assert.equal((await provider.fetchData('C-1')).error, 'AA_DATA_NOT_READY');
  const down = setuProvider(aaConfig(ENV), { fetchFn: async () => { throw new Error('down'); } });
  assert.equal((await down.createConsent({ mobile: '9876543210' })).error, 'AA_UNREACHABLE');
});

test('summaries give the bank balance per account and statement JSON the bank import already reads', () => {
  const out = summarize(SESSION);
  assert.equal(out.accounts.length, 1);
  assert.deepEqual([out.accounts[0].maskedNumber, out.accounts[0].balance, out.accounts[0].ifsc, out.accounts[0].transactionCount], ['XXXXXX4373', 101666.33, 'ICIC0001124', 2]);
  const parsed = parseAaFiData(JSON.stringify(out.statement));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[1][3], '5000.00');
  assert.equal(parsed.rows[2][2], '1200.00');
});

let api;
let owner;
let other;
before(async () => {
  api = await startApi({ aaFetch: fakeSetu });
  owner = await api.ownerWithBusiness('+919400000101', { name: 'Asha Traders', gstin: '27AABCU9603R1ZN', state: '27' });
  other = await api.ownerWithBusiness('+919400000102', { name: 'Other Co', state: '29' });
});
after(async () => { await api.close(); });

const post = (who, body) => api.call('POST', `/v1/businesses/${who.businessId}/bank-feed`, { token: who.token, body });

test('without provider keys the route says it is not set up, and offers nothing fake', async () => {
  const status = await api.call('GET', `/v1/businesses/${owner.businessId}/bank-feed`, { token: owner.token });
  assert.equal(status.body.available, false);
  const started = await post(owner, { step: 'start', mobile: '9876543210' });
  assert.equal(started.body.error, 'AA_NOT_CONFIGURED');
});

test('with keys: consent starts, another business cannot use it, and the fetch returns balances', async () => {
  const saved = {};
  for (const [k, v] of Object.entries(ENV)) { saved[k] = process.env[k]; process.env[k] = v; }
  try {
    assert.equal((await post(owner, { step: 'start', mobile: '12345' })).body.error, 'INVALID_MOBILE');
    const started = await post(owner, { step: 'start', mobile: '+91 98765 43210' });
    assert.equal(started.body.ok, true, started.text);
    assert.match(started.body.url, /webview\/C-1$/);
    assert.equal((await post(other, { step: 'fetch', id: started.body.id })).body.error, 'CONSENT_NOT_FOUND');
    const checked = await post(owner, { step: 'status', id: started.body.id });
    assert.equal(checked.body.status, 'ACTIVE');
    const fetched = await post(owner, { step: 'fetch', id: started.body.id });
    assert.equal(fetched.body.ok, true, fetched.text);
    assert.equal(fetched.body.accounts[0].balance, 101666.33);
    assert.ok(fetched.body.statement.Account);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});
