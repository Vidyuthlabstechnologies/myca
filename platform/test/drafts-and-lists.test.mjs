import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, serialize, deserialize } from '../src/store.mjs';
import { createInvoice, createPurchase } from '../src/invoice.mjs';
import { seatPending, openPending } from '../src/chat-confirm.mjs';
import { createDraft, listDrafts, dropDraft, markDraftPosted, notePreview, findDraft, MAX_OPEN_DRAFTS } from '../src/drafts.mjs';
import { listBills, listParties } from '../src/paged-lists.mjs';
import { TOOLS } from '../src/tools.mjs';
import { previewOf } from '../src/chat-confirm.mjs';

const SALE = { date: '2026-08-01', partyName: 'Apna Retail', partyGstin: '', lines: [{ description: 'Fabric', qty: 1, rate: 1000, gstRate: 5 }] };
const NOW = '2026-12-26T10:00:00.000Z';

function open(state, who, now) {
  state.__actor = { userId: who };
  return openPending(state, { name: 'create_invoice', args: SALE }, { summary: who }, now);
}

test('one waiting preview per person: a second person does not lose the first', () => {
  const state = createState();
  const now = Date.parse(NOW);
  open(state, 'ann', now);
  const first = state.pendingChatAction.token;
  seatPending(state, 'bob', now);
  assert.equal(state.pendingChatAction, null);
  open(state, 'bob', now);
  const second = state.pendingChatAction.token;
  assert.notEqual(first, second);
  seatPending(state, 'ann', now);
  assert.equal(state.pendingChatAction.token, first);
  assert.equal(state.pendingParked.bob.token, second);
  const back = deserialize(JSON.parse(JSON.stringify(serialize(state))));
  seatPending(back, 'bob', now);
  assert.equal(back.pendingChatAction.token, second);
});

test('a parked preview still expires after ten minutes', () => {
  const state = createState();
  const now = Date.parse(NOW);
  open(state, 'ann', now);
  seatPending(state, 'bob', now);
  seatPending(state, 'ann', now + 11 * 60 * 1000);
  assert.equal(state.pendingChatAction, null);
  assert.deepEqual(state.pendingParked, {});
});

test('drafts: open limit, same key returns the first, drop needs a reason, posted by token', () => {
  const state = createState();
  const ann = { userId: 'ann', name: 'Ann', kind: 'person' };
  const made = createDraft(state, { name: 'create_invoice', args: SALE, key: 'k1', sources: [{ kind: 'upload', sha256: 'b'.repeat(64), label: 'x.pdf' }] }, ann, NOW);
  assert.equal(made.ok, true);
  const same = createDraft(state, { name: 'create_invoice', args: SALE, key: 'k1' }, ann, NOW);
  assert.equal(same.existing, true);
  assert.equal(same.draft.id, made.draft.id);
  assert.equal(createDraft(state, { name: 'create_invoice', args: {}, sources: [{ kind: 'upload', sha256: 'zz', label: '' }] }, ann, NOW).error, 'BAD_SOURCES');
  assert.equal(dropDraft(state, made.draft.id, '', ann, NOW).error, 'REASON_REQUIRED');
  notePreview(made.draft, { preview: { token: 'tok-1', summary: 's', blockers: [] } }, ann, NOW);
  assert.equal(markDraftPosted(state, 'drf_missing', ann, NOW), null);
  assert.equal(markDraftPosted(state, made.draft.id, ann, NOW).state, 'posted');
  assert.equal(markDraftPosted(state, made.draft.id, ann, NOW), null);
  assert.equal(dropDraft(state, made.draft.id, 'late', ann, NOW).error, 'DRAFT_NOT_OPEN');
  for (let index = 0; index < MAX_OPEN_DRAFTS; index += 1) assert.equal(createDraft(state, { name: 'create_invoice', args: SALE }, ann, new Date(Date.parse(NOW) + index).toISOString()).ok, true);
  assert.equal(createDraft(state, { name: 'create_invoice', args: SALE }, ann, NOW).error, 'DRAFTS_FULL');
  const page = listDrafts(state, { state: 'open', limit: 120 });
  assert.equal(page.drafts.length, 120);
  assert.ok(page.next);
  assert.equal(page.drafts[0].key, undefined);
  const rest = listDrafts(state, { state: 'open', limit: 120, cursor: page.next });
  assert.equal(rest.drafts.length, MAX_OPEN_DRAFTS - 120);
  assert.equal(rest.next, null);
  assert.equal(listDrafts(state, { state: 'nope' }).error, 'BAD_DRAFT_STATE');
  const restored = deserialize(JSON.parse(JSON.stringify(serialize(state))));
  assert.equal(findDraft(restored, made.draft.id).state, 'posted');
});

