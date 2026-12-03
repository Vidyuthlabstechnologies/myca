import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS } from '../src/router.mjs';
import { modelTools } from '../src/assistant-contract.mjs';
import { shortlistTools } from '../src/tool-shortlist.mjs';
import { chooseTool, setModelTransport } from '../src/model-adapter.mjs';
import { runWithModelBudget, requireModelScope, withModelBudget, checkModelBudget, recordModelUsage, reserveModelBudget, tokensOf, modelUsageToday, estimateRequestTokens, setBudgetClock, resetModelBudgetForTests } from '../src/model-budget.mjs';

const offered = modelTools(TOOLS, (name) => TOOLS.find((t) => t.name === name)?.risk === 'writes_books' || false);

test('a message shortlists about 40 tools, far fewer than the full list', () => {
  const list = shortlistTools('who has not paid me this month', offered);
  assert.ok(offered.length > 100, `full list has ${offered.length}`);
  assert.ok(list.length <= 40 && list.length > 0, `shortlist has ${list.length}`);
});

test('plain-language asks keep the tool the owner means inside the shortlist', () => {
  const asks = [
    ['show my gst summary for this month', /gst/],
    ['list unpaid invoices overdue', /invoice|receivable|outstanding|collection/],
    ['what is my cash forecast', /cash|forecast/],
    ['add an employee called Ravi salary 30000', /employee|payroll/],
    ['bank statement reconciliation', /bank|statement|reconcil/],
  ];
  for (const [message, want] of asks) {
    const names = shortlistTools(message, offered).map((t) => t.name);
    assert.ok(names.some((n) => want.test(n)), `${message} -> ${names.slice(0, 8).join(', ')}`);
  }
});

test('words that match nothing still reach the model, with a small core of general tools', async () => {
  let seen = null;
  setModelTransport(async (body) => { seen = body; return { ok: true, response: { content: [{ type: 'tool_use', name: 'business_summary', input: {} }] } }; });
  try {
    const out = await chooseTool({ message: 'how is the money situation looking these days', tools: offered });
    assert.equal(out.ok, true);
    assert.ok(seen.tools.length > 1 && seen.tools.length <= 41, `${seen.tools.length} tools sent`);
    assert.ok(seen.tools.some((tool) => tool.name === 'business_summary'));
  } finally { setModelTransport(null); }
});

test('the model is offered only the shortlist plus the no-match tool', async () => {
  let seen = null;
  setModelTransport(async (body) => { seen = body; return { ok: true, response: { content: [{ type: 'tool_use', name: 'no_matching_action', input: {} }] } }; });
  try {
    await chooseTool({ message: 'show gst summary', tools: offered });
    assert.ok(seen.tools.length <= 41, `${seen.tools.length} tools sent`);
  } finally { setModelTransport(null); }
});

test('a business that spends its daily tokens is stopped until the next day, others are not', () => {
  process.env.MYCA_MODEL_DAILY_TOKENS_PER_BUSINESS = '1000';
  process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL = '0';
  resetModelBudgetForTests();
  let now = Date.parse('2026-12-03T10:00:00Z');
  setBudgetClock(() => now);
  const a = {}; const b = {};
  try {
    withModelBudget(a, () => {
      assert.equal(checkModelBudget().ok, true);
      recordModelUsage({ input_tokens: 900, output_tokens: 100 });
      const stopped = checkModelBudget();
      assert.equal(stopped.ok, false);
      assert.equal(stopped.error, 'MODEL_BUDGET_EXCEEDED');
    });
    withModelBudget(b, () => assert.equal(checkModelBudget().ok, true));
    now = Date.parse('2026-12-04T00:05:00Z');
    withModelBudget(a, () => assert.equal(checkModelBudget().ok, true));
  } finally {
    setBudgetClock(null);
    delete process.env.MYCA_MODEL_DAILY_TOKENS_PER_BUSINESS;
    delete process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL;
    resetModelBudgetForTests();
  }
});

test('the whole-service cap stops everyone, and 0 switches a cap off', () => {
  process.env.MYCA_MODEL_DAILY_TOKENS_PER_BUSINESS = '0';
  process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL = '500';
  resetModelBudgetForTests();
  try {
    withModelBudget({}, () => recordModelUsage({ input_tokens: 500 }));
    withModelBudget({}, () => assert.equal(checkModelBudget().limit, 'total'));
    process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL = '0';
    withModelBudget({}, () => assert.equal(checkModelBudget().ok, true));
  } finally {
    delete process.env.MYCA_MODEL_DAILY_TOKENS_PER_BUSINESS;
    delete process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL;
    resetModelBudgetForTests();
  }
});

