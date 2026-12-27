import { refreshQueueNow } from './exceptions.mjs';
import { planMonthClose } from './month-close.mjs';
import { planSkuSupply } from './restock.mjs';
import { planAttachDocument } from './receipt-match.mjs';
import { planTallyPush } from './tally-push.mjs';
import { aaBankFeed } from './aa-import.mjs';
import { planCashReading } from './cash-forecast.mjs';
import { planAsk, planReply } from './ca-requests.mjs';
import { formatMoneyCurrent } from './country.mjs';
import { planYearClose } from './year-close.mjs';
import { planPosImport } from './import-pos.mjs';
import { planPartyImport, planItemImport, reasonWords } from './bulk-import.mjs';
import { planSettlement, settlementWords } from './settlements.mjs';
import { planOrderImport, settlementInvoices } from './marketplace-orders.mjs';
import { planChannelIdentity } from './marketplace-credits.mjs';
import { planItemUnits, planPriceList, priceLists } from './price-lists.mjs';
import { planSkuCost, parseSkuCostsCsv, planStock } from './sku-margins.mjs';
import { planCatalogueSettings, planCatalogueItems, planStoreOrderAction } from './catalogue.mjs';
import { planLoyaltySettings, planLoyaltyAdjust, loyaltySettingsWords, pointsValue, loyaltySettings } from './loyalty.mjs';
import { planCostingMethod, warningWords, COSTING_WORDS, COSTING_BASIS } from './inventory-costing.mjs';
import { planInventoryValuation } from './inventory.mjs';
import { planStockTransfer } from './stock-transfers.mjs';
import { tally, bank } from './sprint-load.mjs';
import { parseZohoBooksCsv } from './import-zoho.mjs';
import { tallyXmlToDayBookCsv } from './tally-xml.mjs';
import { planOpeningBalance, planOwnerMoney, planCorrection, planReverseLineEntries } from './opening-money.mjs';
import { findBankLine, planMatch, planBankCharges, planBankRule, planBankAccount, planTransfer, previewStatementLines, rulesOf, linesOf, accountFor, amountOf, sideOf, ruleMatches, docWords, ruleFromMatch } from './bank-recon.mjs';
import { runBankRules, ruleWords } from './bank-rules.mjs';
import { money } from './confirm-words.mjs';

export function yearClosePreview(state, args) {
  const plan = planYearClose(state, args);
  if (!plan.ok) {
    const reason = { BAD_YEAR: plan.hint || 'Say the year to close.', YEAR_NOT_ENDED: `${plan.year} has not ended yet (it runs to ${plan.to}).`, ALREADY_CLOSED: `${plan.year} was closed on ${plan.closedOn}.`, NOTHING_TO_CLOSE: `There is no income or expense in ${plan.year} to close.` }[plan.error] || plan.error;
    return { blockers: [reason], summary: '', effects: [], figures: {} };
  }
  const p = plan.plan;
  return {
    blockers: [],
    summary: `Close ${p.year} (${p.from} to ${p.to}): income ${formatMoneyCurrent(p.income)}, expenses ${formatMoneyCurrent(p.expenses)}, ${p.profit >= 0 ? 'profit' : 'loss'} ${formatMoneyCurrent(Math.abs(p.profit))} moved to capital across ${p.rows.length === 1 ? '1 account' : `${p.rows.length} accounts`}.`,
    effects: ['The closing entries are new entries dated the last day of the year; nothing already posted changes.', `The books lock through ${p.lockThrough}; nothing can be dated on or before it afterwards.`],
    figures: { year: p.year, income: p.income, expenses: p.expenses, profit: p.profit, lockThrough: p.lockThrough },
  };
}

const TALLY_REASONS = { INVALID_PERIOD: 'Say the month as YYYY-MM.', BAD_TALLY_URL: 'That Tally address is not a URL.', TALLY_NOT_LOCAL: 'Tally is reached on this machine only, for example http://127.0.0.1:9000.', COMPANY_NAME_REQUIRED: 'Tally imports into the company by name; set the business name first.' };
export function tallyPushPreview(state, args) {
  const planned = planTallyPush(state, args);
  if (!planned.ok) {
    const reason = planned.error === 'NOTHING_TO_PUSH' ? `Nothing in ${planned.period} to send.` : planned.error === 'ALREADY_PUSHED' ? `${planned.period} was already sent to Tally on ${planned.pushedOn} (${planned.created} created). Say "push ${planned.period} to Tally again" only after deleting those vouchers in Tally.` : TALLY_REASONS[planned.error] || planned.error;
    return { blockers: [reason], summary: '', effects: [], figures: {} };
  }
  const p = planned.plan;
  return {
    blockers: [],
    summary: `Send ${p.period} to Tally at ${p.url}: ${p.vouchers} ${p.vouchers === 1 ? 'voucher' : 'vouchers'} and ${p.ledgers} ledger masters into company "${p.company}".${p.again ? ' This is a second send of the same month.' : ''}`,
    effects: ['Tally creates the ledgers it does not have and the vouchers as new entries; MyCA\'s books do not change.', 'Tally must be open with that company loaded and its HTTP server on.'],
    figures: { period: p.period, vouchers: p.vouchers, ledgers: p.ledgers },
  };
}

const ATTACH_REASONS = { INVALID_SHA256: 'That is not a document MyCA knows.', DOCUMENT_NOT_FOUND: 'That document is not in these books; upload it first.', ENTRY_NOT_FOUND: 'There is no entry by that id.' };
export function attachDocumentPreview(state, args) {
  const planned = planAttachDocument(state, args);
  if (!planned.ok) return { blockers: [ATTACH_REASONS[planned.error] || planned.error], summary: '', effects: [], figures: {} };
  const p = planned.plan;
  const t = p.target;
  return {
    blockers: [],
    summary: `Keep the document with ${p.kind} ${p.id} (${t.partyName || t.payee || t.narration || ''}, ${money(t.total ?? t.amount)} on ${t.date}).${p.replaces ? ' It replaces the document already attached.' : ''}`,
    effects: ['Nothing is posted; the entry keeps its figures and gains its document.'],
    figures: { id: p.id, kind: p.kind },
  };
}

const SUPPLY_REASONS = { SKU_REQUIRED: 'Say which SKU.', BAD_LEAD_DAYS: 'Lead time is whole days, 0 to 365.', BAD_PACK: 'A pack is a whole number of units, at least 1.', BAD_MOQ: 'The minimum order is a whole number.' };
export function skuSupplyPreview(state, args) {
  const planned = planSkuSupply(state, args);
  if (!planned.ok) return { blockers: [SUPPLY_REASONS[planned.error] || planned.error], summary: '', effects: [], figures: {} };
  const p = planned.plan;
  const was = p.before ? ` Before: ${p.before.supplier || 'no supplier'}, ${p.before.leadDays} days, pack ${p.before.pack}, MOQ ${p.before.moq}.` : '';
  return {
    blockers: [],
    summary: `${p.sku}${p.known ? '' : ' (not yet in the SKU list)'}: supplier ${p.supplier || 'not named'}, lead time ${p.leadDays} days, pack of ${p.pack}, minimum order ${p.moq}.${was}`,
    effects: ['The restock plan uses these to time and size orders for this SKU.'],
    figures: { sku: p.sku, leadDays: p.leadDays, pack: p.pack, moq: p.moq },
  };
}

