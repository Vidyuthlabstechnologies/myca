import { confirmationIntent } from '../../platform/src/chat-confirm.mjs';
import { PARTNER_SIGNATURE_HEADER, efileRoute, partnerSignatureValid, normalizePartnerEvent, parseExternalId, applyPartnerEvent } from '../../platform/src/us-filing-partner.mjs';
import { randomUUID } from 'node:crypto';
import { mockModeEnabled, serviceProviderEnvironment } from '../../platform/src/runtime-config.mjs';
import { runSmoke, serverSmokeEnv } from './sandbox-smoke.mjs';
import { withProviderContext } from '../../platform/src/provider-context.mjs';
import { createGovtActions } from './govt-actions.mjs';
import { createGstPortal } from './gst-portal.mjs';
import { createQuicko } from './quicko.mjs';
import { createIfsc } from './ifsc.mjs';
import { createAccountAggregator } from './account-aggregator.mjs';
import { createBilling, readOnlyChat, US_PLUS_TOOLS } from './billing.mjs';
import { gstin } from '../../platform/src/sprint-load.mjs';
import { ownerOrCaOnly } from '../../platform/src/tools.mjs';
import { rule } from '../../sprints/statutory-rules/src/index.mjs';
import { createAuth, isUuid, normalizePhone, OTP_MAX_GLOBAL_PER_HOUR } from './auth.mjs';
import { createSecondFactor } from './second-factor.mjs';
import { createDevices } from './devices.mjs';
import { createBusinesses, engineRole } from './businesses.mjs';
import { hostedCountries, publicCountries, residencyRefusal } from './residency.mjs';
import { US_RETURN_YEARS } from '../../platform/src/us-return.mjs';
import { createBooksRunner, JOURNAL_KEEP_MS } from './books-runner.mjs';
import { createModelLedger, allowanceTokens, nextResetAt } from './model-ledger.mjs';
import { requireModelScope } from '../../platform/src/model-budget.mjs';
import { createMembers } from './members.mjs';
import { IMPORT_CONTENT_ARG, isImport } from '../../platform/src/import-documents.mjs';
import { assertSecret, cappedRole } from './tokens.mjs';
import { createBodyBudget, defaultBodyBudgetBytes } from './body-budget.mjs';
import { createCrashReports } from './crash-reports.mjs';
import { createGrowth } from './growth.mjs';
import { USER_REQUESTS, createMemoryLimiter } from './rate-limits.mjs';
import { PRIVACY_NOTICE, consentExempt, createConsent, legalLinks, noticeFor, noticesFor } from './consent.mjs';
import { createPrivacyRequests } from './privacy-requests.mjs';
import { createUsConsents, PARTNER_TINS, renderConsent, US_PREPARER_NAME } from './us-7216.mjs';
import { GB_SECOND_STEP_TOOLS, SECOND_STEP_FOR_FILING, SECOND_STEP_FOR_HMRC, US_SECOND_STEP_TOOLS, usSecondStepRequired } from './us-safeguards.mjs';
import { createJobs, jobTokenMatches, JOB_HEADER } from './jobs.mjs';
import { createRules } from './rules.mjs';
import { createGoogleKeys, createGoogleVerifier } from './google.mjs';
import { createOidcVerifier } from './oidc.mjs';
import { createLink } from './link.mjs';
import { createAppleKeys, createAppleVerifier } from './apple.mjs';
import { createDocumentVault } from './document-vault.mjs';
import { checkLinkUpload, sniffPaper } from './paper-types.mjs';
import { withoutChatWords } from '../../platform/src/link-reply-words.mjs';
import { createConnectorStore } from './connectors.mjs';
import { syncChannels } from '../../platform/src/channel-connectors.mjs';
import { plaidLinkToken, plaidExchange, gustoConnectUrl, gustoCallback, taxjarRate } from '../../platform/src/us-connectors.mjs';
import { channelPullsEnabled } from '../../platform/src/runtime-config.mjs';
import { CA_SYNC_MODES, syncOf } from './ca-sync.mjs';
import { inWords } from '../../platform/src/words.mjs';
import { createInbound, INBOUND_HEADER, relayTokenMatches } from './inbound.mjs';
import { createWhatsApp } from './whatsapp.mjs';
import { chatText, withChatLanguage } from './chat-text.mjs';
import { guideReply } from '../../platform/src/guide.mjs';
import { forgetChats } from '../../platform/src/chat-memory.mjs';
import { speechReply } from '../../platform/src/speech.mjs';
import { guideWithModel, modelConfigured } from '../../platform/src/model-adapter.mjs';
import { parseRequestJson } from './request-json.mjs';
import { htmlEscape } from '../../platform/src/text-safe.mjs';
import { DEMO_BLOCKED_ACTIONS, seedDemo } from './demo.mjs';
import { createRateLimits, LIMITS } from './rate-limits.mjs';
import { createStoreFront, MAX_STORE_ORDER_BYTES, STORE_PAGE_CSP } from './store-front.mjs';
import { ENGINE_WRITE_TOOLS, ENGINE_PROVIDER_TOOLS, ENGINE_ADDRESS_TOOLS, ENGINE_SYNC_TOOLS } from '../../platform/src/countries/manifests.mjs';

const INDIA_OFFSET_MS = 330 * 60 * 1000;

function indiaDate(at) {
  return new Date(Number(at) + INDIA_OFFSET_MS).toISOString().slice(0, 10);
}

export const INBOUND_RELAY_HEADER = 'x-myca-relay-token';
export const PLAY_NOTIFY_HEADER = 'x-myca-notify-token';
export const STRIPE_SIGNATURE_HEADER = 'stripe-signature';
export const US_SUPPORTED_FORMS = Object.freeze({
  supported: ['1040', 'Schedule 1', 'Schedule 1-A', 'Schedule 2', 'Schedule 3', 'Schedule A', 'Schedule B', 'Schedule C', 'Schedule D', 'Schedule E', 'Schedule SE', 'Form 2441', 'Form 4562', 'Form 5695', 'Form 8582', 'Form 8949', 'Form 8812', 'Form 8863', 'Form 8880', 'Form 8959', 'Form 8889', 'Form 8960', 'Form 8962', 'Form 8995', 'Form 1040-X', 'Form 5329', 'Form 8606', 'W-2', '1099-INT', '1099-DIV', '1099-B', '1099-NEC', '1099-MISC', '1099-G', '1099-R', 'SSA-1099', '1098', '1098-E', '1098-T', '1095-A', '1099-SA', '5498-SA', '5498'],
  coming: ['Form 8995-A', 'Form 2210'],
  notThisSeason: ['State returns', 'Form 1040-NR', 'Dual-status returns', 'FBAR (FinCEN 114)', 'Form 8938', 'Form 1116'],
});

const MAX_BODY_BYTES = 1024 * 1024;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_BUSINESS_BYTES = 200 * 1024 * 1024;
const MAX_CRASH_BYTES = 64 * 1024;
const SMALL_BODY_BYTES = 64 * 1024;
const MERGE_BYTES = 16 * 1024;
const MERGE_PIECES = 256;

const US_FILE_TOOL = 'file_us_return';
const OWNER_ONLY_POSTS = new Map([
  ['ca-sync', 'OWNER_ONLY'],
  ['business-type', 'OWNER_ONLY'],
  ['ca-share', 'OWNER_ONLY'],
  ['subscription', 'SHARED_VIEW_READ_ONLY'],
  ['us-return-purchase', 'SHARED_VIEW_READ_ONLY'],
  ['us-checkout', 'SHARED_VIEW_READ_ONLY'],
  ['us-checkout-confirm', 'SHARED_VIEW_READ_ONLY'],
  ['us-plus-cancel', 'SHARED_VIEW_READ_ONLY'],
  ['us-plus-purchase', 'SHARED_VIEW_READ_ONLY'],
  ['us-waitlist', 'SHARED_VIEW_READ_ONLY'],
  ['invitations', 'SHARED_VIEW_READ_ONLY'],
  ['inbound', 'SHARED_VIEW_READ_ONLY'],
  ['connectors', 'SHARED_VIEW_READ_ONLY'],
  ['plaid-link-token', 'SHARED_VIEW_READ_ONLY'],
  ['plaid-exchange', 'SHARED_VIEW_READ_ONLY'],
  ['gusto-connect', 'SHARED_VIEW_READ_ONLY'],
  ['taxjar-rate', 'SHARED_VIEW_READ_ONLY'],
  ['connector-sync', 'SHARED_VIEW_READ_ONLY'],
  ['replace', 'SHARED_VIEW_READ_ONLY'],
]);

class ProviderPath extends Error {}

const SAFE_AUTH_REASONS = new Set(['TOKEN_EXPIRED', 'DEVICE_REVOKED']);

const WRITES = new Set(['replace', 'uploads', 'propose', 'confirm', 'company', 'connector-sync', 'plaid-exchange', 'gusto-connect']);

export const PROPOSABLE = new Set(['sign_us_return', 'file_us_return', 'import_payroll_tax_forms', 'import_payroll_summary', 'create_invoice', 'create_purchase', 'record_receipt', 'record_payment', 'record_filing', 'record_supplier_reminder', 'add_employee', 'set_payroll_adjustment', 'mark_attendance', 'set_tds_deductor', 'record_tds_deposit', 'change_salary', 'end_employment', 'post_expense', 'set_expense_head', 'create_credit_note', 'cancel_invoice', 'gst_review_answer', 'add_reminder', 'complete_reminder', 'set_cash_balance', 'set_payment_terms', 'save_report', 'delete_report', 'ask_ca', 'reply_ca', 'close_ca', 'create_quote', 'mark_quote', 'convert_quote', 'exception_decide', 'ims_decide', 'create_purchase_note', 'import_settlement', 'import_marketplace_orders', 'import_tcs_statement', 'import_26as_credits', 'record_tds_withheld', 'add_bill_tds', 'set_business_address', 'set_party_address', 'set_sku_cost', 'set_item_units', 'set_price_list', 'delete_price_list', 'register_offline_device', 'post_offline_sales', 'catalogue_settings', 'loyalty_settings', 'catalogue_items', 'store_order_action', 'loyalty_adjust', 'import_sku_costs', 'import_parties', 'import_items', 'record_stock', 'set_costing_method', 'record_stock_transfer', 'value_inventory', 'set_registration', 'retire_registration', 'set_channel_identity', 'set_invoice_template', 'set_supplier_terms', 'set_employee_bank', 'set_invoice_numbering', 'amend_invoice', 'create_debit_note', 'record_supplier_debit_note', 'record_collection_reminder', 'record_payment_run', 'attach_document', 'approve_payroll', 'record_salary_payment', 'tds_review_answer', 'record_gst_payment', 'close_year', 'set_transport', 'set_sales_tax_nexus', 'sales_tax_review_answer', 'record_sales_tax_payment', 'record_sales_tax_filing', 'set_suta_rate', 'add_recurring', 'stop_recurring', 'match_bank_line', 'unmatch_bank_line', 'book_bank_charges', 'add_bank_rule', 'remove_bank_rule', 'run_bank_rules', 'set_bank_account', 'record_transfer', 'record_opening_balance', 'record_owner_money', 'correct_owner_entry', 'check_owner_entries', 'set_us_taxpayer', 'add_us_tax_form', 'remove_us_tax_form', 'answer_us_interview', 'import_us_prior_year', 'start_us_amended_return', 'set_us_amended_return']);

