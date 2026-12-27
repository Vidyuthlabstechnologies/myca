import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { startApi, SALE, BOOKS_KEY, googleToken } from './helpers.mjs';
import { createBilling } from '../src/billing.mjs';
import { PRIVACY_NOTICE } from '../src/consent.mjs';
import { openState, storedState } from '../src/books-seal.mjs';

const ISSUER = 'https://stakethread.example.test';
const KEY = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keys = { get: async (kid) => (kid === 'st-1' ? KEY.publicKey : null) };
const SETUP = { entityType: 'company', gstScheme: 'regular', deductsTds: false, pf: false, esi: false };
const DAY = 24 * 60 * 60 * 1000;

let api;
before(async () => {
  api = await startApi({
    link: { issuer: ISSUER, googleClientIds: ['stakethread.apps.test'] },
    linkKeys: keys,
    billing: ({ db, now }) => createBilling({ db, now, fetchImpl: async () => new Response('{}', { status: 404 }), config: { packageName: 'com.mldynamic.myca', productIds: { pro: 'myca_pro_monthly' }, notifyToken: 'n'.repeat(40), serviceAccount: { clientEmail: 'play@test.iam.gserviceaccount.com', privateKey: KEY.privateKey.export({ type: 'pkcs8', format: 'pem' }), tokenUri: 'https://oauth2.googleapis.com/token' }, prices: { pro: 599 } } }),
  });
});
after(async () => { await api.close(); });

function pass(claims = {}) {
  const seconds = Math.floor(api.clock.now / 1000);
  const body = { iss: ISSUER, aud: 'myca-link', sub: randomUUID(), name: 'Kavya Rao', email: 'kavya@example.test', company: randomUUID(), role: 'owner', amr: ['mfa'], jti: randomUUID(), iat: seconds, exp: seconds + 60, ...claims };
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const signing = `${part({ alg: 'RS256', kid: 'st-1', typ: 'JWT' })}.${part(body)}`;
  return { token: `${signing}.${createSign('RSA-SHA256').update(signing).sign(KEY.privateKey).toString('base64url')}` };
}

const linkCall = (method, path, made, body) => api.call(method, path, { headers: { authorization: `Link ${made.token}` }, ...(body === undefined ? {} : { body }) });

async function company() {
  const who = { company: randomUUID(), ownerSub: randomUUID() };
  const made = await linkCall('PUT', `/v1/link/companies/${who.company}`, pass({ company: who.company, sub: who.ownerSub }), { mode: 'create', name: 'Dynamic Labs Pvt Ltd', state: '36', gstin: '36AAACD0000D1ZQ', businessType: 'services', ...SETUP });
  assert.equal(made.status, 200, made.text);
  who.businessId = made.body.businessId;
  return who;
}

async function person(who, role = 'owner', extra = {}) {
  const sub = extra.sub || randomUUID();
  const out = await linkCall('POST', '/v1/link/session', pass({ company: who.company, sub, role, ...extra }));
  assert.equal(out.status, 200, out.text);
  if (extra.kind !== 'agent') {
    const agreed = await api.call('POST', '/v1/me/consent', { token: out.body.accessToken, body: { document: PRIVACY_NOTICE.document, version: PRIVACY_NOTICE.version, adult: true } });
    assert.equal(agreed.status, 200, agreed.text);
  }
  return { token: out.body.accessToken, sub };
}


const today = () => new Date(api.clock.now).toISOString().slice(0, 10);
const sale = (extra = {}) => ({ ...SALE, date: today(), ...extra });
const biz = (who, path) => `/v1/businesses/${who.businessId}/${path}`;
const call = (who, user, method, path, body) => api.call(method, biz(who, path), { token: user.token, ...(body === undefined ? {} : { body }) });

async function ownerOf(who) {
  const out = await linkCall('POST', '/v1/link/session', pass({ company: who.company, sub: who.ownerSub, role: 'owner' }));
  assert.equal(out.status, 200, out.text);
  const agreed = await api.call('POST', '/v1/me/consent', { token: out.body.accessToken, body: { document: PRIVACY_NOTICE.document, version: PRIVACY_NOTICE.version, adult: true } });
  assert.equal(agreed.status, 200, agreed.text);
  return { token: out.body.accessToken, sub: who.ownerSub };
}

