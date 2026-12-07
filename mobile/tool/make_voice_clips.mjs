import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const LINES = join(ROOT, 'build', 'voice_lines.json');
const OUT = join(ROOT, 'assets', 'voice');
const CODES = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN', kn: 'kn-IN', ml: 'ml-IN', gu: 'gu-IN', mr: 'mr-IN' };
const SCRIPTS = { hi: /[ऀ-ॿ]/, mr: /[ऀ-ॿ]/, te: /[ఀ-౿]/, ta: /[஀-௿]/, kn: /[ಀ-೿]/, ml: /[ഀ-ൿ]/, gu: /[઀-૿]/ };
const key = process.env.SARVAM_API_KEY;
if (!key) throw new Error('SARVAM_API_KEY is not set');

export function lineKey(lang, text) {
  let h = 0xcbf29ce484222325n;
  for (const unit of `${lang}\n${text}`) {
    for (let i = 0; i < unit.length; i++) {
      h ^= BigInt(unit.charCodeAt(i));
      h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
    }
  }
  return h.toString(16).padStart(16, '0');
}

function checkedAudio(bytes) {
  const mp3 = bytes.length > 4 && ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0));
  if (!mp3 || bytes.length > 2_000_000) throw new Error('Sarvam did not return a usable mp3');
  return bytes;
}

async function synth(lang, text) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'api-subscription-key': key },
      body: JSON.stringify({ text, language_code: CODES[lang], model: 'bulbul:v3', speaker: 'simran', pace: 0.95, speech_sample_rate: 24000, output_audio_codec: 'mp3' }),
    });
    if (res.ok) {
      const body = await res.json();
      return checkedAudio(Buffer.from(body.audios.join(''), 'base64'));
    }
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw new Error(`Sarvam refused ${lang}: ${text.slice(0, 30)}`);
}

const lines = JSON.parse(readFileSync(LINES, 'utf8'));
const manifest = {};
mkdirSync(OUT, { recursive: true });
for (const [lang, texts] of Object.entries(lines)) {
  const dir = join(OUT, lang);
  mkdirSync(dir, { recursive: true });
  manifest[lang] = {};
  for (const text of texts) {
    if (SCRIPTS[lang] && !SCRIPTS[lang].test(text)) continue;
    const id = lineKey(lang, text);
    const file = join(dir, `${id}.m4a`);
    const tmp = join(dir, `${id}.mp3`);
    if (!existsSync(file)) {
      writeFileSync(tmp, await synth(lang, text));
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-ac', '1', '-ar', '24000', '-c:a', 'aac', '-b:a', '32k', file]);
      rmSync(tmp);
    }
    const ms = Math.round(Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]).toString()) * 1000);
    manifest[lang][id] = ms;
  }
  console.log(lang, Object.keys(manifest[lang]).length);
}
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest));
