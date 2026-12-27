import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { startApi, googleToken, SALE } from './helpers.mjs';
import { PRIVACY_NOTICE } from '../src/consent.mjs';

const ISSUER = 'https://stakethread.example.test';
const STAKETHREAD_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 });
const OTHER_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keys = { get: async (kid) => (kid === 'st-1' ? STAKETHREAD_KEY.publicKey : null) };
const SETUP = { entityType: 'company', gstScheme: 'regular', deductsTds: true, tan: 'BLRA12345B', pf: false, esi: false };

let api;
before(async () => { api = await startApi({ link: { issuer: ISSUER, googleClientIds: ['stakethread.apps.test'] }, linkKeys: keys }); });
after(async () => { await api.close(); });

function pass(claims = {}, { kid = 'st-1', privateKey = STAKETHREAD_KEY.privateKey, alg = 'RS256' } = {}) {
  const seconds = Math.floor(api.clock.now / 1000);
  const body = { iss: ISSUER, aud: 'myca-link', sub: randomUUID(), name: 'Kavya Rao', email: 'kavya@example.test', company: randomUUID(), role: 'owner', amr: ['mfa'], jti: randomUUID(), iat: seconds, exp: seconds + 60, ...claims };
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const signing = `${part({ alg, kid, typ: 'JWT' })}.${part(body)}`;
  return { token: `${signing}.${createSign('RSA-SHA256').update(signing).sign(privateKey).toString('base64url')}`, claims: body };
}

const withPass = (made) => ({ headers: { authorization: `Link ${made.token}` } });
const link = (method, path, made, body) => api.call(method, path, { ...withPass(made), ...(body === undefined ? {} : { body }) });
const fresh = (who, overrides = {}) => pass({ sub: who.sub, company: who.company, role: who.role || 'owner', ...overrides });

async function linkedCompany(overrides = {}) {
  const who = { sub: randomUUID(), company: randomUUID(), role: 'owner' };
  const made = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'create', name: 'Dynamic Labs Pvt Ltd', state: '36', gstin: '36AAACD0000D1ZQ', businessType: 'services', ...SETUP, ...overrides });
  assert.equal(made.status, 200, made.text);
  return { ...who, businessId: made.body.businessId, put: made.body };
}

async function sessionFor(who, role = who.role) {
  const out = await link('POST', '/v1/link/session', fresh(who, { role }));
  assert.equal(out.status, 200, out.text);
  return out.body;
}

async function agree(token) {
  const out = await api.call('POST', '/v1/me/consent', { token, body: { document: PRIVACY_NOTICE.document, version: PRIVACY_NOTICE.version, adult: true } });
  assert.equal(out.status, 200, out.text);
}

test('link routes do not exist unless an issuer is set', async () => {
  const off = await startApi();
  try {
    const out = await off.call('POST', '/v1/link/session', { headers: { authorization: 'Link x.y.z' } });
    assert.equal(out.status, 404);
  } finally {
    await off.close();
  }
});

test('create links a company, a session opens the books, and a repeat of the same call is harmless', async () => {
  const who = await linkedCompany();
  assert.equal(who.put.status, 'linked');
  assert.equal(who.put.setupComplete, true);
  const session = await sessionFor(who);
  assert.equal(session.businessId, who.businessId);
  assert.equal(session.role, 'owner');
  assert.equal(session.expiresIn, 900);
  assert.equal(session.consent.accepted, false);
  assert.equal(session.refreshToken, undefined);
  const blocked = await api.call('POST', `/v1/businesses/${who.businessId}/query`, { token: session.accessToken, body: { name: 'business_summary' } });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error, 'CONSENT_REQUIRED');
  await agree(session.accessToken);
  const read = await api.call('POST', `/v1/businesses/${who.businessId}/query`, { token: session.accessToken, body: { name: 'business_summary' } });
  assert.equal(read.status, 200, read.text);
  const again = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'create', name: 'Other name' });
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.businessId, who.businessId);
  const row = await api.db.query('select count(*)::int as n from company_links where company_id = $1', [who.company]);
  assert.equal(row.rows[0].n, 1);
});

test('the setup answers reach the books so the tax dates fit a company', async () => {
  const who = await linkedCompany();
  const books = await api.books(who.businessId);
  assert.equal(books.company.entityType, 'company');
  assert.equal(books.company.tdsDeductor, true);
  assert.equal(books.company.tan, 'BLRA12345B');
  assert.equal(books.company.pf, false);
  assert.equal(books.company.gstFrequency, 'monthly');
  const partialCompany = randomUUID();
  const partial = await link('PUT', `/v1/link/companies/${partialCompany}`, pass({ company: partialCompany, role: 'owner' }), { mode: 'create', name: 'X Ltd', state: '29', entityType: 'company' });
  assert.equal(partial.status, 400);
  assert.equal(partial.body.error, 'SETUP_INCOMPLETE');
});

