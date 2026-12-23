// Part types added after the first eleven: each one goes through the real
// Studio path (graph reader, automatic layout and compiler, admission check,
// simulation profile) and runs in the shipped ngspice 47 WASM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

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

test('batch 1: LED, Zener and PNP draw, pass admission and simulate in ngspice 47', { timeout: 60000 }, async t => {
  const check = await boot();
  let r = await check({ title: 'LED check', components: [
    { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '300 Ω', pins: { one: 'VIN', two: 'A' } },
    { ref: 'D1', type: 'led', value: 'LED', pins: { A: 'A', K: '0' } }, ground] });
  const vf = r.net('A').at(-1), led = r.cur('D1').at(-1);
  assert.ok(vf > 1.8 && vf < 2.1 && led > 0.009 && led < 0.011, 'LED Vf=' + vf + ' I=' + led);
  assert.match(r.profile.note, /generic red LED/);
  t.diagnostic(`LED: ${vf.toFixed(3)} V at ${(led * 1e3).toFixed(2)} mA`);

  r = await check({ title: 'Zener regulator', components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'VIN', two: 'VOUT' } },
    { ref: 'DZ1', type: 'zener', value: '5.1 V Zener', pins: { A: '0', K: 'VOUT' } }, ground] });
  const vz = r.net('VOUT').at(-1);
  assert.ok(vz > 5.0 && vz < 5.3, 'Zener VOUT=' + vz);
  t.diagnostic(`Zener 5.1 V: VOUT ${vz.toFixed(3)} V from 12 V through 1 kΩ`);

  r = await check({ title: 'Zener below breakdown', components: [
    { ref: 'V1', type: 'vdc', value: '9 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'VIN', two: 'VOUT' } },
    { ref: 'R2', type: 'resistor', value: '10 kΩ', pins: { one: 'VOUT', two: '0' } },
    { ref: 'DZ1', type: 'zener', value: '12 V Zener', pins: { A: '0', K: 'VOUT' } }, ground] });
  assert.ok(Math.abs(r.net('VOUT').at(-1) - 90 / 11) < 0.05);

  r = await check({ title: 'PNP gain', components: [
    { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'Q1', type: 'pnp', value: 'PNP BJT', pins: { C: 'COL', B: 'BASE', E: 'VCC' } },
    { ref: 'RB', type: 'resistor', value: '470 kΩ', pins: { one: 'BASE', two: '0' } },
    { ref: 'RC', type: 'resistor', value: '1 kΩ', pins: { one: 'COL', two: '0' } }, ground] });
  const ic = r.cur('Q1', 0).at(-1), ib = r.cur('Q1', 1).at(-1);
  assert.ok(ic < 0 && ib < 0 && ic / ib > 100 && ic / ib < 200, 'PNP Ic=' + ic + ' Ib=' + ib);
  t.diagnostic(`PNP: Ic ${(ic * 1e3).toFixed(3)} mA, beta ${(ic / ib).toFixed(1)}`);

  r = await check({ title: 'PNP switch', components: [
    { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'V2', type: 'pulse', value: '0 to 5 V', pins: { P: 'DRV', N: '0' }, pulseHighUs: 1000, pulsePeriodUs: 2000 },
    { ref: 'RB', type: 'resistor', value: '4.7 kΩ', pins: { one: 'DRV', two: 'BASE' } },
    { ref: 'Q1', type: 'pnp', value: 'PNP BJT', pins: { C: 'OUT', B: 'BASE', E: 'VCC' } },
    { ref: 'RL', type: 'resistor', value: '1 kΩ', pins: { one: 'OUT', two: '0' } }, ground] });
  const out = r.net('OUT');
  assert.ok(Math.max(...out) > 4.7 && Math.min(...out) < 0.05);
});

test('batch 1: netlist import reads LED, generic Zener and PNP lines', () => {
  const scope = vm.createContext({});
  vm.runInContext(file('netlist-input.js').toString(), scope);
  const { graph } = scope.ohmspireCircuitInput.parseNetlist('* t\nV1 in 0 12\nR1 in out 1k\nD1 0 out DZ5V1\nD2 out x DLED\nR2 x 0 1k\nQ1 c b in QPNP\nR3 b 0 100k\nR4 c 0 1k\n.end');
  const by = ref => graph.components.find(p => p.ref === ref);
  assert.equal(by('D1').type, 'zener'); assert.equal(by('D1').value, '5.1 V Zener');
  assert.equal(by('D2').type, 'led'); assert.equal(by('Q1').type, 'pnp');
  assert.throws(() => scope.ohmspireCircuitInput.parseNetlist('V1 in 0 5\nR1 in a 1k\nD1 a 0 DZ45\n.end'), /1.8 to 30 V/);
});

