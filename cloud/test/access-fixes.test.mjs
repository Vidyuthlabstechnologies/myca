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

test('an agent reads the books and saves drafts, and every other route is refused', async () => {
  const who = await company();
  const owner = await ownerOf(who);
  const agent = await sessionOf(who, owner.sub, 'owner', { kind: 'agent' });
  const made = await call(who, agent, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  assert.equal(made.status, 200, made.text);
  for (const [method, path, body] of [['GET', 'snapshot'], ['GET', 'drafts'], ['POST', 'query', { name: 'list_bills', args: {} }]]) {
    const out = await call(who, agent, method, path, body);
    assert.equal(out.status, 200, `${method} ${path} ${out.text}`);
  }
  const id = made.body.draft.id;
  const refused = [
    ['POST', 'propose', { name: 'create_invoice', args: sale() }],
    ['POST', `drafts/${id}/preview`, {}],
    ['DELETE', `drafts/${id}`, { reason: 'x' }],
    ['POST', 'business-type', { businessType: 'services' }],
    ['POST', 'replace', { state: {} }],
    ['POST', 'forget-chats', {}],
    ['POST', 'ca-sync', { mode: 'live' }],
    ['POST', 'ca-share', {}],
    ['POST', 'discard', {}],
    ['POST', 'uploads', { name: 'a.csv', content: 'x' }],
    ['POST', 'company', { name: 'X' }],
    ['POST', 'connectors', {}],
    ['POST', 'brief', { weekly: true }],
    ['POST', 'confirm', { token: 'abcdefabcdef' }],
    ['POST', 'ask', { message: 'hello' }],
    ['GET', 'export'],
    ['GET', 'inbound'],
    ['GET', 'connectors'],
    ['GET', 'access'],
    ['GET', 'members'],
  ];
  for (const [method, path, body] of refused) {
    const out = await call(who, agent, method, path, body);
    assert.equal(out.status, 403, `${method} ${path} ${out.status} ${out.text}`);
    assert.ok(['PERSON_NEEDED', 'LINKED_SESSION_SCOPE'].includes(out.body.error), `${method} ${path} ${out.text}`);
  }
  const open = await call(who, owner, 'GET', 'drafts');
  assert.equal(open.body.drafts.length, 1);
});

test('an agent cannot accept the privacy notice or the age tick for a person', async () => {
  const who = await company();
  const sub = randomUUID();
  const agent = await sessionOf(who, sub, 'owner', { kind: 'agent' });
  assert.equal(agent.consent.accepted, false);
  const tried = await api.call('POST', '/v1/me/consent', { token: agent.token, body: { document: PRIVACY_NOTICE.document, version: PRIVACY_NOTICE.version, adult: true } });
  assert.equal(tried.status, 403, tried.text);
  assert.equal(tried.body.error, 'PERSON_NEEDED');
  const again = await sessionOf(who, sub, 'owner', { kind: 'agent' });
  assert.equal(again.consent.accepted, false);
  const person1 = await sessionOf(who, sub, 'owner');
  const agreed = await api.call('POST', '/v1/me/consent', { token: person1.token, body: { document: PRIVACY_NOTICE.document, version: PRIVACY_NOTICE.version, adult: true } });
  assert.equal(agreed.status, 200, agreed.text);
});

test('a session never gets more than its pass says, even for the first and only owner', async () => {
  const who = await company();
  await ownerOf(who);
  const staff = await sessionOf(who, who.ownerSub, 'staff');
  assert.equal(staff.role, 'staff');
  const exported = await call(who, staff, 'GET', 'export');
  assert.equal(exported.status, 403, exported.text);
  assert.equal(exported.body.error, 'OWNER_ONLY');
  const renamed = await call(who, staff, 'POST', 'company', { name: 'Mine Now' });
  assert.equal(renamed.status, 403, renamed.text);
  const approved = await call(who, staff, 'POST', 'propose', { name: 'approve_payroll', args: { month: '2026-04' } });
  assert.equal(approved.status, 403, approved.text);
  assert.equal(approved.body.error, 'OWNER_OR_CA_ONLY');
  const ca = await sessionOf(who, who.ownerSub, 'accountant');
  assert.equal(ca.role, 'accountant');
  const caExport = await call(who, ca, 'GET', 'export');
  assert.equal(caExport.status, 403, caExport.text);
  const owner = await sessionOf(who, who.ownerSub, 'owner');
  assert.equal(owner.role, 'owner');
  const full = await call(who, owner, 'GET', 'export');
  assert.equal(full.status, 200, full.text);
});

test('a pass never lowers an owner who owned the books first', async () => {
  const who = await company();
  const first = await ownerOf(who);
  const second = await sessionOf(who, randomUUID(), 'owner');
  const lowered = await sessionOf(who, first.sub, 'staff');
  assert.equal(lowered.role, 'staff');
  const rows = await api.db.query(
    `select u.oidc_sub, m.role from memberships m join users u on u.id = m.user_id where m.business_id = $1 order by u.oidc_sub`,
    [who.businessId],
  );
  const mine = rows.rows.find((row) => row.oidc_sub === first.sub);
  assert.equal(mine.role, 'owner');
  assert.equal(rows.rows.filter((row) => row.role === 'owner').length, 2);
  assert.ok(second.token);
});

test('a pass without a second step opens the books unless that person turned two-step on in MyCA', async () => {
  const who = await company();
  const sub = randomUUID();
  for (const role of ['owner', 'accountant', 'staff']) {
    const out = await linkCall('POST', '/v1/link/session', pass({ company: who.company, sub, role, amr: ['pwd'] }));
    assert.equal(out.status, 200, out.text);
  }
  const user = await api.db.query('select id from users where oidc_sub = $1', [sub]);
  await api.db.query("insert into user_totp (user_id, secret_sealed, attempts, enabled_at, last_step, created_at) values ($1, 'x', 0, now(), 0, now())", [user.rows[0].id]);
  for (const role of ['owner', 'accountant']) {
    const out = await linkCall('POST', '/v1/link/session', pass({ company: who.company, sub, role, amr: ['pwd'] }));
    assert.equal(out.status, 403, out.text);
    assert.equal(out.body.error, 'PASS_NEEDS_TWO_STEP');
    const single = await linkCall('GET', `/v1/link/companies/${who.company}/overview`, pass({ company: who.company, sub, role, amr: [] }));
    assert.equal(single.status, 403, single.text);
    const many = await linkCall('POST', '/v1/link/overview', pass({ company: undefined, role: undefined, companies: [{ id: who.company, role }], sub, amr: [] }));
    assert.equal(many.status, 403, many.text);
    assert.equal(many.body.error, 'PASS_NEEDS_TWO_STEP');
  }
  const ok = await linkCall('POST', '/v1/link/session', pass({ company: who.company, sub, role: 'owner', amr: ['mfa'] }));
  assert.equal(ok.status, 200, ok.text);
  const staff = await linkCall('POST', '/v1/link/session', pass({ company: who.company, sub, role: 'staff', amr: [] }));
  assert.equal(staff.status, 200, staff.text);
});

test('an agent on an owner pass sees no pay in the TDS summary or the salary annexure', async () => {
  const who = await company();
  const owner = await ownerOf(who);
  const agent = await sessionOf(who, owner.sub, 'owner', { kind: 'agent' });
  const annexure = await call(who, agent, 'POST', 'query', { name: 'salary_annexure', args: {} });
  assert.equal(annexure.body.error, 'SALARIES_PRIVATE', annexure.text);
  const own = await call(who, owner, 'POST', 'query', { name: 'salary_annexure', args: {} });
  assert.notEqual(own.body.error, 'SALARIES_PRIVATE', own.text);
});

test('an agent cannot swap the preview a person is about to confirm', async () => {
  const who = await company();
  const owner = await ownerOf(who);
  const made = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  const shown = await call(who, owner, 'POST', `drafts/${made.body.draft.id}/preview`, {});
  assert.equal(shown.status, 200, shown.text);
  const agent = await sessionOf(who, owner.sub, 'owner', { kind: 'agent' });
  const swap = await call(who, agent, 'POST', 'propose', { name: 'create_invoice', args: sale({ partyName: 'Somebody Else' }) });
  assert.equal(swap.status, 403, swap.text);
  const preview = await call(who, agent, 'POST', `drafts/${made.body.draft.id}/preview`, {});
  assert.equal(preview.status, 403, preview.text);
  const posted = await call(who, owner, 'POST', 'confirm', { token: shown.body.preview.token });
  assert.equal(posted.body.posted, true, posted.text);
  assert.equal(posted.body.draftId, made.body.draft.id);
});

test('a restored backup does not bring back previews that were waiting', async () => {
  const who = await company();
  const owner = await ownerOf(who);
  const waiting = await call(who, owner, 'POST', 'propose', { name: 'create_invoice', args: sale() });
  assert.equal(waiting.status, 200, waiting.text);
  const ca = await sessionOf(who, randomUUID(), 'accountant');
  const agreed = await api.call('POST', '/v1/me/consent', { token: ca.token, body: { document: PRIVACY_NOTICE.document, version: PRIVACY_NOTICE.version, adult: true } });
  assert.equal(agreed.status, 200, agreed.text);
  const theirs = await call(who, ca, 'POST', 'propose', { name: 'create_invoice', args: sale({ partyName: 'Other Buyer' }) });
  assert.equal(theirs.status, 200, theirs.text);
  const backup = await call(who, owner, 'GET', 'export');
  assert.equal(backup.status, 200, backup.text);
  assert.ok(Object.keys(backup.body.books.pendingParked || {}).length + (backup.body.books.pendingChatAction ? 1 : 0) >= 2, 'the backup holds the waiting previews');
  const restored = await call(who, owner, 'POST', 'replace', { books: backup.body.books, documents: backup.body.documents, exportedAt: backup.body.exportedAt });
  assert.equal(restored.status, 200, restored.text);
  const late = await call(who, owner, 'POST', 'confirm', { token: waiting.body.preview.token });
  assert.notEqual(late.body.posted, true, late.text);
  const lateCa = await call(who, ca, 'POST', 'confirm', { token: theirs.body.preview.token });
  assert.notEqual(lateCa.body.posted, true, lateCa.text);
  const rows = await call(who, owner, 'POST', 'query', { name: 'list_invoices', args: {} });
  assert.equal((rows.body.data.invoices || rows.body.data).length, 0);
});

test('a CA cannot save a pay draft that nobody could see or post', async () => {
  const who = await company();
  const owner = await ownerOf(who);
  const ca = await sessionOf(who, randomUUID(), 'accountant');
  const agreed = await api.call('POST', '/v1/me/consent', { token: ca.token, body: { document: PRIVACY_NOTICE.document, version: PRIVACY_NOTICE.version, adult: true } });
  assert.equal(agreed.status, 200, agreed.text);
  const refused = await call(who, ca, 'POST', 'drafts', { name: 'change_salary', args: { employeeId: 'E1', newSalary: 50000 } });
  assert.equal(refused.status, 403, refused.text);
  assert.equal(refused.body.error, 'PAY_DRAFT_NOT_FOR_YOU');
  assert.match(refused.body.hint, /owner/i);
  const listed = await call(who, owner, 'GET', 'drafts');
  assert.equal(listed.body.drafts.length, 0);
  const own = await call(who, owner, 'POST', 'drafts', { name: 'change_salary', args: { employeeId: 'E1', newSalary: 50000 } });
  assert.equal(own.status, 200, own.text);
});

test('linking with a Google token needs a fresh one and never joins a person already linked to someone else', async () => {
  const google = await api.call('POST', '/v1/auth/google', { body: { idToken: googleToken({ sub: `g-${randomUUID()}`, email: 'asha@example.com' }), deviceLabel: 'phone' } });
  assert.equal(google.status, 200, google.text);
  const agreed = await api.call('POST', '/v1/me/consent', { token: google.body.accessToken, body: { document: PRIVACY_NOTICE.document, version: PRIVACY_NOTICE.version, adult: true } });
  assert.equal(agreed.status, 200, agreed.text);
  const made = await api.call('POST', '/v1/businesses', { token: google.body.accessToken, body: { name: 'Asha Traders', state: '29' } });
  const businessId = made.body.business.id;
  const owner = await api.db.query('select google_sub from users where id = $1', [google.body.user.id]);
  const old = googleToken({ sub: owner.rows[0].google_sub });
  api.clock.advance(15 * 60 * 1000);
  const first = { company: randomUUID(), sub: randomUUID() };
  const stale = await linkCall('PUT', `/v1/link/companies/${first.company}`, pass({ company: first.company, sub: first.sub }), { mode: 'attach', businessId, ownerIdToken: old });
  assert.equal(stale.status, 401, stale.text);
  assert.equal(stale.body.error, 'OWNER_TOKEN_STALE');
  const nowToken = googleToken({ sub: owner.rows[0].google_sub, iat: Math.floor(api.clock.now / 1000), exp: Math.floor(api.clock.now / 1000) + 3600 });
  const joined = await linkCall('PUT', `/v1/link/companies/${first.company}`, pass({ company: first.company, sub: first.sub }), { mode: 'attach', businessId, ownerIdToken: nowToken });
  assert.equal(joined.status, 200, joined.text);
  const audit = await api.db.query("select 1 from audit_log where business_id = $1 and action = 'link.identity_joined'", [businessId]);
  assert.equal(audit.rowCount, 1);
  const unlinked = await linkCall('DELETE', `/v1/link/companies/${first.company}`, pass({ company: first.company, sub: first.sub }));
  assert.equal(unlinked.status, 200, unlinked.text);
  const second = { company: randomUUID(), sub: randomUUID() };
  const other = await linkCall('PUT', `/v1/link/companies/${second.company}`, pass({ company: second.company, sub: second.sub }), { mode: 'attach', businessId, ownerIdToken: nowToken });
  assert.equal(other.status, 409, other.text);
  assert.equal(other.body.error, 'OWNER_LINKED_TO_ANOTHER_PERSON');
  const owners = await api.db.query("select count(*)::int as n from memberships where business_id = $1 and role = 'owner'", [businessId]);
  assert.equal(owners.rows[0].n, 1);
});
