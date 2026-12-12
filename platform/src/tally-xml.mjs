/**
 * TallyPrime XML export (ENVELOPE / TALLYMESSAGE / VOUCHER).
 * Protocol is Tally's published XML interface; this parser is original to Bahikhata.
 */
import { csvRows } from './text-safe.mjs';
import { soleCdata, withoutCdataMarks, xmlElements, xmlFirst, xmlOpenings, xmlSource } from './xml-scan.mjs';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function character(code) {
  const usable = Number.isInteger(code) && code >= 0x20 && code <= 0x10FFFF && !(code >= 0xD800 && code <= 0xDFFF) && code !== 0xFFFE && code !== 0xFFFF;
  if (usable || code === 0x09 || code === 0x0A || code === 0x0D) return String.fromCodePoint(code);
  return '';
}

function decodeEntities(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body) => {
    const key = body.toLowerCase();
    if (key.startsWith('#x')) return character(parseInt(body.slice(2), 16));
    if (key.startsWith('#')) return character(Number(body.slice(1)));
    return Object.hasOwn(ENTITIES, key) ? ENTITIES[key] : whole;
  });
}

function tag(source, name) {
  const found = xmlFirst(source, name);
  if (!found) return '';
  const whole = soleCdata(found.inner);
  return whole !== null ? whole.trim() : decodeEntities(withoutCdataMarks(found.inner)).trim();
}

function attr(block, name) {
  const m = block.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i'));
  return m ? decodeEntities(m[1]) : '';
}

function tallyDate(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 8) return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return raw;
}

const AMOUNT_TEXT = /[\d.\-]/;

function plainAmounts(source) {
  const amounts = [];
  for (const open of xmlOpenings(source, 'AMOUNT')) {
    let end = open.bodyFrom;
    while (end < source.text.length && AMOUNT_TEXT.test(source.text[end])) end += 1;
    if (end > open.bodyFrom && source.text.startsWith('</', end)) amounts.push(Number(source.text.slice(open.bodyFrom, end)));
  }
  return amounts;
}

function voucherAmount(source) {
  const partyAmt = xmlElements(source, 'ALLLEDGERENTRIES.LIST', { bare: true })
    .map((entry) => Number(tag(xmlSource(entry.outer, { ignoreCase: true }), 'AMOUNT')))
    .filter((n) => Number.isFinite(n) && n !== 0);
  const abs = partyAmt.length ? Math.max(...partyAmt.map(Math.abs)) : Math.max(0, ...plainAmounts(source).map(Math.abs));
  return abs;
}

export function tallyXmlToDayBookCsv(xml) {
  const text = String(xml || '');
  if (!/<ENVELOPE|<VOUCHER/i.test(text)) {
    return { ok: false, error: 'Not a Tally XML envelope (expected <ENVELOPE> or <VOUCHER>).', csv: '', count: 0 };
  }
  const blocks = xmlElements(xmlSource(text, { ignoreCase: true }), 'VOUCHER', { boundary: true, bare: true }).map((found) => found.outer);
  const header = ['Date', 'Voucher Type', 'Voucher No', 'Particulars', 'Amount', 'GSTIN', 'Narration'];
  const rows = [header];
  for (const block of blocks) {
    const b = xmlSource(block, { ignoreCase: true });
    const type = tag(b, 'VOUCHERTYPENAME') || attr(block, 'VCHTYPE') || 'Journal';
    const date = tallyDate(tag(b, 'DATE'));
    const no = tag(b, 'VOUCHERNUMBER') || tag(b, 'REFERENCE');
    const party = tag(b, 'PARTYLEDGERNAME') || tag(b, 'PARTYNAME') || 'Unknown';
    const gstin = tag(b, 'PARTYGSTIN') || tag(b, 'GSTIN') || tag(b, 'PARTYGSTINNO');
    const narr = tag(b, 'NARRATION');
    const amount = voucherAmount(b);
    if (!date) continue;
    const amountCell = Number.isFinite(amount) ? amount : '';
    rows.push([date, type, no, party.replace(/\s+/g, ' ').trim(), amountCell, gstin, narr.replace(/\s+/g, ' ').trim()]);
  }
  return { ok: true, csv: csvRows(rows), count: rows.length - 1 };
}

