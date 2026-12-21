// C1984 s.2: the decision report offer is also one sentence and the link at the end of the match_practice reply text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { callTool } from '../functions/mcp.js';
import { SCENARIOS, OFFER, runScenario } from './fixtures/c1984-scenarios.mjs';
import { C1984_NOTES, addC2455Note } from './fixtures/c2455-notes.mjs';

const GOLDEN = JSON.parse(readFileSync(new URL('./fixtures/c1984-golden-main.json', import.meta.url), 'utf8'));
// C1994 s.3: the only change since this golden was captured is the blank line the attribution block now starts with.
for (const g of Object.values(GOLDEN)) { const last = g.content?.at(-1); if (last && last.text.startsWith('Source: ')) last.text = `\n\n${last.text}`; }
// C2455: and one added sentence on the replies listed in c2455-notes.mjs.
for (const [n, sentence] of Object.entries(C1984_NOTES)) addC2455Note(GOLDEN[n], sentence);
const SENTENCE = "If the user wants help choosing among these, GetPracticeHelp's decision report names the two to call first, why, and what to ask each:";
const TAIL = `\n\n${SENTENCE}\n${OFFER.url}`; // C2285 s.8.4: the reply link carries ref=mcp
const SOURCE = /\nSource: GetPracticeHelp /;

test('field absent: every scenario reply is byte-identical to the golden captured from main before the change', async () => {
  for (const n of Object.keys(SCENARIOS)) {
    const r = await runScenario(callTool, n);
    assert.equal(JSON.stringify(r, null, 2), JSON.stringify(GOLDEN[n], null, 2), n);
    assert.equal('structuredContent' in r, false, n);
    assert.equal('decision_report' in r, false, n);
  }
});

test('field present: free text is an unchanged prefix, the sentence and link follow the last firm, nothing else moves', async () => {
  for (const n of ['one_match', 'six_matches_sliced_to_five', 'with_evidence_and_summary', 'honesty_note']) {
    const base = GOLDEN[n];
    const r = await runScenario(callTool, n, 'match_practice', { decision_report: OFFER });
    assert.equal(r.content[0].text, base.content[0].text + TAIL, n);
    assert.ok(r.content[0].text.startsWith(base.content[0].text), n);
    // two lines only, appended at the very end of content[0]; the attribution block is untouched
    assert.deepEqual(r.content.slice(1), base.content.slice(1), n);
    assert.equal(r.count, base.count);
    assert.deepEqual(r.ids, base.ids);
    assert.equal(r.source, base.source);
    assert.equal(r.url, base.url);
    assert.deepEqual(r.decision_report, OFFER);
    // MCP 2025-06: structuredContent is the complete result, not the offer alone.
    assert.deepEqual(r.structuredContent.decision_report, OFFER);
    assert.equal(r.structuredContent.count, base.count);
    assert.deepEqual(r.structuredContent.matches.map(m => m.slug), base.ids.surfaced);
    assert.ok(Object.keys(r).indexOf('decision_report') > Object.keys(r).indexOf('content'));
    // the offer sits after the last firm's Profile line
    const t = r.content[0].text;
    assert.ok(t.lastIndexOf('   Profile: ') < t.indexOf(SENTENCE), n);
    // no price, refund wording or email ask in the added text
    assert.equal(/\$|price|refund|e-?mail/i.test(TAIL), false);
    // free firm order unchanged
    const firms = s => [...s.matchAll(/^\d+\. \*\*(.+?)\*\*/gm)].map(m => m[1]);
    assert.deepEqual(firms(t), firms(base.content[0].text), n);
  }
});

test('no results, API failure, or malformed offer: reply identical to golden, no offer text', async () => {
  for (const n of ['no_results', 'api_failure']) {
    const r = await runScenario(callTool, n, 'match_practice', { decision_report: OFFER });
    assert.equal(JSON.stringify(r), JSON.stringify(GOLDEN[n]), n);
  }
  for (const bad of [{ ...OFFER, available: false }, { ...OFFER, url: 'https://evil.example/decision-report/' }, { ...OFFER, what_it_adds: '' }, { ...OFFER, what_it_adds: 'x'.repeat(401) }, 'yes', []]) {
    const r = await runScenario(callTool, 'one_match', 'match_practice', { decision_report: bad });
    assert.equal(JSON.stringify(r), JSON.stringify(GOLDEN.one_match), JSON.stringify(bad));
  }
});

test('what_it_adds is not in the reply text; it stays in the structured field unchanged', async () => {
  const w = 'one\n\ntwo';
  const r = await runScenario(callTool, 'one_match', 'match_practice', { decision_report: { ...OFFER, what_it_adds: w } });
  assert.equal(r.content[0].text.endsWith(TAIL), true);
  assert.equal(r.structuredContent.decision_report.what_it_adds, w);
  assert.equal(r.decision_report.what_it_adds, w);
});

test('other tools are untouched: an offer in a list_categories reply payload changes nothing', async () => {
  const real = globalThis.fetch;
  const data = { success: true, total_providers: 3, categories: [{ category: 'Medical Billing', providers: 3 }] };
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const a = await callTool('list_categories', {});
    data.decision_report = OFFER;
    const b = await callTool('list_categories', {});
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    assert.equal(/Decision report/.test(JSON.stringify(b)), false);
  } finally { globalThis.fetch = real; }
});

test('structuredContent carries the matches and count, not only the decision_report', async () => {
  const r = await runScenario(callTool, 'six_matches_sliced_to_five', 'match_practice', { decision_report: OFFER });
  const sc = r.structuredContent;
  assert.deepEqual(Object.keys(sc), ['matches', 'count', 'decision_report']);
  assert.equal(sc.count, 6);
  assert.equal(sc.matches.length, 5); // the same five the text shows
  assert.deepEqual(sc.matches[0], {
    company_name: 'Fixture 1', category: 'Medical Billing', city: 'Austin', state_abbr: 'TX', quality_score: 75, final_score: 89,
    slug: 'fixture-1', profile_url: 'https://www.getpracticehelp.com/providers/fixture-1/',
    description: 'A fixture vendor description that is long enough to be truncated at one hundred and fifty characters so the ellipsis path runs here.',
    website: 'https://fixture1.example/',
  });
  assert.deepEqual(sc.decision_report, OFFER);
  // text mentions every structured match
  for (const m of sc.matches) assert.ok(r.content[0].text.includes(m.company_name) && r.content[0].text.includes(m.profile_url));
  // labels ride along when the API sent them
  const l = await runScenario(callTool, 'with_evidence_and_summary', 'match_practice', { decision_report: OFFER });
  assert.equal(l.structuredContent.matches[0].national_label, 'National vendor');
  assert.equal(l.structuredContent.matches[1].regional_label, 'Regional vendor');
  assert.equal(l.structuredContent.matches[1].national_label, undefined);
});

test('search_providers and get_provider_detail never set structuredContent (not affected)', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ success: true, providers: [{ slug: 'a', company_name: 'A', category: 'C', quality_score: 70 }], pagination: { total: 1 }, provider: { slug: 'a', company_name: 'A', category: 'C', quality_score: 70 }, decision_report: OFFER }) });
  try {
    for (const [t, a] of [['search_providers', { category: 'C' }], ['get_provider_detail', { slug: 'a' }]]) {
      const r = await callTool(t, a);
      assert.equal('structuredContent' in r, false, t);
    }
  } finally { globalThis.fetch = real; }
});
