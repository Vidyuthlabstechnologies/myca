import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers.mjs';

let api;

before(async () => {
  api = await startApi();
});
after(() => api.close());

async function owner(phone) {
  const session = await api.signIn(phone);
  return { token: session.accessToken };
}

test('the business type chosen at setup is kept and listed', async () => {
  const who = await owner('+919800000201');
  const made = await api.call('POST', '/v1/businesses', { token: who.token, body: { name: 'Chai Point', state: '27', businessType: 'food' } });
  assert.equal(made.status, 200, made.text);
  const listed = await api.call('GET', '/v1/businesses', { token: who.token });
  assert.equal(listed.body.businesses.find((b) => b.id === made.body.business.id).businessType, 'food');
});

test('an unknown business type is refused and a missing one is empty', async () => {
  const who = await owner('+919800000202');
  const bad = await api.call('POST', '/v1/businesses', { token: who.token, body: { name: 'X Stores', state: '27', businessType: 'spaceship' } });
  assert.equal(bad.status >= 400, true);
  assert.match(bad.text, /UNKNOWN_BUSINESS_TYPE/);
  const made = await api.call('POST', '/v1/businesses', { token: who.token, body: { name: 'Plain Stores', state: '27' } });
  assert.equal(made.status, 200, made.text);
  const listed = await api.call('GET', '/v1/businesses', { token: who.token });
  assert.equal(listed.body.businesses.find((b) => b.id === made.body.business.id).businessType, '');
});

test('the owner can change the type later, and a bad value is refused', async () => {
  const who = await owner('+919800000203');
  const made = await api.call('POST', '/v1/businesses', { token: who.token, body: { name: 'Late Stores', state: '27' } });
  const id = made.body.business.id;
  const set = await api.call('POST', `/v1/businesses/${id}/business-type`, { token: who.token, body: { businessType: 'Fashion' } });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.body.businessType, 'fashion');
  const bad = await api.call('POST', `/v1/businesses/${id}/business-type`, { token: who.token, body: { businessType: 'nope' } });
  assert.equal(bad.status, 400, bad.text);
  const listed = await api.call('GET', '/v1/businesses', { token: who.token });
  assert.equal(listed.body.businesses.find((b) => b.id === id).businessType, 'fashion');
});
