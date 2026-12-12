import { inflateRawSync } from 'node:zlib';
import { gstin as gstinRules } from './sprint-load.mjs';
import { ensureParty, ensureVendor } from './invoice.mjs';
import { planSkuCost, recordStock, skus } from './sku-margins.mjs';
import { isoDate, localToday } from './dates.mjs';
import { createAccounts, createTransfers, paise } from './ledger.mjs';
import { isPeriodLocked } from './period-lock.mjs';
import { tallyMastersToRows } from './tally-xml.mjs';


const MAX_ROWS = 5000;
const MAX_CELL = 400;
const GST_RATES = new Set([0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40]);


const text = (value) => String(value == null ? '' : value).replace(/^﻿/, '').trim();

function splitDelimited(content) {
  const body = String(content).replace(/^﻿/, '');
  const firstLine = body.split(/\r?\n/, 1)[0] || '';
  const count = (ch) => firstLine.split(ch).length - 1;
  const sep = count('\t') > count(',') && count('\t') >= count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
  const rows = [];
  let row = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"') {
        if (body[i + 1] === '"') { cur += '"'; i += 1; } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && body[i + 1] === '\n') i += 1;
      row.push(cur);
      cur = '';
      if (row.some((c) => text(c))) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => text(c))) rows.push(row);
  return rows;
}

function unzip(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('NOT_XLSX');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = new Map();
  for (let i = 0; i < count; i += 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error('NOT_XLSX');
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 24);
    const nameLen = buffer.readUInt16LE(at + 28);
    const extra = buffer.readUInt16LE(at + 30);
    const comment = buffer.readUInt16LE(at + 32);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLen);
    const dataAt = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (size > 50 * 1024 * 1024) throw new Error('XLSX_TOO_BIG');
    if (/^xl\/(worksheets\/sheet\d+\.xml|sharedStrings\.xml|workbook\.xml)$/.test(name)) {
      const raw = buffer.subarray(dataAt, dataAt + size);
      files.set(name, method === 0 ? raw.toString('utf8') : inflateRawSync(raw, { maxOutputLength: 80 * 1024 * 1024 }).toString('utf8'));
    }
    at += 46 + nameLen + extra + comment;
  }
  return files;
}

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return XML_ENTITIES[e.toLowerCase()] ?? m;
});

function columnIndex(ref) {
  let n = 0;
  for (const ch of /^[A-Z]+/i.exec(ref)?.[0] || 'A') n = n * 26 + ch.toUpperCase().charCodeAt(0) - 64;
  return n - 1;
}

