import { documentsForPeriod } from './return-period.mjs';
import { isVoided } from './gstr1-tables.mjs';
import { filingFor } from './filings.mjs';
import { regArg } from './registrations.mjs';

const CATEGORIES = {
  trader: { label: 'manufacturer or trader of goods', basisPoints: 100 },
  manufacturer: { label: 'manufacturer or trader of goods', basisPoints: 100 },
  restaurant: { label: 'restaurant service (no alcohol)', basisPoints: 500 },
  services: { label: 'other supplier of goods or services', basisPoints: 600 },
};

const SOURCE = 'Section 10(1) CGST Act and rule 7 CGST Rules 2017: composition tax is 1 per cent of turnover for manufacturers and traders (0.5 central + 0.5 State), 5 per cent for restaurants not serving alcohol, 6 per cent for other suppliers (3 + 3); Notifications 2/2019-Central Tax (Rate) and 14/2019-Central Tax';
const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;

function quarterMonths(period) {
  const [year, month] = period.split('-').map(Number);
  const first = Math.floor((month - 1) / 3) * 3 + 1;
  return [0, 1, 2].map((i) => `${year}-${String(first + i).padStart(2, '0')}`);
}

function quarterLabel(months) {
  const [year, month] = months[0].split('-').map(Number);
  const fyStart = month >= 4 ? year : year - 1;
  const q = month >= 4 ? Math.floor((month - 4) / 3) + 1 : Math.floor((month + 8) / 3) + 1;
  return `Q${q} ${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
}

export function compositionReturn(state, args = {}) {
  if (state.company?.composition !== true) return { ok: false, error: 'NOT_COMPOSITION', hint: 'Turn on the composition scheme in the company settings first; a normal taxpayer files GSTR-1 and GSTR-3B.' };
  const regd = regArg(state, args.gstin);
  if (!regd.ok) return regd;
  const category = String(args.category || state.company.compositionCategory || '').trim().toLowerCase();
  const found = CATEGORIES[category];
  if (!found) return { ok: false, error: 'CATEGORY_REQUIRED', hint: 'Say which composition rate applies: trader or manufacturer (1%), restaurant (5%), or services (6%).' };
  const asked = String(args.period || '').trim();
  const today = String(args.asOf || new Date().toISOString().slice(0, 10)).slice(0, 7);
  const period = asked || today;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return { ok: false, error: 'INVALID_PERIOD', hint: 'Use YYYY-MM for any month of the quarter.' };
  const months = quarterMonths(period);
  let taxablePaise = 0;
  let exemptPaise = 0;
  let creditPaise = 0;
  let debitPaise = 0;
  let invoices = 0;
  let rcmTax = 0;
  for (const month of months) {
    const docs = documentsForPeriod(state, month, '', regd.gstin);
    for (const inv of docs.invoices) {
      if (isVoided(inv)) continue;
      invoices += 1;
      for (const line of inv.lines || []) {
        const paise = Math.round(Number(line.taxable || 0) * 100);
        if (['exempt', 'nil', 'non-gst'].includes(line.supplyType)) exemptPaise += paise;
        else taxablePaise += paise;
      }
    }
    for (const note of docs.creditNotes) if (!isVoided(note)) creditPaise += Math.round(Number(note.taxable || 0) * 100);
    for (const note of docs.debitNotes) if (!isVoided(note)) debitPaise += Math.round(Number(note.taxable || 0) * 100);
    for (const bill of docs.purchases) if (bill.reverseCharge) rcmTax += Number(bill.cgst || 0) + Number(bill.sgst || 0) + Number(bill.igst || 0);
  }
  const turnoverPaise = Math.max(0, taxablePaise - creditPaise + debitPaise);
  const half = found.basisPoints / 2;
  const centralPaise = Math.round(turnoverPaise * half / 10000);
  const label = quarterLabel(months);
  const filed = filingFor(state, 'CMP-08', label, regd.gstin) || null;
  return {
    ok: true,
    data: {
      form: 'CMP-08',
      quarter: label,
      months,
      gstin: regd.gstin,
      category,
      categoryLabel: found.label,
      ratePercent: found.basisPoints / 100,
      invoices,
      turnover: round2(turnoverPaise / 100),
      exemptSupplies: round2(exemptPaise / 100),
      creditNotes: round2(creditPaise / 100),
      debitNotes: round2(debitPaise / 100),
      tax: { central: round2(centralPaise / 100), state: round2(centralPaise / 100), total: round2(centralPaise * 2 / 100) },
      reverseChargeTax: round2(rcmTax),
      filed,
      dueBy: `18th of the month after the quarter`,
      rule: SOURCE,
      notes: [
        'Interest at 18% a year applies from the day after the 18th; tax is paid in cash because a composition dealer has no input credit.',
        'Exempt, nil-rated and non-GST supplies are left out of the tax base here; confirm this with your CA.',
        'Inter-State sales, supplies through an e-commerce operator and most services are not allowed under the scheme (section 10(2)).',
        ...(rcmTax > 0 ? ['Tax on reverse-charge purchases is paid separately, not at the composition rate.'] : []),
      ],
    },
  };
}
