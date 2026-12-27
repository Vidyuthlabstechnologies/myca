import { createAccounts, createTransfers, listAccounts, paise, TRANSFER_FLAGS } from './ledger.mjs';
import { gstSplit, nextPartyId, partyStateOf, INVOICE_SUPPLY_TYPES, cessOf, hasCessInput, badCessInput, ensureCessAccounts, INPUT_CESS_ACCOUNT_ID, OUTPUT_CESS_ACCOUNT_ID } from './chart.mjs';
import { csvRows, htmlEscape } from './text-safe.mjs';
import { isPeriodLocked } from './period-lock.mjs';
import { postingDate, localToday } from './dates.mjs';
import { eInvoiceDuty } from './aato.mjs';
import { invoiceTerms, dueDateOf } from './payment-terms.mjs';
import { billPayBy, completeMsmeReminders } from './supplier-dues.mjs';
import { invoiceTemplateOf, bankWords } from './invoice-template.mjs';
import { regArg, docFieldsFor } from './registrations.mjs';
import { planTds, recordTdsEntry, tdsPayableAccountId, wantsTds } from './tds-deduction.mjs';
import { gstin as gstinRules, rules } from './sprint-load.mjs';
import { needsSelfInvoice, reverseChargeOf } from './reverse-charge.mjs';
import { cessLineNotInForce, chargesCess } from './compensation-cess.mjs';
import { COMPOSITION_DECLARATION, documentTitleOf, exportEndorsementOf, hsnDigitIssues, hsnShownOn, reverseChargeLineOf } from './invoice-compliance.mjs';

function badGstin(value) {
  const said = String(value || '').trim();
  if (!said) return null;
  const checked = gstinRules.validateGstin(said.toUpperCase());
  const structural = (checked.errors || []).map((e) => e.code).filter((code) => code !== 'CHECK_DIGIT_MISMATCH');
  return structural.length ? { ok: false, error: 'INVALID_GSTIN', gstin: said.toUpperCase(), errors: structural } : null;
}

const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

function plainNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && PLAIN_NUMBER.test(value.trim())) return Number(value);
  return Number.NaN;
}

function roundPaise(amount) {
  return Math.round(Number((amount * 100).toPrecision(15)));
}

export function exportValue(qty, foreignRate, exchangeRate) {
  return { taxable: roundPaise(qty * foreignRate * exchangeRate) / 100, foreignAmount: Math.round(qty * foreignRate * 100) / 100 };
}

function gstRateProblem(specs, date) {
  const found = rules.rule('gst.rates.valid', date);
  if (!found.ok) return null;
  const line = specs.findIndex((s) => s.gstRate !== 0 && !found.value.includes(s.gstRate));
  return line < 0 ? null : { ok: false, error: 'GST_RATE_NOT_IN_FORCE', line: line + 1, gstRate: specs[line].gstRate, valid: found.value, date };
}

export const ZERO_RATE_SUPPLY = ['nil', 'exempt', 'non-gst'];
export const FOREIGN_POS = '96';
const CURRENCY = /^[A-Z]{3}$/;

function exportPlan(input) {
  const raw = input.exportSale;
  if (raw == null || raw === false) return { ok: true, plan: null };
  if (typeof raw !== 'object') return { ok: false, error: 'BAD_EXPORT' };
  const currency = String(raw.currency || 'INR').trim().toUpperCase();
  if (!CURRENCY.test(currency)) return { ok: false, error: 'BAD_CURRENCY', currency };
  const exchangeRate = currency === 'INR' ? 1 : Number(raw.exchangeRate);
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) return { ok: false, error: 'EXCHANGE_RATE_REQUIRED', hint: 'Give the rupees per unit of the currency, for example 83.5 for USD.' };
  const withTax = Boolean(raw.withTax);
  const shippingBillNo = String(raw.shippingBillNo || '').trim().slice(0, 7);
  const shippingBillDate = raw.shippingBillDate ? postingDate(raw.shippingBillDate) : '';
  if (raw.shippingBillDate && !shippingBillDate) return { ok: false, error: 'INVALID_DATE', shippingBillDate: raw.shippingBillDate };
  const portCode = String(raw.portCode || '').trim().toUpperCase().slice(0, 6);
  const countryCode = String(raw.countryCode || '').trim().toUpperCase();
  if (countryCode && (!/^[A-Z]{2}$/.test(countryCode) || countryCode === 'IN')) return { ok: false, error: 'BAD_COUNTRY_CODE', countryCode };
  const lutNumber = String(raw.lutNumber || '').trim().toUpperCase().replace(/[^A-Z0-9/-]/g, '').slice(0, 20);
  return { ok: true, plan: { currency, exchangeRate, withTax, shippingBillNo, shippingBillDate, portCode, ...(countryCode ? { countryCode } : {}), ...(lutNumber && !withTax ? { lutNumber } : {}) } };
}

function supplyTypePlan(input) {
  const said = input.supplyType == null ? '' : String(input.supplyType).trim().toUpperCase();
  if (!said) return { ok: true, supplyType: '' };
  if (!INVOICE_SUPPLY_TYPES.includes(said)) return { ok: false, error: 'BAD_INVOICE_SUPPLY_TYPE', supplyType: said, hint: 'SEZWP, SEZWOP or DEXP' };
  if (input.exportSale) return { ok: false, error: 'SEZ_NOT_EXPORT', hint: 'A supply to an SEZ or a deemed export is to a buyer in India; it is not also an export.' };
  if (!String(input.partyGstin || '').trim()) return { ok: false, error: 'BUYER_GSTIN_REQUIRED', supplyType: said, hint: said === 'DEXP' ? 'A deemed export needs the recipient\'s GSTIN.' : 'A supply to an SEZ unit or developer needs its GSTIN.' };
  const service = (input.lines || []).findIndex((line) => String(line?.hsn ?? '').trim().startsWith('99'));
  if (said === 'DEXP' && service >= 0) return { ok: false, error: 'DEEMED_EXPORT_GOODS_ONLY', line: service + 1, hint: 'Deemed exports under section 147 cover goods only.' };
  return { ok: true, supplyType: said };
}

export function cessProblem(rawLines, date) {
  const bad = rawLines.findIndex((line) => badCessInput(line));
  if (bad >= 0) return { ok: false, error: 'BAD_CESS', line: bad + 1, hint: 'Cess is a percentage and/or rupees per unit, zero or more.' };
  const onZero = rawLines.findIndex((line) => hasCessInput(line) && line.supply != null && line.supply !== '');
  if (onZero >= 0) return { ok: false, error: 'CESS_ON_ZERO_RATE_SUPPLY', line: onZero + 1 };
  return cessLineNotInForce(rawLines, date, chargesCess);
}

function cessFields(line, taxable, qty, levied) {
  if (!hasCessInput(line)) return null;
  const computed = cessOf(line, taxable, qty);
  return levied ? computed : { ...computed, cessAdval: 0, cessNonAdval: 0, cess: 0 };
}