const MONTH_CLOSE_REASONS = {
  INVALID_PERIOD: () => 'Say the month as 2026-09.',
  MONTH_NOT_OVER: (p) => `${p.period} is not over yet; close it from ${p.lastDay} onwards.`,
  DRAFT_CHANGED: () => 'The books changed since that close was drafted; say "close the month" again and approve the fresh one.',
  ALREADY_CLOSED: (p) => `${p.period} was closed on ${p.closedOn}.`,
  NOTE_REQUIRED: (p) => `${p.needsYou.length} ${p.needsYou.length === 1 ? 'check needs' : 'checks need'} you (${p.needsYou.join(', ')}); add a note saying why you are closing anyway, for example "approve the close: the two Mehta bills are different consignments".`,
};
export function monthClosePreview(state, args) {
  const planned = planMonthClose(state, args);
  if (!planned.ok) {
    const reason = MONTH_CLOSE_REASONS[planned.error];
    return { blockers: [reason ? reason(planned) : planned.error], summary: '', effects: [], figures: {} };
  }
  const d = planned.close;
  return {
    blockers: [],
    summary: `Sign off ${d.month}: ${d.checks.length - d.needsYou.length} of ${d.checks.length} checks passed${d.needsYou.length ? `; open: ${d.needsYou.join(', ')}` : ''}.${planned.note ? ` Note: ${planned.note}` : ''} ${d.narrative}`,
    effects: [`The books lock through ${d.lastDay}; nothing dated on or before it can be posted or changed without unlocking.`, 'The close, its open items and the note are kept with the books.'],
    figures: { period: d.period, draftHash: d.draftHash, openItems: d.needsYou, lockThrough: d.lastDay },
  };
}

export function cashReadingPreview(state, args) {
  const planned = planCashReading(state, args);
  if (!planned.ok) {
    const reason = {
      INVALID_DATE: `${args.on} is not a date I can read.`,
      FUTURE_DATE: 'A balance can only be given for today or a day that has passed.',
      BALANCE_REQUIRED: 'Give the bank balance, the cash in hand, or both.',
      BAD_AMOUNT: 'The balance must be a number; cash in hand cannot be negative.',
    }[planned.error] || planned.error;
    return { blockers: [reason], summary: '', effects: [], figures: {} };
  }
  const { plan } = planned;
  return {
    blockers: [],
    summary: `On ${plan.on}: bank ${money(plan.bank)}, cash in hand ${money(plan.cash)}. MyCA had recorded bank ${money(plan.recordedBank)} and cash ${money(plan.recordedCash)}.`,
    effects: ['The cash forecast starts from these figures. Nothing is posted to your books.'],
    figures: { on: plan.on, bank: plan.bank, cash: plan.cash },
  };
}

const CA_REASONS = {
  NOTE_REQUIRED: 'Write what you want to ask.',
  NOTE_TOO_LONG: 'Keep it under 1,000 characters.',
  TEXT_REQUIRED: 'Write a reply.',
  TEXT_TOO_LONG: 'Keep it under 1,000 characters.',
  UNKNOWN_SUBJECT: 'That is not something MyCA can attach.',
  SUBJECT_NOT_FOUND: 'That is not in these books.',
  REQUEST_NOT_FOUND: 'That question is not here.',
  REQUEST_CLOSED: 'That question is closed.',
};

export function askPreview(state, args) {
  const planned = planAsk(state, args);
  if (!planned.ok) return { blockers: [CA_REASONS[planned.error] || planned.error], summary: '', effects: [], figures: {} };
  const { plan } = planned;
  return {
    blockers: [],
    summary: `Ask your CA about ${plan.title}: "${plan.note}"`,
    effects: [
      plan.context.facts.length ? `MyCA attaches: ${plan.context.facts.join('; ')}.` : 'Nothing is attached.',
      'Your CA sees it in MyCA once you have invited them. Nothing is sent outside MyCA.',
    ],
    figures: { title: plan.title },
  };
}

export function replyPreview(state, args) {
  const planned = planReply(state, args);
  if (!planned.ok) return { blockers: [CA_REASONS[planned.error] || planned.error], summary: '', effects: [], figures: {} };
  return { blockers: [], summary: `Reply on ${planned.request.title}: "${planned.text}"`, effects: [], figures: {} };
}

export function closePreview(state, args) {
  const request = (state.caRequests || []).find((item) => item.id === String(args.id || '').toUpperCase());
  if (!request) return { blockers: [CA_REASONS.REQUEST_NOT_FOUND], summary: '', effects: [], figures: {} };
  if (request.status === 'closed') return { blockers: [CA_REASONS.REQUEST_CLOSED], summary: '', effects: [], figures: {} };
  return { blockers: [], summary: `Close the question: ${request.title}.`, effects: [], figures: {} };
}

export function tallyPreview(state, args, csv, label) {
  const parsed = tally.ingest({ type: 'csv', content: csv }, { fileLabel: label });
  const rows = (parsed.rows || []).filter((r) => !r._blocking);
  const already = new Set([...(state.invoices || []), ...(state.purchases || [])].map((d) => d.id));
  const seen = rows.filter((r) => already.has(`TALLY-${r.voucherNo}`) || [...already].some((id) => id.endsWith(`-${r.voucherNo}`))).length;
  return {
    blockers: [],
    summary: `${label}: ${(parsed.rows || []).length} rows parsed, ${rows.length} postable${seen ? `, about ${seen} already in these books and will be skipped` : ''}. Vouchers with no readable GST rate are held back rather than taxed at a guess.`,
    effects: ['Sales and purchase vouchers post as invoices and bills; receipts and payments post to the ledger.', 'Rows already imported are skipped, so importing the same file twice changes nothing.'],
    figures: { rows: (parsed.rows || []).length, postable: rows.length },
  };
}

const BANK_REASONS = {
  OPENING_ALREADY_RECORDED: 'This account already has an opening balance.',
  OWNER_OR_CA_ONLY: 'The owner or the accountant records owner money.',
  DATE_IN_FUTURE: 'That date has not come yet.',
  DATE_TOO_OLD: 'That date is too far back; use the date the books start.',
  ENTRY_NOT_FOUND: 'That is not an opening balance or owner money entry here.',
  ALREADY_CORRECTED: 'That entry was already corrected.',
  CORRECT_FROM_BANK_LINE: 'That entry came from a statement line. Open the line again and match it the right way.',
  CA_ONLY: 'Only your CA marks these as checked.',
  NOTHING_TO_CHECK: 'Nothing is waiting for a check.',
  LINE_NOT_FOUND: 'That statement line is not in these books.',
  LINE_NOT_OPEN: 'That line is already matched, booked or ignored. Open it again first if that is wrong.',
  LINE_NOT_LINKED: 'That line is not matched to anything yet.',
  BOOKED_LINE: 'That line was booked and its entries are in the books; reverse them first.',
  BAD_KIND: 'A line can be matched to the books, booked as a receipt, payment, expense, bank charge, interest, transfer or money the owner put in or took out, or ignored.',
  TRANSFER_NOT_FOUND: 'No entry in the books matches that line.',
  SIDE_MISMATCH: 'That does not fit the way the money moved on this line.',
  AMOUNT_MISMATCH: 'The entry in the books is for a different amount.',
  RECEIPT_UNALLOCATED: 'The customer has less open on invoices than this line; raise the invoice first or record the receipt by hand.',
  PAYMENT_UNALLOCATED: 'The supplier has less open on bills than this line; enter the bill first or record the payment by hand.',
  PARTY_NOT_FOUND: 'I do not know a customer or supplier by that name.',
  PARTY_REQUIRED: 'Say who the money is from or to.',
  INVOICE_NOT_FOUND: 'There is no invoice by that id.',
  INVOICE_CANCELLED: 'That invoice is cancelled.',
  BILL_NOT_FOUND: 'There is no bill by that id.',
  BILL_PAID: 'That bill is already paid.',
  BEFORE_BILL: 'The line is dated before the bill.',
  BEFORE_INVOICE: 'The line is dated before the invoice; record an advance by hand instead.',
  OVERPAYMENT: 'That is more than is owed.',
  HEAD_REQUIRED: 'Say which expense head; nothing is guessed.',
  UNKNOWN_HEAD: 'That is not an expense head I know.',
  OTHER_ACCOUNT_REQUIRED: 'Say which of your own accounts the other side is.',
  ACCOUNT_NOT_FOUND: 'That is not one of your own accounts. Add it first.',
  SAME_ACCOUNT: 'Both sides are the same account.',
  BAD_AMOUNT: 'The amount has to be more than zero.',
  INVALID_DATE: 'That is not a date I can read.',
  PERIOD_LOCKED: 'That date is inside the locked period.',
  INSUFFICIENT_CASH: 'There is not that much cash in hand.',
  RULE_NOT_FOUND: 'There is no bank rule by that id.',
  BAD_SIDE: 'A rule applies to money in, money out or any.',
  MATCH_REQUIRED: 'Say what the narration must contain for the rule to apply.',
  BAD_PATTERN: 'That pattern is not a regular expression I can run.',
  BAD_RANGE: 'The smallest amount is more than the largest.',
  LABEL_REQUIRED: 'Give the account a name.',
  LABEL_TAKEN: 'An account by that name already exists.',
  BUILT_IN_ACCOUNT: 'Cash (1001) and Bank (1002) are built in and cannot be changed.',
  KIND_FIXED: 'An account keeps its kind; add a new one for a different kind.',
  BAD_ACCOUNT_NUMBER: 'An account number is 4 to 18 digits; only the last four are kept.',
  BAD_IFSC: 'An IFSC is four letters, a zero and six characters, for example HDFC0001234.',
  NO_FREE_ACCOUNT: 'All own-account ids from 1003 to 1099 are taken.',
  OWNER_ONLY: 'Only the owner can add or change own accounts.',
  NOT_A_CHARGE: 'That line does not read as a bank charge or interest.',
  LEDGER_REJECT: 'The ledger refused the entry, so nothing was changed.',
};

