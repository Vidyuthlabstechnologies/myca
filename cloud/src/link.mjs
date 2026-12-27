import { verify } from 'node:crypto';
import { createJwksKeys, clientIdsFrom } from './oidc.mjs';
import { createGoogleKeys, createGoogleVerifier } from './google.mjs';
import { isUuid } from './auth.mjs';
import { ACCESS_TTL_SECONDS, signAccessToken, cappedRole } from './tokens.mjs';
import { engineRole } from './businesses.mjs';
import { runTool } from '../../platform/src/tools.mjs';
import { setDeductor } from '../../platform/src/tds-deduction.mjs';
import { appendAuditEvent, stateDigest } from '../../platform/src/ca-api.mjs';
import { parseQuarter } from '../../platform/src/tds-return.mjs';
import { setOff } from '../../platform/src/gst-setoff.mjs';

export const PASS_AUDIENCE = 'myca-link';
export const PASS_MAX_SECONDS = 60;
export const PASS_SKEW_SECONDS = 30;
export const MAX_OVERVIEW_COMPANIES = 50;
export const LINK_DEVICE_LABEL = 'Stakethread';
const FRESH_GOOGLE_MS = 10 * 60 * 1000;
export const SETUP_ENTITY_TYPES = Object.freeze(['proprietor', 'partnership', 'llp', 'company', 'huf', 'trust', 'other']);
export const SETUP_GST_SCHEMES = Object.freeze(['regular', 'qrmp', 'composition', 'none']);

const PASS_ROLES = new Set(['owner', 'accountant', 'staff']);
const MAX_PASS_LENGTH = 8192;
const OVERVIEW_PARALLEL = 4;
const CLOSED_LEVELS = new Set(['filed', 'before_start', 'nothing_due']);
const INDIA_OFFSET_MS = 330 * 60 * 1000;
const SETUP_FIELDS = ['entityType', 'gstScheme', 'deductsTds', 'pf', 'esi'];

function refuse(status, error, extra = {}) {
  const err = new Error(error);
  err.statusCode = status;
  err.body = { ok: false, error, ...extra };
  return err;
}

function badPass(reason) {
  return refuse(401, 'BAD_PASS', { reason });
}

function decodeJson(part) {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function indiaDate(at) {
  return new Date(Number(at) + INDIA_OFFSET_MS).toISOString().slice(0, 10);
}

export function linkConfigFromEnv(env = process.env) {
  const value = (name) => {
    const given = String(env[name] || '').trim();
    return given === 'unset' ? '' : given;
  };
  const issuer = value('MYCA_LINK_ISSUER').replace(/\/+$/, '');
  return {
    issuer,
    jwksUrl: value('MYCA_LINK_JWKS_URL') || (issuer ? `${issuer}/.well-known/jwks.json` : ''),
    googleClientIds: clientIdsFrom(value('MYCA_LINK_GOOGLE_CLIENT_IDS')),
  };
}

export function linkConfigProblem(config) {
  if (!config || !config.issuer) return '';
  try {
    const issuer = new URL(config.issuer);
    if (issuer.protocol !== 'https:' || issuer.username || issuer.password) return 'MYCA_LINK_ISSUER must be an https address without a login';
    if (config.jwksUrl && new URL(config.jwksUrl).protocol !== 'https:') return 'MYCA_LINK_JWKS_URL must be an https address';
  } catch {
    return 'MYCA_LINK_ISSUER must be an https address';
  }
  return '';
}

export function createPassVerifier({ issuer, audience = PASS_AUDIENCE, keys, now = () => Date.now() }) {
  return async function readPass(authorization) {
    const match = /^Link\s+(\S+)$/.exec(String(authorization || ''));
    const token = match ? match[1] : '';
    const parts = token.split('.');
    if (parts.length !== 3 || token.length > MAX_PASS_LENGTH) throw badPass('MALFORMED');
    const header = decodeJson(parts[0]);
    const claims = decodeJson(parts[1]);
    if (!header || typeof header !== 'object' || header.alg !== 'RS256' || typeof header.kid !== 'string') throw badPass('MALFORMED');
    if (!claims || typeof claims !== 'object' || Array.isArray(claims)) throw badPass('MALFORMED');
    let key;
    try {
      key = await keys.get(header.kid);
    } catch {
      throw refuse(503, 'LINK_KEYS_UNAVAILABLE');
    }
    if (!key) throw badPass('UNKNOWN_KEY');
    let signed = false;
    try {
      signed = verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
    } catch {
      signed = false;
    }
    if (!signed) throw badPass('BAD_SIGNATURE');
    if (claims.iss !== issuer) throw badPass('WRONG_ISSUER');
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(audience)) throw badPass('WRONG_AUDIENCE');
    const seconds = now() / 1000;
    const { iat, exp } = claims;
    if (!Number.isFinite(iat) || !Number.isFinite(exp) || exp <= iat || exp - iat > PASS_MAX_SECONDS) throw badPass('BAD_LIFETIME');
    if (exp + PASS_SKEW_SECONDS < seconds) throw badPass('EXPIRED');
    if (iat - PASS_SKEW_SECONDS > seconds) throw badPass('FROM_THE_FUTURE');
    if (typeof claims.sub !== 'string' || !isUuid(claims.sub)) throw badPass('BAD_SUBJECT');
    if (typeof claims.jti !== 'string' || !/^[\x21-\x7e]{8,128}$/.test(claims.jti)) throw badPass('BAD_JTI');
    const pass = {
      sub: claims.sub.toLowerCase(),
      name: text(claims.name, 80),
      email: text(claims.email, 254),
      jti: claims.jti,
      kind: 'person',
      twoStep: Array.isArray(claims.amr) && claims.amr.includes('mfa'),
      iat: Math.floor(iat),
      exp: Math.ceil(exp),
      company: '',
      role: '',
      companies: null,
    };
    if (claims.kind !== undefined) {
      if (claims.kind !== 'person' && claims.kind !== 'agent') throw badPass('BAD_KIND');
      pass.kind = claims.kind;
    }
    if (claims.companies !== undefined) {
      if (!Array.isArray(claims.companies) || claims.companies.length < 1 || claims.companies.length > MAX_OVERVIEW_COMPANIES || claims.company !== undefined || claims.role !== undefined) throw badPass('BAD_COMPANIES');
      const seen = new Set();
      pass.companies = claims.companies.map((entry) => {
        const id = typeof entry?.id === 'string' ? entry.id.toLowerCase() : '';
        if (!isUuid(id) || !PASS_ROLES.has(entry.role) || seen.has(id)) throw badPass('BAD_COMPANIES');
        seen.add(id);
        return { id, role: entry.role };
      });
    } else {
      if (typeof claims.company !== 'string' || !isUuid(claims.company)) throw badPass('BAD_COMPANY');
      if (!PASS_ROLES.has(claims.role) && claims.role !== 'none') throw badPass('BAD_ROLE');
      pass.company = claims.company.toLowerCase();
      pass.role = claims.role;
    }
    return pass;
  };
}

