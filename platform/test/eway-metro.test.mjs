import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../src/store.mjs';
import { createInvoice } from '../src/invoice.mjs';
import { ewayBillPartA, planTransport, transportWords } from '../src/eway-bill.mjs';
import { EWB_REQUEST_BUILDERS } from '../src/ewb-adapter.mjs';
import { planTransportFromChat } from '../src/eway-intent.mjs';
import { transportPreview } from '../src/confirm-sales-purchases.mjs';
import { validateAssistantToolCall } from '../src/assistant-contract.mjs';

function books() {
  const state = createState();
  state.company = { ...state.company, name: 'Asha Traders', gstin: '27AABCU9603R1ZN', state: '27', address: '4 Mill Lane, Pune 411001' };
  const out = createInvoice(state, { id: 'INV-0001', date: '2026-12-01', partyName: 'Gujarat Mills', partyGstin: '24AAACF7856R1ZY', partyAddress: '7 Ring Road, Surat 395002', lines: [{ description: 'Cloth', hsn: '5208', qty: 100, rate: 1000, gstRate: 5 }] });
  assert.notEqual(out.ok, false, JSON.stringify(out));
  return state;
}

const BY_METRO = { invoiceId: 'INV-0001', mode: 'metro', distanceKm: 40, docNo: 'MR12345' };

test('goods moved by metro rail go on the e-way bill as transport mode 6', () => {
  const state = books();
  const planned = planTransport(state, BY_METRO);
  assert.equal(planned.ok, true, JSON.stringify(planned));
  assert.match(transportWords(planned.transport), /40 km by metro rail, document MR12345/);
  planned.invoice.transport = planned.transport;
  const built = ewayBillPartA(state, planned.invoice);
  assert.equal(built.ok, true, JSON.stringify(built));
  assert.equal(built.partA.transMode, '6');
  assert.equal(validateAssistantToolCall('set_transport', BY_METRO).ok, true);
});

test('metro rail needs the transport document number, and the refusal says so in words', () => {
  const preview = transportPreview(books(), { ...BY_METRO, docNo: '' });
  assert.deepEqual(preview.blockers, ['For movement by metro rail, say the transport document number.']);
});

test('an invoice with an IRN is not sent to the e-invoice portal with a mode it does not take', () => {
  const state = books();
  state.invoices[0].transport = planTransport(state, BY_METRO).transport;
  state.invoices[0].irn = 'a'.repeat(64);
  const built = EWB_REQUEST_BUILDERS.ewb_generate({ params: { invoiceId: 'INV-0001' }, state });
  assert.equal(built.ok, false);
  assert.equal(built.error, 'EWB_METRO_NEEDS_PORTAL');
  assert.match(built.hint, /e-way bill portal/);
});

test('chat reads metro rail as the mode, not as the transporter or plain rail', () => {
  const plan = planTransportFromChat('transport for INV-0001 by metro rail, 40 km, doc no MR12345');
  assert.equal(plan.name, 'set_transport');
  assert.equal(plan.args.mode, 'metro');
  assert.equal(plan.args.docNo, 'MR12345');
  assert.equal(plan.args.transporterName, undefined);
  assert.equal(planTransportFromChat('transport for INV-0001 by rail, 400 km, rr no 998877').args.mode, 'rail');
});
