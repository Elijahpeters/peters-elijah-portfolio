// Every guided example and case-library circuit goes through the real netlist
// reader, layout, admission and shipped ngspice 47, and must land on the value
// worked by hand. The sample preview's formulas are checked against the same
// reference points as the engineering handoff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const assets = new URL('../public/ohmspire/assets/', import.meta.url);
const file = name => readFileSync(new URL(name, assets));
function load(...names) {
  const scope = vm.createContext({ console, URL });
  for (const n of names) vm.runInContext(file(n).toString(), scope, { filename: n });
  return scope;
}

async function engine() {
  const inbox = [];
  const scope = vm.createContext({
    console, crypto, TextEncoder, TextDecoder, URL, performance, structuredClone,
    WorkerGlobalScope: class {}, location: { href: 'http://localhost/series-worker.js' },
    postMessage: m => inbox.push(m),
    fetch: async () => ({ ok: true, arrayBuffer: async () => Uint8Array.from(file('engine/ngspice.wasm')).buffer }),
    importScripts: (...names) => names.forEach(n => vm.runInContext(file('engine/' + n.replace('./', '')).toString(), scope)),
  });
  scope.self = scope;
  vm.runInContext(file('engine/series-worker.js').toString(), scope);
  for (let n = 0; n < 100 && !inbox.length; n++) await new Promise(r => setTimeout(r, 20));
  assert.equal(inbox.shift()?.ready, true);
  for (const f of ['netlist-input.js', 'compiler-symbols.js', 'browser-compiler.js', 'auto-layout.js', 'fixture-policy.js', 'graph-admission.js', 'simulation-profile.js'])
    if (f !== 'simulation-profile.js' || !scope.resolveStudioSimulation) vm.runInContext(file('engine/' + f).toString(), scope, { filename: f });
  const admit = scope.createSchematicGraphAdmission(scope.reviewPolicy.symbols).admit;
  return { scope, inbox, admit };
}

test('examples and case library match their hand calculations in ngspice 47', { timeout: 120000 }, async t => {
  const { scope, inbox, admit } = await engine();
  const { ohmspireExamples } = load('examples-data.js');
  const { ohmspireLab } = load('lab-core.js');
  for (const x of Object.values(ohmspireExamples.all)) {
    const { graph } = scope.ohmspireCircuitInput.parseNetlist(x.netlist);
    const candidate = scope.ohmspireAutoLayout(graph, scope.ohmspireCompilerSymbols, scope.ohmspireCompile, performance.now() + 8000, 1500, 1)[0];
    assert.ok(candidate, x.id + ': a layout fits');
    admit(candidate.project);
    const profile = scope.resolveStudioSimulation(graph);
    assert.ok(profile, x.id);
    const deckHash = createHash('sha256').update(profile.makeDeck()).digest('hex');
    await scope.onmessage({ data: { graph, revision: 'e'.repeat(64), runId: 1, profileId: profile.id, deckHash } });
    const out = inbox.shift();
    assert.equal(out.error, undefined, x.id);
    for (const c of x.checks) {
      const values = [...out.probe.columns['s' + profile.probes.nets[c.net]]], time = [...out.probe.time];
      const got = c.at === 'end' ? values.at(-1) : c.at === 'max' ? Math.max(...values) : ohmspireLab.sampleAt(time, values, c.at);
      assert.ok(Math.abs(got - c.value) <= c.tolerance, x.id + ' ' + c.net + ': ' + got + ' vs ' + c.value);
      t.diagnostic(x.id + ' ' + c.net + ' ' + got.toFixed(4) + ' (hand ' + c.value + ')');
    }
  }
});

test('sample preview: RC cutoff references, batch limits and missing values', () => {
  const { ohmspireFixtures: F } = load('preview-fixtures.js');
  for (const [capacitance, expected] of [[100e-9, 1591.55], [220e-9, 723.43]]) {
    const r = F.ac({ mode: 'dec', start: 10, stop: 1e5, points: 50, magnitude: 1, capacitance });
    assert.equal(r.evidence, 'SAMPLE');
    assert.equal(r.verdict, 'NOT_TESTED');
    const cut = F.crossing(r.data.samples);
    assert.ok(Math.abs(cut.f - expected) / expected < 0.002, String(cut.f));
    assert.ok(Math.abs(cut.deg + 45) < 0.2);
  }
  assert.equal(F.crossing(F.ac({ mode: 'lin', start: 1, stop: 100, points: 5, magnitude: 1, capacitance: 100e-9 }).data.samples), null);
  const mc = { runs: 8, seed: 7, rTolerance: 5, cTolerance: 10, capacitance: 100e-9 };
  assert.deepEqual(JSON.stringify(F.monteCarlo(mc)), JSON.stringify(F.monteCarlo(mc)));
  assert.throws(() => F.monteCarlo({ ...mc, runs: 25 }), /Runs/);
  assert.throws(() => F.dc({ start: 0, stop: 1, step: 0.3, resistances: [1000], temperatureC: 27 }), /divide/);
  const { ohmspireLab: L } = load('lab-core.js');
  assert.equal(L.eng(undefined, 'V'), 'not recorded');
  assert.equal(L.eng(0.0012345, 'A'), '1.234 mA');
});
