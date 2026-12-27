import { createAccounts, createTransfers, paise } from './ledger.mjs';
import { isPeriodLocked } from './period-lock.mjs';
import { postingDate } from './dates.mjs';
import { findOwnAccount, accountBalance } from './bank-recon.mjs';

const OPENING_EQUITY = { id: 3900, code: '3900', name: 'Opening balance equity', type: 'equity', flags: 0 };
const CAPITAL = { id: 3000, code: '3000', name: 'Capital', type: 'equity', flags: 0 };
const DRAWINGS = { id: 3100, code: '3100', name: 'Owner drawings', type: 'equity', flags: 0 };
const OWNER_LOAN = { id: 2300, code: '2300', name: 'Loan from owner', type: 'liability', flags: 0 };

export const OWNER_MONEY_KINDS = ['in', 'out', 'loan'];

const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;
const fail = (error, extra = {}) => ({ ok: false, error, ...extra });
const actorOf = (state) => String(state?.__actor?.userId || '');

function entriesOf(state) {
  if (!Array.isArray(state.ownerEntries)) state.ownerEntries = [];
  return state.ownerEntries;
}

function ensureAccount(state, spec) {
  if (!state.ledger.accounts.has(BigInt(spec.id))) createAccounts(state.ledger, [spec]);
}

function nextId(state, prefix) {
  const taken = entriesOf(state).filter((entry) => entry.id.startsWith(prefix)).length;
  return `${prefix}-${String(taken + 1).padStart(4, '0')}`;
}

function nextTransferId(state) {
  return BigInt(state.transferSeq = (state.transferSeq || 100000) + 1);
}

function accountOf(state, ref) {
  const text = String(ref == null ? '' : ref).trim().toLowerCase();
  return findOwnAccount(state, text === 'bank' ? '1002' : text === 'cash' ? '1001' : ref);
}

function dateAndAmount(state, args) {
  const date = postingDate(args.date);
  if (!date) return fail('INVALID_DATE', { date: args.date });
  if (isPeriodLocked(state, date)) return fail('PERIOD_LOCKED', { date, lockThrough: state.lockThrough });
  const amount = round2(args.amount);
  if (!Number.isFinite(amount) || amount <= 0) return fail('BAD_AMOUNT');
  return { ok: true, date, amount };
}

export function planOpeningBalance(state, args = {}) {
  const account = accountOf(state, args.account);
  if (!account) return fail('ACCOUNT_NOT_FOUND', { account: args.account, hint: 'Say bank or cash, or the name of one of your own accounts.' });
  const given = dateAndAmount(state, args);
  if (!given.ok) return given;
  const earlier = entriesOf(state).find((entry) => entry.kind === 'opening' && entry.account === account.id);
  if (earlier) return fail('OPENING_ALREADY_RECORDED', { account: account.id, id: earlier.id, hint: `${account.label} already has an opening balance (${earlier.id}). It is recorded once for each account.` });
  return { ok: true, plan: { account, date: given.date, amount: given.amount } };
}

export function recordOpeningBalance(state, args = {}) {
  const planned = planOpeningBalance(state, args);
  if (!planned.ok) return planned;
  const { account, date, amount } = planned.plan;
  ensureAccount(state, OPENING_EQUITY);
  const posted = createTransfers(state.ledger, [{ id: nextTransferId(state), debitAccountId: Number(account.id), creditAccountId: OPENING_EQUITY.id, amount: paise(amount), code: 'OPENING-BALANCE', invoiceId: `OPENING-${account.id}`, userData: date }]);
  if (!posted[0].ok) return fail('LEDGER_REJECT', { posted });
  const entry = { id: nextId(state, 'OB'), kind: 'opening', account: account.id, accountLabel: account.label, amount, date, transferId: String(posted[0].id), by: actorOf(state), caCheck: 'waiting' };
  entriesOf(state).push(entry);
  return { ok: true, entry, account, posted };
}

export function planOwnerMoney(state, args = {}) {
  const kind = String(args.kind || '').trim().toLowerCase();
  if (!OWNER_MONEY_KINDS.includes(kind)) return fail('BAD_KIND', { kinds: OWNER_MONEY_KINDS });
  const account = accountOf(state, args.paidBy ?? args.account);
  if (!account) return fail('ACCOUNT_NOT_FOUND', { account: args.paidBy ?? args.account, hint: 'Say whether it went through the bank or in cash.' });
  const given = dateAndAmount(state, args);
  if (!given.ok) return given;
  if (kind === 'out' && account.kind === 'cash') {
    const inHand = accountBalance(state, account.id);
    if (inHand + 0.005 < given.amount) return fail('INSUFFICIENT_CASH', { inHand, amount: given.amount });
  }
  return { ok: true, plan: { kind, account, date: given.date, amount: given.amount, note: String(args.note || '').trim().slice(0, 200) } };
}

function postOwnerMoney(state, plan, { invoiceId, source = 'manual', lineId = '' } = {}) {
  const other = plan.kind === 'in' ? CAPITAL : plan.kind === 'loan' ? OWNER_LOAN : DRAWINGS;
  ensureAccount(state, other);
  const money = plan.kind !== 'out';
  const posted = createTransfers(state.ledger, [{
    id: nextTransferId(state),
    debitAccountId: money ? Number(plan.account.id) : other.id,
    creditAccountId: money ? other.id : Number(plan.account.id),
    amount: paise(plan.amount),
    code: 'OWNER-MONEY',
    invoiceId: invoiceId || `OWNER-${plan.kind}`,
    userData: plan.date,
  }]);
  if (!posted[0].ok) return fail('LEDGER_REJECT', { posted });
  const entry = { id: nextId(state, 'OM'), kind: plan.kind, account: plan.account.id, accountLabel: plan.account.label, amount: plan.amount, date: plan.date, note: plan.note || '', transferId: String(posted[0].id), by: actorOf(state), caCheck: 'waiting', source, ...(lineId ? { lineId } : {}) };
  entriesOf(state).push(entry);
  return { ok: true, entry, posted };
}

export function recordOwnerMoney(state, args = {}) {
  const planned = planOwnerMoney(state, args);
  if (!planned.ok) return planned;
  const done = postOwnerMoney(state, planned.plan);
  if (!done.ok) return done;
  return { ...done, account: planned.plan.account };
}

export function postOwnerMoneyForLine(state, line, plan) {
  return postOwnerMoney(state, { kind: plan.ownerKind, account: line.ownAccount || { id: line.account, label: line.account }, date: line.date, amount: plan.amount, note: plan.note || '' }, { invoiceId: line.id, source: 'bank_line', lineId: line.id });
}

export function ownerEntries(state) {
  const entries = entriesOf(state);
  return { ok: true, entries: entries.map((entry) => ({ ...entry })), waitingForCa: entries.filter((entry) => entry.caCheck === 'waiting').length };
}

export function openingBalanceWords(result, money) {
  const { entry } = result;
  return `Recorded the opening balance of ${money(entry.amount)} for ${entry.accountLabel} as of ${entry.date} (${entry.id}). It waits for your CA's check.`;
}

export function ownerMoneyWords(result, money) {
  const { entry } = result;
  const what = entry.kind === 'in' ? 'put in by the owner' : entry.kind === 'loan' ? 'lent by the owner' : 'taken out by the owner';
  return `Recorded ${money(entry.amount)} ${what} through ${entry.accountLabel} on ${entry.date} (${entry.id}). It waits for your CA's check.`;
}
