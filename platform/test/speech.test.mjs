import { test } from 'node:test';
import assert from 'node:assert/strict';
import { speechReply, cleanSpeechRequest, wavSeconds } from '../src/speech.mjs';

function wav(seconds) {
  const rate = 22050;
  const data = Buffer.alloc(rate * 2 * seconds);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'ascii');
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8, 'ascii');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36, 'ascii');
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

test('an unknown language becomes English and control characters are dropped', () => {
  assert.deepEqual(cleanSpeechRequest({ lang: 'xx', text: ' hi\u0000 there ' }), { lang: 'en', text: 'hi  there' });
});

test('wav length is read from the header', () => {
  assert.equal(Math.round(wavSeconds(wav(2)) * 10), 20);
  assert.equal(wavSeconds(Buffer.from('nope')), null);
});

test('the key never leaves the server and a good answer returns audio with its length', async () => {
  let seen;
  const out = await speechReply({ lang: 'ta', text: 'வணக்கம்' }, {
    env: { SARVAM_API_KEY: 'k' },
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return { ok: true, json: async () => ({ audios: [wav(1).toString('base64')] }) };
    },
  });
  assert.equal(out.ok, true);
  assert.equal(out.durationMs, 1000);
  assert.equal(JSON.parse(seen.init.body).language_code, 'ta-IN');
  assert.equal(seen.init.headers['api-subscription-key'], 'k');
  assert.equal(JSON.stringify(out).includes('"k"'), false);
});

test('missing key, bad text and provider failure all say not ok', async () => {
  assert.equal((await speechReply({ text: 'hi' }, { env: {} })).error, 'SPEECH_NOT_CONFIGURED');
  assert.equal((await speechReply({ text: '' }, { env: { SARVAM_API_KEY: 'k' } })).error, 'SPEECH_BAD_TEXT');
  assert.equal((await speechReply({ text: 'x'.repeat(401) }, { env: { SARVAM_API_KEY: 'k' } })).error, 'SPEECH_BAD_TEXT');
  assert.equal((await speechReply({ text: 'hi' }, { env: { SARVAM_API_KEY: 'k' }, fetchImpl: async () => ({ ok: false }) })).error, 'SPEECH_UNAVAILABLE');
  assert.equal((await speechReply({ text: 'hi' }, { env: { SARVAM_API_KEY: 'k' }, fetchImpl: async () => { throw new Error('down'); } })).error, 'SPEECH_UNAVAILABLE');
});
