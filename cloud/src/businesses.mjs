import { createState, serialize } from '../../platform/src/store.mjs';
import { runTool } from '../../platform/src/tools.mjs';
import { isUuid } from './auth.mjs';
import { DEMO_GSTIN, DEMO_NAME } from './demo.mjs';
import { countryPack } from '../../platform/src/countries/index.mjs';
import { residencyRefusal } from './residency.mjs';

const ENGINE_ROLE = { owner: 'admin', accountant: 'partner', staff: 'staff' };

export function engineRole(role) {
  return ENGINE_ROLE[role] || 'staff';
}

export const BUSINESS_TYPES = ['retail', 'fashion', 'food', 'services', 'wholesale', 'manufacturing', 'other'];

const INDIA_OFFSET_MS = 330 * 60 * 1000;

export function financialYear(date) {
  const india = new Date(date.getTime() + INDIA_OFFSET_MS);
  const year = india.getUTCMonth() >= 3 ? india.getUTCFullYear() : india.getUTCFullYear() - 1;
  return `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
}

function fail(error, extra = {}) {
  return { ok: false, error, ...extra };
}

async function openingBooks({ name, gstin, state, country, address, city, pin, entityType, composition = false, complianceFrom = '' }, today) {
  if (entityType && !['household', 'business'].includes(entityType)) return fail('UNKNOWN_KIND');
  if (entityType === 'household' && String(country).toUpperCase() !== 'US') return fail('HOUSEHOLD_US_ONLY');
  if (composition && !String(gstin || '').trim()) return fail('COMPOSITION_NEEDS_GSTIN', { hint: 'A composition dealer is registered under GST. Add the GSTIN, or leave composition off.' });
  const books = createState();
  books.company = { name: '', gstin: '', state: '', pan: '', fy: financialYear(today), address: '' };
  const set = await runTool(books, 'set_company', { name, ...(country ? { country } : {}), gstin, ...(state ? { state } : {}), ...(entityType === 'household' ? { entityType: 'household' } : {}), ...(composition ? { composition: true } : {}) });
  if (set.ok && String(address || '').trim()) {
    const placed = await runTool(books, 'set_business_address', { address, city, pin });
    if (!placed.ok) return placed;
  }
  if (set.ok === false) return fail(set.error || 'INVALID_COMPANY', { errors: set.errors });
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(complianceFrom))) books.company.complianceFrom = complianceFrom;
  if (countryPack(books.company.country || 'IN')?.requiresState && !books.company.state) return fail('STATE_REQUIRED');
  const elsewhere = residencyRefusal(books.company.country);
  if (elsewhere) return elsewhere;
  return { ok: true, state: serialize(books), company: books.company };
}

import { storedState } from './books-seal.mjs';
export const MAX_OWNED_BUSINESSES = 10;

export function createBusinesses({ db, now = () => Date.now(), booksKey = '', maxOwned = MAX_OWNED_BUSINESSES }) {
  return {
    async create(userId, { name, gstin = '', state = '', country = '', address = '', city = '', pin = '', kind = '', composition = false, businessType = '' } = {}, { demo = false, unlimited = false, tx = null, onCreated = null, complianceFrom = '' } = {}) {
      if (demo) {
        name = DEMO_NAME;
        gstin = DEMO_GSTIN;
        state = '29';
        country = '';
        address = '12, Demo Road, Jayanagar';
        city = 'Bengaluru';
        pin = '560041';
        kind = '';
        composition = false;
      }
      businessType = String(businessType ?? '').trim().toLowerCase();
      if (businessType && !BUSINESS_TYPES.includes(businessType)) return fail('UNKNOWN_BUSINESS_TYPE', { types: BUSINESS_TYPES });
      if (composition !== false && composition !== true) return fail('BAD_COMPOSITION', { hint: 'true or false' });
      const opening = await openingBooks({ name: String(name ?? ''), gstin: String(gstin ?? ''), state: String(state ?? ''), country: String(country ?? ''), address: String(address ?? ''), city: String(city ?? ''), pin: String(pin ?? ''), entityType: String(kind ?? '').trim().toLowerCase(), composition, complianceFrom }, new Date(now()));
      if (!opening.ok) return opening;
      const run = async (q) => {
        if (!unlimited) {
          await q('select pg_advisory_xact_lock(hashtext($1))', [`owned-businesses:${userId}`]);
          const owned = await q("select count(*)::int as n from memberships m join businesses b on b.id = m.business_id where m.user_id = $1 and m.role = 'owner' and b.deletion_requested_at is null and not exists (select 1 from company_links l where l.business_id = b.id)", [userId]);
          if (owned.rows[0].n >= maxOwned) return { ok: false, error: 'BUSINESS_LIMIT', max: maxOwned };
        }
        const business = await q('insert into businesses (name, gstin, created_by, created_at, demo, kind, business_type) values ($1, $2, $3, $4, $5, $6, $7) returning id', [
          opening.company.name,
          opening.company.gstin,
          userId,
          new Date(now()),
          Boolean(demo),
          opening.company.entityType === 'household' ? 'household' : 'business',
          demo ? '' : businessType,
        ]);
        const id = business.rows[0].id;
        if (!demo && opening.company.entityType !== 'household') await q('update users set trial_started_at = $2 where id = $1 and trial_started_at is null', [userId, new Date(now())]);
        await q("insert into memberships (user_id, business_id, role) values ($1, $2, 'owner')", [userId, id]);
        await q('insert into books (business_id, version, state) values ($1, 0, $2::jsonb)', [id, storedState(booksKey, id, JSON.stringify(opening.state))]);
        if (demo) {
          await q(
            `insert into audit_log (business_id, user_id, request_id, action, metadata) values ($1, $2, '', 'demo_business_created', $3::jsonb)`,
            [id, userId, JSON.stringify({ source: 'POST /v1/businesses demo', why: 'A fictional business for trying the app; it cannot use live providers and is purged when unused.' })],
          );
        }
        const made = { ok: true, business: { id, name: opening.company.name, gstin: opening.company.gstin, country: opening.company.country || 'IN', kind: opening.company.entityType === 'household' ? 'household' : 'business', role: 'owner', demo: Boolean(demo) } };
        if (onCreated) await onCreated(q, made.business);
        return made;
      };
      return tx ? run(tx) : db.tx(run);
    },

    async setType(businessId, businessType) {
      const type = String(businessType ?? '').trim().toLowerCase();
      if (!BUSINESS_TYPES.includes(type)) return fail('UNKNOWN_BUSINESS_TYPE', { types: BUSINESS_TYPES });
      await db.query('update businesses set business_type = $2 where id = $1', [businessId, type]);
      return { ok: true, businessType: type };
    },

    async listFor(userId) {
      const found = await db.query(
        `select b.id, b.name, b.gstin, m.role, b.demo, b.business_type as "businessType" from memberships m join businesses b on b.id = m.business_id
          where m.user_id = $1 and b.deletion_requested_at is null order by b.created_at`,
        [userId],
      );
      return found.rows;
    },

    async membership(userId, businessId) {
      if (!isUuid(businessId)) return null;
      const found = await db.query(
        `select m.role, b.demo from memberships m join businesses b on b.id = m.business_id
          where m.user_id = $1 and m.business_id = $2 and b.deletion_requested_at is null`,
        [userId, businessId],
      );
      return found.rows[0] || null;
    },

    async members(businessId) {
      const found = await db.query(
        `select u.id, u.name, m.role from memberships m join users u on u.id = m.user_id
          where m.business_id = $1 and u.deleted_at is null order by m.created_at`,
        [businessId],
      );
      return found.rows;
    },

    async requestDeletion(businessId, context) {
      return db.tx(async (q) => {
        const done = await q('update businesses set deletion_requested_at = $2 where id = $1 and deletion_requested_at is null returning name', [businessId, new Date(now())]);
        if (!done.rowCount) return { ok: false, error: 'BUSINESS_NOT_FOUND' };
        await q(
          `insert into audit_log (business_id, user_id, device_id, request_id, action, metadata)
           values ($1, $2, $3, $4, 'business.deletion_requested', $5::jsonb)`,
          [businessId, context.userId || null, context.deviceId || null, context.requestId || '', JSON.stringify({ name: done.rows[0].name })],
        );
        return { ok: true, deleted: true };
      });
    },

    async storedBytes(businessId) {
      const found = await db.query('select coalesce(sum(bytes), 0)::bigint as total from documents where business_id = $1', [businessId]);
      return Number(found.rows[0].total);
    },

    async rename(businessId, company) {
      await db.query('update businesses set name = $2, gstin = $3 where id = $1', [businessId, company.name || '', company.gstin || '']);
    },
  };
}
