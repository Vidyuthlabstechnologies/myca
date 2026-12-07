import test from 'node:test';
import assert from 'node:assert/strict';
import { guideReply, cleanGuideRequest, guideAccepts, GUIDE_LANGUAGES } from '../src/guide.mjs';
import { setModelTransport, modelConfigured, guideWithModel } from '../src/model-adapter.mjs';

const model = { configured: modelConfigured, call: guideWithModel };

function answering(say, seen = []) {
  setModelTransport(async (body) => {
    seen.push(body);
    return { ok: true, response: { stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'tool_use', name: 'guidance', input: { say } }] } };
  });
}

test.afterEach(() => setModelTransport(null));

test('the request is cleaned: language, screen and facts are whitelisted and clamped', () => {
  const cleaned = cleanGuideRequest({ lang: 'ml', screen: 'taxes', facts: { invoices: 3, customers: -1, hasGstin: true, secret: 'x', purchases: 99999999 }, question: '  how\u0000 do I file?  ' });
  assert.deepEqual(cleaned, { language: 'ml', screen: 'taxes', facts: { invoices: 3, purchases: 10000, hasGstin: true }, question: 'how  do I file?' });
  assert.equal(cleanGuideRequest({ lang: 'fr', screen: '../x' }).language, 'en');
  assert.equal(cleanGuideRequest({ lang: 'fr', screen: '../x' }).screen, 'other');
});

test('eight languages are offered', () => {
  assert.deepEqual(Object.keys(GUIDE_LANGUAGES).sort(), ['en', 'gu', 'hi', 'kn', 'ml', 'mr', 'ta', 'te']);
});

test('an answer is kept only when it is in the language and carries no figure', () => {
  assert.equal(guideAccepts('hi', 'नई एंट्री दबाएँ।'), true);
  assert.equal(guideAccepts('hi', 'Tap New entry'), false);
  assert.equal(guideAccepts('hi', 'नई एंट्री 5 बार दबाएँ।'), false);
  assert.equal(guideAccepts('hi', 'पाँच ₹१००'), false);
  assert.equal(guideAccepts('en', 'Tap New entry.'), true);
  assert.equal(guideAccepts('en', 'Tap New entry 2 times.'), false);
  assert.equal(guideAccepts('ml', 'പുതിയ എൻട്രി തൊടൂ.'), true);
});

test('the model gets the screen and the facts, and its answer comes back', async () => {
  const seen = [];
  answering('नई एंट्री दबाएँ और अपनी पहली बिक्री दर्ज करें।', seen);
  const out = await guideReply({ lang: 'hi', screen: 'home', facts: { invoices: 0 } }, model);
  assert.equal(out.ok, true);
  assert.match(out.say, /बिक्री/);
  assert.match(seen[0].system, /Hindi/);
  assert.match(seen[0].system, /Current screen: The home screen/);
  assert.match(seen[0].messages[0].content, /"invoices":0/);
});

test('an answer in the wrong language or with a figure is refused, so the app uses its own line', async () => {
  answering('Tap New entry');
  assert.equal((await guideReply({ lang: 'te', screen: 'home' }, model)).ok, false);
  answering('కొత్త ఎంట్రీ 3 సార్లు నొక్కండి');
  assert.equal((await guideReply({ lang: 'te', screen: 'home', facts: { invoices: 1 } }, model)).error, 'GUIDE_REJECTED');
});

test('the same screen and facts are answered once and then remembered', async () => {
  const seen = [];
  answering('కొత్త ఎంట్రీ నొక్కండి.', seen);
  await guideReply({ lang: 'te', screen: 'reports', facts: { invoices: 2 } }, model);
  await guideReply({ lang: 'te', screen: 'reports', facts: { invoices: 2 } }, model);
  assert.equal(seen.length, 1);
});

test('without a model key the guide says so', async () => {
  setModelTransport(null);
  const before = process.env.MYCA_MODEL_API_KEY;
  delete process.env.MYCA_MODEL_API_KEY;
  const out = await guideReply({ lang: 'en', screen: 'home' }, model);
  if (before !== undefined) process.env.MYCA_MODEL_API_KEY = before;
  assert.equal(out.error, 'MODEL_NOT_CONFIGURED');
});