test('batch 2: switch, potentiometer and current source draw, pass admission and simulate in ngspice 47', { timeout: 60000 }, async t => {
  const check = await boot();
  const at = (r, net, s, time) => { const i = time.findIndex(x => x >= s); return r.net(net)[i]; };
  let r = await check({ title: 'Switched RC', components: [
    { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'S1', type: 'switch', value: 'Closes at 2 ms', pins: { one: 'VIN', two: 'A' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'A', two: 'VOUT' } },
    { ref: 'C1', type: 'capacitor', value: '1 µF', pins: { one: 'VOUT', two: '0' } }, ground] });
  const time = r.time;
  assert.ok(Math.abs(at(r, 'VOUT', 0.0019, time)) < 0.01, 'no charge before the switch closes');
  const tau = at(r, 'VOUT', 0.003, time);
  assert.ok(Math.abs(tau - 5 * (1 - Math.exp(-1))) < 0.1, 'one time constant after closing: ' + tau);
  assert.match(r.profile.note, /S1: closes at 2 ms/);
  t.diagnostic(`Switch: VOUT ${tau.toFixed(3)} V one time constant after it closes at 2 ms`);

  r = await check({ title: 'Opening switch', components: [
    { ref: 'V1', type: 'vdc', value: '10 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'S1', type: 'switch', value: 'Opens at 1 ms', pins: { one: 'VIN', two: 'VOUT' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'VOUT', two: '0' } }, ground] });
  assert.ok(r.net('VOUT')[0] > 9.99 && r.net('VOUT').at(-1) < 0.01);
  assert.ok(Math.abs(r.cur('S1')[0] - 0.01) < 1e-5);

  r = await check({ title: 'Pot divider', components: [
    { ref: 'V1', type: 'vdc', value: '10 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'RV1', type: 'pot', value: '10 kΩ at 25%', pins: { one: 'VIN', W: 'WIPER', two: '0' } },
    { ref: 'R1', type: 'resistor', value: '100 kΩ', pins: { one: 'WIPER', two: '0' } }, ground] });
  const lower = 7500 * 1e5 / (7500 + 1e5), wiper = r.net('WIPER').at(-1);
  assert.ok(Math.abs(wiper - 10 * lower / (2500 + lower)) < 1e-3, 'wiper ' + wiper);
  t.diagnostic(`Pot: wiper ${wiper.toFixed(4)} V at 25% of 10 kΩ with a 100 kΩ load`);

  r = await check({ title: 'Current source', components: [
    { ref: 'I1', type: 'isrc', value: '1 mA', pins: { P: 'VOUT', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '2.2 kΩ', pins: { one: 'VOUT', two: '0' } }, ground] });
  assert.ok(Math.abs(r.net('VOUT').at(-1) - 2.2) < 1e-3 && Math.abs(r.cur('I1').at(-1) - 1e-3) < 1e-6);
  t.diagnostic(`Current source: 1 mA into 2.2 kΩ gives ${r.net('VOUT').at(-1).toFixed(4)} V`);
});

test('batch 2: netlist import reads a DC current source with SPICE polarity', () => {
  const scope = vm.createContext({});
  vm.runInContext(file('netlist-input.js').toString(), scope);
  const { graph } = scope.ohmspireCircuitInput.parseNetlist('* t\nI1 0 out DC 2m\nR1 out 0 1k\n.end');
  const i1 = graph.components.find(p => p.ref === 'I1');
  assert.equal(i1.type, 'isrc'); assert.equal(i1.value, '2 mA'); assert.equal(i1.pins.P, 'OUT'); assert.equal(i1.pins.N, '0');
  assert.throws(() => scope.ohmspireCircuitInput.parseNetlist('I1 0 out PULSE(0 1m 0 1n 1n 1m 2m)\nR1 out 0 1k\n.end'), /DC current sources only/);
});

test('batch 3: JFETs, ideal op-amp and transformer draw, pass admission and simulate in ngspice 47', { timeout: 90000 }, async t => {
  const check = await boot();
  const late = a => a.slice(Math.floor(a.length / 2));
  for (const [type, gate, src] of [['njfet', '0', 'SRC'], ['pjfet', 'VG', 'SRC']]) {
    const on = await check({ title: type + ' on', components: type === 'njfet' ? [
      { ref: 'V1', type: 'vdc', value: '10 V', pins: { P: 'VDD', N: '0' } },
      { ref: 'RD', type: 'resistor', value: '100 Ω', pins: { one: 'VDD', two: 'D' } },
      { ref: 'J1', type, value: 'N-channel JFET', pins: { D: 'D', G: '0', S: 'SRC' } },
      { ref: 'RS', type: 'resistor', value: '1 Ω', pins: { one: 'SRC', two: '0' } }, ground] : [
      { ref: 'V1', type: 'vdc', value: '10 V', pins: { P: 'VG', N: '0' } },
      { ref: 'RS', type: 'resistor', value: '1 Ω', pins: { one: 'VG', two: 'SRC' } },
      { ref: 'J1', type, value: 'P-channel JFET', pins: { D: 'D', G: 'VG', S: 'SRC' } },
      { ref: 'RD', type: 'resistor', value: '100 Ω', pins: { one: 'D', two: '0' } }, ground] });
    const id = Math.abs(on.cur('J1').at(-1));
    assert.ok(id > 4.5e-3 && id < 5.8e-3, type + ' Idss=' + id);
    t.diagnostic(`${type}: ${(id * 1e3).toFixed(3)} mA with the gate at the source`);
  }
  let r = await check({ title: 'Inverting amp', components: [
    { ref: 'V1', type: 'vac', value: '100 mV peak', sineHz: 1000, pins: { P: 'VIN', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'VIN', two: 'INV' } },
    { ref: 'R2', type: 'resistor', value: '10 kΩ', pins: { one: 'INV', two: 'VOUT' } },
    { ref: 'U1', type: 'opamp', value: 'Ideal op-amp', pins: { INP: '0', INN: 'INV', OUT: 'VOUT' } }, ground] });
  const hi = Math.max(...late(r.net('VOUT'))), lo = Math.min(...late(r.net('VOUT')));
  assert.ok(Math.abs(hi - 1) < 0.02 && Math.abs(lo + 1) < 0.02, 'inverting gain ' + hi + ' ' + lo);
  assert.match(r.profile.note, /idealised op-amp/);
  t.diagnostic(`Op-amp: inverting gain of 10 gives ${lo.toFixed(3)} to ${hi.toFixed(3)} V`);
  r = await check({ title: 'Follower', components: [
    { ref: 'V1', type: 'vdc', value: '3.3 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'U1', type: 'opamp', value: 'Ideal op-amp', pins: { INP: 'VIN', INN: 'VOUT', OUT: 'VOUT' } },
    { ref: 'RL', type: 'resistor', value: '100 Ω', pins: { one: 'VOUT', two: '0' } }, ground] });
  assert.ok(Math.abs(r.net('VOUT').at(-1) - 3.3) < 1e-3 && Math.abs(r.cur('U1').at(-1) - 0.033) < 1e-4);
  r = await check({ title: 'Step down', components: [
    { ref: 'V1', type: 'vac', value: '24 V peak', pins: { P: 'AC1', N: '0' } },
    { ref: 'T1', type: 'xfmr', value: '10:1', pins: { P1: 'AC1', P2: '0', S1: 'SEC', S2: 'SEC2' } },
    { ref: 'RL', type: 'resistor', value: '100 Ω', pins: { one: 'SEC', two: 'SEC2' } }, ground] });
  const sec = r.net('SEC').map((v, i) => v - r.net('SEC2')[i]), peak = Math.max(...late(sec));
  assert.ok(peak > 2.3 && peak < 2.42, '10:1 secondary peak ' + peak);
  t.diagnostic(`Transformer 10:1: ${peak.toFixed(3)} V peak from 24 V peak into 100 Ω`);
  r = await check({ title: 'Shared ground', components: [
    { ref: 'V1', type: 'vac', value: '5 V peak', sineHz: 1000, pins: { P: 'AC1', N: '0' } },
    { ref: 'T1', type: 'xfmr', value: '1:2', pins: { P1: 'AC1', P2: '0', S1: 'SEC', S2: '0' } },
    { ref: 'RL', type: 'resistor', value: '10 kΩ', pins: { one: 'SEC', two: '0' } }, ground] });
  const up = Math.max(...late(r.net('SEC')));
  assert.ok(up > 9.7 && up < 10.1, '1:2 secondary peak ' + up);
});

test('batch 3: shared pins are allowed only where the part uses them', () => {
  const scope = vm.createContext({});
  vm.runInContext(file('netlist-input.js').toString(), scope);
  const { graph } = scope.ohmspireCircuitInput.parseNetlist('* t\nV1 vdd 0 12\nJ1 vdd 0 s JNGEN\nR1 s 0 1k\nJ2 vdd 0 x JPGEN\nR2 x 0 1k\n.end');
  assert.equal(graph.components.find(p => p.ref === 'J1').type, 'njfet');
  assert.equal(graph.components.find(p => p.ref === 'J2').type, 'pjfet');
  const sim = vm.createContext({ crypto, TextEncoder });
  for (const f of ['series-rl.js', 'simulation-profile.js']) vm.runInContext(file(f).toString(), sim);
  const graph2 = comps => ({ schema: 1, title: 'Pins', mode: 'schematic-only', components: [...comps, { ref: 'GND', type: 'ground', value: '0 V', pins: { REF: '0' } }] });
  const src = { ref: 'V1', type: 'vac', value: '5 V peak', pins: { P: 'A', N: '0' } }, load = { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'B', two: '0' } };
  assert.ok(sim.resolveStudioSimulation(graph2([src, load, { ref: 'T1', type: 'xfmr', value: '2:1', pins: { P1: 'A', P2: '0', S1: 'B', S2: '0' } }])));
  assert.equal(sim.resolveStudioSimulation(graph2([src, load, { ref: 'T1', type: 'xfmr', value: '2:1', pins: { P1: 'A', P2: 'A', S1: 'B', S2: '0' } }])), null);
  assert.equal(sim.resolveStudioSimulation(graph2([src, load, { ref: 'U1', type: 'opamp', value: 'Ideal op-amp', pins: { INP: 'A', INN: 'A', OUT: 'B' } }])), null);
});

test('batch 4: push buttons, SPDT and DPDT change state more than once in ngspice 47', { timeout: 90000 }, async t => {
  const check = await boot();
  const src = { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VIN', N: '0' } };
  const load = { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'VOUT', two: '0' } };
  const at = (r, net, s) => r.net(net)[r.time.findIndex(x => x >= s)];
  for (const [type, value, expect] of [
    ['switch', 'Closed 2-5 ms', [0, 5, 0]], ['pbno', 'Held 2-5 ms', [0, 5, 0]], ['pbnc', 'Held 2-5 ms', [5, 0, 5]], ['pbno', 'Released', [0, 0, 0]]]) {
    const r = await check({ title: type + ' window', components: [src, { ref: 'S1', type, value, pins: { one: 'VIN', two: 'VOUT' } }, load, ground] });
    const seen = [0.001, 0.003, 0.006].map(s => at(r, 'VOUT', s));
    seen.forEach((v, i) => assert.ok(Math.abs(v - expect[i]) < 0.01, `${type} ${value}: ${seen}`));
    t.diagnostic(`${type} "${value}": VOUT ${seen.map(v => v.toFixed(2)).join(' / ')} V at 1, 3 and 6 ms`);
  }
  let r = await check({ title: 'SPDT', components: [src,
    { ref: 'S1', type: 'spdt', value: 'At B 2-5 ms', pins: { COM: 'VIN', A: 'LA', B: 'LB' } },
    { ref: 'RA', type: 'resistor', value: '1 kΩ', pins: { one: 'LA', two: '0' } },
    { ref: 'RB', type: 'resistor', value: '1 kΩ', pins: { one: 'LB', two: '0' } }, ground] });
  for (const [s, a, b] of [[0.001, 5, 0], [0.003, 0, 5], [0.006, 5, 0]]) {
    assert.ok(Math.abs(at(r, 'LA', s) - a) < 0.01 && Math.abs(at(r, 'LB', s) - b) < 0.01, 'SPDT at ' + s);
  }
  r = await check({ title: 'DPDT reverse', components: [src,
    { ref: 'S1', type: 'dpdt', value: 'At B from 3 ms', pins: { COM1: 'M1', A1: 'VIN', B1: '0', COM2: 'M2', A2: '0', B2: 'VIN' } },
    { ref: 'RM', type: 'resistor', value: '100 Ω', pins: { one: 'M1', two: 'M2' } }, ground] });
  const across = s => at(r, 'M1', s) - at(r, 'M2', s);
  assert.ok(across(0.001) > 4.99 && across(0.005) < -4.99, 'DPDT reverses the load');
  t.diagnostic(`DPDT: load ${across(0.001).toFixed(3)} V before 3 ms, ${across(0.005).toFixed(3)} V after`);
});

test('live controls: a push button can be held for the whole run', () => {
  const sim = vm.createContext({ crypto, TextEncoder });
  for (const f of ['series-rl.js', 'simulation-profile.js']) vm.runInContext(file(f).toString(), sim);
  const graph = value => ({ schema: 1, title: 'Held', mode: 'schematic-only', components: [
    { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'S1', type: 'pbno', value, pins: { one: 'VIN', two: 'VOUT' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'VOUT', two: '0' } },
    { ref: 'GND', type: 'ground', value: '0 V', pins: { REF: '0' } }] });
  const held = sim.resolveStudioSimulation(graph('Held'));
  assert.ok(held, 'Held is a valid push button value');
  assert.match(held.makeDeck(), /VCS1 XCS1 0 DC 1/);
  assert.match(sim.resolveStudioSimulation(graph('Released')).makeDeck(), /VCS1 XCS1 0 DC 0/);
  assert.equal(sim.resolveStudioSimulation(graph('Held for a bit')), null);
});

test('batch 5: battery, electrolytic capacitor, lamp and bridge rectifier draw, pass admission and simulate in ngspice 47', { timeout: 90000 }, async t => {
  const check = await boot();
  let r = await check({ title: 'Battery check', components: [
    { ref: 'BT1', type: 'battery', value: '9 V', pins: { P: 'VB', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'VB', two: '0' } }, ground] });
  assert.ok(Math.abs(r.net('VB').at(-1) - 9) < 1e-6);
  assert.ok(Math.abs(Math.abs(r.cur('BT1').at(-1)) - 0.009) < 1e-6);
  r = await check({ title: 'Lamp check', components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'LP1', type: 'lamp', value: '12 V 6 W', pins: { one: 'VIN', two: '0' } }, ground] });
  // Rated point: 12 V across a 6 W lamp draws 0.5 A (24 Ω hot resistance).
  assert.ok(Math.abs(r.cur('LP1').at(-1) - 0.5) < 1e-4, 'lamp current ' + r.cur('LP1').at(-1));
  assert.match(r.profile.note, /LP1: lamp as its hot resistance, 24 Ω/);
  r = await check({ title: 'Electrolytic check', components: [
    { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'VIN', two: 'VC' } },
    { ref: 'C1', type: 'ecap', value: '10 µF', pins: { one: 'VC', two: '0' } }, ground] });
  const i = r.time.findIndex(x => x >= 0.01);
  assert.ok(Math.abs(r.net('VC')[i] - 5 * (1 - Math.exp(-1))) < 0.1, 'one time constant ' + r.net('VC')[i]);
  r = await check({ title: 'Bridge check', components: [
    { ref: 'V1', type: 'vac', value: '12 V peak', pins: { P: 'AC1', N: 'AC2' } },
    { ref: 'D1', type: 'bridge', value: 'Bridge rectifier', pins: { AC1: 'AC1', AC2: 'AC2', P: 'VOUT', N: '0' } },
    { ref: 'C1', type: 'ecap', value: '470 µF', pins: { one: 'VOUT', two: '0' } },
    { ref: 'RL', type: 'resistor', value: '1 kΩ', pins: { one: 'VOUT', two: '0' } }, ground] });
  const tail = r.net('VOUT').filter((_, k) => r.time[k] > r.time.at(-1) - 0.02);
  const hi = Math.max(...tail), lo = Math.min(...tail);
  assert.ok(hi > 10 && hi < 11.2 && hi - lo < 0.6, 'bridge output ' + lo + ' to ' + hi);
  assert.match(r.profile.note, /D1: bridge as four generic silicon diodes/);
  t.diagnostic('bridge output ' + lo.toFixed(2) + ' to ' + hi.toFixed(2) + ' V');
});

test('batch 5: lamp values outside the stated form or rating are refused', { timeout: 60000 }, async () => {
  const check = await boot();
  const lamp = v => ({ title: 'Lamp ' + v, components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'LP1', type: 'lamp', value: v, pins: { one: 'VIN', two: '0' } }, ground] });
  for (const bad of ['12 V', '6 W', '60 V 6 W', '12 V 0.01 W']) await assert.rejects(check(lamp(bad)), bad);
});

test('batch 6: a relay pulls in at 75% of its coil rating and drops out after release', { timeout: 60000 }, async t => {
  const check = await boot();
  let r = await check({ title: 'Relay switches a lamp', components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'S1', type: 'switch', value: 'Closes at 2 ms', pins: { one: 'VCC', two: 'C' } },
    { ref: 'K1', type: 'relay', value: '12 V relay', pins: { COIL1: 'C', COIL2: '0', COM: 'VCC', NO: 'L', NC: 'N' } },
    { ref: 'D1', type: 'diode', value: 'Silicon diode', pins: { A: '0', K: 'C' } },
    { ref: 'LP1', type: 'lamp', value: '12 V 2 W', pins: { one: 'L', two: '0' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'N', two: '0' } }, ground] });
  let L = r.net('L'), N = r.net('N');
  const at = s => r.time.findIndex(x => x >= s);
  assert.ok(L[at(0.001)] < 0.1 && N[at(0.001)] > 11.9, 'released: NC closed, NO open');
  assert.ok(L.at(-1) > 11.9 && N.at(-1) < 0.1, 'energised: NO closed, NC open');
  // 400 Ω coil with a 2 ms time constant reaches 9 V across it 2·ln 4 ms after the switch closes.
  const pull = r.time[L.findIndex(v => v > 6)];
  assert.ok(pull > 0.0045 && pull < 0.0051, 'pull-in at ' + pull);
  assert.match(r.profile.note, /generic 12 V relay, coil 400 Ω/);
  // The latch is probed so the drawing can follow it: 1 while released, 0 once pulled in.
  const state = r.profile.probes.parts.K1.state, latch = r.out.probe.columns['s' + state];
  assert.ok(latch[at(0.001)] > 0.9 && latch.at(-1) < 0.1, 'latch probe follows the contact');
  t.diagnostic(`12 V relay: pulls in at ${(pull * 1e3).toFixed(2)} ms, coil ${(r.cur('K1').at(-1) * 1e3).toFixed(1)} mA at the end`);

  r = await check({ title: 'Relay release', components: [
    { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'Q1', type: 'npn', value: 'NPN BJT', pins: { C: 'C', B: 'B', E: '0' } },
    { ref: 'V2', type: 'vdc', value: '5 V', pins: { P: 'D', N: '0' } },
    { ref: 'S1', type: 'switch', value: 'Closed 1-4 ms', pins: { one: 'D', two: 'X' } },
    { ref: 'RB', type: 'resistor', value: '1 kΩ', pins: { one: 'X', two: 'B' } },
    { ref: 'RBE', type: 'resistor', value: '10 kΩ', pins: { one: 'B', two: '0' } },
    { ref: 'K1', type: 'relay', value: '5 V relay', pins: { COIL1: 'VCC', COIL2: 'C', COM: 'VCC', NO: 'L', NC: 'N' } },
    { ref: 'D1', type: 'diode', value: 'Silicon diode', pins: { A: 'C', K: 'VCC' } },
    { ref: 'R1', type: 'resistor', value: '100 Ω', pins: { one: 'L', two: '0' } },
    { ref: 'R2', type: 'resistor', value: '100 Ω', pins: { one: 'N', two: '0' } }, ground] });
  L = r.net('L');
  const on = r.time[L.findIndex(v => v > 2.5)], off = r.time[L.findLastIndex(v => v > 2.5)];
  assert.ok(on > 0.001 && on < 0.005 && off > 0.006 && off < 0.0099, 'NO closed ' + on + ' to ' + off);
  t.diagnostic(`5 V relay from a transistor: NO closed ${(on * 1e3).toFixed(2)} to ${(off * 1e3).toFixed(2)} ms`);
});

