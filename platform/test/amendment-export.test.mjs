import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../src/store.mjs';
import { runTool } from '../src/tools.mjs';
import { invoiceAsFiled } from '../src/invoice-amendments.mjs';

const DESIGN = { description: 'Design work', hsn: '998391', rate: 1.35, gstRate: 18 };

async function filedExport() {
  const state = createState();
  state.company = { ...state.company, name: 'Asha Traders', gstin: '27AABCU9603R1ZN', state: '27' };
  const made = await runTool(state, 'create_invoice', { partyName: 'Acme LLC', date: '2026-09-10', lines: [{ ...DESIGN, qty: 1000 }], exportSale: { currency: 'USD', exchangeRate: 83.3333, withTax: false } });
  assert.equal(made.ok, true, JSON.stringify(made));
  const filed = await runTool(state, 'record_filing', { returnType: 'GSTR-1', period: '2026-09', arn: 'AA270926123456A', filedOn: '2026-10-11' });
  assert.equal(filed.ok, true, JSON.stringify(filed));
  return state;
}

const amend = (state, lines) => runTool(state, 'amend_invoice', { invoiceId: state.invoices[0].id, reason: 'Quantity was wrong', date: '2026-10-12', lines });
const inRupees = (state) => state.invoices[0].lines[0].rate;

test('an export amendment at the same rate keeps the foreign figures and values the line as the invoice did', async () => {
  const state = await filedExport();
  const before = structuredClone(state.invoices[0]);
  const out = await amend(state, [{ ...DESIGN, rate: inRupees(state), qty: 2000 }]);
  assert.equal(out.ok, true, JSON.stringify(out));
  const [line] = state.invoices[0].lines;
  assert.deepEqual([line.foreignRate, line.foreignAmount], [1.35, 2700]);
  assert.equal(state.invoices[0].export.foreignTotal, 2700);
  assert.equal(before.taxable, 112499.96);
  assert.equal(line.taxable, 224999.91);
  assert.equal(invoiceAsFiled(state.invoices[0], '2026-09').export.foreignTotal, 1350);
});

test('an export amendment that changes nothing but would only re-round the rupee rate is refused as no change', async () => {
  const state = await filedExport();
  const out = await amend(state, [{ ...DESIGN, rate: inRupees(state), qty: 1000 }]);
  assert.deepEqual([out.ok, out.error], [false, 'NOTHING_CHANGED']);
});

test('an export line amended to another rupee rate carries no foreign figure rather than a made-up one', async () => {
  const state = await filedExport();
  const out = await amend(state, [{ ...DESIGN, rate: 120, qty: 1000 }]);
  assert.equal(out.ok, true, JSON.stringify(out));
  const [line] = state.invoices[0].lines;
  assert.deepEqual([line.foreignRate, line.foreignAmount, line.taxable], [undefined, undefined, 120000]);
  assert.equal(state.invoices[0].export.foreignTotal, undefined);
  assert.equal(state.invoices[0].export.currency, 'USD');
  assert.equal(invoiceAsFiled(state.invoices[0], '2026-09').export.foreignTotal, 1350);
});
