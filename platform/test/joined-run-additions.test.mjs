import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../src/store.mjs';
import { runTool, staffBarredFrom } from '../src/tools.mjs';
import { propose, confirmPending } from '../src/router.mjs';
import { previewOf } from '../src/chat-confirm.mjs';
import { lockPeriod } from '../src/period-lock.mjs';
import { listAccounts } from '../src/ledger.mjs';
import { createPurchase } from '../src/invoice.mjs';
import { withoutChatWords, withoutChatWordsIn } from '../src/link-reply-words.mjs';

function balanceOf(state, code) {
  const row = listAccounts(state.ledger).find((account) => account.code === code);
  return row ? Math.round((row.debitsPosted - row.creditsPosted) * 100) / 100 : 0;
}

function withRole(role) {
  const state = createState();
  state.__actor = { userId: `u-${role}`, role, name: role };
  return state;
}

async function posted(state, name, args) {
  const asked = propose(state, name, args);
  assert.ok(asked.preview && asked.preview.token, JSON.stringify(asked).slice(0, 300));
  return confirmPending(state, asked.preview.token);
}

test('an opening balance posts once for each account and waits for a CA check', async () => {
  const state = withRole('admin');
  const bank = await posted(state, 'record_opening_balance', { account: 'bank', amount: 50000, date: '2026-04-01' });
  assert.equal(bank.posted, true, JSON.stringify(bank).slice(0, 300));
  assert.match(bank.reply, /50,000\.00/);
  assert.match(bank.reply, /CA/);
  const cash = await runTool(state, 'record_opening_balance', { account: 'cash', amount: 2500, date: '2026-04-01' });
  assert.equal(cash.ok, true);
  assert.equal(balanceOf(state, '1002'), 50000);
  assert.equal(balanceOf(state, '1001'), 2500);
  assert.equal(balanceOf(state, '3900'), -52500);
  const again = await runTool(state, 'record_opening_balance', { account: 'bank', amount: 1, date: '2026-04-01' });
  assert.equal(again.ok, false);
  assert.equal(again.error, 'OPENING_ALREADY_RECORDED');
  assert.equal(balanceOf(state, '1002'), 50000);
  const listed = await runTool(state, 'list_owner_entries', {});
  assert.equal(listed.waitingForCa, 2);
  assert.ok(listed.entries.every((entry) => entry.caCheck === 'waiting'));
  const refused = previewOf(state, 'record_opening_balance', { account: 'bank', amount: 10, date: '2026-04-01' });
  assert.match(refused.blockers.join(' '), /already has an opening balance/);
});

test('owner money in, out and as a loan moves the right accounts', async () => {
  const state = withRole('admin');
  assert.equal((await runTool(state, 'record_owner_money', { kind: 'in', amount: 100000, date: '2026-05-02', paidBy: 'bank' })).ok, true);
  assert.equal((await runTool(state, 'record_owner_money', { kind: 'loan', amount: 30000, date: '2026-05-03', paidBy: 'bank' })).ok, true);
  assert.equal((await runTool(state, 'record_owner_money', { kind: 'out', amount: 5000, date: '2026-05-04', paidBy: 'bank' })).ok, true);
  assert.equal(balanceOf(state, '1002'), 125000);
  assert.equal(balanceOf(state, '3000'), -100000);
  assert.equal(balanceOf(state, '2300'), -30000);
  assert.equal(balanceOf(state, '3100'), 5000);
  const tooMuch = await runTool(state, 'record_owner_money', { kind: 'out', amount: 10, date: '2026-05-04', paidBy: 'cash' });
  assert.equal(tooMuch.ok, false);
  assert.equal(tooMuch.error, 'INSUFFICIENT_CASH');
  const bad = await runTool(state, 'record_owner_money', { kind: 'gift', amount: 10, date: '2026-05-04', paidBy: 'bank' });
  assert.equal(bad.ok, false);
  const listed = await runTool(state, 'list_owner_entries', {});
  assert.equal(listed.entries.length, 3);
  assert.equal(listed.waitingForCa, 3);
});

test('a closed month refuses opening balances and owner money, and nothing posts', async () => {
  const state = withRole('admin');
  lockPeriod(state, '2026-06-30');
  const opening = await runTool(state, 'record_opening_balance', { account: 'bank', amount: 100, date: '2026-06-15' });
  assert.equal(opening.error, 'PERIOD_LOCKED');
  const money = await runTool(state, 'record_owner_money', { kind: 'in', amount: 100, date: '2026-06-15', paidBy: 'bank' });
  assert.equal(money.error, 'PERIOD_LOCKED');
  assert.match(previewOf(state, 'record_owner_money', { kind: 'in', amount: 100, date: '2026-06-15', paidBy: 'bank' }).blockers.join(' '), /locked period/);
  assert.equal(balanceOf(state, '1002'), 0);
  assert.equal(state.ownerEntries.length, 0);
});