async function sessionOf(who, sub, role, extra = {}) {
  const out = await linkCall('POST', '/v1/link/session', pass({ company: who.company, sub, role, ...extra }));
  assert.equal(out.status, 200, out.text);
  return { token: out.body.accessToken, role: out.body.role, consent: out.body.consent, sub };
}

async function member(who, role) {
  const out = await sessionOf(who, randomUUID(), role);
  const agreed = await api.call('POST', '/v1/me/consent', { token: out.token, body: { document: PRIVACY_NOTICE.document, version: PRIVACY_NOTICE.version, adult: true } });
  assert.equal(agreed.status, 200, agreed.text);
  return out;
}

async function posts(who, user, name, args) {
  const asked = await call(who, user, 'POST', 'propose', { name, args });
  assert.equal(asked.status, 200, asked.text);
  assert.ok(asked.body.preview && asked.body.preview.token, asked.text);
  return asked.body.preview.token;
}

test('opening balance and owner money by propose and confirm: owner and accountant post, staff and an agent do not, a double tap posts once', async () => {
  const who = await company();
  const owner = await ownerOf(who);
  const ca = await member(who, 'accountant');
  const staff = await member(who, 'staff');
  const agent = await sessionOf(who, owner.sub, 'owner', { kind: 'agent' });

  const token = await posts(who, owner, 'record_opening_balance', { account: 'bank', amount: 40000, date: '2026-04-01' });
  const [first, second] = await Promise.all([call(who, owner, 'POST', 'confirm', { token }), call(who, owner, 'POST', 'confirm', { token })]);
  assert.equal(first.status, 200, first.text);
  assert.equal(second.status, 200, second.text);
  assert.match(first.body.reply, /40,000\.00/);
  const afterTap = await call(who, owner, 'POST', 'query', { name: 'list_owner_entries', args: {} });
  assert.equal((afterTap.body.data || afterTap.body).entries.length, 1, 'the second tap posts nothing more');

  const repeated = await call(who, owner, 'POST', 'propose', { name: 'record_opening_balance', args: { account: 'bank', amount: 5, date: '2026-04-01' } });
  assert.equal(repeated.body.blocked, true, repeated.text);
  assert.match(repeated.body.reply, /already has an opening balance/);

  const caToken = await posts(who, ca, 'record_owner_money', { kind: 'in', amount: 10000, date: '2026-04-02', paidBy: 'bank' });
  const caDone = await call(who, ca, 'POST', 'confirm', { token: caToken });
  assert.equal(caDone.body.posted, true, caDone.text);

  for (const name of ['record_opening_balance', 'record_owner_money']) {
    const refused = await call(who, staff, 'POST', 'propose', { name, args: { account: 'cash', kind: 'in', amount: 1, date: '2026-04-03', paidBy: 'cash' } });
    assert.equal(refused.status, 403, refused.text);
    assert.equal(refused.body.error, 'OWNER_OR_CA_ONLY');
    const asAgent = await call(who, agent, 'POST', 'propose', { name, args: { account: 'cash', kind: 'in', amount: 1, date: '2026-04-03', paidBy: 'cash' } });
    assert.equal(asAgent.status, 403, asAgent.text);
    assert.equal(asAgent.body.error, 'PERSON_NEEDED');
  }
  const draft = await call(who, agent, 'POST', 'drafts', { name: 'record_owner_money', args: { kind: 'in', amount: 3, date: '2026-04-03', paidBy: 'bank' } });
  assert.equal(draft.status, 200, draft.text);

  const entries = await call(who, owner, 'POST', 'query', { name: 'list_owner_entries', args: {} });
  assert.equal(entries.status, 200, entries.text);
  assert.equal((entries.body.data || entries.body).waitingForCa, 2);
});