function bankBlocked(error, hint = '') {
  return { blockers: [[BANK_REASONS[error] || String(error), hint].filter(Boolean).join(' ')], summary: '', effects: [], figures: {} };
}

function lineAmountWords(line) {
  return line.in ? `${money(line.in)} in` : `${money(line.out)} out`;
}

function matchSummary(line, plan) {
  const amount = lineAmountWords(line);
  if (plan.kind === 'ignore') return `Ignore ${line.id} (${amount}); it stays on the statement with no entry in the books.`;
  if (plan.kind === 'books' || (plan.kind === 'transfer' && plan.link)) return `Link ${line.id} (${amount}) to ${docWords(plan.movement).toLowerCase()} of ${money(plan.movement.amount)} dated ${plan.movement.date}; nothing new is posted.`;
  if (plan.kind === 'receipt') return `Book ${line.id}: ${money(amountOf(line))} received from ${plan.partyName} against ${plan.allocations.map((part) => `${part.invoiceId} (${money(part.amount)})`).join(', ')}.`;
  if (plan.kind === 'payment') return `Book ${line.id}: ${money(amountOf(line))} paid to ${plan.partyName} against ${plan.allocations.map((part) => `${part.billId} (${money(part.amount)})`).join(', ')}.`;
  if (plan.kind === 'interest') return `Book ${line.id}: ${money(plan.amount)} as interest income (4100).`;
  if (plan.kind === 'owner') return `Book ${line.id}: ${money(plan.amount)} as ${plan.ownerKind === 'out' ? 'money the owner took out (drawings)' : plan.ownerKind === 'loan' ? 'a loan from the owner' : 'money the owner put in (capital)'}.`;
  if (plan.kind === 'transfer') return `Post a transfer of ${money(plan.transfer.amount)} ${sideOf(line) === 'in' ? `from ${plan.other.label} into this account` : `from this account to ${plan.other.label}`} for ${line.id}.`;
  return `Book ${line.id}: ${money(plan.expense.amount)} as ${plan.headName} (${plan.head}) paid from the bank.`;
}

export function matchPreview(state, args) {
  const line = findBankLine(state, args.lineId);
  if (!line) return bankBlocked('LINE_NOT_FOUND');
  const planned = planMatch(state, line, args);
  if (!planned.ok) return bankBlocked(planned.error, planned.hint);
  const effects = ['The statement line is settled and is not suggested again.'];
  if (args.remember === true) effects.push(ruleFromMatch(line, planned.plan, args).words);
  return { blockers: [], summary: matchSummary(line, planned.plan), effects, figures: { lineId: line.id, amount: amountOf(line), kind: planned.plan.kind } };
}

export function unmatchPreview(state, args) {
  const line = findBankLine(state, args.lineId);
  if (!line) return bankBlocked('LINE_NOT_FOUND');
  if (line.status === 'unmatched') return bankBlocked('LINE_NOT_LINKED');
  if (line.status === 'booked' && line.match?.kind !== 'owner') return bankBlocked('BOOKED_LINE');
  if (line.status === 'booked') {
    const planned = planReverseLineEntries(state, line.id);
    if (!planned.ok) return bankBlocked(planned.error, planned.hint);
    return { blockers: [], summary: `Open ${line.id} (${lineAmountWords(line)}) again and take back ${planned.entries.map((entry) => `${entry.id} (${money(entry.amount)})`).join(', ') || 'its owner entry'}.`, effects: ['The owner entry is reversed with a new entry dated today. Both stay in the history, and the line goes back to the open list so you can match it the right way.'], figures: {} };
  }
  return { blockers: [], summary: `Open ${line.id} (${lineAmountWords(line)}) again; its link to ${line.match?.id || 'the books'} is removed and nothing in the books changes.`, effects: ['The line goes back to the open list with fresh suggestions.'], figures: { lineId: line.id } };
}

export function chargesPreview(state, args) {
  const planned = planBankCharges(state, args);
  if (!planned.ok) return bankBlocked(planned.error);
  const { items, skipped } = planned.plan;
  if (!items.length) return { blockers: ['No open statement line reads as a bank charge or as interest.'], summary: '', effects: [], figures: { skipped: skipped.length } };
  const charges = items.filter((item) => item.plan.kind === 'charge');
  const interest = items.filter((item) => item.plan.kind === 'interest');
  const sum = (list) => list.reduce((total, item) => total + amountOf(item.line), 0);
  const parts = [];
  if (charges.length) parts.push(`${charges.length} ${charges.length === 1 ? 'line' : 'lines'} of bank charges, ${money(sum(charges))}, to 5180 Bank charges`);
  if (interest.length) parts.push(`${interest.length} ${interest.length === 1 ? 'line' : 'lines'} of interest, ${money(sum(interest))}, to 4100 Interest income`);
  const left = skipped.filter((item) => item.reason === 'NOT_A_CHARGE').length;
  return {
    blockers: [],
    summary: `Book ${parts.join(' and ')}.`,
    effects: ['Each line posts on its own statement date against the bank.', ...(left ? [`${left} other open ${left === 1 ? 'line is' : 'lines are'} left alone because ${left === 1 ? 'it does' : 'they do'} not read as a charge or interest.`] : [])],
    figures: { charges: sum(charges), interest: sum(interest), lines: items.length },
  };
}

export function addRulePreview(state, args) {
  const planned = planBankRule(state, args);
  if (!planned.ok) return bankBlocked(planned.error, planned.hint);
  const rule = { id: 'A new rule', ...planned.plan, hits: 0 };
  const open = linesOf(state).filter((line) => line.status === 'unmatched' && ruleMatches(rule, line));
  const now = args.applyNow === false ? 'It is not applied to open lines now.' : open.length ? `It fits ${open.length} open ${open.length === 1 ? 'line' : 'lines'} now, which will be booked.` : 'No open line fits it now.';
  return { blockers: [], summary: `Save ${ruleWords(rule, money).replace(/^A new rule: /, 'a rule: ')}. ${now}`, effects: ['Every later import applies it before anything is guessed.', 'Rules apply in id order; the first one that fits wins.'], figures: { matches: open.length } };
}

export function removeRulePreview(state, args) {
  const rule = rulesOf(state).find((item) => item.id === String(args.id || '').trim().toUpperCase());
  if (!rule) return bankBlocked('RULE_NOT_FOUND');
  return { blockers: [], summary: `Remove ${ruleWords(rule, money)}. Lines it already booked stay as they are.`, effects: ['Later imports no longer apply it.'], figures: { hits: Number(rule.hits || 0) } };
}

