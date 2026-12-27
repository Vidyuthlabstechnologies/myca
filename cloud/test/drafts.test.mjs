import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { startApi, SALE, BOOKS_KEY } from './helpers.mjs';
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
  const who = { company: randomUUID() };
  const made = await linkCall('PUT', `/v1/link/companies/${who.company}`, pass({ company: who.company, sub: randomUUID() }), { mode: 'create', name: 'Dynamic Labs Pvt Ltd', state: '36', gstin: '36AAACD0000D1ZQ', businessType: 'services', ...SETUP });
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

async function lock(who, through) {
  const found = await api.db.query('select state from books where business_id = $1', [who.businessId]);
  const state = openState(BOOKS_KEY, who.businessId, found.rows[0].state);
  state.lockThrough = through;
  await api.db.query('update books set state = $2::jsonb, version = version + 1 where business_id = $1', [who.businessId, storedState(BOOKS_KEY, who.businessId, JSON.stringify(state))]);
}

test('a draft changes no figure, previews on today\'s books and posts once', async () => {
  const who = await company();
  const owner = await person(who);
  const made = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale(), note: 'from the order sheet', sources: [{ kind: 'upload', sha256: 'a'.repeat(64), label: 'orders.xlsx' }], key: 'order-1' });
  assert.equal(made.status, 200, made.text);
  const draft = made.body.draft;
  assert.equal(draft.state, 'open');
  assert.equal(draft.name, 'create_invoice');
  assert.deepEqual(draft.blockers, []);
  assert.equal(draft.preparedBy.kind, 'person');
  assert.equal(draft.sources[0].label, 'orders.xlsx');
  assert.equal(draft.key, undefined);
  const again = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale(), key: 'order-1' });
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.draft.id, draft.id);
  const listed = await call(who, owner, 'GET', 'drafts?state=open');
  assert.equal(listed.body.drafts.length, 1);
  const invoices = await call(who, owner, 'POST', 'query', { name: 'list_invoices', args: {} });
  assert.equal(invoices.body.data.invoices?.length ?? invoices.body.data.length ?? 0, 0);
  const previewed = await call(who, owner, 'POST', `drafts/${draft.id}/preview`, {});
  assert.equal(previewed.status, 200, previewed.text);
  assert.ok(previewed.body.preview.token);
  const confirmed = await call(who, owner, 'POST', 'confirm', { token: previewed.body.preview.token });
  assert.equal(confirmed.status, 200, confirmed.text);
  assert.equal(confirmed.body.posted, true);
  const replay = await call(who, owner, 'POST', 'confirm', { token: previewed.body.preview.token });
  assert.equal(replay.body.replayed, true, replay.text);
  const after = await call(who, owner, 'GET', 'drafts?state=posted');
  assert.equal(after.body.drafts.length, 1);
  assert.equal(after.body.drafts[0].state, 'posted');
  assert.ok(after.body.drafts[0].postedAt);
  assert.equal((await call(who, owner, 'GET', 'drafts?state=open')).body.drafts.length, 0);
  const billsSale = await call(who, owner, 'POST', 'query', { name: 'list_invoices', args: {} });
  const rows = billsSale.body.data.invoices || billsSale.body.data;
  assert.equal(rows.length, 1);
});

test('two people preview at once and both confirm', async () => {
  const who = await company();
  const owner = await person(who);
  const ca = await person(who, 'accountant');
  const a = await call(who, owner, 'POST', 'propose', { name: 'create_invoice', args: sale({ invoiceNo: undefined }) });
  const b = await call(who, ca, 'POST', 'propose', { name: 'create_invoice', args: sale() });
  assert.equal(a.status, 200, a.text);
  assert.equal(b.status, 200, b.text);
  assert.notEqual(a.body.preview.token, b.body.preview.token);
  const first = await call(who, owner, 'POST', 'confirm', { token: a.body.preview.token });
  assert.equal(first.body.posted, true, first.text);
  const second = await call(who, ca, 'POST', 'confirm', { token: b.body.preview.token });
  assert.equal(second.body.posted, true, second.text);
  const rows = await call(who, owner, 'POST', 'query', { name: 'list_invoices', args: {} });
  assert.equal((rows.body.data.invoices || rows.body.data).length, 2);
});