export function readSetup(body = {}) {
  const given = SETUP_FIELDS.filter((field) => body[field] !== undefined);
  if (!given.length) return { ok: true, answers: null };
  const missing = SETUP_FIELDS.filter((field) => body[field] === undefined);
  if (missing.length) return { ok: false, error: 'SETUP_INCOMPLETE', extra: { missing } };
  const entityType = String(body.entityType).trim().toLowerCase();
  if (!SETUP_ENTITY_TYPES.includes(entityType)) return { ok: false, error: 'BAD_ENTITY_TYPE', extra: { types: SETUP_ENTITY_TYPES } };
  const gstScheme = String(body.gstScheme).trim().toLowerCase();
  if (!SETUP_GST_SCHEMES.includes(gstScheme)) return { ok: false, error: 'BAD_GST_SCHEME', extra: { schemes: SETUP_GST_SCHEMES } };
  for (const field of ['deductsTds', 'pf', 'esi']) {
    if (typeof body[field] !== 'boolean') return { ok: false, error: 'BAD_SETUP_ANSWER', extra: { field, hint: 'true or false' } };
  }
  const tan = String(body.tan ?? '').trim().toUpperCase();
  if (body.deductsTds && !tan) return { ok: false, error: 'TAN_REQUIRED', extra: { hint: 'A business that deducts TDS has a TAN.' } };
  return { ok: true, answers: { entityType, gstScheme, deductsTds: body.deductsTds, tan: body.deductsTds ? tan : '', pf: body.pf, esi: body.esi } };
}

function setupConflict(answers, gstin) {
  if (answers.gstScheme === 'none' && gstin) return 'GST_SCHEME_CONFLICT';
  if (answers.gstScheme === 'composition' && !gstin) return 'COMPOSITION_NEEDS_GSTIN';
  return '';
}

