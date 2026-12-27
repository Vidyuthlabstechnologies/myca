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
import { localToday } from '../src/dates.mjs';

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
  const nested = withoutChatWords({ reply: 'Done. Say "review GST" to see it.', preview: { effects: ['Fine. Reply "yes" to post it.'], figures: { n: 3 } }, ok: true });
  assert.deepEqual(nested, { reply: 'Done.', preview: { effects: ['Fine.'], figures: { n: 3 } }, ok: true });
});

test('chat words are taken out only where MyCA writes the sentence, never from people\'s data', () => {
  const data = {
    item: { name: 'Type "C" cable', description: 'Send "Quick" Couriers a box', note: 'Write "Well" Stationers' },
    party: { name: 'Send "Quick" Couriers' },
    csv: 'Write Well Stationers,"Reply ""ok"" to all",100\n',
    reply: 'Saved Type "C" cable. Say "match bank" to go through them.',
  };
  const out = withoutChatWords(data);
  assert.deepEqual(out.item, data.item);
  assert.deepEqual(out.party, data.party);
  assert.equal(out.csv, data.csv);
  assert.equal(out.reply, 'Saved Type "C" cable.');
  assert.equal(withoutChatWordsIn('Say "Quick" Couriers owes you 500.'), 'Say "Quick" Couriers owes you 500.');
  assert.equal(withoutChatWordsIn('Say "match bank" to go through them.'), 'Say "match bank" to go through them.');
});

test('the chat word filter stays fast on long runs of spaces and long text', () => {
  const spaces = ' '.repeat(5 * 1024 * 1024);
  const started = Date.now();
  withoutChatWords({ reply: spaces, content: spaces, rows: [{ narration: spaces }], summary: `a${spaces}b` });
  withoutChatWordsIn(`Say "x"${spaces}to y. `.repeat(3));
  withoutChatWordsIn('Say "a" to b. '.repeat(100000));
  assert.ok(Date.now() - started < 500, `took ${Date.now() - started} ms`);
});

test('staff cannot post owner money through a bank line either', async () => {
  const csv = ['Date,Narration,Chq/Ref Number,Withdrawal Amt,Deposit Amt,Balance', '05-09-2026,NEFT CR OWNER TOPUP,,,50000.00,50000.00'].join('\n');
  for (const [role, allowed] of [['admin', true], ['partner', true], ['staff', false]]) {
    const state = withRole(role);
    await runTool(state, 'import_bank', { content: csv, type: 'csv', post: 'hold', fileName: 'a.csv' });
    const args = { lineId: 'BL-000001', kind: 'owner', ownerKind: 'in' };
    const preview = previewOf(state, 'match_bank_line', args);
    assert.equal(preview.blockers.length === 0, allowed, `${role} preview ${JSON.stringify(preview.blockers)}`);
    const out = await runTool(state, 'match_bank_line', args);
    assert.equal(out.ok, allowed, `${role}: ${JSON.stringify(out).slice(0, 200)}`);
    if (!allowed) assert.equal(out.error, 'OWNER_OR_CA_ONLY');
    assert.equal(balanceOf(state, '3000'), allowed ? -50000 : 0);
  }
});

test('opening balance refuses a future date and a date before 2000', async () => {
  const state = withRole('admin');
  const future = await runTool(state, 'record_opening_balance', { account: 'bank', amount: 100, date: '2999-02-05' });
  assert.equal(future.error, 'DATE_IN_FUTURE');
  const old = await runTool(state, 'record_opening_balance', { account: 'bank', amount: 100, date: '1999-12-31' });
  assert.equal(old.error, 'DATE_TOO_OLD');
  assert.match(previewOf(state, 'record_opening_balance', { account: 'bank', amount: 100, date: '2999-02-05' }).blockers.join(' '), /not come yet/);
  assert.match(previewOf(state, 'record_owner_money', { kind: 'in', amount: 100, date: '1999-01-01', paidBy: 'bank' }).blockers.join(' '), /too far back/);
  assert.equal(state.ownerEntries.length, 0);
  assert.equal(balanceOf(state, '1002'), 0);
  assert.equal((await runTool(state, 'record_opening_balance', { account: 'bank', amount: 100, date: localToday() })).ok, true);
});

