const RUPEE = 100;
const LAKH = 100000 * RUPEE;
const CRORE = 100 * LAKH;

const RATE_SET_BEFORE_22_SEP_2025 = [0, 0.1, 0.25, 1.5, 3, 5, 7.5, 12, 18, 28];
const RATE_SET_22_SEP_2025_TO_31_JAN_2026 = [0, 0.1, 0.25, 1.5, 3, 5, 7.5, 12, 18, 28, 40];
const RATE_SET_FROM_1_FEB_2026 = [0, 0.1, 0.25, 1.5, 3, 5, 7.5, 12, 18, 40];

function twoDigitCodes(from, to) {
  return Array.from({ length: to - from + 1 }, (_, offset) => String(from + offset).padStart(2, '0'));
}

const STATE_CODES_BEFORE_LADAKH = [...twoDigitCodes(1, 27), ...twoDigitCodes(29, 37), '97', '99'];
const STATE_CODES_WITH_LADAKH = [...twoDigitCodes(1, 27), ...twoDigitCodes(29, 38), '97', '99'];
const STATE_CODE_LISTS = 'State code masters of the e-invoice portal (einvoice1.gst.gov.in Master Codes: 01-27, 29-38, 96, 97, 99) and the e-way bill API (docs.ewaybillgst.gov.in state codes: 01-24, 26, 27, 29-38, 97, 99); neither lists 28; 96 is a place-of-supply code for foreign recipients, not a GSTIN prefix';

const MERCHANT_EXPORTER = '40/2017-Central Tax (Rate) dated 23.10.2017 (0.05 per cent central tax, 0.1 per cent combined, supplies to merchant exporters)';
const SERVICES_BEFORE = '11/2017-Central Tax (Rate) as amended before 15/2025-Central Tax (Rate) (central tax 0.75, 2.5, 3.75, 6, 9, 14 in the ICAI consolidated text of August 2024; 0.75 and 3.75 for residential construction inserted by 3/2019-Central Tax (Rate) w.e.f. 01.04.2019)';
const SERVICES_AFTER = '11/2017-Central Tax (Rate) as amended by 15/2025-Central Tax (Rate) w.e.f. 22.09.2025 (central tax 0.75, 2.5, 3.75, 6, 9, 20; 6 kept for item (ie) ongoing housing projects)';
const GOODS_AFTER = '9/2025-Central Tax (Rate) dated 17.09.2025 w.e.f. 22.09.2025 superseding 1/2017-Central Tax (Rate) (central tax 2.5, 9, 20, 1.5, 0.125, 0.75 and 14 in Schedule VII for pan masala and tobacco); 14/2025-Central Tax (Rate) w.e.f. 22.09.2025 (central tax 6 for bricks and roofing tiles)';

function gstr9Exemption(effectiveFrom, effectiveTo, section, source) {
  return {
    id: 'gst.gstr9.exemption-threshold',
    value: 2 * CRORE,
    basis: 'aggregate_turnover_paise_up_to',
    effectiveFrom,
    effectiveTo,
    act: 'CGST',
    section,
    source,
    attestations: []
  };
}

