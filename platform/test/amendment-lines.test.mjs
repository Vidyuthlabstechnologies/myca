import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../src/store.mjs';
import { runTool } from '../src/tools.mjs';
import { invoicesToGstr1Json } from '../src/gstr1-json.mjs';

const RICE = { description: 'Rice', hsn: '1006', rate: 200, gstRate: 0 };
const BAG = { description: 'Jute bag', hsn: '6305', rate: 100, gstRate: 18 };

async function filedInvoice() {
  const state = createState();
  state.company = { ...state.company, name: 'Asha Traders', gstin: '27AABCU9603R1ZN', state: '27' };
  const made = await runTool(state, 'create_invoice', { partyName: 'Kiran Stores', partyGstin: '27AAACH7409R1Z1', date: '2026-09-10', lines: [{ ...RICE, qty: 10, unit: 'KGS', sku: 'RICE', supply: 'exempt' }, { ...BAG, qty: 5, unit: 'NOS', sku: 'BAG' }] });
  assert.equal(made.ok, true, JSON.stringify(made));
  const filed = await runTool(state, 'record_filing', { returnType: 'GSTR-1', period: '2026-09', arn: 'AA270926123456A', filedOn: '2026-10-11' });
  assert.equal(filed.ok, true, JSON.stringify(filed));
  return state;
}

const amend = (state, lines) => runTool(state, 'amend_invoice', { invoiceId: state.invoices[0].id, reason: 'Quantity was wrong', date: '2026-10-12', lines });

test('amending an invoice keeps the supply type, unit and item code of each line', async () => {
  const state = await filedInvoice();
  const out = await amend(state, [{ ...RICE, qty: 12 }, { ...BAG, qty: 5 }]);
  assert.equal(out.ok, true, JSON.stringify(out));
  const [rice, bag] = state.invoices[0].lines;
  assert.deepEqual([rice.supply, rice.unit, rice.sku, rice.qty], ['exempt', 'KGS', 'RICE', 12]);
  assert.deepEqual([bag.supply, bag.unit, bag.sku], [undefined, 'NOS', 'BAG']);
  const note = await runTool(state, 'create_credit_note', { invoiceId: state.invoices[0].id, reason: 'Goods returned', date: '2026-10-20' });
  assert.equal(note.ok, true, JSON.stringify(note));
  const october = invoicesToGstr1Json(state.company, state.invoices, '102026', { creditNotes: state.creditNotes });
  assert.deepEqual(state.creditNotes[0].lines.map((line) => [line.supply, line.unit]), [['exempt', 'KGS'], [undefined, 'NOS']]);
  assert.ok(october);
});

test('lines amended in another order keep their own details', async () => {
  const state = await filedInvoice();
  const out = await amend(state, [{ ...BAG, qty: 6 }, { ...RICE, qty: 10 }]);
  assert.equal(out.ok, true, JSON.stringify(out));
  const [bag, rice] = state.invoices[0].lines;
  assert.deepEqual([bag.unit, bag.sku, bag.supply], ['NOS', 'BAG', undefined]);
  assert.deepEqual([rice.unit, rice.sku, rice.supply], ['KGS', 'RICE', 'exempt']);
});

test('a line amended to a taxable rate drops the exempt marking, and a new line carries nothing over', async () => {
  const state = await filedInvoice();
  const out = await amend(state, [{ ...RICE, qty: 10, gstRate: 5 }, { description: 'Freight', hsn: '9965', qty: 1, rate: 300, gstRate: 18 }]);
  assert.equal(out.ok, true, JSON.stringify(out));
  const [rice, freight] = state.invoices[0].lines;
  assert.deepEqual([rice.supply, rice.unit, rice.sku], [undefined, 'KGS', 'RICE']);
  assert.deepEqual([freight.supply, freight.unit, freight.sku], [undefined, undefined, undefined]);
});

test('the amendment keeps the lines as filed', async () => {
  const state = await filedInvoice();
  await amend(state, [{ ...RICE, qty: 12 }, { ...BAG, qty: 5 }]);
  const [record] = state.invoices[0].amendments;
  assert.deepEqual(record.before.lines.map((line) => [line.qty, line.supply]), [[10, 'exempt'], [5, undefined]]);
  assert.deepEqual(record.after.lines.map((line) => [line.qty, line.supply]), [[12, 'exempt'], [5, undefined]]);
});