export function runRulesPreview(state, args) {
  if (!rulesOf(state).length) return { blockers: ['There are no bank rules yet.'], summary: '', effects: [], figures: {} };
  const dry = runBankRules(state, { account: args.account, dryRun: true });
  if (!dry.ok) return bankBlocked(dry.error);
  return {
    blockers: [],
    summary: `${dry.made.length} open ${dry.made.length === 1 ? 'line' : 'lines'} will be booked by your rules${dry.failed.length ? `, ${dry.failed.length} cannot be` : ''}, ${dry.left} ${dry.left === 1 ? 'stays' : 'stay'} open.`,
    effects: args.dryRun ? ['Dry run: nothing is booked.'] : ['Each booked line posts on its statement date.'],
    figures: { made: dry.made.length, failed: dry.failed.length, left: dry.left },
  };
}

export function setAccountPreview(state, args) {
  const planned = planBankAccount(state, args);
  if (!planned.ok) return bankBlocked(planned.error);
  const { plan } = planned;
  const extra = [plan.kind, plan.maskedNumber, plan.ifsc].filter(Boolean).join(', ');
  return {
    blockers: [],
    summary: plan.existing ? `Rename ${plan.existing.label} (${plan.id}) to ${plan.label}.` : `Add ${plan.label} (${plan.id}${extra ? `, ${extra}` : ''}).`,
    effects: plan.existing ? ['The balance and every entry stay as they are.'] : ['A ledger account is opened; its statements import with account set to its id or name.'],
    figures: { id: plan.id },
  };
}

export function transferPreview(state, args) {
  const planned = planTransfer(state, args);
  if (!planned.ok) return bankBlocked(planned.error);
  const { plan } = planned;
  return { blockers: [], summary: `Move ${money(plan.amount)} from ${plan.from.label} to ${plan.to.label} on ${plan.date}${plan.reference ? ` (${plan.reference})` : ''}.`, effects: ['One contra entry is posted; statement lines on both sides link to it.'], figures: { amount: plan.amount } };
}

export function openingBalancePreview(state, args) {
  const planned = planOpeningBalance(state, args);
  if (!planned.ok) return bankBlocked(planned.error, planned.hint);
  const { plan } = planned;
  return { blockers: [], summary: `Record ${money(plan.amount)} as what ${plan.account.label} held on ${plan.date}.`, effects: ['It posts against Opening balance equity, once for this account.', 'It is marked as waiting for your CA\'s check.'], figures: { amount: plan.amount } };
}

export function correctOwnerEntryPreview(state, args) {
  const planned = planCorrection(state, args);
  if (!planned.ok) return bankBlocked(planned.error, planned.hint);
  const { old, plan } = planned;
  return { blockers: [], summary: `Correct ${old.id}: reverse ${money(old.amount)} dated ${old.date} and record ${money(plan.amount)} dated ${plan.date} through ${plan.account.label}.`, effects: ['The old entry stays in the history, marked as reversed.', 'The new entry waits for your CA\'s check.'], figures: { amount: plan.amount } };
}

export function checkOwnerEntriesPreview(state, args) {
  const waiting = (state.ownerEntries || []).filter((entry) => entry.caCheck === 'waiting' && !entry.reversed);
  const actor = state?.__actor;
  if (actor && actor.userId && actor.role !== 'partner') return bankBlocked('CA_ONLY', 'Only your CA marks these as checked.');
  const everything = !args.id || String(args.id).trim().toLowerCase() === 'all';
  const one = !everything ? (state.ownerEntries || []).find((entry) => entry.id.toUpperCase() === String(args.id).trim().toUpperCase()) : null;
  if (!everything && !one) return bankBlocked('ENTRY_NOT_FOUND', `${args.id} is not an opening balance or owner money entry here.`);
  const count = one ? 1 : waiting.length;
  if (!count) return bankBlocked('NOTHING_TO_CHECK', 'Nothing is waiting for a check.');
  return { blockers: [], summary: one ? `Mark ${one.id} (${money(one.amount)}, ${one.date}) as checked.` : `Mark ${count} ${count === 1 ? 'entry' : 'entries'} as checked.`, effects: ['Nothing is posted. It only records that the CA has looked at them.'], figures: { entries: count } };
}

export function ownerMoneyPreview(state, args) {
  const planned = planOwnerMoney(state, args);
  if (!planned.ok) return bankBlocked(planned.error, planned.hint);
  const { plan } = planned;
  const what = plan.kind === 'in' ? 'put in by the owner as capital' : plan.kind === 'loan' ? 'lent to the business by the owner' : 'taken out by the owner as drawings';
  return { blockers: [], summary: `Record ${money(plan.amount)} ${what}, through ${plan.account.label} on ${plan.date}.`, effects: [plan.kind === 'out' ? `${plan.account.label} goes down and Owner drawings goes up.` : `${plan.account.label} goes up and ${plan.kind === 'loan' ? 'Loan from owner' : 'Capital'} goes up.`, 'It is marked as waiting for your CA\'s check.'], figures: { amount: plan.amount } };
}

export function bankPreview(state, args) {
  const aa = aaBankFeed(args);
  if (aa && !aa.ok) return { blockers: [`${aa.error}: ${aa.hint || 'the Account Aggregator file could not be read'}`], summary: 'Account Aggregator data could not be read.', effects: [], figures: {} };
  const parsed = bank.ingest(aa ? aa.feed : { type: args.type || 'csv', content: args.content }, { fileLabel: args.fileName || 'bank' });
  const rows = (parsed.rows || []).filter((r) => !r._blocking && r.type !== 'balance-only');
  const account = accountFor(state, args.account);
  const counts = account ? previewStatementLines(state, rows, { account: account.id }) : { existing: 0, toLink: 0, byRules: 0, rest: 0, transfers: 0 };
  const hold = args.post === 'hold';
  const plan = `${counts.toLink} ${counts.toLink === 1 ? 'line is' : 'lines are'} already in the books and will be linked, ${counts.byRules} ${counts.byRules === 1 ? 'is' : 'are'} covered by your rules, ${counts.rest} will ${hold ? 'wait for you to match' : 'be posted to guessed heads'}${counts.existing ? `, ${counts.existing} ${counts.existing === 1 ? 'was' : 'were'} imported before` : ''}.`;
  return {
    blockers: [...(account ? [] : [`There is no own account called "${args.account}". Add it first.`]), ...(rows.length ? [] : ["This doesn't look like a bank statement. No rows could be read from it, so nothing would be imported."])],
    summary: `${aa ? `Account Aggregator data (${aa.accounts.map((a) => a.maskedAccNumber || 'account').join(', ')})` : 'Bank statement'}: ${(parsed.rows || []).length} rows parsed, ${rows.length} postable${parsed.ok === false ? ' (the running balance does not tie — check the statement)' : ''}. ${plan}`,
    effects: [hold ? 'Nothing is posted to a guessed head; every open line waits on the bank reconciliation.' : 'Lines nothing else explains post against bank with the classified account.', 'Rows already imported are recognised and skipped.'],
    figures: { rows: (parsed.rows || []).length, postable: rows.length, tied: parsed.ok !== false, ...counts },
  };
}

export function zohoPreview(state, args) {
  const parsed = parseZohoBooksCsv(args.csv);
  const existing = new Set((state.invoices || []).map((i) => i.id));
  const dup = parsed.invoices.filter((i) => existing.has(i.id)).length;
  const noRate = parsed.invoices.filter((i) => i.lines.some((l) => l.gstRate == null)).length;
  return {
    blockers: parsed.meta?.error ? [`The file could not be read: ${parsed.meta.error}.`] : [],
    summary: `Zoho Books: ${parsed.invoices.length} invoices parsed${dup ? `, ${dup} already booked` : ''}${noRate ? `, ${noRate} with no tax rate and so held back` : ''}.`,
    effects: ['Each new invoice posts to the ledger and GSTR-1.'],
    figures: { invoices: parsed.invoices.length, duplicates: dup, missingRate: noRate },
  };
}