const NOT_A_PLACE_OF_BUSINESS = new Set(['97', '99']);

for (const name of ENGINE_WRITE_TOOLS) PROPOSABLE.add(name);

export function businessStates(onDate) {
  const current = rule('gst.gstin.state-codes', onDate);
  const codes = current.ok ? current.value : [];
  return codes
    .filter((code) => !NOT_A_PLACE_OF_BUSINESS.has(code) && gstin.STATE_CODES[code])
    .map((code) => ({ code, name: gstin.STATE_CODES[code] }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const RAW_BODIES = new WeakSet();
const LINKED_REQUESTS = new WeakSet();

function rawBody(body) {
  RAW_BODIES.add(body);
  return body;
}

export function gustoPage(ok, text) {
  return rawBody({ __html: `<!doctype html><meta charset="utf-8"><title>MyCA</title><body style="font:16px system-ui;background:#0c1220;color:#e8edf6;padding:40px"><h1>${ok ? 'Gusto is connected' : 'Gusto was not connected'}</h1><p>${htmlEscape(text)}</p><p>You can close this tab and go back to the MyCA app.</p></body>` });
}

function httpError(statusCode, error, extra = {}) {
  const err = new Error(error);
  err.statusCode = statusCode;
  err.body = { ok: false, error, ...extra };
  return err;
}

function declaredLength(req) {
  const declared = Number(req.headers['content-length']);
  return Number.isFinite(declared) && declared > 0 ? declared : 0;
}

function connectionDropped(err) {
  return Boolean(err) && (err.code === 'ECONNRESET' || err.message === 'aborted');
}

function createBodyReaders(budget) {
  const accounts = new WeakMap();

  function release(req) {
    const account = accounts.get(req);
    if (!account || !account.give) return;
    account.give();
    account.give = null;
  }

  function hold(req, bytes, force) {
    let account = accounts.get(req);
    if (!account) {
      account = { give: null };
      accounts.set(req, account);
    }
    if (account.give) account.give();
    account.give = budget.reserve(bytes, { force });
    return account.give !== null;
  }

  function collect(req, routeLimit) {
    const limit = Math.min(routeLimit, Math.max(budget.limit, SMALL_BODY_BYTES));
    return new Promise((resolve, reject) => {
      let pieces = [];
      let pending = [];
      let pendingBytes = 0;
      let received = 0;
      let reserved = false;
      let settled = false;

      function flush() {
        if (!pending.length) return;
        pieces.push(pending.length === 1 ? pending[0] : Buffer.concat(pending, pendingBytes));
        pending = [];
        pendingBytes = 0;
      }

      function settle(failure) {
        if (settled) return;
        settled = true;
        req.removeListener('data', onData);
        req.removeListener('end', onEnd);
        req.removeListener('aborted', onGone);
        req.removeListener('close', onGone);
        req.removeListener('error', onError);
        if (failure) {
          pieces = [];
          pending = [];
          release(req);
          req.resume();
          reject(failure);
          return;
        }
        flush();
        resolve(pieces.length === 1 ? pieces[0] : Buffer.concat(pieces, received));
      }

      function onData(chunk) {
        received += chunk.length;
        if (received > limit) return settle(httpError(413, 'BODY_TOO_LARGE'));
        if (!reserved && !hold(req, received, received <= SMALL_BODY_BYTES)) return settle(httpError(503, 'SERVER_BUSY'));
        if (chunk.length >= MERGE_BYTES) {
          flush();
          pieces.push(chunk);
          return;
        }
        pending.push(chunk);
        pendingBytes += chunk.length;
        if (pendingBytes >= MERGE_BYTES || pending.length >= MERGE_PIECES) flush();
      }

      function onEnd() {
        settle(null);
      }

      function onGone() {
        settle(httpError(400, 'REQUEST_ABORTED'));
      }

      function onError(err) {
        settle(connectionDropped(err) ? httpError(400, 'REQUEST_ABORTED') : err);
      }

      if (req.destroyed) return settle(httpError(400, 'REQUEST_ABORTED'));
      const declared = declaredLength(req);
      if (declared > limit) return settle(httpError(413, 'BODY_TOO_LARGE'));
      if (declared > SMALL_BODY_BYTES) {
        if (!hold(req, declared, false)) return settle(httpError(503, 'SERVER_BUSY'));
        reserved = true;
      }
      req.on('data', onData);
      req.on('end', onEnd);
      req.on('aborted', onGone);
      req.on('close', onGone);
      req.on('error', onError);
    });
  }

  function readRaw(req, limit = MAX_BODY_BYTES) {
    return collect(req, limit);
  }

  async function readJson(req, limit = MAX_BODY_BYTES) {
    const body = await collect(req, limit);
    if (!body.length) return {};
    let parsed;
    try {
      parsed = parseRequestJson(body.toString('utf8'));
    } catch {
      throw httpError(400, 'INVALID_JSON');
    }
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  }

  return { readRaw, readJson, release };
}

function decodedSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return '';
  }
}

function bearer(req) {
  const match = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''));
  return match ? match[1] : '';
}

function parseTarget(target) {
  try {
    return new URL(target, 'http://localhost');
  } catch {
    return null;
  }
}

function statusOf(result) {
  if (!result || result.ok !== false) return 200;
  if (result.error === 'TOO_MANY_REQUESTS' || result.error === 'TOO_MANY_ATTEMPTS') return 429;
  if (result.error === 'OWNER_ONLY') return 403;
  if (result.error === 'PHONE_SIGN_IN_UNAVAILABLE' || result.error === 'GOOGLE_SIGN_IN_UNAVAILABLE' || result.error === 'APPLE_SIGN_IN_UNAVAILABLE' || result.error === 'SERVER_BUSY') return 503;
  if (result.error === 'GOOGLE_UNREACHABLE' || result.error === 'APPLE_UNREACHABLE') return 502;
  if (result.error === 'INVITATION_NOT_FOUND' || result.error === 'MEMBER_NOT_FOUND' || result.error === 'BUSINESS_NOT_FOUND' || result.error === 'DEVICE_NOT_FOUND') return 404;
  if (result.error === 'ALREADY_ENABLED' || result.error === 'CURRENT_DEVICE') return 409;
  if (result.error === 'STORAGE_FULL') return 413;
  if (result.error === 'KEY_NOT_FOUND' || result.error === 'ADDRESS_NOT_FOUND') return 404;
  return 400;
}

function appSnapshot(snapshot, user, role) {
  return {
    ok: true,
    company: snapshot.company,
    invoices: snapshot.invoices,
    purchases: snapshot.purchases,
    expenses: snapshot.expenses,
    creditNotes: snapshot.creditNotes,
    quotes: snapshot.quotes,
    customerTerms: snapshot.customerTerms,
    role,
    user: { id: user.userId, name: user.name },
  };
}

const LINKED_BLOCKED_ACTIONS = new Set(['members', 'invitations']);

const AGENT_READS = new Set(['snapshot', 'brief', 'ca-sync', 'approvals', 'subscription', 'assistant-allowance']);

function keepAgentToShortList(req) {
  const target = parseTarget(req.url);
  const parts = target ? target.pathname.split('/').filter(Boolean) : [];
  const action = parts[3];
  if (parts[1] === 'businesses' && parts.length >= 4) {
    if (req.method === 'GET' && parts.length === 4 && AGENT_READS.has(action)) return;
    if (action === 'drafts' && ((req.method === 'GET' && parts.length <= 5) || (req.method === 'POST' && parts.length === 4))) return;
    if (req.method === 'POST' && parts.length === 4 && action === 'query') return;
  }
  throw httpError(403, 'PERSON_NEEDED', { hint: 'An agent reads the books and saves drafts. A person does everything else.' });
}

function keepToLinkedBusiness(businessId, req) {
  const target = parseTarget(req.url);
  const parts = target ? target.pathname.split('/').filter(Boolean) : [];
  if (req.method === 'POST' && parts.length === 3 && parts[1] === 'me' && parts[2] === 'consent') return;
  if (parts[1] === 'businesses' && parts.length >= 4 && !LINKED_BLOCKED_ACTIONS.has(parts[3])) {
    if (String(parts[2]).toLowerCase() === String(businessId).toLowerCase()) return;
    throw httpError(404, 'BUSINESS_NOT_FOUND');
  }
  if (parts[1] === 'businesses' && parts.length >= 3 && String(parts[2]).toLowerCase() !== String(businessId).toLowerCase()) throw httpError(404, 'BUSINESS_NOT_FOUND');
  throw httpError(403, 'LINKED_SESSION_SCOPE', { hint: 'This session is for one linked business and cannot be used anywhere else.' });
}

export function trustedProxyHops(env = process.env) {
  const given = Number(env.MYCA_TRUSTED_PROXY_HOPS);
  if (Number.isInteger(given) && given >= 0) return given;
  return env.K_SERVICE ? 1 : 0;
}

function createAccessLog(db) {
  return async function recordAccess(businessId, context, method, action, role) {
    await db.query(
      'insert into access_log (business_id, user_id, device_id, request_id, method, action, role) values ($1, $2, $3, $4, $5, $6, $7)',
      [businessId, context.userId || null, context.deviceId || null, context.requestId || '', String(method || '').slice(0, 8), String(action || '').slice(0, 80), String(role || '').slice(0, 20)],
    );
  };
}

export function withRequestAddress(args, address) {
  const device = args.device && typeof args.device === 'object' ? args.device : {};
  const { ipAddress, ...rest } = device;
  const ip = String(address || '').replace(/^::ffff:/, '').slice(0, 45);
  return { ...args, device: ip ? { ...rest, ipAddress: ip } : rest };
}

const SERVER_DEVICE_FACTS = Object.freeze(['ipAddress', 'ipAddressTimestamp', 'port', 'multiFactor']);

export function withServerDeviceFacts(args, address) {
  const device = args?.device && typeof args.device === 'object' && !Array.isArray(args.device) ? args.device : {};
  const kept = Object.fromEntries(Object.entries(device).filter(([key]) => !SERVER_DEVICE_FACTS.includes(key)));
  return withRequestAddress({ ...(args || {}), device: kept }, address);
}

export function clientAddress(req, hops = trustedProxyHops()) {
  const socket = String(req.socket?.remoteAddress || '').slice(0, 64);
  if (!hops) return socket;
  const parts = String(req.headers['x-forwarded-for'] || '').split(',').map((part) => part.trim()).filter(Boolean);
  return String(parts[parts.length - hops] || '').slice(0, 64);
}