test('relay changeover example: the contact goes NC, NO, then NC again in one run', { timeout: 60000 }, async t => {
  const check = await boot();
  const src = readFileSync(new URL('../public/ohmspire/assets/ui.js', import.meta.url), 'utf8');
  const i = src.indexOf("'relay-changeover':{"), j = src.indexOf(']}', i);
  const example = vm.runInNewContext('({' + src.slice(i, j + 2) + '})')['relay-changeover'];
  const r = await check({ ...example, components: [...example.components, ground] });
  const latch = r.out.probe.columns['s' + r.profile.probes.parts.K1.state], NO = r.net('LNO'), NC = r.net('LNC');
  const at = s => r.time.findIndex(x => x >= s);
  for (const [s, held] of [[0.0005, true], [0.005, false], [0.0095, true]]) {
    assert.equal(latch[at(s)] > 0.5, held, 'latch at ' + s);
    assert.ok(held ? NC[at(s)] > 11.9 && NO[at(s)] < 0.1 : NO[at(s)] > 11.9 && NC[at(s)] < 0.1, 'lamps at ' + s);
  }
  const on = r.time[NO.findIndex(v => v > 6)], off = r.time[NO.findLastIndex(v => v > 6)];
  t.diagnostic(`relay changeover: NO lamp on ${(on * 1e3).toFixed(2)} to ${(off * 1e3).toFixed(2)} ms`);
});

