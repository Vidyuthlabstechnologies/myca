import { randomBytes } from 'node:crypto';
import { previewOf } from './chat-confirm.mjs';
import { resolveImportContent } from './import-documents.mjs';
import { salaryPrivate } from './employees.mjs';

export const MAX_OPEN_DRAFTS = 200;
export const MAX_CLOSED_DRAFTS = 500;
const MAX_ARGS_BYTES = 60000;
const MAX_SOURCES = 10;
const STATES = ['open', 'posted', 'dropped'];
const SALARY_TOOLS = new Set(['change_salary', 'add_employee', 'set_payroll_adjustment', 'approve_payroll', 'record_salary_payment', 'set_employee_bank', 'import_payroll_summary', 'import_payroll_tax_forms', 'end_employment']);

function visible(state, draft) {
  return !(SALARY_TOOLS.has(draft.name) && salaryPrivate(state));
}

function fail(error, extra = {}) {
  return { ok: false, error, ...extra };
}

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function who(value) {
  return value && typeof value === 'object' ? { kind: value.kind === 'agent' ? 'agent' : 'person', name: text(value.name, 80), userId: text(value.userId, 80) } : null;
}

function sourcesOf(value) {
  if (value == null) return { ok: true, sources: [] };
  if (!Array.isArray(value) || value.length > MAX_SOURCES) return fail('BAD_SOURCES', { max: MAX_SOURCES });
  const out = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return fail('BAD_SOURCES', { max: MAX_SOURCES });
    const sha256 = text(item.sha256, 64).toLowerCase();
    if (sha256 && !/^[0-9a-f]{64}$/.test(sha256)) return fail('BAD_SOURCES', { hint: 'sha256 is the 64-character file hash.' });
    out.push({ kind: text(item.kind, 20) || 'other', ...(sha256 ? { sha256 } : {}), label: text(item.label, 120) });
  }
  return { ok: true, sources: out };
}

export function draftsOf(state) {
  if (!Array.isArray(state.drafts)) state.drafts = [];
  return state.drafts;
}

export function draftView(draft) {
  return {
    id: draft.id,
    state: draft.state,
    name: draft.name,
    args: draft.args,
    summary: draft.summary,
    blockers: draft.blockers,
    preparedBy: { kind: draft.preparedBy.kind, name: draft.preparedBy.name },
    sources: draft.sources,
    note: draft.note,
    createdAt: draft.createdAt,
    postedBy: draft.postedBy ? { kind: draft.postedBy.kind, name: draft.postedBy.name } : null,
    postedAt: draft.postedAt || null,
    droppedReason: draft.droppedReason || null,
  };
}

function closedPruned(state) {
  const all = draftsOf(state);
  const closed = all.filter((draft) => draft.state !== 'open');
  if (closed.length <= MAX_CLOSED_DRAFTS) return;
  const drop = new Set(closed.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(0, closed.length - MAX_CLOSED_DRAFTS).map((draft) => draft.id));
  state.drafts = all.filter((draft) => !drop.has(draft.id));
}

export function createDraft(state, input = {}, by, nowIso = new Date().toISOString()) {
  const name = text(input.name, 80);
  if (!name) return fail('NAME_REQUIRED');
  if (SALARY_TOOLS.has(name) && salaryPrivate(state)) return fail('PAY_DRAFT_NOT_FOR_YOU', { hint: 'Pay drafts are seen and posted by the owner only. You cannot see this one afterwards and nobody could post it, so it was not saved. Ask the owner to prepare it.' });
  const args = input.args && typeof input.args === 'object' && !Array.isArray(input.args) ? input.args : {};
  const key = text(input.key, 100);
  const all = draftsOf(state);
  if (key) {
    const earlier = all.find((draft) => draft.key === key);
    if (earlier) return visible(state, earlier) ? { ok: true, draft: earlier, existing: true } : fail('DRAFT_NOT_FOUND');
  }
  if (all.filter((draft) => draft.state === 'open').length >= MAX_OPEN_DRAFTS) return fail('DRAFTS_FULL', { max: MAX_OPEN_DRAFTS, hint: 'Post or drop some drafts first.' });
  if (JSON.stringify(args).length > MAX_ARGS_BYTES) return fail('DRAFT_TOO_LARGE');
  const sources = sourcesOf(input.sources);
  if (!sources.ok) return sources;
  const resolved = resolveImportContent(state, name, args);
  const preview = resolved.ok ? previewOf(state, name, resolved.args) : { summary: '', blockers: [`I could not read that file (${resolved.error}).`] };
  const draft = {
    id: `drf_${randomBytes(8).toString('hex')}`,
    state: 'open',
    name,
    args,
    key,
    summary: text(preview.summary, 300),
    blockers: (preview.blockers || []).map((blocker) => text(String(blocker), 300)),
    preparedBy: who(by),
    sources: sources.sources,
    note: text(input.note, 500),
    createdAt: nowIso,
    previewToken: '',
    postedBy: null,
    postedAt: null,
    droppedReason: null,
  };
  all.push(draft);
  closedPruned(state);
  return { ok: true, draft };
}