test('a second confirm of the same preview posts nothing', async () => {
  const who = await company();
  const owner = await person(who);
  const proposed = await call(who, owner, 'POST', 'propose', { name: 'create_invoice', args: sale() });
  const one = await call(who, owner, 'POST', 'confirm', { token: proposed.body.preview.token });
  assert.equal(one.body.posted, true);
  const two = await call(who, owner, 'POST', 'confirm', { token: proposed.body.preview.token });
  assert.equal(two.body.replayed, true, two.text);
  const rows = await call(who, owner, 'POST', 'query', { name: 'list_invoices', args: {} });
  assert.equal((rows.body.data.invoices || rows.body.data).length, 1);
});

test('a closed month shows as a blocker and cannot be posted', async () => {
  const who = await company();
  const owner = await person(who);
  const made = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  assert.equal(made.status, 200, made.text);
  assert.deepEqual(made.body.draft.blockers, []);
  await lock(who, today());
  const previewed = await call(who, owner, 'POST', `drafts/${made.body.draft.id}/preview`, {});
  assert.equal(previewed.status, 200, previewed.text);
  assert.ok(previewed.body.blocked || previewed.body.preview?.blockers?.length, previewed.text);
  const listed = await call(who, owner, 'GET', 'drafts?state=open');
  assert.ok(listed.body.drafts[0].blockers.length > 0);
  const closed = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  assert.ok(closed.body.draft.blockers.length > 0);
});

test('only proposable tools make a draft, and the open limit holds', async () => {
  const who = await company();
  const owner = await person(who);
  const out = await call(who, owner, 'POST', 'drafts', { name: 'list_invoices', args: {} });
  assert.equal(out.status, 400);
  assert.equal(out.body.error, 'NOT_PROPOSABLE');
  const unknown = await call(who, owner, 'POST', 'drafts', { name: 'nothing_like_it', args: {} });
  assert.equal(unknown.body.error, 'NOT_PROPOSABLE');
  const state = openState(BOOKS_KEY, who.businessId, (await api.db.query('select state from books where business_id = $1', [who.businessId])).rows[0].state);
  state.drafts = Array.from({ length: 200 }, (_, index) => ({ id: `drf_${String(index).padStart(16, '0')}`, state: 'open', name: 'create_invoice', args: {}, summary: '', blockers: [], preparedBy: { kind: 'person', name: 'x', userId: 'u' }, sources: [], note: '', key: '', createdAt: new Date(api.clock.now - index * 1000).toISOString(), previewToken: '', postedBy: null, postedAt: null, droppedReason: '' }));
  await api.db.query('update books set state = $2::jsonb, version = version + 1 where business_id = $1', [who.businessId, storedState(BOOKS_KEY, who.businessId, JSON.stringify(state))]);
  const full = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale(), key: 'one-more' });
  assert.equal(full.status, 409);
  assert.equal(full.body.error, 'DRAFTS_FULL');
  const page = await call(who, owner, 'GET', 'drafts?state=open&limit=50');
  assert.equal(page.body.drafts.length, 50);
  assert.ok(page.body.next);
  const next = await call(who, owner, 'GET', `drafts?state=open&limit=50&cursor=${encodeURIComponent(page.body.next)}`);
  assert.equal(next.body.drafts.length, 50);
  assert.notEqual(next.body.drafts[0].id, page.body.drafts[0].id);
});

