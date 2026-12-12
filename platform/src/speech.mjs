import { GUIDE_LANGUAGES } from './guide.mjs';

const CODES = Object.freeze({ en: 'en-IN', hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN', kn: 'kn-IN', ml: 'ml-IN', gu: 'gu-IN', mr: 'mr-IN' });
const ENDPOINT = 'https://api.sarvam.ai/text-to-speech';
const MAX_CHARS = 400;

export function speechConfigured(env = process.env) {
  return Boolean(env.SARVAM_API_KEY);
}

export function cleanSpeechRequest(body = {}) {
  const lang = Object.hasOwn(GUIDE_LANGUAGES, String(body.lang || '').toLowerCase()) ? String(body.lang).toLowerCase() : 'en';
  const text = String(body.text || '').replace(/[\u0000-\u001f]+/g, ' ').trim();
  return { lang, text };
}

export function wavSeconds(buffer) {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF') return null;
  const byteRate = buffer.readUInt32LE(28);
  const data = buffer.indexOf('data');
  if (!byteRate || data < 0) return null;
  const size = Math.min(buffer.readUInt32LE(data + 4), buffer.length - data - 8);
  return size / byteRate;
}

export async function speechReply(body, { env = process.env, fetchImpl = fetch } = {}) {
  const { lang, text } = cleanSpeechRequest(body);
  if (!text || text.length > MAX_CHARS) return { ok: false, error: 'SPEECH_BAD_TEXT' };
  if (!speechConfigured(env)) return { ok: false, error: 'SPEECH_NOT_CONFIGURED' };
  let response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'api-subscription-key': env.SARVAM_API_KEY },
      body: JSON.stringify({ text, language_code: CODES[lang], model: 'bulbul:v3', speaker: 'simran', pace: 0.95, speech_sample_rate: 22050, output_audio_codec: 'wav' }),
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    return { ok: false, error: 'SPEECH_UNAVAILABLE' };
  }
  if (!response.ok) return { ok: false, error: 'SPEECH_UNAVAILABLE' };
  const out = await response.json().catch(() => null);
  const audio = Array.isArray(out?.audios) ? out.audios.filter((a) => typeof a === 'string').join('') : '';
  if (!audio) return { ok: false, error: 'SPEECH_UNAVAILABLE' };
  const seconds = wavSeconds(Buffer.from(audio, 'base64'));
  return { ok: true, audio, format: 'wav', durationMs: seconds ? Math.round(seconds * 1000) : null };
}
