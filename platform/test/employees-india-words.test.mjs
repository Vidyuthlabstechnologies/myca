import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../src/store.mjs';
import { runTool } from '../src/tools.mjs';
import { previewOf } from '../src/chat-confirm.mjs';

const MEENA = { name: 'Meena', joinedOn: '2026-09-15', components: [{ name: 'Basic', amount: 18000 }] };

test('the India employee list and previews say deductions are worked out in payroll', async () => {
  const state = createState();
  const preview = previewOf(state, 'add_employee', MEENA);
  assert.match(preview.effects.join(' '), /Nothing is posted to the books now\. Deductions are worked out in the month’s payroll\./);
  assert.equal((await runTool(state, 'add_employee', MEENA)).ok, true);
  const change = previewOf(state, 'change_salary', { id: 'EMP-0001', effectiveFrom: '2026-11-01', components: [{ name: 'Basic', amount: 20000 }] });
  assert.match(change.effects.join(' '), /Deductions are worked out in the month’s payroll\./);
  const listed = await runTool(state, 'list_employees', { today: '2026-10-07' });
  assert.equal(listed.data.note, 'Monthly pay before any deduction. Provident fund, state insurance, professional tax and TDS are worked out in the month’s payroll.');
});

test('an India salary account needs an IFSC, not a US routing number', async () => {
  const state = createState();
  await runTool(state, 'add_employee', MEENA);
  const preview = previewOf(state, 'set_employee_bank', { id: 'EMP-0001', bankAccount: '123456789012', ifsc: '021000021' });
  assert.deepEqual(preview.blockers, ['An IFSC is 11 characters, like HDFC0001234.']);
  assert.equal((await runTool(state, 'set_employee_bank', { id: 'EMP-0001', bankAccount: '123456789012', ifsc: '021000021' })).error, 'BAD_IFSC');
  assert.equal((await runTool(state, 'add_employee', { ...MEENA, name: 'Ravi', ifsc: '021000021' })).error, 'BAD_IFSC');
  assert.equal((await runTool(state, 'set_employee_bank', { id: 'EMP-0001', bankAccount: '123456789012', ifsc: 'HDFC0001234' })).ok, true);
});

test('a US business keeps routing numbers and promises no India deductions', async () => {
  const state = createState();
  state.company = { ...(state.company || {}), country: 'US' };
  await runTool(state, 'add_employee', MEENA);
  const listed = await runTool(state, 'list_employees', { today: '2026-10-07' });
  assert.equal(listed.data.note, 'Monthly pay before any deduction.');
  assert.equal((await runTool(state, 'set_employee_bank', { id: 'EMP-0001', bankAccount: '123456789012', ifsc: '021000021' })).ok, true);
});