export function rawDraft(state, id) {
  return draftsOf(state).find((draft) => draft.id === String(id || '')) || null;
}

export function findDraft(state, id) {
  const found = draftsOf(state).find((draft) => draft.id === String(id || ''));
  return found && visible(state, found) ? found : null;
}

export function listDrafts(state, { state: wanted = 'open', cursor = '', limit = 50 } = {}) {
  const which = wanted == null || wanted === '' ? 'open' : String(wanted);
  if (which !== 'all' && !STATES.includes(which)) return fail('BAD_DRAFT_STATE', { states: [...STATES, 'all'] });
  const size = Number.isInteger(Number(limit)) && Number(limit) >= 1 ? Math.min(Number(limit), 200) : 50;
  const keyed = draftsOf(state).filter((draft) => visible(state, draft) && (which === 'all' || draft.state === which)).map((draft) => ({ draft, key: `${draft.createdAt}|${draft.id}` }));
  keyed.sort((a, b) => b.key.localeCompare(a.key));
  const after = cursor ? keyed.filter((item) => item.key < String(cursor)) : keyed;
  const page = after.slice(0, size);
  return { ok: true, drafts: page.map((item) => draftView(item.draft)), next: after.length > size ? page[page.length - 1].key : null };
}

export function dropDraft(state, id, reason, by, nowIso) {
  const draft = findDraft(state, id);
  if (!draft) return fail('DRAFT_NOT_FOUND');
  if (draft.state !== 'open') return fail('DRAFT_NOT_OPEN', { state: draft.state });
  const said = text(reason, 200);
  if (!said) return fail('REASON_REQUIRED', { hint: 'Say why the draft is dropped.' });
  draft.state = 'dropped';
  draft.droppedReason = said;
  draft.droppedBy = who(by);
  draft.droppedAt = nowIso;
  return { ok: true, draft };
}

export function notePreview(draft, out, by, nowIso) {
  const preview = out && out.preview ? out.preview : null;
  draft.previewToken = preview && typeof preview.token === 'string' ? preview.token : '';
  draft.previewedBy = text(by?.userId, 80);
  draft.previewedAt = nowIso;
  if (preview) {
    draft.summary = text(preview.summary, 300) || draft.summary;
    draft.blockers = (preview.blockers || []).map((blocker) => text(String(blocker), 300));
  } else if (out && out.blocked) {
    draft.blockers = [text(String(out.reply || out.error || 'This cannot be posted now.'), 300)];
  }
}

export function markDraftPosted(state, id, by, nowIso) {
  const draft = rawDraft(state, id);
  if (!draft || draft.state !== 'open') return null;
  draft.state = 'posted';
  draft.postedBy = who(by);
  draft.postedAt = nowIso;
  draft.previewToken = '';
  return draft;
}

export function persistableDrafts(drafts) {
  return Array.isArray(drafts) ? drafts.slice(-(MAX_OPEN_DRAFTS + MAX_CLOSED_DRAFTS)) : [];
}

export function restoredDrafts(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((draft) => draft && typeof draft === 'object' && typeof draft.id === 'string' && typeof draft.name === 'string' && STATES.includes(draft.state) && draft.preparedBy && typeof draft.preparedBy === 'object');
}
