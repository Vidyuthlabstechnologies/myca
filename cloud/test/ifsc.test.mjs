import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers.mjs';
import { createIfsc } from '../src/ifsc.mjs';

const ROW = { BANK: 'HDFC Bank', BRANCH: 'MUMBAI - FORT', ADDRESS: 'Ground Floor, Fort, Mumbai', CITY: 'MUMBAI', STATE: 'MAHARASHTRA', MICR: '400240002', UPI: true };

test('a known IFSC fills the bank, branch and address, and the answer is cached', async () => {
  const seen = [];
  const ifsc = createIfsc({ fetchFn: async (url) => { seen.push(String(url)); return new Response(JSON.stringify(ROW), { status: 200 }); } });
  const first = await ifsc.lookup(' hdfc0000001 ');
  assert.equal(first.ok, true);
  assert.equal(first.bank, 'HDFC Bank');
  assert.equal(first.branch, 'MUMBAI - FORT');
  assert.equal(first.source, 'directory');
  await ifsc.lookup('HDFC0000001');
  assert.equal(seen.length, 1);
  assert.match(seen[0], /\/HDFC0000001$/);
});

test('an IFSC the directory does not know is reported, not guessed', async () => {
  const ifsc = createIfsc({ fetchFn: async () => new Response('Not Found', { status: 404 }) });
  assert.deepEqual(await ifsc.lookup('HDFC0999999'), { ok: false, error: 'IFSC_NOT_FOUND', ifsc: 'HDFC0999999' });
});

test('a malformed IFSC is refused before any call', async () => {
  const ifsc = createIfsc({ fetchFn: async () => { throw new Error('must not be called'); } });
  assert.equal((await ifsc.lookup('HDFC123')).error, 'INVALID_IFSC');
  assert.equal((await ifsc.lookup('')).error, 'INVALID_IFSC');
});

test('when the directory is down the bank code still names the bank, marked incomplete, and unknown codes say unavailable', async () => {
  const ifsc = createIfsc({ fetchFn: async () => { throw new Error('offline'); } });
  const partial = await ifsc.lookup('SBIN0001234');
  assert.equal(partial.ok, true);
  assert.equal(partial.bank, 'State Bank of India');
  assert.equal(partial.complete, false);
  assert.equal(partial.branch, '');
  assert.equal((await ifsc.lookup('ZZZZ0001234')).error, 'IFSC_LOOKUP_UNAVAILABLE');
});

let api;
let owner;
before(async () => {
  api = await startApi({ ifscFetch: async () => new Response(JSON.stringify(ROW), { status: 200 }) });
  owner = await api.ownerWithBusiness('+919400000091', { name: 'Test Traders', gstin: '27AABCU9603R1ZN', state: '27' });
});
after(async () => { await api.close(); });

test('the hosted route looks up an IFSC for a signed-in business member', async () => {
  const ok = await api.call('GET', `/v1/businesses/${owner.businessId}/ifsc?code=HDFC0000001`, { token: owner.token });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.bank, 'HDFC Bank');
  const bad = await api.call('GET', `/v1/businesses/${owner.businessId}/ifsc?code=nope`, { token: owner.token });
  assert.equal(bad.body.error, 'INVALID_IFSC');
  const anon = await api.call('GET', `/v1/businesses/${owner.businessId}/ifsc?code=HDFC0000001`, {});
  assert.equal(anon.status, 401, anon.text);
});