export function inventoryValuationPreview(state, args) {
  const planned = planInventoryValuation(state, args);
  if (!planned.ok) {
    const reason = { INVALID_DATE: 'That is not a date I can read.', FUTURE_DATE: 'That date has not come yet.', PERIOD_LOCKED: `That date is in a locked period (through ${planned.lockThrough}).`, NOT_AFTER_LAST: `The last valuation is dated ${planned.lastAsOf}; the next must be after it.`, NO_STOCK: 'Record stock and SKU costs first; nothing is on hand to value.' }[planned.error] || planned.error;
    return { blockers: [reason], summary: '', effects: [], figures: {} };
  }
  const { plan } = planned;
  return {
    blockers: [],
    summary: `Inventory at ${plan.asOf}: ${money(plan.value)} across ${plan.lines.length === 1 ? '1 SKU' : `${plan.lines.length} SKUs`} at ${plan.method ? `${plan.methodWords} cost` : 'recorded cost'}${plan.previousAsOf ? `, ${money(plan.before)} posted on ${plan.previousAsOf}` : ''}; change ${money(plan.delta)}.`,
    effects: [
      plan.delta > 0 ? `${money(plan.delta)} goes into Inventory against Change in inventory, so cost of goods this period falls by that much.` : plan.delta < 0 ? `${money(-plan.delta)} comes out of Inventory, so cost of goods this period rises by that much.` : 'Nothing posts; the value is unchanged.',
      ...(plan.uncosted.length ? [`Left out, no cost set: ${plan.uncosted.map((row) => `${row.sku} (${row.qty})`).join(', ')}. Set their costs and value again for the full figure.`] : []),
    ],
    figures: { value: plan.value, delta: plan.delta },
  };
}

export function skuCostPreview(state, args) {
  const planned = planSkuCost(state, args);
  if (!planned.ok) return { blockers: [{ SKU_REQUIRED: 'Say which SKU.', BAD_AMOUNT: 'The cost is zero or more per unit.', BAD_RATE: 'A GST rate is 0 to 28.', NOTHING_TO_CHANGE: 'Give a cost, a name, an HSN, a GST rate, a barcode, a selling price, a unit or a reorder level.', BAD_UNIT: planned.hint, BAD_QTY: planned.hint, BAD_BARCODE: 'A barcode is 4 to 32 letters or digits.', BARCODE_IN_USE: 'Another item already has this barcode.', INVALID_DATE: 'That is not a date I can read.' }[planned.error] || planned.error], summary: '', effects: [], figures: {} };
  const { plan } = planned;
  return {
    blockers: [],
    summary: `${plan.sku}${plan.next.name ? ` (${plan.next.name})` : ''}: cost ${plan.next.cost == null ? 'not set' : money(plan.next.cost)} per unit${plan.next.price != null ? `, sells at ${money(plan.next.price)}` : ''}${plan.next.gstRate != null ? `, GST ${plan.next.gstRate}%` : ''}${plan.next.barcode ? `, barcode ${plan.next.barcode}` : ''}${plan.next.unit ? `, unit ${plan.next.unit}` : ''}${plan.next.reorderLevel != null ? `, reorder at ${plan.next.reorderLevel}` : ''}${plan.before?.cost != null && plan.before.cost !== plan.next.cost ? ` (was ${money(plan.before.cost)})` : ''}.`,
    effects: ['Margins and stock values use it from now; nothing posts to the ledger.'],
    figures: { cost: plan.next.cost },
  };
}

export function skuCostsImportPreview(state, args) {
  const parsed = parseSkuCostsCsv(args.csv || '');
  if (!parsed.ok) return { blockers: [parsed.error === 'NO_HEADER' ? `The sheet needs ${parsed.need}.` : 'The sheet has no SKU rows I can read.'], summary: '', effects: [], figures: {} };
  return {
    blockers: [],
    summary: `SKU costs: ${parsed.lines.length === 1 ? '1 SKU' : `${parsed.lines.length} SKUs`} read${parsed.held.length ? `; ${parsed.held.length} rows held back` : ''}.`,
    effects: ['Later rows for the same SKU replace earlier ones; margins and stock values use them from now.'],
    figures: { skus: parsed.lines.length },
  };
}

export function channelIdentityPreview(state, args) {
  const planned = planChannelIdentity(state, args);
  if (!planned.ok) return { blockers: [{ BAD_CHANNEL: 'Say which marketplace.', BAD_GSTIN: 'That is not a valid GSTIN.', BAD_TAN: 'A TAN is four letters, five digits and a letter.', NOTHING_TO_CHANGE: 'Give the GSTIN, the TAN or a name.' }[planned.error] || planned.error], summary: '', effects: [], figures: {} };
  const { plan } = planned;
  return { blockers: [], summary: `${plan.channel}: ${[plan.next.gstin ? `GSTIN ${plan.next.gstin}` : '', plan.next.tan ? `TAN ${plan.next.tan}` : '', plan.next.name || ''].filter(Boolean).join(', ')}.`, effects: ['The TCS statement and Form 26AS match this channel by number from now.'], figures: {} };
}

export function stockTransferPreview(state, args) {
  const planned = planStockTransfer(state, args);
  if (!planned.ok) {
    const reason = { SKU_REQUIRED: 'Say which SKU.', BAD_QTY: 'A quantity is a number above zero.', UNKNOWN_REGISTRATION: `${planned.gstin} is not a registration of this business.`, SAME_REGISTRATION: 'Both ends are the same registration; record the stock at its new location instead.', REGISTRATION_RETIRED: 'That registration is retired.', INVALID_DATE: 'That is not a date I can read.', COST_REQUIRED: 'Set the SKU cost first, or give a unit value; transfers go at cost by default.', RATE_REQUIRED: 'Say the GST rate of the goods, or set it on the SKU.', BAD_AMOUNT: 'The unit value must be zero or more.' }[planned.error] || planned.error;
    return { blockers: [reason], summary: '', effects: [], figures: {} };
  }
  const { plan } = planned;
  const tax = Math.round(plan.taxable * plan.gstRate) / 100;
  return {
    blockers: [],
    summary: `Transfer ${plan.qty} of ${plan.sku} from ${plan.from.label} (${plan.from.gstin}) to ${plan.to.label} (${plan.to.gstin}) on ${plan.date} ${plan.atCost ? 'at cost' : 'at the stated value'}: ${money(plan.taxable)} plus IGST ${money(tax)}.`,
    effects: ['A transfer invoice posts under the sending registration and a bill with input credit under the receiving one; the two are settled by contra, so nothing is owed.', 'The stock moves between the two locations.', 'If the goods are above the e-way bill limit, the invoice will say an e-way bill is needed.'],
    figures: { taxable: plan.taxable, tax, qty: plan.qty },
  };
}

const STOCK_REASONS = { SKU_REQUIRED: 'Say which SKU.', BAD_QTY: 'A quantity is a number other than zero.', INVALID_DATE: 'That is not a date I can read.', UNKNOWN_BATCH: 'No stock of that batch has come in.' };

export function stockPreview(state, args) {
  const planned = planStock(state, args);
  if (!planned.ok) return { blockers: [STOCK_REASONS[planned.error] || planned.hint || planned.error], summary: '', effects: [], figures: {} };
  const { plan } = planned;
  const unit = state.skus?.[plan.sku]?.unit ? ` ${state.skus[plan.sku].unit}` : '';
  const summary = plan.toLocation
    ? `Move ${plan.qty}${unit} of ${plan.sku} from ${plan.location} to ${plan.toLocation}${args.date ? ` on ${plan.date}` : ''}.`
    : `${plan.qty > 0 ? `Stock in: ${plan.qty}` : `Stock out: ${-plan.qty}`}${unit} of ${plan.sku} at ${plan.location}${args.date ? ` on ${plan.date}` : ''}${plan.unitCost != null ? ` at ${money(plan.unitCost)} each` : ''}${plan.batch ? `, batch ${plan.batch}` : ''}${plan.expiry ? `, expiry ${plan.expiry}` : ''}.`;
  return {
    blockers: [],
    summary,
    effects: [...plan.warnings.map(warningWords), 'Only the stock count changes; nothing posts to the ledger.'],
    figures: { qty: plan.qty, sku: plan.sku, location: plan.location },
  };
}

