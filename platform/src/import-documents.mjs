import { documentsOf, isSha256 } from './document-store.mjs';

export const IMPORT_CONTENT_ARG = Object.freeze({
  import_tally: 'csv',
  import_tally_xml: 'xml',
  import_zoho: 'csv',
  import_us_invoices: 'csv',
  import_pos_sales: 'csv',
  import_settlement: 'csv',
  import_marketplace_orders: 'csv',
  import_tcs_statement: 'csv',
  import_26as_credits: 'csv',
  import_sku_costs: 'csv',
  import_parties: 'csv',
  import_items: 'csv',
  import_bank: 'content',
  import_gstr2b: 'csv',
  import_payroll_summary: 'csv',
});

export function isImport(name) {
  return Object.hasOwn(IMPORT_CONTENT_ARG, String(name));
}

// A waiting import is held by the hash of its file, never by the file itself, so a
// preview is small enough to save with the books and the bytes stay in the document store.
export function referenceImportContent(state, name, args = {}) {
  if (!isImport(name)) return args;
  const key = IMPORT_CONTENT_ARG[name];
  if (typeof args[key] !== 'string' || !args[key]) return args;
  const { [key]: content, ...rest } = args;
  return { ...rest, documentSha256: documentsOf(state).put(content).sha256 };
}

export const HOSTED_IMPORT_ROWS = 5000;
export const HOSTED_IMPORT_XML_LINES = 60000;

function linesIn(text) {
  let count = 1;
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) count += 1;
  return count;
}

export function importTooLong(name, content) {
  if (process.env.MYCA_HOSTED !== '1' || typeof content !== 'string') return false;
  return linesIn(content) > (IMPORT_CONTENT_ARG[name] === 'xml' ? HOSTED_IMPORT_XML_LINES : HOSTED_IMPORT_ROWS);
}

export function resolveImportContent(state, name, args = {}) {
  if (!isImport(name) || args.documentSha256 == null) return { ok: true, args };
  if (!isSha256(args.documentSha256)) return { ok: false, error: 'INVALID_SHA256' };
  const read = documentsOf(state).readVerified(args.documentSha256);
  if (!read.ok) return { ok: false, error: read.error };
  if (importTooLong(name, read.content)) return { ok: false, error: 'FILE_TOO_LONG_SPLIT_BY_MONTH' };
  const { documentSha256, ...rest } = args;
  return { ok: true, args: { ...rest, [IMPORT_CONTENT_ARG[name]]: read.content } };
}