function readXlsx(buffer) {
  const files = unzip(buffer);
  const sheet = files.get('xl/worksheets/sheet1.xml') || [...files].find(([name]) => name.startsWith('xl/worksheets/'))?.[1];
  if (!sheet) throw new Error('NOT_XLSX');
  const shared = [];
  for (const si of (files.get('xl/sharedStrings.xml') || '').match(/<si\b[\s\S]*?<\/si>/g) || []) {
    shared.push(unxml([...si.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join('')));
  }
  const rows = [];
  for (const rowXml of sheet.match(/<row\b[\s\S]*?<\/row>/g) || []) {
    if (rows.length > MAX_ROWS + 40) break;
    const cells = [];
    for (const m of rowXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = m[1];
      const ref = /\br="([A-Z]+)\d+"/i.exec(attrs);
      const kind = /\bt="(\w+)"/.exec(attrs)?.[1];
      const inner = m[2] || '';
      let value = '';
      if (kind === 's') value = shared[Number(/<v>(\d+)<\/v>/.exec(inner)?.[1])] ?? '';
      else if (kind === 'inlineStr') value = unxml([...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''));
      else value = unxml(/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? '');
      cells[ref ? columnIndex(ref[1]) : cells.length] = value;
    }
    const filled = Array.from(cells, (c) => c ?? '');
    if (filled.some((c) => text(c))) rows.push(filled);
  }
  return rows;
}

export function readTable(content, which) {
  const raw = String(content ?? '');
  if (/^\s*<(?:\?xml|ENVELOPE|TALLYMESSAGE|LEDGER|STOCKITEM)/i.test(raw)) {
    const masters = tallyMastersToRows(raw);
    if (!masters.ok) return { ok: false, error: 'UNREADABLE_FILE' };
    return { ok: true, rows: which === 'items' ? masters.items : masters.parties, format: 'tally-xml' };
  }
  const data = /^data:[^;,]*(?:;[^;,]*)*;base64,/i.exec(raw);
  if (data) {
    const buffer = Buffer.from(raw.slice(data[0].length), 'base64');
    if (buffer.length > 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
      try { return { ok: true, rows: readXlsx(buffer), format: 'xlsx' }; } catch (error) { return { ok: false, error: error.message === 'XLSX_TOO_BIG' ? 'FILE_TOO_BIG' : 'UNREADABLE_FILE' }; }
    }
    if (/^data:(?:application\/vnd\.ms-excel|application\/x-msexcel)/i.test(raw) && buffer[0] === 0xd0) return { ok: false, error: 'OLD_XLS', hint: 'Save the sheet as .xlsx or CSV and attach that.' };
    return { ok: true, rows: splitDelimited(buffer.toString('utf8')), format: 'csv' };
  }
  if (!raw.trim()) return { ok: false, error: 'EMPTY' };
  return { ok: true, rows: splitDelimited(raw), format: 'csv' };
}


const PARTY_COLUMNS = {
  name: ['party name', 'name', 'customer name', 'supplier name', 'vendor name', 'ledger name', 'ledger', 'account name', 'party', 'customer', 'supplier', 'vendor', 'company name', 'display name', 'contact name', 'name of party'],
  gstin: ['gstin', 'gstin/uin', 'gst no', 'gst no.', 'gst number', 'gstin no', 'gstin number', 'gst identification number', 'gstin / uin', 'gst', 'gst in', 'party gstin'],
  phone: ['phone', 'phone number', 'phone no', 'mobile', 'mobile no', 'mobile number', 'contact number', 'contact no', 'whatsapp', 'tel', 'telephone'],
  email: ['email', 'email id', 'e-mail', 'email address', 'mail'],
  address: ['address', 'billing address', 'address line 1', 'address 1', 'street', 'party address', 'addr', 'address line1'],
  city: ['city', 'town', 'district'],
  state: ['state', 'state name', 'place of supply', 'state code', 'billing state'],
  pin: ['pin', 'pincode', 'pin code', 'postal code', 'zip', 'zip code'],
  pan: ['pan', 'pan no', 'pan number', 'income tax pan'],
  kind: ['type', 'party type', 'kind', 'category', 'customer/supplier', 'ledger type', 'group', 'under'],
  opening: ['opening balance', 'balance', 'opening bal', 'closing balance', 'opening amount', 'current balance'],
  openingType: ['opening balance type', 'balance type', 'dr/cr', 'to collect/to pay', 'receivable/payable', 'type of balance'],
};

const ITEM_COLUMNS = {
  sku: ['sku', 'item code', 'item id', 'product code', 'code', 'item no', 'part no', 'part number', 'sku code', 'stock item code', 'barcode no'],
  name: ['name', 'item name', 'product name', 'item', 'product', 'description', 'stock item', 'name of item', 'title', 'particulars'],
  hsn: ['hsn', 'hsn code', 'hsn/sac', 'hsn / sac', 'sac', 'hsn no', 'hsn sac', 'hsn/sac code', 'hsn_sac', 'hsn sac code'],
  gstRate: ['gst rate', 'gst %', 'gst%', 'tax rate', 'tax %', 'tax', 'gst', 'igst %', 'igst rate', 'rate of tax', 'gst rate (%)', 'tax rate (%)', 'gst rate %', 'gst percent', 'igst'],
  unit: ['unit', 'uqc', 'uom', 'primary unit', 'base unit', 'unit of measure', 'units'],
  price: ['sale price', 'selling price', 'sales price', 'price', 'mrp', 'rate', 'sale rate', 'selling rate', 'unit price', 'sales rate', 'retail price', 'item sale price'],
  cost: ['purchase price', 'cost', 'cost price', 'unit cost', 'buying price', 'purchase rate', 'purchase cost', 'landed cost', 'item purchase price'],
  stock: ['opening stock', 'opening stock quantity', 'current stock', 'stock', 'quantity', 'qty', 'current stock quantity', 'stock quantity', 'opening quantity', 'closing stock', 'opening qty'],
  barcode: ['barcode', 'bar code', 'ean', 'upc', 'item barcode'],
  reorder: ['reorder level', 'min stock', 'minimum stock', 'low stock level', 'min stock to maintain', 'minimum stock quantity', 're-order level'],
  inclusive: ['sale price type', 'price type', 'tax inclusive', 'inclusive of tax', 'sale price is inclusive of tax', 'with tax'],
};

const norm = (h) => text(h).toLowerCase().replace(/[.:*]/g, '').replace(/\s+/g, ' ').trim();

function findHeader(rows, columns, required) {
  for (let r = 0; r < Math.min(rows.length, 15); r += 1) {
    const lower = rows[r].map(norm);
    const idx = {};
    for (const [canon, names] of Object.entries(columns)) {
      const i = lower.findIndex((h) => names.some((name) => norm(name) === h));
      if (i >= 0) idx[canon] = i;
    }
    if (required.every((k) => idx[k] != null)) return { row: r, idx };
  }
  return null;
}


const REASONS = {
  NAME_REQUIRED: 'The name is empty.',
  BAD_GSTIN: 'The GSTIN is not valid.',
  GSTIN_PAN_MISMATCH: 'The PAN column does not match the PAN inside the GSTIN.',
  BAD_PAN: 'The PAN is not in the form AAAAA9999A.',
  BAD_PHONE: 'The phone number is not a 10-digit Indian mobile number.',
  BAD_EMAIL: 'The email address is not valid.',
  BAD_PIN: 'The PIN code is not 6 digits.',
  BAD_STATE: 'The state is not one MyCA knows.',
  DUPLICATE_IN_FILE: 'The same party appears again in this file; the first row was used.',
  SKU_REQUIRED: 'There is no item code and no name to make one from.',
  BAD_AMOUNT: 'A price, cost or quantity is not a number of zero or more.',
  BAD_RATE: 'The GST rate is not one of 0, 0.25, 3, 5, 12, 18, 28 or 40.',
  BAD_HSN: 'The HSN or SAC is not 4, 6 or 8 digits.',
  BAD_UNIT: 'The unit is not a GST unit (UQC) such as NOS, PCS, KGS, LTR, MTR, BOX.',
  BAD_BARCODE: 'The barcode is not 4 to 32 letters, digits or dashes.',
  BARCODE_IN_USE: 'Another item already has that barcode.',
  RATE_REQUIRED: 'The GST rate is empty; set it so invoices tax this item correctly.',
  TOO_MANY_ROWS: `Only the first ${MAX_ROWS} rows are read per file; import the rest as a second file.`,
  OPENING_ALREADY_POSTED: 'An opening balance is already posted for this party; it was not posted again.',
  PERIOD_LOCKED: 'The books are locked on the opening balance date; the party was added but the balance was not posted.',
  KIND_UNKNOWN: 'The party type is not customer or supplier; say which with the kind option.',
};

export const reasonWords = (code) => REASONS[code] || code;

const SUPPLIER_WORDS = /supplier|vendor|creditor|purchase|payable/i;
const CUSTOMER_WORDS = /customer|client|debtor|sale|receivable|buyer/i;

let stateTable = null;
function stateByName(value) {
  const said = text(value);
  if (!said) return '';
  if (/^\d{1,2}$/.test(said)) return gstinRules.STATE_CODES?.[said.padStart(2, '0')] ? said.padStart(2, '0') : null;
  stateTable ||= Object.entries(gstinRules.STATE_CODES || {}).map(([code, name]) => [code, String(name).toLowerCase().replace(/[^a-z]/g, '')]);
  const key = said.toLowerCase().replace(/[^a-z]/g, '');
  const hit = stateTable.find(([, name]) => name === key) || stateTable.find(([, name]) => key.length >= 4 && (name.startsWith(key) || key.startsWith(name)));
  return hit ? hit[0] : null;
}

function cell(cells, i) {
  return i == null ? '' : text(cells[i]).slice(0, MAX_CELL);
}

function number(value) {
  const raw = text(value).replace(/[₹,\s]|rs\.?/gi, '');
  if (raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}

function rateOf(value) {
  const raw = text(value).replace(/(?:igst|gst|cgst\+sgst|tax)\s*@?/gi, '').replace('%', '').trim();
  if (raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return NaN;
  return n > 0 && n < 1 && !GST_RATES.has(n) ? Math.round(n * 10000) / 100 : n;
}


export function parseParties(content, { kind } = {}) {
  const table = readTable(content, 'parties');
  if (!table.ok) return table;
  const header = findHeader(table.rows, PARTY_COLUMNS, ['name']);
  if (!header) return { ok: false, error: 'NO_HEADER', need: 'a Party name (or Name) column; GSTIN, phone, email, address and state are read when present', header: table.rows[0] || [] };
  const { idx } = header;
  const lines = [];
  const held = [];
  const warnings = [];
  const seen = new Set();
  for (const [n, cells] of table.rows.slice(header.row + 1).entries()) {
    const row = header.row + n + 2;
    if (cells.every((c) => !text(c))) continue;
    if (lines.length + held.length >= MAX_ROWS) { held.push({ row, reason: 'TOO_MANY_ROWS' }); break; }
    const name = cell(cells, idx.name).replace(/\s+/g, ' ').slice(0, 120);
    const fail = (reason, extra = {}) => held.push({ row, reason, name, ...extra });
    if (!name) { fail('NAME_REQUIRED'); continue; }
    const gstinRaw = cell(cells, idx.gstin).toUpperCase().replace(/\s/g, '');
    const unregistered = !gstinRaw || /^(?:NA|N\/A|NIL|NONE|UNREGISTERED|-+|0)$/.test(gstinRaw);
    const notes = [];
    let gstin = '';
    let stateCode = '';
    if (!unregistered) {
      const checked = gstinRules.validateGstin(gstinRaw);
      const structural = (checked.errors || []).filter((e) => e.code !== 'CHECK_DIGIT_MISMATCH');
      if (structural.length) { fail('BAD_GSTIN', { value: gstinRaw, detail: structural.map((e) => e.message).join('; ') }); continue; }
      gstin = gstinRaw;
      stateCode = gstin.slice(0, 2);
      if ((checked.errors || []).some((e) => e.code === 'CHECK_DIGIT_MISMATCH')) notes.push('The GSTIN check digit does not match; check it against the GST portal.');
    }
    const panCell = cell(cells, idx.pan).toUpperCase();
    if (panCell) {
      if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panCell)) { fail('BAD_PAN', { value: panCell }); continue; }
      if (gstin && gstin.slice(2, 12) !== panCell) { fail('GSTIN_PAN_MISMATCH', { value: panCell }); continue; }
    }
    const phoneRaw = cell(cells, idx.phone);
    let phone = '';
    if (phoneRaw) {
      phone = phoneRaw.replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '');
      if (!/^[6-9]\d{9}$/.test(phone)) { fail('BAD_PHONE', { value: phoneRaw }); continue; }
    }
    const email = cell(cells, idx.email).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { fail('BAD_EMAIL', { value: email }); continue; }
    const pin = cell(cells, idx.pin).replace(/\s/g, '');
    if (pin && !/^[1-9]\d{5}$/.test(pin)) { fail('BAD_PIN', { value: pin }); continue; }
    if (!stateCode && idx.state != null && cell(cells, idx.state)) {
      const found = stateByName(cells[idx.state]);
      if (found === null) { fail('BAD_STATE', { value: cell(cells, idx.state) }); continue; }
      stateCode = found;
    }
    const kindCell = cell(cells, idx.kind);
    const rowKind = kind || (SUPPLIER_WORDS.test(kindCell) ? 'supplier' : CUSTOMER_WORDS.test(kindCell) ? 'customer' : '');
    const resolved = rowKind || (kindCell ? '' : 'customer');
    if (!resolved) { fail('KIND_UNKNOWN', { value: kindCell }); continue; }
    const key = `${resolved}|${gstin || name.toLowerCase()}`;
    if (seen.has(key)) { held.push({ row, reason: 'DUPLICATE_IN_FILE', name, soft: true }); continue; }
    seen.add(key);
    const address = [cell(cells, idx.address), cell(cells, idx.city), pin].filter(Boolean).join(', ').slice(0, 200);
    const opening = idx.opening == null ? null : number(cells[idx.opening]);
    if (Number.isNaN(opening) || (opening != null && opening < 0)) { fail('BAD_AMOUNT', { value: cell(cells, idx.opening) }); continue; }
    const typeCell = cell(cells, idx.openingType);
    const saysPay = /pay|\bcr\b|credit|we owe|creditor/i.test(typeCell);
    const saysCollect = /collect|receiv|\bdr\b|debit|owes? us|debtor/i.test(typeCell);
    const owedToUs = !opening ? 0 : saysPay ? -opening : saysCollect ? opening : resolved === 'supplier' ? -opening : opening;
    lines.push({ row, kind: resolved, name, gstin, stateCode, address, phone, email, owedToUs, notes });
    if (notes.length) warnings.push(...notes.map((note) => ({ row, name, note })));
  }
  if (!lines.length) return { ok: false, error: 'NO_ROWS', held };
  return { ok: true, lines, held, warnings, format: table.format };
}