export function createApi({ billing: billingGiven = null, db, secret, booksKey = '', otpSender = null, googleClientIds = [], googleKeys, oidc = {}, oidcKeys = null, appleClientIds = [], appleKeys = null, documentVault = null, connectorKey = '', now = () => Date.now(), log = () => {}, version = 'dev', environment = 'local', healthTimeoutMs = 2000, playPush = {}, testSignIn = null, otpGlobalPerHour = OTP_MAX_GLOBAL_PER_HOUR, rateLimits: limitsGiven = LIMITS, adminUserIds = [], jobToken = '', inboundEmail = {}, whatsapp = {}, whatsappSender = null, bodyBudgetBytes = 0, gspFetch = null, ifscFetch = null, aaFetch = null, aaProvider = null, smokeFetch = null, growth: growthConfig = {}, rules: rulesGiven = null, link: linkConfig = {}, linkKeys = null }) {
  process.env.MYCA_HOSTED = '1';
  assertSecret(secret);
  const budget = createBodyBudget(Number.isSafeInteger(bodyBudgetBytes) && bodyBudgetBytes > 0 ? bodyBudgetBytes : defaultBodyBudgetBytes({ constrainedMemory: process.constrainedMemory(), ceiling: MAX_BUSINESS_BYTES }));
  const { readRaw, readJson, release: releaseBody } = createBodyReaders(budget);
  const providerMode = () => (mockModeEnabled() ? 'simulated' : serviceProviderEnvironment());
  const secondFactor = createSecondFactor({ db, secret, booksKey, now });
  const auth = createAuth({ db, secret, otpSender, now, secondFactor, testSignIn, otpGlobalPerHour, log });
  const devices = createDevices({ db, now });
  const businesses = createBusinesses({ db, now, booksKey });
  const vault = documentVault || createDocumentVault({ now, log });
  // The assistant's model calls are counted per business against an allowance paid for by that business's plan.
  // `billing` is created further down; the allowance is only read when a request arrives.
  const modelLedger = createModelLedger({ db, now });
  const modelBudget = { ledger: modelLedger, allowanceFor: async (businessId) => allowanceTokens(await billing.entitlement(businessId)) };
  requireModelScope(true);
  const runner = createBooksRunner({ db, now, vault, booksKey, modelBudget, log });
  async function assistantAllowance(businessId) {
    const allowance = allowanceTokens(await billing.entitlement(businessId));
    const used = await modelLedger.used(businessId);
    return { ok: true, allowance, used, left: Math.max(0, allowance - used), resetsAt: nextResetAt(now()) };
  }
  const connectors = createConnectorStore({ db, key: connectorKey });
  const withBooks = runner.withBooks;
  async function unsupportedForms(businessId, context, actor, taxYear) {
    try {
      const review = await runner.withReadOnlyBooks(businessId, context, (session) => session.query('us_return_review', { taxYear }, actor));
      const data = review && typeof review === 'object' ? (review.data && typeof review.data === 'object' ? review.data : review) : {};
      const list = Array.isArray(data.unsupported) ? data.unsupported : [];
      return list.filter((item) => typeof item === 'string' || item?.required !== false).map((item) => (typeof item === 'string' ? { form: item, reason: '' } : { form: String(item?.form || ''), reason: String(item?.reason || ''), code: String(item?.code || '') })).filter((item) => item.form);
    } catch (err) {
      log({ billing: 'supported_forms_check_failed', error: String(err?.message || err) });
      return [];
    }
  }

  // Confirming a US filing: the server names the business for the e-file partner's webhook
  // (whatever proposed it, app or chat), and the call runs at the service's provider setting.
  async function withServerFactors(userId, pending, address) {
    if (!pending || !ENGINE_ADDRESS_TOOLS.includes(pending.name)) return;
    pending.args = withServerDeviceFacts(pending.args, address);
    const factors = await secondFactor.factorsForHmrc(userId);
    if (factors.length) pending.args.device.multiFactor = factors;
  }

  async function asEngineProviderCall(session, userId, address, run) {
    const pending = session.state.pendingChatAction;
    await withServerFactors(userId, pending, address);
    return ENGINE_PROVIDER_TOOLS.includes(pending?.name) ? withProviderContext({ environment: serviceProviderEnvironment() }, run) : run();
  }

  async function asUsFiling(session, businessId, userId, run) {
    const pending = session.state.pendingChatAction;
    if (pending?.name === US_FILE_TOOL) pending.args = { ...(pending.args || {}), partnerScope: businessId, shareTins: await usConsents.valid(userId, PARTNER_TINS) };
    return withProviderContext({ environment: serviceProviderEnvironment() }, run);
  }

  async function secondStepMissing(userId, name) {
    const refusal = US_SECOND_STEP_TOOLS.includes(name) ? SECOND_STEP_FOR_FILING : GB_SECOND_STEP_TOOLS.includes(name) ? SECOND_STEP_FOR_HMRC : null;
    if (!refusal || !usSecondStepRequired()) return null;
    return (await secondFactor.status(userId)).enabled ? null : refusal;
  }

  async function unpaidFiling(businessId, session) {
    const pending = session.state.pendingChatAction;
    if (pending?.name !== US_FILE_TOOL || (!billing.usEnforced && billing.usFilingOpen?.() !== false)) return null;
    const paid = await billing.usFilingAllowed(businessId, pending.args?.taxYear);
    return paid.ok ? null : paid;
  }
  async function chatInBooks(session, { businessId, userId, actor, asker = actor, message, address = '', canPost = { ok: true } }) {
    if (!canPost.ok) return readOnlyChat(session, message, asker);
    if (await unpaidFiling(businessId, session)) await session.discard(actor);
    const unprotected = await secondStepMissing(userId, session.state.pendingChatAction?.name);
    if (unprotected && confirmationIntent(message) && confirmationIntent(message) !== 'cancel') {
      await session.discard(actor);
      return { reply: unprotected.hint, tools: [], error: unprotected.error };
    }
    await withServerFactors(userId, session.state.pendingChatAction, address);
    // A "yes" in chat can confirm a pending US filing, which must reach the partner the same way.
    const out = session.state.pendingChatAction?.name === US_FILE_TOOL && confirmationIntent(message) && confirmationIntent(message) !== 'cancel' ? await asUsFiling(session, businessId, userId, () => session.chat(message, asker)) : await session.chat(message, asker);
    const unpaid = await unpaidFiling(businessId, session);
    if (!unpaid) return out;
    await session.discard(actor);
    return { reply: unpaid.hint, tools: [], error: unpaid.error };
  }

  async function usShareConsentMissing(businessId, user, body = {}) {
    const found = await db.query('select kind from businesses where id = $1', [businessId]);
    if (found.rows[0]?.kind !== 'household' || body.relationship === 'spouse') return null;
    const phone = normalizePhone(body.phone);
    if (!phone) return null;
    if (body.consent && typeof body.consent === 'object') {
      const signed = await usConsents.signShare(user.userId, user.deviceId, { phone, recipientName: body.consent.recipientName, signedName: body.consent.signedName, validUntil: body.consent.validUntil, version: body.consent.version });
      if (!signed.ok) return signed;
      return null;
    }
    if (await usConsents.validShare(user.userId, phone)) return null;
    const form = usConsents.shareForm({ phone, recipientName: body.recipientName });
    return { ok: false, error: 'US_SHARE_CONSENT_REQUIRED', hint: 'Federal law needs your signed consent before your return is shown to anyone other than your spouse on a joint return.', consent: { document: form.document, version: form.version, kind: form.kind, title: form.title, text: renderConsent(form) } };
  }

  async function whatsAppChat(session, { businessId, userId, actor, message }) {
    const canPost = await billing.allows(businessId, 'post');
    return chatInBooks(session, { businessId, userId, actor, message, canPost });
  }
  const billing = billingGiven || createBilling({ db, now, log });
  const pendingProviderKey = (pending) => (pending && pending.token && (ENGINE_PROVIDER_TOOLS.includes(pending.name) || pending.name === US_FILE_TOOL) ? `confirm:${pending.token}` : '');
  const withProviderBooks = (businessId, context, run, options = {}) => runner.withProviderBooks(businessId, context, run, { log, autoKey: pendingProviderKey, ...options });
  const govt = createGovtActions({ connectors, withBooks: (...args) => runner.withBooks(...args), withProviderBooks, fetchFn: gspFetch });
  const gstPortal = createGstPortal({ db, connectors, withBooks: (...args) => runner.withBooks(...args), withProviderBooks, billing, key: connectorKey, fetchFn: gspFetch, now });
  const accountAggregator = createAccountAggregator({ db, fetchFn: aaFetch, now, provider: aaProvider });
  const ifscDirectory = createIfsc({ fetchFn: ifscFetch, now });
  const quicko = createQuicko({ db, connectors, withBooks: (...args) => runner.withBooks(...args), key: connectorKey, fetchFn: gspFetch, now });
  const publicOrigin = (req) => {
    const configured = String(process.env.MYCA_PUBLIC_URL || '').trim().replace(/\/+$/, '');
    if (configured) return configured;
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
    return `${/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? 'http' : 'https'}://${host}`;
  };
  const members = createMembers({ db, secret, now, notify: otpSender && typeof otpSender.sendText === 'function' ? (phone, text) => otpSender.sendText(phone, text) : null });
  const crashes = createCrashReports({ db, now });
  const growth = createGrowth({ db, now, siteUrl: growthConfig.siteUrl ?? process.env.MYCA_SITE_URL ?? '', reward: growthConfig.reward ?? process.env.MYCA_REFERRAL_REWARD ?? '' });
  const inbound = createInbound({ db, secret, now, withBooks, email: { domain: inboundEmail.domain }, storedBytes: (businessId) => businesses.storedBytes(businessId), limitBytes: MAX_BUSINESS_BYTES });
  const rateLimits = createRateLimits({ db, now, limits: limitsGiven });
  const whatsApp = createWhatsApp({ db, withBooks: withProviderBooks, billing, withSharedBooks: runner.withSharedBooks, syncOf, rateLimits, config: whatsapp, sender: whatsappSender, now, log, chat: (session, how) => whatsAppChat(session, how), consented: (userId) => consent.accepted(userId) });
  const consent = createConsent({ db, now, notices: noticesFor(hostedCountries()) });
  const link = createLink({ config: linkConfig, keys: linkKeys, googleKeys, googleClientIds, db, secret, now, businesses, runner, consent, secondFactor, take: (kind, who) => rateLimits.take(kind, who), providerMode, log });
  const usConsents = createUsConsents({ db, now, environment });
  const privacyRequests = createPrivacyRequests({ db, now });
  const recordAccess = createAccessLog(db);
  const rules = rulesGiven || createRules({ db, now, log });
  const isAdmin = (userId) => {
    const listed = typeof adminUserIds === 'function' ? adminUserIds() : adminUserIds;
    return Array.isArray(listed) && listed.some((id) => isUuid(id) && id.toLowerCase() === String(userId).toLowerCase());
  };

  async function throttle(kind, who) {
    const taken = await rateLimits.take(kind, who);
    if (!taken.ok) throw httpError(429, 'RATE_LIMITED', { retryAfterSeconds: taken.retryAfterSeconds, hint: 'Too many requests in a short time. Wait a little and try again.' });
  }
  const storeFront = createStoreFront({ db, withBooks, throttle, alertGate: (businessId) => rateLimits.take('storeOrderAlert', businessId), sender: whatsappSender, now, log });
  const jobs = createJobs({ db, secret, rateLimits, withBooks, readBooks: (...args) => runner.withReadOnlyBooks(...args), connectors, syncChannels, pullsEnabled: channelPullsEnabled, sender: whatsappSender, vault, billing, now, log });
  const google = createGoogleVerifier({ clientIds: googleClientIds, keys: googleKeys || createGoogleKeys({ now }), now });
  const openId = createOidcVerifier({ issuer: oidc.issuer || '', clientIds: oidc.clientIds || [], jwksUrl: oidc.jwksUrl || '', keys: oidcKeys, now });
  const apple = createAppleVerifier({ clientIds: appleClientIds, keys: appleKeys || createAppleKeys({ now }), now, db });
  if (!auth.phoneEnabled && !google.enabled && !openId.enabled && !apple.enabled) throw new Error('no sign-in method: configure an SMS sender, MYCA_GOOGLE_CLIENT_IDS, MYCA_APPLE_CLIENT_IDS or MYCA_OIDC_ISSUER with MYCA_OIDC_CLIENT_IDS');

  const pushAudience = String(playPush.audience || '').trim();
  const pushAccount = String(playPush.serviceAccount || '').trim().toLowerCase();
  const pushVerifier = pushAudience && pushAccount ? createGoogleVerifier({ clientIds: [pushAudience], keys: googleKeys || createGoogleKeys({ now }), now }) : null;

  async function playPushVerified(req) {
    if (!pushVerifier) return false;
    const given = bearer(req);
    if (!given) return false;
    const out = await pushVerifier.verify(given);
    return Boolean(out.ok && String(out.email || '').toLowerCase() === pushAccount);
  }

  function reviewer(user) {
    return Boolean(testSignIn && user && user.phone && testSignIn.isReviewer(user.phone));
  }

  async function databaseReachable() {
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(false), healthTimeoutMs); });
    const probe = db.query('select 1').then(() => true, () => false);
    try {
      return await Promise.race([probe, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function withConsent(signedIn) {
    return signedIn.ok && signedIn.user ? { ...signedIn, consent: await consent.status(signedIn.user.id) } : signedIn;
  }

  const userBudget = createMemoryLimiter({ ...USER_REQUESTS, now });

  async function signedIn(req) {
    const who = await auth.authenticate(bearer(req));
    if (!who.ok) throw httpError(401, 'UNAUTHENTICATED', { reason: SAFE_AUTH_REASONS.has(who.error) ? who.error : 'INVALID_TOKEN' });
    if (who.businessId) {
      keepToLinkedBusiness(who.businessId, req);
      LINKED_REQUESTS.add(req);
    }
    if (who.agent) keepAgentToShortList(req);
    const taken = userBudget.take(who.userId);
    if (!taken.ok) throw httpError(429, 'RATE_LIMITED', { retryAfterSeconds: taken.retryAfterSeconds, hint: 'Too many requests in a short time. Wait a little and try again.' });
    return who;
  }

  async function member(user, businessId) {
    const membership = await businesses.membership(user.userId, businessId);
    if (!membership) throw httpError(404, 'BUSINESS_NOT_FOUND');
    return cappedRole(membership.role, user.roleCap);
  }

  const heldFile = (given) => (given && typeof given.documentSha256 === 'string' ? [given.documentSha256] : []);

  async function proposeFor({ businessId, name, args, user, role, req, context, actor, draftId = '' }) {
    const run = (session, given) => (draftId ? session.draftPreview(draftId, given, actor) : session.propose(name, given, actor));
    if (isImport(name)) {
      if (IMPORT_CONTENT_ARG[name] in args || typeof args.documentSha256 !== 'string') throw httpError(400, 'IMPORT_NEEDS_UPLOAD');
      return withBooks(businessId, context, (session) => run(session, args), { hashes: [args.documentSha256] });
    }
    const unprotected = await secondStepMissing(user.userId, name);
    if (unprotected) return unprotected;
    if (name === US_FILE_TOOL) {
      const paid = await billing.usFilingAllowed(businessId, args.taxYear);
      if (!paid.ok) return paid;
    }
    if (!PROPOSABLE.has(name)) throw httpError(400, 'NOT_PROPOSABLE', { tool: name });
    if (role === 'staff' && ownerOrCaOnly(name, args)) throw httpError(403, 'OWNER_OR_CA_ONLY', { tool: name, hint: 'The owner or the accountant changes this setting.' });
    const proposed = ENGINE_ADDRESS_TOOLS.includes(name) ? withServerDeviceFacts(args, clientAddress(req)) : name === 'sign_us_return' ? withRequestAddress(args, clientAddress(req)) : name === US_FILE_TOOL ? { ...args, partnerScope: businessId, shareTins: await usConsents.valid(user.userId, PARTNER_TINS) } : args;
    return withBooks(businessId, context, (session) => run(session, proposed), { hashes: heldFile(proposed) });
  }

  async function draftsRoute({ method, parts, url, req, businessId, user, role, context, actor }) {
    const draftId = parts[4] || '';
    const sub = parts[5] || '';
    if (parts.length === 4 && method === 'GET') {
      const asked = { state: url.searchParams.get('state') || 'open', cursor: url.searchParams.get('cursor') || '', limit: url.searchParams.get('limit') || 50 };
      const out = await runner.withReadOnlyBooks(businessId, context, (session) => session.draftList(asked, actor));
      if (!out.ok) throw httpError(400, out.error, out);
      return out;
    }
    const posting = await billing.allows(businessId, 'post');
    if (!posting.ok) return posting;
    if (parts.length === 4 && method === 'POST') {
      const body = await readJson(req);
      const name = String(body.name || '');
      const args = body.args && typeof body.args === 'object' && !Array.isArray(body.args) ? body.args : {};
      if (!PROPOSABLE.has(name) && !isImport(name)) throw httpError(400, 'NOT_PROPOSABLE', { tool: name });
      if (role === 'staff' && ownerOrCaOnly(name, args)) throw httpError(403, 'OWNER_OR_CA_ONLY', { tool: name, hint: 'The owner or the accountant changes this setting.' });
      if (isImport(name) && (IMPORT_CONTENT_ARG[name] in args || typeof args.documentSha256 !== 'string')) throw httpError(400, 'IMPORT_NEEDS_UPLOAD');
      const out = await withBooks(businessId, context, (session) => session.draftCreate({ name, args, sources: body.sources, note: body.note, key: body.key }, actor), { hashes: heldFile(args) });
      if (!out.ok) throw httpError(out.error === 'DRAFTS_FULL' ? 409 : out.error === 'PAY_DRAFT_NOT_FOR_YOU' ? 403 : 400, out.error, out);
      return out.existing ? { ok: true, draft: out.draft, existing: true } : { ok: true, draft: out.draft };
    }
    if (parts.length === 6 && sub === 'preview' && method === 'POST') {
      const found = await runner.withReadOnlyBooks(businessId, context, (session) => session.draftGet(draftId, actor));
      if (!found.ok) throw httpError(404, found.error);
      if (found.draft.state !== 'open') throw httpError(409, 'DRAFT_NOT_OPEN', { state: found.draft.state });
      const stored = await runner.withReadOnlyBooks(businessId, context, (session) => session.draftArgs(draftId, actor));
      const out = await proposeFor({ businessId, name: found.draft.name, args: stored.args, user, role, req, context, actor, draftId });
      if (out && out.error === 'DRAFT_NOT_OPEN') throw httpError(409, 'DRAFT_NOT_OPEN', out);
      if (out && out.error === 'DRAFT_NOT_FOUND') throw httpError(404, 'DRAFT_NOT_FOUND');
      return out;
    }
    if (parts.length === 5 && method === 'DELETE') {
      const body = await readJson(req).catch(() => ({}));
      const found = await runner.withReadOnlyBooks(businessId, context, (session) => session.draftGet(draftId, actor));
      if (!found.ok) throw httpError(404, found.error);
      if (role === 'staff' && found.draft.preparedByUserId !== user.userId) throw httpError(403, 'NOT_YOUR_DRAFT', { hint: 'Staff drop their own drafts. The owner or the accountant drops others.' });
      const out = await withBooks(businessId, context, (session) => session.draftDrop(draftId, body && body.reason, actor));
      if (!out.ok) throw httpError(out.error === 'DRAFT_NOT_FOUND' ? 404 : out.error === 'REASON_REQUIRED' ? 400 : 409, out.error, out);
      return out;
    }
    throw httpError(404, 'NOT_FOUND');
  }

  async function route(req, requestId, url) {
    if (!url) throw httpError(404, 'NOT_FOUND');
    const parts = url.pathname.split('/').filter(Boolean);
    const method = req.method;
    if (parts[0] === 's' && parts.length === 2 && method === 'GET') {
      const shown = await storeFront.page(parts[1], clientAddress(req));
      return rawBody({ __html: shown.html, __status: shown.status, __csp: STORE_PAGE_CSP });
    }
    if (parts[0] !== 'v1') throw httpError(404, 'NOT_FOUND');
    if (parts[1] === 'store' && parts.length === 3 && method === 'GET') return storeFront.view(parts[2], clientAddress(req));
    if (parts[1] === 'store' && parts.length === 4 && parts[3] === 'orders' && method === 'POST') {
      if (!/^application\/json(;|$)/i.test(String(req.headers['content-type'] || '').trim())) throw httpError(415, 'JSON_REQUIRED');
      const body = await readJson(req, MAX_STORE_ORDER_BYTES);
      return storeFront.order(parts[2], body, clientAddress(req), requestId);
    }
    if (parts[1] === 'store') throw httpError(404, 'NOT_FOUND');

    if (parts[1] === 'health' && parts[2] === 'live' && parts.length === 3 && method === 'GET') return { ok: true, environment, providerMode: providerMode(), version };
    if (parts[1] === 'countries' && parts.length === 2 && method === 'GET') return publicCountries();
    if (parts[1] === 'link') {
      if (!link) throw httpError(404, 'NOT_FOUND');
      return link.handle({ method, parts, authorization: req.headers.authorization, readBody: () => readJson(req, SMALL_BODY_BYTES), requestId });
    }
    if (parts[1] === 'health' && parts.length === 2 && method === 'GET') {
      const database = await databaseReachable();
      if (!database) throw httpError(503, 'DATABASE_UNAVAILABLE', { environment, providerMode: providerMode(), database: 'unreachable' });
      return { ok: true, environment, providerMode: providerMode(), database: 'ok', version };
    }
    if (parts[1] === 'privacy-notice' && parts.length === 2 && method === 'GET') return { ok: true, notice: { ...noticeFor(url.searchParams.get('region'), url.searchParams.get('lang')), links: legalLinks(growthConfig.siteUrl ?? process.env.MYCA_SITE_URL ?? '') } };
    if (parts[1] === 'plans' && parts.length === 2 && method === 'GET') return billing.plans({ country: url.searchParams.get('country') || '' });
    if (parts[1] === 'billing' && parts[2] === 'play' && parts[3] === 'notify' && parts.length === 4 && method === 'POST') {
      if (url.searchParams.has('token')) throw httpError(401, 'TOKEN_IN_QUERY', { hint: `Send the token in the ${PLAY_NOTIFY_HEADER} header, or use Pub/Sub push authentication.` });
      const raw = await readRaw(req, MAX_BODY_BYTES);
      const pushVerified = await playPushVerified(req);
      const received = await billing.notify(raw, String(req.headers[PLAY_NOTIFY_HEADER] || ''), { pushVerified });
      if (!received.ok) throw httpError(received.statusCode, received.error);
      return received;
    }
    if (parts[1] === 'billing' && parts[2] === 'stripe' && parts[3] === 'webhook' && parts.length === 4 && method === 'POST') {
      const raw = await readRaw(req, MAX_BODY_BYTES);
      const received = await billing.stripeWebhook(raw, String(req.headers[STRIPE_SIGNATURE_HEADER] || ''));
      if (!received.ok) throw httpError(received.statusCode, received.error);
      return received;
    }
    if (parts[1] === 'us' && parts[2] === 'filer' && parts[3] === 'webhook' && parts.length === 4 && method === 'POST') {
      const raw = await readRaw(req, MAX_BODY_BYTES);
      if (!partnerSignatureValid(raw, req.headers[PARTNER_SIGNATURE_HEADER])) throw httpError(401, 'FILER_SIGNATURE_INVALID');
      let body;
      try {
        body = JSON.parse(raw.toString('utf8'));
      } catch {
        throw httpError(400, 'FILER_EVENT_UNREADABLE');
      }
      const event = normalizePartnerEvent(body);
      const target = parseExternalId(event.externalId);
      if (!target?.scope || !isUuid(target.scope)) return { ok: true, ignored: 'FILER_EVENT_UNKNOWN_RETURN' };
      const out = await withBooks(target.scope, { userId: null, deviceId: null, requestId }, async (session) => {
        const applied = applyPartnerEvent(session.state, event);
        if (applied.changed) session.persist();
        return applied;
      }).catch((err) => (err?.statusCode === 404 || err?.status === 404 ? { ok: false, error: 'FILER_EVENT_UNKNOWN_RETURN' } : Promise.reject(err)));
      return out.ok ? { ok: true, status: out.status, changed: Boolean(out.changed) } : { ok: true, ignored: out.error };
    }
    if (parts[1] === 'us' && parts[2] === 'supported-forms' && parts.length === 3 && method === 'GET') return { ok: true, taxYears: US_RETURN_YEARS.map(Number), ...US_SUPPORTED_FORMS };
    if (parts[1] === 'auth' && parts[2] === 'methods' && parts.length === 3 && method === 'GET') {
      return { ok: true, phone: auth.phoneEnabled, google: google.enabled, apple: apple.enabled, oidc: openId.enabled, ...(openId.enabled ? { oidcIssuer: openId.issuer } : {}) };
    }

    if (parts[1] === 'oauth' && parts[2] === 'gusto' && parts[3] === 'callback' && parts.length === 4 && method === 'GET') {
      const code = url.searchParams.get('code') || '';
      const givenState = url.searchParams.get('state') || '';
      const businessId = givenState.split('.')[0] || '';
      const page = gustoPage;
      if (!isUuid(businessId)) return page(false, 'The link did not carry a business.');
      const config = await connectors.load(businessId, 'gusto');
      if (!config) return page(false, 'No Gusto application is saved for this business.');
      if (!config.oauthState || givenState !== config.oauthState) return page(false, 'OAUTH_STATE_MISMATCH: Start the connection again from the keys page; the link had expired or was not ours.');
      const out = await withBooks(businessId, { userId: null, deviceId: null, requestId }, async (session, q) => {
        const result = await gustoCallback(session.state, { code, state: givenState }, { userId: 'owner', role: 'owner' }, { config, save: (patch) => connectors.patch(businessId, 'gusto', patch, q) });
        session.persist();
        return result;
      });
      return page(out.ok, out.ok ? 'MyCA keeps the tokens sealed for this business.' : `${String(out.error || '')}${out.hint ? `: ${out.hint}` : ''}`);
    }

    if (parts[1] === 'auth' && method === 'POST') {
      if (parts[2] !== 'otp' && parts[2] !== 'logout' && parts[2] !== 'refresh') await throttle('signIn', clientAddress(req));
      const body = await readJson(req);
      if (parts[2] === 'otp') return auth.requestOtp(body.phone, clientAddress(req));
      if (parts[2] === 'verify') return withConsent(await auth.verifyOtp(body));
      if (parts[2] === 'google') {
        const identity = await google.verify(body.idToken);
        if (!identity.ok) return identity;
        return withConsent(await auth.signInWithGoogle(identity, body.deviceLabel));
      }
      if (parts[2] === 'apple') {
        const identity = await apple.verify(body.idToken, { rawNonce: body.rawNonce, fullName: body.fullName });
        if (!identity.ok) return identity;
        return withConsent(await auth.signInWithApple(identity, body.deviceLabel));
      }
      if (parts[2] === 'oidc') {
        const identity = await openId.verify(body.idToken);
        if (!identity.ok) return identity;
        return withConsent(await auth.signInWithOidc(identity, body.deviceLabel));
      }
      if (parts[2] === 'refresh') return auth.refresh(body.refreshToken);
      if (parts[2] === 'second-step') return withConsent(await secondFactor.complete(body));
      if (parts[2] === 'logout') return auth.logout((await signedIn(req)).deviceId);
      throw httpError(404, 'NOT_FOUND');
    }

    if (parts[1] === 'whatsapp' && parts[2] === 'webhook' && parts.length === 3) {
      if (method === 'GET') {
        const verified = whatsApp.verify(url.searchParams);
        if (!verified.ok) throw httpError(verified.statusCode, verified.error);
        return rawBody({ __text: verified.text });
      }
      if (method === 'POST') {
        const raw = await readRaw(req, MAX_BODY_BYTES);
        const received = await whatsApp.receive(requestId, raw, req.headers['x-hub-signature-256']);
        if (!received.ok) throw httpError(received.statusCode, received.error);
        return received;
      }
      throw httpError(405, 'METHOD_NOT_ALLOWED');
    }

    if (parts[1] === 'whatsapp' && parts[2] === 'waha' && parts.length === 3) {
      if (method !== 'POST') throw httpError(405, 'METHOD_NOT_ALLOWED');
      const raw = await readRaw(req, MAX_BODY_BYTES);
      const received = await whatsApp.receiveWaha(requestId, raw, req.headers);
      if (!received.ok) throw httpError(received.statusCode, received.error);
      return received;
    }

    if (parts[1] === 'inbound' && parts[2] === 'email' && parts.length === 3 && method === 'POST') {
      if (!relayTokenMatches(String(inboundEmail.relayToken || ''), req.headers[INBOUND_RELAY_HEADER])) throw httpError(401, 'INVALID_RELAY_TOKEN');
      return inbound.mail(requestId, await readJson(req, MAX_UPLOAD_BYTES * 2), indiaDate(now()));
    }

    if (parts[1] === 'inbound' && parts.length === 3 && method === 'POST') {
      const key = await inbound.authenticate(req.headers[INBOUND_HEADER]);
      if (!key) throw httpError(401, 'INVALID_KEY');
      if (parts[2] === 'sales') return inbound.sale(key, requestId, await readJson(req));
      if (parts[2] === 'documents') return inbound.document(key, requestId, await readJson(req, MAX_UPLOAD_BYTES), indiaDate(now()));
      throw httpError(404, 'NOT_FOUND');
    }

    if (parts[1] === 'jobs' && parts[2] === 'weekly' && parts.length === 3 && method === 'POST') {
      if (!jobTokenMatches(jobToken, req.headers[JOB_HEADER])) throw httpError(404, 'NOT_FOUND');
      return jobs.weekly(requestId);
    }
    if (parts[1] === 'jobs' && parts[2] === 'gst-sessions' && parts.length === 3 && method === 'POST') {
      if (!jobTokenMatches(jobToken, req.headers[JOB_HEADER])) throw httpError(404, 'NOT_FOUND');
      const summary = await gstPortal.refreshDue();
      log({ requestId, job: 'gst-sessions', ...summary });
      return { ok: true, job: 'gst-sessions', summary };
    }
    if (parts[1] === 'jobs' && parts[2] === 'sandbox-smoke' && parts.length === 3 && method === 'POST') {
      if (!jobTokenMatches(jobToken, req.headers[JOB_HEADER])) throw httpError(404, 'NOT_FOUND');
      if (providerMode() !== 'test') return { ok: true, job: 'sandbox-smoke', skipped: `The service runs in ${providerMode()} mode; the smoke test runs only against sandboxes, in test mode.` };
      const smoke = await runSmoke(serverSmokeEnv(process.env), smokeFetch ? { fetchFn: smokeFetch } : {});
      const summary = smoke.refused ? { refused: smoke.refused } : Object.fromEntries(smoke.results.map((r) => [r.id, `${r.status}: ${r.detail}`]));
      log({ requestId, job: 'sandbox-smoke', ok: smoke.ok && !smoke.refused, ...summary });
      return { ok: true, job: 'sandbox-smoke', passed: smoke.ok && !smoke.refused, refused: smoke.refused || undefined, results: smoke.results };
    }
    if (parts[1] === 'jobs' && parts[2] === 'daily' && parts.length === 3 && method === 'POST') {
      if (!jobTokenMatches(jobToken, req.headers[JOB_HEADER])) throw httpError(404, 'NOT_FOUND');
      const daily = await jobs.daily(requestId);
      if (daily.partial) throw httpError(503, 'DAILY_PARTIAL', { remaining: daily.remaining, ran: daily.ran, skipped: daily.skipped });
      return daily;
    }

    const user = await signedIn(req);

    if (!consentExempt(method, parts) && !(await consent.accepted(user.userId))) {
      throw httpError(403, 'CONSENT_REQUIRED', { document: consent.primary.document, version: consent.primary.version });
    }

    if (parts[1] === 'me' && parts[2] === 'consent' && parts.length === 3 && method === 'POST') {
      return consent.accept(user.userId, user.deviceId, await readJson(req));
    }

    if (parts[1] === 'me' && parts[2] === 'us-consents') {
      if (parts.length === 3 && method === 'GET') return usConsents.list(user.userId);
      if (parts.length === 4 && parts[3] === 'share' && method === 'GET') {
        const phone = normalizePhone(url.searchParams.get('phone') || '');
        if (!phone) return { ok: false, error: 'INVALID_PHONE' };
        const form = usConsents.shareForm({ phone, recipientName: url.searchParams.get('name') || '' });
        return { ok: true, consent: { document: form.document, version: form.version, kind: form.kind, title: form.title, preparer: US_PREPARER_NAME, text: renderConsent(form), final: true, signed: await usConsents.validShare(user.userId, phone) } };
      }
      if (parts.length === 3 && method === 'POST') return usConsents.sign(user.userId, user.deviceId, await readJson(req));
      if (parts.length === 4 && method === 'DELETE') return usConsents.revoke(user.userId, decodedSegment(parts[3]));
      throw httpError(404, 'NOT_FOUND');
    }

    if (parts[1] === 'me' && parts[2] === 'privacy-requests' && parts.length === 3) {
      if (method === 'GET') return privacyRequests.mine(user.userId);
      if (method === 'POST') {
        await throttle('privacyRequest', user.userId);
        return privacyRequests.create(user.userId, await readJson(req));
      }
      throw httpError(404, 'NOT_FOUND');
    }

    if (parts[1] === 'admin' && parts[2] === 'rules') {
      if (!isAdmin(user.userId)) throw httpError(404, 'NOT_FOUND');
      if (parts.length === 3 && method === 'GET') {
        log({ requestId, admin: 'rules-list', userId: user.userId });
        return rules.list();
      }
      if (parts.length === 3 && method === 'POST') return rules.add(user.userId, await readJson(req));
      if (parts.length === 4 && method === 'DELETE') return rules.revoke(user.userId, parts[3], await readJson(req));
      throw httpError(404, 'NOT_FOUND');
    }

    if (parts[1] === 'admin' && parts[2] === 'privacy-requests') {
      if (!isAdmin(user.userId)) throw httpError(404, 'NOT_FOUND');
      if (parts.length === 3 && method === 'GET') {
        log({ requestId, admin: 'privacy-requests', userId: user.userId });
        return privacyRequests.queue({ openOnly: url.searchParams.get('all') !== '1' });
      }
      if (parts.length === 4 && method === 'POST') {
        log({ requestId, admin: 'privacy-request-answer', userId: user.userId, reference: parts[3] });
        return privacyRequests.answer(parts[3], await readJson(req));
      }
      throw httpError(404, 'NOT_FOUND');
    }

    if (parts[1] === 'me' && parts[2] === 'second-step') {
      if (parts.length === 3 && method === 'GET') return secondFactor.status(user.userId);
      if (parts.length === 4 && method === 'POST') {
        if (parts[3] === 'begin') return secondFactor.begin(user.userId);
        const body = await readJson(req);
        if (parts[3] === 'confirm') return secondFactor.confirm(user.userId, body.code);
        if (parts[3] === 'disable') return secondFactor.disable(user.userId, body.code);
        if (parts[3] === 'recovery-codes') return secondFactor.regenerateRecoveryCodes(user.userId, body.code);
      }
      throw httpError(404, 'NOT_FOUND');
    }

    if (parts[1] === 'me' && parts[2] === 'devices') {
      if (parts.length === 3 && method === 'GET') return devices.list(user.userId, user.deviceId);
      if (parts.length === 4 && parts[3] === 'sign-out-others' && method === 'POST') return devices.revokeOthers(user.userId, user.deviceId);
      if (parts.length === 5 && parts[4] === 'sign-out' && method === 'POST') {
        if (!isUuid(parts[3])) throw httpError(404, 'DEVICE_NOT_FOUND');
        return devices.revoke(user.userId, parts[3], user.deviceId);
      }
      throw httpError(404, 'NOT_FOUND');
    }

    if (parts[1] === 'crash-reports' && parts.length === 2 && method === 'POST') {
      await throttle('crash', user.userId);
      return crashes.record(await readJson(req, MAX_CRASH_BYTES));
    }

    if (parts[1] === 'funnel' && parts.length === 2 && method === 'POST') {
      await throttle('funnel', user.userId);
      return growth.record(user.userId, await readJson(req));
    }

    if (parts[1] === 'me' && parts[2] === 'referral') {
      if (parts.length === 3 && method === 'GET') return growth.referral(user.userId);
      if (parts.length === 4 && parts[3] === 'claim' && method === 'POST') {
        await throttle('referralClaim', user.userId);
        return growth.claim(user.userId, await readJson(req));
      }
      throw httpError(404, 'NOT_FOUND');
    }

    if (parts[1] === 'admin' && parts[2] === 'funnel' && parts.length === 3 && method === 'GET') {
      if (!isAdmin(user.userId)) throw httpError(404, 'NOT_FOUND');
      const days = Math.max(1, Math.min(365, Number(url.searchParams.get('days')) || 30));
      log({ requestId, admin: 'funnel', userId: user.userId, days });
      return { days, ...(await growth.digest({ sinceMs: now() - days * 24 * 60 * 60 * 1000, edition: url.searchParams.get('edition') || 'india' })) };
    }

    if (parts[1] === 'admin' && parts[2] === 'crashes' && parts.length === 3 && method === 'GET') {
      if (!isAdmin(user.userId)) throw httpError(404, 'NOT_FOUND');
      const days = Math.max(1, Math.min(90, Number(url.searchParams.get('days')) || 1));
      log({ requestId, admin: 'crash-digest', userId: user.userId, days });
      return { ok: true, days, versions: await crashes.digest(now() - days * 24 * 60 * 60 * 1000) };
    }

    if (parts[1] === 'reference' && parts[2] === 'states' && method === 'GET') {
      return { ok: true, states: businessStates(new Date(now()).toISOString().slice(0, 10)) };
    }

    if (parts[1] === 'me' && parts.length === 2) {
      if (method === 'GET') {
        return {
          ok: true,
          user: { id: user.userId, name: user.name },
          consent: await consent.status(user.userId),
          businesses: await businesses.listFor(user.userId),
          invitations: await members.pendingFor(user.phone),
        };
      }
      if (method === 'PATCH') return auth.setName(user.userId, (await readJson(req)).name);
      if (method === 'DELETE') return auth.deleteAccount(user.userId);
    }

    if (parts[1] === 'invitations' && parts.length === 4 && method === 'POST' && (parts[3] === 'accept' || parts[3] === 'decline')) {
      if (parts[3] === 'accept' && reviewer(user)) throw httpError(403, 'REVIEWER_DEMO_ONLY');
      const context = { userId: user.userId, deviceId: user.deviceId, requestId };
      return members.respond(user, context, parts[2], parts[3] === 'accept');
    }

    if (parts[1] === 'businesses' && parts.length === 3 && method === 'DELETE') {
      const businessId = parts[2];
      if (!isUuid(businessId)) throw httpError(404, 'BUSINESS_NOT_FOUND');
      const role = await member(user, businessId);
      if (role !== 'owner') throw httpError(403, 'OWNER_ONLY');
      return businesses.requestDeletion(businessId, { userId: user.userId, deviceId: user.deviceId, requestId });
    }

    if (parts[1] === 'businesses' && parts.length === 5 && parts[3] === 'members' && method === 'PATCH') {
      const businessId = parts[2];
      if (!isUuid(businessId)) throw httpError(404, 'BUSINESS_NOT_FOUND');
      const role = await member(user, businessId);
      const context = { userId: user.userId, deviceId: user.deviceId, requestId };
      return members.changeRole(businessId, context, role, parts[4], String((await readJson(req)).role || ''));
    }

    if (parts[1] === 'businesses' && parts.length === 5 && parts[3] !== 'drafts' && method === 'DELETE') {
      const businessId = parts[2];
      if (!isUuid(businessId)) throw httpError(404, 'BUSINESS_NOT_FOUND');
      const role = await member(user, businessId);
      const context = { userId: user.userId, deviceId: user.deviceId, requestId };
      await recordAccess(businessId, context, method, `${parts[3]}/${parts[4]}`, role);
      if (parts[3] === 'members') return members.remove(businessId, context, role, parts[4]);
      if (parts[3] === 'inbound') {
        if (role !== 'owner') throw httpError(403, 'OWNER_ONLY');
        return inbound.disable(businessId, context, parts[4]);
      }
      if (parts[3] === 'invitations') {
        if (role !== 'owner') throw httpError(403, 'OWNER_ONLY');
        return members.revoke(businessId, context, parts[4]);
      }
      throw httpError(404, 'NOT_FOUND');
    }

    if (parts[1] === 'businesses' && parts.length === 2) {
      if (method === 'GET') return { ok: true, businesses: await businesses.listFor(user.userId) };
      if (method === 'POST') {
        const body = await readJson(req);
        const demo = body.demo === true || reviewer(user);
        const created = await businesses.create(user.userId, body, { demo, unlimited: reviewer(user) });
        if (created.error === 'BUSINESS_LIMIT') throw httpError(403, 'BUSINESS_LIMIT', { max: created.max, hint: `You already own ${created.max} businesses, which is the most one account can have. Delete one you no longer use, or ask support if you need more.` });
        if (!created.ok || !demo) return created;
        const context = { userId: user.userId, deviceId: user.deviceId, requestId };
        const seeded = await withBooks(created.business.id, context, (session) => seedDemo(session, indiaDate(now()), { actor: { userId: user.userId, role: 'admin', name: user.name || user.userId } }));
        if (!seeded.ok) log({ requestId, demo: 'seed failed', step: seeded.step, cause: seeded.cause });
        return { ...created, seeded: seeded.ok ? seeded.steps : 0 };
      }
    }

    if (parts[1] === 'businesses' && (parts.length === 4 || (parts[3] === 'drafts' && parts.length <= 6) || (parts[3] === 'documents' && parts.length === 5))) {
      const businessId = parts[2];
      if (!isUuid(businessId)) throw httpError(404, 'BUSINESS_NOT_FOUND');
      const membership = await businesses.membership(user.userId, businessId);
      if (!membership) throw httpError(404, 'BUSINESS_NOT_FOUND');
      const role = cappedRole(membership.role, user.roleCap);
      const context = { userId: user.userId, deviceId: user.deviceId, requestId };
      const actor = { actor: { userId: user.userId, role: engineRole(role), name: user.name || user.userId, kind: user.agent ? 'agent' : 'person' } };
      const action = parts[3];
      if (membership.demo && method === 'POST' && DEMO_BLOCKED_ACTIONS.has(action)) {
        throw httpError(403, 'DEMO_BUSINESS', { hint: 'This is a demo business with fictional data, so it cannot reach the GST portal, the IRP, connected services, billing or other people. Create your own business to do that.' });
      }
      await recordAccess(businessId, context, method, action, role);
      if (method === 'GET' && action === 'access') {
        if (role !== 'owner') throw httpError(403, 'OWNER_ONLY');
        const days = Math.max(1, Math.min(365, Number(url.searchParams.get('days')) || 30));
        const rows = await db.query(
          `select a.at, a.method, a.action, a.role, a.request_id as "requestId", u.name as "userName", a.user_id as "userId"
             from access_log a left join users u on u.id = a.user_id
            where a.business_id = $1 and a.at > $2 order by a.at desc limit 500`,
          [businessId, new Date(now() - days * 24 * 60 * 60 * 1000)],
        );
        return { ok: true, days, access: rows.rows, note: 'Every request to these books by a signed-in member in the period. Reads of the database by the operator are logged separately by the database (pgaudit) and are not shown here.' };
      }
      const sync = await syncOf((text, params) => db.query(text, params), businessId);
      const sharedView = role === 'accountant' && sync && sync.mode !== 'live';

      if (action === 'documents') {
        if (method !== 'GET' || parts.length !== 5) throw httpError(404, 'NOT_FOUND');
        if (user.agent) throw httpError(403, 'PERSON_NEEDED', { hint: 'A person opens a stored paper.' });
        const sha = String(parts[4] || '').toLowerCase();
        if (!/^[0-9a-f]{64}$/.test(sha)) throw httpError(400, 'INVALID_SHA256');
        const found = await vault.read((text, params) => db.query(text, params), businessId, [sha]);
        if (!found.length) throw httpError(404, 'DOCUMENT_NOT_FOUND');
        const paper = sniffPaper(found[0].content);
        const bytes = paper.bytes;
        return rawBody({ __bytes: bytes, __mime: paper.ok ? paper.mime : 'application/octet-stream', __name: `${sha.slice(0, 16)}.${paper.ok ? paper.ext : 'bin'}` });
      }
      if (action === 'drafts') {
        if (sharedView) throw httpError(403, 'SHARED_VIEW_READ_ONLY', { sharedAsOf: sync.asOf });
        return draftsRoute({ method, parts, url, req, businessId, user, role, context, actor });
      }
      if (parts.length !== 4) throw httpError(404, 'NOT_FOUND');

      if (method === 'GET' && action === 'snapshot') {
        if (sharedView) {
          return runner.withSharedBooks(businessId, context, async (session, { asOf }) => ({ ...appSnapshot(session.snapshot(), user, role), sharedAsOf: asOf }));
        }
        return runner.withReadOnlyBooks(businessId, context, async (session) => appSnapshot(session.snapshot(), user, role));
      }
      if (method === 'GET' && action === 'brief') {
        const found = await db.query('select weekly_brief as weekly from memberships where business_id = $1 and user_id = $2', [businessId, user.userId]);
        return { ok: true, weekly: Boolean(found.rows[0]?.weekly), channel: 'whatsapp', when: 'Monday 07:00 IST' };
      }
      if (method === 'GET' && action === 'ca-sync') {
        return { ok: true, mode: sync.mode, sharedAsOf: sync.mode === 'live' ? null : sync.asOf, modes: CA_SYNC_MODES };
      }
      if (method === 'GET' && action === 'inbound') {
        if (role !== 'owner') throw httpError(403, 'OWNER_ONLY');
        return inbound.list(businessId);
      }
      if (method === 'GET' && action === 'connectors') {
        if (role !== 'owner') throw httpError(403, 'OWNER_ONLY');
        return { ...(await connectors.list(businessId)), pulls: channelPullsEnabled() };
      }
      if (method === 'GET' && action === 'export') {
        if (role !== 'owner') throw httpError(403, 'OWNER_ONLY');
        const business = (await businesses.listFor(user.userId)).find((b) => b.id === businessId) || { id: businessId };
        const people = await businesses.members(businessId);
        const auditRows = await db.query('select id, user_id as "userId", request_id as "requestId", action, before_hash as "beforeHash", after_hash as "afterHash", metadata, at from audit_log where business_id = $1 order by id', [businessId]);
        const inboundKeys = await inbound.list(businessId);
        const out = await runner.withReadOnlyBooks(businessId, context, async (session) => session.backup());
        const stored = await vault.all((text, params) => db.query(text, params), businessId);
        const documents = Object.fromEntries(stored.map((row) => [row.sha256, row.content]));
        await db.query(
          `insert into audit_log (business_id, user_id, device_id, request_id, action, metadata) values ($1, $2, $3, $4, 'business.exported', $5::jsonb)`,
          [businessId, user.userId, user.deviceId, requestId, JSON.stringify({ documents: stored.length, auditRows: auditRows.rowCount })],
        );
        return {
          ok: true,
          exportedAt: out.exportedAt,
          business: { id: business.id, name: business.name || '', gstin: business.gstin || '' },
          members: people,
          connections: inboundKeys.keys || [],
          books: out.state,
          documents,
          audit: auditRows.rows,
          note: 'This is everything MyCA holds about this business: the books as one document, every uploaded file keyed by its sha256, who is a member, the connected systems, and the audit trail. Restore it on the Windows app or keep it.',
        };
      }
      if (method === 'GET' && action === 'members') {
        return {
          ok: true,
          members: await businesses.members(businessId),
          invitations: role === 'owner' ? await members.openFor(businessId) : [],
        };
      }
      if (method === 'GET' && action === 'approvals') {
        if (sharedView) throw httpError(403, 'SHARED_VIEW_READ_ONLY', { sharedAsOf: sync.asOf });
        return govt.approvals(businessId, context, actor, 'GET');
      }
      if (method === 'GET' && (action === 'gst-portal' || action === 'gst-filings')) {
        if (role === 'staff') throw httpError(403, 'NOT_FOR_STAFF');
        if (sharedView) throw httpError(403, 'SHARED_VIEW_READ_ONLY', { sharedAsOf: sync.asOf });
        return action === 'gst-portal' ? gstPortal.status(businessId) : gstPortal.filings(businessId, context);
      }
      if (method === 'GET' && action === 'bank-feed') {
        if (role === 'staff') throw httpError(403, 'NOT_FOR_STAFF');
        return accountAggregator.status(businessId);
      }
      if (method === 'GET' && action === 'ifsc') {
        await throttle('ifsc', user.userId);
        return ifscDirectory.lookup(url.searchParams.get('code'));
      }
      if (method === 'GET' && action === 'quicko') {
        if (role === 'staff') throw httpError(403, 'NOT_FOR_STAFF');
        return quicko.status(businessId);
      }
      if (method === 'GET' && action === 'subscription') return billing.entitlement(businessId);
      if (method === 'GET' && action === 'assistant-allowance') return assistantAllowance(businessId);
      if (method === 'GET' && action === 'us-return-purchase') return billing.usReturn(businessId, url.searchParams.get('taxYear'));
      if (method === 'GET' && action === 'us-plus') return billing.usPlus(businessId);
      if (method !== 'POST') throw httpError(404, 'NOT_FOUND');

      const ownerRule = OWNER_ONLY_POSTS.get(action);
      if (ownerRule && role !== 'owner') {
        if (ownerRule === 'SHARED_VIEW_READ_ONLY' && sharedView) throw httpError(403, 'SHARED_VIEW_READ_ONLY', { sharedAsOf: sync.asOf });
        throw httpError(403, 'OWNER_ONLY');
      }

      if (action === 'ask') await throttle('ask', user.userId);
      if (action === 'guide') await throttle('guide', user.userId);
      if (action === 'speak') await throttle('speak', user.userId);
      if (action === 'uploads') await throttle('upload', user.userId);
      const body = await readJson(req, action === 'uploads' ? MAX_UPLOAD_BYTES : action === 'replace' ? Math.min(MAX_BUSINESS_BYTES, budget.limit) : MAX_BODY_BYTES);
      if (action === 'brief') {
        if (role === 'accountant') throw httpError(403, 'NOT_FOR_ACCOUNTANTS');
        const weekly = body.weekly === true;
        await db.query('update memberships set weekly_brief = $3 where business_id = $1 and user_id = $2', [businessId, user.userId, weekly]);
        return { ok: true, weekly, channel: 'whatsapp', when: 'Monday 07:00 IST' };
      }
      if (action === 'business-type') {
        const set = await businesses.setType(businessId, body.businessType);
        if (!set.ok) throw httpError(400, set.error, { types: set.types });
        return set;
      }
      if (action === 'ca-sync') {
        const mode = String(body.mode || '');
        if (!CA_SYNC_MODES.includes(mode)) throw httpError(400, 'BAD_SYNC_MODE', { modes: CA_SYNC_MODES });
        await db.query('update businesses set ca_sync = $2 where id = $1', [businessId, mode]);
        const sharedAsOf = mode === 'live' ? null : await runner.share(businessId, user.userId);
        return { ok: true, mode, sharedAsOf };
      }
      if (action === 'ca-share') {
        if (sync.mode === 'live') throw httpError(409, 'CA_SEES_LIVE_BOOKS');
        return { ok: true, sharedAsOf: await runner.share(businessId, user.userId) };
      }
      if (action === 'gstin-check') {
        await throttle('gstinCheck', user.userId);
        return govt.gstinCheck(businessId, context, actor, body);
      }
      if (action === 'bank-feed') {
        if (role === 'staff') throw httpError(403, 'NOT_FOR_STAFF');
        if (sharedView) throw httpError(403, 'SHARED_VIEW_READ_ONLY', { sharedAsOf: sync.asOf });
        await throttle('bankFeed', businessId);
        return accountAggregator.run(businessId, context, body);
      }
      if (action === 'quicko' || action === 'quicko-session') {
        if (role === 'staff') throw httpError(403, 'NOT_FOR_STAFF');
        if (sharedView) throw httpError(403, 'SHARED_VIEW_READ_ONLY', { sharedAsOf: sync.asOf });
        if (action === 'quicko') {
          await throttle('quickoBusiness', businessId);
          await throttle('quickoUser', user.userId);
          return quicko.run(businessId, context, actor, body);
        }
        if (body.step !== 'disconnect') {
          await throttle('portalSignInBusiness', businessId);
          await throttle('portalSignInSubject', `${String(body.portal || '')}:${String((body.portal === 'traces' ? body.tan : body.pan) || '').trim().toUpperCase()}`);
        }
        return quicko.connect(businessId, context, body);
      }
      if (action === 'gst-portal' || action === 'gst-gstr1' || action === 'gst-gstr3b' || action === 'tds-fvu') {
        if (role === 'staff') throw httpError(403, 'NOT_FOR_STAFF');
        if (sharedView) throw httpError(403, 'SHARED_VIEW_READ_ONLY', { sharedAsOf: sync.asOf });
        if (action === 'gst-portal') return gstPortal.connection(businessId, context, actor, body);
        if (action === 'gst-gstr3b') return gstPortal.gstr3b(businessId, context, actor, body);
        if (action === 'tds-fvu') return gstPortal.tdsFvu(businessId, context, actor, body);
        return gstPortal.gstr1(businessId, context, actor, body);
      }
      if (action === 'einvoice' || action === 'ewaybill' || action === 'approvals') {
        if (sharedView) throw httpError(403, 'SHARED_VIEW_READ_ONLY');
        const allowed = action === 'approvals' ? { ok: true } : await billing.allows(businessId, 'einvoice');
        if (!allowed.ok) return allowed;
        if (action === 'einvoice') return govt.einvoice(businessId, context, actor, body);
        if (action === 'ewaybill') {
          if (role === 'staff' && body.op !== 'get' && body.op !== 'consignee_list') throw httpError(403, 'NOT_FOR_STAFF');
          return govt.ewaybill(businessId, context, actor, body);
        }
        return govt.approvals(businessId, context, actor, 'POST', body);
      }
      if (action === 'speak') return speechReply(body);
      if (action === 'guide') return runner.withReadOnlyBooks(businessId, context, (session) => guideReply(body, { configured: modelConfigured, call: guideWithModel, state: session.state }));
      if (action === 'forget-chats') {
        if (sharedView) throw httpError(403, 'SHARED_VIEW_READ_ONLY');
        if (role !== 'owner') throw httpError(403, 'OWNER_ONLY');
        return withBooks(businessId, context, async (session) => {
          const before = session.state.chatArchive?.length || 0;
          forgetChats(session.state);
          session.persist();
          return { ok: true, forgotten: before };
        });
      }
      if (sharedView) {
        if (action === 'query') return runner.withSharedBooks(businessId, context, (session) => session.query(body.name, body.args || {}, actor));
        if (action === 'ask') {
          const message = chatText(body.message);
          if (!message.trim()) throw httpError(400, 'MESSAGE_REQUIRED');
          const asker = withChatLanguage(actor, body.lang);
          return runner.withSharedBooks(businessId, context, async (session, { asOf }) => {
            const out = await session.chat(message, asker);
            if (!out.preview && !out.awaitingConfirmation) return out;
            return { reply: `These books are shared with you as they stood on ${inWords(indiaDate(asOf.getTime()))}, so nothing can be posted from here. Ask the owner to make the change, or to share the books again.`, tools: [] };
          });
        }
        throw httpError(403, 'SHARED_VIEW_READ_ONLY', { sharedAsOf: sync.asOf });
      }
      if (action === 'subscription') return billing.verify(businessId, user.userId, body);
      if (action === 'us-return-purchase') return billing.verifyUsReturn(businessId, user.userId, body);
      if (action === 'us-checkout') {
        // The e-file partner files forms MyCA's own engine does not, so only MyCA's own route refuses them.
        const unsupported = body.product === 'return' && efileRoute() !== 'partner' ? await unsupportedForms(businessId, context, actor, body.taxYear) : [];
        return billing.usCheckout(businessId, user.userId, body, { unsupported });
      }
      if (action === 'us-checkout-confirm') return billing.usCheckoutConfirm(businessId, user.userId, body);
      if (action === 'us-plus-cancel') return billing.cancelUsPlus(businessId, user.userId);
      if (action === 'us-plus-purchase') return billing.verifyUsPlus(businessId, user.userId, body);
      if (action === 'us-waitlist') return billing.joinUsWaitlist(businessId, user.userId, body);
      const posting = WRITES.has(action) ? await billing.allows(businessId, 'post') : { ok: true };
      if (!posting.ok) return posting;
      if (action === 'invitations') {
        const team = await billing.allows(businessId, 'team');
        if (!team.ok) return team;
        const shareBlocked = await usShareConsentMissing(businessId, user, body);
        if (shareBlocked) return shareBlocked;
        return members.invite(businessId, context, body, { seatsAllowed: (used) => billing.withinLimit(businessId, 'members', used) });
      }
      if (action === 'inbound') return inbound.create(businessId, context, body);
      if (action === 'connectors') {
        const allowed = await billing.allows(businessId, 'connectors');
        if (!allowed.ok) return allowed;
        return connectors.save(businessId, context, body);
      }
      if (action === 'plaid-link-token' || action === 'plaid-exchange' || action === 'gusto-connect' || action === 'taxjar-rate') {
        const channel = action.startsWith('plaid') ? 'plaid' : action.startsWith('gusto') ? 'gusto' : 'taxjar';
        if (!connectors.enabled) return { ok: false, error: 'CONNECTORS_UNAVAILABLE', hint: 'The service has no connector key; ask the operator to set MYCA_CONNECTOR_KEY.' };
        const config = await connectors.load(businessId, channel);
        const flowIn = (q) => ({ config, save: (patch) => connectors.patch(businessId, channel, patch, q) });
        if (action === 'gusto-connect') return gustoConnectUrl({ redirectUri: `${publicOrigin(req)}/v1/oauth/gusto/callback`, statePrefix: businessId }, flowIn());
        return withBooks(businessId, context, async (session, q) => {
          const flow = flowIn(q);
          const out = action === 'plaid-link-token' ? await plaidLinkToken(session.state, { userId: user.userId }, actor.actor, flow)
            : action === 'plaid-exchange' ? await plaidExchange(session.state, { publicToken: body.publicToken }, actor.actor, flow)
            : await taxjarRate(session.state, { zip: body.zip, city: body.city, state: body.state, code: body.code, name: body.name, record: body.record }, actor.actor, flow);
          session.persist();
          return out;
        });
      }
      if (action === 'connector-sync') {
        const configured = await connectors.configured(businessId);
        if (!configured.length) return { ok: false, error: 'NO_CONNECTORS', hint: 'Connect a channel first.' };
        return withProviderBooks(businessId, context, async (session) => {
          const out = await syncChannels(session.state, { to: body.to }, { actor: actor.actor, connectors: configured });
          session.persist();
          return out;
        });
      }
      if (action === 'replace') {
        const state = body.books && !body.state ? body.books : body.state;
        if (!state || typeof state !== 'object') return { ok: false, error: 'INVALID_BACKUP', hint: 'Send the file saved by "Download everything" or a backup from the Windows app.' };
        const elsewhere = residencyRefusal(state.company && typeof state.company === 'object' ? state.company.country : '');
        if (elsewhere) return elsewhere;
        const out = await runner.replaceBooks(businessId, context, { version: 1, state, documents: body.documents || {}, exportedAt: body.exportedAt || '' });
        if (out.ok !== false) await businesses.rename(businessId, state.company || {});
        return out;
      }
      if (action === 'uploads') {
        if (user.businessId) {
          const allowed = checkLinkUpload(body.content);
          if (!allowed.ok) throw httpError(allowed.error === 'FILE_TOO_BIG' ? 413 : allowed.error === 'EMPTY_FILE' ? 400 : 415, allowed.error, { hint: allowed.error === 'FILE_TOO_BIG' ? 'A paper sent through the link is at most 5 MB.' : 'Only text, PDF, JPG and PNG papers are taken through the link.' });
        }
        const stored = await businesses.storedBytes(businessId);
        const incoming = Buffer.byteLength(String(body.content || ''), 'utf8');
        if (stored + incoming > MAX_BUSINESS_BYTES) return { ok: false, error: 'STORAGE_FULL', storedBytes: stored, limitBytes: MAX_BUSINESS_BYTES };
        return withBooks(businessId, context, (session) => session.uploadDocument(body.name, body.content, actor));
      }
      if (action === 'propose') {
        const name = String(body.name || '');
        const args = body.args && typeof body.args === 'object' ? body.args : {};
        return proposeFor({ businessId, name, args, user, role, req, context, actor });
      }
      if (action === 'confirm') {
        if (user.agent) throw httpError(403, 'PERSON_NEEDED', { hint: 'A person posts this. An agent can prepare a draft, and a person confirms it.' });
        const token = String(body.token || '').slice(0, 80);
        const confirmCore = async (session) => {
          const unprotected = await secondStepMissing(user.userId, session.state.pendingChatAction?.name);
          if (unprotected) return unprotected;
          const unpaid = await unpaidFiling(businessId, session);
          if (unpaid) return unpaid;
          // Requests run with provider calls off; filing a US return is the one confirm that may
          // reach the IRS or the e-file partner, at the service's own provider setting.
          if (session.state.pendingChatAction?.name === US_FILE_TOOL) return asUsFiling(session, businessId, user.userId, () => session.confirm(body.token, actor));
          return asEngineProviderCall(session, user.userId, clientAddress(req), () => session.confirm(body.token, actor));
        };
        const confirmIn = confirmCore;
        const settled = (out) => {
          if (out && out.error === 'DRAFT_NOT_OPEN') throw httpError(409, 'DRAFT_NOT_OPEN', { state: out.state, hint: 'That draft was already posted or dropped, so nothing was posted.' });
          return out;
        };
        // An ordinary confirm takes the books lock exactly as it always did. If, once it has the
        // books, it finds a provider tool waiting, it steps aside before calling out and does the
        // same work where no lock or transaction is held while the government answers.
        try {
          return settled(await withBooks(businessId, context, async (session) => {
            const waiting = session.state.pendingChatAction?.name;
            if (token && (ENGINE_PROVIDER_TOOLS.includes(waiting) || waiting === US_FILE_TOOL)) throw new ProviderPath();
            return confirmIn(session);
          }));
        } catch (err) {
          if (!(err instanceof ProviderPath)) throw err;
        }
        return settled(await withProviderBooks(businessId, context, confirmIn, { key: `confirm:${token}`, replayMs: JOURNAL_KEEP_MS }));
      }
      if (action === 'discard') return withBooks(businessId, context, (session) => session.discard(actor));
      if (action === 'query') {
        if (US_PLUS_TOOLS.includes(body.name)) {
          const plus = await billing.usPlusAllows(businessId);
          if (!plus.ok) return plus;
        }
        if (user.agent && ENGINE_SYNC_TOOLS.includes(body.name)) throw httpError(403, 'PERSON_NEEDED', { hint: 'This reaches an outside service, so a person asks for it.' });
        if (ENGINE_SYNC_TOOLS.includes(body.name)) return withProviderBooks(businessId, context, (session) => withProviderContext({ environment: serviceProviderEnvironment() }, () => session.query(body.name, body.args || {}, actor)));
        const queried = await runner.withReadOnlyBooks(businessId, context, (session) => session.query(body.name, body.args || {}, actor));
        if (body.name === 'catalogue_view' && queried?.data?.link?.path) queried.data.link.url = `${publicOrigin(req)}${queried.data.link.path}`;
        return queried;
      }
      if (action === 'ask') {
        if (user.agent) throw httpError(403, 'PERSON_NEEDED', { hint: 'Chat is for a person. An agent reads the books and prepares drafts.' });
        const message = chatText(body.message);
        if (!message.trim()) throw httpError(400, 'MESSAGE_REQUIRED');
        const asker = withChatLanguage(actor, body.lang);
        const canPost = await billing.allows(businessId, 'post');
        return withProviderBooks(businessId, context, (session) => chatInBooks(session, { businessId, userId: user.userId, actor, asker, message, address: clientAddress(req), canPost }));
      }
      if (action === 'company') {
        if (role !== 'owner') throw httpError(403, 'OWNER_ONLY');
        let renamed = null;
        const out = await withBooks(businessId, context, async (session) => {
          const result = await session.updateCompany(body, actor);
          if (result.ok !== false) renamed = { ...session.state.company };
          return result;
        });
        if (renamed) await businesses.rename(businessId, renamed);
        return out;
      }
    }
    throw httpError(404, 'NOT_FOUND');
  }

  async function serve(req, res) {
    const requestId = randomUUID();
    const url = parseTarget(req.url);
    let status = 200;
    let body;
    try {
      body = await withProviderContext({ environment: 'off' }, () => route(req, requestId, url));
      if (LINKED_REQUESTS.has(req) && body && typeof body === 'object' && !RAW_BODIES.has(body)) body = withoutChatWords(body);
      status = body && typeof body === 'object' && RAW_BODIES.has(body) && Number.isInteger(body.__status) ? body.__status : statusOf(body);
    } catch (err) {
      status = err.statusCode || 500;
      body = err.body || { ok: false, error: status === 500 ? 'INTERNAL_ERROR' : String(err.message) };
      if (LINKED_REQUESTS.has(req) && body && typeof body === 'object') body = withoutChatWords(body);
      if (status === 500) {
        log({ requestId, error: String(err && err.stack ? err.stack : err) });
        await crashes.recordServer(err, version).catch(() => {});
      }
    }
    log({ requestId, method: req.method, path: url ? url.pathname.replace(/[0-9a-f-]{36}/gi, ':id') : '(unreadable)', status, ...(body && body.error === 'SERVER_BUSY' ? { db: 'pool busy' } : {}) });
    const retry = status === 503 ? { 'retry-after': '2' } : status === 429 && body && Number.isSafeInteger(body.retryAfterSeconds) ? { 'retry-after': String(body.retryAfterSeconds) } : {};
    if (body && typeof body === 'object' && RAW_BODIES.has(body) && typeof body.__html === 'string') {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': typeof body.__csp === 'string' ? body.__csp : "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'x-request-id': requestId, ...retry });
      res.end(body.__html);
      return;
    }
    if (body && typeof body === 'object' && RAW_BODIES.has(body) && Buffer.isBuffer(body.__bytes)) {
      res.writeHead(status, { 'content-type': body.__mime, 'content-disposition': `attachment; filename="${body.__name}"`, 'content-length': String(body.__bytes.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'x-request-id': requestId });
      res.end(body.__bytes);
      return;
    }
    if (body && typeof body === 'object' && RAW_BODIES.has(body) && typeof body.__text === 'string') {
      res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-request-id': requestId, ...retry });
      res.end(body.__text);
      return;
    }
    const payload = JSON.stringify(body, (_key, value) => (typeof value === 'bigint' ? Number(value) : value));
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=31536000; includeSubDomains', 'x-request-id': requestId, ...retry });
    res.end(payload);
  }

  return Object.assign(async function handler(req, res) {
    try {
      await serve(req, res);
    } catch {
      if (res.headersSent) {
        res.destroy();
      } else {
        res.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end('{"ok":false,"error":"INTERNAL_ERROR"}');
      }
    } finally {
      releaseBody(req);
    }
  }, { bodyBudget: budget });
}