test('a link without setup answers shows setupComplete false until the owner answers', async () => {
  const who = { sub: randomUUID(), company: randomUUID(), role: 'owner' };
  const made = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'create', name: 'Late Setup Pvt Ltd', state: '36' });
  assert.equal(made.status, 200, made.text);
  assert.equal(made.body.setupComplete, false);
  const session = await sessionFor(who);
  await agree(session.accessToken);
  const before = await link('GET', `/v1/link/companies/${who.company}/overview`, fresh(who));
  assert.equal(before.status, 200, before.text);
  assert.equal(before.body.setupComplete, false);
  const done = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'create', ...SETUP, deductsTds: false, tan: '' });
  assert.equal(done.body.setupComplete, true);
  const after = await link('GET', `/v1/link/companies/${who.company}/overview`, fresh(who));
  assert.equal(after.body.setupComplete, true);
});

test('overview needs the person to have accepted the privacy notice, then reads the books', async () => {
  const who = await linkedCompany();
  const refused = await link('GET', `/v1/link/companies/${who.company}/overview`, fresh(who));
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error, 'CONSENT_REQUIRED');
  const session = await sessionFor(who);
  const stillRefused = await link('GET', `/v1/link/companies/${who.company}/overview`, fresh(who));
  assert.equal(stillRefused.status, 403);
  await agree(session.accessToken);
  const proposed = await api.call('POST', `/v1/businesses/${who.businessId}/propose`, { token: session.accessToken, body: { name: 'create_invoice', args: { ...SALE, date: new Date(api.clock.now).toISOString().slice(0, 10) } } });
  assert.equal(proposed.status, 200, proposed.text);
  const confirmed = await api.call('POST', `/v1/businesses/${who.businessId}/confirm`, { token: session.accessToken, body: { token: proposed.body.preview.token } });
  assert.equal(confirmed.status, 200, confirmed.text);
  const view = await link('GET', `/v1/link/companies/${who.company}/overview`, fresh(who));
  assert.equal(view.status, 200, view.text);
  assert.equal(view.body.companyId, who.company);
  assert.equal(view.body.businessId, who.businessId);
  assert.equal(view.body.providerMode, 'test');
  assert.equal(view.body.gstin, '36AAACD0000D1ZQ');
  assert.equal(view.body.receivable.total, 9440);
  assert.equal(view.body.receivable.count, 1);
  assert.equal(view.body.gst.outputTax, 1440);
  assert.equal(view.body.gst.toPay, 1440);
  assert.equal(view.body.gst.twoBLoaded, false);
  assert.equal(view.body.setupComplete, true);
  assert.equal(view.body.unreviewedRules, true);
  assert.ok(view.body.deadlines.length > 0);
  assert.ok(view.body.deadlines.every((row) => row.level !== 'before_start'));
  assert.match(view.body.asOf, /^\d{4}-\d{2}-\d{2}$/);
  const log = await api.db.query("select action from access_log where business_id = $1 and action like 'link/%'", [who.businessId]);
  assert.ok(log.rows.some((row) => row.action === 'link/overview'));
  assert.ok(log.rows.some((row) => row.action === 'link/session'));
});

test('a session token works for its own business only, on every route of another business it is refused', async () => {
  const a = await linkedCompany();
  const b = await linkedCompany();
  const tokenA = (await sessionFor(a)).accessToken;
  await agree(tokenA);
  const tokenB = (await sessionFor(b)).accessToken;
  await agree(tokenB);
  const routes = [
    ['GET', 'snapshot'], ['GET', 'access'], ['GET', 'members'], ['GET', 'export'], ['GET', 'brief'], ['GET', 'subscription'],
    ['POST', 'query'], ['POST', 'propose'], ['POST', 'confirm'], ['POST', 'discard'], ['POST', 'ask'], ['POST', 'uploads'], ['POST', 'business-type'],
  ];
  for (const [method, action] of routes) {
    const out = await api.call(method, `/v1/businesses/${b.businessId}/${action}`, { token: tokenA, ...(method === 'POST' ? { body: { name: 'business_summary', args: {}, token: 'x', message: 'hi' } } : {}) });
    assert.equal(out.status, 404, `${method} ${action}: ${out.text}`);
    assert.equal(out.body.error, 'BUSINESS_NOT_FOUND');
  }
  const own = await api.call('POST', `/v1/businesses/${a.businessId}/query`, { token: tokenA, body: { name: 'business_summary' } });
  assert.equal(own.status, 200, own.text);
  const outside = [
    ['GET', '/v1/me'], ['GET', '/v1/businesses'], ['POST', '/v1/businesses'], ['DELETE', `/v1/businesses/${a.businessId}`], ['GET', `/v1/businesses/${a.businessId}/members`],
    ['POST', `/v1/businesses/${a.businessId}/invitations`], ['GET', '/v1/me/devices'], ['POST', '/v1/auth/logout'], ['DELETE', '/v1/me'], ['GET', '/v1/me/privacy-requests'], ['POST', '/v1/crash-reports'],
  ];
  for (const [method, path] of outside) {
    const out = await api.call(method, path, { token: tokenA, ...(method === 'POST' ? { body: {} } : {}) });
    assert.ok(out.status === 403 || out.status === 404, `${method} ${path}: ${out.status} ${out.text}`);
    assert.notEqual(out.status, 200, `${method} ${path}`);
  }
});

