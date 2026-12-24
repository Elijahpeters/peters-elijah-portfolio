// The backup chain on a day when the main AI is out: Flash-Lite is reached, a
// busy moment on its correction is retried, and the failure text says why.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ohmspireApi } from '../worker/ohmspire-api.js';

const env = { GROQ_API_KEY: 'mock', GEMINI_API_KEY: 'mock', OHMSPIRE_BACKOFF_MS: '0', OHMSPIRE_JITTER_MS: '0' };
const part = (type, value, terminals) => ({ type, value, terminals });
const broken = { kind: 'proposal', message: 'x', title: 't', parts: [part('vdc', 5, ['IN', '0']), part('resistor', 1000, ['IN', 'OUT'])] };
const good = { kind: 'proposal', message: 'x', title: 't', parts: [part('vdc', 5, ['IN', '0']), part('resistor', 1000, ['IN', '0'])] };
const gem = v => new Response(JSON.stringify({ status: 'completed', output_text: JSON.stringify(v) }));
const fail = (status, headers = {}, body = '{}') => new Response(body, { status, headers });
const day = () => fail(429, { 'x-ratelimit-remaining-requests': '0', 'retry-after': '4000' }, '{"error":{"message":"tokens per day"}}');

async function send(replies) {
  const calls = [], real = globalThis.fetch, quiet = console.log;
  globalThis.fetch = async (url, init) => { calls.push(JSON.parse(init.body).model); return replies.shift()(); };
  console.log = () => {};
  try {
    const res = await ohmspireApi(new Request('https://x.test/_preview/ask', { method: 'POST', headers: { origin: 'https://x.test', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: JSON.stringify({ turns: ['5 V into a 1 kΩ load'] }) }), env);
    return { calls, last: JSON.parse((await res.text()).trim().split('\n').at(-1)) };
  } finally { globalThis.fetch = real; console.log = quiet; }
}

test('a busy correction on Flash-Lite is asked once more', async () => {
  const { calls, last } = await send([() => fail(400), () => fail(400), () => fail(429, { 'retry-after': '80000' }), () => gem(broken), () => fail(503), () => gem(good)]);
  assert.equal(calls.at(-1), 'gemini-3.5-flash-lite');
  assert.equal(calls.length, 6);
  assert.equal(last.answer.kind, 'proposal');
});

test('the failure text names the real reason when the main AI is out', async () => {
  const big = await send([() => fail(400), () => fail(400), () => fail(429, { 'retry-after': '80000' }), () => gem(broken), () => fail(503), () => fail(503)]);
  assert.match(big.last.error, /too big/);
  const out = await send([day, () => fail(429, { 'retry-after': '80000' }), () => fail(503), () => fail(503), () => fail(503)]);
  assert.match(out.last.error, /today’s free limit|too many|limit/);
});

test('rule errors go back to the AI until it is right, and are never shown', async () => {
  const fixed = await send([() => gem(broken), () => fail(429, { 'retry-after': '80000' }), () => gem(broken), () => gem(good)]).catch(e => e);
  assert.ok(fixed.last);
  const stuck = await send(Array(8).fill(() => gem(broken)));
  assert.match(stuck.last.error, /nothing was drawn/);
  assert.doesNotMatch(stuck.last.error, /net |terminal|rule/);
});

test('a correction walks past a backup that is out of quota', async () => {
  const groqBroken = () => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ ...broken, parts: broken.parts.map(p => ({ ...p, ref: null, mpn: null, settings: [] })) }) } }] }));
  const { calls, last } = await send([groqBroken, () => fail(429, { 'retry-after': '30' }), () => fail(429, { 'retry-after': '80000' }), () => gem(good)]);
  assert.deepEqual(calls, ['openai/gpt-oss-120b', 'openai/gpt-oss-120b', 'gemini-helium', 'gemini-3.5-flash-lite']);
  assert.equal(last.answer.kind, 'proposal');
});

test('a 555 that cannot oscillate is sent back, not drawn', async () => {
  const t = (r2, dis) => ({ kind: 'proposal', message: 'x', title: 't', parts: [part('vdc', 12, ['VCC', '0']), part('ne555', 0, ['0', 'T', 'OUT', 'VCC', 'CT', 'T', dis, 'VCC']), part('resistor', 1000, ['VCC', dis]), part('resistor', r2, [dis === 'T' ? 'T' : dis, dis === 'T' ? '0' : 'T']), part('capacitor', 1e-5, ['T', '0']), part('capacitor', 1e-8, ['CT', '0']), part('resistor', 1000, ['OUT', '0'])] });
  const { calls, last } = await send([() => fail(400), () => fail(400), () => fail(429, { 'retry-after': '80000' }), () => gem(t(4700, 'T')), () => gem(t(68000, 'D'))]);
  assert.equal(calls.length, 5);
  assert.equal(last.answer.kind, 'proposal');
  assert.equal(last.answer.parts.find(p => p.type === 'ne555').terminals[6], 'D');
});
