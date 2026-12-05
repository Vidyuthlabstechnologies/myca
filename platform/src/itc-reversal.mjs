const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;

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

export function commonCreditReversal(docs) {
  const common = { igst: 0, cgst: 0, sgst: 0 };
  let bills = 0;
  for (const bill of docs.purchases || []) {
    if (bill.itcUse !== 'common' || bill.itcEligible === false) continue;
    bills += 1;
    for (const head of ['igst', 'cgst', 'sgst']) common[head] += Math.round(Number(bill[head] || 0) * 100);
  }
  const { exempt, total } = turnoverOf(docs.invoices);
  const ratio = total > 0 ? exempt / total : 0;
  const reversal = { igst: 0, cgst: 0, sgst: 0 };
  for (const head of ['igst', 'cgst', 'sgst']) reversal[head] = round2(common[head] / 100 * ratio);
  return { bills, common: { igst: round2(common.igst / 100), cgst: round2(common.cgst / 100), sgst: round2(common.sgst / 100) }, exemptTurnover: exempt, totalTurnover: total, ratio, ...reversal, total: round2(reversal.igst + reversal.cgst + reversal.sgst) };
}
