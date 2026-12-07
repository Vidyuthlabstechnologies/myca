import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers.mjs';
import { setModelTransport } from '../../platform/src/model-adapter.mjs';

let api;
let owner;
before(async () => {
  api = await startApi();
  owner = await api.ownerWithBusiness('+919200000072', { name: 'Memory Traders', state: '29' });
});
after(async () => {
  setModelTransport(null);
  await api.close();
});

const post = (path, who = owner, body = {}) => api.call('POST', `/v1/businesses/${who.businessId}/${path}`, { token: who.token, body });

test('forget-chats erases the long chat memory and needs a signed-in owner', async () => {
  const asked = await post('ask', owner, { message: 'who owes me money?' });
  assert.equal(asked.status, 200, asked.text);
  const out = await post('forget-chats');
  assert.equal(out.status, 200, out.text);
  assert.equal(out.body.ok, true);
  assert.ok(out.body.forgotten >= 1);
  const again = await post('forget-chats');
  assert.equal(again.body.forgotten, 0);
  const anonymous = await api.call('POST', `/v1/businesses/${owner.businessId}/forget-chats`, { body: {} });
  assert.equal(anonymous.status, 401);
});