test('dropping needs a reason, keeps the draft on record and posts nothing', async () => {
  const who = await company();
  const owner = await person(who);
  const made = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  const id = made.body.draft.id;
  const noReason = await call(who, owner, 'DELETE', `drafts/${id}`, {});
  assert.equal(noReason.status, 400);
  assert.equal(noReason.body.error, 'REASON_REQUIRED');
  const dropped = await call(who, owner, 'DELETE', `drafts/${id}`, { reason: 'Customer cancelled the order' });
  assert.equal(dropped.status, 200, dropped.text);
  assert.equal(dropped.body.draft.state, 'dropped');
  assert.equal(dropped.body.draft.droppedReason, 'Customer cancelled the order');
  const previewed = await call(who, owner, 'POST', `drafts/${id}/preview`, {});
  assert.equal(previewed.status, 409);
  assert.equal(previewed.body.error, 'DRAFT_NOT_OPEN');
  const twice = await call(who, owner, 'DELETE', `drafts/${id}`, { reason: 'again' });
  assert.equal(twice.status, 409);
  assert.equal((await call(who, owner, 'GET', 'drafts?state=dropped')).body.drafts.length, 1);
});

test('making, previewing, posting and dropping a draft are in the change history', async () => {
  const who = await company();
  const owner = await person(who);
  const first = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  const preview = await call(who, owner, 'POST', `drafts/${first.body.draft.id}/preview`, {});
  await call(who, owner, 'POST', 'confirm', { token: preview.body.preview.token });
  const second = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  await call(who, owner, 'DELETE', `drafts/${second.body.draft.id}`, { reason: 'duplicate' });
  const found = await api.db.query("select action from audit_log where business_id = $1 and action like 'draft.%' order by id", [who.businessId]);
  const actions = found.rows.map((row) => row.action);
  for (const wanted of ['draft.created', 'draft.previewed', 'draft.posted', 'draft.dropped']) assert.ok(actions.includes(wanted), `${wanted} in ${actions.join(',')}`);
});