function partyExists(state, line) {
  const list = line.kind === 'supplier' ? state.vendors : state.parties;
  const lower = line.name.toLowerCase();
  return (list || []).find((p) => (line.gstin ? String(p.gstin || '').toUpperCase() === line.gstin : !p.gstin && String(p.name).toLowerCase() === lower));
}

export function planPartyImport(state, args = {}) {
  const parsed = parseParties(args.csv, { kind: args.kind });
  if (!parsed.ok) return parsed;
  const added = [];
  const updated = [];
  const same = [];
  for (const line of parsed.lines) {
    const found = partyExists(state, line);
    if (!found) added.push(line);
    else if ((line.address && line.address !== found.address) || (line.phone && line.phone !== found.phone) || (line.email && line.email !== found.email)) updated.push(line);
    else same.push(line);
  }
  return { ok: true, parsed, added, updated, same };
}

const OPENING_EQUITY = 3900;
const OPENING_CODE = 'OPENING-PARTY';

function openingEquity(state) {
  if (!state.ledger.accounts.has(BigInt(OPENING_EQUITY))) {
    createAccounts(state.ledger, [{ id: OPENING_EQUITY, code: String(OPENING_EQUITY), name: 'Opening balance equity', type: 'equity', flags: 0 }]);
  }
}