test('token counts add up the provider fields and ignore junk', () => {
  assert.equal(tokensOf({ input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 }), 115);
  assert.equal(tokensOf({ prompt_tokens: 7, completion_tokens: 3 }), 10);
  assert.equal(tokensOf({ input_tokens: -4, output_tokens: 'x' }), 0);
  assert.equal(tokensOf(null), 0);
});

test('two calls started together cannot both pass a cap that only fits one', () => {
  process.env.MYCA_MODEL_DAILY_TOKENS_PER_BUSINESS = '0';
  process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL = '1500';
  resetModelBudgetForTests();
  try {
    withModelBudget({}, () => {
      const first = reserveModelBudget(1000);
      const second = reserveModelBudget(1000);
      assert.equal(first.ok, true);
      assert.equal(second.ok, false);
      first.settle(200);
      assert.equal(reserveModelBudget(1000).ok, true, 'the unused part of the first hold is given back');
    });
  } finally {
    delete process.env.MYCA_MODEL_DAILY_TOKENS_PER_BUSINESS;
    delete process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL;
    resetModelBudgetForTests();
  }
});

test('a call that failed after it was sent is still charged; one known to be unbilled is refunded', async () => {
  process.env.MYCA_MODEL_DAILY_TOKENS_PER_BUSINESS = '0';
  process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL = '100000';
  resetModelBudgetForTests();
  const realFetch = globalThis.fetch;
  const saved = process.env.MYCA_MODEL_API_KEY;
  process.env.MYCA_MODEL_API_KEY = 'sk-ant-test';
  const used = () => modelUsageToday().total;
  try {
    globalThis.fetch = async () => new Response('overloaded', { status: 529 });
    await chooseTool({ message: 'show gst summary', tools: offered });
    const afterServerError = used();
    assert.ok(afterServerError > 0 && afterServerError < 100000, `charged ${afterServerError}`);
    globalThis.fetch = async () => new Response('bad request', { status: 400 });
    await chooseTool({ message: 'show gst summary', tools: offered });
    assert.equal(used(), afterServerError, 'a 4xx rejection is not billed, so it is refunded');
  } finally {
    globalThis.fetch = realFetch;
    if (saved === undefined) delete process.env.MYCA_MODEL_API_KEY; else process.env.MYCA_MODEL_API_KEY = saved;
    delete process.env.MYCA_MODEL_DAILY_TOKENS_PER_BUSINESS;
    delete process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL;
    resetModelBudgetForTests();
  }
});

test('the estimate does not undercount Indian scripts and prices images flat and an unreadable PDF at the worst case, not by their base64 characters', () => {
  const english = estimateRequestTokens({ messages: [{ role: 'user', content: 'a'.repeat(3000) }] });
  const hindi = estimateRequestTokens({ messages: [{ role: 'user', content: 'अ'.repeat(3000) }] });
  assert.ok(hindi >= 3000, `hindi ${hindi}`);
  assert.ok(hindi > english, 'the same number of Devanagari characters costs more');
  const image = estimateRequestTokens({ messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'A'.repeat(4000000) } }] }] });
  assert.ok(image >= 1600 && image < 5000, `image ${image}`);
  const pdf = estimateRequestTokens({ messages: [{ role: 'user', content: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'A'.repeat(400000) } }] }] });
  assert.ok(pdf >= 200000 && pdf < 201000, `an unreadable pdf is priced at the 100-page worst case, got ${pdf}`);
});

test('a business account starts from what the database says it already used and reports what it spent, even when the work throws', async () => {
  process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL = '0';
  resetModelBudgetForTests();
  let reported = -1;
  try {
    await assert.rejects(() => runWithModelBudget({ id: 'b1', allowance: 5000, used: 4000 }, async () => {
      const first = reserveModelBudget(900);
      assert.equal(first.ok, true);
      first.settle(700);
      assert.equal(reserveModelBudget(900).ok, false, '4000 + 700 + 900 is over 5000');
      throw new Error('boom');
    }, (spent) => { reported = spent; }));
    assert.equal(reported, 700);
  } finally {
    delete process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL;
    resetModelBudgetForTests();
  }
});

test('an allowance of 0 means no model calls, unlike the in-process cap where 0 means off', async () => {
  process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL = '0';
  resetModelBudgetForTests();
  try {
    await runWithModelBudget({ id: 'b2', allowance: 0 }, async () => {
      assert.equal(reserveModelBudget(1).ok, false);
      assert.equal(checkModelBudget().ok, false);
    });
  } finally {
    delete process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL;
    resetModelBudgetForTests();
  }
});