function amount(value) {
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

const HEADS = ['igst', 'cgst', 'sgst'];
const roundMoney = (value) => Math.round(Number(value || 0) * 100) / 100;

function headTotals(parts) {
  const sum = Object.fromEntries(HEADS.map((head) => [head, roundMoney(parts.reduce((total, part) => total + amount(part?.[head]), 0))]));
  return { ...sum, total: roundMoney(HEADS.reduce((total, head) => total + sum[head], 0)) };
}

function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

function filesGstr3b(company) {
  return Boolean(company && String(company.gstin || '').trim() && !company.composition);
}

async function quarterPayable(read, quarter, asOf) {
  const months = [];
  for (const month of quarter.months) months.push(await read('gst_payable', { period: month, payOn: asOf }));
  if (months.some((month) => !month)) return null;
  const output = headTotals(months.map((month) => month.output));
  const credit = headTotals([months[0].broughtForward, ...months.map((month) => month.credit)]);
  const result = setOff({ output, credit, onDate: `${quarter.months[2]}-28` });
  if (!result.ok) return null;
  const reverseCharge = headTotals(months.map((month) => month.reverseCharge));
  const tcsAvailable = months[0].tcsAvailable || {};
  const tcsUsed = headTotals([Object.fromEntries(HEADS.map((head) => [head, Math.min(amount(result.cash[head]), amount(tcsAvailable[head]))]))]);
  const toPay = roundMoney(amount(result.cash.igst) + amount(result.cash.cgst) + amount(result.cash.sgst) - tcsUsed.total + reverseCharge.total);
  return { period: quarter.label, output, credit, toPay, unreviewed: months.some((month) => month.unreviewed) || !result.attested };
}

export function createLink({ config, keys = null, googleKeys = null, googleClientIds = [], db, secret, now = () => Date.now(), businesses, runner, consent, secondFactor = null, take, providerMode, log = () => {} }) {
  if (!config || !config.issuer) return null;
  const problem = linkConfigProblem(config);
  if (problem && !keys) throw new Error(problem);
  const passKeys = keys || createJwksKeys({ url: config.jwksUrl, now });
  const readPass = createPassVerifier({ issuer: config.issuer, keys: passKeys, now });
  const ownerGoogle = createGoogleVerifier({ clientIds: [...new Set([...googleClientIds, ...(config.googleClientIds || [])])], keys: googleKeys || createGoogleKeys({ now }), now });
  const at = () => new Date(now());

  async function throttle(kind, who) {
    const taken = await take(kind, who);
    if (!taken.ok) throw refuse(429, 'RATE_LIMITED', { retryAfterSeconds: taken.retryAfterSeconds, hint: 'Too many requests in a short time. Wait a little and try again.' });
  }

  async function usePass(pass) {
    await db.query('delete from link_passes where expires_at < $1', [at()]);
    const fresh = await db.query('insert into link_passes (jti, expires_at) values ($1, $2) on conflict (jti) do nothing', [pass.jti, new Date((pass.exp + PASS_SKEW_SECONDS + 1) * 1000)]);
    if (!fresh.rowCount) throw badPass('ALREADY_USED');
  }

  async function twoStepGate(pass, roles, { always = false } = {}) {
    if (pass.twoStep || !roles.some((role) => role === 'owner' || role === 'accountant')) return;
    if (!always) {
      const person = await knownPerson(pass);
      if (!person || !secondFactor || !(await secondFactor.status(person.id)).enabled) return;
    }
    throw refuse(403, 'PASS_NEEDS_TWO_STEP', { hint: 'Two-step sign-in is on for this person in MyCA, and this pass says they signed in without it.' });
  }

  async function authorize(authorization, { roles = ['owner', 'accountant', 'staff'], single = true } = {}) {
    const pass = await readPass(authorization);
    if (single && pass.companies) throw badPass('BAD_COMPANY');
    if (!single && !pass.companies) throw badPass('BAD_COMPANIES');
    if (single && !roles.includes(pass.role)) throw refuse(403, pass.role === 'none' ? 'NO_ACCESS' : 'OWNER_ONLY');
    await twoStepGate(pass, single ? [pass.role] : pass.companies.map((entry) => entry.role));
    await usePass(pass);
    return pass;
  }

  async function logAccess(q, businessId, userId, deviceId, requestId, method, action, role) {
    await q('insert into access_log (business_id, user_id, device_id, request_id, method, action, role) values ($1, $2, $3, $4, $5, $6, $7)', [businessId, userId || null, deviceId || null, requestId || '', method, action, String(role || '').slice(0, 20)]);
  }

  async function logAudit(q, businessId, userId, requestId, action, metadata) {
    await q('insert into audit_log (business_id, user_id, request_id, action, metadata) values ($1, $2, $3, $4, $5::jsonb)', [businessId, userId || null, requestId || '', action, JSON.stringify(metadata)]);
  }

  async function personFor(q, pass) {
    const found = await q(
      `insert into users (oidc_issuer, oidc_sub, email, name, created_at) values ($1, $2, nullif($3, ''), $4, $5)
       on conflict (oidc_issuer, oidc_sub) do update
         set email = coalesce(users.email, excluded.email), name = coalesce(nullif(users.name, ''), excluded.name)
       returning id, name, deleted_at`,
      [config.issuer, pass.sub, pass.email, pass.name, at()],
    );
    const person = found.rows[0];
    if (person.deleted_at) throw refuse(403, 'ACCOUNT_DELETED');
    return { id: person.id, name: person.name };
  }

  async function knownPerson(pass) {
    const found = await db.query('select id, name from users where oidc_issuer = $1 and oidc_sub = $2 and deleted_at is null', [config.issuer, pass.sub]);
    return found.rows[0] || null;
  }

  async function linkOf(q, companyId) {
    const found = await q(
      `select l.business_id as "businessId", l.setup_confirmed_at as "setupConfirmedAt", b.gstin from company_links l join businesses b on b.id = l.business_id
        where l.company_id = $1 and b.deletion_requested_at is null`,
      [companyId],
    );
    return found.rows[0] || null;
  }

  async function revokedSince(q, userId, businessId, issuedAt) {
    const found = await q('select 1 from link_revocations where user_id = $1 and business_id = $2 and extract(epoch from revoked_at) >= $3::bigint', [userId, businessId, issuedAt]);
    return found.rowCount > 0;
  }

  async function placeMember(q, userId, businessId, role) {
    const found = await q('select role, link_managed as "linkManaged" from memberships where user_id = $1 and business_id = $2 for update', [userId, businessId]);
    if (!found.rowCount) {
      await q('insert into memberships (user_id, business_id, role, link_managed) values ($1, $2, $3, true)', [userId, businessId, role]);
      return role;
    }
    const current = found.rows[0].role;
    if (current === role) return role;
    if (!found.rows[0].linkManaged) return current;
    if (current === 'owner') {
      const others = await q("select 1 from memberships where business_id = $1 and role = 'owner' and user_id <> $2", [businessId, userId]);
      if (!others.rowCount) return current;
    }
    await q('update memberships set role = $3 where user_id = $1 and business_id = $2', [userId, businessId, role]);
    return role;
  }

  async function stakethreadDevice(q, userId) {
    await q('select pg_advisory_xact_lock(hashtext($1))', [`link-device:${userId}`]);
    const found = await q('select id from devices where user_id = $1 and label = $2 and revoked_at is null order by created_at limit 1', [userId, LINK_DEVICE_LABEL]);
    if (found.rowCount) {
      await q('update devices set last_seen_at = $2 where id = $1', [found.rows[0].id, at()]);
      return found.rows[0].id;
    }
    const made = await q('insert into devices (user_id, label, created_at, last_seen_at) values ($1, $2, $3, $3) returning id', [userId, LINK_DEVICE_LABEL, at()]);
    return made.rows[0].id;
  }

  async function applySetup(businessId, person, answers, requestId) {
    const context = { userId: person.id, deviceId: '', requestId };
    return runner.withBooks(businessId, context, async (session, q) => {
      const state = session.state;
      const gstin = String(state.company?.gstin || '');
      const conflict = setupConflict(answers, gstin);
      if (conflict) return { ok: false, error: conflict };
      const beforeHash = stateDigest(state);
      const profile = await runTool(state, 'set_company', { entityType: answers.entityType, composition: answers.gstScheme === 'composition' });
      if (profile.ok === false) return { ok: false, error: profile.error || 'SETUP_FAILED' };
      if (answers.deductsTds) {
        const deductor = setDeductor(state, { tan: answers.tan });
        if (!deductor.ok) return { ok: false, error: deductor.error || 'INVALID_TAN' };
      } else if (state.company.tdsDeductor) {
        state.company = { ...state.company, tdsDeductor: false };
      }
      Object.assign(state.company, { gstFrequency: answers.gstScheme === 'qrmp' ? 'quarterly' : 'monthly', pf: answers.pf, esi: answers.esi });
      appendAuditEvent(state, {
        actorId: person.id,
        actorName: person.name || '',
        clientId: String(state.activeClientId || 'SELF'),
        action: 'link.setup_confirmed',
        beforeHash,
        afterHash: stateDigest(state),
        metadata: { entityType: answers.entityType, gstScheme: answers.gstScheme, deductsTds: answers.deductsTds, pf: answers.pf, esi: answers.esi },
      });
      session.persist();
      const shown = { entityType: answers.entityType, gstScheme: answers.gstScheme, deductsTds: answers.deductsTds, pf: answers.pf, esi: answers.esi };
      await q('update company_links set setup = $2::jsonb, setup_confirmed_at = $3 where business_id = $1', [businessId, JSON.stringify(shown), at()]);
      return { ok: true };
    });
  }

  async function applyDetails(businessId, person, body, requestId) {
    const wanted = {};
    for (const field of ['name', 'state', 'gstin']) {
      if (body && body[field] !== undefined) {
        if (typeof body[field] !== 'string') return { ok: false, error: 'BAD_COMPANY_DETAIL', extra: { field } };
        wanted[field] = field === 'gstin' ? body[field].trim().toUpperCase() : body[field].trim();
      }
    }
    if (!Object.keys(wanted).length) return { ok: true, updated: [] };
    const context = { userId: person.id, deviceId: '', requestId };
    return runner.withBooks(businessId, context, async (session, q) => {
      const state = session.state;
      const changed = Object.keys(wanted).filter((field) => String(state.company?.[field] ?? '') !== wanted[field]);
      if (!changed.length) return { ok: true, updated: [] };
      const beforeHash = stateDigest(state);
      const patch = Object.fromEntries(changed.map((field) => [field, wanted[field]]));
      const set = await runTool(state, 'set_company', patch);
      if (set.ok === false) return { ok: false, error: set.error || 'INVALID_COMPANY', extra: set.errors ? { errors: set.errors } : {} };
      appendAuditEvent(state, {
        actorId: person.id,
        actorName: person.name || '',
        clientId: String(state.activeClientId || 'SELF'),
        action: 'link.details_updated',
        beforeHash,
        afterHash: stateDigest(state),
        metadata: { fields: changed },
      });
      session.persist();
      await q('update businesses set name = $2, gstin = $3 where id = $1', [businessId, String(state.company.name || ''), String(state.company.gstin || '')]);
      return { ok: true, updated: changed };
    });
  }

  async function session(authorization, { requestId }) {
    const pass = await authorize(authorization, { roles: ['owner', 'accountant', 'staff'] });
    await throttle('linkSession', pass.sub);
    await throttle('linkSessionAll', 'all');
    const out = await db.tx(async (q) => {
      const link = await linkOf(q, pass.company);
      if (!link) throw refuse(404, 'COMPANY_NOT_LINKED');
      const person = await personFor(q, pass);
      if (await revokedSince(q, person.id, link.businessId, pass.iat)) throw badPass('REVOKED');
      const role = cappedRole(await placeMember(q, person.id, link.businessId, pass.role), pass.role);
      const deviceId = await stakethreadDevice(q, person.id);
      await logAccess(q, link.businessId, person.id, deviceId, requestId, 'POST', 'link/session', role);
      return { userId: person.id, deviceId, businessId: link.businessId, role };
    });
    return {
      ok: true,
      accessToken: signAccessToken({ userId: out.userId, deviceId: out.deviceId, businessId: out.businessId, agent: pass.kind === 'agent', roleCap: pass.role }, secret, now()),
      expiresIn: ACCESS_TTL_SECONDS,
      businessId: out.businessId,
      role: out.role,
      consent: await consent.status(out.userId),
    };
  }

  async function ownerOfBooks(idToken, businessId) {
    if (typeof idToken !== 'string' || !idToken) throw refuse(400, 'OWNER_ID_TOKEN_REQUIRED');
    const identity = await ownerGoogle.verify(idToken);
    if (!identity.ok) {
      const unavailable = identity.error === 'GOOGLE_UNREACHABLE' || identity.error === 'GOOGLE_SIGN_IN_UNAVAILABLE';
      throw refuse(unavailable ? 503 : 401, 'OWNER_TOKEN_INVALID', { reason: identity.error });
    }
    if (!identity.issuedAt || identity.issuedAt < now() - FRESH_GOOGLE_MS) throw refuse(401, 'OWNER_TOKEN_STALE', { hint: 'Sign in with Google again and send that new token.' });
    const found = await db.query(
      `select u.id, u.oidc_issuer as "oidcIssuer", u.oidc_sub as "oidcSub" from users u join memberships m on m.user_id = u.id join businesses b on b.id = m.business_id
        where u.google_sub = $1 and u.deleted_at is null and m.business_id = $2 and m.role = 'owner' and b.deletion_requested_at is null and b.demo = false and b.kind = 'business'`,
      [identity.sub, businessId],
    );
    if (!found.rowCount) throw refuse(403, 'NOT_THE_OWNER');
    return found.rows[0];
  }

  async function putCompany(authorization, companyId, body, { requestId }) {
    const pass = await authorize(authorization, { roles: ['owner'] });
    if (pass.company !== companyId) throw badPass('COMPANY_MISMATCH');
    const mode = String(body?.mode || '');
    if (mode !== 'create' && mode !== 'attach') throw refuse(400, 'BAD_MODE', { modes: ['create', 'attach'] });
    const setup = readSetup(body);
    if (!setup.ok) throw refuse(400, setup.error, setup.extra);
    if (mode === 'create') {
      const conflict = setup.answers ? setupConflict(setup.answers, String(body.gstin || '').trim()) : '';
      if (conflict) throw refuse(400, conflict);
      if (setup.answers?.gstScheme === 'composition' && !String(body.gstin || '').trim()) throw refuse(400, 'COMPOSITION_NEEDS_GSTIN');
    }
    let ownerId = '';
    let owner = null;
    let businessId = String(body?.businessId || '').toLowerCase();
    if (mode === 'attach') {
      if (!isUuid(businessId)) throw refuse(400, 'BUSINESS_ID_REQUIRED');
      owner = await ownerOfBooks(body.ownerIdToken, businessId);
      ownerId = owner.id;
    }
    const out = await db.tx(async (q) => {
      await q('select pg_advisory_xact_lock(hashtext($1))', [`link-company:${companyId}`]);
      const existing = await linkOf(q, companyId);
      if (existing) {
        if (mode === 'attach' && existing.businessId !== businessId) throw refuse(409, 'ALREADY_LINKED');
        const person = await personFor(q, pass);
        if (mode === 'attach') await placeMember(q, person.id, existing.businessId, 'owner');
        await logAccess(q, existing.businessId, person.id, null, requestId, 'PUT', 'link/relink', 'owner');
        return { businessId: existing.businessId, person, existing: true };
      }
      let person;
      if (mode === 'attach') {
        if ((await q('select 1 from company_links where business_id = $1', [businessId])).rowCount) throw refuse(409, 'ALREADY_LINKED');
        if (owner.oidcSub && !(owner.oidcIssuer === config.issuer && owner.oidcSub === pass.sub)) throw refuse(409, 'OWNER_LINKED_TO_ANOTHER_PERSON', { hint: 'These books already belong to a different Stakethread person.' });
        const known = await q('select 1 from users where oidc_issuer = $1 and oidc_sub = $2', [config.issuer, pass.sub]);
        if (!known.rowCount) {
          const joined = await q('update users set oidc_issuer = $2, oidc_sub = $3 where id = $1 and oidc_issuer is null', [ownerId, config.issuer, pass.sub]);
          if (joined.rowCount) await logAudit(q, businessId, ownerId, requestId, 'link.identity_joined', { stakethreadPerson: true });
        }
      }
      person = await personFor(q, pass);
      let reused = '';
      if (mode === 'create') {
        const old = await q(
          `select h.business_id from company_link_history h join memberships m on m.business_id = h.business_id and m.user_id = $2 and m.role = 'owner'
             join businesses b on b.id = h.business_id
            where h.company_id = $1 and b.deletion_requested_at is null and b.demo = false and b.kind = 'business'
              and not exists (select 1 from company_links l where l.business_id = h.business_id)
            order by h.unlinked_at desc limit 1`,
          [companyId, person.id],
        );
        if (old.rowCount) reused = old.rows[0].business_id;
      }
      if (reused) {
        businessId = reused;
        const history = await q('select setup, setup_confirmed_at from company_link_history where company_id = $1 and business_id = $2', [companyId, businessId]);
        await q('insert into company_links (company_id, business_id, linked_by, linked_at, setup, setup_confirmed_at) values ($1, $2, $3, $4, $5::jsonb, $6)', [companyId, businessId, person.id, at(), JSON.stringify(history.rows[0].setup || {}), history.rows[0].setup_confirmed_at]);
        await q('delete from company_link_history where company_id = $1 and business_id = $2', [companyId, businessId]);
        await logAccess(q, businessId, person.id, null, requestId, 'PUT', 'link/reconnect', 'owner');
        await logAudit(q, businessId, person.id, requestId, 'link.reconnected', { booksReused: true });
        return { businessId, person, reconnected: true };
      }
      if (mode === 'create') {
        const created = await businesses.create(
          person.id,
          { name: body.name, state: body.state, businessType: body.businessType, gstin: body.gstin ?? '', composition: setup.answers?.gstScheme === 'composition' },
          { unlimited: true, tx: q, complianceFrom: indiaDate(now()) },
        );
        if (!created.ok) throw refuse(400, created.error, { ...(created.errors ? { errors: created.errors } : {}), ...(created.hint ? { hint: created.hint } : {}), ...(created.types ? { types: created.types } : {}) });
        businessId = created.business.id;
      } else {
        const taken = await q('select 1 from company_links where business_id = $1', [businessId]);
        if (taken.rowCount) throw refuse(409, 'ALREADY_LINKED');
        if (ownerId !== person.id) await placeMember(q, person.id, businessId, 'owner');
      }
      await q('insert into company_links (company_id, business_id, linked_by, linked_at) values ($1, $2, $3, $4)', [companyId, businessId, person.id, at()]);
      await logAccess(q, businessId, person.id, null, requestId, 'PUT', `link/${mode}`, 'owner');
      await logAudit(q, businessId, person.id, requestId, `link.${mode}`, { companyLinked: true });
      return { businessId, person };
    }).catch((err) => {
      if (err && err.code === '23505') throw refuse(409, 'ALREADY_LINKED');
      throw err;
    });
    let updated = [];
    if (out.existing || out.reconnected) {
      const details = await applyDetails(out.businessId, out.person, body, requestId);
      if (!details.ok) throw refuse(400, details.error, details.extra || {});
      updated = details.updated;
    }
    let setupComplete = false;
    let setupError = '';
    if (setup.answers) {
      const applied = await applySetup(out.businessId, out.person, setup.answers, requestId);
      setupComplete = applied.ok === true;
      setupError = applied.ok ? '' : String(applied.error || 'SETUP_FAILED');
    } else {
      const state = await db.query('select setup_confirmed_at from company_links where company_id = $1', [companyId]);
      setupComplete = Boolean(state.rows[0]?.setup_confirmed_at);
    }
    return { ok: true, businessId: out.businessId, status: 'linked', setupComplete, ...(updated.length ? { updated } : {}), ...(setupError ? { setupError } : {}) };
  }

  async function deleteCompany(authorization, companyId, { requestId }) {
    const pass = await authorize(authorization, { roles: ['owner'] });
    if (pass.company !== companyId) throw badPass('COMPANY_MISMATCH');
    return db.tx(async (q) => {
      await q('select pg_advisory_xact_lock(hashtext($1))', [`link-company:${companyId}`]);
      const found = await q('delete from company_links where company_id = $1 returning business_id, setup, setup_confirmed_at', [companyId]);
      if (!found.rowCount) throw refuse(404, 'COMPANY_NOT_LINKED');
      const businessId = found.rows[0].business_id;
      await q(
        `insert into company_link_history (company_id, business_id, unlinked_at, setup, setup_confirmed_at) values ($1, $2, $3, $4::jsonb, $5)
         on conflict (company_id, business_id) do update set unlinked_at = excluded.unlinked_at, setup = excluded.setup, setup_confirmed_at = excluded.setup_confirmed_at`,
        [companyId, businessId, at(), JSON.stringify(found.rows[0].setup || {}), found.rows[0].setup_confirmed_at],
      );
      const person = await knownPerson(pass);
      await q(
        `delete from memberships m where m.business_id = $1 and m.link_managed = true
           and (m.role <> 'owner' or exists (select 1 from memberships o where o.business_id = m.business_id and o.role = 'owner' and o.link_managed = false))`,
        [businessId],
      );
      await q('delete from link_revocations where business_id = $1', [businessId]);
      await logAccess(q, businessId, person?.id, null, requestId, 'DELETE', 'link/unlink', 'owner');
      await logAudit(q, businessId, person?.id, requestId, 'link.unlinked', { booksKept: true });
      return { ok: true, status: 'unlinked' };
    });
  }

  async function needsYouOf(books, read, actor, asOf) {
    const drafts = await books.draftList({ state: 'open', limit: 200 }, actor);
    const open = drafts && drafts.ok ? drafts.drafts : [];
    const exceptions = await read('exceptions', { asOfDate: asOf });
    const raised = (exceptions && exceptions.exceptions) || [];
    const reminders = await read('list_reminders', { today: asOf });
    const due = ((reminders && reminders.reminders) || []).filter((item) => item.state === 'overdue' || item.state === 'today');
    const stamps = [
      ...open.map((draft) => String(draft.createdAt || '')),
      ...raised.map((row) => String(row.raisedAt || '')),
      ...due.map((item) => (item.due ? `${item.due}T00:00:00.000Z` : '')),
    ].filter(Boolean).sort();
    return { drafts: open.length, exceptions: raised.length, remindersDue: due.length, oldestAt: stamps[0] || null };
  }

  async function overviewOf(companyId, link, role, person, requestId) {
    const context = { userId: person.id, deviceId: '', requestId };
    const actor = { actor: { userId: person.id, role: engineRole(role), name: person.name || person.id } };
    try {
      const out = await runner.withReadOnlyBooks(link.businessId, context, async (books, q) => {
        const read = async (name, args = {}) => {
          const answer = await books.query(name, args, actor);
          return answer && answer.ok !== false ? answer.data ?? null : null;
        };
        const asOf = indiaDate(now());
        const company = books.state?.company || {};
        const summary = await read('business_summary');
        if (!summary) return null;
        const due = await read('deadlines', { asOfDate: asOf });
        const rows = ((due && due.deadlines) || []).filter((row) => row.clientId === 'SELF' && row.level !== 'before_start');
        const forecast = await read('cash_forecast', { days: 30 });
        let payable = null;
        let reviewed = [];
        if (filesGstr3b(company)) {
          const open = rows.filter((row) => row.returnType === 'GSTR-3B' && !CLOSED_LEVELS.has(row.level)).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0];
          const quarter = open ? parseQuarter(open.period) : null;
          const months = quarter ? quarter.months : [];
          if (quarter) payable = await quarterPayable(read, quarter, asOf);
          else if (open || String(company.gstFrequency || 'monthly').toLowerCase() !== 'quarterly') payable = await read('gst_payable', { ...(open ? { period: open.period } : {}), payOn: asOf });
          if (payable) {
            for (const month of quarter ? months : [payable.period]) reviewed.push(await read('gst_review', { period: month }));
          }
        }
        const held = reviewed.reduce((total, review) => total + (((review && review.steps) || []).find((step) => step.id === 'held')?.lines?.length || 0), 0);
        const review = payable ? { twoBLoaded: reviewed.length > 0 && reviewed.every((item) => item?.twoB?.loaded), approved: reviewed.length > 0 && reviewed.every((item) => item?.approved) } : null;
        const needs = await needsYouOf(books, read, actor, asOf);
        return { summary, rows, forecast, payable, review, held, needs };
      });
      if (!out) return { companyId, error: 'BOOKS_UNREADABLE' };
      const { summary, rows, forecast, payable, review, held, needs } = out;
      const result = {
        companyId,
        businessId: link.businessId,
        asOf: indiaDate(now()),
        providerMode: providerMode() === 'live' ? 'live' : 'test',
        gstin: String(link.gstin || ''),
        bank: { amount: amount(forecast?.start?.amount), source: String(forecast?.start?.source || 'recorded') },
        receivable: { total: amount(summary.owedToYou?.total), count: amount(summary.owedToYou?.invoices), overdueTotal: amount(summary.owedToYou?.overdue?.total), overdueCount: amount(summary.owedToYou?.overdue?.invoices) },
        payable: { total: amount(summary.owedBySuppliers?.total), count: amount(summary.owedBySuppliers?.bills) },
        gst: payable
          ? { period: String(payable.period), outputTax: amount(payable.output?.total), inputCredit: amount(payable.credit?.total), toPay: amount(payable.toPay), twoBLoaded: Boolean(review?.twoBLoaded), approved: Boolean(review?.approved) }
          : null,
        toSort: held,
        needsYou: needs,
        deadlines: rows.map(({ returnType, returnLabel, period, dueDate, daysUntil, level }) => ({ returnType, returnLabel, period, dueDate, daysUntil, level })),
        setupComplete: Boolean(link.setupConfirmedAt),
        unreviewedRules: Boolean(payable?.unreviewed),
      };
      return result;
    } catch (err) {
      log({ link: 'overview failed', companyId, error: String(err && err.message ? err.message : err) });
      return { companyId, error: 'BOOKS_UNREADABLE' };
    }
  }

  async function consented(pass) {
    const person = await knownPerson(pass);
    if (!person || !(await consent.accepted(person.id))) throw refuse(403, 'CONSENT_REQUIRED', { document: consent.primary.document, version: consent.primary.version });
    return person;
  }

  async function oneOverview(person, companyId, role, iat, requestId) {
    const link = await linkOf(db.query.bind(db), companyId);
    if (!link) return { companyId, error: 'COMPANY_NOT_LINKED' };
    if (await revokedSince(db.query.bind(db), person.id, link.businessId, iat)) return { companyId, error: 'COMPANY_NOT_LINKED' };
    await db.query('insert into access_log (business_id, user_id, request_id, method, action, role) values ($1, $2, $3, $4, $5, $6)', [link.businessId, person.id, requestId || '', 'GET', 'link/overview', role]);
    return overviewOf(companyId, link, role, person, requestId);
  }

  async function overview(authorization, companyId, { requestId }) {
    const pass = await authorize(authorization);
    if (pass.company !== companyId) throw badPass('COMPANY_MISMATCH');
    const person = await consented(pass);
    const out = await oneOverview(person, companyId, pass.role, pass.iat, requestId);
    if (out.error === 'COMPANY_NOT_LINKED') throw refuse(404, 'COMPANY_NOT_LINKED');
    if (out.error) throw refuse(502, out.error);
    return out;
  }

  async function overviews(authorization, { requestId }) {
    const pass = await authorize(authorization, { single: false });
    const person = await consented(pass);
    const results = [];
    for (let at = 0; at < pass.companies.length; at += OVERVIEW_PARALLEL) {
      const batch = pass.companies.slice(at, at + OVERVIEW_PARALLEL);
      results.push(...(await Promise.all(batch.map((entry) => oneOverview(person, entry.id, entry.role, pass.iat, requestId)))));
    }
    return { ok: true, overviews: results };
  }

  async function revoke(authorization, { requestId }) {
    const pass = await authorize(authorization, { roles: ['owner', 'accountant', 'staff', 'none'] });
    return db.tx(async (q) => {
      const link = await linkOf(q, pass.company);
      if (!link) throw refuse(404, 'COMPANY_NOT_LINKED');
      const found = await q('select id from users where oidc_issuer = $1 and oidc_sub = $2', [config.issuer, pass.sub]);
      const person = found.rows[0];
      if (person) {
        await q(
          `insert into link_revocations (user_id, business_id, revoked_at) values ($1, $2, $3)
           on conflict (user_id, business_id) do update set revoked_at = excluded.revoked_at`,
          [person.id, link.businessId, at()],
        );
        if (pass.role === 'none') {
          await q(
            `delete from memberships m where m.user_id = $1 and m.business_id = $2 and m.link_managed = true
               and (m.role <> 'owner' or exists (select 1 from memberships o where o.business_id = m.business_id and o.role = 'owner' and o.user_id <> m.user_id))`,
            [person.id, link.businessId],
          );
        }
        await logAccess(q, link.businessId, person.id, null, requestId, 'POST', 'link/revoke', pass.role);
        await logAudit(q, link.businessId, person.id, requestId, 'link.revoked', { removed: pass.role === 'none' });
      }
      return { ok: true, status: 'revoked' };
    });
  }

  return {
    requireTwoStep: (pass, roles) => twoStepGate(pass, roles, { always: true }),
    async handle({ method, parts, authorization, readBody, requestId }) {
      const rest = parts.slice(2);
      const context = { requestId };
      if (rest.length === 1 && rest[0] === 'session' && method === 'POST') return session(authorization, context);
      if (rest.length === 1 && rest[0] === 'overview' && method === 'POST') return overviews(authorization, context);
      if (rest.length === 1 && rest[0] === 'revoke' && method === 'POST') return revoke(authorization, context);
      if (rest[0] === 'companies' && rest.length >= 2 && isUuid(rest[1])) {
        const companyId = rest[1].toLowerCase();
        if (rest.length === 2 && method === 'PUT') return putCompany(authorization, companyId, await readBody(), context);
        if (rest.length === 2 && method === 'DELETE') return deleteCompany(authorization, companyId, context);
        if (rest.length === 3 && rest[2] === 'overview' && method === 'GET') return overview(authorization, companyId, context);
      }
      throw refuse(404, 'NOT_FOUND');
    },
  };
}
