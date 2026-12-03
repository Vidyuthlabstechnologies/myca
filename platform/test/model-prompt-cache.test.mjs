import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseTool, setModelTransport } from '../src/model-adapter.mjs';

test('chooseTool marks the end of the tool list cacheable and nothing else', async () => {
  let seen = null;
  setModelTransport(async (body) => { seen = body; return { ok: true, response: { content: [{ type: 'tool_use', name: 'a', input: {} }] } }; });
  try {
    const out = await chooseTool({ message: 'hello', tools: [{ name: 'a', description: 'd', parameters: { type: 'object' } }] });
    assert.equal(out.ok, true);
    const marked = seen.tools.filter((tool) => tool.cache_control);
    assert.equal(marked.length, 1);
    assert.equal(seen.tools.at(-1).cache_control.type, 'ephemeral');
  } finally {
    setModelTransport(null);
  }
});
