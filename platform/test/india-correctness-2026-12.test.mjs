import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../src/store.mjs';
import { runTool } from '../src/tools.mjs';

function books(extra = {}) {
  const state = createState();
  state.company = { ...state.company, name: 'Asha Traders', gstin: '27AABCU9603R1ZN', state: '27', ...extra };
  return state;
}

const bill = (partyGstin) => ({ partyName: 'Supplier', ...(partyGstin ? { partyGstin } : {}), date: '2026-10-10', lines: [{ description: 'Goods', hsn: '8708', qty: 10, rate: 100, gstRate: 18 }] });

test('a purchase from a supplier with no GSTIN takes no input credit and says why', async () => {
  const state = books();
  const out = await runTool(state, 'create_purchase', bill(''));
  assert.equal(out.ok, true);
  assert.equal(out.invoice.itcEligible, false);
  assert.match(out.itcNote, /no GSTIN/);
  const itc = (await runTool(state, 'prepare_gstr3b', { period: '2026-10' })).data.itc;
  assert.equal(itc.available.cgst + itc.available.sgst + itc.available.igst, 0);
});

test('a purchase from a registered supplier still takes input credit', async () => {
  const state = books();
  const out = await runTool(state, 'create_purchase', bill('27AAACH7409R1Z1'));
  assert.equal(out.invoice.itcEligible, true);
  assert.equal(out.itcNote, undefined);
});

test('a composition dealer takes no input credit on purchases', async () => {
  const state = books({ composition: true });
  const out = await runTool(state, 'create_purchase', bill('27AAACH7409R1Z1'));
  assert.equal(out.invoice.itcEligible, false);
  assert.match(out.itcNote, /composition/);
  const itc = (await runTool(state, 'prepare_gstr3b', { period: '2026-10' })).data.itc;
  assert.equal(itc.available.cgst + itc.available.sgst, 0);
});

test('check_206ab says the section no longer raises TDS from 1 April 2025', async () => {
  const { TOOL_MAP } = await import('../src/tools.mjs');
  const tool = TOOL_MAP.get ? TOOL_MAP.get('check_206ab') : TOOL_MAP.check_206ab;
  assert.match(tool.description, /omitted by the Finance Act 2025/);
});

test('a composition dealer gets CMP-08 and GSTR-4 deadlines, not GSTR-1, GSTR-3B or GSTR-9', async () => {
  const state = books({ composition: true });
  await runTool(state, 'create_invoice', { partyName: 'Rao', date: '2026-10-10', lines: [{ description: 'W', hsn: '8708', qty: 1, rate: 1000, gstRate: 0 }] });
  const rows = (await runTool(state, 'deadlines', { asOfDate: '2026-12-05' })).data.deadlines.filter((row) => row.clientId === 'SELF');
  const kinds = new Set(rows.map((row) => row.returnType));
  assert.ok(kinds.has('CMP-08'));
  assert.equal(kinds.has('GSTR-1'), false);
  assert.equal(kinds.has('GSTR-3B'), false);
  assert.equal(kinds.has('GSTR-9'), false);
  assert.equal(rows.find((row) => row.returnType === 'CMP-08' && row.period.startsWith('Q3')).dueDate, '2027-01-18');
});

test('CMP-08 taxes net turnover at the composition rate and needs the category', async () => {
  const state = books({ composition: true });
  for (const [date, rate] of [['2026-10-10', 10000], ['2026-11-12', 5000], ['2026-12-31', 5000]]) {
    const out = await runTool(state, 'create_invoice', { partyName: 'Rao', date, lines: [{ description: 'W', hsn: '8708', qty: 1, rate, gstRate: 0 }] });
    assert.equal(out.ok, true, JSON.stringify(out));
  }
  assert.equal((await runTool(state, 'composition_return', { period: '2026-11' })).error, 'CATEGORY_REQUIRED');
  const out = await runTool(state, 'composition_return', { period: '2026-11', category: 'trader' });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.data.quarter, 'Q3 2026-27');
  assert.equal(out.data.turnover, 20000);
  assert.deepEqual(out.data.tax, { central: 100, state: 100, total: 200 });
  const normal = books();
  assert.equal((await runTool(normal, 'composition_return', { category: 'trader' })).error, 'NOT_COMPOSITION');
});

test('a sale to a registered buyer says an IRN is needed once turnover is above five crore', async () => {
  const sale = { partyName: 'Rao', partyGstin: '27AAACH7409R1Z1', date: '2026-10-10', lines: [{ description: 'W', hsn: '8708', qty: 1, rate: 1000, gstRate: 18 }] };
  const big = books({ aato: 60000000 });
  const out = await runTool(big, 'create_invoice', sale);
  assert.equal(out.eInvoice.required, true);
  assert.match(out.eInvoice.words, /IRN/);
  const retail = await runTool(big, 'create_invoice', { ...sale, partyGstin: undefined, partyName: 'Walk-in' });
  assert.equal(retail.eInvoice, undefined);
  const small = books({ aato: 30000000 });
  assert.equal((await runTool(small, 'create_invoice', sale)).eInvoice, undefined);
  const composition = books({ aato: 60000000, composition: true });
  assert.equal((await runTool(composition, 'create_invoice', { ...sale, lines: [{ description: 'W', hsn: '8708', qty: 1, rate: 1000, gstRate: 0 }] })).eInvoice, undefined);
});
