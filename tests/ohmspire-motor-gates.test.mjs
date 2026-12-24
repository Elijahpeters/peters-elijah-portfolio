// The AI's part list covers the motor and logic gates the editor offers: its
// proposals pass the worker checks and then draw and simulate in Studio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { ohmspireApi } from '../worker/ohmspire-api.js';

const assets = new URL('../public/ohmspire/assets/engine/', import.meta.url);
const file = name => readFileSync(new URL(name, assets));
const ground = { ref: 'GND', type: 'ground', value: '0 V', pins: { REF: '0' } };

async function boot() {
  const inbox = [];
  const allowed = new Set(['./ngspice.js', './series-rl.js', './simulation-profile.js']);
  const scope = vm.createContext({
    console, crypto, TextEncoder, TextDecoder, URL, performance, structuredClone,
    WorkerGlobalScope: class {}, location: { href: 'http://localhost/series-worker.js' },
    postMessage: m => inbox.push(m),
    fetch: async name => { assert.equal(name, './ngspice.wasm'); return { ok: true, arrayBuffer: async () => Uint8Array.from(file(name)).buffer }; },
    importScripts: (...names) => names.forEach(n => { assert.ok(allowed.has(n)); vm.runInContext(file(n).toString(), scope, { filename: n }); }),
  });
  scope.self = scope;
  vm.runInContext(file('series-worker.js').toString(), scope);
  for (let n = 0; n < 100 && !inbox.length; n++) await new Promise(r => setTimeout(r, 20));
  assert.equal(inbox.shift()?.ready, true);
  for (const f of ['netlist-input.js', 'compiler-symbols.js', 'browser-compiler.js', 'auto-layout.js', 'fixture-policy.js', 'graph-admission.js'])
    vm.runInContext(file(f).toString(), scope, { filename: f });
  const admit = scope.createSchematicGraphAdmission(scope.reviewPolicy.symbols).admit;
  return async function check(raw) {
    const graph = scope.ohmspireCircuitInput.parseGraph(raw);
    const candidate = scope.ohmspireAutoLayout(graph, scope.ohmspireCompilerSymbols, scope.ohmspireCompile, performance.now() + 8000, 1500, 1)[0];
    assert.ok(candidate, raw.title + ': a layout fits');
    admit(candidate.project);
    const profile = scope.resolveStudioSimulation(graph);
    assert.ok(profile, raw.title + ': a qualified analysis');
    const deckHash = createHash('sha256').update(profile.makeDeck()).digest('hex');
    await scope.onmessage({ data: { graph, revision: 'e'.repeat(64), runId: 1, profileId: profile.id, deckHash } });
    const out = inbox.shift();
    assert.equal(out.error, undefined, raw.title);
    assert.equal(out.version, 'ngspice-47');
    return {
      profile,
      time: out.probe.time, out,
      net: n => out.probe.columns['s' + profile.probes.nets[n]],
      cur: (ref, i = 0) => out.probe.columns['s' + profile.probes.parts[ref].currents[i]],
    };
  };
}

const part = (type, value, terminals) => ({ type, ref: null, value, terminals, mpn: null, settings: [] });
async function ask(prompt, ...replies) {
  const calls = [], real = globalThis.fetch, quiet = console.log;
  const wrap = r => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ unmodeledDevice: null, requiredMpns: [], transientStopUs: null, timingBindings: [], unsupported: null, ...r }) } }], usage: {} }));
  globalThis.fetch = async (url, init) => { calls.push(JSON.parse(init.body)); return wrap(replies.shift()); };
  console.log = () => {};
  try {
    const res = await ohmspireApi(new Request('https://x.test/_preview/ask', { method: 'POST', headers: { origin: 'https://x.test', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: JSON.stringify({ turns: [prompt] }) }), { GROQ_API_KEY: 'mock', OHMSPIRE_BACKOFF_MS: '0', OHMSPIRE_JITTER_MS: '0' });
    return { calls, answer: JSON.parse((await res.text()).trim().split('\n').at(-1)).answer };
  } finally { globalThis.fetch = real; console.log = quiet; }
}
const proposal = (title, parts) => ({ kind: 'proposal', message: 'Review this circuit.', title, parts });
const motor = [part('battery', 12, ['VIN', '0']), part('motor', 0, ['VIN', '0']), part('ecap', 1e-4, ['VIN', '0'])];