export function costingMethodPreview(state, args) {
  const planned = planCostingMethod(state, args);
  if (!planned.ok) {
    const reason = { METHOD_REQUIRED: 'Say FIFO or weighted average.', METHOD_NOT_ALLOWED: `${String(args.method || '').toUpperCase()} is not allowed: ${COSTING_BASIS}`, ALREADY_SET: `Inventory is already costed by ${COSTING_WORDS[planned.method]}.`, REASON_REQUIRED: planned.hint }[planned.error] || planned.error;
    return { blockers: [reason], summary: '', effects: [], figures: {} };
  }
  const { plan } = planned;
  return {
    blockers: [],
    summary: `Cost inventory by ${COSTING_WORDS[plan.method]} from ${plan.on}${plan.previous ? `, in place of ${COSTING_WORDS[plan.previous]}` : ''}.`,
    effects: [
      'Stock already on hand stays at its recorded cost as the opening lot; each stock-in from now carries its own cost.',
      `Stock values, cost of goods, SKU margins and the next inventory valuation use ${COSTING_WORDS[plan.method]}.`,
      plan.previous ? `This is a change of accounting policy (reason: ${plan.reason}); it is kept in the audit trail and should be disclosed in the accounts.` : 'Choose once: a later change needs a reason and is kept in the audit trail.',
      COSTING_BASIS,
    ],
    figures: {},
  };
}

export function ordersPreview(state, args) {
  const planned = planOrderImport(state, args);
  if (!planned.ok) {
    const reason = planned.error === 'NO_HEADER' ? `The file needs ${planned.parsed.need}.` : planned.error === 'EMPTY' || planned.error === 'NO_ROWS' ? 'The file has no order rows I can read.' : `The file could not be read: ${planned.error}.`;
    return { blockers: [reason], summary: '', effects: [], figures: {} };
  }
  const reasons = {};
  for (const row of planned.skipped) reasons[row.reason] = (reasons[row.reason] || 0) + 1;
  const words = { exists: 'already in the books', return_exists: 'returns already recorded', ORDER_NOT_FOUND: 'returns for orders not in the books', STATE_UNKNOWN: 'rows with a delivery state I cannot place', RATE_REQUIRED: 'rows with no GST rate', INVALID_DATE: 'rows with a date I cannot read', BAD_AMOUNT: 'rows with an amount I cannot read', PERIOD_LOCKED: 'in a locked period', ORDER_ID_REQUIRED: 'rows with no order id', TOO_MANY_ROWS: 'rows beyond the 5,000 an import takes' };
  const held = Object.entries(reasons).map(([reason, count]) => `${count} ${words[reason] || reason}`);
  const taxable = planned.ready.reduce((sum, day) => sum + day.taxable, 0);
  const states = new Set(planned.ready.map((day) => day.state));
  const name = planned.channel === 'marketplace' ? 'Marketplace' : planned.channel[0].toUpperCase() + planned.channel.slice(1);
  const effects = [`Each day and delivery state posts as one invoice to "${name} customers" with a line per GST rate, so GSTR-1 shows them under B2CS by state.`];
  if (planned.returns.length) effects.push(`${planned.returns.length === 1 ? '1 return posts' : `${planned.returns.length} returns post`} as credit notes against the orders they reverse.`);
  effects.push('Nothing is received yet; the next settlement from this channel settles these invoices and books the fees, TCS and TDS.');
  return {
    blockers: planned.ready.length || planned.returns.length ? [] : [`Every row was held back${held.length ? `: ${held.join('; ')}` : ''}; nothing to post.`],
    summary: `${name} orders: ${planned.parsed.orders === 1 ? '1 order' : `${planned.parsed.orders} orders`} over ${planned.ready.length === 1 ? '1 day-and-state invoice' : `${planned.ready.length} day-and-state invoices`} across ${states.size === 1 ? '1 state' : `${states.size} states`}, taxable ${money(taxable)}${planned.returns.length ? `, ${planned.returns.length === 1 ? '1 return' : `${planned.returns.length} returns`}` : ''}${held.length ? `; held back: ${held.join('; ')}` : ''}.`,
    effects,
    figures: { orders: planned.parsed.orders, invoices: planned.ready.length, returns: planned.returns.length, taxable: Math.round(taxable * 100) / 100, heldBack: planned.skipped.length },
  };
}

export function settlementPreview(state, args) {
  const planned = planSettlement(state, args);
  if (!planned.ok) {
    const reason = planned.error === 'NO_HEADER' ? `The file needs ${planned.parsed.need}.` : planned.error === 'SETTLEMENT_EXISTS' ? `This settlement is already in the books as ${planned.id}.` : planned.error === 'EMPTY' || planned.error === 'NO_ROWS' ? 'The file has no settlement rows I can read.' : `The file could not be read: ${planned.error}.`;
    return { blockers: [reason], summary: '', effects: [], figures: {} };
  }
  const { plan } = planned;
  const settles = settlementInvoices(state, plan);
  const effects = [settles.length
    ? `It settles ${settles.length === 1 ? '1 marketplace invoice' : `${settles.length} marketplace invoices`} in the books: the payout goes to the bank, fees and penalties to Marketplace fees, TCS and TDS 194-O to receivables to claim; any shortfall stays outstanding on the channel.`
    : 'None of these orders is in the books yet, so nothing posts to the ledger: the settlement is recorded with its figures. Import the order report first to have it settle the sales.'];
  if (plan.status === 'short') effects.push(`The shortfall of ${money(plan.shortfall)} becomes an exception to take up with the marketplace.`);
  if (plan.status === 'unmatched') effects.push('No bank credit of this amount is in the books yet; it stays an exception until the statement with it is imported, or say "import settlement, bank received <amount>".');
  if (plan.penalties.length) effects.push(`${plan.penalties.length === 1 ? '1 penalty' : `${plan.penalties.length} penalties`} totalling ${money(-plan.totals.penalty)} become exceptions with their order ids.`);
  if (plan.totals.tcs || plan.totals.tds) effects.push(`TCS ${money(-plan.totals.tcs)} and TDS 194-O ${money(-plan.totals.tds)} are recorded as credits to claim.`);
  if (plan.held.length) effects.push(`${plan.held.length} rows with an amount I cannot read were skipped.`);
  return {
    blockers: [],
    summary: settlementWords(plan, money),
    effects,
    figures: { expected: plan.expected, paid: plan.paid, shortfall: plan.shortfall, orders: plan.orders, status: plan.status },
  };
}

export function posImportPreview(state, args) {
  const plan = planPosImport(state, args);
  if (!plan.ok) return { blockers: [plan.error === 'NO_HEADER' ? `The file needs ${plan.parsed.need}.` : `The file could not be read: ${plan.error}.`], summary: '', effects: [], figures: {} };
  const reasons = {};
  for (const row of plan.skipped) reasons[row.reason] = (reasons[row.reason] || 0) + 1;
  const words = { exists: 'already imported', tax_differs: 'whose GST in the file differs from the rate', RATE_REQUIRED: 'rows with no GST rate', INVALID_DATE: 'rows with a date I cannot read', BAD_AMOUNT: 'rows with an amount I cannot read', PERIOD_LOCKED: 'in a locked period', day_has_held_rows: 'whole days held because one of their rows is held' };
  const held = Object.entries(reasons).map(([reason, count]) => `${count} ${words[reason] || reason}`);
  const total = plan.ready.reduce((sum, item) => sum + item.taxable + item.tax, 0);
  return {
    blockers: [],
    summary: `Counter sales: ${plan.parsed.count === 1 ? '1 day' : `${plan.parsed.count} days`} read, ${plan.ready.length} ready to post${plan.ready.length ? ` totalling ${money(total)}` : ''}${held.length ? `; held back: ${held.join('; ')}` : ''}.`,
    effects: ['Each day posts as one walk-in invoice with a line per GST rate, so GSTR-1 shows it under B2CS by rate.', 'Nothing is matched to a customer; these are counter sales to unregistered buyers.'],
    figures: { days: plan.parsed.count, ready: plan.ready.length, heldBack: plan.skipped.length },
  };
}

