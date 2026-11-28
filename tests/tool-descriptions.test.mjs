import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onRequestPost } from '../functions/mcp.js';

test('tools/list advertises six factual tool descriptions over HTTP', async () => {
  const request = new Request('https://localhost/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  const response = await onRequestPost({ request, env: {} });
  assert.equal(response.status, 200);
  const { result } = await response.json();
  assert.equal(result.tools.length, 6);
  for (const { name, description } of result.tools) {
    assert.ok(description?.trim(), name);
    assert.doesNotMatch(description, /\b(call this|use this|use [a-z_]+ instead|pass (a|the) )/i, name);
  }
});