test('each role: owner and accountant post, staff are refused', async () => {
  for (const [role, allowed] of [['admin', true], ['partner', true], ['staff', false]]) {
    const state = withRole(role);
    const out = await runTool(state, 'record_opening_balance', { account: 'bank', amount: 1000, date: '2026-04-01' });
    assert.equal(out.ok, allowed, `${role}: ${JSON.stringify(out)}`);
    if (!allowed) assert.equal(out.error, 'OWNER_OR_CA_ONLY');
    const money = await runTool(state, 'record_owner_money', { kind: 'in', amount: 1000, date: '2026-04-02', paidBy: 'bank' });
    assert.equal(money.ok, allowed, `${role}: ${JSON.stringify(money)}`);
  }
  assert.equal(staffBarredFrom(withRole('staff'), 'record_owner_money'), true);
});

test('a double tap on yes posts opening balance and owner money once', async () => {
  const state = withRole('admin');
  for (const [name, args] of [['record_opening_balance', { account: 'bank', amount: 7000, date: '2026-04-01' }], ['record_owner_money', { kind: 'in', amount: 4000, date: '2026-04-02', paidBy: 'bank' }]]) {
    const asked = propose(state, name, args);
    const [first, second] = await Promise.all([confirmPending(state, asked.preview.token), confirmPending(state, asked.preview.token)]);
    assert.equal([first, second].filter((out) => out.posted === true).length, 1, name);
  }
  assert.equal(balanceOf(state, '1002'), 11000);
  assert.equal(state.ownerEntries.length, 2);
});

test('match_bank_line books a statement line as owner money and offers it', async () => {
  const state = withRole('admin');
  const csv = ['Date,Narration,Chq/Ref Number,Withdrawal Amt,Deposit Amt,Balance', '05-09-2026,NEFT CR OWNER TOPUP,,,50000.00,50000.00', '06-09-2026,ATM SELF,,2000.00,,48000.00'].join('\n');
  await runTool(state, 'import_bank', { content: csv, type: 'csv', post: 'hold', fileName: 'a.csv' });
  const view = (await runTool(state, 'bank_reconciliation', {})).data;
  assert.deepEqual(view.lines.map((line) => line.ownerMoney), [['out'], ['in', 'loan']]);
  const wrong = await runTool(state, 'match_bank_line', { lineId: 'BL-000002', kind: 'owner', ownerKind: 'in' });
  assert.equal(wrong.ok, false);
  const preview = previewOf(state, 'match_bank_line', { lineId: 'BL-000001', kind: 'owner', ownerKind: 'loan' });
  assert.match(preview.summary, /loan from the owner/);
  const loan = await posted(state, 'match_bank_line', { lineId: 'BL-000001', kind: 'owner', ownerKind: 'loan' });
  assert.equal(loan.posted, true, JSON.stringify(loan).slice(0, 200));
  const taken = await runTool(state, 'match_bank_line', { lineId: 'BL-000002', kind: 'owner' });
  assert.equal(taken.ok, true);
  assert.equal(balanceOf(state, '2300'), -50000);
  assert.equal(balanceOf(state, '3100'), 2000);
  const again = await runTool(state, 'match_bank_line', { lineId: 'BL-000001', kind: 'owner', ownerKind: 'loan' });
  assert.equal(again.ok, false);
  assert.equal((await runTool(state, 'list_owner_entries', {})).waitingForCa, 2);
  const entry = state.ownerEntries[0];
  assert.equal(entry.accountLabel, 'Bank');
});

test('a bill from a supplier with no GSTIN previews what will post', async () => {
  const state = createState();
  const bill = { partyName: 'Raju Stores', date: '2026-12-01', lines: [{ description: 'Goods', rate: 5000, gstRate: 18 }] };
  const preview = previewOf(state, 'create_purchase', bill);
  assert.doesNotMatch(preview.summary, /Input credit ₹900\.00/);
  assert.match(preview.summary, /not claimable because the supplier has no GSTIN/);
  assert.match(preview.effects.join(' '), /cannot be claimed/);
  const registered = previewOf(state, 'create_purchase', { ...bill, partyGstin: '29AABCU9603R1ZM' });
  assert.match(registered.summary, /Input credit ₹900\.00/);
  const made = createPurchase(state, bill);
  assert.equal(made.ok, true);
  assert.equal(made.invoice.itcEligible, false);
});