export function allocateDiscount(taxablesPaise, discountPaise) {
  const total = taxablesPaise.reduce((sum, value) => sum + Math.max(0, value), 0);
  if (!(discountPaise > 0) || !(total > 0)) return taxablesPaise.map(() => 0);
  const shares = taxablesPaise.map((value) => Math.floor((Math.max(0, value) * discountPaise) / total));
  let left = discountPaise - shares.reduce((sum, value) => sum + value, 0);
  const remainderOf = (i) => (Math.max(0, taxablesPaise[i]) * discountPaise) % total;
  const byRoom = taxablesPaise.map((value, i) => i).sort((a, b) => remainderOf(b) - remainderOf(a) || taxablesPaise[b] - taxablesPaise[a] || a - b);
  for (const i of byRoom) {
    if (left <= 0) break;
    if (shares[i] < taxablesPaise[i]) {
      shares[i] += 1;
      left -= 1;
    }
  }
  return shares;
}

function sumOf(lines, key) {
  return Math.round(lines.reduce((s, l) => s + Number(l[key] || 0), 0) * 100) / 100;
}

function padInv(n) {
  return `INV-${String(n).padStart(4, '0')}`;
}

export function fyCodeOf(date) {
  const [y, m] = String(date || '').split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start).slice(-2)}${String(start + 1).slice(-2)}`;
}

function yearlyInv(fy, n) {
  return `INV-${fy}${String(n).padStart(4, '0')}`;
}

export function nextInvoiceId(state, date) {
  if (state.company?.invoiceNumbering === 'yearly') {
    const fy = fyCodeOf(date);
    state.invoiceSeqByFy = state.invoiceSeqByFy && typeof state.invoiceSeqByFy === 'object' ? state.invoiceSeqByFy : {};
    let n = Number(state.invoiceSeqByFy[fy] || 0);
    do n += 1;
    while (idTaken(state.invoices, yearlyInv(fy, n)));
    state.invoiceSeqByFy[fy] = n;
    return yearlyInv(fy, n);
  }
  do state.invoiceSeq = (state.invoiceSeq || 0) + 1;
  while (idTaken(state.invoices, padInv(state.invoiceSeq)));
  return padInv(state.invoiceSeq);
}

function nextTransferId(state) {
  return BigInt(state.transferSeq = (state.transferSeq || 100000) + 1);
}

function normGstin(gstin) {
  return String(gstin || '').trim().toUpperCase();
}

function stateCodeOf(value) {
  const s = String(value == null ? '' : value).trim();
  return /^\d{1,2}$/.test(s) ? s.padStart(2, '0') : '';
}

// A registered party is its GSTIN: the same name with a new GSTIN is a new party.
// An unregistered party is matched by name among unregistered parties only.
function findParty(list, name, gstin) {
  const g = normGstin(gstin);
  const lower = String(name).toLowerCase();
  return (list || []).find((p) => (g ? normGstin(p.gstin) === g : !p.gstin && p.name.toLowerCase() === lower));
}

function accountName(prefix, list, name, gstin) {
  const clash = (list || []).some((p) => p.name.toLowerCase() === String(name).toLowerCase());
  return clash && gstin ? `${prefix} · ${name} (${gstin})` : `${prefix} · ${name}`;
}

export function ensureParty(state, { name, gstin, stateCode, address }) {
  let party = findParty(state.parties, name, gstin);
  if (party) {
    if (address != null && String(address).trim()) party.address = String(address).trim().slice(0, 200);
    return party;
  }
  const g = normGstin(gstin);
  const accountId = nextPartyId(state);
  createAccounts(state.ledger, [{ id: accountId, code: String(accountId), name: accountName('AR', state.parties, name, g), type: 'asset', gstin: g }]);
  party = { name, gstin: g, state: partyStateOf(g) || stateCodeOf(stateCode), accountId: String(accountId), ...(address != null && String(address).trim() ? { address: String(address).trim().slice(0, 200) } : {}) };
  state.parties = state.parties || [];
  state.parties.push(party);
  return party;
}

function idTaken(list, id) {
  return (list || []).some((d) => d.id === id);
}

// Place of supply is decided per invoice: the state given on it, else the
// recipient's GSTIN state, else the supplier's own state. It is never carried
// over from an earlier sale to a same-named party.
function placeOfSupply(input, party, company) {
  return stateCodeOf(input.partyState) || partyStateOf(party.gstin) || company.state;
}

export function lastHsnFor(state, { name, gstin }) {
  const gstinKey = normGstin(gstin);
  const nameKey = String(name || '').trim().toLowerCase();
  if (!gstinKey && !nameKey) return null;
  const same = (doc) => (gstinKey ? normGstin(doc.partyGstin) === gstinKey : String(doc.partyName || '').trim().toLowerCase() === nameKey);
  const earlier = (state.invoices || []).filter((doc) => doc.status !== 'cancelled' && same(doc) && (doc.lines || []).some((line) => /^\d{4,8}$/.test(String(line.hsn ?? '').trim())));
  if (!earlier.length) return null;
  const latest = earlier.reduce((a, b) => (String(b.date) >= String(a.date) ? b : a));
  const line = [...latest.lines].reverse().find((l) => /^\d{4,8}$/.test(String(l.hsn ?? '').trim()));
  return { hsn: String(line.hsn).trim(), from: latest.id, date: latest.date };
}

export function lastGstRateFor(state, { name, gstin }, kind = 'sale') {
  const list = kind === 'sale' ? state.invoices : state.purchases;
  const gstinKey = normGstin(gstin);
  const nameKey = String(name || '').trim().toLowerCase();
  const same = (doc) => (gstinKey ? normGstin(doc.partyGstin) === gstinKey : String(doc.partyName || '').trim().toLowerCase() === nameKey);
  const earlier = (list || []).filter((doc) => doc.status !== 'cancelled' && same(doc) && (doc.lines || []).length);
  if (!earlier.length || (!gstinKey && !nameKey)) return null;
  const latest = earlier.reduce((a, b) => (String(b.date) >= String(a.date) ? b : a));
  const rate = latest.lines[latest.lines.length - 1].gstRate;
  return Number.isFinite(Number(rate)) ? { gstRate: Number(rate), from: latest.id, date: latest.date } : null;
}

export const UNNAMED_BUYERS = ['', 'walk-in', 'walk-in customer', 'cash', 'cash sale', 'cash customer'];

function buyerDetailsNeeded(state, input, { date, reg, exportSale, rawLines, specs }) {
  if (exportSale || String(input.partyGstin || '').trim() || !String(reg?.gstin || '').trim() || state.company?.composition === true) return null;
  const found = rules.rule('gst.invoice.unregistered-buyer-details', date);
  if (!found.ok) return null;
  const taxablePaise = specs.reduce((sum, s, i) => sum + (rawLines[i].supply ? 0 : Math.round(s.qty * s.rate * 100)), 0);
  if (taxablePaise < found.value.taxableValuePaiseAtLeast) return null;
  const name = String(input.partyName ?? '').trim();
  const known = (state.parties || []).find((p) => p.name === name && !String(p.gstin || '').trim());
  const missing = [];
  if (UNNAMED_BUYERS.includes(name.toLowerCase())) missing.push('partyName');
  if (!String(input.partyAddress || known?.address || '').trim()) missing.push('partyAddress');
  if (!missing.length) return null;
  const rupees = found.value.taxableValuePaiseAtLeast / 100;
  return { missing, thresholdRupees: rupees, rule: found.record.id, hint: `A tax invoice to an unregistered buyer with a taxable value of ₹${rupees.toLocaleString('en-IN')} or more must carry the buyer's name and address with the state (rule 46(e)). Add the buyer's ${missing.map((field) => (field === 'partyName' ? 'name' : 'address with the state')).join(' and ')} before you give out this invoice.` };
}

export function invoiceFigures(rawLines, specs, { supplierState, pos, exportSale = null, supplyType = '', loyaltyDiscountPaise = 0 }) {
  const rateOf = (i) => (exportSale ? Math.round(specs[i].rate * exportSale.exchangeRate * 100) / 100 : specs[i].rate);
  const pointsOff = loyaltyDiscountPaise > 0 && !exportSale ? allocateDiscount(specs.map((s, i) => Math.round(s.qty * rateOf(i) * 100)), loyaltyDiscountPaise) : specs.map(() => 0);
  const lines = rawLines.map((l, i) => {
    const { qty, rate: foreignRate, gstRate } = specs[i];
    const rateAmt = rateOf(i);
    const foreign = exportSale ? exportValue(qty, foreignRate, exportSale.exchangeRate) : null;
    const grossTaxable = foreign ? foreign.taxable : Math.round(qty * rateAmt * 100) / 100;
    const loyaltyDiscount = pointsOff[i] / 100;
    const taxable = Math.round((grossTaxable - loyaltyDiscount) * 100) / 100;
    const computed = gstSplit({
      taxable,
      rate: gstRate,
      supplierState,
      partyState: pos,
      interState: supplyType === 'SEZWP',
    });
    const untaxed = (exportSale && !exportSale.withTax) || supplyType === 'SEZWOP';
    const split = untaxed ? { intra: false, cgst: 0, sgst: 0, igst: 0, tax: 0 } : computed;
    const cess = cessFields(l, taxable, qty, !untaxed);
    return {
      description: l.description,
      hsn: String(l.hsn ?? '').trim(),
      qty,
      ...(String(l.unit ?? '').trim() ? { unit: String(l.unit).trim() } : {}),
      rate: rateAmt,
      ...(exportSale && exportSale.currency !== 'INR' ? { foreignRate, foreignAmount: foreign.foreignAmount } : {}),
      gstRate,
      ...(gstRate === 0 && l.supply ? { supply: String(l.supply) } : {}),
      ...(loyaltyDiscount > 0 ? { grossTaxable, loyaltyDiscount } : {}),
      taxable,
      ...split,
      ...(cess || {}),
      amount: Math.round((taxable + split.tax + (cess ? cess.cess : 0)) * 100) / 100,
    };
  });
  const taxable = sumOf(lines, 'taxable');
  const cgst = sumOf(lines, 'cgst');
  const sgst = sumOf(lines, 'sgst');
  const igst = sumOf(lines, 'igst');
  const withCess = lines.some((l) => l.cess != null);
  const cessTotal = sumOf(lines, 'cess');
  const total = Math.round((taxable + cgst + sgst + igst + cessTotal) * 100) / 100;
  return { lines, taxable, cgst, sgst, igst, withCess, cessTotal, total, pointsOff };
}

export function planInvoice(state, input) {
  const company = state.company;
  if (company?.setupNeeded) return { ok: false, error: 'SETUP_REQUIRED' };
  const stateProblem = input.exportSale ? null : partyStateProblem(input.partyState);
  if (stateProblem) return stateProblem;
  const regd = regArg(state, input.registrationGstin);
  if (!regd.ok) return regd;
  const reg = regd.registration;
  const date = postingDate(input.date);
  if (!date) return { ok: false, error: 'INVALID_DATE', date: input.date };
  if (isPeriodLocked(state, date)) return { ok: false, error: 'PERIOD_LOCKED', date, lockThrough: state.lockThrough };
  if (input.id && idTaken(state.invoices, input.id)) return { ok: false, error: 'DUPLICATE_ID', id: input.id };
  const supplyPlan = supplyTypePlan(input);
  if (!supplyPlan.ok) return supplyPlan;
  const supplyType = supplyPlan.supplyType;
  const gstinProblem = input.exportSale ? null : badGstin(input.partyGstin);
  if (gstinProblem) return gstinProblem;
  const rawLines = input.lines || [];
  if (!rawLines.length) return { ok: false, error: 'NO_LINES' };
  const saleCessProblem = cessProblem(rawLines, date);
  if (saleCessProblem) return saleCessProblem;
  const unrated = rawLines.findIndex((l) => l.gstRate == null || l.gstRate === '');
  if (unrated >= 0) return { ok: false, error: 'RATE_REQUIRED', line: unrated + 1 };
  const specs = rawLines.map((l) => ({
    qty: plainNumber(l.qty == null || l.qty === '' ? 1 : l.qty),
    rate: plainNumber(l.rate),
    gstRate: plainNumber(l.gstRate),
  }));
  if (specs.some((s) => !Number.isFinite(s.qty) || s.qty <= 0 || !Number.isFinite(s.rate) || s.rate < 0 || !Number.isFinite(s.gstRate) || s.gstRate < 0)) {
    return { ok: false, error: 'BAD_LINE' };
  }
  const rateProblem = gstRateProblem(specs, date);
  if (rateProblem) return rateProblem;
  if (company?.composition === true) {
    const taxed = specs.findIndex((s) => s.gstRate !== 0);
    if (taxed >= 0) return { ok: false, error: 'COMPOSITION_NO_TAX', line: taxed + 1, hint: 'A composition dealer issues a bill of supply and cannot collect GST from the buyer (section 10(4)); give each line a GST rate of 0.' };
  }
  const exporting = exportPlan(input);
  if (!exporting.ok) return exporting;
  const exportSale = exporting.plan;
  if (exportSale && String(input.partyGstin || '').trim()) return { ok: false, error: 'EXPORT_BUYER_HAS_GSTIN', hint: 'An export goes to a buyer outside India, who has no GSTIN.' };
  const badSupply = rawLines.findIndex((l) => l.supply != null && l.supply !== '' && !ZERO_RATE_SUPPLY.includes(String(l.supply)));
  if (badSupply >= 0) return { ok: false, error: 'BAD_SUPPLY_TYPE', line: badSupply + 1, hint: 'nil, exempt or non-gst' };
  const supplyOnRated = rawLines.findIndex((l, i) => l.supply && specs[i].gstRate !== 0);
  if (supplyOnRated >= 0) return { ok: false, error: 'SUPPLY_TYPE_NEEDS_ZERO_RATE', line: supplyOnRated + 1 };
  const grossTaxable = specs.reduce((sum, s) => sum + Math.round(s.qty * s.rate * 100) / 100, 0);
  if (grossTaxable <= 0) return { ok: false, error: 'ZERO_AMOUNT' };
  const partyName = String(input.partyName ?? '').trim() || 'Walk-in';
  const buyerDetails = buyerDetailsNeeded(state, input, { date, reg, exportSale, rawLines, specs });
  const terms = invoiceTerms(state, { name: partyName, gstin: input.partyGstin, override: input.paymentTermsDays });
  if (terms.error) return { ok: false, error: terms.error };
  const pos = exportSale ? FOREIGN_POS : stateCodeOf(input.partyState) || partyStateOf(normGstin(input.partyGstin)) || reg.state;
  const figures = invoiceFigures(rawLines, specs, { supplierState: reg.state, pos, exportSale, supplyType });
  return { ok: true, date, reg, supplyType, exportSale, rawLines, specs, partyName, buyerDetails, terms, pos, figures };
}

export function createInvoice(state, input, { loyaltyDiscountPaise = 0, loyaltyPoints = 0 } = {}) {
  const plan = planInvoice(state, input);
  if (!plan.ok) return plan;
  const { date, reg, supplyType, exportSale, rawLines, partyName, buyerDetails, terms } = plan;
  const party = ensureParty(state, { name: partyName, gstin: input.partyGstin, stateCode: exportSale ? FOREIGN_POS : input.partyState, address: input.partyAddress });
  const pos = exportSale ? FOREIGN_POS : placeOfSupply(input, party, { ...state.company, state: reg.state });
  const figures = pos === plan.pos && !(loyaltyDiscountPaise > 0) ? plan.figures : invoiceFigures(rawLines, plan.specs, { supplierState: reg.state, pos, exportSale, supplyType, loyaltyDiscountPaise });
  const { lines, taxable, cgst, sgst, igst, withCess, cessTotal, total, pointsOff } = figures;
  const assignedSeq = !input.id;
  const seqBefore = state.invoiceSeq || 0;
  const seqByFyBefore = JSON.stringify(state.invoiceSeqByFy || {});
  const id = input.id || nextInvoiceId(state, date);
  const linked = TRANSFER_FLAGS.LINKED;
  const bundle = [];
  bundle.push({
    id: nextTransferId(state),
    debitAccountId: party.accountId,
    creditAccountId: 4000,
    amount: paise(taxable),
    flags: linked,
    invoiceId: id,
    code: 'SALES',
  });
  if (cgst > 0) {
    bundle.push({
      id: nextTransferId(state),
      debitAccountId: party.accountId,
      creditAccountId: 2100,
      amount: paise(cgst),
      flags: linked,
      invoiceId: id,
      code: 'CGST',
    });
  }
  if (sgst > 0) {
    bundle.push({
      id: nextTransferId(state),
      debitAccountId: party.accountId,
      creditAccountId: 2101,
      amount: paise(sgst),
      flags: linked,
      invoiceId: id,
      code: 'SGST',
    });
  }
  if (igst > 0) {
    bundle.push({
      id: nextTransferId(state),
      debitAccountId: party.accountId,
      creditAccountId: 2102,
      amount: paise(igst),
      flags: linked,
      invoiceId: id,
      code: 'IGST',
    });
  }
  if (cessTotal > 0) {
    ensureCessAccounts(state);
    bundle.push({
      id: nextTransferId(state),
      debitAccountId: party.accountId,
      creditAccountId: OUTPUT_CESS_ACCOUNT_ID,
      amount: paise(cessTotal),
      flags: linked,
      invoiceId: id,
      code: 'CESS',
    });
  }
  const posted = createTransfers(state.ledger, bundle);
  if (posted.some((p) => !p.ok)) {
    if (assignedSeq) {
      state.invoiceSeq = seqBefore;
      state.invoiceSeqByFy = JSON.parse(seqByFyBefore);
    }
    return { ok: false, error: 'LEDGER_REJECT', posted };
  }
  const invoice = {
    id,
    date,
    partyName: party.name,
    partyGstin: party.gstin,
    partyState: pos,
    placeOfSupply: pos,
    partyAccountId: party.accountId,
    lines,
    taxable,
    cgst,
    sgst,
    igst,
    ...(withCess ? { cess: cessTotal } : {}),
    total,
    ...(pointsOff.some((v) => v > 0) ? { loyaltyRedeemed: { points: loyaltyPoints, value: pointsOff.reduce((sum, v) => sum + v, 0) / 100 } } : {}),
    ...(supplyType ? { supplyType } : {}),
    ...(supplyType === 'SEZWOP' ? { zeroRated: true } : supplyType === 'SEZWP' ? { zeroRated: false } : {}),
    ...(terms.days == null ? {} : { paymentTermsDays: terms.days, dueDate: dueDateOf(date, terms.days) }),
    ...(exportSale ? { export: { ...exportSale, foreignTotal: exportSale.currency === 'INR' ? total : Math.round(lines.reduce((s, l) => s + Number(l.foreignAmount || 0), 0) * 100) / 100 }, zeroRated: !exportSale.withTax } : {}),
    ...docFieldsFor(reg),
    status: 'posted',
    transferIds: posted.map((p) => p.id),
  };
  state.invoices = state.invoices || [];
  state.invoices.push(invoice);
  const hsnWarnings = hsnDigitIssues(state, invoice);
  const duty = eInvoiceDuty(state, invoice, localToday());
  const eInvoice = duty.status === 'required' && !invoice.irn ? { required: true, words: `Your turnover is above ₹${duty.thresholdRupees.toLocaleString('en-IN')}, so this invoice needs an IRN from the e-invoice portal before you give it to the buyer (rule 48(4)); an invoice without one is not a valid tax invoice.` } : null;
  return { ok: true, invoice, posted, ...(buyerDetails ? { buyerDetails } : {}), ...(hsnWarnings.length ? { hsnWarnings } : {}), ...(eInvoice ? { eInvoice } : {}) };
}

export function planReceipt(state, { invoiceId, amount, date, mode, advance } = {}) {
  const inv = (state.invoices || []).find((i) => i.id === invoiceId);
  if (!inv) return { ok: false, error: 'INVOICE_NOT_FOUND' };
  const receiptDate = date == null || date === '' ? inv.date : postingDate(date);
  if (!receiptDate) return { ok: false, error: 'INVALID_DATE', date };
  const early = receiptDate < inv.date;
  if (early && advance !== true) return { ok: false, error: 'BEFORE_INVOICE', date: receiptDate, invoiceDate: inv.date, hint: 'A receipt cannot be dated before the invoice. If the customer paid in advance, record it as an advance.' };
  if (isPeriodLocked(state, receiptDate)) return { ok: false, error: 'PERIOD_LOCKED', date: receiptDate, lockThrough: state.lockThrough };
  const party = (state.parties || []).find((p) => (inv.partyAccountId ? p.accountId === inv.partyAccountId : p.name === inv.partyName && normGstin(p.gstin) === normGstin(inv.partyGstin)));
  if (!party) return { ok: false, error: 'PARTY_NOT_FOUND' };
  if (inv.status === 'cancelled') return { ok: false, error: 'INVOICE_CANCELLED', invoiceId };
  const already = (inv.receipts || []).reduce((s, r) => s + Number(r.amount || 0), 0);
  const credited = (state.creditNotes || []).filter((note) => note.invoiceId === invoiceId).reduce((s, note) => s + Number(note.total || 0), 0)
    - (state.debitNotes || []).filter((note) => note.invoiceId === invoiceId).reduce((s, note) => s + Number(note.total || 0), 0);
  const amt = amount == null || amount === '' ? Math.round((inv.total - already - credited) * 100) / 100 : (Number.isFinite(Number(amount)) ? Number(paise(Number(amount))) / 100 : NaN);
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, error: 'BAD_AMOUNT' };
  if (already + credited + amt > inv.total + 0.005) {
    return {
      ok: false,
      error: 'OVERPAYMENT',
      invoiceId,
      due: Math.round((inv.total - already - credited) * 100) / 100,
    };
  }
  return { ok: true, inv, party, amount: amt, date: receiptDate, mode: mode || 'bank', advance: early, credited };
}

export function recordReceipt(state, args = {}) {
  const plan = planReceipt(state, args);
  if (!plan.ok) return plan;
  const { inv, party, amount: amt, date: receiptDate, credited } = plan;
  const bankOrCash = plan.mode === 'cash' ? 1001 : 1002;
  const posted = createTransfers(state.ledger, [{
    id: nextTransferId(state),
    debitAccountId: bankOrCash,
    creditAccountId: party.accountId,
    amount: paise(amt),
    invoiceId: inv.id,
    code: 'RECEIPT',
    userData: receiptDate,
  }]);
  if (!posted[0].ok) return { ok: false, error: posted[0].error };
  inv.receipts = inv.receipts || [];
  inv.receipts.push({ amount: amt, date: receiptDate, mode: plan.mode, ...(plan.advance ? { advance: true } : {}) });
  const received = inv.receipts.reduce((s, r) => s + r.amount, 0);
  inv.status = received + credited >= inv.total - 0.01 ? 'paid' : 'partial';
  return { ok: true, invoice: inv, posted };
}

export function ensureVendor(state, { name, gstin, stateCode }) {
  let party = findParty(state.vendors, name, gstin);
  if (party) return party;
  const g = normGstin(gstin);
  const used = (state.vendors || []).map((p) => Number(p.accountId));
  let n = 80001;
  while (used.includes(n)) n += 1;
  createAccounts(state.ledger, [{ id: n, code: String(n), name: accountName('AP', state.vendors, name, g), type: 'liability', gstin: g }]);
  party = { name, gstin: g, state: partyStateOf(g) || stateCodeOf(stateCode), accountId: String(n) };
  state.vendors = state.vendors || [];
  state.vendors.push(party);
  return party;
}

const hasNumber = (value) => /[A-Za-z0-9]/.test(String(value ?? ''));

export function partyStateProblem(value) {
  const given = String(value ?? '').trim();
  if (!given) return null;
  const code = /^\d{1,2}$/.test(given) ? given.padStart(2, '0') : '';
  const known = code && code !== '99' && (code === '96' || Object.hasOwn(gstinRules.STATE_CODES || {}, code));
  return known ? null : { ok: false, error: 'INVALID_STATE', partyState: given, hint: `${given} is not a state code I know. Use the two-digit GST state code, for example 29 for Karnataka.` };
}

export function repeatedSupplierBill(state, input, date) {
  const supplierInvoiceNo = hasNumber(input.supplierInvoiceNo) ? String(input.supplierInvoiceNo).trim() : '';
  if (!supplierInvoiceNo || !date) return null;
  const key = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const gstinKey = normGstin(input.partyGstin);
  const nameKey = String(input.partyName || '').trim().toLowerCase();
  return (state.purchases || []).find((bill) => key(bill.supplierInvoiceNo) === key(supplierInvoiceNo)
    && fyCodeOf(bill.date) === fyCodeOf(date)
    && (gstinKey ? normGstin(bill.partyGstin) === gstinKey : String(bill.partyName || '').trim().toLowerCase() === nameKey)) || null;
}

export function purchaseCreditOf(state, input, { rcm = null } = {}) {
  const itcUse = ['exempt', 'common'].includes(input.itcUse) ? input.itcUse : 'taxable';
  const known = findParty(state.vendors, String(input.partyName ?? '').trim() || 'Supplier', input.partyGstin);
  const hasGstin = Boolean(normGstin(input.partyGstin)) || Boolean(known && known.gstin);
  if (input.itcEligible === false) return { eligible: false, why: 'blocked (s.17(5)) and added to cost' };
  if (state.company?.composition === true) return { eligible: false, why: 'not claimable because you are a composition dealer (s.10(4)); the GST is added to cost' };
  if (!hasGstin && !rcm) return { eligible: false, why: 'not claimable because the supplier has no GSTIN (s.16(2)(a)); the GST is added to cost' };
  if (itcUse === 'exempt') return { eligible: false, why: 'not claimable because it is used only for exempt supplies (s.17(2)); the GST is added to cost' };
  return { eligible: true, why: '' };
}

export function createPurchase(state, input) {
  const company = state.company;
  if (company?.setupNeeded) return { ok: false, error: 'SETUP_REQUIRED' };
  const stateProblem = partyStateProblem(input.partyState);
  if (stateProblem) return stateProblem;
  const regd = regArg(state, input.registrationGstin);
  if (!regd.ok) return regd;
  const reg = regd.registration;
  const date = postingDate(input.date);
  if (!date) return { ok: false, error: 'INVALID_DATE', date: input.date };
  if (isPeriodLocked(state, date)) return { ok: false, error: 'PERIOD_LOCKED', date, lockThrough: state.lockThrough };
  if (input.id && idTaken(state.purchases, input.id)) return { ok: false, error: 'DUPLICATE_ID', id: input.id };
  const purchaseGstinProblem = badGstin(input.partyGstin);
  if (purchaseGstinProblem) return purchaseGstinProblem;
  const supplierInvoiceNo = hasNumber(input.supplierInvoiceNo) ? String(input.supplierInvoiceNo).trim() : '';
  if (supplierInvoiceNo.length > 16) return { ok: false, error: 'SUPPLIER_NUMBER_TOO_LONG', supplierInvoiceNo };
  if (supplierInvoiceNo) {
    const repeat = repeatedSupplierBill(state, input, date);
    if (repeat) return { ok: false, error: 'DUPLICATE_SUPPLIER_BILL', supplierInvoiceNo, existing: repeat.id };
  }
  const rawLines = input.lines || [];
  if (!rawLines.length) return { ok: false, error: 'NO_LINES' };
  const unrated = rawLines.findIndex((l) => l.gstRate == null || l.gstRate === '');
  if (unrated >= 0) return { ok: false, error: 'RATE_REQUIRED', line: unrated + 1 };
  const specs = rawLines.map((l) => ({
    qty: plainNumber(l.qty == null || l.qty === '' ? 1 : l.qty),
    rate: plainNumber(l.rate),
    gstRate: plainNumber(l.gstRate),
  }));
  if (specs.some((s) => !Number.isFinite(s.qty) || s.qty <= 0 || !Number.isFinite(s.rate) || s.rate < 0 || !Number.isFinite(s.gstRate) || s.gstRate < 0)) {
    return { ok: false, error: 'BAD_LINE' };
  }
  const rateProblem = gstRateProblem(specs, date);
  if (rateProblem) return rateProblem;
  const grossTaxable = specs.reduce((sum, s) => sum + Math.round(s.qty * s.rate * 100) / 100, 0);
  if (grossTaxable <= 0) return { ok: false, error: 'ZERO_AMOUNT' };
  const billCessProblem = cessProblem(rawLines, date);
  if (billCessProblem) return billCessProblem;
  const reverse = reverseChargeOf(input);
  if (!reverse.ok) return reverse;
  const rcm = reverse.rcm;
  const imported = rcm?.kind === 'import';

  const vendorName = String(input.partyName ?? '').trim() || 'Supplier';
  const vendor = ensureVendor(state, { name: vendorName, gstin: input.partyGstin, stateCode: imported ? FOREIGN_POS : input.partyState });
  const lines = rawLines.map((l, i) => {
    const { qty, rate: rateAmt, gstRate } = specs[i];
    const taxable = Math.round(qty * rateAmt * 100) / 100;
    const split = gstSplit({
      taxable,
      rate: gstRate,
      supplierState: imported ? FOREIGN_POS : partyStateOf(vendor.gstin) || stateCodeOf(input.partyState) || reg.state,
      partyState: reg.state,
    });
    const cess = cessFields(l, taxable, qty, true);
    return {
      description: l.description,
      hsn: String(l.hsn ?? '').trim(),
      qty,
      rate: rateAmt,
      gstRate,
      taxable,
      ...split,
      ...(cess || {}),
      amount: Math.round((taxable + split.tax + (cess ? cess.cess : 0)) * 100) / 100,
    };
  });
  const taxable = sumOf(lines, 'taxable');
  const cgst = sumOf(lines, 'cgst');
  const sgst = sumOf(lines, 'sgst');
  const igst = sumOf(lines, 'igst');
  const withCess = lines.some((l) => l.cess != null);
  const cess = sumOf(lines, 'cess');
  const total = rcm ? Math.round(taxable * 100) / 100 : Math.round((taxable + cgst + sgst + igst + cess) * 100) / 100;
  let tds = null;
  if (wantsTds(input)) {
    const planned = planTds(state, input, { date, basis: taxable, payable: total, payee: vendor.name, beforeGst: true });
    if (!planned.ok) return planned;
    tds = planned.tds;
  }
  const assignedSeq = !input.id;
  const billName = (n) => `BILL-${String(n).padStart(4, '0')}`;
  const seqBefore = state.billSeq || 0;
  if (assignedSeq) {
    do state.billSeq = (state.billSeq || 0) + 1;
    while (idTaken(state.purchases, billName(state.billSeq)));
  }
  const id = input.id || billName(state.billSeq);
  const selfSeqBefore = state.selfInvoiceSeq || 0;
  let selfInvoiceNo = '';
  if (needsSelfInvoice(rcm)) {
    const selfName = (n) => `SI-${String(n).padStart(4, '0')}`;
    do state.selfInvoiceSeq = (state.selfInvoiceSeq || 0) + 1;
    while ((state.purchases || []).some((bill) => bill.selfInvoiceNo === selfName(state.selfInvoiceSeq)));
    selfInvoiceNo = selfName(state.selfInvoiceSeq);
  }
  const linked = TRANSFER_FLAGS.LINKED;
  const itcUse = ['exempt', 'common'].includes(input.itcUse) ? input.itcUse : 'taxable';
  const itcEligible = input.itcEligible !== false && company?.composition !== true && (Boolean(vendor.gstin) || Boolean(rcm)) && itcUse !== 'exempt';
  const taxTo = rcm ? null : vendor.accountId;
  const OUTPUT_OF = { cgst: 2100, sgst: 2101, igst: 2102, cess: OUTPUT_CESS_ACCOUNT_ID };
  if (cess > 0) ensureCessAccounts(state);
  const prefix = rcm ? 'RCM-' : '';
  const bundle = [
    { id: nextTransferId(state), debitAccountId: 5000, creditAccountId: vendor.accountId, amount: paise(taxable), flags: linked, invoiceId: id, code: 'PURCHASE' },
  ];
  const heads = [['cgst', cgst, 1200], ['sgst', sgst, 1201], ['igst', igst, 1202], ['cess', cess, INPUT_CESS_ACCOUNT_ID]];
  if (itcEligible) {
    for (const [head, amount, itcAccount] of heads) {
      if (amount > 0) bundle.push({ id: nextTransferId(state), debitAccountId: itcAccount, creditAccountId: taxTo || OUTPUT_OF[head], amount: paise(amount), flags: linked, invoiceId: id, code: `${prefix}ITC-${head.toUpperCase()}` });
    }
  } else if (rcm) {
    for (const [head, amount] of heads) {
      if (amount > 0) bundle.push({ id: nextTransferId(state), debitAccountId: 5000, creditAccountId: OUTPUT_OF[head], amount: paise(amount), flags: linked, invoiceId: id, code: `RCM-BLOCKED-${head.toUpperCase()}` });
    }
  } else if (cgst + sgst + igst + cess > 0) {
    // Blocked credit (section 17(5)) is part of the cost, not an input tax asset.
    bundle.push({ id: nextTransferId(state), debitAccountId: 5000, creditAccountId: vendor.accountId, amount: paise(Math.round((cgst + sgst + igst + cess) * 100) / 100), flags: linked, invoiceId: id, code: 'GST-BLOCKED' });
  }
  if (tds && tds.tds > 0) bundle.push({ id: nextTransferId(state), debitAccountId: vendor.accountId, creditAccountId: tdsPayableAccountId(), amount: paise(tds.tds), flags: linked, invoiceId: id, code: `TDS-${tds.section}` });
  const posted = createTransfers(state.ledger, bundle);
  if (posted.some((p) => !p.ok)) {
    if (assignedSeq) state.billSeq = seqBefore;
    state.selfInvoiceSeq = selfSeqBefore;
    return { ok: false, error: 'LEDGER_REJECT', posted };
  }
  if (tds) recordTdsEntry(state, tds, id);
  const bill = {
    id, ...(supplierInvoiceNo ? { supplierInvoiceNo } : {}), ...(/^[0-9a-f]{64}$/i.test(String(input.documentSha256 || '')) ? { documentSha256: String(input.documentSha256).toLowerCase() } : {}), date, partyName: vendor.name, partyGstin: vendor.gstin, partyState: vendor.state,
    partyAccountId: vendor.accountId,
    lines, taxable, cgst, sgst, igst, ...(withCess ? { cess } : {}), total, status: 'posted', kind: 'purchase',
    ...docFieldsFor(reg),
    itcEligible,
    ...(itcUse !== 'taxable' ? { itcUse } : {}),
    ...(itcUse === 'common' && input.capitalGoods === true ? { capitalGoods: true } : {}),
    ...(rcm ? { reverseCharge: rcm } : {}),
    ...(selfInvoiceNo ? { selfInvoiceNo } : {}),
    ...(rcm && String(input.partyAddress ?? '').trim() ? { partyAddress: String(input.partyAddress).trim().slice(0, 200) } : {}),
    ...(tds ? { tds: { section: tds.section, rate: tds.rate, basis: tds.basis, amount: tds.tds, pan: tds.pan } } : {}),
    transferIds: posted.map((p) => p.id),
  };
  const payBy = billPayBy(state, { partyName: vendor.name, partyGstin: vendor.gstin, date });
  if (payBy) {
    bill.dueDate = payBy.payBy;
    bill.termsDays = payBy.days;
    if (payBy.msme) bill.msme = true;
  }
  state.purchases = state.purchases || [];
  state.purchases.push(bill);
  const taxCharged = cgst + sgst + igst + cess > 0;
  let itcNote = '';
  if (taxCharged && !itcEligible && input.itcEligible !== false && !rcm) {
    if (company?.composition === true) itcNote = 'You are a composition dealer, so the GST on this bill is not claimable as input credit (section 10(4) and 10(2)(d)); it is part of the cost.';
    else if (itcUse === 'exempt') itcNote = 'These goods or services are used only for exempt supplies, so the GST on this bill cannot be claimed (section 17(2)); it is part of the cost.';
    else itcNote = 'The supplier has no GSTIN, so this GST cannot be claimed as input credit (section 16(2)(a)); it is part of the cost. Add the supplier GSTIN if they are registered.';
  }
  return { ok: true, invoice: bill, posted, ...(itcNote ? { itcNote } : {}) };
}

export function planBillTds(state, args = {}) {
  const billId = String(args.billId || '').trim().toUpperCase();
  const bill = (state.purchases || []).find((item) => String(item.id).toUpperCase() === billId);
  if (!bill) return { ok: false, error: 'BILL_NOT_FOUND', billId };
  if (bill.status === 'cancelled') return { ok: false, error: 'BILL_CANCELLED', billId: bill.id };
  if (bill.tds) return { ok: false, error: 'BILL_HAS_TDS', billId: bill.id, section: bill.tds.section, amount: bill.tds.amount };
  if (isPeriodLocked(state, bill.date)) return { ok: false, error: 'PERIOD_LOCKED', date: bill.date, lockThrough: state.lockThrough, billId: bill.id };
  const unpaid = billOutstanding(bill);
  if (!(unpaid > 0.005)) return { ok: false, error: 'BILL_PAID', billId: bill.id };
  const planned = planTds(state, args, { date: bill.date, basis: Number(bill.taxable || 0), payable: unpaid, payee: bill.partyName, beforeGst: true });
  if (!planned.ok) return { ...planned, billId: bill.id };
  return { ok: true, bill, unpaid, tds: planned.tds };
}

export function addBillTds(state, args = {}) {
  const plan = planBillTds(state, args);
  if (!plan.ok) return plan;
  const { bill, tds } = plan;
  let posted = [];
  if (tds.tds > 0) {
    posted = createTransfers(state.ledger, [{ id: nextTransferId(state), debitAccountId: bill.partyAccountId, creditAccountId: tdsPayableAccountId(), amount: paise(tds.tds), invoiceId: bill.id, code: `TDS-${tds.section}` }]);
    if (!posted[0].ok) return { ok: false, error: 'LEDGER_REJECT', posted };
    bill.transferIds = [...(bill.transferIds || []), posted[0].id];
  }
  recordTdsEntry(state, tds, bill.id);
  bill.tds = { section: tds.section, rate: tds.rate, basis: tds.basis, amount: tds.tds, pan: tds.pan, addedAfterPosting: true };
  return { ok: true, bill, tds, remaining: billOutstanding(bill), posted };
}

export function billOutstanding(bill) {
  const paid = (bill.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  return Math.round((Number(bill.total || 0) - Number(bill.notedTotal || 0) - (Number(bill.tds?.amount || 0) - Number(bill.tds?.reversed || 0)) - paid) * 100) / 100;
}

export function cashInHand(state) {
  const cash = listAccounts(state.ledger).find((account) => account.code === '1001');
  return cash ? Math.round((cash.debitsPosted - cash.creditsPosted) * 100) / 100 : 0;
}

export function planPayment(state, { billId, amount, date, mode } = {}) {
  const bill = (state.purchases || []).find((item) => item.id === billId);
  if (!bill) return { ok: false, error: 'BILL_NOT_FOUND', billId };
  const paidOn = date == null || date === '' ? null : postingDate(date);
  if (date != null && date !== '' && !paidOn) return { ok: false, error: 'INVALID_DATE', date };
  const when = paidOn || bill.date;
  if (when < bill.date) return { ok: false, error: 'BEFORE_BILL', date: when, billDate: bill.date };
  if (isPeriodLocked(state, when)) return { ok: false, error: 'PERIOD_LOCKED', date: when, lockThrough: state.lockThrough };
  const vendor = (state.vendors || []).find((item) => item.accountId === bill.partyAccountId);
  if (!vendor) return { ok: false, error: 'PARTY_NOT_FOUND' };
  const due = billOutstanding(bill);
  if (due <= 0.005) return { ok: false, error: 'BILL_PAID', billId, total: bill.total };
  const amt = amount == null || amount === '' ? due : Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, error: 'BAD_AMOUNT' };
  if (amt > due + 0.005) return { ok: false, error: 'OVERPAYMENT', billId, due };
  const how = mode === 'cash' ? 'cash' : 'bank';
  if (how === 'cash') {
    const inHand = cashInHand(state);
    if (inHand + 0.005 < amt) return { ok: false, error: 'INSUFFICIENT_CASH', inHand, amount: amt };
  }
  return { ok: true, bill, vendor, amount: amt, date: when, mode: how, due, remaining: Math.round((due - amt) * 100) / 100 };
}

export function recordPayment(state, args = {}) {
  const plan = planPayment(state, args);
  if (!plan.ok) return plan;
  const { bill, vendor, amount, date, mode } = plan;
  const posted = createTransfers(state.ledger, [{
    id: nextTransferId(state),
    debitAccountId: vendor.accountId,
    creditAccountId: mode === 'cash' ? 1001 : 1002,
    amount: paise(amount),
    invoiceId: bill.id,
    code: 'PAYMENT',
    userData: date,
  }]);
  if (!posted[0].ok) return { ok: false, error: posted[0].error };
  bill.payments = bill.payments || [];
  bill.payments.push({ amount, date, mode });
  bill.status = billOutstanding(bill) <= 0.005 ? 'paid' : 'partial';
  if (bill.status === 'paid') completeMsmeReminders(state, { billId: bill.id });
  return { ok: true, bill, payment: { amount, date, mode }, remaining: billOutstanding(bill), posted };
}

export function printInvoice(state, id) {
  const inv = [...(state.invoices || []), ...(state.purchases || [])].find((i) => i.id === id);
  if (!inv) return { ok: false, error: 'NOT_FOUND' };
  const c = state.company;
  const t = invoiceTemplateOf(state);
  const sale = inv.kind !== 'purchase';
  const showHsn = !sale || hsnShownOn(state, inv, t);
  const hsnHead = showHsn ? '<th>HSN</th>' : '';
  const rows = inv.lines.map((l) => `<tr><td>${htmlEscape(l.description)}</td>${showHsn ? `<td>${htmlEscape(l.hsn)}</td>` : ''}<td class="num">${htmlEscape(l.qty)}</td><td class="num">${htmlEscape(l.rate)}</td><td class="num">${htmlEscape(l.taxable)}</td><td class="num">${htmlEscape(l.gstRate)}%</td><td class="num">${htmlEscape(l.amount)}</td></tr>`).join('');
  const minimal = t.layout === 'minimal';
  const rule = minimal ? `1px solid ${t.accent}` : `3px double ${t.accent}`;
  const font = minimal ? 'Segoe UI,Helvetica,Arial,sans-serif' : 'Georgia,serif';
  const payment = sale ? bankWords(t.bank) : '';
  const terms = sale && t.terms ? `<section class="terms"><strong>Terms</strong><br>${t.terms.split('\n').map((line) => htmlEscape(line)).join('<br>')}</section>` : '';
  const pay = payment ? `<section class="pay"><strong>Pay to</strong><br>${htmlEscape(payment)}</section>` : '';
  const signed = sale ? `<section class="sign">For ${htmlEscape(c.name)}<br><br><br>${htmlEscape(t.signatory || 'Authorised signatory')}</section>` : '';
  const foot = t.footer ? `<p class="foot">${htmlEscape(t.footer)}</p>` : '';
  const title = sale ? ({ 'Tax invoice': 'Tax Invoice', 'Bill of supply': 'Bill of Supply' })[documentTitleOf(state, inv)] || 'Invoice' : 'Purchase Invoice';
  const notes = sale ? [reverseChargeLineOf(state, inv), exportEndorsementOf(state, inv), state.company?.composition === true ? COMPOSITION_DECLARATION : '', inv.irn ? `IRN ${inv.irn}${inv.ackNo ? `, Ack No ${inv.ackNo}` : ''}${inv.ackDate ? `, Ack Date ${inv.ackDate}` : ''}` : ''].filter(Boolean) : [];
  const noted = notes.length ? `<p class="notes">${notes.map((line) => htmlEscape(line)).join('<br>')}</p>` : '';
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${htmlEscape(inv.id)}</title>
<style>body{font-family:${font};padding:32px;color:#1c1917}h1{border-bottom:${rule};color:${t.accent}}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border-bottom:1px solid #e4d8c4;padding:6px;text-align:left}th{color:${t.accent}}.num{text-align:right}footer{margin-top:24px;border-top:${rule};padding-top:8px}.pay,.terms{margin-top:16px;font-size:0.9em}.sign{margin-top:32px;text-align:right}.foot{margin-top:24px;font-size:0.85em;color:#57534e;text-align:center}</style></head>
<body><p>${htmlEscape(c.name)} · ${htmlEscape(inv.registrationGstin || c.gstin)}</p><h1>${htmlEscape(title)} ${htmlEscape(inv.id)}</h1>
<p>${sale ? 'Bill to' : 'Supplier'}: ${htmlEscape(inv.partyName)} ${htmlEscape(inv.partyGstin || '')}<br>Date ${htmlEscape(inv.date)}</p>${noted}
<table><thead><tr><th>Item</th>${hsnHead}<th>Qty</th><th>Rate</th><th>Taxable</th><th>GST</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table>
<footer>${inv.loyaltyRedeemed ? `Loyalty points redeemed (${htmlEscape(inv.loyaltyRedeemed.points)} points) −₹${htmlEscape(inv.loyaltyRedeemed.value)} before GST<br>` : ''}Taxable ₹${htmlEscape(inv.taxable)} &nbsp; CGST ₹${htmlEscape(inv.cgst)} &nbsp; SGST ₹${htmlEscape(inv.sgst)} &nbsp; IGST ₹${htmlEscape(inv.igst)}${Number(inv.cess || 0) > 0 ? ` &nbsp; Cess ₹${htmlEscape(inv.cess)}` : ''}<br><strong>Total ₹${htmlEscape(inv.total)}</strong></footer>${pay}${terms}${signed}${foot}</body></html>`;
  return { ok: true, html, invoice: inv };
}

