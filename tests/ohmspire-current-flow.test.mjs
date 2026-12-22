// Current-flow dots on the drawn schematic: every wire run's current must come
// from the ngspice run, obey Kirchhoff's current law and point the right way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const assets = new URL('../public/ohmspire/assets/engine/', import.meta.url);
const file = name => readFileSync(new URL(name, assets));
const ground = { ref: 'GND', type: 'ground', value: '0 V', pins: { REF: '0' } };

// Just enough of an SVG element for the three queries current-flow.js makes.
function fakeSvg(text) {
  const group = name => { const i = text.indexOf('<g class="' + name + '"'); return text.slice(i, text.indexOf('</g>', i)); };
  const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
  const node = tag => { const a = attrs(tag); return { getAttribute: k => a[k] ?? null, dataset: { wire: a['data-wire'], ref: a['data-ref'] } }; };
  return { querySelectorAll(sel) {
    if (sel.startsWith('.ss-symbols')) return [...text.matchAll(/<g data-ref="[^"]*"[^>]*>/g)].map(m => node(m[0]));
    const kind = sel.includes('> line') ? 'line' : 'path';
    return [...group('ss-wires').matchAll(new RegExp('<' + kind + '\\b[^>]*data-wire="[^"]*"[^>]*>', 'g'))].map(m => node(m[0]));
  } };
}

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
  for (const f of ['netlist-input.js', 'compiler-symbols.js', 'browser-compiler.js', 'auto-layout.js', 'fixture-policy.js', 'current-flow.js'])
    vm.runInContext(file(f).toString(), scope, { filename: f });
  return Object.assign(async function flows(raw) {
    const graph = scope.ohmspireCircuitInput.parseGraph(raw);
    const candidate = scope.ohmspireAutoLayout(graph, scope.ohmspireCompilerSymbols, scope.ohmspireCompile, performance.now() + 8000, 1500, 1)[0];
    assert.ok(candidate, raw.title + ': a layout fits');
    const profile = scope.resolveStudioSimulation(graph);
    const deckHash = createHash('sha256').update(profile.makeDeck()).digest('hex');
    await scope.onmessage({ data: { graph, revision: 'f'.repeat(64), runId: 1, profileId: profile.id, deckHash } });
    const out = inbox.shift();
    assert.equal(out.error, undefined, raw.title);
    assert.equal(out.version, 'ngspice-47');
    return scope.studioCurrentFlowRuns(fakeSvg(candidate.svg), graph, scope.reviewPolicy.symbols, profile.probes, out.probe);
  }, { scope });
}