test('the link uses set_business_address (owner only) and complete_reminder, and quotes and repeating entries take a place of supply', async () => {
  const who = await company();
  const owner = await ownerOf(who);
  const staff = await member(who, 'staff');
  const address = { address: '12 MG Road', city: 'Hyderabad', pin: '500001' };
  const refused = await call(who, staff, 'POST', 'propose', { name: 'set_business_address', args: address });
  assert.equal(refused.status, 403, refused.text);
  const token = await posts(who, owner, 'set_business_address', address);
  const done = await call(who, owner, 'POST', 'confirm', { token });
  assert.equal(done.body.posted, true, done.text);

  const remToken = await posts(who, owner, 'add_reminder', { text: 'Call the CA', due: '2026-12-30' });
  assert.equal((await call(who, owner, 'POST', 'confirm', { token: remToken })).body.posted, true);
  const complete = await call(who, owner, 'POST', 'propose', { name: 'complete_reminder', args: { id: 'REM-0001' } });
  assert.equal(complete.status, 200, complete.text);
  assert.ok(complete.body.preview && complete.body.preview.token, complete.text);
  const closed = await call(who, owner, 'POST', 'confirm', { token: complete.body.preview.token });
  assert.equal(closed.body.posted, true, closed.text);
  const again = await call(who, owner, 'POST', 'propose', { name: 'complete_reminder', args: { id: 'REM-0001' } });
  assert.equal(again.body.posted === true, false);

  const lines = [{ description: 'Fabric', hsn: '5208', qty: 1, rate: 1000, gstRate: 18 }];
  const quote = await call(who, owner, 'POST', 'propose', { name: 'create_quote', args: { partyName: 'Kiran Stores', partyState: '29', lines, date: today() } });
  assert.equal(quote.status, 200, quote.text);
  assert.notEqual(quote.body.reply, 'Some of the details were missing or not in the right form, so nothing was changed.');
  const quoteDone = await call(who, owner, 'POST', 'confirm', { token: quote.body.preview.token });
  assert.equal(quoteDone.body.posted, true, quoteDone.text);
  const recur = await call(who, owner, 'POST', 'propose', { name: 'add_recurring', args: { kind: 'invoice', every: 'month', startDate: today(), partyName: 'Kiran Stores', partyState: '29', lines } });
  assert.equal(recur.status, 200, recur.text);
  assert.ok(recur.body.preview && recur.body.preview.token, recur.text);
  const convert = await call(who, owner, 'POST', 'propose', { name: 'convert_quote', args: { id: 'QT-0001', date: today(), partyState: '27' } });
  assert.equal(convert.status, 200, convert.text);
  assert.ok(convert.body.preview && convert.body.preview.token, convert.text);
});

const PDF = `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n').toString('base64')}`;
const PNG = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('pretend image bytes')]).toString('base64')}`;
const JPG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('pretend jpeg bytes')]).toString('base64')}`;
const EXE = `data:application/octet-stream;base64,${Buffer.concat([Buffer.from('MZ'), Buffer.from([0, 3, 0, 0, 0]), Buffer.from('program')]).toString('base64')}`;