test('the router wrapper keeps the business account instead of replacing it with the session', async () => {
  resetModelBudgetForTests();
  let reported = 0;
  await runWithModelBudget({ id: 'b3', allowance: 100000 }, async () => {
    await withModelBudget({}, async () => {
      const slot = reserveModelBudget(500);
      slot.settle(500);
    });
  }, (spent) => { reported = spent; });
  assert.equal(reported, 500);
});

test('with a scope required, a model call that belongs to no business is refused', async () => {
  resetModelBudgetForTests();
  requireModelScope(true);
  try {
    assert.equal(reserveModelBudget(10).ok, false);
    assert.equal(reserveModelBudget(10).limit, 'unscoped');
    await runWithModelBudget({ id: 'b4', allowance: 1000 }, async () => assert.equal(reserveModelBudget(10).ok, true));
  } finally {
    requireModelScope(false);
    resetModelBudgetForTests();
  }
});

test('with a scope required, a session-state scope is not enough: only a business account counts', async () => {
  resetModelBudgetForTests();
  requireModelScope(true);
  try {
    withModelBudget({}, () => assert.equal(reserveModelBudget(10).limit, 'unscoped'));
    await runWithModelBudget({ id: 'b5', allowance: 1000 }, async () => assert.equal(reserveModelBudget(10).ok, true));
  } finally {
    requireModelScope(false);
    resetModelBudgetForTests();
  }
});

test('two requests for one business running together count each other, so they cannot both start from the same database count', async () => {
  process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL = '0';
  resetModelBudgetForTests();
  try {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let firstSpent = 0;
    const first = runWithModelBudget({ id: 'same-biz', allowance: 1000, used: 0 }, async () => {
      const slot = reserveModelBudget(600);
      assert.equal(slot.ok, true);
      slot.settle(600);
      await gate;
    }, (spent) => { firstSpent = spent; });
    await new Promise((resolve) => setImmediate(resolve));
    let secondOk = null;
    await runWithModelBudget({ id: 'same-biz', allowance: 1000, used: 0 }, async () => { secondOk = reserveModelBudget(600).ok; });
    assert.equal(secondOk, false, '600 spent by the other request + 600 is over 1000');
    let otherBusiness = null;
    await runWithModelBudget({ id: 'other-biz', allowance: 1000, used: 0 }, async () => { otherBusiness = reserveModelBudget(600).ok; });
    assert.equal(otherBusiness, true);
    release();
    await first;
    assert.equal(firstSpent, 600);
    let after = null;
    await runWithModelBudget({ id: 'same-biz', allowance: 1000, used: 600 }, async () => { after = reserveModelBudget(300).ok; });
    assert.equal(after, true, 'once the first request has finished its spend is in the database count, not counted twice');
  } finally {
    delete process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL;
    resetModelBudgetForTests();
  }
});

test('a request that finishes while another is still reading the database stays counted for it', async () => {
  process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL = '0';
  resetModelBudgetForTests();
  try {
    let releaseLoad;
    const slowLoad = new Promise((resolve) => { releaseLoad = resolve; });
    // B registers first and is still "reading" (used=0) when A runs to the end and writes back.
    const b = runWithModelBudget({ id: 'race-biz', load: async () => { await slowLoad; return { allowance: 1000, used: 0 }; } }, async () => reserveModelBudget(500).ok);
    await new Promise((resolve) => setImmediate(resolve));
    await runWithModelBudget({ id: 'race-biz', allowance: 1000, used: 0 }, async () => { reserveModelBudget(700).settle(700); });
    releaseLoad();
    assert.equal(await b, false, 'A spent 700 and finished; B read used=0, but 700 + 500 is over 1000');
  } finally {
    delete process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL;
    resetModelBudgetForTests();
  }
});

test('A and B start together, A spends and finishes, then B tries to reserve', async () => {
  process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL = '0';
  resetModelBudgetForTests();
  try {
    let releaseB;
    const gate = new Promise((resolve) => { releaseB = resolve; });
    const b = runWithModelBudget({ id: 'ab-biz', allowance: 1000, used: 0 }, async () => { await gate; return reserveModelBudget(500).ok; });
    await new Promise((resolve) => setImmediate(resolve));
    await runWithModelBudget({ id: 'ab-biz', allowance: 1000, used: 0 }, async () => { reserveModelBudget(700).settle(700); });
    releaseB();
    assert.equal(await b, false);
  } finally {
    delete process.env.MYCA_MODEL_DAILY_TOKENS_TOTAL;
    resetModelBudgetForTests();
  }
});
