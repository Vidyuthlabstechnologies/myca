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
