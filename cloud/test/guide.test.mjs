import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers.mjs';
import { setModelTransport } from '../../platform/src/model-adapter.mjs';

let api;
let owner;
before(async () => {
  api = await startApi();
  owner = await api.ownerWithBusiness('+919200000071', { name: 'Guide Traders', state: '29' });
});
after(async () => {
  setModelTransport(null);
  await api.close();
});

const guide = (body, who = owner) => api.call('POST', `/v1/businesses/${who.businessId}/guide`, { token: who.token, body });

test('the guide answers from the model in the owner\'s language and counts the tokens against the business', async () => {
  const seen = [];
  setModelTransport(async (request) => {
    seen.push(request);
    return { ok: true, response: { stop_reason: 'tool_use', usage: { input_tokens: 120, output_tokens: 30 }, content: [{ type: 'tool_use', name: 'guidance', input: { say: 'కొత్త ఎంట్రీ నొక్కి మీ మొదటి అమ్మకాన్ని నమోదు చేయండి.' } }] } };
  });
  const out = await guide({ lang: 'te', screen: 'home', facts: { invoices: 0, customers: 0, hasGstin: false } });
  assert.equal(out.status, 200, out.text);
  assert.equal(out.body.ok, true);
  assert.match(out.body.say, /ఎంట్రీ/);
  assert.equal(seen.length, 1);
  const allowance = await api.call('GET', `/v1/businesses/${owner.businessId}/assistant-allowance`, { token: owner.token });
  assert.ok(allowance.body.used > 0);
});

test('a refused or wrong-language answer comes back as not ok so the app uses its own line', async () => {
  setModelTransport(async () => ({ ok: true, response: { stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'tool_use', name: 'guidance', input: { say: 'Tap New entry' } }] } }));
  const out = await guide({ lang: 'ta', screen: 'taxes' });
  assert.equal(out.body.ok, false);
  assert.equal(out.body.error, 'GUIDE_REJECTED');
});

test('the guide needs a signed-in user', async () => {
  const anonymous = await api.call('POST', `/v1/businesses/${owner.businessId}/guide`, { body: { lang: 'en' } });
  assert.equal(anonymous.status, 401);
});