test('old style tokens keep working on every business they own', async () => {
  const owner = await api.ownerWithBusiness(`+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`);
  const list = await api.call('GET', '/v1/businesses', { token: owner.token });
  assert.equal(list.status, 200);
  const read = await api.call('POST', `/v1/businesses/${owner.businessId}/query`, { token: owner.token, body: { name: 'business_summary' } });
  assert.equal(read.status, 200);
});

test('refuses a pass with the wrong issuer, audience, key, algorithm, lifetime or time', async () => {
  const who = await linkedCompany();
  const bad = [
    ['issuer', pass({ iss: 'https://evil.example.test', company: who.company, sub: who.sub })],
    ['audience', pass({ aud: 'someone-else', company: who.company, sub: who.sub })],
    ['signing key', pass({ company: who.company, sub: who.sub }, { privateKey: OTHER_KEY.privateKey })],
    ['unknown kid', pass({ company: who.company, sub: who.sub }, { kid: 'nope' })],
    ['algorithm', pass({ company: who.company, sub: who.sub }, { alg: 'HS256' })],
    ['too long a lifetime', pass({ company: who.company, sub: who.sub, exp: Math.floor(api.clock.now / 1000) + 61 })],
    ['expired', pass({ company: who.company, sub: who.sub, iat: Math.floor(api.clock.now / 1000) - 120, exp: Math.floor(api.clock.now / 1000) - 61 })],
    ['from the future', pass({ company: who.company, sub: who.sub, iat: Math.floor(api.clock.now / 1000) + 120, exp: Math.floor(api.clock.now / 1000) + 170 })],
    ['not a uuid subject', pass({ company: who.company, sub: 'kavya' })],
    ['unknown role', pass({ company: who.company, sub: who.sub, role: 'admin' })],
    ['no jti', pass({ company: who.company, sub: who.sub, jti: '' })],
  ];
  for (const [what, made] of bad) {
    const out = await link('POST', '/v1/link/session', made);
    assert.equal(out.status, 401, `${what}: ${out.text}`);
    assert.equal(out.body.error, 'BAD_PASS', what);
  }
  for (const header of [undefined, 'Bearer x', 'Link', 'Link a.b', 'Link ...']) {
    const out = await api.call('POST', '/v1/link/session', header ? { headers: { authorization: header } } : {});
    assert.equal(out.status, 401, String(header));
  }
});

test('allows 30 seconds of clock difference and refuses beyond', async () => {
  const who = await linkedCompany();
  const now = Math.floor(api.clock.now / 1000);
  const okLate = await link('POST', '/v1/link/session', fresh(who, { iat: now - 85, exp: now - 25 }));
  assert.equal(okLate.status, 200, okLate.text);
  const tooLate = await link('POST', '/v1/link/session', fresh(who, { iat: now - 95, exp: now - 35 }));
  assert.equal(tooLate.status, 401);
});

test('a pass works once', async () => {
  const who = await linkedCompany();
  const made = fresh(who);
  assert.equal((await link('POST', '/v1/link/session', made)).status, 200);
  const second = await link('POST', '/v1/link/session', made);
  assert.equal(second.status, 401);
  assert.equal(second.body.reason, 'ALREADY_USED');
  const replay = await link('GET', `/v1/link/companies/${who.company}/overview`, made);
  assert.equal(replay.status, 401);
});