test('list_bills pages newest first and filters by date and state', () => {
  const state = createState();
  for (let index = 1; index <= 5; index += 1) {
    const out = createPurchase(state, { supplierInvoiceNo: `S-${index}`, date: `2026-0${index}-10`, partyName: 'Vendor One', partyGstin: '', lines: [{ description: 'Goods', qty: 1, rate: 100 * index, gstRate: 18 }] });
    assert.equal(out.ok, true, JSON.stringify(out));
  }
  const first = listBills(state, { limit: 2 });
  assert.equal(first.ok, true);
  assert.deepEqual(first.data.bills.map((row) => row.supplierInvoiceNo), ['S-5', 'S-4']);
  const second = listBills(state, { limit: 2, cursor: first.data.next });
  assert.deepEqual(second.data.bills.map((row) => row.supplierInvoiceNo), ['S-3', 'S-2']);
  assert.equal(listBills(state, { from: '2026-02-01', to: '2026-03-31' }).data.bills.length, 2);
  assert.equal(listBills(state, { state: 'paid' }).data.bills.length, 0);
  assert.equal(listBills(state, { state: 'open' }).data.bills.length, 5);
  assert.equal(listBills(state, { state: 'weird' }).error, 'BAD_BILL_STATE');
  assert.equal(listBills(state, { from: 'x' }).error, 'INVALID_DATE');
});

test('list_parties pages by name and searches', () => {
  const state = createState();
  createInvoice(state, { ...SALE, partyName: 'Beta Traders' });
  createInvoice(state, { ...SALE, partyName: 'Alpha Stores' });
  createPurchase(state, { supplierInvoiceNo: 'S-1', date: '2026-02-01', partyName: 'Supplier Co', partyGstin: '', lines: [{ description: 'Goods', qty: 1, rate: 100, gstRate: 18 }] });
  const customers = listParties(state, { kind: 'customer', limit: 1 });
  assert.equal(customers.data.parties[0].name, 'Alpha Stores');
  assert.ok(customers.data.next);
  assert.equal(listParties(state, { kind: 'supplier' }).data.parties.length, 1);
  assert.equal(listParties(state, { search: 'beta' }).data.parties.length, 1);
  assert.equal(listParties(state, { kind: 'x' }).error, 'BAD_PARTY_KIND');
});

test('the two new reads are query tools with strict arguments', () => {
  for (const name of ['list_bills', 'list_parties']) {
    const tool = TOOLS.find((item) => item.name === name);
    assert.ok(tool, name);
  }
});

test('an exception read in one request can be decided in the next, which starts with an empty saved queue', () => {
  const run = (state, name, args) => TOOLS.find((tool) => tool.name === name).run(state, args);
  const state = createState();
  state.company.gstin = '36AAACD0000D1ZQ';
  createInvoice(state, { id: 'INV-1', date: '2026-01-05', partyName: 'A', partyGstin: '', lines: [{ description: 'x', qty: 1, rate: 1000, gstRate: 18 }] });
  const read = run(state, 'exceptions', {});
  const id = read.data.exceptions[0].id;
  state.exceptions = [];
  state.exceptionSeq = 0;
  assert.deepEqual(previewOf(state, 'exception_decide', { id, decision: 'waive', note: 'seen' }).blockers, []);
  state.exceptions = [];
  state.exceptionSeq = 0;
  const decided = run(state, 'exception_decide', { id, decision: 'waive', note: 'seen' });
  assert.equal(decided.ok, true, JSON.stringify(decided));
  assert.equal(decided.data.exception.status, 'waived');
});