export function xmlPreview(state, args) {
  const converted = tallyXmlToDayBookCsv(args.xml);
  if (!converted.ok) return { blockers: [converted.error], summary: 'The XML could not be read.', effects: [], figures: {} };
  return tallyPreview(state, args, converted.csv, `Tally XML (${converted.count} vouchers)`);
}

const DECISION_WORD = { waive: 'Waive', resolve: 'Resolve', assign: 'Assign', reopen: 'Reopen' };

export function exceptionPreview(state, args) {
  refreshQueueNow(state);
  const entry = (state.exceptions || []).find((e) => e.id === args.id);
  if (!entry) return { blockers: [`${args.id} is not in the queue.`], summary: '', effects: [], figures: {} };
  const reason = String(args.note || '').trim();
  const blockers = [];
  if ((args.decision === 'waive' || args.decision === 'resolve') && !reason) {
    blockers.push('Say why, in a note; the reason is part of the audit trail.');
  }
  if (args.decision === 'assign' && !String(args.owner || '').trim()) blockers.push('Name the person it is assigned to.');
  return {
    blockers,
    summary: `${DECISION_WORD[args.decision] || args.decision} ${entry.id}: ${entry.title} (${entry.severity}, ${money(entry.moneyAtRisk)} at risk).`,
    effects: args.decision === 'waive'
      ? ['The exception stays in the books as waived, with your reason and your name against it.', 'It will not come back to the open queue while it is still detected.']
      : ['The queue is updated and the decision is written to the audit trail.'],
    figures: { severity: entry.severity, moneyAtRisk: entry.moneyAtRisk },
  };
}

const STORE_REASONS = {
  INDIA_ONLY: 'The online store is for businesses in India.',
  BAD_FLAG: 'Say yes or no.',
  BAD_WHATSAPP: 'The WhatsApp number must be a 10-digit Indian mobile number.',
  BAD_SLUG: 'A store link name is 3 to 40 lowercase letters, digits and single hyphens, starting and ending with a letter or digit.',
  SLUG_RESERVED: 'That link name is kept for MyCA. Choose another.',
  STORE_NAME_REQUIRED: 'Give the store a name.',
  WHATSAPP_REQUIRED: 'Give the WhatsApp number orders should go to before switching the store on.',
  NOTHING_TO_CHANGE: 'Nothing would change.',
  NO_ITEMS: 'Say which items to publish or hide.',
  TOO_MANY_ITEMS: 'Change at most 200 items at a time.',
  SKU_REQUIRED: 'Say which item.',
  SKU_NOT_FOUND: 'That item is not saved yet. Save it with its name, price and GST rate first.',
  DUPLICATE_SKU: 'An item is listed twice.',
  ORDER_NOT_FOUND: 'There is no store order with that number.',
  BAD_ACTION: 'Accept, decline or mark the order fulfilled.',
  ORDER_CLOSED: 'That order is already closed.',
  ORDER_ALREADY_ANSWERED: 'That order was already answered.',
  PRICE_REQUIRED: 'An item in the order has no selling price or GST rate. Set it first.',
};

function storeBlocked(planned) {
  return { blockers: [planned.hint || STORE_REASONS[planned.error] || planned.error], summary: '', effects: [], figures: {} };
}

export function catalogueSettingsPreview(state, args) {
  const planned = planCatalogueSettings(state, args);
  if (!planned.ok) return storeBlocked(planned);
  const { next, slug } = planned.plan;
  const shows = [next.showPrices ? 'prices with GST' : 'no prices', next.showStock ? 'in stock or out of stock' : 'no stock', next.showGstin ? 'your GSTIN' : 'no GSTIN'].join(', ');
  return {
    blockers: [],
    summary: `Online store ${next.enabled ? 'on' : 'off'}: ${next.storeName}, link /s/${slug}, orders to WhatsApp ${next.whatsapp || 'not set'}; shows ${shows}.`,
    effects: [next.enabled ? 'Anyone with the link sees the published items. Costs, quantities and your books are never shown.' : 'The link stops working until you switch the store on again.', 'Nothing posts to your books.'],
    figures: {},
  };
}

export function catalogueItemsPreview(state, args) {
  const planned = planCatalogueItems(state, args);
  if (!planned.ok) return storeBlocked(planned);
  const { changes, published, hidden } = planned.plan;
  const names = changes.slice(0, 5).map((c) => `${c.name}${c.next.published ? '' : ' (hidden)'}`).join(', ');
  return {
    blockers: [],
    summary: `Online store: ${published} item${published === 1 ? '' : 's'} published, ${hidden} hidden: ${names}${changes.length > 5 ? ` and ${changes.length - 5} more` : ''}.`,
    effects: ['Buyers see the name, price with GST, category and description. Nothing posts to your books.'],
    figures: { published, hidden },
  };
}

export function storeOrderActionPreview(state, args) {
  const planned = planStoreOrderAction(state, args);
  if (!planned.ok) return storeBlocked(planned);
  if (planned.plan.bulk) {
    const { orders, fromPhone, skipped } = planned.plan;
    const ids = orders.map((order) => order.id);
    return {
      blockers: [],
      summary: `Decline ${ids.length} open order${ids.length === 1 ? '' : 's'}${fromPhone ? ` from ${fromPhone}` : ''}: ${ids.slice(0, 10).join(', ')}${ids.length > 10 ? ` and ${ids.length - 10} more` : ''}.`,
      effects: ['Nothing posts to your books.', ...(skipped ? [`${skipped} already answered ${skipped === 1 ? 'is' : 'are'} left as ${skipped === 1 ? 'it is' : 'they are'}.`] : [])],
      figures: { declined: ids.length },
    };
  }
  const { order, action, quote } = planned.plan;
  if (action === 'accept') {
    return {
      blockers: [],
      summary: `Accept ${order.id} from ${order.buyerName}: quote of ${money(quote.total)} (taxable ${money(quote.taxable)}) at today's saved prices.`,
      effects: ['A quote is made for the buyer; it posts nothing until it becomes an invoice.', 'GST is worked out as a sale within your state; change the quote if the buyer is in another state.', ...(loyaltySettings(state).enabled ? ['When it becomes an invoice it earns no loyalty points: the buyer name came from the public store and may not be your customer of that name. Once you know who it is, add them by hand with a loyalty points adjustment (loyalty_adjust).'] : [])],
      figures: { total: quote.total },
    };
  }
  return { blockers: [], summary: `${order.id} from ${order.buyerName}: ${action === 'decline' ? 'declined' : 'fulfilled'}.`, effects: ['Nothing posts to your books.'], figures: {} };
}
export function loyaltySettingsPreview(state, args) {
  const planned = planLoyaltySettings(state, args);
  if (!planned.ok) return { blockers: [planned.hint || planned.error], summary: '', effects: [], figures: {} };
  const { next, changed, firstTime } = planned.plan;
  return {
    blockers: [],
    summary: loyaltySettingsWords(next, money),
    effects: [
      firstTime ? 'These are the first loyalty settings for this business.' : `Changes: ${changed.length ? changed.join(', ') : 'nothing'}.`,
      'Points already earned keep the expiry date they were given; new rules apply to bills from now on.',
      'Points used on a bill are a discount on that bill: GST is charged on the lower value (CGST Act s.15(3)(a)).',
    ],
    figures: { ...next },
  };
}

