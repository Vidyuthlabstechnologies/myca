import { createAccounts, createTransfers, paise } from './ledger.mjs';
import { isPeriodLocked } from './period-lock.mjs';
import { postingDate, localToday } from './dates.mjs';
import { findOwnAccount, accountBalance } from './bank-recon.mjs';

const OPENING_EQUITY = { id: 3900, code: '3900', name: 'Opening balance equity', type: 'equity', flags: 0 };
const CAPITAL = { id: 3000, code: '3000', name: 'Capital', type: 'equity', flags: 0 };
const DRAWINGS = { id: 3100, code: '3100', name: 'Owner drawings', type: 'equity', flags: 0 };
const OWNER_LOAN = { id: 2300, code: '2300', name: 'Loan from owner', type: 'liability', flags: 0 };

export const OWNER_MONEY_KINDS = ['in', 'out', 'loan'];
const EARLIEST = '2000-01-01';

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
  if (date > localToday()) return fail('DATE_IN_FUTURE', { date, hint: 'Use today or an earlier date.' });
  if (date < EARLIEST) return fail('DATE_TOO_OLD', { date, hint: `Dates before ${EARLIEST} are not taken.` });
  if (isPeriodLocked(state, date)) return fail('PERIOD_LOCKED', { date, lockThrough: state.lockThrough });
  const amount = round2(args.amount);
  if (!Number.isFinite(amount) || amount <= 0) return fail('BAD_AMOUNT');
  return { ok: true, date, amount };
}

export function planOpeningBalance(state, args = {}, { ignoreId = '' } = {}) {
  const account = accountOf(state, args.account);
  if (!account) return fail('ACCOUNT_NOT_FOUND', { account: args.account, hint: 'Say bank or cash, or the name of one of your own accounts.' });
  const given = dateAndAmount(state, args);
  if (!given.ok) return given;
  const earlier = entriesOf(state).find((entry) => entry.kind === 'opening' && entry.account === account.id && !entry.reversed && entry.id !== ignoreId);
  if (earlier) return fail('OPENING_ALREADY_RECORDED', { account: account.id, id: earlier.id, hint: `${account.label} already has an opening balance (${earlier.id}). It is recorded once for each account.` });
  return { ok: true, plan: { account, date: given.date, amount: given.amount } };
}

export function recordOpeningBalance(state, args = {}, extra = {}) {
  const planned = planOpeningBalance(state, args, { ignoreId: extra.ignoreId || '' });
  if (!planned.ok) return planned;
  const { account, date, amount } = planned.plan;
  ensureAccount(state, OPENING_EQUITY);
  const posted = createTransfers(state.ledger, [{ id: nextTransferId(state), debitAccountId: Number(account.id), creditAccountId: OPENING_EQUITY.id, amount: paise(amount), code: 'OPENING-BALANCE', invoiceId: `OPENING-${account.id}`, userData: date }]);
  if (!posted[0].ok) return fail('LEDGER_REJECT', { posted });
  const entry = { id: nextId(state, 'OB'), kind: 'opening', account: account.id, accountLabel: account.label, amount, date, transferId: String(posted[0].id), by: actorOf(state), caCheck: 'waiting', ...(extra.replaces ? { replaces: extra.replaces } : {}) };
  entriesOf(state).push(entry);
  return { ok: true, entry, account, posted };
}

export function planOwnerMoney(state, args = {}, { giveBack = 0 } = {}) {
  const kind = String(args.kind || '').trim().toLowerCase();
  if (!OWNER_MONEY_KINDS.includes(kind)) return fail('BAD_KIND', { kinds: OWNER_MONEY_KINDS });
  const account = accountOf(state, args.paidBy ?? args.account);
  if (!account) return fail('ACCOUNT_NOT_FOUND', { account: args.paidBy ?? args.account, hint: 'Say whether it went through the bank or in cash.' });
  const given = dateAndAmount(state, args);
  if (!given.ok) return given;
  if (kind === 'out' && account.kind === 'cash') {
    const inHand = accountBalance(state, account.id);
    if (inHand + giveBack + 0.005 < given.amount) return fail('INSUFFICIENT_CASH', { inHand, amount: given.amount });
  }
  return { ok: true, plan: { kind, account, date: given.date, amount: given.amount, note: String(args.note || '').trim().slice(0, 200) } };
}

function postOwnerMoney(state, plan, { invoiceId, source = 'manual', lineId = '', replaces = '' } = {}) {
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
  const entry = { id: nextId(state, 'OM'), kind: plan.kind, account: plan.account.id, accountLabel: plan.account.label, amount: plan.amount, date: plan.date, note: plan.note || '', transferId: String(posted[0].id), by: actorOf(state), caCheck: 'waiting', source, ...(lineId ? { lineId } : {}), ...(replaces ? { replaces } : {}) };
  entriesOf(state).push(entry);
  return { ok: true, entry, posted };
}