test('a pass for one company cannot touch another, and a stranger gets nothing', async () => {
  const a = await linkedCompany();
  const b = await linkedCompany();
  const wrongPath = await link('GET', `/v1/link/companies/${b.company}/overview`, fresh(a));
  assert.equal(wrongPath.status, 401);
  assert.equal(wrongPath.body.reason, 'COMPANY_MISMATCH');
  const unlinked = await link('POST', '/v1/link/session', pass({ company: randomUUID() }));
  assert.equal(unlinked.status, 404);
  assert.equal(unlinked.body.error, 'COMPANY_NOT_LINKED');
  const putWrong = await link('PUT', `/v1/link/companies/${b.company}`, fresh(a), { mode: 'create', name: 'x' });
  assert.equal(putWrong.status, 401);
  const deleteWrong = await link('DELETE', `/v1/link/companies/${b.company}`, fresh(a));
  assert.equal(deleteWrong.status, 401);
  const stillThere = await api.db.query('select 1 from company_links where company_id = $1', [b.company]);
  assert.equal(stillThere.rowCount, 1);
});

test('only an owner pass links or unlinks, and a role none pass opens nothing', async () => {
  const who = await linkedCompany();
  const put = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who, { role: 'accountant', sub: randomUUID() }), { mode: 'create', name: 'x' });
  assert.equal(put.status, 403);
  assert.equal(put.body.error, 'OWNER_ONLY');
  const del = await link('DELETE', `/v1/link/companies/${who.company}`, fresh(who, { role: 'staff', sub: randomUUID() }));
  assert.equal(del.status, 403);
  const none = await link('POST', '/v1/link/session', fresh(who, { role: 'none' }));
  assert.equal(none.status, 403);
});

test('a session sets the role from the pass and reuses one Stakethread device for each person', async () => {
  const who = await linkedCompany();
  const ca = { sub: randomUUID(), company: who.company, role: 'accountant' };
  const first = await sessionFor(ca);
  assert.equal(first.role, 'accountant');
  const second = await sessionFor(ca);
  assert.equal(second.role, 'accountant');
  const person = await api.db.query("select id from users where oidc_sub = $1", [ca.sub]);
  const devices = await api.db.query("select label from devices where user_id = $1", [person.rows[0].id]);
  assert.deepEqual(devices.rows.map((row) => row.label), ['Stakethread']);
  const promoted = await sessionFor(ca, 'staff');
  assert.equal(promoted.role, 'staff');
  const role = await api.db.query('select role from memberships where user_id = $1 and business_id = $2', [person.rows[0].id, who.businessId]);
  assert.equal(role.rows[0].role, 'staff');
});

test('the last owner is never downgraded by a pass', async () => {
  const who = await linkedCompany();
  const out = await sessionFor(who, 'accountant');
  assert.equal(out.role, 'accountant');
  const kept = await api.db.query('select role from memberships where business_id = $1 order by created_at limit 1', [who.businessId]);
  assert.equal(kept.rows[0].role, 'owner');
});

test('revoke ends that person sessions for the company, and a removed CA loses access', async () => {
  const who = await linkedCompany();
  const ca = { sub: randomUUID(), company: who.company, role: 'accountant' };
  const session = await sessionFor(ca);
  await agree(session.accessToken);
  const works = await api.call('POST', `/v1/businesses/${who.businessId}/query`, { token: session.accessToken, body: { name: 'business_summary' } });
  assert.equal(works.status, 200, works.text);
  api.clock.advance(5000);
  const revoked = await link('POST', '/v1/link/revoke', fresh(ca, { role: 'none' }));
  assert.equal(revoked.status, 200, revoked.text);
  assert.equal(revoked.body.status, 'revoked');
  const after = await api.call('POST', `/v1/businesses/${who.businessId}/query`, { token: session.accessToken, body: { name: 'business_summary' } });
  assert.equal(after.status, 401);
  const oldPass = await link('POST', '/v1/link/session', fresh(ca, { iat: Math.floor(api.clock.now / 1000) - 3, exp: Math.floor(api.clock.now / 1000) + 50 }));
  assert.equal(oldPass.status, 401);
  assert.equal(oldPass.body.reason, 'REVOKED');
  const person = await api.db.query('select id from users where oidc_sub = $1', [ca.sub]);
  const member = await api.db.query('select 1 from memberships where user_id = $1 and business_id = $2', [person.rows[0].id, who.businessId]);
  assert.equal(member.rowCount, 0);
  api.clock.advance(5000);
  const back = await link('POST', '/v1/link/session', fresh(ca, { role: 'staff' }));
  assert.equal(back.status, 200, back.text);
  const owner = await sessionFor(who);
  await agree(owner.accessToken);
  const ownerStill = await api.call('POST', `/v1/businesses/${who.businessId}/query`, { token: owner.accessToken, body: { name: 'business_summary' } });
  assert.equal(ownerStill.status, 200);
});