export const RULES = [
  {
    id: 'gst.rates.valid',
    value: RATE_SET_BEFORE_22_SEP_2025,
    basis: 'combined_rate_percent',
    effectiveFrom: '2019-04-01',
    effectiveTo: '2025-09-21',
    act: 'CGST',
    section: 'Section 9(1) and section 11(1); IGST Act section 5(1)',
    source: `Goods: 1/2017-Central Tax (Rate) dated 28.06.2017 as amended (central tax 2.5, 6, 9, 14, 1.5, 0.125 and 0.75 in Schedule VII from 18.07.2022 by 6/2022-Central Tax (Rate)); ${MERCHANT_EXPORTER}; services: ${SERVICES_BEFORE}; 0 for nil-rated and exempt supplies (2/2017-Central Tax (Rate), 12/2017-Central Tax (Rate)); IGST rates equal the combined rate under the matching Integrated Tax (Rate) notifications`,
    attestations: []
  },
  {
    id: 'gst.rates.valid',
    value: RATE_SET_22_SEP_2025_TO_31_JAN_2026,
    basis: 'combined_rate_percent',
    effectiveFrom: '2025-09-22',
    effectiveTo: '2026-01-31',
    act: 'CGST',
    section: 'Section 9(1) and section 11(1); IGST Act section 5(1)',
    source: `Goods: ${GOODS_AFTER}; ${MERCHANT_EXPORTER}; services: ${SERVICES_AFTER}; 0 for nil-rated and exempt supplies; IGST rates equal the combined rate under 9/2025-Integrated Tax (Rate) and the matching Integrated Tax (Rate) notifications`,
    attestations: []
  },
  {
    id: 'gst.rates.valid',
    value: RATE_SET_FROM_1_FEB_2026,
    basis: 'combined_rate_percent',
    effectiveFrom: '2026-02-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Section 9(1) and section 11(1); IGST Act section 5(1)',
    source: `Goods: ${GOODS_AFTER}; 19/2025-Central Tax (Rate) and 19/2025-Integrated Tax (Rate) dated 31.12.2025 w.e.f. 01.02.2026 omit Schedule VII (14 per cent central, 28 per cent combined), moving pan masala and tobacco goods to 40 and biris to 18; 01/2026-Central Tax (Rate) dated 30.04.2026 changes no rate; ${MERCHANT_EXPORTER}; services: ${SERVICES_AFTER}; 0 for nil-rated and exempt supplies`,
    attestations: []
  },
  {
    id: 'gst.b2cl.threshold',
    value: 250000 * RUPEE,
    basis: 'invoice_value_paise_more_than',
    effectiveFrom: '2017-07-01',
    effectiveTo: '2020-12-31',
    act: 'CGST',
    section: 'Rule 59(2)(a)(ii) and (b)(ii), CGST Rules 2017; FORM GSTR-1 Table 5',
    source: 'CGST Rules 2017, rule 59 as it read before substitution by Notification 82/2020-Central Tax: invoice-wise details of inter-State supplies to unregistered persons with invoice value more than two and a half lakh rupees',
    attestations: []
  },
  {
    id: 'gst.b2cl.threshold',
    value: 250000 * RUPEE,
    basis: 'invoice_value_paise_more_than',
    effectiveFrom: '2021-01-01',
    effectiveTo: '2024-07-31',
    act: 'CGST',
    section: 'Rule 59(4)(a)(ii) and (b)(ii), CGST Rules 2017; FORM GSTR-1 Table 5',
    source: 'Notification 82/2020-Central Tax dated 10.11.2020 substituting rule 59 w.e.f. 01.01.2021 (two and a half lakh rupees)',
    attestations: []
  },
  {
    id: 'gst.b2cl.threshold',
    value: LAKH,
    basis: 'invoice_value_paise_more_than',
    effectiveFrom: '2024-08-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Rule 59(4)(a)(ii) and (b)(ii), CGST Rules 2017; FORM GSTR-1 Table 5',
    source: 'Notification 12/2024-Central Tax dated 10.07.2024, rule 11(ii) and rule 28: in rule 59(4) and FORM GSTR-1 Table 5, two and a half lakh rupees replaced by one lakh rupees w.e.f. 01.08.2024',
    attestations: []
  },
  {
    id: 'gst.gstin.state-codes',
    value: STATE_CODES_BEFORE_LADAKH,
    basis: 'gstin_first_two_characters',
    effectiveFrom: '2017-07-01',
    effectiveTo: '2019-12-31',
    act: 'CGST',
    section: '',
    source: `${STATE_CODE_LISTS}; Ladakh GSTINs used 01 until 31.12.2019`,
    attestations: []
  },
  {
    id: 'gst.gstin.state-codes',
    value: STATE_CODES_WITH_LADAKH,
    basis: 'gstin_first_two_characters',
    effectiveFrom: '2020-01-01',
    effectiveTo: null,
    act: 'CGST',
    section: '',
    source: `${STATE_CODE_LISTS}; GSTN user guide (tutorial.gst.gov.in, First-time login): new GSTINs with UT code 38 for Ladakh apply to periods from 1 January 2020`,
    attestations: []
  },
  gstr9Exemption('2017-04-01', '2019-03-31', 'Section 148 special procedure for the annual return under section 44(1) and rule 80(1)', 'Notification 47/2019-Central Tax dated 09.10.2019: for FY 2017-18 and 2018-19, registered persons whose aggregate turnover does not exceed two crore rupees may choose to furnish the annual return; if not furnished it is deemed furnished on the due date'),
  gstr9Exemption('2019-04-01', '2020-03-31', 'Section 148 special procedure for the annual return under section 44(1) and rule 80(1)', 'Notification 47/2019-Central Tax as amended by Notification 77/2020-Central Tax dated 15.10.2020 extending the optional annual return to FY 2019-20 (aggregate turnover not exceeding two crore rupees)'),
  gstr9Exemption('2020-04-01', '2021-03-31', 'Section 44, first proviso', 'Notification 31/2021-Central Tax dated 30.07.2021 w.e.f. 01.08.2021: exempts registered persons whose aggregate turnover in FY 2020-21 is up to two crore rupees from filing the annual return for that year'),
  gstr9Exemption('2021-04-01', '2022-03-31', 'Section 44, first proviso', 'Notification 10/2022-Central Tax dated 05.07.2022: exempts registered persons whose aggregate turnover in FY 2021-22 is up to two crore rupees from filing the annual return for that year'),
  gstr9Exemption('2022-04-01', '2023-03-31', 'Section 44, first proviso', 'Notification 32/2023-Central Tax dated 31.07.2023: exempts registered persons whose aggregate turnover in FY 2022-23 is up to two crore rupees from filing the annual return for that year'),
  gstr9Exemption('2023-04-01', '2024-03-31', 'Section 44, first proviso', 'Notification 14/2024-Central Tax dated 10.07.2024: exempts registered persons whose aggregate turnover in FY 2023-24 is up to two crore rupees from filing the annual return for that year'),
  gstr9Exemption('2024-04-01', null, 'Section 44(1), first proviso', 'Notification 15/2025-Central Tax dated 17.09.2025: for FY 2024-25 onwards, exempts registered persons whose aggregate turnover in any financial year is up to two crore rupees from filing the annual return for that year'),
  {
    id: 'gst.rule37.payment-days',
    value: 180,
    basis: 'days_from_invoice_date',
    effectiveFrom: '2017-07-01',
    effectiveTo: '2022-09-30',
    act: 'CGST',
    section: 'Section 16(2), second proviso; Rule 37(1), CGST Rules 2017',
    source: 'CGST Rules 2017, rule 37(1) and (2) as they read before substitution by Notification 19/2022-Central Tax: value and tax not paid to the supplier within one hundred and eighty days from the date of the invoice reported in FORM GSTR-2 for the following month and the credit added to output tax liability',
    attestations: []
  },
  {
    id: 'gst.rule37.payment-days',
    value: 180,
    basis: 'days_from_invoice_date',
    effectiveFrom: '2022-10-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Section 16(2), second proviso; Rule 37(1), CGST Rules 2017',
    source: 'Notification 19/2022-Central Tax dated 28.09.2022 substituting rule 37(1) and (2) w.e.f. 01.10.2022, as amended by Notification 26/2022-Central Tax dated 26.12.2022 w.e.f. 01.10.2022: credit proportionate to the unpaid value and tax is paid or reversed with interest in FORM GSTR-3B for the tax period immediately following one hundred and eighty days from the date of the invoice',
    attestations: []
  },
  {
    id: 'gst.rule37a.deadlines',
    value: { supplierGstr3bBy: { month: 9, day: 30 }, reverseBy: { month: 11, day: 30 } },
    basis: 'month_day_following_end_of_financial_year_itc_availed',
    effectiveFrom: '2022-12-26',
    effectiveTo: null,
    act: 'CGST',
    section: 'Rule 37A, CGST Rules 2017',
    source: 'Notification 26/2022-Central Tax dated 26.12.2022 inserting rule 37A: where the supplier has not furnished FORM GSTR-3B for the period by the 30th day of September following the end of the financial year in which the credit was availed, the recipient reverses it in FORM GSTR-3B on or before the 30th day of November following the end of that financial year',
    attestations: []
  }
,
  {
    id: 'gst.setoff.order',
    value: { ownHeadFirst: true, igstCreditExhaustedFirst: false, igstRemainder: 'any-order', crossHeads: { cgst: ['cgst', 'igst'], sgst: ['sgst', 'igst'] } },
    basis: 'credit_utilisation_order',
    effectiveFrom: '2017-07-01',
    effectiveTo: '2019-01-31',
    act: 'CGST',
    section: 'Section 49(5)',
    source: 'CGST Act 2017, section 49(5)(a) to (e) as originally enacted: integrated tax credit first towards integrated tax and the remainder, if any, towards central tax and State tax; central tax credit towards central tax then integrated tax; State tax credit towards State tax then integrated tax; central tax credit is never used for State tax nor State tax credit for central tax',
    attestations: []
  },
  {
    id: 'gst.setoff.order',
    value: { ownHeadFirst: true, igstCreditExhaustedFirst: true, igstRemainder: 'cgst-then-sgst', crossHeads: { cgst: ['cgst', 'igst'], sgst: ['sgst', 'igst'] } },
    basis: 'credit_utilisation_order',
    effectiveFrom: '2019-02-01',
    effectiveTo: '2019-03-31',
    act: 'CGST',
    section: 'Section 49(5), 49A and 49B',
    source: 'CGST (Amendment) Act 2018 (31 of 2018) sections 20 and 21 inserting sections 49A and 49B, brought into force on 01.02.2019 by Notification 2/2019-Central Tax: credit of central tax or State tax is utilised only after the credit of integrated tax has been utilised fully; the common portal applied the integrated tax remainder to central tax before State tax until rule 88A',
    attestations: []
  },
  {
    id: 'gst.setoff.order',
    value: { ownHeadFirst: true, igstCreditExhaustedFirst: true, igstRemainder: 'any-order', crossHeads: { cgst: ['cgst', 'igst'], sgst: ['sgst', 'igst'] } },
    basis: 'credit_utilisation_order',
    effectiveFrom: '2019-04-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Section 49(5), 49A and 49B; Rule 88A, CGST Rules 2017',
    source: 'Notification 16/2019-Central Tax dated 29.03.2019 inserting rule 88A; Circular 98/17/2019-GST dated 23.04.2019: integrated tax credit first towards integrated tax, the remainder towards central tax and State tax in any order and in any proportion, and the integrated tax credit is used up fully before central tax or State tax credit is used; central tax credit then towards central tax and integrated tax, State tax credit towards State tax and integrated tax',
    attestations: []
  },
  {
    id: 'gst.interest.rate',
    value: { percentPerAnnum: 18, on: 'net_cash_liability', daysInYear: 365 },
    basis: 'interest_on_tax_paid_late',
    effectiveFrom: '2017-07-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Section 50(1) with its proviso',
    source: 'Notification 13/2017-Central Tax dated 28.06.2017 fixing the rate under section 50(1) at 18 per cent per annum; proviso to section 50(1) substituted by Finance Act 2021 section 112 and brought into force from 01.07.2017 by Notification 16/2021-Central Tax dated 01.06.2021: interest on tax paid late through FORM GSTR-3B is on the portion paid by debiting the electronic cash ledger; computed for the days of delay on a 365-day year as on the common portal',
    attestations: []
  },
  {
    id: 'gst.interest.rate.itc-wrongly-availed',
    value: { percentPerAnnum: 24, daysInYear: 365, from: 'date_of_utilisation', to: 'date_of_reversal' },
    basis: 'interest_on_input_tax_credit_wrongly_availed_and_utilised',
    effectiveFrom: '2017-07-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Section 50(3) with rule 88B',
    source: 'CGST Act s.50(3) (24 per cent a year, fixed by Notification 13/2017-Central Tax, for undue or excess claim of input tax credit and excess reduction of output tax liability) with rule 88B CGST Rules inserted by Notification 14/2022-Central Tax dated 05.07.2022: interest runs from the date of utilisation to the date of reversal, and only where the credit was both wrongly availed and utilised; credit reversed under rule 37 carries interest at the 18 per cent rate of s.50(1) from the date of availing',
    attestations: []
  },
  {
    id: 'gst.late-fee.gstr3b',
    value: { perDayPaise: { normal: 0, nil: 0 }, capPaise: [{ turnoverUpToPaise: null, normal: 0, nil: 0 }] },
    basis: 'late_fee_per_day_and_cap_by_preceding_year_turnover',
    effectiveFrom: '2017-07-01',
    effectiveTo: '2017-09-30',
    act: 'CGST',
    section: 'Section 47(1) and section 128',
    source: 'Notification 28/2017-Central Tax dated 01.09.2017 (July 2017) and Notification 50/2017-Central Tax dated 24.10.2017 (August and September 2017) waiving the late fee under section 47 for FORM GSTR-3B of those months',
    attestations: []
  },
  {
    id: 'gst.late-fee.gstr3b',
    value: { perDayPaise: { normal: 5000, nil: 2000 }, capPaise: [{ turnoverUpToPaise: null, normal: 1000000, nil: 1000000 }] },
    basis: 'late_fee_per_day_and_cap_by_preceding_year_turnover',
    effectiveFrom: '2017-10-01',
    effectiveTo: '2021-05-31',
    act: 'CGST',
    section: 'Section 47(1) and section 128',
    source: 'Notification 64/2017-Central Tax dated 15.11.2017 for FORM GSTR-3B from October 2017: late fee in excess of twenty-five rupees a day under the CGST Act waived (ten rupees where central tax payable is nil); the same under the State or Union territory Act; the cap of five thousand rupees under each Act is section 47(1)',
    attestations: []
  },
  {
    id: 'gst.late-fee.gstr3b',
    value: { perDayPaise: { normal: 5000, nil: 2000 }, capPaise: [{ turnoverUpToPaise: 150 * LAKH, normal: 200000, nil: 50000 }, { turnoverUpToPaise: 5 * CRORE, normal: 500000, nil: 50000 }, { turnoverUpToPaise: null, normal: 1000000, nil: 50000 }] },
    basis: 'late_fee_per_day_and_cap_by_preceding_year_turnover',
    effectiveFrom: '2021-06-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Section 47(1) and section 128',
    source: 'Notification 19/2021-Central Tax dated 01.06.2021 for FORM GSTR-3B of June 2021 onwards: late fee under the CGST Act capped at two hundred and fifty rupees where central tax payable is nil, one thousand rupees where the aggregate turnover of the preceding financial year is up to one and a half crore rupees, two thousand five hundred rupees where it is above that and up to five crore rupees, and five thousand rupees otherwise (section 47(1)); the same again under the State or Union territory Act; twenty-five rupees a day under each Act (ten where nil) from Notification 64/2017-Central Tax',
    attestations: []
  },
  {
    id: 'gst.late-fee.gstr1',
    value: { perDayPaise: { normal: 5000, nil: 2000 }, capPaise: [{ turnoverUpToPaise: null, normal: 1000000, nil: 1000000 }] },
    basis: 'late_fee_per_day_and_cap_by_preceding_year_turnover',
    effectiveFrom: '2017-07-01',
    effectiveTo: '2021-05-31',
    act: 'CGST',
    section: 'Section 47(1) and section 128',
    source: 'Notification 4/2018-Central Tax dated 23.01.2018: late fee for FORM GSTR-1 in excess of twenty-five rupees a day under the CGST Act waived (ten rupees where there are no outward supplies); the same under the State or Union territory Act; the cap of five thousand rupees under each Act is section 47(1)',
    attestations: []
  },
  {
    id: 'gst.late-fee.gstr1',
    value: { perDayPaise: { normal: 5000, nil: 2000 }, capPaise: [{ turnoverUpToPaise: 150 * LAKH, normal: 200000, nil: 50000 }, { turnoverUpToPaise: 5 * CRORE, normal: 500000, nil: 50000 }, { turnoverUpToPaise: null, normal: 1000000, nil: 50000 }] },
    basis: 'late_fee_per_day_and_cap_by_preceding_year_turnover',
    effectiveFrom: '2021-06-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Section 47(1) and section 128',
    source: 'Notification 20/2021-Central Tax dated 01.06.2021 for FORM GSTR-1 of June 2021 onwards: the same caps as Notification 19/2021-Central Tax (two hundred and fifty rupees where there are no outward supplies, one thousand up to one and a half crore turnover, two thousand five hundred up to five crore, five thousand otherwise) under each Act; twenty-five rupees a day under each Act (ten where nil) from Notification 4/2018-Central Tax',
    attestations: []
  },
  {
    id: 'gst.itc.blocked',
    value: {
      'motor-vehicles-for-persons': '17(5)(a)',
      'food-beverages-catering-beauty-health': '17(5)(b)(i)',
      'club-health-fitness-membership': '17(5)(b)(ii)',
      'employee-travel-benefits': '17(5)(b)(iv)',
      'personal-consumption': '17(5)(g)',
      'gifts-free-samples-lost-stolen': '17(5)(h)'
    },
    basis: 'input_tax_credit_blocked_by_expense_category_with_clause',
    effectiveFrom: '2017-07-01',
    effectiveTo: '2019-01-31',
    act: 'CGST',
    section: 'Section 17(5)',
    source: 'CGST Act 2017, section 17(5) as originally enacted: credit not available on motor vehicles and other conveyances except for the listed uses (clause (a)); food and beverages, outdoor catering, beauty treatment, health services, cosmetic and plastic surgery (clause (b)(i)); membership of a club, health and fitness centre (clause (b)(ii)); travel benefits to employees on vacation (clause (b)(iv)); goods or services used for personal consumption (clause (g)); goods lost, stolen, destroyed, written off or disposed of by way of gift or free samples (clause (h))',
    attestations: []
  },
  {
    id: 'gst.itc.blocked',
    value: {
      'motor-vehicles-for-persons': '17(5)(a)',
      'motor-vehicle-services-insurance-repair': '17(5)(ab)',
      'food-beverages-catering-beauty-health': '17(5)(b)(i)',
      'club-health-fitness-membership': '17(5)(b)(ii)',
      'employee-travel-benefits': '17(5)(b)(iv)',
      'personal-consumption': '17(5)(g)',
      'gifts-free-samples-lost-stolen': '17(5)(h)'
    },
    basis: 'input_tax_credit_blocked_by_expense_category_with_clause',
    effectiveFrom: '2019-02-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Section 17(5)',
    source: 'CGST (Amendment) Act 2018 (31 of 2018) section 9, in force from 01.02.2019 by Notification 2/2019-Central Tax, substituting clauses (a), (aa), (ab) and (b) of section 17(5): motor vehicles for transport of persons with seating up to thirteen (clause (a)); services of general insurance, servicing, repair and maintenance of such vehicles (clause (ab)); food and beverages, outdoor catering, beauty treatment, health services, cosmetic and plastic surgery (clause (b)(i)); membership of a club, health and fitness centre (clause (b)(ii)); travel benefits to employees on vacation (clause (b)(iv)); clauses (g) and (h) unchanged; credit is allowed where the inward supply is used to make an outward supply of the same category or where an employer must provide it under a law in force',
    attestations: []
  },
  {
    id: 'gst.compensation-cess',
    value: { levied: true, hsnPrefixes: null },
    basis: 'cess_leviable_on_hsn_prefixes_null_means_any_notified_goods',
    effectiveFrom: '2017-07-01',
    effectiveTo: '2025-09-21',
    act: 'CGST',
    section: 'Goods and Services Tax (Compensation to States) Act 2017, section 8',
    source: '1/2017-Compensation Cess (Rate) dated 28.06.2017 as amended: cess on the goods in its Schedule (pan masala, tobacco and tobacco products, aerated waters, coal, motor vehicles and others); MyCA lets any goods line carry cess in this period',
    attestations: []
  },
  {
    id: 'gst.compensation-cess',
    value: { levied: true, hsnPrefixes: ['24', '21069020'] },
    basis: 'cess_leviable_on_hsn_prefixes_null_means_any_notified_goods',
    effectiveFrom: '2025-09-22',
    effectiveTo: '2026-01-31',
    act: 'CGST',
    section: 'Goods and Services Tax (Compensation to States) Act 2017, section 8',
    source: '2/2025-Compensation Cess (Rate) dated 17.09.2025 w.e.f. 22.09.2025 (with 9/2025-Central Tax (Rate) of the same date): cess ends on all goods except pan masala (2106 90 20) and tobacco and tobacco products (chapter 24), which keep it while they stay at 28 per cent in Schedule VII',
    attestations: []
  },
  {
    id: 'gst.compensation-cess',
    value: { levied: false, hsnPrefixes: [] },
    basis: 'cess_leviable_on_hsn_prefixes_null_means_any_notified_goods',
    effectiveFrom: '2026-02-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Goods and Services Tax (Compensation to States) Act 2017, section 8',
    source: '19/2025-Central Tax (Rate) and 19/2025-Integrated Tax (Rate) dated 31.12.2025 w.e.f. 01.02.2026 omit Schedule VII and move pan masala and tobacco goods to 40 per cent; compensation cess on them ends on the same date, so no goods carry it',
    attestations: []
  },
  {
    id: 'gst.ewaybill.threshold',
    value: { consignmentValuePaiseMoreThan: 50000 * RUPEE },
    basis: 'consignment_value_paise_more_than',
    effectiveFrom: '2018-04-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Rule 138(1), CGST Rules 2017',
    source: 'Notification 12/2018-Central Tax dated 07.03.2018 substituting rule 138, brought into force for inter-State movement from 01.04.2018 by Notification 15/2018-Central Tax: every registered person who causes movement of goods of consignment value exceeding fifty thousand rupees furnishes Part A of FORM GST EWB-01; intra-State movement followed from April to June 2018 by State notifications, several of which set a higher limit for movement within the State (not encoded; MyCA applies the central limit and says so)',
    attestations: []
  },
  {
    id: 'gst.invoice.unregistered-buyer-details',
    value: { taxableValuePaiseAtLeast: 50000 * RUPEE, details: ['name', 'address', 'state-and-code'] },
    basis: 'taxable_value_paise_at_or_above_for_unregistered_recipient',
    effectiveFrom: '2017-07-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Rule 46(e), CGST Rules 2017',
    source: 'CBIC tax information portal, CGST Rules 2017, rule 46 clause (e): the tax invoice carries the name and address of the recipient and the address of delivery, along with the name of the State and its code, if such recipient is un-registered and where the value of the taxable supply is fifty thousand rupees or more; clause (f) makes the same details optional below that value when the recipient asks (https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule46_v1.00.html); read on 2026-11-15',
    attestations: []
  },
  {
    id: 'gst.hsn.digits',
    value: { tiers: [{ aatoPaiseUpTo: 5 * CRORE, digits: 4 }, { aatoPaiseUpTo: null, digits: 6 }], unregisteredRecipientMayOmitUpToAatoPaise: 5 * CRORE },
    basis: 'aggregate_turnover_paise_in_the_preceding_financial_year',
    effectiveFrom: '2021-04-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Rule 46 first proviso, CGST Rules 2017',
    source: 'Notification No. 78/2020-Central Tax dated 15.10.2020, w.e.f. 01.04.2021, amending Notification No. 12/2017-Central Tax (G.S.R. 660(E)): aggregate turnover in the preceding financial year up to rupees five crores, 4 digits of HSN; more than rupees five crores, 6 digits; proviso: a registered person with aggregate turnover up to five crores in the previous financial year may not mention the HSN digits in a tax invoice for supplies made to unregistered persons (gstcouncil.gov.in, notfctn-78-central-tax-english-2020.pdf)',
    attestations: []
  },
  {
    id: 'gst.einvoice.applicability',
    value: { aatoPaiseMoreThan: 5 * CRORE, anyPrecedingYearFrom: '2017-18', documents: ['INV', 'CRN', 'DBN'], recipients: 'registered persons, exports and SEZ supplies' },
    basis: 'aggregate_turnover_paise_in_any_preceding_financial_year_from_2017_18',
    effectiveFrom: '2023-08-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Rule 48(4), CGST Rules 2017',
    source: 'Notification 10/2023-Central Tax dated 10.05.2023 w.e.f. 01.08.2023: e-invoicing applies to a registered person, other than the exempted classes, whose aggregate turnover in any preceding financial year from 2017-18 exceeded five crore rupees; invoices, credit notes and debit notes to registered persons, and exports, need an IRN; supplies to unregistered persons do not',
    attestations: []
  },
  {
    id: 'gst.einvoice.reporting-window',
    value: { aatoPaiseAtLeast: 100 * CRORE, days: 30, documentDateIsDayOne: true, documents: ['INV', 'CRN', 'DBN'] },
    basis: 'reporting_date_on_the_irp_for_a_taxpayer_with_annual_aggregate_turnover_paise_at_least',
    effectiveFrom: '2023-11-01',
    effectiveTo: '2025-03-31',
    act: 'CGST',
    section: 'Rule 48(4), CGST Rules 2017; IRP validation',
    source: 'NIC/GSTN advisory "NEW Time limit for Reporting of Invoices on the IRP Portal" (September 2023): taxpayers with AATO greater than or equal to 100 crores cannot report invoices older than 30 days from the date of invoice; applies to all document types for which an IRN is generated (invoices, credit notes, debit notes); in effect from 1 November 2023',
    attestations: []
  },
  {
    id: 'gst.einvoice.reporting-window',
    value: { aatoPaiseAtLeast: 10 * CRORE, days: 30, documentDateIsDayOne: true, documents: ['INV', 'CRN', 'DBN'] },
    basis: 'reporting_date_on_the_irp_for_a_taxpayer_with_annual_aggregate_turnover_paise_at_least',
    effectiveFrom: '2025-04-01',
    effectiveTo: null,
    act: 'CGST',
    section: 'Rule 48(4), CGST Rules 2017; IRP validation',
    source: 'GSTN advisory dated 05.11.2024 "Time limit for reporting e-Invoice on the IRP portal: lowering of threshold to AATO 10 crores and above" (reproduced by the Maharashtra GST department as GSTN advisory 293): from 1 April 2025 taxpayers with AATO of 10 crores and above cannot report documents older than 30 days; all document types for which an IRN is generated (invoices, credit notes, debit notes); example: an invoice dated 1 April 2025 cannot be reported after 30 April 2025',
    attestations: []
  },
  {
    id: 'gst.credit-note.declaration-deadline',
    value: { month: 11, day: 30, after: 'end_of_financial_year_of_the_supply', orAnnualReturnIfEarlier: true },
    basis: 'date_of_the_credit_note',
    effectiveFrom: '2022-10-01',
    effectiveTo: null,
    act: 'CGST',
    section: '34(2)',
    source: 'CGST Act 2017 s.34(2) as amended by the Finance Act, 2022 ("November" for "September") w.e.f. 01.10.2022 by Notification No. 18/2022-Central Tax dated 28.09.2022: the credit note is declared in the return for the month of issue but not later than the thirtieth day of November following the end of the financial year in which such supply was made, or the date of furnishing of the relevant annual return, whichever is earlier (CBIC tax information portal, CGST Act chapter VII section 34, footnote 3); s.34(3) and (4) set no such time limit for debit notes',
    attestations: []
  },
  {
    id: 'gst.itc.time-limit',
    value: { month: 11, day: 30, after: 'end_of_financial_year_of_the_invoice', orAnnualReturnIfEarlier: true },
    basis: 'date_of_the_invoice_or_debit_note',
    effectiveFrom: '2022-10-01',
    effectiveTo: null,
    act: 'CGST',
    section: '16(4)',
    source: 'CGST Act 2017 s.16(4) as amended by the Finance Act, 2022 ("November" for "September") w.e.f. 01.10.2022 by Notification No. 18/2022-Central Tax dated 28.09.2022: input tax credit on an invoice or debit note cannot be taken after the thirtieth day of November following the end of the financial year to which the invoice or debit note pertains, or the date of furnishing the relevant annual return, whichever is earlier; s.16(5) and (6) carry separate extensions for particular years and are not modelled',
    attestations: []
  },
  {
    id: 'gst.gstr1.amendment-deadline',
    value: { month: 11, day: 30, after: 'end_of_financial_year_of_the_details', orAnnualReturnIfEarlier: true },
    basis: 'date_of_the_amendment',
    effectiveFrom: '2022-10-01',
    effectiveTo: null,
    act: 'CGST',
    section: '37(3) proviso',
    source: 'CGST Act 2017 s.37(3) proviso as amended by s.103 of the Finance Act, 2022 w.e.f. 01.10.2022 by Notification No. 18/2022-Central Tax dated 28.09.2022: no rectification of error or omission in the details furnished under s.37(1) after the thirtieth day of November following the end of the financial year to which such details pertain, or furnishing of the relevant annual return, whichever is earlier (CBIC tax information portal, CGST Act chapter IX section 37, footnote 6)',
    attestations: []
  }
];