test('papers sent through the link: text, PDF, JPG and PNG by their first bytes up to 5 MB, and the stored paper opens again for the same company only', async () => {
  const who = await company();
  const other = await company();
  const owner = await ownerOf(who);
  const otherOwner = await ownerOf(other);
  const ca = await member(who, 'accountant');
  const staff = await member(who, 'staff');
  const agent = await sessionOf(who, owner.sub, 'owner', { kind: 'agent' });

  const stored = {};
  for (const [label, content, type, firstBytes] of [['text', 'Bill 4411\nTotal 1180.00\n', 'text/plain', Buffer.from('Bill 4411')], ['pdf', PDF, 'application/pdf', Buffer.from('%PDF-')], ['png', PNG, 'image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47])], ['jpg', JPG, 'image/jpeg', Buffer.from([0xff, 0xd8, 0xff])]]) {
    const up = await call(who, owner, 'POST', 'uploads', { name: `${label}.bin`, content });
    assert.equal(up.status, 200, `${label}: ${up.text}`);
    assert.match(up.body.sha256, /^[0-9a-f]{64}$/);
    stored[label] = up.body.sha256;
    const again = await call(who, owner, 'POST', 'uploads', { name: `${label}.bin`, content });
    assert.equal(again.body.sha256, up.body.sha256, 'the same paper twice is one paper');
    for (const person of [owner, ca, staff]) {
      const got = await call(who, person, 'GET', `documents/${up.body.sha256}`);
      assert.equal(got.status, 200, `${label}: ${got.text.slice(0, 100)}`);
      assert.match(got.headers.get('content-type'), new RegExp(type.replace('/', '\\/')));
      assert.match(got.headers.get('content-disposition'), /^attachment; filename="[0-9a-f]{16}\.(txt|pdf|png|jpg)"$/);
      assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(got.bytes.subarray(0, firstBytes.length).equals(firstBytes), true, `${label} bytes`);
    }
    const twice = await call(who, owner, 'GET', `documents/${up.body.sha256}`);
    assert.equal(twice.status, 200);
  }
  assert.equal((await call(who, owner, 'GET', `documents/${stored.pdf}`)).bytes.toString('latin1').startsWith('%PDF-1.4'), true);

  assert.equal((await call(other, otherOwner, 'GET', `documents/${stored.text}`)).status, 404);
  assert.equal((await api.call('GET', `/v1/businesses/${who.businessId}/documents/${stored.text}`, { token: otherOwner.token })).status, 404);
  const asAgent = await call(who, agent, 'GET', `documents/${stored.text}`);
  assert.equal(asAgent.status, 403, asAgent.text);
  assert.equal(asAgent.body.error, 'PERSON_NEEDED');
  assert.equal((await call(who, owner, 'GET', 'documents/not-a-hash')).status, 400);
  assert.equal((await call(who, owner, 'GET', `documents/${'0'.repeat(64)}`)).status, 404);
  assert.equal((await call(who, owner, 'POST', `documents/${stored.text}`, {})).status, 404);

  const refusedExe = await call(who, owner, 'POST', 'uploads', { name: 'tool.exe', content: EXE });
  assert.equal(refusedExe.status, 415, refusedExe.text);
  assert.equal(refusedExe.body.error, 'FILE_TYPE_NOT_ALLOWED');
  const lying = await call(who, owner, 'POST', 'uploads', { name: 'bill.pdf', content: `data:application/pdf;base64,${Buffer.from('MZ then more bytes').toString('base64')}` });
  assert.equal(lying.status, 415, lying.text);
  const wrongKind = await call(who, owner, 'POST', 'uploads', { name: 'bill.png', content: PDF.replace('application/pdf', 'image/png') });
  assert.equal(wrongKind.status, 415, wrongKind.text);
  assert.equal(wrongKind.body.error, 'FILE_TYPE_MISMATCH');
  const big = await call(who, owner, 'POST', 'uploads', { name: 'big.txt', content: 'a'.repeat(5 * 1024 * 1024 + 1) });
  assert.equal(big.status, 413, big.text);
  assert.equal(big.body.error, 'FILE_TOO_BIG');
  const justFits = await call(who, owner, 'POST', 'uploads', { name: 'fits.txt', content: 'a'.repeat(5 * 1024 * 1024) });
  assert.equal(justFits.status, 200, justFits.text.slice(0, 200));
  const empty = await call(who, owner, 'POST', 'uploads', { name: 'none.txt', content: '' });
  assert.equal(empty.status, 400, empty.text);
});

test('a session from the link gets replies with no chat words, an ordinary session still does', async () => {
  const who = await company();
  const owner = await ownerOf(who);
  const asked = await call(who, owner, 'POST', 'propose', { name: 'set_business_address', args: { address: '12 MG Road', city: 'Hyderabad', pin: '500001' } });
  assert.equal(asked.status, 200, asked.text);
  assert.doesNotMatch(asked.body.reply, /Reply "yes"|confirm [0-9a-f]{12}/);
  assert.match(asked.body.reply, /Nothing is posted yet\./);
  assert.ok(asked.body.preview.token, 'the token is still carried for the confirm call');
  const said = await call(who, owner, 'POST', 'ask', { message: 'reconcile my bank' });
  assert.doesNotMatch(JSON.stringify(said.body), /Say "|Reply "/);

  const plain = await api.ownerWithBusiness('+919800000071');
  const plainAsked = await api.call('POST', `/v1/businesses/${plain.businessId}/propose`, { token: plain.token, body: { name: 'set_business_address', args: { address: '12 MG Road', city: 'Hyderabad', pin: '500001' } } });
  assert.equal(plainAsked.status, 200, plainAsked.text);
  assert.match(plainAsked.body.reply, /Reply "yes"/);
});