test('revoke without removal keeps the membership and only kills earlier sessions', async () => {
  const who = await linkedCompany();
  const ca = { sub: randomUUID(), company: who.company, role: 'accountant' };
  const session = await sessionFor(ca);
  api.clock.advance(3000);
  assert.equal((await link('POST', '/v1/link/revoke', fresh(ca))).status, 200);
  const person = await api.db.query('select id from users where oidc_sub = $1', [ca.sub]);
  const member = await api.db.query('select 1 from memberships where user_id = $1 and business_id = $2', [person.rows[0].id, who.businessId]);
  assert.equal(member.rowCount, 1);
  const out = await api.call('GET', `/v1/businesses/${who.businessId}/snapshot`, { token: session.accessToken });
  assert.equal(out.status, 401);
});

test('unlink keeps the books, drops linked CAs, and old tokens stop even after a relink', async () => {
  const who = await linkedCompany();
  const ca = { sub: randomUUID(), company: who.company, role: 'accountant' };
  const caSession = await sessionFor(ca);
  const ownerSession = await sessionFor(who);
  api.clock.advance(4000);
  const gone = await link('DELETE', `/v1/link/companies/${who.company}`, fresh(who));
  assert.equal(gone.status, 200, gone.text);
  assert.equal(gone.body.status, 'unlinked');
  const booksKept = await api.db.query('select 1 from books where business_id = $1', [who.businessId]);
  assert.equal(booksKept.rowCount, 1);
  for (const token of [caSession.accessToken, ownerSession.accessToken]) {
    const out = await api.call('GET', `/v1/businesses/${who.businessId}/snapshot`, { token });
    assert.equal(out.status, 401);
  }
  const noSession = await link('POST', '/v1/link/session', fresh(who));
  assert.equal(noSession.status, 404);
  const twice = await link('DELETE', `/v1/link/companies/${who.company}`, fresh(who));
  assert.equal(twice.status, 404);
});

test('attach needs the Google token of the user who owns those books', async () => {
  const google = await api.call('POST', '/v1/auth/google', { body: { idToken: googleToken({ sub: `g-${randomUUID()}`, email: 'asha@example.com' }), deviceLabel: 'phone' } });
  assert.equal(google.status, 200, google.text);
  await agree(google.body.accessToken);
  const made = await api.call('POST', '/v1/businesses', { token: google.body.accessToken, body: { name: 'Asha Traders', state: '29' } });
  const businessId = made.body.business.id;
  const who = { sub: randomUUID(), company: randomUUID(), role: 'owner' };
  const noToken = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'attach', businessId });
  assert.equal(noToken.status, 400);
  const stranger = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'attach', businessId, ownerIdToken: googleToken({ sub: `g-${randomUUID()}` }) });
  assert.equal(stranger.status, 403);
  assert.equal(stranger.body.error, 'NOT_THE_OWNER');
  const forged = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'attach', businessId, ownerIdToken: 'a.b.c' });
  assert.equal(forged.status, 401);
  const owner = await api.db.query('select google_sub from users where id = $1', [google.body.user.id]);
  const attached = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'attach', businessId, ownerIdToken: googleToken({ sub: owner.rows[0].google_sub }) });
  assert.equal(attached.status, 200, attached.text);
  assert.equal(attached.body.businessId, businessId);
  assert.equal(attached.body.setupComplete, false);
  const users = await api.db.query('select id, oidc_sub from users where google_sub = $1', [owner.rows[0].google_sub]);
  assert.equal(users.rows[0].oidc_sub, who.sub);
  const session = await sessionFor(who);
  assert.equal(session.businessId, businessId);
  const sameUser = await api.db.query('select user_id from devices where label = $1 and user_id = $2', ['Stakethread', google.body.user.id]);
  assert.equal(sameUser.rowCount, 1);
  const otherCompany = randomUUID();
  const other = await link('PUT', `/v1/link/companies/${otherCompany}`, pass({ company: otherCompany, role: 'owner' }), { mode: 'attach', businessId, ownerIdToken: googleToken({ sub: owner.rows[0].google_sub }) });
  assert.equal(other.status, 409);
  assert.equal(other.body.error, 'ALREADY_LINKED');
  const toOther = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'attach', businessId: randomUUID(), ownerIdToken: googleToken({ sub: owner.rows[0].google_sub }) });
  assert.equal(toOther.status, 403);
  const confirmed = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'attach', businessId, ownerIdToken: googleToken({ sub: owner.rows[0].google_sub }), ...SETUP, tan: 'BLRA12345B' });
  assert.equal(confirmed.body.setupComplete, true, confirmed.text);
});

