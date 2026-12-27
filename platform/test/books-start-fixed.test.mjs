import { test } from 'node:test';
import assert from 'node:assert/strict';
import { booksStartDate } from '../src/deadline-run.mjs';

test('a fixed compliance start wins over the earliest document date', () => {
  const book = { company: { complianceFrom: '2026-12-26' }, invoices: [{ date: '2026-08-01' }] };
  assert.equal(booksStartDate(book), '2026-12-26');
});

test('without a fixed start the earliest dated document sets it', () => {
  assert.equal(booksStartDate({ company: {}, invoices: [{ date: '2026-08-01' }, { date: '2026-09-01' }] }), '2026-08-01');
  assert.equal(booksStartDate({ company: { complianceFrom: 'soon' }, invoices: [{ date: '2026-08-01' }] }), '2026-08-01');
});
