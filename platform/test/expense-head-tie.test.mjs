import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tagExpense } from '../src/expenses.mjs';

test('words that point to two heads say which two', () => {
  const tag = tagExpense({}, { description: 'Petrol for delivery van' });
  assert.equal(tag.source, 'default');
  assert.equal(tag.why, '"Petrol for delivery van" could be Travel and conveyance or Freight and delivery, so it is under Other expenses. Tap to change it.');
});

test('words that point to three heads name them all', () => {
  const tag = tagExpense({}, { description: 'Courier petrol stationery' });
  assert.match(tag.why, /could be Travel and conveyance, Office and stationery or Freight and delivery,/);
});

test('words that point nowhere still say so', () => {
  const tag = tagExpense({}, { description: 'Sundry' });
  assert.equal(tag.why, 'Nothing in "Sundry" told me the head, so it is under Other expenses. Tap to change it.');
});

test('a longer match still wins over a shorter one', () => {
  assert.equal(tagExpense({}, { description: 'Car insurance courier' }).source, 'keyword');
});
