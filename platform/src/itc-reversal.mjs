import { documentsForPeriod } from './return-period.mjs';
import { docGstin } from './registrations.mjs';

const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;
const HEADS = ['igst', 'cgst', 'sgst'];
const USEFUL_LIFE_MONTHS = 60;

function turnoverOf(invoices) {
  let exempt = 0;
  let total = 0;
  for (const inv of invoices || []) {
    if (inv.status === 'cancelled') continue;
    for (const line of inv.lines || []) {
      const paise = Math.round(Number(line.taxable || 0) * 100);
      if (line.supply === 'non-gst') continue;
      total += paise;
      if (line.supply === 'exempt' || line.supply === 'nil') exempt += paise;
    }
  }
  return { exempt: exempt / 100, total: total / 100 };
}

function monthIndex(period) {
  const [year, month] = String(period).split('-').map(Number);
  return year * 12 + month - 1;
}

function sharedBill(bill) {
  return bill.itcUse === 'common' && bill.itcEligible !== false;
}

function creditOf(bills, scale = 1) {
  const paise = { igst: 0, cgst: 0, sgst: 0 };
  for (const bill of bills) for (const head of HEADS) paise[head] += Number(bill[head] || 0) * 100 * scale;
  return paise;
}

function months(fy) {
  const start = Number(fy.slice(0, 4));
  return Array.from({ length: 12 }, (_, i) => {
    const m = ((3 + i) % 12) + 1;
    return `${m >= 4 ? start : start + 1}-${String(m).padStart(2, '0')}`;
  });
}

function monthly(state, docs, period) {
  const own = (docs.purchases || []).filter((bill) => sharedBill(bill) && !bill.capitalGoods);
  const wanted = docs.gstin;
  const capital = (state.purchases || []).filter((bill) => sharedBill(bill) && bill.capitalGoods && (wanted === undefined || docGstin(state, bill) === wanted)
    && monthIndex(String(bill.date).slice(0, 7)) <= monthIndex(period) && monthIndex(period) < monthIndex(String(bill.date).slice(0, 7)) + USEFUL_LIFE_MONTHS);
  const { exempt, total } = turnoverOf(docs.invoices);
  const ratio = total > 0 ? exempt / total : 0;
  const common = creditOf(own);
  const slice = creditOf(capital, 1 / USEFUL_LIFE_MONTHS);
  const out = { ratio, exemptTurnover: exempt, totalTurnover: total, bills: own.length, capitalBills: capital.length };
  for (const head of HEADS) {
    out[head] = round2((common[head] + slice[head]) / 100 * ratio);
    out[`${head}Common`] = round2(common[head] / 100);
    out[`${head}CapitalSlice`] = round2(slice[head] / 100);
  }
  return out;
}

export function annualTrueUp(state, fy, gstin) {
  const year = months(fy);
  const sum = { igst: 0, cgst: 0, sgst: 0 };
  const credit = { igst: 0, cgst: 0, sgst: 0 };
  let exempt = 0;
  let total = 0;
  let any = false;
  for (const period of year) {
    const docs = documentsForPeriod(state, period, '', gstin);
    if (!docs.ok) continue;
    const m = monthly(state, docs, period);
    const turn = turnoverOf(docs.invoices);
    exempt += turn.exempt;
    total += turn.total;
    for (const head of HEADS) {
      sum[head] += Math.round(m[head] * 100);
      credit[head] += Math.round((m[`${head}Common`] + m[`${head}CapitalSlice`]) * 100);
      if (m[`${head}Common`] || m[`${head}CapitalSlice`]) any = true;
    }
  }
  const ratio = total > 0 ? exempt / total : 0;
  const out = { fy, ratio, exemptTurnover: round2(exempt), totalTurnover: round2(total), any };
  for (const head of HEADS) {
    const annual = round2(credit[head] / 100 * ratio);
    const monthlyTotal = round2(sum[head] / 100);
    out[head] = round2(annual - monthlyTotal);
    out[`${head}Annual`] = annual;
    out[`${head}Monthly`] = monthlyTotal;
  }
  return out;
}

export function commonCreditReversal(docs, state) {
  const period = docs.period || '';
  const base = state && period ? monthly(state, docs, period) : { ratio: 0, exemptTurnover: 0, totalTurnover: 0, bills: 0, capitalBills: 0, igst: 0, cgst: 0, sgst: 0, igstCommon: 0, cgstCommon: 0, sgstCommon: 0, igstCapitalSlice: 0, cgstCapitalSlice: 0, sgstCapitalSlice: 0 };
  const result = { ...base };
  if (state && period.endsWith('-09')) {
    const year = Number(period.slice(0, 4));
    const trueUp = annualTrueUp(state, `${year - 1}-${String(year % 100).padStart(2, '0')}`, docs.gstin);
    if (trueUp.any) {
      result.trueUp = trueUp;
      for (const head of HEADS) result[head] = round2(result[head] + trueUp[head]);
    }
  }
  result.total = round2(HEADS.reduce((sum, head) => sum + result[head], 0));
  return result;
}
