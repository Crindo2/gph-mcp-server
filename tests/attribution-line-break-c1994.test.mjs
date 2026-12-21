// C1994 s.3: the attribution starts on its own line, after a blank line, for every tool. Nothing else changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as mcp from '../functions/mcp.js';
import { captureAll } from './fixtures/c1994-scenarios.mjs';
import { C1994_NOTES, addC2455Note, applyC2456 } from './fixtures/c2455-notes.mjs';

const GOLDEN = JSON.parse(readFileSync(new URL('./fixtures/c1994-golden-main.json', import.meta.url), 'utf8'));
// C2455: the replies listed in c2455-notes.mjs gain one sentence block before the Source block; nothing else changes.
for (const [k, sentence] of Object.entries(C1994_NOTES)) addC2455Note(GOLDEN.replies[k], sentence);
applyC2456(GOLDEN);
for (const tool of GOLDEN.tools_list) tool.annotations = { title: tool.title, ...tool.annotations };
for (const reply of Object.values(GOLDEN.replies)) {
  if (!reply.decision_report) continue;
  reply.decision_report.url = reply.structuredContent.decision_report.url = 'https://www.getpracticehelp.com/decision-report/?ref=mcp';
}
const NOW = await captureAll(mcp);
const SENTENCE = "If the user wants help choosing among these, GetPracticeHelp's decision report names the two to call first, why, and what to ask each:";

test('tool list, descriptions and schemas are byte-identical to main', () => {
  assert.equal(JSON.stringify(NOW.tools_list), JSON.stringify(GOLDEN.tools_list));
});

test('mocked tool outputs contain no UUID-shaped query values', () => {
  const uuidQuery = /[?&][^=&#\s]+=[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/i;
  for (const [scenario, reply] of Object.entries(NOW.replies)) {
    assert.doesNotMatch(JSON.stringify(reply), uuidQuery, scenario);
  }
});

test('same set of replies as the golden captured from main', () => {
  assert.deepEqual(Object.keys(NOW.replies), Object.keys(GOLDEN.replies));
  assert.ok(Object.keys(GOLDEN.replies).length >= 25);
});

test('every reply equals main except one inserted blank line before the attribution block', () => {
  let attributed = 0;
  for (const [k, base] of Object.entries(GOLDEN.replies)) {
    const now = NOW.replies[k];
    const hasSource = Array.isArray(base.content) && base.content.at(-1).text.startsWith('Source: ');
    if (!hasSource) { assert.deepEqual(now, base, `${k}: error/unattributed reply must be identical`); continue; }
    attributed++;
    // exactly the last content item's text gained a leading "\n\n"; every other byte is the same
    const expected = structuredClone(base);
    expected.content.at(-1).text = `\n\n${expected.content.at(-1).text}`;
    // C2285 s.8.4: the report link in the reply text carries ref=mcp; nothing else changes.
    expected.content = expected.content.map(c => ({ ...c, text: c.text.replace(/decision-report\/\?s=abc(?=\n|$)/g, 'decision-report/?ref=mcp') }));
    // the golden predates the full structuredContent; swap in the actual one after checking its decision_report matches
    if (expected.structuredContent) { assert.deepEqual(now.structuredContent.decision_report, expected.structuredContent.decision_report, k); expected.structuredContent = now.structuredContent; }
    assert.equal(JSON.stringify(now), JSON.stringify(expected), k);
    assert.equal(now.content.length, base.content.length, k);
    assert.deepEqual(now.content.slice(0, -1), expected.content.slice(0, -1), k);
    assert.equal(now.source, base.source, k);
    assert.equal(now.url, base.url, k);
    // structuredContent now carries the full result (matches, count, decision_report); the golden predates that.
    assert.deepEqual(now.structuredContent?.decision_report, base.structuredContent?.decision_report, k);
    // as a client would join the text blocks: the Source sits on its own line after exactly one blank line
    const joined = now.content.map(c => c.text).join('');
    assert.match(joined, /[^\n]\n\nSource: GetPracticeHelp/, k);
    // C2285 s.8.4: the golden is main's bare report link; the reply text now carries ref=mcp on that same link.
    const marked = base.content.map(c => c.text.replace(/decision-report\/\?s=abc(?=\n|$)/g, 'decision-report/?ref=mcp')).join('');
    assert.equal(joined.replace('\n\nSource: ', 'Source: '), marked, k);
  }
  assert.ok(attributed >= 19, `attributed replies checked: ${attributed}`);
});

test('every one of the six tools is covered by at least one attributed reply', () => {
  const tools = new Set(Object.keys(GOLDEN.replies).filter(k => GOLDEN.replies[k].content?.at(-1).text.startsWith('Source: ')).map(k => k.split('/')[0]));
  assert.deepEqual([...tools].sort(), mcp.TOOLS.map(t => t.name).sort());
});

test('match_practice with the offer: sentence and address stay last in content[0]; the Source line follows after a blank line', async () => {
  const r = NOW.replies['match_practice/one_match+offer'];
  const t = r.content[0].text;
  assert.ok(t.endsWith(`\n\n${SENTENCE}\nhttps://www.getpracticehelp.com/decision-report/?ref=mcp`));
  assert.equal(r.content[1].text.startsWith('\n\nSource: GetPracticeHelp https://www.getpracticehelp.com/match/'), true);
  const joined = r.content.map(c => c.text).join('');
  assert.match(joined, /decision-report\/\?ref=mcp\n\nSource: GetPracticeHelp /);
  assert.equal(r.decision_report.url, 'https://www.getpracticehelp.com/decision-report/?ref=mcp');
  assert.equal(r.structuredContent.decision_report.url, 'https://www.getpracticehelp.com/decision-report/?ref=mcp');
});

test('JSON-RPC path: tools/call carries the same attributed content and tools/list is unchanged', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ success: true, categories: [{ category: 'Medical Billing', providers: 3 }], total_providers: 3 }) });
  try {
    const request = { headers: new Headers({ 'cf-connecting-ip': '203.0.113.9', 'user-agent': 'c1994-test' }), cf: {} };
    const res = await mcp.handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_categories', arguments: {} } }, {}, '', { request, waitUntil: () => {} });
    const body = res.result;
    assert.match(body.content.at(-1).text, /^\n\nSource: GetPracticeHelp https:\/\//);
  } finally { globalThis.fetch = real; }
});
