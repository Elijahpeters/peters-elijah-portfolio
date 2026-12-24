// A proposal is held against the request: every part asked for, and the rate and
// duty measured from the same ngspice run the Simulate button does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { ohmspireApi } from '../worker/ohmspire-api.js';

const assets = new URL('../public/ohmspire/assets/engine/', import.meta.url);
const file = name => readFileSync(new URL(name, assets));
const client = vm.createContext({ console, location: { hostname: 'localhost', pathname: '/', protocol: 'https:' }, fetch: async () => ({ ok: false, json: async () => ({}), headers: new Headers() }), URL, AbortController, setTimeout, clearTimeout, TextEncoder });
vm.runInContext(file('assistant-client.js').toString(), client);
const check = client.ohmspireRequestCheck;

async function simulate(graph) {
  const inbox = [];
  const scope = vm.createContext({
    console, crypto, TextEncoder, TextDecoder, URL, performance, structuredClone,
    WorkerGlobalScope: class {}, location: { href: 'http://localhost/series-worker.js' },
    postMessage: m => inbox.push(m),
    fetch: async () => ({ ok: true, arrayBuffer: async () => Uint8Array.from(file('ngspice.wasm')).buffer }),
    importScripts: (...names) => names.forEach(n => vm.runInContext(file(n).toString(), scope, { filename: n })),
  });
  scope.self = scope;
  vm.runInContext(file('series-worker.js').toString(), scope);
  for (let n = 0; n < 100 && !inbox.length; n++) await new Promise(r => setTimeout(r, 20));
  inbox.shift();
  vm.runInContext(file('netlist-input.js').toString(), scope);
  const parsed = scope.ohmspireCircuitInput.parseGraph(graph);
  const profile = scope.resolveStudioSimulation(parsed);
  const deckHash = createHash('sha256').update(profile.makeDeck()).digest('hex');
  await scope.onmessage({ data: { graph: parsed, revision: 'a'.repeat(64), runId: 1, profileId: profile.id, deckHash } });
  const out = inbox.shift();
  assert.equal(out.error, undefined);
  return check.nodesOf(profile, out.probe);
}

const part = (type, value, terminals) => ({ type, value, terminals });
const blinker = (ra, rb, c, extra = []) => ({ kind: 'proposal', message: 'A 555 blinker.', title: 'Blinker', parts: [
  part('battery', 12, ['VCC', '0']), part('ne555', 0, ['0', 'THR', 'OUT', 'VCC', 'CTRL', 'THR', 'DIS', 'VCC']),
  part('resistor', ra, ['VCC', 'DIS']), part('resistor', rb, ['DIS', 'THR']), part('capacitor', c, ['THR', '0']),
  part('capacitor', 1e-8, ['CTRL', '0']), part('resistor', 1000, ['OUT', 'LEDA']), part('led', 0, ['LEDA', '0']), ...extra] });

async function ask(turn, answers, body = {}) {
  const real = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push(JSON.parse(JSON.parse(init.body).messages[1].content));
    const value = answers[Math.min(sent.length, answers.length) - 1];
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }] }), { headers: { 'content-type': 'application/json' } });
  };
  try {
    const request = new Request('https://site.test/_preview/ask', { method: 'POST', headers: { origin: 'https://site.test', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: JSON.stringify({ turns: [turn], ...body }) });
    const response = await ohmspireApi(request, { GROQ_API_KEY: 'test' });
    const last = JSON.parse((await response.text()).trim().split('\n').at(-1));
    return { answer: last.answer, error: last.error, sent };
  } finally { globalThis.fetch = real; }
}

const turn = 'A 555 blinking an LED at 1 Hz with 50% duty from a 12 V battery, with 100 nF across the supply';
const supply = part('capacitor', 1e-7, ['VCC', '0']);