test('batch 6: relay ratings outside 3 to 48 V or in another form are refused', { timeout: 60000 }, async () => {
  const check = await boot();
  for (const value of ['2 V relay', '60 V relay', '12 V', 'relay'])
    await assert.rejects(check({ title: 'Bad relay', components: [
      { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VCC', N: '0' } },
      { ref: 'K1', type: 'relay', value, pins: { COIL1: 'VCC', COIL2: '0', COM: 'VCC', NO: 'L', NC: 'N' } },
      { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'L', two: '0' } },
      { ref: 'R2', type: 'resistor', value: '1 kΩ', pins: { one: 'N', two: '0' } }, ground] }), value);
});

test('batch 7: 7805 and LM317 regulators hold their outputs and draw their current from the input', { timeout: 60000 }, async t => {
  const check = await boot();
  let r = await check({ title: '7805 from 9 V', components: [
    { ref: 'V1', type: 'vdc', value: '9 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'U1', type: 'vreg', value: '7805', pins: { IN: 'VIN', GND: '0', OUT: 'VOUT' } },
    { ref: 'C1', type: 'capacitor', value: '100 nF', pins: { one: 'VOUT', two: '0' } },
    { ref: 'RL', type: 'resistor', value: '50 Ω', pins: { one: 'VOUT', two: '0' } }, ground] });
  const vo = r.net('VOUT').at(-1), iout = r.cur('U1', 0).at(-1), iin = r.cur('U1', 1).at(-1);
  assert.ok(Math.abs(vo - 5) < 1e-3, '7805 out ' + vo);
  assert.ok(Math.abs(iin - iout - 5e-3) < 2e-4, 'input = output + 5 mA quiescent: ' + iin + ' vs ' + iout);
  assert.ok(Math.abs(-r.cur('V1').at(-1) - iin) < 1e-6, 'the source supplies the input current');
  t.diagnostic(`7805 from 9 V into 50 Ω: ${vo.toFixed(4)} V, ${(iin * 1e3).toFixed(2)} mA in`);

  r = await check({ title: '7805 in dropout', components: [
    { ref: 'V1', type: 'vdc', value: '6 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'U1', type: 'vreg', value: '7805', pins: { IN: 'VIN', GND: '0', OUT: 'VOUT' } },
    { ref: 'RL', type: 'resistor', value: '100 Ω', pins: { one: 'VOUT', two: '0' } }, ground] });
  assert.ok(Math.abs(r.net('VOUT').at(-1) - 4) < 1e-3, 'dropout: 6 V in gives 4 V out');

  r = await check({ title: 'LM317 at 5 V', components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'U1', type: 'lm317', value: 'LM317', pins: { IN: 'VIN', ADJ: 'ADJ', OUT: 'VOUT' } },
    { ref: 'R1', type: 'resistor', value: '240 Ω', pins: { one: 'VOUT', two: 'ADJ' } },
    { ref: 'R2', type: 'resistor', value: '720 Ω', pins: { one: 'ADJ', two: '0' } },
    { ref: 'RL', type: 'resistor', value: '100 Ω', pins: { one: 'VOUT', two: '0' } }, ground] });
  // 1.25 V × (1 + 720/240) plus 50 µA of adjust current through 720 Ω.
  const v317 = r.net('VOUT').at(-1);
  assert.ok(Math.abs(v317 - 5.036) < 2e-3, 'LM317 out ' + v317);
  t.diagnostic(`LM317 with 240 Ω and 720 Ω: ${v317.toFixed(4)} V`);
  await assert.rejects(check({ title: 'Bad regulator', components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'U1', type: 'vreg', value: '7806', pins: { IN: 'VIN', GND: '0', OUT: 'VOUT' } },
    { ref: 'RL', type: 'resistor', value: '100 Ω', pins: { one: 'VOUT', two: '0' } }, ground] }));
});