test('the owner or CA corrects an opening balance: the old entry is reversed, both stay in the history', async () => {
  const state = withRole('admin');
  await runTool(state, 'record_opening_balance', { account: 'bank', amount: 50000, date: '2026-04-01' });
  const id = state.ownerEntries[0].id;
  const asked = propose(state, 'correct_owner_entry', { id, amount: 45000, date: '2026-04-01' });
  assert.ok(asked.preview && asked.preview.token, JSON.stringify(asked).slice(0, 300));
  const [first, second] = await Promise.all([confirmPending(state, asked.preview.token), confirmPending(state, asked.preview.token)]);
  assert.equal([first, second].filter((out) => out.posted === true).length >= 1, true);
  assert.equal(state.ownerEntries.length, 2);
  assert.equal(balanceOf(state, '1002'), 45000);
  assert.equal(balanceOf(state, '3900'), -45000);
  const listed = await runTool(state, 'list_owner_entries', {});
  assert.equal(listed.entries.length, 2);
  assert.equal(listed.entries.filter((entry) => entry.reversed).length, 1);
  assert.equal(listed.waitingForCa, 1);
  const again = await runTool(state, 'correct_owner_entry', { id, amount: 40000 });
  assert.equal(again.error, 'ALREADY_CORRECTED');
  const future = await runTool(state, 'correct_owner_entry', { id: state.ownerEntries[1].id, amount: 1, date: '2999-01-01' });
  assert.equal(future.ok, false);
  assert.equal(balanceOf(state, '1002'), 45000);
});

test('a correction is refused in a closed month and for staff', async () => {
  const state = withRole('admin');
  await runTool(state, 'record_owner_money', { kind: 'in', amount: 1000, date: '2026-06-15', paidBy: 'bank' });
  const id = state.ownerEntries[0].id;
  lockPeriod(state, '2026-06-30');
  const closed = await runTool(state, 'correct_owner_entry', { id, amount: 900 });
  assert.equal(closed.error, 'PERIOD_LOCKED');
  assert.equal(balanceOf(state, '1002'), 1000);
  state.__actor = { userId: 'u-staff', role: 'staff', name: 'staff' };
  assert.equal(staffBarredFrom(state, 'correct_owner_entry'), true);
  assert.equal(staffBarredFrom(state, 'check_owner_entries'), true);
});

test('only the CA can mark owner entries as checked', async () => {
  const state = withRole('admin');
  await runTool(state, 'record_opening_balance', { account: 'bank', amount: 50000, date: '2026-04-01' });
  await runTool(state, 'record_owner_money', { kind: 'in', amount: 1000, date: '2026-05-02', paidBy: 'bank' });
  const id = state.ownerEntries[0].id;
  const byOwner = await runTool(state, 'check_owner_entries', { id });
  assert.equal(byOwner.ok, false);
  assert.equal(byOwner.error, 'CA_ONLY');
  state.__actor = { userId: 'u-staff', role: 'staff', name: 'staff' };
  assert.equal((await runTool(state, 'check_owner_entries', { id })).ok, false);
  state.__actor = { userId: 'u-ca', role: 'partner', name: 'CA' };
  const one = await runTool(state, 'check_owner_entries', { id, note: 'agrees to bank statement' });
  assert.equal(one.ok, true, JSON.stringify(one));
  assert.equal((await runTool(state, 'list_owner_entries', {})).waitingForCa, 1);
  const all = await runTool(state, 'check_owner_entries', { id: 'all' });
  assert.equal(all.ok, true);
  const listed = await runTool(state, 'list_owner_entries', {});
  assert.equal(listed.waitingForCa, 0);
  assert.ok(listed.entries.every((entry) => entry.caCheck === 'checked'));
  assert.equal((await runTool(state, 'check_owner_entries', { id: 'all' })).ok, false);
  const preview = previewOf(state, 'record_opening_balance', { account: 'cash', amount: 5, date: '2026-04-01' });
  assert.doesNotMatch(preview.summary, /undefined/);
});

