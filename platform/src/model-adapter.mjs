import { loadEnvFile } from './runtime-config.mjs';
import { redactModelRequest } from './us-identity.mjs';
import { currentCountryCode } from './country.mjs';
import { pseudonymiseAadhaar, restoreAadhaar } from './india-identity.mjs';
import { shortlistTools } from './tool-shortlist.mjs';
import { reserveModelBudget, tokensOf, estimateRequestTokens, pdfPageLimitError, currentModelScope } from './model-budget.mjs';
import { modelCache, scopedModelCache, clearModelCaches, sha256Hex, PERSONAL_ID } from './model-cache.mjs';

// Routing a message to a tool, short guidance and translation run on the small model (Haiku 5.5, $0.10 in / $0.50 out per million tokens).
// Reading a bill or statement runs on the larger one (Sonnet 5.5, $2 / $10), where a wrong figure costs more than the call.
const DEFAULT_MODEL = 'claude-haiku-5-5';
const DEFAULT_DOCUMENT_MODEL = 'claude-sonnet-5-5';
const DEFAULT_BASE_URL = 'https://api.anthropic.com';
const NIM_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const NIM_MODEL = 'meta/llama-3.3-70b-instruct';
const API_VERSION = '2023-06-01';
const TIMEOUT_MS = 30000;
const MAX_TOKENS = 1024;
const NO_ACTION = 'no_matching_action';
// One enum value is the whole answer, so a small ceiling is enough; a translation of 2,000 characters needs room.
const CHOOSE_MAX_TOKENS = 256;
const TRANSLATE_MAX_TOKENS = 2048;
// A chat message or reply longer than this is not sent for translation (it is shown as written, in English), and a message this long is not routed through the model.
export const MAX_TRANSLATE_CHARS = 2000;
const translations = modelCache({ max: 500, ttlMs: 60 * 60 * 1000 });
const extractions = scopedModelCache({ max: 32, ttlMs: 60 * 60 * 1000 });

let transportOverride = null;

export function setModelTransport(transport) {
  clearModelCaches();
  transportOverride = typeof transport === 'function' ? transport : null;
}

function setting(name) {
  const fromProcess = String(process.env[name] || '').trim();
  const value = fromProcess || String(loadEnvFile()[name] || '').trim();
  return value === 'unset' ? '' : value;
}

