import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseTool, modelConfig, modelProtocol, toOpenAiRequest, fromOpenAiResponse } from '../src/model-adapter.mjs';

const tool = { name: 'list_invoices', description: 'List invoices', input_schema: { type: 'object', properties: { status: { type: 'string' } } }, cache_control: { type: 'ephemeral' } };

test('an Anthropic request becomes an OpenAI-compatible one with tools, forced choice and no cache marker', () => {
  const { request } = toOpenAiRequest({ system: 'route', tools: [tool], tool_choice: { type: 'any' }, messages: [{ role: 'user', content: 'show unpaid invoices' }] }, 'meta/llama-3.3-70b-instruct');
  assert.equal(request.model, 'meta/llama-3.3-70b-instruct');
  assert.deepEqual(request.messages.map((m) => m.role), ['system', 'user']);
  assert.equal(request.tool_choice, 'required');
  assert.equal(request.tools[0].type, 'function');
  assert.equal(request.tools[0].function.name, 'list_invoices');
  assert.equal(JSON.stringify(request).includes('cache_control'), false);
});

test('a named tool choice is passed through', () => {
  const { request } = toOpenAiRequest({ tools: [tool], tool_choice: { type: 'tool', name: 'list_invoices' }, messages: [{ role: 'user', content: 'x' }] }, 'm');
  assert.deepEqual(request.tool_choice, { type: 'function', function: { name: 'list_invoices' } });
});

test('documents and images are refused rather than silently dropped', () => {
  const out = toOpenAiRequest({ messages: [{ role: 'user', content: [{ type: 'document', source: {} }, { type: 'text', text: 'read' }] }] }, 'm');
  assert.equal(out.error, 'MODEL_UNSUPPORTED_INPUT');
});

test('a tool call comes back in the shape the adapter already reads', () => {
  const out = fromOpenAiResponse({ choices: [{ message: { tool_calls: [{ function: { name: 'list_invoices', arguments: '{"status":"unpaid"}' } }] } }] });
  assert.deepEqual(out.content, [{ type: 'tool_use', name: 'list_invoices', input: { status: 'unpaid' } }]);
});

test('no tool call or broken arguments give no tool', () => {
  assert.deepEqual(fromOpenAiResponse({ choices: [{ message: { content: 'hi' } }] }).content, []);
  assert.deepEqual(fromOpenAiResponse({ choices: [{ message: { tool_calls: [{ function: { name: 'a', arguments: '{oops' } }] } }] }).content, []);
});

test('end to end over a fake NIM host: right URL, bearer key, tool chosen', async () => {
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  process.env.NVIDIA_NIM_API_KEY = 'nvapi-test';
  process.env.MYCA_MODEL_PROVIDER = 'nim';
  delete process.env.NVIDIA_NIM_BASE_URL;
  delete process.env.NVIDIA_NIM_MODEL;
  delete process.env.MYCA_MODEL_API_KEY;
  delete process.env.MYCA_MODEL_BASE_URL;
  delete process.env.MYCA_MODEL;
  delete process.env.MYCA_MODEL_PROTOCOL;
  let seen = null;
  globalThis.fetch = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ choices: [{ message: { tool_calls: [{ function: { name: 'list_invoices', arguments: '{}' } }] } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    assert.equal(modelProtocol(), 'openai');
    assert.equal(modelConfig().model, 'meta/llama-3.3-70b-instruct');
    const out = await chooseTool({ message: 'show invoices', tools: [{ name: 'list_invoices', description: 'd', parameters: { type: 'object' } }] });
    assert.equal(out.ok, true);
    assert.equal(out.name, 'list_invoices');
    assert.equal(seen.url, 'https://integrate.api.nvidia.com/v1/chat/completions');
    assert.equal(seen.init.headers.authorization, 'Bearer nvapi-test');
  } finally {
    globalThis.fetch = realFetch;
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});

test('a NIM key alone never sends chat to NVIDIA: it needs MYCA_MODEL_PROVIDER=nim', () => {
  const saved = { ...process.env };
  process.env.NVIDIA_NIM_API_KEY = 'nvapi-test';
  delete process.env.MYCA_MODEL_API_KEY;
  delete process.env.MYCA_MODEL_PROVIDER;
  try {
    assert.equal(modelConfig().configured, false);
    assert.equal(modelConfig().apiKey, '');
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});

test('with the opt-in, NIM uses its own host and model, not the Anthropic settings', () => {
  const saved = { ...process.env };
  process.env.MYCA_MODEL_PROVIDER = 'nim';
  process.env.NVIDIA_NIM_API_KEY = 'nvapi-test';
  process.env.NVIDIA_NIM_BASE_URL = 'https://nim.example.test/v1/';
  process.env.NVIDIA_NIM_MODEL = 'nvidia/some-model';
  process.env.MYCA_MODEL_API_KEY = 'sk-ant-other';
  process.env.MYCA_MODEL_BASE_URL = 'https://api.anthropic.com';
  process.env.MYCA_MODEL = 'claude-haiku-5-5';
  try {
    const config = modelConfig();
    assert.equal(config.apiKey, 'nvapi-test');
    assert.equal(config.baseUrl, 'https://nim.example.test/v1');
    assert.equal(config.model, 'nvidia/some-model');
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});

test('Anthropic stays the default protocol', () => {
  const saved = { ...process.env };
  process.env.MYCA_MODEL_API_KEY = 'sk-ant-test';
  delete process.env.MYCA_MODEL_BASE_URL;
  delete process.env.MYCA_MODEL_PROTOCOL;
  try {
    assert.equal(modelProtocol(), 'anthropic');
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});

test('another base URL keeps the Anthropic shape; the OpenAI shape is chosen only by name', () => {
  const saved = { ...process.env };
  delete process.env.MYCA_MODEL_PROVIDER;
  delete process.env.MYCA_MODEL_PROTOCOL;
  try {
    for (const url of ['https://gateway.example.test', 'https://notanthropic.com', 'https://anthropic.com.example.test']) {
      assert.equal(modelProtocol({ provider: 'anthropic', baseUrl: url }), 'anthropic', url);
    }
    process.env.MYCA_MODEL_PROTOCOL = 'openai';
    assert.equal(modelProtocol({ provider: 'anthropic', baseUrl: 'https://gateway.example.test' }), 'openai');
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});

test('the provider token count and a cut-off answer survive the translation, so budgets and truncation checks still work', () => {
  const usage = { prompt_tokens: 1200, completion_tokens: 80 };
  const out = fromOpenAiResponse({ usage, choices: [{ finish_reason: 'length', message: { tool_calls: [{ function: { name: 'a', arguments: '{}' } }] } }] });
  assert.deepEqual(out.usage, usage);
  assert.equal(out.stop_reason, 'max_tokens');
  const whole = fromOpenAiResponse({ choices: [{ finish_reason: 'tool_calls', message: { content: 'hi' } }] });
  assert.equal('stop_reason' in whole, false);
  assert.equal('usage' in whole, false);
});