test('linked businesses do not count towards the limit of ten', async () => {
  const phone = `+9197${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const owner = await api.signIn(phone);
  const person = await api.db.query('select id from users where phone = $1', [phone]);
  for (let n = 0; n < 10; n += 1) {
    const out = await api.call('POST', '/v1/businesses', { token: owner.accessToken, body: { name: `Shop ${n}`, state: '29' } });
    assert.equal(out.status, 200, out.text);
  }
  const eleventh = await api.call('POST', '/v1/businesses', { token: owner.accessToken, body: { name: 'Shop 11', state: '29' } });
  assert.equal(eleventh.status, 403);
  const who = { sub: randomUUID(), company: randomUUID(), role: 'owner' };
  for (let n = 0; n < 12; n += 1) {
    const company = randomUUID();
    const out = await link('PUT', `/v1/link/companies/${company}`, fresh({ ...who, company }), { mode: 'create', name: `Linked ${n}`, state: '36' });
    assert.equal(out.status, 200, out.text);
  }
  assert.ok(person.rowCount === 1);
});

test('session sign-ins are limited per person, not per address', async () => {
  const who = await linkedCompany();
  let last;
  for (let n = 0; n < 31; n += 1) last = await link('POST', '/v1/link/session', fresh(who));
  assert.equal(last.status, 429);
  const other = await linkedCompany();
  const fine = await link('POST', '/v1/link/session', fresh(other));
  assert.equal(fine.status, 200, fine.text);
});

test('the many-client overview answers each company and does not fail on one that cannot be read', async () => {
  const sub = randomUUID();
  const mine = [];
  for (let n = 0; n < 2; n += 1) {
    const company = randomUUID();
    const made = await link('PUT', `/v1/link/companies/${company}`, pass({ sub, company, role: 'owner' }), { mode: 'create', name: `Client ${n} Pvt Ltd`, state: '36', gstin: '36AAACD0000D1ZQ', ...SETUP });
    assert.equal(made.status, 200, made.text);
    mine.push({ company, businessId: made.body.businessId });
  }
  const first = await link('POST', '/v1/link/session', pass({ sub, company: mine[0].company, role: 'accountant' }));
  await agree(first.body.accessToken);
  const stranger = randomUUID();
  const make = (list) => pass({ sub, company: undefined, role: undefined, companies: list });
  const all = await link('POST', '/v1/link/overview', make([{ id: mine[0].company, role: 'accountant' }, { id: mine[1].company, role: 'accountant' }, { id: stranger, role: 'staff' }]));
  assert.equal(all.status, 200, all.text);
  assert.equal(all.body.overviews.length, 3);
  assert.equal(all.body.overviews[0].companyId, mine[0].company);
  assert.equal(all.body.overviews[1].businessId, mine[1].businessId);
  assert.deepEqual(all.body.overviews[2], { companyId: stranger, error: 'COMPANY_NOT_LINKED' });
  const tooMany = await link('POST', '/v1/link/overview', make(Array.from({ length: 51 }, () => ({ id: randomUUID(), role: 'staff' }))));
  assert.equal(tooMany.status, 401);
  const noList = await link('POST', '/v1/link/overview', pass({ sub, company: mine[0].company, role: 'owner' }));
  assert.equal(noList.status, 401);
  const unaccepted = await link('POST', '/v1/link/overview', make([{ id: mine[0].company, role: 'staff' }]).constructor === Object ? pass({ sub: randomUUID(), company: undefined, role: undefined, companies: [{ id: mine[0].company, role: 'staff' }] }) : null);
  assert.equal(unaccepted.status, 403);
});

async function withSale(who) {
  const session = await sessionFor(who);
  await agree(session.accessToken);
  const proposed = await api.call('POST', `/v1/businesses/${who.businessId}/propose`, { token: session.accessToken, body: { name: 'create_invoice', args: { ...SALE, date: new Date(api.clock.now).toISOString().slice(0, 10) } } });
  assert.equal(proposed.status, 200, proposed.text);
  const confirmed = await api.call('POST', `/v1/businesses/${who.businessId}/confirm`, { token: session.accessToken, body: { token: proposed.body.preview.token } });
  assert.equal(confirmed.status, 200, confirmed.text);
  return session;
}

test('a quarterly filer gets the figures for the whole quarter', async () => {
  const who = await linkedCompany({ gstScheme: 'qrmp' });
  await withSale(who);
  const view = await link('GET', `/v1/link/companies/${who.company}/overview`, fresh(who));
  assert.equal(view.status, 200, view.text);
  assert.match(view.body.gst.period, /^Q[1-4] \d{4}-\d{2}$/);
  assert.equal(view.body.gst.outputTax, 1440);
  assert.equal(view.body.gst.toPay, 1440);
  assert.equal(view.body.gst.twoBLoaded, false);
  assert.ok(view.body.deadlines.some((row) => row.returnType === 'GSTR-3B' && /^Q[1-4] /.test(row.period)));
});

test('a composition dealer or an unregistered business gets no GSTR-3B figures', async () => {
  const composition = await linkedCompany({ gstScheme: 'composition' });
  await withSale(composition);
  const compositionView = await link('GET', `/v1/link/companies/${composition.company}/overview`, fresh(composition));
  assert.equal(compositionView.status, 200, compositionView.text);
  assert.equal(compositionView.body.gst, null);
  const none = await linkedCompany({ gstScheme: 'none', gstin: '', deductsTds: false, tan: '' });
  const noneSession = await sessionFor(none);
  await agree(noneSession.accessToken);
  const noneView = await link('GET', `/v1/link/companies/${none.company}/overview`, fresh(none));
  assert.equal(noneView.status, 200, noneView.text);
  assert.equal(noneView.body.gst, null);
  assert.equal(noneView.body.toSort, 0);
});

test('days until a due date count from the Indian date', async () => {
  const who = await linkedCompany();
  const session = await sessionFor(who);
  await agree(session.accessToken);
  const saved = api.clock.now;
  const day = new Date(saved).toISOString().slice(0, 10);
  api.clock.now = Date.parse(`${day}T20:00:00Z`);
  try {
    const view = await link('GET', `/v1/link/companies/${who.company}/overview`, fresh(who));
    assert.equal(view.status, 200, view.text);
    const india = new Date(Date.parse(`${day}T20:00:00Z`) + 330 * 60000).toISOString().slice(0, 10);
    assert.equal(view.body.asOf, india);
    assert.notEqual(india, day);
    assert.ok(view.body.deadlines.length > 0);
    for (const row of view.body.deadlines) {
      assert.equal(row.daysUntil, Math.round((Date.parse(`${row.dueDate}T00:00:00Z`) - Date.parse(`${india}T00:00:00Z`)) / 86400000), row.period);
    }
  } finally {
    api.clock.now = Math.max(saved, api.clock.now - 20 * 3600000) + 1000;
  }
});

test('a co-owner the link added is removed when revoked with no access, the one who owned the books stays', async () => {
  const who = await linkedCompany();
  const co = { sub: randomUUID(), company: who.company, role: 'owner' };
  await sessionFor(co);
  const coPerson = await api.db.query('select id from users where oidc_sub = $1', [co.sub]);
  const kept = await api.db.query('select link_managed from memberships where user_id = $1 and business_id = $2', [coPerson.rows[0].id, who.businessId]);
  assert.equal(kept.rows[0].link_managed, true);
  api.clock.advance(3000);
  assert.equal((await link('POST', '/v1/link/revoke', fresh(co, { role: 'none' }))).status, 200);
  const gone = await api.db.query('select 1 from memberships where user_id = $1 and business_id = $2', [coPerson.rows[0].id, who.businessId]);
  assert.equal(gone.rowCount, 0);
  api.clock.advance(3000);
  assert.equal((await link('POST', '/v1/link/revoke', fresh(who, { role: 'none' }))).status, 200);
  const founder = await api.db.query("select 1 from memberships where business_id = $1 and role = 'owner'", [who.businessId]);
  assert.equal(founder.rowCount, 1);
});

test('reconnecting after an unlink gives back the old books to the same owner', async () => {
  const who = await linkedCompany();
  const before = await api.db.query('select count(*)::int as n from businesses');
  assert.equal((await link('DELETE', `/v1/link/companies/${who.company}`, fresh(who))).status, 200);
  api.clock.advance(2000);
  const back = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'create', name: 'Dynamic Labs Pvt Ltd', state: '36', gstin: '36AAACD0000D1ZQ' });
  assert.equal(back.status, 200, back.text);
  assert.equal(back.body.businessId, who.businessId);
  assert.equal(back.body.setupComplete, true);
  const after = await api.db.query('select count(*)::int as n from businesses');
  assert.equal(after.rows[0].n, before.rows[0].n);
  const history = await api.db.query('select 1 from company_link_history where company_id = $1', [who.company]);
  assert.equal(history.rowCount, 0);
  const session = await sessionFor(who);
  assert.equal(session.businessId, who.businessId);
});

test('reconnecting as someone who does not own the old books starts new books', async () => {
  const who = await linkedCompany();
  assert.equal((await link('DELETE', `/v1/link/companies/${who.company}`, fresh(who))).status, 200);
  api.clock.advance(2000);
  const stranger = { sub: randomUUID(), company: who.company, role: 'owner' };
  const made = await link('PUT', `/v1/link/companies/${who.company}`, fresh(stranger), { mode: 'create', name: 'New owner Pvt Ltd', state: '29' });
  assert.equal(made.status, 200, made.text);
  assert.notEqual(made.body.businessId, who.businessId);
});

test('a repeat call saves a new name, state or GSTIN and says what changed', async () => {
  const who = await linkedCompany();
  const out = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'create', name: 'Dynamic Labs Renamed Pvt Ltd', state: '29', gstin: '29AAACD0000D1ZL' });
  assert.equal(out.status, 200, out.text);
  assert.equal(out.body.businessId, who.businessId);
  assert.deepEqual(out.body.updated.sort(), ['gstin', 'name', 'state']);
  const row = await api.db.query('select name, gstin from businesses where id = $1', [who.businessId]);
  assert.equal(row.rows[0].name, 'Dynamic Labs Renamed Pvt Ltd');
  assert.equal(row.rows[0].gstin, '29AAACD0000D1ZL');
  const same = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'create', name: 'Dynamic Labs Renamed Pvt Ltd' });
  assert.equal(same.status, 200, same.text);
  assert.equal(same.body.updated, undefined);
  const bad = await link('PUT', `/v1/link/companies/${who.company}`, fresh(who), { mode: 'create', gstin: 'NOT-A-GSTIN' });
  assert.equal(bad.status, 400, bad.text);
});

test('books of an earlier link stay recoverable when someone else adds books in between', async () => {
  const first = await linkedCompany();
  assert.equal((await link('DELETE', `/v1/link/companies/${first.company}`, fresh(first))).status, 200);
  api.clock.advance(2000);
  const other = { sub: randomUUID(), company: first.company, role: 'owner' };
  const made = await link('PUT', `/v1/link/companies/${first.company}`, fresh(other), { mode: 'create', name: 'Second Pvt Ltd', state: '29' });
  assert.equal(made.status, 200, made.text);
  assert.notEqual(made.body.businessId, first.businessId);
  const kept = await api.db.query('select 1 from company_link_history where company_id = $1 and business_id = $2', [first.company, first.businessId]);
  assert.equal(kept.rowCount, 1);
  api.clock.advance(2000);
  assert.equal((await link('DELETE', `/v1/link/companies/${first.company}`, fresh(other))).status, 200);
  api.clock.advance(2000);
  const back = await link('PUT', `/v1/link/companies/${first.company}`, fresh(first), { mode: 'create', name: 'Dynamic Labs Pvt Ltd', state: '36' });
  assert.equal(back.status, 200, back.text);
  assert.equal(back.body.businessId, first.businessId);
});

test('an unlink also removes a co-owner the link added', async () => {
  const who = await linkedCompany();
  const co = { sub: randomUUID(), company: who.company, role: 'owner' };
  await sessionFor(co);
  const coPerson = await api.db.query('select id from users where oidc_sub = $1', [co.sub]);
  api.clock.advance(2000);
  assert.equal((await link('DELETE', `/v1/link/companies/${who.company}`, fresh(who))).status, 200);
  const gone = await api.db.query('select 1 from memberships where user_id = $1 and business_id = $2', [coPerson.rows[0].id, who.businessId]);
  assert.equal(gone.rowCount, 0);
  const founder = await api.db.query("select 1 from memberships where business_id = $1 and role = 'owner'", [who.businessId]);
  assert.equal(founder.rowCount, 1);
});

test('invoices dated before the company joined do not make earlier returns look late', async () => {
  const who = await linkedCompany();
  const session = await sessionFor(who);
  await agree(session.accessToken);
  const old = new Date(api.clock.now - 120 * 86400000).toISOString().slice(0, 10);
  const proposed = await api.call('POST', `/v1/businesses/${who.businessId}/propose`, { token: session.accessToken, body: { name: 'create_invoice', args: { ...SALE, date: old } } });
  assert.equal(proposed.status, 200, proposed.text);
  const confirmed = await api.call('POST', `/v1/businesses/${who.businessId}/confirm`, { token: session.accessToken, body: { token: proposed.body.preview.token } });
  assert.equal(confirmed.status, 200, confirmed.text);
  const view = await link('GET', `/v1/link/companies/${who.company}/overview`, fresh(who));
  assert.equal(view.status, 200, view.text);
  const month = view.body.asOf.slice(0, 7);
  const early = view.body.deadlines.filter((row) => /^\d{4}-\d{2}$/.test(row.period) && row.period < month && row.level === 'overdue');
  assert.deepEqual(early, []);
});