test('the cash flow statement keeps opening balances out of this year and an owner loan under the owner', async () => {
  const state = withRole('admin');
  await runTool(state, 'record_opening_balance', { account: 'bank', amount: 50000, date: '2026-03-31' });
  await runTool(state, 'record_owner_money', { kind: 'in', amount: 10000, date: '2026-05-02', paidBy: 'bank' });
  await runTool(state, 'record_owner_money', { kind: 'loan', amount: 20000, date: '2026-05-03', paidBy: 'bank' });
  const flow = (await runTool(state, 'cash_flow_statement', { from: '2026-04-01', to: '2027-03-31' })).data;
  assert.equal(flow.opening, 50000);
  const owner = flow.financing.lines.find((line) => /Owner/.test(line.label));
  assert.equal(owner.in, 30000);
  assert.equal(flow.financing.net, 30000);
  assert.equal((flow.operating.lines || []).some((line) => /dues/.test(line.label)), false);
  assert.equal(flow.closing, 80000);
});

test('a loan matched from a bank line says it is a loan, not money put in', async () => {
  const state = withRole('admin');
  const csv = ['Date,Narration,Chq/Ref Number,Withdrawal Amt,Deposit Amt,Balance', '05-09-2026,NEFT CR LOAN,,,50000.00,50000.00'].join('\n');
  await runTool(state, 'import_bank', { content: csv, type: 'csv', post: 'hold', fileName: 'a.csv' });
  const out = await posted(state, 'match_bank_line', { lineId: 'BL-000001', kind: 'owner', ownerKind: 'loan' });
  assert.match(out.reply, /loan from the owner/);
  assert.doesNotMatch(out.reply, /put in/);
});

test('a supplier bill number with no letters or digits counts as no number', async () => {
  const state = createState();
  const bill = { partyName: 'Raju Stores', date: '2026-12-01', lines: [{ description: 'Goods', rate: 1000, gstRate: 18 }] };
  assert.equal((await runTool(state, 'create_purchase', bill)).ok, true);
  const dash = { ...bill, supplierInvoiceNo: '-' };
  assert.deepEqual(previewOf(state, 'create_purchase', dash).blockers, []);
  const made = await runTool(state, 'create_purchase', dash);
  assert.equal(made.ok, true, JSON.stringify(made).slice(0, 200));
  assert.ok(!made.invoice.supplierInvoiceNo);
  assert.equal((await runTool(state, 'create_purchase', { ...bill, supplierInvoiceNo: '///' })).ok, true);
});

test('a state that is not a real GST state code is refused, never a quiet local sale', async () => {
  const state = createState();
  const lines = [{ description: 'Goods', rate: 1000, gstRate: 18 }];
  for (const bad of ['99', 'ZZ', '00', '123']) {
    const quote = await runTool(state, 'create_quote', { partyName: 'Kiran Stores', date: '2026-12-01', partyState: bad, lines });
    assert.equal(quote.ok, false, bad);
    assert.equal(quote.error, 'INVALID_STATE', bad);
    assert.match(previewOf(state, 'create_quote', { partyName: 'Kiran Stores', date: '2026-12-01', partyState: bad, lines }).blockers.join(' '), /state code/);
    assert.equal((await runTool(state, 'create_invoice', { partyName: 'Kiran Stores', date: '2026-12-01', partyState: bad, lines })).error, 'INVALID_STATE', bad);
    assert.equal((await runTool(state, 'add_recurring', { kind: 'invoice', every: 'month', startDate: '2026-12-10', partyName: 'Kiran Stores', partyState: bad, lines })).error, 'INVALID_STATE', bad);
  }
  assert.equal((await runTool(state, 'create_quote', { partyName: 'Kiran Stores', date: '2026-12-01', partyState: '27', lines })).ok, true);
  assert.equal((await runTool(state, 'create_quote', { partyName: 'Kiran Stores', date: '2026-12-01', partyState: '7', lines })).ok, true);
});

