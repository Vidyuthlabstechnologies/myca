import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ungroundedFigures } from '../src/tax-assistant.mjs';

const GUIDANCE = `[india-tds-business-payments/tds-194i] TDS on rent
Source: section 194-I
Tax is deducted at 10% on rent of land or building above ₹50,000 a month. Deposit it within 7 days after the month ends. The old limit was ₹2,40,000 a year. A penalty can reach ₹1,00,000. Keep records for six years.
`;

const stray = (reply, said = '') => ungroundedFigures(reply, GUIDANCE, said);

test('a single digit rate or day count the guidance does not give is flagged', () => {
  assert.deepEqual(stray('TDS on rent is 2% above ₹50,000.'), ['2']);
  assert.deepEqual(stray('Deposit it within 5 days.'), ['5']);
});

test('figures written in words or in lakh and crore are checked too', () => {
  assert.deepEqual(stray('TDS on rent is two percent.'), ['2']);
  assert.deepEqual(stray('The penalty is ₹5 lakh.'), ['500000']);
  assert.deepEqual(stray('Keep records for eight years.'), ['8']);
  assert.deepEqual(stray('The turnover limit is one crore.'), ['10000000']);
});

test('a number the guidance uses for something else does not ground a rate or a period', () => {
  assert.deepEqual(stray('TDS on rent is 7%.'), ['7']);
  assert.deepEqual(stray('You have 10 days to deposit it.'), ['10']);
});

test('what the guidance says passes however it is written', () => {
  assert.deepEqual(stray('TDS is 10 per cent on rent above Rs 50,000 a month [india-tds-business-payments/tds-194i].'), []);
  assert.deepEqual(stray('1. Deduct ten percent.\n2. Deposit within seven days.\n3. A penalty can reach ₹1 lakh; keep records for 6 years.'), []);
  assert.deepEqual(stray('The old limit was ₹2.4 lakh a year, and one of the conditions is the building.'), []);
});

test('the person\'s own amount may be repeated, but their rate or period is not taken as law', () => {
  assert.deepEqual(stray('On your ₹3,60,000 the 10% rate applies.', 'rent of ₹3,60,000, is TDS 12% within 45 days?'), []);
  assert.deepEqual(stray('Yes, TDS is 12% and you have 45 days.', 'rent of ₹3,60,000, is TDS 12% within 45 days?'), ['12', '45']);
});

test('a reference the guidance does not carry is flagged', () => {
  assert.deepEqual(stray('Rent is covered [india-tds-business-payments/tds-195].'), ['[india-tds-business-payments/tds-195]']);
});
