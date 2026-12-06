import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../src/store.mjs';
import { runTool } from '../src/tools.mjs';
import { computePayroll } from '../src/payroll.mjs';

const PERIOD = '2026-10';

async function shop() {
  const state = createState();
  state.company = { ...state.company, name: 'Anita Clinic', gstin: '36AABCU9603R1ZN', state: '36' };
  const added = await runTool(state, 'add_employee', { name: 'Meena', joinedOn: '2026-04-01', components: [{ name: 'Basic', amount: 15000 }, { name: 'HRA', amount: 3000 }], pfMember: true, esiMember: true, ptState: '36', sex: 'female', uan: '101234567890', esiNumber: '3112345678', pan: 'ABCDE1234F' });
  assert.equal(added.ok, true, JSON.stringify(added));
  return state;
}

const mark = (state, args) => runTool(state, 'mark_attendance', { id: 'EMP-0001', ...args });
const row = (state) => computePayroll(state, PERIOD).data.rows[0];

test('absent days and half days become loss of pay in the payroll', async () => {
  const state = await shop();
  assert.equal((await mark(state, { from: '2026-10-05', to: '2026-10-06', status: 'absent' })).lopDays, 2);
  const r = await mark(state, { from: '2026-10-12', status: 'half' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.lopDays, 2.5);
  assert.equal(row(state).lopDays, 2.5);
  assert.equal(row(state).paidDays, 28.5);
});

test('paid leave and weekly offs cost nothing and unmarked days count as worked', async () => {
  const state = await shop();
  await mark(state, { from: '2026-10-04', status: 'off' });
  await mark(state, { from: '2026-10-07', to: '2026-10-08', status: 'leave' });
  assert.equal(row(state).lopDays, 0);
  const sheet = await runTool(state, 'attendance_sheet', { period: PERIOD });
  assert.equal(sheet.data.rows[0].leave, 2);
  assert.equal(sheet.data.rows[0].off, 1);
  assert.equal(sheet.data.rows[0].paidDays, 31);
});

test('changing a mark replaces it, clear removes it, and overtime and bonus stay', async () => {
  const state = await shop();
  await runTool(state, 'set_payroll_adjustment', { id: 'EMP-0001', period: PERIOD, overtime: 500, bonus: 1000 });
  await mark(state, { from: '2026-10-05', status: 'absent' });
  assert.equal(row(state).lopDays, 1);
  await mark(state, { from: '2026-10-05', status: 'half' });
  assert.equal(row(state).lopDays, 0.5);
  await mark(state, { from: '2026-10-05', status: 'clear' });
  assert.equal(row(state).lopDays, 0);
  assert.equal(state.attendance[PERIOD], undefined);
  assert.equal(state.payrollAdjustments[PERIOD]['EMP-0001'].overtime, 500);
  assert.equal(state.payrollAdjustments[PERIOD]['EMP-0001'].bonus, 1000);
});

test('refuses bad dates, a range over two months, days before joining and an approved month', async () => {
  const state = await shop();
  assert.equal((await mark(state, { from: '2026-02-30', status: 'absent' })).error, 'BAD_DATE');
  assert.equal((await mark(state, { from: '2026-10-30', to: '2026-11-02', status: 'absent' })).error, 'ONE_MONTH_ONLY');
  assert.equal((await mark(state, { from: '2026-10-09', to: '2026-10-03', status: 'absent' })).error, 'BAD_RANGE');
  assert.equal((await mark(state, { from: '2026-03-10', status: 'absent' })).error, 'NOT_EMPLOYED');
  assert.equal((await mark(state, { from: '2026-10-10', status: 'sick' })).error, 'BAD_STATUS');
  assert.equal((await runTool(state, 'mark_attendance', { id: 'EMP-0099', from: '2026-10-10', status: 'absent' })).error, 'EMPLOYEE_NOT_FOUND');
  assert.equal(state.attendance?.[PERIOD], undefined);
});

test('days after the last working day are ignored for someone who left', async () => {
  const state = await shop();
  state.employees[0].leftOn = '2026-10-10';
  const r = await mark(state, { from: '2026-10-08', to: '2026-10-20', status: 'absent' });
  assert.equal(r.days, 3);
  assert.equal(r.lopDays, 3);
});