test('batch 8: a 555 astable switches at 1/3 and 2/3 of VCC with the textbook period', { timeout: 60000 }, async t => {
  const check = await boot();
  const r = await check({ title: '555 astable', components: [
    { ref: 'V1', type: 'vdc', value: '9 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'U1', type: 'ne555', value: 'NE555', pins: { GND: '0', TRIG: 'TH', OUT: 'OUT', RESET: 'VCC', CTRL: 'CV', THR: 'TH', DIS: 'DIS', VCC: 'VCC' } },
    { ref: 'RA', type: 'resistor', value: '1 kΩ', pins: { one: 'VCC', two: 'DIS' } },
    { ref: 'RB', type: 'resistor', value: '10 kΩ', pins: { one: 'DIS', two: 'TH' } },
    { ref: 'C1', type: 'capacitor', value: '1 µF', pins: { one: 'TH', two: '0' } },
    { ref: 'C2', type: 'capacitor', value: '10 nF', pins: { one: 'CV', two: '0' } },
    { ref: 'RL', type: 'resistor', value: '1 kΩ', pins: { one: 'OUT', two: '0' } }, ground] });
  const o = r.net('OUT'), th = r.net('TH'), time = r.time, half = Math.floor(time.length / 2);
  const rises = [], falls = [];
  for (let i = 1; i < time.length; i++) { if (o[i - 1] < 3.5 && o[i] >= 3.5) rises.push(time[i]); if (o[i - 1] >= 3.5 && o[i] < 3.5) falls.push(time[i]); }
  assert.ok(rises.length >= 2, 'it oscillates');
  // 0.693·(RA+RB)·C high and 0.693·RB·C low: 14.55 ms; the 10 Ω discharge adds a little.
  const period = rises.at(-1) - rises.at(-2), high = falls.find(f => f > rises.at(-2)) - rises.at(-2);
  assert.ok(Math.abs(period - 0.01455) < 0.0006 && Math.abs(high - 0.00762) < 0.0004, 'period ' + period + ', high ' + high);
  const lo = Math.min(...th.slice(half)), hi = Math.max(...th.slice(half));
  assert.ok(Math.abs(lo - 3) < 0.05 && Math.abs(hi - 6) < 0.05, 'capacitor swings between 3 and 6 V: ' + lo + ' to ' + hi);
  assert.ok(Math.abs(Math.max(...o) - 7.23) < 0.05, 'output high about VCC - 1.7 V into 1 kΩ');
  t.diagnostic(`555: period ${(period * 1e3).toFixed(2)} ms, high ${(high * 1e3).toFixed(2)} ms, C1 ${lo.toFixed(2)} to ${hi.toFixed(2)} V`);
});

test('batch 9: OR, NAND, NOR, XOR and NOT gates follow their truth tables', { timeout: 60000 }, async t => {
  const check = await boot();
  const PN = { and: 'SN74LVC1G08', or: 'SN74LVC1G32', nand: 'SN74LVC1G00', nor: 'SN74LVC1G02', xor: 'SN74LVC1G86', not: 'SN74LVC1G04' };
  const F = { and: (a, b) => a & b, or: (a, b) => a | b, nand: (a, b) => 1 - (a & b), nor: (a, b) => 1 - (a | b), xor: (a, b) => a ^ b, not: a => 1 - a };
  const components = [
    { ref: 'VDD', type: 'vdc', value: '3.3 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'VA', type: 'pulse', value: '0 to 3.3 V', pins: { P: 'A', N: '0' } },
    { ref: 'VB', type: 'pulse', value: '0 to 3.3 V', pins: { P: 'B', N: '0' } }, ground];
  Object.keys(PN).forEach((type, i) => {
    const k = i + 1, inputs = type === 'not' ? { A: 'A' } : { A: 'A', B: 'B' };
    components.push({ ref: 'U' + k, type, value: PN[type], pins: { ...inputs, Y: 'Y' + k, VCC: 'VCC', GND: '0' } },
      { ref: 'R' + k, type: 'resistor', value: '10 kΩ', pins: { one: 'Y' + k, two: '0' } });
  });
  const r = await check({ title: 'Gate truth tables', components });
  const A = r.net('A'), B = r.net('B');
  Object.keys(PN).forEach((type, i) => {
    const Y = r.net('Y' + (i + 1)), rows = new Set();
    for (let j = 0; j < r.time.length; j++) {
      // Skip the input edges; check settled samples only.
      if (Math.abs(A[j] - 1.65) < 1.4 || Math.abs(B[j] - 1.65) < 1.4 || r.time[j] < 5e-4) continue;
      const nearEdge = Math.abs(r.time[j] - Math.round(r.time[j] / 1e-3) * 1e-3) < 5e-5;
      const a = +(A[j] > 1.65), b = +(B[j] > 1.65);
      rows.add(a + '' + b);
      if (!nearEdge) assert.ok(Math.abs(Y[j] - F[type](a, b) * 3.3) < 0.2, type + ' at ' + a + b + ': ' + Y[j]);
    }
    assert.equal(rows.size, 4, type + ' saw all four input rows');
  });
  t.diagnostic('AND, OR, NAND, NOR, XOR and NOT matched their truth tables over all four input rows');
});

test('batch 10: 1N4733A Zener and LM358 / TL072 op-amps run on openjellybean models', { timeout: 60000 }, async t => {
  const check = await boot();
  // 12 V through 150 Ω puts about 46 mA into the 1N4733A, close to its 49 mA test current.
  let r = await check({ title: '1N4733A shunt', components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '150 Ω', pins: { one: 'VIN', two: 'Z' } },
    { ref: 'D1', type: 'zener', value: '5.1 V Zener', modelPart: '1N4733A', pins: { A: '0', K: 'Z' } }, ground] });
  const vz = r.net('Z').at(-1), iz = -r.cur('D1').at(-1);
  assert.ok(vz > 5.0 && vz < 5.15 && iz > 0.04 && iz < 0.05, '1N4733A ' + vz + ' V at ' + iz + ' A');
  assert.match(r.profile.note, /1N4733A datasheet-fitted model/);
  await assert.rejects(check({ title: 'Wrong voltage', components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '150 Ω', pins: { one: 'VIN', two: 'Z' } },
    { ref: 'D1', type: 'zener', value: '6.2 V Zener', modelPart: '1N4733A', pins: { A: '0', K: 'Z' } }, ground] }));
  t.diagnostic(`1N4733A: ${vz.toFixed(3)} V at ${(iz * 1e3).toFixed(1)} mA`);
  for (const [part, vin, want] of [['LM358', '100 mV', 1.1], ['TL072', '100 mV', 1.1], ['LM358', '2 V', 10.32]]) {
    r = await check({ title: part + ' gain 11', components: [
      { ref: 'VP', type: 'vdc', value: '12 V', pins: { P: 'VCC', N: '0' } },
      { ref: 'VN', type: 'vdc', value: '12 V', pins: { P: '0', N: 'VEE' } },
      { ref: 'VI', type: 'vdc', value: vin, pins: { P: 'IN', N: '0' } },
      { ref: 'U1', type: part.toLowerCase(), value: part, pins: { INP: 'IN', INN: 'FB', VCC: 'VCC', VEE: 'VEE', OUT: 'OUT' } },
      { ref: 'RF', type: 'resistor', value: '10 kΩ', pins: { one: 'OUT', two: 'FB' } },
      { ref: 'RG', type: 'resistor', value: '1 kΩ', pins: { one: 'FB', two: '0' } },
      { ref: 'RL', type: 'resistor', value: '10 kΩ', pins: { one: 'OUT', two: '0' } }, ground] });
    const vo = r.net('OUT').at(-1);
    // Gain 11 holds at 100 mV in; at 2 V in the LM358 saturates about 1.5 V below its 12 V rail.
    assert.ok(Math.abs(vo - want) < 0.05, part + ' with ' + vin + ' in: ' + vo);
    t.diagnostic(`${part}, ${vin} in, gain 11: ${vo.toFixed(4)} V`);
  }
});

