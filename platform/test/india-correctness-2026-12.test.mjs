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

function deductor(extra = {}) {
  const state = books(extra);
  state.company.tdsDeductor = true;
  state.company.tan = 'MUMA12345B';
  return state;
}

const commission = (amount, date, extra = {}) => ({ partyName: 'Agent Co', date, lines: [{ description: 'Commission', hsn: '9983', qty: 1, rate: amount, gstRate: 0 }], tdsSection: '194H', payeePan: 'ABCPE1234F', ...extra });

test('194H takes 2% on commission once the year passes 20,000 and nothing before', async () => {
  const state = deductor();
  const first = await runTool(state, 'create_purchase', commission(15000, '2026-10-05'));
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.invoice.tds.amount, 0);
  const second = await runTool(state, 'create_purchase', commission(10000, '2026-11-05'));
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.equal(second.invoice.tds.section, '194H');
  assert.equal(second.invoice.tds.rate, 2);
  assert.equal(second.invoice.tds.amount, 500);
});

test('194Q takes 0.1% only on purchases above 50 lakh and only from a buyer above 10 crore', async () => {
  const goods = (amount, date) => ({ partyName: 'Mills', partyGstin: '27AAACH7409R1Z1', date, lines: [{ description: 'Cloth', hsn: '5208', qty: 1, rate: amount, gstRate: 0 }], tdsSection: '194Q', payeePan: 'AAACH7409R' });
  const big = deductor({ aato: 200000000 });
  const below = await runTool(big, 'create_purchase', goods(4000000, '2026-10-05'));
  assert.equal(below.ok, true, JSON.stringify(below));
  assert.equal(below.invoice.tds.amount, 0);
  const over = await runTool(big, 'create_purchase', goods(2000000, '2026-11-05'));
  assert.equal(over.invoice.tds.rate, 0.1);
  assert.equal(over.invoice.tds.amount, 1000);
  const small = deductor({ aato: 50000000 });
  const none = await runTool(small, 'create_purchase', goods(9000000, '2026-10-05'));
  assert.equal(none.ok, true, JSON.stringify(none));
  assert.equal(none.invoice.tds.amount, 0);
});

test('rule 42 reverses common credit in proportion to exempt turnover and shows it in GSTR-3B', async () => {
  const state = books();
  const taxed = await runTool(state, 'create_invoice', { partyName: 'A', partyGstin: '27AAACH7409R1Z1', date: '2026-10-05', lines: [{ description: 'Taxable', hsn: '8708', qty: 1, rate: 80000, gstRate: 18 }] });
  const exempt = await runTool(state, 'create_invoice', { partyName: 'B', partyGstin: '27AAACH7409R1Z1', date: '2026-10-06', lines: [{ description: 'Exempt', hsn: '0701', qty: 1, rate: 20000, gstRate: 0, supply: 'exempt' }] });
  assert.equal(taxed.ok && exempt.ok, true, JSON.stringify([taxed, exempt]));
  const common = await runTool(state, 'create_purchase', { ...bill('27AAACH7409R1Z1'), itcUse: 'common', lines: [{ description: 'Rent', hsn: '9972', qty: 1, rate: 10000, gstRate: 18 }] });
  const onlyExempt = await runTool(state, 'create_purchase', { ...bill('27AAACH7409R1Z1'), itcUse: 'exempt', lines: [{ description: 'Rack', hsn: '9403', qty: 1, rate: 5000, gstRate: 18 }] });
  assert.equal(common.invoice.itcEligible, true);
  assert.equal(onlyExempt.invoice.itcEligible, false);
  assert.match(onlyExempt.itcNote, /17\(2\)/);
  const draft = (await runTool(state, 'prepare_gstr3b', { period: '2026-10' })).data;
  assert.equal(draft.itc.rule42.cgst, 180);
  assert.equal(draft.itc.rule42.sgst, 180);
  assert.equal(draft.itc.available.cgst, 720);
});

test('interest on credit reversed is 24% from use when wrongly taken and 18% from taking under rule 37', async () => {
  const state = books();
  const wrong = await runTool(state, 'itc_interest', { amount: 10000, from: '2026-04-01', to: '2026-10-01', reason: 'wrongly-availed-and-utilised' });
  assert.equal(wrong.ok, true, JSON.stringify(wrong));
  assert.equal(wrong.data.days, 183);
  assert.equal(wrong.data.interest, 1203.29);
  const r37 = await runTool(state, 'itc_interest', { amount: 10000, from: '2026-04-01', to: '2026-10-01', reason: 'rule-37-unpaid-supplier' });
  assert.equal(r37.data.interest, 902.47);
  assert.equal((await runTool(state, 'itc_interest', { amount: 10000, from: '2026-10-01', to: '2026-04-01', reason: 'rule-37-unpaid-supplier' })).error, 'BAD_DATES');
});

async function mixedBooks() {
  const state = books();
  const sale = (date, rate, extra = {}) => runTool(state, 'create_invoice', { partyName: 'A', partyGstin: '27AAACH7409R1Z1', date, lines: [{ description: 'Goods', hsn: '8708', qty: 1, rate, gstRate: extra.supply ? 0 : 18, ...extra }] });
  assert.equal((await sale('2026-10-05', 80000)).ok, true);
  assert.equal((await sale('2026-10-06', 20000, { supply: 'exempt' })).ok, true);
  assert.equal((await sale('2026-11-05', 100000)).ok, true);
  return state;
}

test('rule 43 spreads common credit on capital goods over 60 months and reverses the exempt share each month', async () => {
  const state = await mixedBooks();
  const bill = await runTool(state, 'create_purchase', { ...bill27(), itcUse: 'common', capitalGoods: true, lines: [{ description: 'Machine', hsn: '8479', qty: 1, rate: 600000, gstRate: 18 }] });
  assert.equal(bill.invoice.capitalGoods, true);
  const october = (await runTool(state, 'prepare_gstr3b', { period: '2026-10' })).data.itc.rule42;
  assert.equal(october.cgst, 180);
  assert.equal(october.sgst, 180);
  const november = await runTool(state, 'prepare_gstr3b', { period: '2026-11' });
  assert.equal(november.data.itc.rule42.cgst, 0);
});

test('rule 42 annual true-up lands in the September return and reclaims an over-reversal', async () => {
  const state = await mixedBooks();
  await runTool(state, 'create_purchase', { ...bill27(), itcUse: 'common', lines: [{ description: 'Rent', hsn: '9972', qty: 1, rate: 10000, gstRate: 18 }] });
  const october = (await runTool(state, 'prepare_gstr3b', { period: '2026-10' })).data.itc.rule42;
  assert.equal(october.cgst, 180);
  const september = (await runTool(state, 'prepare_gstr3b', { period: '2027-09' })).data.itc.rule42;
  assert.equal(september.trueUp.cgstAnnual, 90);
  assert.equal(september.cgst, -90);
});

function bill27() {
  return { partyName: 'Supplier', partyGstin: '27AAACH7409R1Z1', date: '2026-10-10' };
}