export function purchasesToInwardCsv(purchases) {
  const rows = [['invoiceNo', 'date', 'supplierGstin', 'supplierName', 'hsn', 'rate', 'taxableValue', 'cgst', 'sgst', 'igst', 'isInputService', 'itcEligible', 'itcAvailability']];
  for (const inv of purchases || []) {
    for (const l of inv.lines) {
      rows.push([
        inv.id, inv.date, inv.partyGstin, inv.partyName, l.hsn, l.gstRate, l.taxable, l.cgst, l.sgst, l.igst,
        'N', inv.itcEligible === false ? 'N' : 'Y', 'Y',
      ]);
    }
  }
  return csvRows(rows);
}

export function invoicesToSalesCsv(invoices) {
  const rows = [['invoiceNo', 'date', 'partyGstin', 'partyName', 'partyState', 'hsn', 'rate', 'taxableValue', 'cgst', 'sgst', 'igst', 'cess', 'isEcommerce']];
  for (const inv of invoices) {
    for (const l of inv.lines) {
      rows.push([
        inv.id,
        inv.date,
        inv.partyGstin,
        inv.partyName,
        inv.partyState || inv.placeOfSupply,
        l.hsn,
        l.gstRate,
        l.taxable,
        l.cgst,
        l.sgst,
        l.igst,
        l.cess || 0,
        'N',
      ]);
    }
  }
  return csvRows(rows);
}
