import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, serialize, deserialize } from '../src/store.mjs';
import { runTool } from '../src/tools.mjs';

function books() {
  const state = createState();
  state.company = { ...state.company, name: 'Nalanda Traders', gstin: '27AABCU9603R1ZN', state: '27', country: 'IN' };
  return state;
}

async function setup() {
  const state = books();
  await runTool(state, 'set_sku_cost', { sku: 'PEN', cost: 8, price: 10, gstRate: 18, hsn: '9608', unit: 'NOS', name: 'Pen' });
  await runTool(state, 'record_stock', { sku: 'PEN', qty: 100, date: '2026-12-01', unitCost: 8 });
  return state;
}

test('alternate unit: 1 BOX = 12 NOS moves twelve per box and prices from the base price', async () => {
  const state = await setup();
  assert.equal((await runTool(state, 'set_item_units', { sku: 'PEN', unit: 'box', perBase: 12 })).ok, true);
  const sale = await runTool(state, 'create_invoice', { partyName: 'Ravi Stores', date: '2026-12-05', lines: [{ sku: 'PEN', qty: 2, unit: 'BOX', description: 'Pens' }] });
  assert.equal(sale.ok, true, JSON.stringify(sale));
  assert.equal(sale.invoice.lines[0].rate, 120);
  assert.equal(sale.invoice.lines[0].unit, 'BOX');
  assert.equal(sale.invoice.lines[0].taxable, 240);
  const pos = await runTool(state, 'stock_position', { sku: 'PEN' });
  assert.equal(JSON.stringify(pos).includes('76'), true, JSON.stringify(pos));
});

test('a party price list fills the rate; a typed rate wins; box price derives from base', async () => {
  const state = await setup();
  await runTool(state, 'set_item_units', { sku: 'PEN', unit: 'BOX', perBase: 12 });
  const made = await runTool(state, 'set_price_list', { name: 'wholesale', prices: [{ sku: 'PEN', price: 7 }, { sku: 'NOPE', price: 1 }], partyNames: ['Ravi  Stores'] });
  assert.equal(made.ok, true);
  assert.equal(made.held.length, 1);
  const a = await runTool(state, 'create_invoice', { partyName: 'ravi stores', date: '2026-12-05', lines: [{ sku: 'PEN', qty: 10, description: 'Pens' }] });
  assert.equal(a.invoice.lines[0].rate, 7);
  const b = await runTool(state, 'create_invoice', { partyName: 'Ravi Stores', date: '2026-12-05', lines: [{ sku: 'PEN', qty: 1, unit: 'BOX', description: 'Pens' }] });
  assert.equal(b.invoice.lines[0].rate, 84);
  const c = await runTool(state, 'create_invoice', { partyName: 'Ravi Stores', date: '2026-12-05', lines: [{ sku: 'PEN', qty: 1, rate: 9, description: 'Pens' }] });
  assert.equal(c.invoice.lines[0].rate, 9);
  const other = await runTool(state, 'create_invoice', { partyName: 'Someone Else', date: '2026-12-05', lines: [{ sku: 'PEN', qty: 1, description: 'Pens' }] });
  assert.equal(other.invoice.lines[0].rate, 10);
});

test('price list stored, survives save and load, and can be deleted', async () => {
  const state = await setup();
  await runTool(state, 'set_price_list', { name: 'Dealer', prices: [{ sku: 'PEN', price: 6 }], partyNames: ['A'] });
  const again = deserialize(serialize(state));
  assert.equal((await runTool(again, 'list_price_lists', {})).data.lists[0].items, 1);
  assert.equal((await runTool(again, 'delete_price_list', { name: 'dealer' })).ok, true);
  assert.equal((await runTool(again, 'list_price_lists', {})).data.lists.length, 0);
});

test('bad inputs are refused', async () => {
  const state = await setup();
  assert.equal((await runTool(state, 'set_item_units', { sku: 'PEN', unit: 'NOS', perBase: 2 })).error, 'SAME_AS_BASE');
  assert.equal((await runTool(state, 'set_item_units', { sku: 'PEN', unit: 'BOX', perBase: 0 })).error, 'BAD_FACTOR');
  assert.equal((await runTool(state, 'set_item_units', { sku: 'ZZZ', unit: 'BOX', perBase: 2 })).error, 'UNKNOWN_SKU');
  assert.equal((await runTool(state, 'set_price_list', { name: '' })).error, 'NAME_REQUIRED');
});

test('purchase in BOX adds base units at per-base cost', async () => {
  const state = await setup();
  await runTool(state, 'set_item_units', { sku: 'PEN', unit: 'BOX', perBase: 12 });
  const r = await runTool(state, 'create_purchase', { partyName: 'Supplier', date: '2026-12-06', supplierInvoiceNo: 'S1', lines: [{ sku: 'PEN', qty: 1, unit: 'BOX', rate: 96, gstRate: 18, description: 'Pens' }] });
  assert.equal(r.ok, true, JSON.stringify(r));
  const moves = state.stockMoves.filter((m) => m.ref === r.invoice.id);
  assert.equal(moves[0].qty, 12);
});