test('a part the request names by value is asked for again, and added', async () => {
  const { answer, sent } = await ask(turn, [blinker(1000, 68000, 1e-5), blinker(1000, 68000, 1e-5, [supply])]);
  assert.equal(sent.length, 2);
  assert.match(sent[1].rejectedProposal.reason, /the 100 nF capacitor/);
  assert.equal(answer.parts.length, 9);
  assert.equal(answer.missing, undefined);
  assert.doesNotMatch(answer.message, /Not in this circuit/);
});

test('a part that never arrives is said aloud, and the circuit still drawn', async () => {
  const { answer, sent } = await ask(turn, [blinker(1000, 68000, 1e-5)]);
  assert.equal(sent.length, 4);
  assert.equal(answer.kind, 'proposal');
  assert.match(answer.message, /Not in this circuit, although you asked: the 100 nF capacitor\./);
});

test('parts the request rules out are not demanded', async () => {
  const { sent } = await ask('A 555 blinking an LED, without a motor, no relay, 1 kΩ on the LED', [blinker(1000, 1000, 1e-5)]);
  assert.equal(sent.length, 1);
});

test('measured behaviour goes back to the AI as the reason', async () => {
  const first = await ask(turn, [blinker(4700, 4700, 1e-4, [supply])]);
  const { sent } = await ask(turn, [blinker(1000, 68000, 1e-5, [supply])], {
    previousProposal: { title: first.answer.title, parts: first.answer.parts }, measured: { hz: 1.02, duty: 67, wantHz: 1, wantDuty: 50 } });
  assert.match(sent[0].rejectedProposal.reason, /1\.02 Hz with 67 % duty.*asks for 1 Hz and 50 % duty/);
});

test('simulation measures a 67 % blinker as a miss and a 50 % one as a match', async () => {
  const want = check.targets(turn);
  assert.deepEqual({ ...want }, { hz: 1, duty: 50, vout: null });
  for (const [ra, rb, c, expected] of [[4700, 4700, 1e-4, true], [1000, 68000, 1e-5, false]]) {
    const { answer } = await ask(turn, [blinker(ra, rb, c, [supply])]);
    const { stop } = check.plan(answer.graph, want);
    assert.equal(stop, 4000000);
    const miss = check.judge(want, await simulate({ ...answer.graph, transientStopUs: stop }), stop);
    if (expected) { assert.ok(Math.abs(miss.duty - 67) <= 2, JSON.stringify(miss)); assert.ok(Math.abs(miss.hz - 1) < .1); }
    else assert.equal(miss, null, JSON.stringify(miss));
  }
});

test('a stated frequency with its own source is an input, not something to measure', () => {
  assert.equal(check.plan({ components: [{ type: 'vac' }] }, check.targets('50 Hz sine into a bridge')), null);
  assert.equal(check.targets('a voltage divider with two resistors'), null);
  assert.equal(check.targets('blink every 2 seconds').hz, .5);
  assert.equal(check.targets('a buck converter that converters 12v to 5v').vout, 5);
});

test('the page sends a miss back and shows the corrected circuit', async () => {
  const first = await ask(turn, [blinker(4700, 4700, 1e-4, [supply])]);
  const parse = g => g;
  let asked;
  const shown = await check.hold(turn, structuredClone(first.answer), { parse, run: simulate, again: async (prior, measured) => {
    asked = measured;
    return structuredClone((await ask(turn, [blinker(1000, 68000, 1e-5, [supply])], { previousProposal: prior, measured })).answer);
  } });
  assert.equal(asked.wantDuty, 50);
  assert.ok(Math.abs(asked.duty - 67) <= 2);
  assert.doesNotMatch(shown.message, /In simulation/);
  assert.equal(shown.graph.transientStopUs, 4000000);
});

