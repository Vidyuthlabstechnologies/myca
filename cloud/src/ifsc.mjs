// IFSC to bank, branch and address. Open directory data (RBI-sourced, served by Razorpay's free
// public IFSC API, no key). The only thing sent out is the 11-character IFSC, which is public.
// When the directory cannot be reached the 4-letter bank code still names the bank offline.

export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

// Bank codes (first four letters of an IFSC) for the banks most businesses use. Names as the RBI lists them.
export const BANK_CODES = Object.freeze({
  SBIN: 'State Bank of India', HDFC: 'HDFC Bank', ICIC: 'ICICI Bank', UTIB: 'Axis Bank', KKBK: 'Kotak Mahindra Bank',
  PUNB: 'Punjab National Bank', BARB: 'Bank of Baroda', CNRB: 'Canara Bank', UBIN: 'Union Bank of India', BKID: 'Bank of India',
  IDIB: 'Indian Bank', IOBA: 'Indian Overseas Bank', CBIN: 'Central Bank of India', UCBA: 'UCO Bank', MAHB: 'Bank of Maharashtra',
  PSIB: 'Punjab & Sind Bank', YESB: 'Yes Bank', INDB: 'IndusInd Bank', IDFB: 'IDFC First Bank', FDRL: 'Federal Bank',
  KARB: 'Karnataka Bank', KVBL: 'Karur Vysya Bank', SIBL: 'South Indian Bank', RATN: 'RBL Bank', CIUB: 'City Union Bank',
  TMBL: 'Tamilnad Mercantile Bank', DLXB: 'Dhanlaxmi Bank', JAKA: 'Jammu & Kashmir Bank', CSBK: 'CSB Bank', BDBL: 'Bandhan Bank',
  AUBL: 'AU Small Finance Bank', ESFB: 'Equitas Small Finance Bank', USFB: 'Ujjivan Small Finance Bank', PYTM: 'Paytm Payments Bank',
  AIRP: 'Airtel Payments Bank', IPOS: 'India Post Payments Bank', HSBC: 'HSBC', SCBL: 'Standard Chartered Bank', CITI: 'Citibank',
  DBSS: 'DBS Bank India', DCBL: 'DCB Bank',
});

const CACHE_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE = 2000;
const TIMEOUT_MS = 4000;

export function createIfsc({ fetchFn = null, now = () => Date.now(), env = process.env } = {}) {
  const cache = new Map();
  const base = String(env.MYCA_IFSC_URL || 'https://ifsc.razorpay.com').replace(/\/+$/, '');

  function fromCode(ifsc) {
    const bank = BANK_CODES[ifsc.slice(0, 4)];
    return bank ? { ok: true, ifsc, bank, branch: '', address: '', city: '', state: '', micr: '', upi: null, source: 'bank-code', complete: false } : null;
  }

  async function lookup(code) {
    const ifsc = String(code || '').replace(/\s+/g, '').toUpperCase();
    if (!IFSC_PATTERN.test(ifsc)) return { ok: false, error: 'INVALID_IFSC' };
    const hit = cache.get(ifsc);
    if (hit && hit.until > now()) return hit.value;
    const doFetch = fetchFn || globalThis.fetch;
    let value;
    try {
      const res = await doFetch(`${base}/${encodeURIComponent(ifsc)}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 404) {
        value = { ok: false, error: 'IFSC_NOT_FOUND', ifsc };
      } else if (res.ok) {
        const row = await res.json();
        value = row && row.BANK
          ? { ok: true, ifsc, bank: String(row.BANK), branch: String(row.BRANCH || ''), address: String(row.ADDRESS || ''), city: String(row.CITY || ''), state: String(row.STATE || ''), micr: String(row.MICR || ''), upi: row.UPI === true, source: 'directory', complete: true }
          : null;
      }
    } catch {
      value = null;
    }
    if (value === undefined || value === null) {
      // Directory unreachable or odd answer: do not cache, fall back to the bank code alone.
      return fromCode(ifsc) || { ok: false, error: 'IFSC_LOOKUP_UNAVAILABLE', ifsc };
    }
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    cache.set(ifsc, { value, until: now() + CACHE_MS });
    return value;
  }

  return { lookup };
}