test('a motor on a 12 V battery with a capacitor is proposed, drawn and simulated', { timeout: 60000 }, async () => {
  const { calls, answer } = await ask('A motor with a 12 V battery and a capacitor to keep the voltage steady', proposal('Battery motor', motor));
  assert.equal(calls.length, 1);
  assert.equal(answer.kind, 'proposal');
  const check = await boot();
  const r = await check(answer.graph);
  assert.ok(r.cur(answer.parts.find(p => p.type === 'motor').ref).at(-1) > 0);
});

test('every gate type draws and simulates from a proposal', { timeout: 120000 }, async () => {
  const check = await boot();
  for (const type of ['and', 'or', 'nand', 'nor', 'xor', 'not', 'schmitt']) {
    const two = !['not', 'schmitt'].includes(type);
    const parts = [part('vdc', 5, ['VCC', '0']), part('pulse', 5, ['A', '0']), ...(two ? [part('vdc', 5, ['B', '0'])] : []),
      part(type, 0, two ? ['A', 'B', 'Y', 'VCC', '0'] : ['A', 'Y', 'VCC', '0']), part('resistor', 10000, ['Y', '0'])];
    const { answer } = await ask('Show me a ' + type + ' gate', proposal(type + ' gate', parts));
    assert.equal(answer.kind, 'proposal', type + ': ' + answer.message);
    await check(answer.graph);
  }
});

test('the chat no longer declines a motor, and a servo motor still is', async () => {
  const refuse = item => ({ kind: 'unsupported', message: 'No.', title: null, parts: null, unsupported: { items: [item], why: 'part_type', alternative: null } });
  const first = await ask('Drive a motor from 12 V', refuse('motor'), proposal('Battery motor', motor));
  assert.equal(first.calls.length, 2);
  assert.equal(first.answer.kind, 'proposal');
  const servo = await ask('Drive a servo motor from 5 V', refuse('servo motor'));
  assert.equal(servo.answer.kind, 'unsupported');
});

test('a parts catalog question gets the whole list, a design question does not', async () => {
  const short = { kind: 'chat', message: 'Diodes: 1N4148.', title: null, parts: null };
  for (const q of ["Can't you check the part catalog", 'What parts do you have?', 'Which components can you draw?']) {
    const { answer } = await ask(q, short);
    assert.match(answer.message, /motor/, q);
  }
  for (const q of ['What parts are in this circuit?', 'What components do I need for a buzzer alarm?']) {
    const { answer } = await ask(q, short);
    assert.equal(answer.message, 'Diodes: 1N4148.', q);
  }
});

const src = readFileSync(new URL('../worker/ohmspire-api.js', import.meta.url), 'utf8');

test('every part type in the editor palette is one the AI may propose', () => {
  const ui = readFileSync(new URL('../public/ohmspire/assets/ui.js', import.meta.url), 'utf8');
  const palette = [...ui.match(/const groups=\[\[[\s\S]*?\]\]\];/)[0].matchAll(/'([a-z0-9]+)'/g)].map(m => m[1]).filter(t => t !== 'ground');
  const table = src.slice(src.indexOf('const partKinds='), src.indexOf('const typesAllowed='));
  const offered = [...table.matchAll(/(?:^|\n) ([a-z0-9]+):\{pins/g)].map(m => m[1]);
  assert.ok(palette.length > 30);
  assert.deepEqual(palette.filter(t => !offered.includes(t)), []);
});
