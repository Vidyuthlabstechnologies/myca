import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../src/store.mjs';
import { propose, confirmPending } from '../src/router.mjs';
import { tdsSummary } from '../src/tds-deduction.mjs';
import { OWNER_OR_CA_TOOLS, staffBarredFrom, runTool } from '../src/tools.mjs';

const SALE = { date: '2026-08-01', partyName: 'Apna Retail', partyGstin: '', lines: [{ description: 'Fabric', qty: 1, rate: 1000, gstRate: 5 }] };

function withTds(role) {
  const state = createState();
  state.company.tdsDeductor = true;
  state.tdsEntries = [
    { id: 'T1', section: '194C', kind: 'bill', date: '2026-08-10', pan: 'ABCDE1234F', payee: 'Vendor', basis: 10000, tds: 100 },
    { id: 'T2', section: '192', kind: 'salary', date: '2026-08-31', pan: 'PQRST6789K', payee: 'Meena Rao', basis: 90000, tds: 4000 },
  ];
  if (role) state.__actor = { userId: `u-${role}`, role, name: role };
  return state;
}

test('staff see TDS totals but not what each employee earns or their PAN', () => {
  const staff = tdsSummary(withTds('staff')).data;
  assert.equal(staff.entries.some((entry) => entry.section === '192'), false);
  assert.equal(JSON.stringify(staff).includes('Meena'), false);
  assert.equal(JSON.stringify(staff).includes('PQRST6789K'), false);
  assert.ok(staff.months.length > 0);
  const owner = tdsSummary(withTds('admin')).data;
  assert.equal(owner.entries.some((entry) => entry.section === '192'), true);
});

test('staff cannot sign off a month or change other firm-wide settings', async () => {
  for (const name of ['month_close_approve', 'lock_period', 'unlock_period', 'approve_payroll', 'set_gst_credit_opening', 'record_filing', 'record_gst_payment', 'push_tally']) {
    assert.ok(OWNER_OR_CA_TOOLS.has(name), name);
    const state = withTds('staff');
    assert.equal(staffBarredFrom(state, name), true, name);
    const out = await runTool(state, name, {});
    assert.equal(out.error, 'OWNER_OR_CA_ONLY', name);
  }
  assert.equal(staffBarredFrom(withTds('partner'), 'month_close_approve'), false);
});

test('confirming an older preview is refused and the newer one keeps waiting', async () => {
  const state = createState();
  const first = propose(state, 'create_invoice', SALE).preview.token;
  const second = propose(state, 'create_invoice', { ...SALE, partyName: 'Other' }).preview.token;
  assert.notEqual(first, second);
  const old = await confirmPending(state, first);
  assert.equal(old.error, 'TOKEN_MISMATCH');
  assert.equal(old.posted, false);
  assert.equal(state.pendingChatAction.token, second);
  const guessed = await confirmPending(state, 'abcdefabcdef');
  assert.equal(guessed.error, 'TOKEN_MISMATCH');
  assert.equal(state.pendingChatAction, null);
  const posted = await confirmPending(state, second);
  assert.notEqual(posted.posted, true);
  assert.equal(state.invoices.length, 0);
});

test('after an older code is refused the newer preview still posts', async () => {
  const state = createState();
  const first = propose(state, 'create_invoice', SALE).preview.token;
  const second = propose(state, 'create_invoice', { ...SALE, partyName: 'Other' }).preview.token;
  await confirmPending(state, first);
  const posted = await confirmPending(state, second);
  assert.equal(posted.posted, true);
  assert.equal(state.invoices.length, 1);
});