test('current flow follows the simulated currents', { timeout: 60000 }, async () => {
  const flows = await boot();
  // 10 V across 1 kΩ + 1 kΩ: 5 mA in every wire that carries current, leaving
  // the source's + pin and coming back into its − pin.
  let runs = await flows({ title: 'Divider', components: [
    { ref: 'V1', type: 'vdc', value: '10 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'VIN', two: 'MID' } },
    { ref: 'R2', type: 'resistor', value: '1 kΩ', pins: { one: 'MID', two: '0' } }, ground] });
  assert.deepEqual([...new Set(runs.map(r => r.net))].sort(), ['0', 'MID', 'VIN']);
  for (const r of runs) { const i = Math.abs(r.flow.at(-1)); assert.ok(i < 1e-9 || Math.abs(i - 5e-3) < 1e-5, r.net + ' ' + i); }
  const plus = runs.find(r => r.net === 'VIN');
  assert.ok(plus.flow.at(-1) > 0, 'current leaves the + pin along VIN');

  // Bridge rectifier into a capacitor and lamp: the AC side reverses every half
  // cycle, and a wire that hops over another net still counts as one wire.
  runs = await flows({ title: 'Bridge', components: [
    { ref: 'V1', type: 'vac', value: '12 V peak', sineHz: 50, pins: { P: 'AC1', N: 'AC2' } },
    { ref: 'D1', type: 'bridge', value: 'Bridge rectifier', pins: { AC1: 'AC1', AC2: 'AC2', P: 'VDC', N: '0' } },
    { ref: 'C1', type: 'ecap', value: '1000 µF', pins: { one: 'VDC', two: '0' } },
    { ref: 'LP1', type: 'lamp', value: '12 V 2 W', pins: { one: 'VDC', two: '0' } }, ground] });
  assert.deepEqual([...new Set(runs.map(r => r.net))].sort(), ['0', 'AC1', 'AC2', 'VDC']);
  const ac = runs.find(r => r.net === 'AC1');
  assert.ok(ac.flow.some(x => x > 1e-3) && ac.flow.some(x => x < -1e-3), 'AC current reverses');

  // A relay's coil and contacts both carry dots; the lamp's 1/6 A flows through NO.
  runs = await flows({ title: 'Relay', components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'K1', type: 'relay', value: '12 V relay', pins: { COIL1: 'VCC', COIL2: '0', COM: 'VCC', NO: 'L', NC: 'N' } },
    { ref: 'LP1', type: 'lamp', value: '12 V 2 W', pins: { one: 'L', two: '0' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'N', two: '0' } }, ground] });
  assert.deepEqual([...new Set(runs.map(r => r.net))].sort(), ['0', 'L', 'N', 'VCC']);
  const lamp = Math.max(...runs.filter(r => r.net === 'L').map(r => Math.abs(r.flow.at(-1))));
  assert.ok(Math.abs(lamp - 2 / 12) < 2e-3, 'lamp current ' + lamp);

  // The idealised op-amp has no supply pins: its inputs draw nothing and its
  // output current returns through ground inside the model, so the ground
  // symbol takes it back.
  runs = await flows({ title: 'Follower', components: [
    { ref: 'V1', type: 'vdc', value: '2 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'U1', type: 'opamp', value: 'Ideal op-amp', pins: { INP: 'VIN', INN: 'OUT', OUT: 'OUT' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'OUT', two: '0' } }, ground] });
  assert.deepEqual([...new Set(runs.map(r => r.net))].sort(), ['0', 'OUT', 'VIN']);
  const out = Math.max(...runs.filter(r => r.net === 'OUT').map(r => Math.abs(r.flow.at(-1))));
  assert.ok(Math.abs(out - 0.002) < 1e-5, 'output feeds 2 mA into R1: ' + out);
  assert.ok(runs.filter(r => r.net === 'VIN').every(r => Math.abs(r.flow.at(-1)) < 1e-9), 'the + input draws nothing');
  // Speed depends on the current alone: ten times the current moves twice as fast.
  assert.ok(Math.abs(flows.scope.studioFlowSpeed(0.01) / flows.scope.studioFlowSpeed(0.001) - 2) < 0.01);
  assert.equal(flows.scope.studioFlowSpeed(-0.001), flows.scope.studioFlowSpeed(0.001));
});

test('current flow reaches motors and logic gates, and follows each current on its own scale', { timeout: 60000 }, async () => {
  const flows = await boot();
  // A NOT gate lighting an LED: while its output is high the current comes in on VCC;
  // once the input goes high the output is low and nothing flows.
  let runs = await flows({ title: 'NOT gate LED', components: [
    { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'V2', type: 'pulse', value: '0 to 5 V', pins: { P: 'IN', N: '0' } },
    { ref: 'U1', type: 'not', value: 'SN74LVC1G04', pins: { A: 'IN', GND: '0', Y: 'Y', VCC: 'VCC' } },
    { ref: 'R1', type: 'resistor', value: '330 Ω', pins: { one: 'Y', two: 'L' } },
    { ref: 'D1', type: 'led', value: 'LED', pins: { A: 'L', K: '0' } }, ground] });
  assert.deepEqual([...new Set(runs.map(r => r.net))].sort(), ['0', 'IN', 'L', 'VCC', 'Y']);
  const vcc = runs.filter(r => r.net === 'VCC'), y = runs.filter(r => r.net === 'Y');
  const lit = Math.max(...y.map(r => Math.abs(r.flow[50]))), dark = Math.max(...y.map(r => Math.abs(r.flow.at(-1))));
  assert.ok(lit > 5e-3 && dark < 1e-6, 'LED current ' + lit + ' then ' + dark);
  assert.ok(Math.abs(Math.max(...vcc.map(r => Math.abs(r.flow[50]))) - lit) < 1e-5, 'a high output draws its current from VCC');
  assert.ok(runs.filter(r => r.net === 'IN').every(r => r.flow.every(x => Math.abs(x) < 1e-9)), 'the input draws nothing');
  runs = await flows({ title: 'Motor run', components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'A', N: '0' } },
    { ref: 'M1', type: 'motor', value: '12 V motor', pins: { P: 'A', N: '0' } }, ground] });
  assert.deepEqual([...new Set(runs.map(r => r.net))].sort(), ['0', 'A']);
  // Same circuit, ten times the resistance: the current is a tenth, so the dots move at half speed.
  const speed = async r => { const rs = await flows({ title: 'Lamp ' + r, components: [
    { ref: 'V1', type: 'vdc', value: '10 V', pins: { P: 'A', N: '0' } },
    { ref: 'R1', type: 'resistor', value: r, pins: { one: 'A', two: '0' } }, ground] });
    return flows.scope.studioFlowSpeed(Math.max(...rs.map(x => Math.abs(x.flow.at(-1))))); };
  const [s1, s10] = [await speed('1 kΩ'), await speed('10 kΩ')];
  assert.ok(Math.abs(s1 / s10 - 2) < 0.01, `1 kΩ ${s1}/s against 10 kΩ ${s10}/s`);
});