test('an opening balance in cash can be corrected after some of the cash was spent, as long as cash stays at zero or more', async () => {
  const state = withRole('admin');
  await runTool(state, 'record_opening_balance', { account: 'cash', amount: 10000, date: '2026-04-01' });
  await runTool(state, 'record_owner_money', { kind: 'out', amount: 8000, date: '2026-04-05', paidBy: 'cash' });
  const id = state.ownerEntries[0].id;
  assert.equal(balanceOf(state, '1001'), 2000);
  const tooLow = previewOf(state, 'correct_owner_entry', { id, amount: 5000 });
  assert.equal(tooLow.blockers.length, 1);
  assert.match(tooLow.blockers[0], /below zero/);
  const refused = await runTool(state, 'correct_owner_entry', { id, amount: 5000 });
  assert.equal(refused.ok, false);
  assert.equal(balanceOf(state, '1001'), 2000);
  assert.equal(state.ownerEntries.length, 2);
  const higher = previewOf(state, 'correct_owner_entry', { id, amount: 12000 });
  assert.deepEqual(higher.blockers, []);
  const done = await posted(state, 'correct_owner_entry', { id, amount: 12000 });
  assert.equal(done.posted, true, JSON.stringify(done).slice(0, 300));
  assert.equal(balanceOf(state, '1001'), 4000);
  assert.equal(balanceOf(state, '3900'), -12000);
  assert.equal(state.ownerEntries.length, 3);
  assert.equal(state.ownerEntries.filter((entry) => entry.reversed).length, 1);
});

test('owner money put in as cash is corrected the same way', async () => {
  const state = withRole('admin');
  await runTool(state, 'record_owner_money', { kind: 'in', amount: 10000, date: '2026-04-01', paidBy: 'cash' });
  await runTool(state, 'record_owner_money', { kind: 'out', amount: 8000, date: '2026-04-05', paidBy: 'cash' });
  const id = state.ownerEntries[0].id;
  assert.match(previewOf(state, 'correct_owner_entry', { id, amount: 5000 }).blockers.join(' '), /below zero/);
  assert.equal((await runTool(state, 'correct_owner_entry', { id, amount: 12000 })).ok, true);
  assert.equal(balanceOf(state, '1001'), 4000);
  assert.equal(balanceOf(state, '3000'), -12000);
});

test('a correction that changes nothing is refused', async () => {
  const state = withRole('admin');
  await runTool(state, 'record_opening_balance', { account: 'bank', amount: 5000, date: '2026-04-01' });
  await runTool(state, 'record_owner_money', { kind: 'in', amount: 700, date: '2026-04-02', paidBy: 'bank', note: 'seed' });
  for (const entry of [...state.ownerEntries]) {
    const same = entry.kind === 'opening' ? { id: entry.id, amount: entry.amount } : { id: entry.id, amount: entry.amount, date: entry.date, kind: entry.kind, note: entry.note };
    assert.equal((await runTool(state, 'correct_owner_entry', same)).error, 'NOTHING_CHANGED');
    assert.equal((await runTool(state, 'correct_owner_entry', { id: entry.id })).error, 'NOTHING_CHANGED');
    assert.equal(previewOf(state, 'correct_owner_entry', same).blockers.length, 1);
  }
  assert.equal(state.ownerEntries.length, 2);
  assert.equal(balanceOf(state, '1002'), 5700);
});

