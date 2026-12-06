import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers.mjs';

let api;
let owner;
before(async () => {
  api = await startApi();
  owner = await api.ownerWithBusiness('+919100000301', { name: 'Asha Traders', state: '29' });
});
after(async () => { await api.close(); });

const at = (action) => `/v1/businesses/${owner.businessId}/${action}`;

function statement(rows) {
  const lines = [];
  for (let i = 0; i < rows; i += 1) lines.push(`${String(1 + (i % 28)).padStart(2, '0')}/04/2026,UPI/${i}/shop,${100 + i},,${100000 + i}`);
  return `Date,Narration,Debit,Credit,Balance\n${lines.join('\n')}`;
}

async function hold(content) {
  const up = await api.call('POST', at('uploads'), { token: owner.token, body: { name: 'bank.csv', content } });
  assert.equal(up.status, 200, up.text);
  return api.call('POST', at('propose'), { token: owner.token, body: { name: 'import_bank', args: { documentSha256: up.body.sha256 } } });
}

test('a bank statement over the hosted row cap is refused before anything is parsed', async () => {
  const refused = await hold(statement(5500));
  assert.equal(refused.status, 200, refused.text);
  assert.equal(refused.body.blocked, true, refused.text);
  assert.equal(refused.body.preview, undefined);
  assert.match(refused.body.reply, /FILE_TOO_LONG_SPLIT_BY_MONTH/);
});

test('a statement within the cap still previews and posts', async () => {
  const held = await hold(statement(300));
  assert.ok(held.body.preview?.token, held.text);
  const done = await api.call('POST', at('confirm'), { token: owner.token, body: { token: held.body.preview.token } });
  assert.equal(done.body.posted, true, done.text);
});
