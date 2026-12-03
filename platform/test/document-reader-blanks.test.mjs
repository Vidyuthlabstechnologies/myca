import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proposalFromExtraction } from '../src/document-reader.mjs';

test('a figure the reader left empty is missing, never zero', () => {
  const proposal = proposalFromExtraction({
    supplierName: 'Gupta Traders',
    date: '2026-11-10',
    confidence: 0.9,
    total: null,
    lines: [
      { description: 'Sugar', qty: null, rate: 100, gstRate: null },
      { description: 'Rice', qty: 2, rate: 50, gstRate: '' },
      { description: 'Salt', qty: 1, rate: 20, gstRate: 0 },
      { description: 'Smudged', qty: 1, rate: null, gstRate: 5 },
      { description: 'Blank', qty: 1, rate: ' ', gstRate: 5 },
    ],
  }, 'IN');
  assert.deepEqual(proposal.args.lines.map((line) => [line.description, line.qty, line.rate, line.gstRate]), [
    ['Sugar', 1, 100, undefined],
    ['Rice', 2, 50, undefined],
    ['Salt', 1, 20, 0],
  ]);
  assert.equal(proposal.readTotal, null);
  assert.ok(proposal.warnings.includes('2 lines have no GST rate on the page; set the rate before posting.'));
  assert.ok(proposal.warnings.includes('2 lines had no readable price and were left out; add them by hand.'));
});