test('a miss that stays is not offered for approval, and the reply says what was measured', async () => {
  const first = await ask(turn, [blinker(4700, 4700, 1e-4, [supply])]);
  let tries = 0;
  const shown = await check.hold(turn, structuredClone(first.answer), { parse: g => g, run: simulate,
    again: async () => { tries++; return structuredClone(first.answer); } });
  assert.equal(tries, 2);
  assert.equal(shown.kind, 'clarify');
  assert.equal(shown.graph, undefined);
  assert.match(shown.message, /my best attempt switched at 1\.0\d? Hz with 6\d % duty, so I haven/);
});

const converter = parts => ({ kind: 'proposal', message: 'A converter.', title: 'Buck', parts });
const drive = high => ({ ...part('pulse', 12, ['GATE', '0']), pulsePeriodUs: 200, pulseHighUs: high });
const output = [part('capacitor', 2.2e-4, ['VOUT', '0']), part('resistor', 5, ['VOUT', '0'])];
// What the AI really sent for "12 V to 5 V": the switch on the low side.
const notABuck = converter([part('vdc', 12, ['VIN', '0']), drive(100), part('nmos', 0, ['VOUT', 'GATE', '0']),
  part('inductor', 1e-3, ['VIN', 'VOUT']), part('schottky', 0, ['VOUT', 'VIN']), ...output]);
const buck = converter([part('vdc', 12, ['VIN', '0']), drive(112), part('pmos', 0, ['SW', 'GATE', 'VIN']),
  part('schottky', 0, ['0', 'SW']), part('inductor', 1e-3, ['SW', 'VOUT']), ...output]);

test('a buck that does not give 5 V goes back, and only the one that does is offered', async () => {
  const request = 'Design a buck converter that converts 12 V to 5 V';
  const first = await ask(request, [notABuck]);
  let measured, reason;
  const shown = await check.hold(request, structuredClone(first.answer), { parse: g => g, run: simulate, again: async (prior, m) => {
    measured = m;
    const next = await ask(request, [buck], { previousProposal: prior, measured: m });
    reason = next.sent[0].rejectedProposal.reason;
    return structuredClone(next.answer);
  } });
  assert.equal(measured.wantVout, 5);
  assert.ok(Math.abs(measured.vout - 5) > 1, JSON.stringify(measured));
  assert.match(reason, /the output measured .* V.*asks for 5 V/);
  assert.equal(shown.kind, 'proposal');
  assert.equal(shown.graph.transientStopUs, 20000);
});

test('a balanced two-transistor blinker is reported unchecked, not refused', async () => {
  const parts = [part('battery', 9, ['VCC', '0']), part('resistor', 4700, ['VCC', 'A']), part('resistor', 4700, ['VCC', 'B']),
    part('resistor', 10000, ['VCC', 'BA']), part('resistor', 10000, ['VCC', 'BB']), part('npn', 0, ['A', 'BA', '0']), part('npn', 0, ['B', 'BB', '0']),
    part('capacitor', 2.2e-5, ['A', 'BB']), part('capacitor', 2.2e-5, ['B', 'BA'])];
  const request = 'A two transistor astable that switches at 2 Hz';
  const first = await ask(request, [{ kind: 'proposal', message: 'Astable.', title: 'Astable', parts }]);
  const shown = await check.hold(request, structuredClone(first.answer), { parse: g => g, run: simulate, again: async () => assert.fail('nothing to correct') });
  assert.equal(shown.kind, 'proposal');
  assert.match(shown.message, /couldn.t check 2 Hz/);
});

test('a buck with its catch diode on the output goes back before it is ever shown', async () => {
  const wrong = converter([part('vdc', 12, ['VIN', '0']), drive(112), part('pmos', 0, ['SW', 'GATE', 'VIN']),
    part('schottky', 0, ['0', 'VOUT']), part('inductor', 1e-3, ['SW', 'VOUT']), ...output]);
  const { answer, sent } = await ask('Design a buck converter that converts 12 V to 5 V', [wrong, buck]);
  assert.match(sent[1].rejectedProposal.reason, /anode 0, cathode SW/);
  assert.equal(answer.kind, 'proposal');
});