const DEBTOR_GROUP = /debtor|customer/i;
const CREDITOR_GROUP = /creditor|supplier|vendor/i;

function exactTag(source, name) {
  const found = xmlFirst(source, name, { exact: true });
  return found ? decodeEntities(withoutCdataMarks(found.inner)).trim() : '';
}

function masterAddress(block) {
  const lines = xmlElements(block, 'ADDRESS', { exact: true }).map((found) => decodeEntities(withoutCdataMarks(found.inner)).trim()).filter(Boolean);
  return lines.join(', ');
}

function quantityOf(raw) {
  const m = /^\s*(-?[\d.,]+)\s*(.*)$/.exec(String(raw || ''));
  return m ? { qty: Number(m[1].replace(/,/g, '')), unit: m[2].trim() } : { qty: 0, unit: '' };
}

export function tallyMastersToRows(xml) {
  const text = String(xml || '');
  if (!/<ENVELOPE|<TALLYMESSAGE|<LEDGER|<STOCKITEM/i.test(text)) return { ok: false, error: 'NOT_TALLY_XML' };
  const source = xmlSource(text, { ignoreCase: true });
  const parties = [['Party name', 'Type', 'GSTIN', 'Phone', 'Email', 'Address', 'State', 'PIN', 'Opening balance', 'Opening balance type']];
  for (const found of xmlElements(source, 'LEDGER', { boundary: true })) {
    const block = xmlSource(found.outer, { ignoreCase: true });
    const group = tag(block, 'PARENT');
    const kind = DEBTOR_GROUP.test(group) ? 'Customer' : CREDITOR_GROUP.test(group) ? 'Supplier' : '';
    const name = attr(found.outer, 'NAME') || tag(block, 'NAME');
    if (!kind || !name) continue;
    const opening = Number(tag(block, 'OPENINGBALANCE').replace(/,/g, ''));
    const amount = Number.isFinite(opening) ? Math.abs(opening) : 0;
    const direction = !amount ? '' : opening < 0 ? 'To collect' : 'To pay';
    parties.push([decodeEntities(name), kind, tag(block, 'PARTYGSTIN') || tag(block, 'GSTIN'), tag(block, 'LEDGERMOBILE') || tag(block, 'LEDGERPHONE'), tag(block, 'EMAIL'), masterAddress(block), tag(block, 'LEDSTATENAME') || tag(block, 'STATENAME'), tag(block, 'PINCODE'), amount || '', direction]);
  }
  const items = [['Item name', 'HSN', 'GST rate', 'Unit', 'Purchase price', 'Opening stock']];
  for (const found of xmlElements(source, 'STOCKITEM', { boundary: true })) {
    const block = xmlSource(found.outer, { ignoreCase: true });
    const name = attr(found.outer, 'NAME') || tag(block, 'NAME');
    if (!name) continue;
    const { qty, unit } = quantityOf(tag(block, 'OPENINGBALANCE'));
    const value = Math.abs(Number(tag(block, 'OPENINGVALUE').replace(/,/g, '')));
    const rates = xmlElements(xmlSource(found.outer, { ignoreCase: true }), 'RATEDETAILS.LIST', { bare: false }).map((rate) => ({ head: exactTag(xmlSource(rate.outer, { ignoreCase: true }), 'GSTRATEDUTYHEAD').toUpperCase(), rate: exactTag(xmlSource(rate.outer, { ignoreCase: true }), 'GSTRATE') }));
    const rate = rates.find((r) => r.head === 'IGST' && r.rate)?.rate || '';
    items.push([decodeEntities(name), tag(block, 'HSNCODE') || tag(block, 'HSN'), rate, tag(block, 'BASEUNITS') || unit, qty > 0 && Number.isFinite(value) && value > 0 ? Math.round((value / qty) * 100) / 100 : '', qty > 0 ? qty : '']);
  }
  return { ok: true, parties, items };
}