export function recordOwnerMoney(state, args = {}, extra = {}) {
  const planned = planOwnerMoney(state, args, { giveBack: extra.giveBack || 0 });
  if (!planned.ok) return planned;
  const done = postOwnerMoney(state, planned.plan, { replaces: extra.replaces || '' });
  if (!done.ok) return done;
  return { ...done, account: planned.plan.account };
}

export function postOwnerMoneyForLine(state, line, plan) {
  return postOwnerMoney(state, { kind: plan.ownerKind, account: line.ownAccount || { id: line.account, label: line.account }, date: line.date, amount: plan.amount, note: plan.note || '' }, { invoiceId: line.id, source: 'bank_line', lineId: line.id });
}

export function ownerEntries(state) {
  const entries = entriesOf(state);
  return { ok: true, entries: entries.map((entry) => ({ ...entry })), waitingForCa: entries.filter((entry) => entry.caCheck === 'waiting' && !entry.reversed).length };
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

function findEntry(state, id) {
  const wanted = String(id || '').trim().toUpperCase();
  return entriesOf(state).find((entry) => entry.id.toUpperCase() === wanted) || null;
}

export function planCorrection(state, args = {}) {
  const old = findEntry(state, args.id);
  if (!old) return fail('ENTRY_NOT_FOUND', { id: args.id });
  if (old.reversed) return fail('ALREADY_CORRECTED', { id: old.id, replacedBy: old.replacedBy });
  if (old.source === 'bank_line') return fail('CORRECT_FROM_BANK_LINE', { id: old.id, lineId: old.lineId, hint: `${old.id} came from statement line ${old.lineId}. Open that line again (unmatch it) and match it the right way; the old entry is reversed and stays in the history.` });
  if (isPeriodLocked(state, old.date)) return fail('PERIOD_LOCKED', { date: old.date, lockThrough: state.lockThrough });
  const next = { amount: args.amount ?? old.amount, date: args.date ?? old.date };
  if (old.kind === 'opening') {
    const planned = planOpeningBalance(state, { ...next, account: args.account ?? old.account }, { ignoreId: old.id });
    if (!planned.ok) return planned;
    const same = planned.plan.amount === round2(old.amount) && planned.plan.date === old.date && String(planned.plan.account.id) === String(old.account);
    if (same) return fail('NOTHING_CHANGED', { id: old.id });
    const short = cashShortfall(state, old, planned.plan, 'opening');
    if (short) return short;
    return { ok: true, old, kind: 'opening', plan: planned.plan, args: { ...next, account: planned.plan.account.id } };
  }
  const given = { ...next, kind: args.kind ?? old.kind, paidBy: args.paidBy ?? args.account ?? old.account, note: args.note ?? old.note };
  const giveBack = old.kind === 'out' && String(given.paidBy) === String(old.account) ? old.amount : 0;
  const planned = planOwnerMoney(state, given, { giveBack });
  if (!planned.ok) return planned;
  const p = planned.plan;
  const same = p.amount === round2(old.amount) && p.date === old.date && String(p.account.id) === String(old.account) && p.kind === old.kind && String(p.note || '') === String(old.note || '');
  if (same) return fail('NOTHING_CHANGED', { id: old.id });
  const short = cashShortfall(state, old, p, p.kind);
  if (short) return short;
  return { ok: true, old, kind: old.kind, plan: p, args: given, giveBack };
}

const addsMoney = (kind) => kind !== 'out';

function cashShortfall(state, old, plan, newKind) {
  const oldDelta = addsMoney(old.kind) ? old.amount : -old.amount;
  const newDelta = addsMoney(newKind) ? plan.amount : -plan.amount;
  const changes = new Map();
  changes.set(String(old.account), (changes.get(String(old.account)) || 0) - oldDelta);
  changes.set(String(plan.account.id), (changes.get(String(plan.account.id)) || 0) + newDelta);
  for (const [id, change] of changes) {
    const account = accountOf(state, id);
    if (!account || account.kind !== 'cash' || change >= 0) continue;
    const inHand = accountBalance(state, id);
    if (inHand + change + 0.005 < 0) {
      return fail('CASH_WOULD_GO_NEGATIVE', { inHand, change, hint: `${account.label} holds ${inHand.toFixed(2)} now, and this change would take it ${Math.abs(inHand + change).toFixed(2)} below zero. Put the cash right first.` });
    }
  }
  return null;
}

export function correctOwnerEntry(state, args = {}) {
  const planned = planCorrection(state, args);
  if (!planned.ok) return planned;
  const { old } = planned;
  const newFirst = addsMoney(planned.kind === 'opening' ? 'in' : planned.args.kind);
  let made = null;
  if (newFirst) {
    made = old.kind === 'opening' ? recordOpeningBalance(state, planned.args, { ignoreId: old.id, replaces: old.id }) : recordOwnerMoney(state, planned.args, { giveBack: planned.giveBack || 0, replaces: old.id });
    if (!made.ok) return made;
  }
  const reversal = createTransfers(state.ledger, [{ id: nextTransferId(state), debitAccountId: reversalSides(state, old).debit, creditAccountId: reversalSides(state, old).credit, amount: paise(old.amount), code: 'OWNER-REVERSAL', invoiceId: `REVERSE-${old.id}`, userData: old.date }]);
  if (!reversal[0].ok) return fail('CANNOT_REVERSE', { id: old.id, hint: 'That money has already been used from this account, so the entry cannot be reversed. Put the account right first.' });
  if (!made) {
    made = old.kind === 'opening' ? recordOpeningBalance(state, planned.args, { ignoreId: old.id, replaces: old.id }) : recordOwnerMoney(state, planned.args, { giveBack: planned.giveBack || 0, replaces: old.id });
    if (!made.ok) return made;
  }
  old.reversed = true;
  old.reversedOn = localToday();
  old.reversedBy = actorOf(state);
  old.replacedBy = made.entry.id;
  old.reversalTransferId = String(reversal[0].id);
  return { ok: true, old, entry: made.entry, account: made.account || planned.plan.account, posted: [...reversal, ...made.posted] };
}

export function lineEntries(state, lineId) {
  return entriesOf(state).filter((entry) => entry.lineId === lineId && !entry.reversed);
}

export function planReverseLineEntries(state, lineId) {
  const actor = state?.__actor;
  if (actor && actor.userId && actor.role === 'staff') return fail('OWNER_OR_CA_ONLY', { hint: 'The owner or the accountant changes owner money.' });
  const found = lineEntries(state, lineId);
  const locked = found.find((entry) => isPeriodLocked(state, entry.date));
  if (locked) return fail('PERIOD_LOCKED', { date: locked.date, lockThrough: state.lockThrough });
  for (const entry of found) {
    const change = addsMoney(entry.kind) ? -entry.amount : entry.amount;
    const account = accountOf(state, entry.account);
    if (change < 0 && account && account.kind === 'cash' && accountBalance(state, entry.account) + change + 0.005 < 0) {
      return fail('CASH_WOULD_GO_NEGATIVE', { hint: `${account.label} no longer holds enough to take this entry back. Put the cash right first.` });
    }
  }
  return { ok: true, entries: found };
}

export function reverseLineEntries(state, lineId) {
  const planned = planReverseLineEntries(state, lineId);
  if (!planned.ok) return planned;
  const done = [];
  for (const old of planned.entries) {
    const reversal = createTransfers(state.ledger, [{ id: nextTransferId(state), debitAccountId: reversalSides(state, old).debit, creditAccountId: reversalSides(state, old).credit, amount: paise(old.amount), code: 'OWNER-REVERSAL', invoiceId: `REVERSE-${old.id}`, userData: localToday() }]);
    if (!reversal[0].ok) return fail('CANNOT_REVERSE', { id: old.id, hint: 'That money has already been used from this account, so the entry cannot be reversed. Put the account right first.' });
    old.reversed = true;
    old.reversedOn = localToday();
    old.reversedBy = actorOf(state);
    old.reversalTransferId = String(reversal[0].id);
    done.push(old.id);
  }
  return { ok: true, reversed: done };
}

function reversalSides(state, entry) {
  const row = state.ledger.transfers.find((transfer) => String(transfer.id) === String(entry.transferId));
  return { debit: row.creditAccountId, credit: row.debitAccountId };
}

export function checkOwnerEntries(state, args = {}) {
  const actor = state?.__actor;
  if (actor && actor.userId && actor.role !== 'partner') return fail('CA_ONLY', { hint: 'Only your CA marks these as checked.' });
  const all = args.id == null || String(args.id).trim() === '' || String(args.id).trim().toLowerCase() === 'all';
  const targets = all ? entriesOf(state).filter((entry) => entry.caCheck === 'waiting' && !entry.reversed) : [findEntry(state, args.id)];
  if (!targets.length) return fail('NOTHING_TO_CHECK');
  if (targets.some((entry) => !entry)) return fail('ENTRY_NOT_FOUND', { id: args.id });
  const wrong = targets.find((entry) => entry.reversed);
  if (wrong) return fail('ALREADY_CORRECTED', { id: wrong.id, replacedBy: wrong.replacedBy });
  const done = [];
  for (const entry of targets) {
    if (entry.caCheck === 'checked') continue;
    entry.caCheck = 'checked';
    entry.checkedOn = localToday();
    entry.checkedBy = actorOf(state);
    if (args.note) entry.checkNote = String(args.note).trim().slice(0, 200);
    done.push(entry.id);
  }
  return { ok: true, checked: done, alreadyChecked: targets.length - done.length };
}

export function correctionWords(result, money) {
  return `Corrected ${result.old.id}: reversed ${money(result.old.amount)} and recorded ${money(result.entry.amount)} as ${result.entry.id} dated ${result.entry.date}. Both stay in the history, and the new one waits for your CA's check.`;
}

export function checkWords(result) {
  return result.checked.length ? `Marked ${result.checked.join(', ')} as checked by the CA.` : 'Those were already marked as checked.';
}
