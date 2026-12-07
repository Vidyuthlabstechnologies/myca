import test from 'node:test';
import assert from 'node:assert/strict';
import { rememberTurn, recallTurns, memoryBrief, compactArchive, forgetChats, ARCHIVE_MAX } from '../src/chat-memory.mjs';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 7);

test('a chat from over a year ago is recalled when the owner asks about it', () => {
  const state = {};
  rememberTurn(state, 'Sharma Traders agreed to pay in 45 days', 'Noted, 45 day terms for Sharma Traders.', NOW - 400 * DAY);
  for (let i = 0; i < 10; i += 1) rememberTurn(state, `who owes me today ${i}`, 'Nobody', NOW - i * 60000);
  const got = recallTurns(state, 'what were the payment terms for Sharma Traders', NOW);
  assert.equal(got.length, 1);
  assert.match(got[0].u, /Sharma/);
  assert.match(memoryBrief(state, 'terms of Sharma Traders', NOW), /Earlier conversations/);
});

test('nothing is recalled when no word matches, and the newest turns are not repeated', () => {
  const state = {};
  rememberTurn(state, 'paid rent', 'ok', NOW);
  assert.deepEqual(recallTurns(state, 'rent', NOW), []);
  assert.deepEqual(recallTurns(state, 'zzzz', NOW), []);
});

test('chats older than two years are dropped, old ones shrink, count is capped', () => {
  const state = { chatArchive: [
    { at: NOW - 800 * DAY, u: 'ancient', a: 'gone' },
    { at: NOW - 200 * DAY, u: 'x'.repeat(200), a: 'y'.repeat(200) },
  ] };
  compactArchive(state, NOW);
  assert.equal(state.chatArchive.length, 1);
  assert.equal(state.chatArchive[0].u.length, 100);
  state.chatArchive = Array.from({ length: ARCHIVE_MAX + 50 }, (_, i) => ({ at: NOW - i, u: 'a', a: 'b' }));
  compactArchive(state, NOW);
  assert.equal(state.chatArchive.length, ARCHIVE_MAX);
});

test('the brief knows the business and forgetChats erases both memories', () => {
  const state = { company: { name: 'Asha Bakery', businessType: 'bakery' }, parties: [{}, {}], invoices: [{}] };
  assert.match(memoryBrief(state, 'hello', NOW), /Asha Bakery.*bakery.*2 customers and suppliers, 1 invoices/);
  rememberTurn(state, 'a b c', 'd', NOW);
  forgetChats(state);
  assert.deepEqual([state.chatRecent, state.chatArchive], [[], []]);
});