function openingDateOf(args) {
  if (args.openingDate == null || args.openingDate === '') return localToday();
  return isoDate(args.openingDate) || null;
}

function postOpening(state, line, party, on) {
  const key = `OPENING-${party.accountId}`;
  if ((state.ledger?.transfers || []).some((t) => t.code === OPENING_CODE && t.invoiceId === key)) return { ok: false, reason: 'OPENING_ALREADY_POSTED' };
  if (isPeriodLocked(state, on)) return { ok: false, reason: 'PERIOD_LOCKED' };
  openingEquity(state);
  const amount = Math.abs(line.owedToUs);
  const owesUs = line.owedToUs > 0;
  const partyAccount = party.accountId;
  const debit = owesUs ? partyAccount : OPENING_EQUITY;
  const credit = owesUs ? OPENING_EQUITY : partyAccount;
  state.transferSeq = (state.transferSeq || 100000) + 1;
  const result = createTransfers(state.ledger, [{ id: BigInt(state.transferSeq), debitAccountId: debit, creditAccountId: credit, amount: paise(amount), code: OPENING_CODE, invoiceId: key, userData: isoDate(on) || 0 }]);
  return result[0]?.ok === false ? { ok: false, reason: String(result[0].error || 'POST_FAILED').toUpperCase() } : { ok: true, amount, owesUs };
}