test('the cash flow statement leaves a corrected entry and its reversal out', async () => {
  const state = withRole('admin');
  await runTool(state, 'record_owner_money', { kind: 'in', amount: 10000, date: '2026-05-02', paidBy: 'bank' });
  await runTool(state, 'correct_owner_entry', { id: state.ownerEntries[0].id, amount: 12000 });
  const flow = (await runTool(state, 'cash_flow_statement', { from: '2026-04-01', to: '2027-03-31' })).data;
  const owner = flow.financing.lines.find((line) => /Owner/.test(line.label));
  assert.equal(owner.in, 12000);
  assert.equal(owner.out, 0);
  assert.equal(flow.financing.net, 12000);
  assert.equal(flow.closing, 12000);
});

test('owner money booked from a bank line can be taken back by opening the line again, and both stay in the history', async () => {
  const csv = ['Date,Narration,Chq/Ref Number,Withdrawal Amt,Deposit Amt,Balance', '05-09-2026,NEFT CR OWNER TOPUP,,,50000.00,50000.00'].join('\n');
  const state = withRole('admin');
  await runTool(state, 'import_bank', { content: csv, type: 'csv', post: 'hold', fileName: 'a.csv' });
  await runTool(state, 'match_bank_line', { lineId: 'BL-000001', kind: 'owner', ownerKind: 'in' });
  const id = state.ownerEntries[0].id;
  assert.match((await runTool(state, 'correct_owner_entry', { id, amount: 1 })).hint, /unmatch/);
  const preview = previewOf(state, 'unmatch_bank_line', { lineId: 'BL-000001' });
  assert.deepEqual(preview.blockers, []);
  const done = await posted(state, 'unmatch_bank_line', { lineId: 'BL-000001' });
  assert.equal(done.posted, true, JSON.stringify(done).slice(0, 300));
  assert.equal(balanceOf(state, '3000'), 0);
  assert.equal(state.ownerEntries.length, 1);
  assert.equal(state.ownerEntries[0].reversed, true);
  const again = await runTool(state, 'match_bank_line', { lineId: 'BL-000001', kind: 'owner', ownerKind: 'loan' });
  assert.equal(again.ok, true, JSON.stringify(again).slice(0, 200));
  assert.equal(state.ownerEntries.length, 2);
  assert.equal(balanceOf(state, '2300'), -50000);
  assert.equal(balanceOf(state, '3000'), 0);
});

test('staff cannot open an owner money line again, and a closed month refuses', async () => {
  const csv = ['Date,Narration,Chq/Ref Number,Withdrawal Amt,Deposit Amt,Balance', '05-09-2026,NEFT CR OWNER TOPUP,,,50000.00,50000.00'].join('\n');
  const state = withRole('admin');
  await runTool(state, 'import_bank', { content: csv, type: 'csv', post: 'hold', fileName: 'a.csv' });
  await runTool(state, 'match_bank_line', { lineId: 'BL-000001', kind: 'owner', ownerKind: 'in' });
  state.__actor = { userId: 'u-staff', role: 'staff', name: 'staff' };
  assert.equal((await runTool(state, 'unmatch_bank_line', { lineId: 'BL-000001' })).error, 'OWNER_OR_CA_ONLY');
  state.__actor = { userId: 'u-admin', role: 'admin', name: 'admin' };
  lockPeriod(state, '2026-09-30');
  assert.equal((await runTool(state, 'unmatch_bank_line', { lineId: 'BL-000001' })).error, 'PERIOD_LOCKED');
  assert.equal(balanceOf(state, '3000'), -50000);
});

test('the chat word filter stays fast on a long run of spaces inside one of MyCA\'s own sentences', () => {
  const spaces = ' '.repeat(19000);
  const started = Date.now();
  for (const text of [`Done.${spaces}x Say "go" to y.`, `x ${spaces} Say "a" to b.`, `Done. ${spaces}\nSay "go" to y.`, `Say "a"${spaces}to b. x`]) withoutChatWordsIn(text);
  assert.ok(Date.now() - started < 100, `took ${Date.now() - started} ms`);
});