export function loyaltyAdjustPreview(state, args) {
  const planned = planLoyaltyAdjust(state, args);
  if (!planned.ok) return { blockers: [planned.hint || planned.error], summary: '', effects: [], figures: {} };
  const { party, points, reason, date, expiresOn, balanceBefore, balanceAfter, settings } = planned.plan;
  return {
    blockers: [],
    summary: `${points > 0 ? `Add ${points}` : `Take away ${-points}`} loyalty ${Math.abs(points) === 1 ? 'point' : 'points'} ${points > 0 ? 'to' : 'from'} ${party.name} on ${date}: ${reason}.`,
    effects: [
      `${party.name} goes from ${balanceBefore} to ${balanceAfter} points (worth ${money(pointsValue(settings, balanceAfter))}).`,
      expiresOn ? `The added points expire on ${expiresOn}.` : points > 0 ? 'The added points never expire.' : 'The oldest points are taken first.',
      'Nothing posts to the ledger; the change is kept in the points book and the audit trail.',
    ],
    figures: { points, balanceBefore, balanceAfter },
  };
}

const UNIT_BLOCKS = { SKU_REQUIRED: 'Say which item.', UNKNOWN_SKU: 'I do not have that item yet. Save it with its price and unit first.', BAD_UNIT: 'Say the unit, for example BOX.', BAD_FACTOR: 'Say how many of the item\'s own unit make one, for example 12.', BASE_UNIT_REQUIRED: 'Give the item its own unit first (for example NOS).', SAME_AS_BASE: 'That is already the item\'s own unit.', TOO_MANY_UNITS: 'An item can carry at most 8 other units.', NOTHING_TO_CHANGE: 'That unit is not on the item.' };

export function itemUnitsPreview(state, args) {
  const planned = planItemUnits(state, args);
  if (!planned.ok) return { blockers: [UNIT_BLOCKS[planned.error] || planned.hint || planned.error], summary: '', effects: [], figures: {} };
  const { plan } = planned;
  return {
    blockers: [],
    summary: plan.removed ? `${plan.sku}: stop selling in ${plan.unit}` : `${plan.sku}: 1 ${plan.unit} = ${plan.perBase} ${plan.base}`,
    effects: [plan.removed ? `${plan.unit} comes off ${plan.sku}; existing bills are not changed.` : `Bills and purchases of ${plan.sku} in ${plan.unit} move ${plan.perBase} ${plan.base} of stock for each ${plan.unit}; the box price on a price list is worked out from the ${plan.base} price.`],
    figures: { perBase: plan.perBase },
  };
}

export function priceListPreview(state, args) {
  const planned = planPriceList(state, args);
  if (!planned.ok) return { blockers: [{ NAME_REQUIRED: 'Name the price list, for example Wholesale.', TOO_MANY_LISTS: 'There are already 50 price lists.', TOO_MANY_ROWS: 'At most 2,000 items in one go.', TOO_MANY_PARTIES: 'Too many customers on price lists.', NOTHING_TO_CHANGE: planned.hint || 'Nothing to change on this list.', NO_VALID_ROWS: 'None of those items are saved yet.' }[planned.error] || planned.error], summary: '', effects: [], figures: {} };
  const { plan } = planned;
  const effects = [];
  if (plan.created) effects.push(`New list ${plan.name}.`);
  effects.push(`${Object.keys(plan.prices).length} item price${Object.keys(plan.prices).length === 1 ? '' : 's'} on the list.`);
  if (plan.added.length) effects.push(`Billed from this list: ${plan.added.join(', ')}.`);
  if (plan.dropped.length) effects.push(`Taken off the list: ${plan.dropped.join(', ')}.`);
  if (plan.held.length) effects.push(`Skipped ${plan.held.length} row${plan.held.length === 1 ? '' : 's'} (item not saved or bad price): ${plan.held.slice(0, 5).map((row) => row.sku || '?').join(', ')}.`);
  effects.push('A line with no rate takes the list price; a rate you type always wins. Nothing posts to the ledger.');
  return { blockers: [], summary: `Price list ${plan.name}`, effects, figures: { items: Object.keys(plan.prices).length } };
}

export function priceListDeletePreview(state, args) {
  const name = String(args?.name || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const book = priceLists(state);
  if (!book.lists[`k:${name}`]) return { blockers: ['I do not have that price list.'], summary: '', effects: [], figures: {} };
  const users = Object.values(book.parties).filter((list) => list === name).length;
  return { blockers: [], summary: `Delete price list ${name}`, effects: [`${users === 1 ? '1 customer goes' : `${users} customers go`} back to item prices.`], figures: {} };
}

const IMPORT_BLOCKERS = {
  NO_HEADER: (plan) => `The sheet needs ${plan.need}.`,
  NO_ROWS: () => 'The sheet has no rows I can import; every row failed a check.',
  EMPTY: () => 'The file is empty.',
  UNREADABLE_FILE: () => 'I could not read that file. Attach a CSV or an .xlsx sheet.',
  OLD_XLS: (plan) => plan.hint,
  FILE_TOO_BIG: () => 'That file is too big; split it and import in parts.',
};

function importBlocker(plan) {
  return { blockers: [(IMPORT_BLOCKERS[plan.error] || (() => plan.error))(plan)], summary: '', effects: [], figures: {} };
}

function heldWords(held) {
  const real = held.filter((h) => !h.soft);
  if (!real.length) return '';
  const shown = real.slice(0, 5).map((h) => `row ${h.row}${h.name ? ` (${h.name})` : ''}: ${reasonWords(h.reason)}`);
  return ` Held back: ${shown.join(' ')}${real.length > 5 ? ` and ${real.length - 5} more.` : ''}`;
}

export function partyImportPreview(state, args) {
  const plan = planPartyImport(state, args);
  if (!plan.ok) return importBlocker(plan);
  const customers = [...plan.added, ...plan.updated].filter((l) => l.kind === 'customer').length;
  const suppliers = [...plan.added, ...plan.updated].filter((l) => l.kind === 'supplier').length;
  const opening = [...plan.added, ...plan.updated].filter((l) => l.owedToUs);
  return {
    blockers: [],
    summary: `Parties: ${plan.added.length} new, ${plan.updated.length} updated, ${plan.same.length} already in the books (${customers} customers, ${suppliers} suppliers).${heldWords(plan.parsed.held)}`,
    effects: ['Each new party gets its own ledger account.', ...(opening.length && args.openingBalances !== false ? [`Opening balances for ${opening.length} ${opening.length === 1 ? 'party' : 'parties'} are posted against Opening balance equity: ₹${Math.round(opening.filter((l) => l.owedToUs > 0).reduce((n, l) => n + l.owedToUs, 0) * 100) / 100} to collect, ₹${Math.round(opening.filter((l) => l.owedToUs < 0).reduce((n, l) => n - l.owedToUs, 0) * 100) / 100} to pay. A party that already has an opening balance is not posted twice.`] : ['Nothing is posted and no figure changes.']), 'A party in the books is matched by GSTIN, or by name when it has none; its address, phone and email are updated from the file.', ...(plan.parsed.held.length ? ['Rows held back come back as an error report you can fix and import again.'] : [])],
    figures: { added: plan.added.length, updated: plan.updated.length, held: plan.parsed.held.filter((h) => !h.soft).length },
  };
}

export function itemImportPreview(state, args) {
  const plan = planItemImport(state, args);
  if (!plan.ok) return importBlocker(plan);
  const noRate = plan.ready.filter((l) => l.gstRate == null).length;
  const noHsn = plan.ready.filter((l) => !l.hsn).length;
  return {
    blockers: [],
    summary: `Items: ${plan.added.length} new, ${plan.updated.length} updated${plan.stockLines.length ? `, opening stock for ${plan.stockLines.length}` : ''}.${noRate ? ` ${noRate} without a GST rate.` : ''}${noHsn ? ` ${noHsn} without an HSN or SAC.` : ''}${heldWords(plan.parsed.held)}`,
    effects: ['Items are kept by item code; a row with a code already in the books updates that item.', ...(plan.stockLines.length ? ['Opening stock is recorded as stock in today, at the purchase price when the sheet has one.'] : []), ...(plan.parsed.held.length ? ['Rows held back come back as an error report you can fix and import again.'] : [])],
    figures: { added: plan.added.length, updated: plan.updated.length, held: plan.parsed.held.filter((h) => !h.soft).length },
  };
}