test('batch 11: LDR, NTC thermistor and buzzer run at their stated light, temperature and rating', { timeout: 60000 }, async t => {
  const check = await boot();
  const r = await check({ title: 'Sensors and buzzer', components: [
    { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'R1', type: 'ldr', value: 'LDR at 100 lux', pins: { one: 'VCC', two: 'L' } },
    { ref: 'R2', type: 'resistor', value: '10 kΩ', pins: { one: 'L', two: '0' } },
    { ref: 'RT1', type: 'ntc', value: '10 kΩ NTC at 50 degC', pins: { one: 'VCC', two: 'T' } },
    { ref: 'R3', type: 'resistor', value: '10 kΩ', pins: { one: 'T', two: '0' } },
    { ref: 'BZ1', type: 'buzzer', value: '5 V 30 mA buzzer', pins: { P: 'VCC', N: '0' } }, ground] });
  // LDR: 10 kΩ · 10^-0.7 at 100 lux. NTC: B = 3950 K from 25 °C to 50 °C.
  const rl = 1e4 * 10 ** -0.7, rt = 1e4 * Math.exp(3950 * (1 / 323.15 - 1 / 298.15));
  assert.ok(Math.abs(r.net('L').at(-1) - 5e4 / (1e4 + rl)) < 1e-3, 'LDR divider');
  assert.ok(Math.abs(r.net('T').at(-1) - 5e4 / (1e4 + rt)) < 1e-3, 'NTC divider');
  assert.ok(Math.abs(r.cur('BZ1').at(-1) - 0.03) < 1e-5, 'buzzer draws its 30 mA');
  assert.match(r.profile.note, /no sound or oscillation is modelled/);
  t.diagnostic(`LDR ${rl.toFixed(0)} Ω at 100 lux, NTC ${rt.toFixed(0)} Ω at 50 °C, buzzer 30 mA`);
  for (const [type, value, pins] of [['ldr', 'LDR at 50000 lux', { one: 'VCC', two: 'X' }], ['ntc', '10 kΩ NTC at 200 degC', { one: 'VCC', two: 'X' }], ['buzzer', '30 V 30 mA buzzer', { P: 'VCC', N: 'X' }]])
    await assert.rejects(check({ title: 'Out of range', components: [
      { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VCC', N: '0' } },
      { ref: 'X1', type, value, pins },
      { ref: 'R9', type: 'resistor', value: '1 kΩ', pins: { one: 'X', two: '0' } }, ground] }), value);
});

test('motor spin-up example: the simulated shaft speed ramps to about 2,860 rpm, coasts and stops', { timeout: 60000 }, async t => {
  const check = await boot();
  const src = readFileSync(new URL('../public/ohmspire/assets/ui.js', import.meta.url), 'utf8');
  const i = src.indexOf("'motor-spin':{"), j = src.indexOf(']}', i);
  const example = vm.runInNewContext('({' + src.slice(i, j + 2) + '})')['motor-spin'];
  const r = await check({ ...example, components: [...example.components, ground] });
  const w = r.out.probe.columns['s' + r.profile.probes.parts.M1.speed], rpm = s => w[r.time.findIndex(x => x >= s)] * 60 / (2 * Math.PI);
  assert.ok(Math.abs(rpm(0.04)) < 1, 'still before S1 closes');
  assert.ok(rpm(0.15) > 1000 && rpm(0.15) < rpm(0.59), 'ramps up');
  // Free-running speed of the generic motor: 12 V = 4 Ω × I + 0.02 V·s × ω with friction ω/10 kΩ = 0.02 × I, so ω = 300 rad/s.
  assert.ok(Math.abs(rpm(0.59) - 2865) < 60, 'near free-running speed: ' + rpm(0.59));
  assert.ok(rpm(0.99) < rpm(0.59) / 3, 'coasts down after S1 opens');
  t.diagnostic(`motor: ${rpm(0.15).toFixed(0)} rpm at 150 ms, ${rpm(0.59).toFixed(0)} at 590 ms, ${rpm(0.99).toFixed(0)} at 990 ms`);
});

test('lab circuits: rheostat wiring, a slow 555 blinker and a Wien oscillator', { timeout: 120000 }, async t => {
  const check = await boot();
  // A potentiometer used as a rheostat: wiper tied to one end leaves half the track in series.
  let r = await check({ title: 'Rheostat', components: [
    { ref: 'V1', type: 'vdc', value: '5 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'RV1', type: 'pot', value: '10 kΩ at 50%', pins: { one: 'VIN', W: 'A', two: 'A' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'A', two: '0' } }, ground] });
  assert.ok(Math.abs(r.net('A').at(-1) - 5 / 6) < 0.005, 'rheostat divider ' + r.net('A').at(-1));
  // 555 astable with 10 µF: every cycle keeps the 0.693·(RA+2RB)·C period (145.5 ms) instead of speeding up.
  r = await check({ title: '555 blinker 10 uF', transientStopUs: 1000000, components: [
    { ref: 'V1', type: 'vdc', value: '9 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'U1', type: 'ne555', value: 'NE555', pins: { GND: '0', TRIG: 'TH', OUT: 'OUT', RESET: 'VCC', CTRL: 'CV', THR: 'TH', DIS: 'DIS', VCC: 'VCC' } },
    { ref: 'RA', type: 'resistor', value: '1 kΩ', pins: { one: 'VCC', two: 'DIS' } },
    { ref: 'RB', type: 'resistor', value: '10 kΩ', pins: { one: 'DIS', two: 'TH' } },
    { ref: 'C1', type: 'capacitor', value: '10 µF', pins: { one: 'TH', two: '0' } },
    { ref: 'C2', type: 'capacitor', value: '10 nF', pins: { one: 'CV', two: '0' } },
    { ref: 'RL', type: 'resistor', value: '1 kΩ', pins: { one: 'OUT', two: '0' } }, ground] });
  const o = r.net('OUT'), rises = [];
  for (let i = 1; i < r.time.length; i++) if (o[i - 1] < 3.5 && o[i] >= 3.5) rises.push(r.time[i]);
  const periods = rises.slice(1).map((x, i) => x - rises[i]);
  assert.ok(periods.length >= 5 && periods.every(p => Math.abs(p - 0.1465) < 0.003), 'periods ' + periods.map(p => (p * 1e3).toFixed(1)).join(' '));
  // Wien bridge, R = 10 kΩ and C = 10 nF: 1/(2πRC) = 1592 Hz when the gain is just above 3.
  r = await check({ title: 'Wien oscillator', transientStopUs: 50000, components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'V2', type: 'vdc', value: '12 V', pins: { P: '0', N: 'VEE' } },
    { ref: 'U1', type: 'tl072', value: 'TL072', pins: { INP: 'P', INN: 'N', OUT: 'OUT', VCC: 'VCC', VEE: 'VEE' } },
    { ref: 'R1', type: 'resistor', value: '10 kΩ', pins: { one: 'OUT', two: 'X' } },
    { ref: 'C1', type: 'capacitor', value: '10 nF', pins: { one: 'X', two: 'P' } },
    { ref: 'R2', type: 'resistor', value: '10 kΩ', pins: { one: 'P', two: '0' } },
    { ref: 'C2', type: 'capacitor', value: '10 nF', pins: { one: 'P', two: '0' } },
    { ref: 'RF', type: 'resistor', value: '20.5 kΩ', pins: { one: 'OUT', two: 'N' } },
    { ref: 'RG', type: 'resistor', value: '10 kΩ', pins: { one: 'N', two: '0' } }, ground] });
  const w = r.net('OUT'), up = [];
  for (let i = 1; i < r.time.length; i++) if (r.time[i] > 0.03 && w[i - 1] < 0 && w[i] >= 0) up.push(r.time[i - 1] + (r.time[i] - r.time[i - 1]) * -w[i - 1] / (w[i] - w[i - 1]));
  const f = (up.length - 1) / (up.at(-1) - up[0]);
  assert.ok(up.length > 10 && Math.abs(f - 1592) < 30, 'Wien frequency ' + f);
  // Textbook 555 monostable as a lab sheet lists it (chip after the passives): it draws and gives 1.1·RC.
  r = await check({ title: '555 monostable', transientStopUs: 300000, components: [
    { ref: 'V1', type: 'vdc', value: '9 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'S1', type: 'pbno', value: 'Held 10-20 ms', pins: { one: 'TRIG', two: '0' } },
    { ref: 'R1', type: 'resistor', value: '10 kΩ', pins: { one: 'VCC', two: 'TRIG' } },
    { ref: 'R2', type: 'resistor', value: '100 kΩ', pins: { one: 'VCC', two: 'THR' } },
    { ref: 'C1', type: 'capacitor', value: '1 µF', pins: { one: 'THR', two: '0' } },
    { ref: 'C2', type: 'capacitor', value: '10 nF', pins: { one: 'CTL', two: '0' } },
    { ref: 'U1', type: 'ne555', value: 'NE555', pins: { GND: '0', TRIG: 'TRIG', OUT: 'VOUT', RESET: 'VCC', CTRL: 'CTL', THR: 'THR', DIS: 'THR', VCC: 'VCC' } },
    { ref: 'R3', type: 'resistor', value: '1 kΩ', pins: { one: 'VOUT', two: '0' } }, ground] });
  const m = r.net('VOUT');
  const on = r.time.find((x, i) => i && m[i - 1] < 4 && m[i] >= 4), off = r.time.find((x, i) => i && x > on && m[i - 1] >= 4 && m[i] < 4);
  assert.ok(Math.abs(off - on - 0.11) < 0.004, 'monostable pulse ' + (off - on));
  // Wien bridge on the ideal op-amp, gain 3.2 so it clips: it comes out of saturation quickly and stays near 1/(2πRC).
  r = await check({ title: 'Wien on ideal op-amp', transientStopUs: 50000, components: [
    { ref: 'R1', type: 'resistor', value: '10 kΩ', pins: { one: 'VOUT', two: 'A' } },
    { ref: 'C1', type: 'capacitor', value: '10 nF', pins: { one: 'A', two: 'INP' } },
    { ref: 'R2', type: 'resistor', value: '10 kΩ', pins: { one: 'INP', two: '0' } },
    { ref: 'C2', type: 'capacitor', value: '10 nF', pins: { one: 'INP', two: '0' } },
    { ref: 'R3', type: 'resistor', value: '10 kΩ', pins: { one: 'INN', two: '0' } },
    { ref: 'R4', type: 'resistor', value: '22 kΩ', pins: { one: 'INN', two: 'VOUT' } },
    { ref: 'U1', type: 'opamp', value: 'Ideal op-amp', pins: { INP: 'INP', INN: 'INN', OUT: 'VOUT' } },
    { ref: 'V1', type: 'vdc', value: '100 mV', pins: { P: 'X', N: '0' } },
    { ref: 'R5', type: 'resistor', value: '1000 kΩ', pins: { one: 'X', two: 'INP' } }, ground] });
  const v = r.net('VOUT'), cross = [];
  for (let i = 1; i < r.time.length; i++) if (r.time[i] > 0.025 && v[i - 1] < 0 && v[i] >= 0) cross.push(r.time[i - 1] + (r.time[i] - r.time[i - 1]) * -v[i - 1] / (v[i] - v[i - 1]));
  const fi = (cross.length - 1) / (cross.at(-1) - cross[0]);
  assert.ok(fi > 1520 && fi < 1600, 'ideal op-amp Wien ' + fi);
  t.diagnostic(`rheostat ok; 555 periods ${periods.map(p => (p * 1e3).toFixed(1)).join(' ')} ms; monostable ${((off - on) * 1e3).toFixed(1)} ms; Wien ${f.toFixed(0)} / ${fi.toFixed(0)} Hz`);
});
