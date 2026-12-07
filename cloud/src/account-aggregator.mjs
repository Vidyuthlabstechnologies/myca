// Bank balances and transactions through the RBI Account Aggregator framework.
// The business owner approves a consent on the aggregator's own screen (OTP from their bank); MyCA never
// sees bank credentials. Providers sit behind one small interface: createConsent, consentStatus, fetchData.
// Only Setu is built. Nothing is invented when it is not set up: the route answers AA_NOT_CONFIGURED.

const SETU_BASE = { sandbox: 'https://fiu-sandbox.setu.co', live: 'https://fiu.setu.co' };
const DAY = 24 * 60 * 60 * 1000;
const HISTORY_MONTHS = 6;
const TIMEOUT_MS = 15000;

function fail(error, extra = {}) {
  return { ok: false, error, ...extra };
}

export function aaConfig(env = process.env) {
  const provider = String(env.MYCA_AA_PROVIDER || '').trim().toLowerCase();
  if (provider !== 'setu') return null;
  const clientId = String(env.MYCA_AA_CLIENT_ID || '').trim();
  const clientSecret = String(env.MYCA_AA_CLIENT_SECRET || '').trim();
  const productInstanceId = String(env.MYCA_AA_PRODUCT_INSTANCE_ID || '').trim();
  if (!clientId || !clientSecret || !productInstanceId) return null;
  const live = String(env.MYCA_AA_ENV || '').trim().toLowerCase() === 'live';
  return { provider, clientId, clientSecret, productInstanceId, live, baseUrl: String(env.MYCA_AA_BASE_URL || SETU_BASE[live ? 'live' : 'sandbox']).replace(/\/+$/, '') };
}

function isoMonthsAgo(now, months) {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString();
}

