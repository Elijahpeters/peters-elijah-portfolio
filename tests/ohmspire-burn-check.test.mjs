// Part check after a run: LED ratings are read from the part's value, and a part pushed past
// its rating is reported burnt or hot from the simulated waveforms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const assets = new URL('../public/ohmspire/assets/engine/', import.meta.url);
const scope = vm.createContext({ console, performance, structuredClone, URL, TextEncoder, TextDecoder, crypto });
scope.globalThis = scope; scope.self = scope;
for (const f of ['netlist-input.js', 'fixture-policy.js', 'series-rl.js', 'simulation-profile.js', 'burn-check.js'])
  vm.runInContext(readFileSync(new URL(f, assets), 'utf8'), scope, { filename: f });

test('LED ratings are read from the value, and out-of-range ones are refused', () => {
  const r = scope.ohmspireLedRating;
  assert.equal(r('Red LED 2 V 20 mA').amps, 0.02);
  assert.equal(r('Blue LED').volts, 3.2);
  assert.equal(r('LED 5 V').builtIn > 0, true);
  assert.equal(r('5 V LED 20 mA').volts, 5);
  assert.equal(r('LED 30 V'), null);
  assert.equal(r('LED 2 V 2000 mA'), null);
  assert.equal(r('5 V LED 3 V'), null);
  assert.match(r('Red LED 2 V 20 mA').model, /^\.model DL\w+ D\(IS=1e-18 N=[\d.]+ RS=[\d.]+ BV=5/);
});

// One part across a source, as the simulator reports it: a constant voltage and current.
function run(part, volts, amps) {
  const n = 20, time = Array.from({ length: n }, (_, i) => i * 1e-4);
  const probe = { time, columns: { 'v(VIN)': time.map(() => volts), 'i(X)': time.map(() => amps) } };
  const pins = Object.fromEntries(Object.entries(part.pins));
  const probes = { list: [{ name: 'v(VIN)' }, { name: 'i(X)', sign: 1 }], nets: { VIN: 0 }, parts: { [part.ref]: { type: part.type, pins, across: Object.values(pins), currents: [1] } } };
  return scope.ohmspireBurnCheck({ graph: { components: [part] }, probe, probes });
}

test('an LED past its current burns, a little past runs hot, within rating is fine', () => {
  const led = { ref: 'D1', type: 'led', value: 'Red LED 2 V 20 mA', pins: { A: 'VIN', K: '0' } };
  assert.equal(run(led, 2.2, 4.9).parts[0].state, 'burnt');
  assert.equal(run(led, 2.0, 0.03).parts[0].state, 'hot');
  assert.equal(run(led, 1.9, 0.015).parts.length, 0);
  assert.match(run(led, 2.0, -0.018).parts[0].text, /wrong way/);
});

test('a resistor is judged by its power against a quarter watt', () => {
  const r = { ref: 'R1', type: 'resistor', value: '10 Ω', pins: { one: 'VIN', two: '0' } };
  assert.equal(run(r, 12, 1.2).parts[0].state, 'burnt');
  assert.equal(run(r, 12, 0.0255).parts[0].state, 'hot');
  assert.equal(run(r, 5, 0.01).parts.length, 0);
});

test('a lamp is judged by its voltage against the rating in its value', () => {
  const lamp = { ref: 'LP1', type: 'lamp', value: '6 V 3 W', pins: { one: 'VIN', two: '0' } };
  assert.equal(run(lamp, 12, 1).parts[0].state, 'burnt');
  assert.equal(run(lamp, 6, 0.5).parts.length, 0);
});
