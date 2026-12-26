import { billOutstanding } from './invoice.mjs';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;

function fail(error, extra = {}) {
  return { ok: false, error, ...extra };
}

function limitOf(value) {
  const asked = Number(value);
  return Number.isInteger(asked) && asked >= 1 ? Math.min(asked, MAX_LIMIT) : DEFAULT_LIMIT;
}

function cursorOf(value) {
  return typeof value === 'string' ? value.slice(0, 160) : '';
}

function slice(rows, keyOf, cursor, limit, newestFirst) {
  const keyed = rows.map((row) => ({ row, key: keyOf(row) }));
  keyed.sort((a, b) => (newestFirst ? b.key.localeCompare(a.key) : a.key.localeCompare(b.key)));
  const after = cursor ? keyed.filter((item) => (newestFirst ? item.key < cursor : item.key > cursor)) : keyed;
  const page = after.slice(0, limit);
  return { items: page.map((item) => item.row), next: after.length > limit ? page[page.length - 1].key : null, total: keyed.length };
}

function billState(bill) {
  if (bill.status === 'cancelled') return 'cancelled';
  return billOutstanding(bill) > 0.005 ? 'open' : 'paid';
}

export function listBills(state, args = {}) {
  const from = args.from == null || args.from === '' ? '' : String(args.from);
  const to = args.to == null || args.to === '' ? '' : String(args.to);
  if ((from && !ISO_DAY.test(from)) || (to && !ISO_DAY.test(to))) return fail('INVALID_DATE', { hint: 'Use YYYY-MM-DD.' });
  const wanted = args.state == null || args.state === '' ? 'all' : String(args.state);
  if (!['all', 'open', 'paid', 'cancelled'].includes(wanted)) return fail('BAD_BILL_STATE', { states: ['all', 'open', 'paid', 'cancelled'] });
  const rows = (state.purchases || []).filter((bill) => (!from || String(bill.date) >= from) && (!to || String(bill.date) <= to) && (wanted === 'all' || billState(bill) === wanted));
  const { items, next, total } = slice(rows, (bill) => `${bill.date}|${bill.id}`, cursorOf(args.cursor), limitOf(args.limit), true);
  return {
    ok: true,
    data: {
      bills: items.map((bill) => ({
        id: bill.id,
        supplierInvoiceNo: String(bill.supplierInvoiceNo || ''),
        date: bill.date,
        dueDate: String(bill.dueDate || ''),
        partyName: String(bill.partyName || ''),
        partyGstin: String(bill.partyGstin || ''),
        taxable: round2(bill.taxable),
        tax: round2(Number(bill.cgst || 0) + Number(bill.sgst || 0) + Number(bill.igst || 0) + Number(bill.cess || 0)),
        total: round2(bill.total),
        outstanding: bill.status === 'cancelled' ? 0 : round2(Math.max(0, billOutstanding(bill))),
        state: billState(bill),
        documentSha256: String(bill.documentSha256 || ''),
      })),
      next,
      total,
    },
  };
}

export function listParties(state, args = {}) {
  const kind = args.kind == null || args.kind === '' ? 'all' : String(args.kind);
  if (!['all', 'customer', 'supplier'].includes(kind)) return fail('BAD_PARTY_KIND', { kinds: ['all', 'customer', 'supplier'] });
  const search = String(args.search == null ? '' : args.search).trim().toLowerCase().slice(0, 80);
  const rows = [];
  if (kind !== 'supplier') for (const party of state.parties || []) rows.push({ kind: 'customer', party });
  if (kind !== 'customer') for (const party of state.vendors || []) rows.push({ kind: 'supplier', party });
  const matched = rows.filter(({ party }) => !search || String(party.name || '').toLowerCase().includes(search) || String(party.gstin || '').toLowerCase().includes(search));
  const { items, next, total } = slice(matched, ({ kind: k, party }) => `${String(party.name || '').toLowerCase()}|${k}|${party.accountId}`, cursorOf(args.cursor), limitOf(args.limit), false);
  return {
    ok: true,
    data: {
      parties: items.map(({ kind: k, party }) => ({ kind: k, name: String(party.name || ''), gstin: String(party.gstin || ''), state: String(party.state || ''), address: String(party.address || ''), accountId: String(party.accountId || '') })),
      next,
      total,
    },
  };
}