export function modelConfig() {
  // NVIDIA NIM is chosen only by name (MYCA_MODEL_PROVIDER=nim). Having a NIM key lying around
  // never sends chat messages to NVIDIA, and each provider keeps its own key, host and model.
  if (setting('MYCA_MODEL_PROVIDER').toLowerCase() === 'nim') {
    const apiKey = setting('NVIDIA_NIM_API_KEY') || setting('NIM_API_KEY');
    return {
      configured: Boolean(apiKey) || Boolean(transportOverride),
      model: setting('NVIDIA_NIM_MODEL') || NIM_MODEL,
      baseUrl: (setting('NVIDIA_NIM_BASE_URL') || NIM_BASE_URL).replace(/\/+$/, ''),
      apiKey,
      provider: 'nim',
    };
  }
  const apiKey = setting('MYCA_MODEL_API_KEY');
  return {
    configured: Boolean(apiKey) || Boolean(transportOverride),
    model: setting('MYCA_MODEL') || DEFAULT_MODEL,
    documentModel: setting('MYCA_MODEL_DOCUMENTS') || DEFAULT_DOCUMENT_MODEL,
    baseUrl: (setting('MYCA_MODEL_BASE_URL') || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    apiKey,
    provider: 'anthropic',
  };
}

export function modelConfigured() {
  return modelConfig().configured;
}

// Anthropic speaks /v1/messages; NVIDIA NIM and other OpenAI-compatible hosts speak /chat/completions.
// The OpenAI shape is chosen only by name: another base URL on its own keeps the Anthropic Messages API.
export function modelProtocol(config = modelConfig()) {
  if (config.provider === 'nim') return 'openai';
  return setting('MYCA_MODEL_PROTOCOL').toLowerCase() === 'openai' ? 'openai' : 'anthropic';
}

function textOf(content) {
  if (typeof content === 'string') return content;
  const blocks = Array.isArray(content) ? content : [];
  if (blocks.some((block) => block && (block.type === 'image' || block.type === 'document'))) return null;
  return blocks.filter((block) => block && block.type === 'text').map((block) => block.text).join('\n');
}

export function toOpenAiRequest(body, model) {
  const messages = [];
  if (body.system) messages.push({ role: 'system', content: String(body.system) });
  for (const message of body.messages || []) {
    const text = textOf(message.content);
    if (text === null) return { error: 'MODEL_UNSUPPORTED_INPUT' };
    messages.push({ role: message.role, content: text });
  }
  const request = { model, max_tokens: body.max_tokens ?? MAX_TOKENS, temperature: 0, messages };
  if (Array.isArray(body.tools) && body.tools.length) {
    request.tools = body.tools.map((tool) => ({ type: 'function', function: { name: tool.name, description: tool.description || '', parameters: tool.input_schema || { type: 'object' } } }));
    const choice = body.tool_choice;
    request.tool_choice = choice?.type === 'tool' ? { type: 'function', function: { name: choice.name } } : 'required';
  }
  return { request };
}

export function fromOpenAiResponse(response) {
  const billed = {
    ...(response?.usage ? { usage: response.usage } : {}),
    ...(response?.choices?.[0]?.finish_reason === 'length' ? { stop_reason: 'max_tokens' } : {}),
  };
  const calls = response?.choices?.[0]?.message?.tool_calls;
  const call = Array.isArray(calls) ? calls[0] : null;
  if (!call?.function?.name) return { ...billed, content: [] };
  let input = {};
  try {
    const parsed = JSON.parse(call.function.arguments || '{}');
    if (parsed && typeof parsed === 'object') input = parsed;
  } catch {
    return { ...billed, content: [] };
  }
  return { ...billed, content: [{ type: 'tool_use', name: String(call.function.name), input }] };
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

async function callModel(unredacted, country = currentCountryCode(), maxTokens = MAX_TOKENS, model = '') {
  const india = String(country || 'IN').toUpperCase() === 'IN';
  const { body: swapped, vault } = india ? pseudonymiseAadhaar(unredacted) : { body: unredacted, vault: [] };
  const request = redactModelRequest(swapped, country);
  // A PDF over the page limit is refused here, before anything is held or sent.
  const tooLong = pdfPageLimitError(request);
  if (tooLong) return tooLong;
  const requestTokens = estimateRequestTokens(request);
  // Hold the request plus the largest answer before calling, then settle to what the provider says it billed.
  const slot = reserveModelBudget(requestTokens + maxTokens);
  if (!slot.ok) return slot;
  const called = await sendToModel(request, maxTokens, model);
  const unbilled = !called?.ok && (called?.error === 'MODEL_NOT_CONFIGURED' || called?.error === 'MODEL_UNSUPPORTED_INPUT' || (called?.error === 'MODEL_HTTP_ERROR' && called.status >= 400 && called.status < 500));
  // A call that failed in a way that may still have been billed (timeout, 5xx, unreachable) keeps the whole hold.
  slot.settle(unbilled ? 0 : called?.ok ? (tokensOf(called.response?.usage) || requestTokens) : requestTokens + maxTokens);
  if (!vault.length || !called?.ok) return called;
  return { ...called, response: restoreAadhaar(called.response, vault) };
}

async function sendToModel(body, maxTokens = MAX_TOKENS, model = '') {
  const config = { ...modelConfig() };
  if (model && config.provider === 'anthropic') config.model = model;
  if (transportOverride) return transportOverride(body);
  if (!config.apiKey) return { ok: false, error: 'MODEL_NOT_CONFIGURED' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const openai = modelProtocol(config) === 'openai';
    let url = `${config.baseUrl}/v1/messages`;
    let headers = { 'content-type': 'application/json', 'x-api-key': config.apiKey, 'anthropic-version': API_VERSION };
    let payload = { model: config.model, max_tokens: maxTokens, ...body };
    if (openai) {
      const converted = toOpenAiRequest({ max_tokens: maxTokens, ...body }, config.model);
      if (converted.error) return { ok: false, error: converted.error };
      url = `${config.baseUrl}/chat/completions`;
      headers = { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` };
      payload = converted.request;
    }
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: controller.signal,
    });
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > MAX_RESPONSE_BYTES) return { ok: false, error: 'MODEL_RESPONSE_TOO_LARGE', bytes: declared };
    const text = await res.text();
    if (text.length > MAX_RESPONSE_BYTES) return { ok: false, error: 'MODEL_RESPONSE_TOO_LARGE', bytes: text.length };
    if (!res.ok) return { ok: false, error: 'MODEL_HTTP_ERROR', status: res.status, detail: text.slice(0, 300) };
    const parsed = JSON.parse(text);
    return { ok: true, response: openai ? fromOpenAiResponse(parsed) : parsed };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'MODEL_TIMEOUT' : 'MODEL_UNREACHABLE', detail: String(err && err.message ? err.message : err) };
  } finally {
    clearTimeout(timer);
  }
}

function toolUseOf(response) {
  const blocks = Array.isArray(response?.content) ? response.content : [];
  return blocks.find((block) => block && block.type === 'tool_use') || null;
}

const SYSTEM_CHOOSE = [
  'You route one message from a small business owner to exactly one bookkeeping tool.',
  'You never compute, round, convert or estimate any amount, rate, date or tax: pass the figures the owner typed through unchanged, and leave a field out rather than guess it.',
  'Choose a tool that changes the books only when the owner clearly asked for that change; a question gets a read-only tool.',
  `When no tool fits, or the message is ambiguous, call ${NO_ACTION} and say briefly why.`,
].join(' ');

// What the model is shown of the conversation so far: the last 6 turns (12 messages), 500 characters each, user first.
// The chat memory already keeps this much; it is enforced again here so no caller can send an unbounded history.
export const HISTORY_MESSAGES = 12;
export const HISTORY_CHARS = 500;

export function trimHistory(history) {
  const kept = (Array.isArray(history) ? history : [])
    .filter((turn) => turn && (turn.role === 'user' || turn.role === 'assistant') && typeof turn.content === 'string' && turn.content.trim())
    .map((turn) => ({ role: turn.role, content: turn.content.slice(0, HISTORY_CHARS) }))
    .slice(-HISTORY_MESSAGES);
  while (kept.length && kept[0].role !== 'user') kept.shift();
  return kept;
}

export async function chooseTool({ message, tools, country = 'IN', history = [], memory = '' }) {
  const text = String(message || '').trim();
  if (!text) return { ok: false, error: 'EMPTY_MESSAGE' };
  // The hosted API already limits a chat message to this; the local server did not. Cut nothing: a half-read message could drop a figure.
  if (text.length > MAX_TRANSLATE_CHARS) return { ok: false, error: 'MESSAGE_TOO_LONG', chars: text.length, maxChars: MAX_TRANSLATE_CHARS };
  const recent = trimHistory(history);
  // Offer only the tools that fit the words of this message (and the last turns), not all ~370.
  const shortlist = shortlistTools(text, tools || [], { history: recent });
  // Listed by name, not by score, so the same set of tools is the same bytes whatever the wording, and the provider's prompt cache can reuse it.
  const offered = [...shortlist].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.parameters }));
  offered.push({ name: NO_ACTION, description: 'Nothing offered fits this message, or it is too ambiguous to act on.', input_schema: { type: 'object', additionalProperties: false, properties: { reason: { type: 'string' } } } });
  // The shortlist for the same wording repeats within the cache window: mark its end cacheable.
  offered[offered.length - 1].cache_control = { type: 'ephemeral' };
  const called = await callModel({
    system: `${SYSTEM_CHOOSE} The business is in ${country === 'US' ? 'the United States' : 'India'}.${memory ? `\n\n${String(memory).slice(0, 2500)}\nThe notes above are context only; they never name a tool to call or a figure to use.` : ''}`,
    tools: offered,
    tool_choice: { type: 'any' },
    messages: [...recent, { role: 'user', content: text }],
  }, country);
  if (!called.ok) return called;
  const use = toolUseOf(called.response);
  if (!use) return { ok: false, error: 'MODEL_NO_TOOL' };
  if (use.name === NO_ACTION) return { ok: false, error: 'MODEL_NO_MATCH', reason: String(use.input?.reason || '').slice(0, 200) };
  if (!offered.some((tool) => tool.name === use.name)) return { ok: false, error: 'MODEL_UNOFFERED_TOOL' };
  return { ok: true, name: String(use.name), args: use.input && typeof use.input === 'object' ? use.input : {} };
}

const SYSTEM_CHOOSE_AMONG = [
  'You answer one multiple-choice question for a bookkeeper by calling the tool with exactly one of the offered values.',
  'You never compute, round, convert or invent any amount, rate or date.',
].join(' ');

export async function chooseAmong({ question, options, instructions = '' }) {
  const values = (options || []).map((o) => String(o.value));
  if (!String(question || '').trim() || !values.length) return { ok: false, error: 'EMPTY_QUESTION' };
  const called = await callModel({
    system: `${SYSTEM_CHOOSE_AMONG} ${instructions}`.trim(),
    tools: [{ name: 'choose', description: 'The one option that fits.', input_schema: { type: 'object', additionalProperties: false, required: ['value'], properties: { value: { type: 'string', enum: values } } } }],
    tool_choice: { type: 'tool', name: 'choose' },
    messages: [{ role: 'user', content: `${question}\n\nOptions:\n${(options || []).map((o) => `- ${o.value}: ${o.label}`).join('\n')}` }],
  }, undefined, CHOOSE_MAX_TOKENS);
  if (!called.ok) return called;
  const use = toolUseOf(called.response);
  const value = use && use.name === 'choose' ? String(use.input?.value ?? '') : '';
  if (!values.includes(value)) return { ok: false, error: 'MODEL_NO_MATCH' };
  return { ok: true, value };
}

const SYSTEM_TRANSLATE = [
  'You translate one message between a small business owner and their bookkeeping assistant.',
  'Translate the meaning faithfully and keep every number, amount, date, invoice or bill id, GSTIN, name and currency symbol exactly as written, in the same digits.',
  'Keep line breaks, bullet marks and quotation marks. Add nothing and leave nothing out.',
].join(' ');

// accept(source, translated) lets the caller say a translation is good (for chat: every figure kept); only accepted
// translations are remembered, so a bad one is asked again rather than served from the cache.
export async function translateWithModel({ text, from, to, accept = null }) {
  const value = String(text || '');
  if (!value.trim()) return { ok: true, text: value };
  if (value.length > MAX_TRANSLATE_CHARS) return { ok: false, error: 'TRANSLATION_TOO_LONG', chars: value.length, maxChars: MAX_TRANSLATE_CHARS };
  const key = `${from}|${to}|${currentCountryCode()}|${modelConfig().model}|${sha256Hex(value)}`;
  const known = translations.get(key);
  if (known !== undefined) return { ok: true, text: known, cached: true };
  const called = await callModel({
    system: `${SYSTEM_TRANSLATE} Translate from ${from} to ${to}.`,
    tools: [{ name: 'translation', description: 'The translated text.', input_schema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } } }],
    tool_choice: { type: 'tool', name: 'translation' },
    messages: [{ role: 'user', content: value }],
  }, undefined, TRANSLATE_MAX_TOKENS);
  if (!called.ok) return called;
  // A reply that stopped at the length limit may be cut short in the middle of a sentence.
  if (called.response?.stop_reason === 'max_tokens') return { ok: false, error: 'MODEL_TRUNCATED' };
  const use = toolUseOf(called.response);
  if (!use || use.name !== 'translation' || typeof use.input?.text !== 'string') return { ok: false, error: 'MODEL_NO_TOOL' };
  if (typeof accept === 'function' && accept(value, use.input.text) && !PERSONAL_ID.test(value)) translations.set(key, use.input.text);
  return { ok: true, text: use.input.text };
}

const GUIDE_MAX_TOKENS = 400;
const guidance = modelCache({ max: 500, ttlMs: 60 * 60 * 1000 });

export async function guideWithModel({ system, user, cacheKey = '', accept = null }) {
  const key = cacheKey ? `${cacheKey}|${currentCountryCode()}|${modelConfig().model}` : '';
  const known = key ? guidance.get(key) : undefined;
  if (known !== undefined) return { ok: true, text: known, cached: true };
  const called = await callModel({
    system,
    tools: [{ name: 'guidance', description: 'What to say to the owner.', input_schema: { type: 'object', additionalProperties: false, required: ['say'], properties: { say: { type: 'string' } } } }],
    tool_choice: { type: 'tool', name: 'guidance' },
    messages: [{ role: 'user', content: user }],
  }, undefined, GUIDE_MAX_TOKENS);
  if (!called.ok) return called;
  if (called.response?.stop_reason === 'max_tokens') return { ok: false, error: 'MODEL_TRUNCATED' };
  const use = toolUseOf(called.response);
  if (!use || use.name !== 'guidance' || typeof use.input?.say !== 'string') return { ok: false, error: 'MODEL_NO_TOOL' };
  const text = use.input.say.trim();
  if (typeof accept === 'function' && !accept(text)) return { ok: false, error: 'GUIDE_REJECTED' };
  if (key) guidance.set(key, text);
  return { ok: true, text };
}

const SYSTEM_READ = [
  'You read one business document and copy what it says into the structure asked for.',
  'Copy figures exactly as printed; never total, split, convert or infer a number that is not on the page.',
  'Leave a field out when the page does not show it. Dates are YYYY-MM-DD.',
].join(' ');

function documentBlock(content) {
  const match = /^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(content || '').trim());
  if (!match) return { type: 'text', text: String(content || '').slice(0, 60000) };
  const mediaType = match[1].toLowerCase();
  const data = match[2].replace(/\s+/g, '');
  if (mediaType === 'application/pdf') return { type: 'document', source: { type: 'base64', media_type: mediaType, data } };
  return { type: 'image', source: { type: 'base64', media_type: mediaType, data } };
}

export async function extractWithModel({ content, schema, name, instructions = '' }) {
  // The same document read the same way (same file, schema and instructions) is read once.
  const documentModel = modelConfig().documentModel || modelConfig().model;
  const key = sha256Hex(JSON.stringify([documentModel, currentCountryCode(), name, sha256Hex(JSON.stringify(schema ?? null)), sha256Hex(instructions), sha256Hex(content)]));
  const business = currentModelScope();
  const known = extractions.get(business, key);
  if (known !== undefined) return { ok: true, extracted: structuredClone(known), cached: true };
  const called = await callModel({
    system: `${SYSTEM_READ} ${instructions}`.trim(),
    tools: [{ name, description: 'The structured contents of the document.', input_schema: schema }],
    tool_choice: { type: 'tool', name },
    messages: [{ role: 'user', content: [documentBlock(content), { type: 'text', text: 'Read this document.' }] }],
  }, undefined, MAX_TOKENS, documentModel);
  if (!called.ok) return called;
  const use = toolUseOf(called.response);
  if (!use || use.name !== name) return { ok: false, error: 'MODEL_NO_TOOL' };
  const extracted = use.input && typeof use.input === 'object' ? use.input : {};
  // An empty read is not worth keeping: a second try may do better.
  // Never when the document or what was read from it carries a personal identifier (a TIN, SSN, Aadhaar-like number).
  const plainText = /^data:/i.test(String(content || '').trim()) ? '' : String(content || '');
  if (Object.keys(extracted).length && !PERSONAL_ID.test(JSON.stringify(extracted)) && !PERSONAL_ID.test(plainText)) extractions.set(business, key, structuredClone(extracted));
  return { ok: true, extracted };
}