test('a stranger gets 404 and a different company never sees the draft', async () => {
  const mine = await company();
  const other = await company();
  const owner = await person(mine);
  const stranger = await person(other);
  const made = await call(mine, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  for (const [method, path, body] of [['GET', 'drafts', undefined], ['POST', 'drafts', { name: 'create_invoice', args: sale() }], ['POST', `drafts/${made.body.draft.id}/preview`, {}], ['DELETE', `drafts/${made.body.draft.id}`, { reason: 'x' }]]) {
    const out = await call(mine, stranger, method, path, body);
    assert.equal(out.status, 404, `${method} ${path}: ${out.text}`);
  }
  const none = await api.call('GET', biz(mine, 'drafts'), {});
  assert.equal(none.status, 401);
  const missing = await call(mine, owner, 'POST', `drafts/drf_0000000000000000/preview`, {});
  assert.equal(missing.status, 404);
});

test('staff limits hold for drafts', async () => {
  const who = await company();
  const owner = await person(who);
  const staff = await person(who, 'staff');
  const setting = await call(who, staff, 'POST', 'drafts', { name: 'set_registration', args: {} });
  assert.equal(setting.status, 403);
  assert.equal(setting.body.error, 'OWNER_OR_CA_ONLY');
  const ownerDraft = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  const theirs = await call(who, staff, 'DELETE', `drafts/${ownerDraft.body.draft.id}`, { reason: 'nope' });
  assert.equal(theirs.status, 403);
  assert.equal(theirs.body.error, 'NOT_YOUR_DRAFT');
  const own = await call(who, staff, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  assert.equal(own.status, 200, own.text);
  const dropOwn = await call(who, staff, 'DELETE', `drafts/${own.body.draft.id}`, { reason: 'wrong customer' });
  assert.equal(dropOwn.status, 200, dropOwn.text);
});

test('an agent prepares a draft but a person must confirm', async () => {
  const who = await company();
  const person1 = await person(who);
  const agent = await person(who, 'staff', { kind: 'agent', name: 'Stakethread assistant', sub: person1.sub });
  const made = await call(who, agent, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  assert.equal(made.status, 200, made.text);
  assert.equal(made.body.draft.preparedBy.kind, 'agent');
  const previewed = await call(who, agent, 'POST', `drafts/${made.body.draft.id}/preview`, {});
  assert.equal(previewed.status, 403);
  assert.equal(previewed.body.error, 'PERSON_NEEDED');
  const refused = await call(who, agent, 'POST', 'confirm', { token: 'abcdefabcdef' });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error, 'PERSON_NEEDED');
  const chat = await call(who, agent, 'POST', 'ask', { message: 'hello' });
  assert.equal(chat.status, 403);
  assert.equal(chat.body.error, 'PERSON_NEEDED');
  const read = await call(who, agent, 'POST', 'query', { name: 'list_bills', args: {} });
  assert.equal(read.status, 200, read.text);
  const own = await call(who, person1, 'POST', `drafts/${made.body.draft.id}/preview`, {});
  const posted = await call(who, person1, 'POST', 'confirm', { token: own.body.preview.token });
  assert.equal(posted.body.posted, true, posted.text);
  const done = await call(who, person1, 'GET', 'drafts?state=posted');
  assert.equal(done.body.drafts[0].preparedBy.kind, 'agent');
});

test('list_bills and list_parties page through the books', async () => {
  const who = await company();
  const owner = await person(who);
  for (const name of ['Beta Traders', 'Alpha Stores', 'Gamma Works']) {
    const proposed = await call(who, owner, 'POST', 'propose', { name: 'create_invoice', args: sale({ partyName: name }) });
    const done = await call(who, owner, 'POST', 'confirm', { token: proposed.body.preview.token });
    assert.equal(done.body.posted, true, done.text);
  }
  const parties = await call(who, owner, 'POST', 'query', { name: 'list_parties', args: { kind: 'customer', limit: 2 } });
  assert.equal(parties.status, 200, parties.text);
  assert.equal(parties.body.data.parties.length, 2);
  assert.ok(parties.body.data.next);
  const rest = await call(who, owner, 'POST', 'query', { name: 'list_parties', args: { kind: 'customer', limit: 2, cursor: parties.body.data.next } });
  assert.equal(rest.body.data.parties.length, 1);
  assert.equal(rest.body.data.next, null);
  const search = await call(who, owner, 'POST', 'query', { name: 'list_parties', args: { search: 'alpha' } });
  assert.equal(search.body.data.parties.length, 1);
  const bills = await call(who, owner, 'POST', 'query', { name: 'list_bills', args: { state: 'open', from: '2020-01-01', to: '2099-12-31' } });
  assert.equal(bills.status, 200, bills.text);
  assert.deepEqual(bills.body.data.bills, []);
  const bad = await call(who, owner, 'POST', 'query', { name: 'list_bills', args: { state: 'weird' } });
  assert.notEqual(bad.status, 500, bad.text);
});

test('a linked company can still post on day 15, but an ordinary one is read-only', async () => {
  const who = await company();
  const phone = `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const ordinary = await api.ownerWithBusiness(phone);
  const ago = (id) => api.db.query("update businesses set created_at = created_at - interval '40 days' where id = $1", [id]);
  await ago(who.businessId);
  await ago(ordinary.businessId);
  await api.db.query("update users set trial_started_at = trial_started_at - interval '40 days' where id in (select created_by from businesses where id = any($1))", [[who.businessId, ordinary.businessId]]);
  const saved = api.clock.now;
  api.clock.advance(15 * DAY);
  try {
    const owner = await person(who);
    const own = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
    assert.equal(own.status, 200, own.text);
    const proposed = await call(who, owner, 'POST', 'propose', { name: 'create_invoice', args: sale() });
    assert.equal(proposed.status, 200, proposed.text);
    const posted = await call(who, owner, 'POST', 'confirm', { token: proposed.body.preview.token });
    assert.equal(posted.body.posted, true, posted.text);
    const again = await api.signIn(phone);
    const closed = await api.call('POST', `/v1/businesses/${ordinary.businessId}/propose`, { token: again.accessToken, body: { name: 'create_invoice', args: sale() } });
    assert.notEqual(closed.status, 200, closed.text);
  } finally {
    api.clock.now = saved;
  }
});

test('a person who is not an agent keeps the chat as before', async () => {
  const who = await company();
  const owner = await person(who);
  const out = await call(who, owner, 'POST', 'ask', { message: 'hello' });
  assert.notEqual(out.status, 403, out.text);
});

const BANK = 'Date,Narration,Withdrawal,Deposit,Balance\n01-08-2026,UPI rent,100,,900\n02-08-2026,NEFT sale,,500,1400\n';
const invoiceCount = async (who, user) => {
  const rows = await call(who, user, 'POST', 'query', { name: 'list_invoices', args: {} });
  return (rows.body.data.invoices || rows.body.data).length;
};

test('one draft previewed by two people posts once, and the second confirm is refused', async () => {
  const who = await company();
  const owner = await person(who);
  const ca = await person(who, 'accountant');
  const made = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  const id = made.body.draft.id;
  const a = await call(who, owner, 'POST', `drafts/${id}/preview`, {});
  const b = await call(who, ca, 'POST', `drafts/${id}/preview`, {});
  assert.equal(a.status, 200, a.text);
  assert.equal(b.status, 200, b.text);
  const first = await call(who, owner, 'POST', 'confirm', { token: a.body.preview.token });
  assert.equal(first.body.posted, true, first.text);
  const second = await call(who, ca, 'POST', 'confirm', { token: b.body.preview.token });
  assert.equal(second.status, 409, second.text);
  assert.equal(second.body.error, 'DRAFT_NOT_OPEN');
  assert.equal(await invoiceCount(who, owner), 1);
  const done = await call(who, owner, 'GET', 'drafts?state=posted');
  assert.equal(done.body.drafts.length, 1);
});

test('a draft dropped after it was previewed can no longer be posted', async () => {
  const who = await company();
  const owner = await person(who);
  const ca = await person(who, 'accountant');
  const made = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  const id = made.body.draft.id;
  const previewed = await call(who, ca, 'POST', `drafts/${id}/preview`, {});
  const dropped = await call(who, owner, 'DELETE', `drafts/${id}`, { reason: 'wrong customer' });
  assert.equal(dropped.status, 200, dropped.text);
  const out = await call(who, ca, 'POST', 'confirm', { token: previewed.body.preview.token });
  assert.equal(out.status, 409, out.text);
  assert.equal(out.body.error, 'DRAFT_NOT_OPEN');
  assert.equal(await invoiceCount(who, owner), 0);
});

test('a statement waiting for one person still has its file when another person previews', async () => {
  const who = await company();
  const owner = await person(who);
  const ca = await person(who, 'accountant');
  const upload = await call(who, owner, 'POST', 'uploads', { name: 'bank.csv', content: BANK });
  assert.equal(upload.status, 200, upload.text);
  const held = await call(who, owner, 'POST', 'propose', { name: 'import_bank', args: { documentSha256: upload.body.sha256, type: 'csv' } });
  assert.equal(held.body.awaitingConfirmation, true, held.text);
  const other = await call(who, ca, 'POST', 'propose', { name: 'create_invoice', args: sale() });
  assert.equal(other.status, 200, other.text);
  const posted = await call(who, owner, 'POST', 'confirm', { token: held.body.preview.token });
  assert.equal(posted.body.posted, true, posted.text);
  assert.notEqual(posted.body.error, 'DOCUMENT_BYTES_MISSING');
});

test('a new import draft shows no false blocker, and previews and posts later', async () => {
  const who = await company();
  const owner = await person(who);
  const upload = await call(who, owner, 'POST', 'uploads', { name: 'bank.csv', content: BANK });
  const made = await call(who, owner, 'POST', 'drafts', { name: 'import_bank', args: { documentSha256: upload.body.sha256, type: 'csv' } });
  assert.equal(made.status, 200, made.text);
  assert.deepEqual(made.body.draft.blockers, [], made.text);
  const previewed = await call(who, owner, 'POST', `drafts/${made.body.draft.id}/preview`, {});
  assert.equal(previewed.body.awaitingConfirmation, true, previewed.text);
  const posted = await call(who, owner, 'POST', 'confirm', { token: previewed.body.preview.token });
  assert.equal(posted.body.posted, true, posted.text);
});

test('staff cannot read or find drafts for work they cannot see', async () => {
  const who = await company();
  const owner = await person(who);
  const staff = await person(who, 'staff');
  const ca = await person(who, 'accountant');
  const hired = await call(who, owner, 'POST', 'drafts', { name: 'change_salary', args: { employeeId: 'E-001', salary: 90000 } });
  assert.equal(hired.status, 200, hired.text);
  const plain = await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  for (const reader of [staff, ca]) {
    const listed = await call(who, reader, 'GET', 'drafts?state=open');
    assert.equal(listed.status, 200, listed.text);
    assert.deepEqual(listed.body.drafts.map((draft) => draft.id), [plain.body.draft.id]);
    assert.equal(listed.text.includes('90000'), false);
    const byId = await call(who, reader, 'POST', `drafts/${hired.body.draft.id}/preview`, {});
    assert.equal(byId.status, 404, byId.text);
    const dropped = await call(who, reader, 'DELETE', `drafts/${hired.body.draft.id}`, { reason: 'x' });
    assert.equal(dropped.status, 404, dropped.text);
  }
  const mine = await call(who, owner, 'GET', 'drafts?state=open');
  assert.equal(mine.body.drafts.length, 2);
});

test('a document just uploaded can be attached to a bill', async () => {
  const who = await company();
  const owner = await person(who);
  const bill = await call(who, owner, 'POST', 'propose', { name: 'create_purchase', args: { supplierInvoiceNo: 'S-9', date: today(), partyName: 'Vendor One', partyGstin: '', lines: [{ description: 'Goods', qty: 1, rate: 500, gstRate: 18 }] } });
  assert.equal(bill.status, 200, bill.text);
  const done = await call(who, owner, 'POST', 'confirm', { token: bill.body.preview.token });
  assert.equal(done.body.posted, true, done.text);
  const billId = done.body.tools[0].result.invoice.id;
  assert.ok(billId, done.text);
  const upload = await call(who, owner, 'POST', 'uploads', { name: 'bill.csv', content: 'bill photo bytes' });
  const held = await call(who, owner, 'POST', 'propose', { name: 'attach_document', args: { documentSha256: upload.body.sha256, id: billId } });
  assert.equal(held.status, 200, held.text);
  assert.equal(held.body.awaitingConfirmation, true, held.text);
  const kept = await call(who, owner, 'POST', 'confirm', { token: held.body.preview.token });
  assert.equal(kept.body.posted, true, kept.text);
});

test('the firm overview says how many things need a person, with counts only', async () => {
  const who = await company();
  const owner = await person(who);
  await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  await call(who, owner, 'POST', 'drafts', { name: 'create_invoice', args: sale() });
  const out = await linkCall('POST', '/v1/link/overview', pass({ sub: owner.sub, company: undefined, role: undefined, companies: [{ id: who.company, role: 'owner' }] }));
  assert.equal(out.status, 200, out.text);
  const need = out.body.overviews[0].needsYou;
  assert.deepEqual(Object.keys(need).sort(), ['drafts', 'exceptions', 'oldestAt', 'remindersDue']);
  assert.equal(need.drafts, 2);
  assert.ok(Number.isInteger(need.exceptions) && Number.isInteger(need.remindersDue));
  assert.match(need.oldestAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(JSON.stringify(need).includes('Kiran'), false);
});
