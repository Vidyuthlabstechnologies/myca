import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers.mjs';
import { OWNER_OR_CA_TOOLS } from '../../platform/src/tools.mjs';

let api;
let owner;
let staff;
let accountant;

before(async () => {
  api = await startApi();
  owner = await api.ownerWithBusiness('+919100000201', { name: 'Asha Traders', state: '29' });
  for (const [phone, role] of [['+919100000202', 'staff'], ['+919100000203', 'accountant']]) {
    const member = await api.signIn(phone);
    await api.db.query('insert into memberships (user_id, business_id, role) values ($1, $2, $3)', [member.user.id, owner.businessId, role]);
    if (role === 'staff') staff = member;
    else accountant = member;
  }
});
after(async () => { await api.close(); });

const at = (action) => `/v1/businesses/${owner.businessId}/${action}`;

test('staff cannot propose company-level settings, the owner and the accountant can', async () => {
  const args = { tan: 'BLRA12345B' };
  const barred = await api.call('POST', at('propose'), { token: staff.accessToken, body: { name: 'set_tds_deductor', args } });
  assert.equal(barred.status, 403, barred.text);
  assert.equal(barred.body.error, 'OWNER_OR_CA_ONLY');
  for (const who of [owner.token, accountant.accessToken]) {
    const held = await api.call('POST', at('propose'), { token: who, body: { name: 'set_tds_deductor', args } });
    assert.equal(held.status, 200, held.text);
    assert.ok(held.body.preview?.token);
  }
  assert.ok(OWNER_OR_CA_TOOLS.has('set_registration'));
});

test('a settings preview held by the owner cannot be confirmed by staff, and the engine refuses staff even when called directly', async () => {
  const held = await api.call('POST', at('propose'), { token: owner.token, body: { name: 'set_costing_method', args: { method: 'fifo' } } });
  assert.ok(held.body.preview?.token, held.text);
  const stolen = await api.call('POST', at('confirm'), { token: staff.accessToken, body: { token: held.body.preview.token } });
  assert.notEqual(stolen.body.posted, true, stolen.text);
  const state = await api.books(owner.businessId);
  assert.notEqual(state.costingMethod, 'fifo');
  const { runTool } = await import('../../platform/src/tools.mjs');
  const refused = await runTool({ __actor: { userId: 'u1', role: 'staff' } }, 'set_registration', { gstin: '29AABCU9603R1ZX' });
  assert.equal(refused.error, 'OWNER_OR_CA_ONLY');
});

test('a hostile __proto__ key in a query, a proposal or a restore does not pollute the server', async () => {
  const body = '{"name":"list_invoices","args":{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}}}}';
  await api.call('POST', at('query'), { token: owner.token, raw: body });
  await api.call('POST', at('propose'), { token: owner.token, raw: body.replace('list_invoices', 'create_invoice') });
  await api.call('POST', at('replace'), { token: owner.token, raw: '{"state":{"__proto__":{"polluted":"yes"},"company":{"name":"x","country":"IN"}}}' });
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});