export function importParties(state, args = {}) {
  const plan = planPartyImport(state, args);
  if (!plan.ok) return plan;
  const on = args.openingBalances === false ? null : openingDateOf(args);
  if (args.openingBalances !== false && !on) return { ok: false, error: 'INVALID_DATE', date: args.openingDate };
  let customers = 0;
  let suppliers = 0;
  const openingHeld = [];
  let receivable = 0;
  let payable = 0;
  let openingPosted = 0;
  for (const line of [...plan.added, ...plan.updated]) {
    const make = line.kind === 'supplier' ? ensureVendor : ensureParty;
    const party = make(state, { name: line.name, gstin: line.gstin, stateCode: line.stateCode, ...(line.address ? { address: line.address } : {}) });
    if (line.phone) party.phone = line.phone;
    if (line.email) party.email = line.email;
    if (line.kind === 'supplier' && line.address) party.address = line.address.slice(0, 200);
    if (plan.added.includes(line)) { if (line.kind === 'supplier') suppliers += 1; else customers += 1; }
    if (on && line.owedToUs) {
      const posted = postOpening(state, line, party, on);
      if (!posted.ok) openingHeld.push({ row: line.row, reason: posted.reason, name: line.name, soft: posted.reason === 'OPENING_ALREADY_POSTED' });
      else {
        openingPosted += 1;
        if (posted.owesUs) receivable += posted.amount; else payable += posted.amount;
      }
    }
  }
  const held = [...plan.parsed.held, ...openingHeld];
  return { ok: true, added: plan.added.length, updated: plan.updated.length, unchanged: plan.same.length, customers, suppliers, openingPosted, openingOwedToUs: Math.round(receivable * 100) / 100, openingOwedByUs: Math.round(payable * 100) / 100, held, warnings: plan.parsed.warnings, errorReport: errorReportCsv(held) };
}


