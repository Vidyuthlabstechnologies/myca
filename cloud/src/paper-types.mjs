export const LINK_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

const DATA_URI = /^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]*)$/i;

const SIGNATURES = [
  { kind: 'pdf', mime: 'application/pdf', ext: 'pdf', head: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { kind: 'jpg', mime: 'image/jpeg', ext: 'jpg', head: [0xff, 0xd8, 0xff] },
  { kind: 'png', mime: 'image/png', ext: 'png', head: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
];

function startsWith(bytes, head) {
  return bytes.length >= head.length && head.every((value, index) => bytes[index] === value);
}

function plainText(bytes) {
  if (bytes.includes(0)) return false;
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return false;
  }
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13 && code !== 12) return false;
  }
  return true;
}

export function paperBytes(content) {
  const raw = typeof content === 'string' ? content : '';
  const wrapped = DATA_URI.exec(raw.trim());
  if (wrapped) return { bytes: Buffer.from(wrapped[2].replace(/\s+/g, ''), 'base64'), said: wrapped[1].toLowerCase(), wrapped: true };
  return { bytes: Buffer.from(raw, 'utf8'), said: '', wrapped: false };
}

export function sniffPaper(content) {
  const { bytes, said, wrapped } = paperBytes(content);
  if (!bytes.length) return { ok: false, error: 'EMPTY_FILE', bytes };
  const known = SIGNATURES.find((item) => startsWith(bytes, item.head));
  if (known) {
    if (wrapped && said && said !== known.mime && !(known.kind === 'jpg' && said === 'image/jpg')) return { ok: false, error: 'FILE_TYPE_MISMATCH', bytes };
    return { ok: true, kind: known.kind, mime: known.mime, ext: known.ext, bytes };
  }
  if (!wrapped && plainText(bytes)) return { ok: true, kind: 'text', mime: 'text/plain; charset=utf-8', ext: 'txt', bytes };
  if (wrapped && (said === 'text/plain' || said === 'text/csv') && plainText(bytes)) return { ok: true, kind: 'text', mime: 'text/plain; charset=utf-8', ext: 'txt', bytes };
  return { ok: false, error: 'FILE_TYPE_NOT_ALLOWED', bytes };
}

export function checkLinkUpload(content) {
  const sniffed = sniffPaper(content);
  if (sniffed.bytes.length > LINK_UPLOAD_MAX_BYTES) return { ok: false, error: 'FILE_TOO_BIG', limitBytes: LINK_UPLOAD_MAX_BYTES };
  if (!sniffed.ok) return sniffed;
  return sniffed;
}