test('a repeated supplier bill number is a blocker in the preview, and the confirm refuses too', async () => {
  const state = createState();
  const bill = { partyName: 'Raju Stores', date: '2026-12-01', supplierInvoiceNo: 'R-77', lines: [{ description: 'Goods', rate: 1000, gstRate: 18 }] };
  assert.deepEqual(previewOf(state, 'create_purchase', bill).blockers, []);
  assert.equal((await runTool(state, 'create_purchase', bill)).ok, true);
  const again = previewOf(state, 'create_purchase', { ...bill, supplierInvoiceNo: 'r 77' });
  assert.equal(again.blockers.length, 1);
  assert.match(again.blockers[0], /already booked as BILL-0001/);
  const asked = propose(state, 'create_purchase', bill);
  assert.equal(asked.blocked, true);
  assert.equal(previewOf(state, 'create_purchase', { ...bill, partyName: 'Somebody Else' }).blockers.length, 0);
  assert.equal(previewOf(state, 'create_purchase', { ...bill, supplierInvoiceNo: 'R-78' }).blockers.length, 0);
});

test('an import that reads no rows is blocked in the preview and in the run', async () => {
  const state = createState();
  for (const content of ['hello there, this is not a statement', '', 'Date,Narration,Chq/Ref Number,Withdrawal Amt,Deposit Amt,Balance']) {
    const preview = previewOf(state, 'import_bank', { content, type: 'csv' });
    assert.match(preview.blockers.join(' '), /This doesn't look like a bank statement/);
    const run = await runTool(state, 'import_bank', { content, type: 'csv' });
    assert.equal(run.ok, false);
    assert.equal(run.error, 'NOT_A_BANK_STATEMENT');
  }
  assert.equal((state.bankLines || []).length, 0);
  const asked = propose(state, 'import_bank', { content: 'nothing here', type: 'csv' });
  assert.equal(asked.blocked, true);
});

test('quotes, conversions and repeating entries take a place of supply', async () => {
  const state = withRole('admin');
  state.company = { ...state.company, name: 'Kavya Traders', state: '36', gstin: '36AAACD1234E1Z5', setupNeeded: false };
  const lines = [{ description: 'Fabric', hsn: '5208', qty: 1, rate: 1000, gstRate: 18 }];
  const quote = await runTool(state, 'create_quote', { partyName: 'Kiran Stores', partyState: '29', lines, date: '2026-12-01' });
  assert.equal(quote.ok, true, JSON.stringify(quote).slice(0, 300));
  assert.equal(quote.quote.placeOfSupply, '29');
  assert.ok(quote.quote.lines.every((line) => line.igst > 0));
  const converted = await runTool(state, 'convert_quote', { id: quote.quote.id, date: '2026-12-02', partyState: '27' });
  assert.equal(converted.ok, true, JSON.stringify(converted).slice(0, 300));
  assert.equal(converted.invoice.partyState, '27');
  const recurring = await runTool(state, 'add_recurring', { kind: 'invoice', every: 'month', startDate: '2026-12-10', partyName: 'Kiran Stores', partyState: '29', lines });
  assert.equal(recurring.ok, true, JSON.stringify(recurring).slice(0, 300));
  assert.equal(JSON.stringify(recurring).includes('"partyState":"29"'), true);
});

test('chat words come out of a reply for a linked session and nothing else changes', () => {
  assert.equal(withoutChatWordsIn('Booked 4 lines. Say "match bank" to go through them.'), 'Booked 4 lines.');
  assert.equal(withoutChatWordsIn('Preview.\n\nNothing is posted yet. Reply "yes" to post it, "no" to discard, or "confirm 7d93c1cde64e".'), 'Preview.\n\nNothing is posted yet.');
  assert.equal(withoutChatWordsIn('Used HSN 5208; say "HSN 5208" if it is the same goods.'), 'Used HSN 5208.');
  assert.equal(withoutChatWordsIn('Say the rate, or 0% if none applies.'), 'Say the rate, or 0% if none applies.');
  assert.equal(withoutChatWordsIn('Posted 1000.00 on 2026-01-01.'), 'Posted 1000.00 on 2026-01-01.');
  const nested = withoutChatWords({ reply: 'Done. Say "review GST" to see it.', preview: { effects: ['Fine. Reply "yes" now.'], figures: { n: 3 } }, ok: true });
  assert.deepEqual(nested, { reply: 'Done.', preview: { effects: ['Fine.'], figures: { n: 3 } }, ok: true });
});