function skuFrom(code, name) {
  const base = (code || name).toUpperCase().replace(/[^A-Z0-9_./-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  return base;
}

export function parseItems(content) {
  const table = readTable(content, 'items');
  if (!table.ok) return table;
  const header = findHeader(table.rows, ITEM_COLUMNS, ['name']) || findHeader(table.rows, ITEM_COLUMNS, ['sku']);
  if (!header) return { ok: false, error: 'NO_HEADER', need: 'an Item name (or Item code) column; HSN, GST rate, unit, sale price, purchase price, opening stock and barcode are read when present', header: table.rows[0] || [] };
  const { idx } = header;
  const lines = [];
  const held = [];
  const warnings = [];
  const seen = new Map();
  const taken = new Set();
  for (const [n, cells] of table.rows.slice(header.row + 1).entries()) {
    const row = header.row + n + 2;
    if (cells.every((c) => !text(c))) continue;
    if (lines.length + held.length >= MAX_ROWS) { held.push({ row, reason: 'TOO_MANY_ROWS' }); break; }
    const name = cell(cells, idx.name).replace(/\s+/g, ' ').slice(0, 120);
    const code = cell(cells, idx.sku);
    const label = name || code;
    const fail = (reason, extra = {}) => held.push({ row, reason, name: label, ...extra });
    let sku = skuFrom(code, name);
    if (!sku) { fail('SKU_REQUIRED'); continue; }
    const hsn = cell(cells, idx.hsn).replace(/\.0+$/, '').replace(/[\s.]/g, '');
    if (hsn && !/^(?:\d{4}|\d{6}|\d{8})$/.test(hsn)) { fail('BAD_HSN', { value: hsn }); continue; }
    const rate = idx.gstRate == null ? null : rateOf(cells[idx.gstRate]);
    if (Number.isNaN(rate) || (rate != null && !GST_RATES.has(rate))) { fail('BAD_RATE', { value: cell(cells, idx.gstRate) }); continue; }
    const price = idx.price == null ? null : number(cells[idx.price]);
    const cost = idx.cost == null ? null : number(cells[idx.cost]);
    const stock = idx.stock == null ? null : number(cells[idx.stock]);
    if ([price, cost, stock].some((v) => Number.isNaN(v) || (v != null && v < 0))) { fail('BAD_AMOUNT'); continue; }
    const reorder = idx.reorder == null ? null : number(cells[idx.reorder]);
    if (Number.isNaN(reorder) || (reorder != null && reorder < 0)) { fail('BAD_AMOUNT'); continue; }
    const barcode = cell(cells, idx.barcode).replace(/\s/g, '').replace(/\.0+$/, '');
    if (barcode && !/^[0-9A-Za-z-]{4,32}$/.test(barcode)) { fail('BAD_BARCODE', { value: barcode }); continue; }
    const unit = cell(cells, idx.unit);
    const inclusive = /incl|with\s*tax|yes|true|^1$/i.test(cell(cells, idx.inclusive)) && !/^(?:without|excl|no|false|0)/i.test(cell(cells, idx.inclusive));
    if (seen.has(sku)) {
      if (seen.get(sku) === label.toLowerCase()) { held.push({ row, reason: 'DUPLICATE_IN_FILE', name: label, soft: true }); continue; }
      let suffix = 2;
      while (taken.has(`${sku.slice(0, 60)}-${suffix}`)) suffix += 1;
      sku = `${sku.slice(0, 60)}-${suffix}`;
    }
    seen.set(sku, label.toLowerCase());
    taken.add(sku);
    const notes = [];
    if (rate == null) notes.push(REASONS.RATE_REQUIRED);
    if (!hsn) notes.push('No HSN or SAC; invoices above the turnover limit need 4, 6 or 8 digits.');
    let sellPrice = price;
    if (sellPrice != null && inclusive && rate != null) {
      sellPrice = Math.round((sellPrice * 100 / (100 + rate)) * 100) / 100;
      notes.push('The sale price included GST; it is stored before GST.');
    }
    lines.push({ row, sku, name: name || code, hsn, gstRate: rate, unit, price: sellPrice, cost, stock, reorder, barcode, notes });
    if (notes.length) warnings.push(...notes.map((note) => ({ row, name: label, note })));
  }
  if (!lines.length) return { ok: false, error: 'NO_ROWS', held };
  return { ok: true, lines, held, warnings, format: table.format };
}

function itemArgs(line) {
  return {
    sku: line.sku,
    ...(line.name ? { name: line.name } : {}),
    ...(line.hsn ? { hsn: line.hsn } : {}),
    ...(line.gstRate != null ? { gstRate: line.gstRate } : {}),
    ...(line.unit ? { unit: line.unit } : {}),
    ...(line.price != null ? { price: line.price } : {}),
    ...(line.cost != null ? { cost: line.cost } : {}),
    ...(line.barcode ? { barcode: line.barcode } : {}),
    ...(line.reorder != null ? { reorderLevel: line.reorder } : {}),
  };
}

export function planItemImport(state, args = {}) {
  const parsed = parseItems(args.csv);
  if (!parsed.ok) return parsed;
  const scratch = { skus: structuredClone(skus(state)) };
  const added = [];
  const updated = [];
  const held = [...parsed.held];
  const ready = [];
  for (const line of parsed.lines) {
    const planned = planSkuCost(scratch, { ...itemArgs(line), on: undefined });
    if (!planned.ok) {
      held.push({ row: line.row, reason: planned.error === 'NOTHING_TO_CHANGE' ? 'SKU_REQUIRED' : planned.error, name: line.name });
      continue;
    }
    scratch.skus[planned.plan.sku] = planned.plan.next;
    (planned.plan.before ? updated : added).push(line);
    ready.push(line);
  }
  const stockLines = args.openingStock === false ? [] : ready.filter((line) => line.stock);
  return { ok: true, parsed: { ...parsed, held }, added, updated, ready, stockLines };
}

export function importItems(state, args = {}) {
  const plan = planItemImport(state, args);
  if (!plan.ok) return plan;
  state.skus = skus(state);
  for (const line of plan.ready) {
    const planned = planSkuCost(state, itemArgs(line));
    if (planned.ok) state.skus[planned.plan.sku] = planned.plan.next;
  }
  const stockHeld = [];
  let stocked = 0;
  const date = localToday();
  for (const line of plan.stockLines) {
    const result = recordStock(state, { sku: line.sku, qty: line.stock, kind: 'in', date, note: 'Opening stock (bulk import)', ...(line.cost != null ? { unitCost: line.cost } : {}) });
    if (result.ok) stocked += 1;
    else stockHeld.push({ row: line.row, reason: result.error, name: line.name });
  }
  const held = [...plan.parsed.held, ...stockHeld];
  return { ok: true, added: plan.added.length, updated: plan.updated.length, stocked, held, warnings: plan.parsed.warnings, errorReport: errorReportCsv(held) };
}


const csvCell = (v) => {
  const s = String(v == null ? '' : v).replace(/\r?\n/g, ' ');
  return /^[=+\-@\t]/.test(s) || /[",]/.test(s) ? `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s;
};

export function errorReportCsv(held) {
  if (!held?.length) return '';
  return ['Row,Name,Problem,Value,What to do', ...held.map((h) => [h.row, h.name || '', h.reason, h.value || '', h.soft ? 'Nothing: this repeat was skipped.' : reasonWords(h.reason)].map(csvCell).join(','))].join('\n');
}

export function templateCsv(kind) {
  return kind === 'items'
    ? 'Item name,Item code,HSN,GST rate,Unit,Sale price,Purchase price,Opening stock,Barcode\nCotton shirt,SHIRT-M,6205,5,PCS,799,450,20,8901234567890'
    : 'Party name,Type,GSTIN,Phone,Email,Address,City,State,PIN\nShree Traders,Customer,27AABCU9603R1ZN,9876543210,shree@example.com,12 MG Road,Pune,Maharashtra,411001';
}

export function bulkImportWords(kind, data) {
  const held = data.held.filter((h) => !h.soft).length;
  const skipped = data.held.length - held;
  const tail = `${held ? ` ${held} ${held === 1 ? 'row was' : 'rows were'} held back; the error report lists each with the reason.` : ''}${skipped ? ` ${skipped} repeated ${skipped === 1 ? 'row was' : 'rows were'} skipped.` : ''}`;
  if (kind === 'items') return `Items imported: ${data.added} new, ${data.updated} updated${data.stocked ? `, opening stock for ${data.stocked}` : ''}.${tail}`;
  return `Parties imported: ${data.added} new${data.customers || data.suppliers ? ` (${data.customers} customers, ${data.suppliers} suppliers)` : ''}, ${data.updated} updated, ${data.unchanged} already in the books.${data.openingPosted ? ` Opening balances posted for ${data.openingPosted}: ₹${data.openingOwedToUs.toLocaleString('en-IN')} to collect, ₹${data.openingOwedByUs.toLocaleString('en-IN')} to pay.` : ''}${tail}`;
}