export function setuProvider(config, { fetchFn = null, now = () => Date.now() } = {}) {
  async function call(method, path, body) {
    const doFetch = fetchFn || globalThis.fetch;
    let res;
    try {
      res = await doFetch(`${config.baseUrl}${path}`, {
        method,
        headers: { 'content-type': 'application/json', 'x-client-id': config.clientId, 'x-client-secret': config.clientSecret, 'x-product-instance-id': config.productInstanceId },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      return fail('AA_UNREACHABLE');
    }
    let json = null;
    try { json = await res.json(); } catch { json = null; }
    if (!res.ok) return fail('AA_PROVIDER_REFUSED', { status: res.status, providerError: String(json?.errorCode || json?.errorMsg || '').slice(0, 120) });
    return { ok: true, json: json || {} };
  }

  return {
    name: 'setu',
    async createConsent({ mobile }) {
      const out = await call('POST', '/v2/consents', {
        consentDuration: { unit: 'MONTH', value: String(HISTORY_MONTHS) },
        vua: mobile,
        dataRange: { from: isoMonthsAgo(now(), HISTORY_MONTHS), to: new Date(now()).toISOString() },
        context: [],
      });
      if (!out.ok) return out;
      if (!out.json.id || !out.json.url) return fail('AA_PROVIDER_BAD_ANSWER');
      return { ok: true, consentId: String(out.json.id), url: String(out.json.url), status: String(out.json.status || 'PENDING') };
    },
    async consentStatus(consentId) {
      const out = await call('GET', `/v2/consents/${encodeURIComponent(consentId)}`);
      if (!out.ok) return out;
      return { ok: true, status: String(out.json.status || 'PENDING') };
    },
    // Creates a data session for an approved consent and reads it back (the provider decrypts the data).
    async fetchData(consentId) {
      const session = await call('POST', '/v2/sessions', {
        consentId,
        dataRange: { from: isoMonthsAgo(now(), HISTORY_MONTHS), to: new Date(now()).toISOString() },
        format: 'json',
      });
      if (!session.ok) return session;
      const id = session.json.id;
      if (!id) return fail('AA_PROVIDER_BAD_ANSWER');
      const data = await call('GET', `/v2/sessions/${encodeURIComponent(id)}`);
      if (!data.ok) return data;
      const status = String(data.json.status || '');
      if (status !== 'COMPLETED' && status !== 'PARTIAL') return fail('AA_DATA_NOT_READY', { status, hint: 'The bank has not sent the data yet. Try again in a minute.' });
      return { ok: true, data: data.json };
    },
  };
}

// Setu's decrypted answer to what the app needs: one row per account with its balance, plus the same
// data in the shape `import_bank` (type aa) already reads, so the transactions go through the usual reconciliation.
export function summarize(data) {
  const accounts = [];
  const statement = [];
  for (const fip of Array.isArray(data?.fips) ? data.fips : []) {
    for (const row of Array.isArray(fip?.accounts) ? fip.accounts : []) {
      const account = row?.data?.account;
      if (!account) continue;
      const summary = account.summary || {};
      const tx = account.transactions?.transaction;
      const balance = Number(String(summary.currentBalance ?? '').replace(/,/g, ''));
      accounts.push({
        fip: String(fip.fipID || ''),
        maskedNumber: String(account.maskedAccNumber || row.maskedAccNumber || ''),
        holder: String(account.profile?.holders?.holder?.name || ''),
        type: String(summary.type || account.type || ''),
        ifsc: String(summary.ifscCode || ''),
        branch: String(summary.branch || ''),
        balance: Number.isFinite(balance) && summary.currentBalance !== undefined && summary.currentBalance !== '' ? balance : null,
        currency: String(summary.currency || 'INR'),
        balanceAsOf: String(summary.balanceDateTime || ''),
        transactionCount: Array.isArray(tx) ? tx.length : 0,
      });
      statement.push(account);
    }
  }
  return { accounts, statement: statement.length ? { Account: statement } : null };
}

export function createAccountAggregator({ db, env = process.env, fetchFn = null, now = () => Date.now(), provider: given = null }) {
  function providerOf() {
    if (given) return given;
    const config = aaConfig(env);
    return config ? setuProvider(config, { fetchFn, now }) : null;
  }

  async function audit(businessId, ctx, action, metadata) {
    await db.query(
      `insert into audit_log (business_id, user_id, device_id, request_id, action, metadata) values ($1, $2, $3, $4, $5, $6::jsonb)`,
      [businessId, ctx?.userId || null, ctx?.deviceId || null, ctx?.requestId || '', action, JSON.stringify(metadata)],
    );
  }

  async function status(businessId) {
    const provider = providerOf();
    const rows = await db.query(`select id, status, created_at as "createdAt" from aa_consents where business_id = $1 order by created_at desc limit 5`, [businessId]);
    return {
      ok: true,
      available: Boolean(provider),
      provider: provider ? provider.name : null,
      hint: provider ? '' : 'Bank balance feeds are not switched on for this service yet.',
      consents: rows.rows.map((row) => ({ id: row.id, status: row.status, createdAt: new Date(row.createdAt).toISOString() })),
    };
  }

  async function ownedConsent(businessId, id) {
    const found = await db.query(`select id, provider_consent_id as "providerId", status from aa_consents where business_id = $1 and id = $2`, [businessId, String(id || '')]).catch(() => ({ rows: [] }));
    return found.rows[0] || null;
  }

  async function run(businessId, ctx, body = {}) {
    const provider = providerOf();
    if (!provider) return fail('AA_NOT_CONFIGURED', { hint: 'Bank balance feeds are not switched on for this service yet.' });
    const step = String(body.step || '');
    if (step === 'start') {
      const digits = String(body.mobile || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
      if (!/^[6-9][0-9]{9}$/.test(digits)) return fail('INVALID_MOBILE', { hint: 'Use the 10-digit mobile number your bank has on record.' });
      const made = await provider.createConsent({ mobile: digits });
      if (!made.ok) return made;
      const saved = await db.query(
        `insert into aa_consents (business_id, provider, provider_consent_id, status, created_by) values ($1, $2, $3, $4, $5) returning id`,
        [businessId, provider.name, made.consentId, made.status, ctx?.userId || null],
      );
      await audit(businessId, ctx, 'aa.consent.started', { provider: provider.name });
      return { ok: true, id: saved.rows[0].id, url: made.url, status: made.status };
    }
    const consent = await ownedConsent(businessId, body.id);
    if (!consent) return fail('CONSENT_NOT_FOUND');
    if (step === 'status') {
      const out = await provider.consentStatus(consent.providerId);
      if (!out.ok) return out;
      await db.query('update aa_consents set status = $2, updated_at = now() where id = $1', [consent.id, out.status]);
      return { ok: true, id: consent.id, status: out.status };
    }
    if (step === 'fetch') {
      const out = await provider.fetchData(consent.providerId);
      if (!out.ok) return out;
      await db.query(`update aa_consents set status = 'ACTIVE', updated_at = now() where id = $1`, [consent.id]);
      const summary = summarize(out.data);
      await audit(businessId, ctx, 'aa.data.fetched', { provider: provider.name, accounts: summary.accounts.length });
      if (!summary.accounts.length) return fail('AA_NO_ACCOUNTS', { hint: 'The bank sent no accounts. Check the consent covered a savings or current account.' });
      return { ok: true, id: consent.id, accounts: summary.accounts, statement: summary.statement };
    }
    return fail('UNKNOWN_STEP', { steps: ['start', 'status', 'fetch'] });
  }

  return { status, run };
}
