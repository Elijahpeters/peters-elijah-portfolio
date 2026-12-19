import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const assets = new URL('../public/ohmspire/assets/engine/', import.meta.url);
const file = name => readFileSync(new URL(name, assets));

test('shipped ngspice WASM matches the recorded Series RL reference', { timeout: 8000 }, async () => {
  // Use the real worker scripts and WASM. Only worker I/O is adapted to Node.
  // This is not a browser/rendering test.
  const inbox = [];
  const allowedImports = new Set(['./ngspice.js', './series-rl.js', './simulation-profile.js']);
  const scope = vm.createContext({
    console, crypto, TextEncoder, TextDecoder, URL, performance,
    WorkerGlobalScope: class {},
    location: { href: 'http://localhost/series-worker.js' },
    postMessage: message => inbox.push(message),
    fetch: async name => {
      assert.equal(name, './ngspice.wasm');
      const binary = file(name);
      return { ok: true, arrayBuffer: async () => Uint8Array.from(binary).buffer };
    },
    importScripts: (...names) => {
      for (const name of names) {
        assert.ok(allowedImports.has(name), 'unexpected worker import');
        vm.runInContext(file(name).toString(), scope, { filename: name });
      }
    }
  });
  scope.self = scope;
  vm.runInContext(file('series-worker.js').toString(), scope, { filename: 'series-worker.js' });
  for (let n = 0; n < 100 && !inbox.length; n++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(inbox.shift()?.ready, true, 'verified engine starts');

  const graph = structuredClone(scope.studioSeriesRL.graph);
  const revision = 'a'.repeat(64);
  const profile = scope.createSeriesRLProfile();
  const deckHash = createHash('sha256').update(profile.makeDeck(graph)).digest('hex');
  assert.equal(deckHash, '07fbe8f7c7fe2113999eaf1a99d270c91ef32518adc695df245dc57fbcfaec00');
  const payload = { graph, revision, runId: 1, profileId: profile.id, deckHash };
  await scope.onmessage({ data: payload });
  const run = inbox.shift();
  assert.notEqual(run, undefined);
  assert.equal(run.error, undefined);
  assert.equal(run.version, 'ngspice-47');
  assert.equal(run.revision, revision);
  assert.equal(run.runId, 1);
  assert.equal(run.profileId, profile.id);
  assert.equal(run.deckHash, deckHash);
  assert.equal(run.engineHash, profile.engineHash);
  assert.equal(run.points.length, 1011);
  const [time, current] = run.points.at(-1);
  assert.ok(Math.abs(time - 100e-6) < 1e-12);
  assert.equal((current * 1000).toFixed(3), '153.808');
  console.log(JSON.stringify({ version: run.version, samples: run.points.length, time, current,
    deck: run.deckHash, binary: run.engineHash, solveMs: run.solveMs }));

  for (const patch of [{profileId:'wrong'}, {deckHash:'0'.repeat(64)}, {runId:0}]) {
    await scope.onmessage({ data: { ...payload, ...patch } });
    const error = inbox.shift();
    assert.ok(error.error);
    assert.equal(error.points, undefined);
  }

  graph.components.find(part => part.type === 'resistor').value = '47 Ω';
  await scope.onmessage({ data: payload });
  const rejected = inbox.shift();
  assert.equal(rejected.error, 'No qualified analysis for this circuit graph');
  assert.equal(rejected.points, undefined);
});
