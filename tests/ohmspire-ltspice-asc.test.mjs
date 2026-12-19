import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../public/ohmspire/assets/engine/series-rl.js';
import '../public/ohmspire/assets/engine/simulation-profile.js';
import { exportSeriesRLAsc } from '../public/ohmspire/assets/engine/ltspice-asc.js';
import { verifySeriesRLAsc } from '../public/ohmspire/assets/engine/ltspice-asc-integrity.js';

const graph = globalThis.studioSeriesRL.graph;
const file = exportSeriesRLAsc(graph);
test('native ASC sample equals deterministic browser serialization', () => {
  assert.equal(file.replaceAll('\r\n','\n'), readFileSync(new URL('./fixtures/series-rl.ltspice.asc', import.meta.url), 'utf8'));
  assert.equal([...file.matchAll(/^FLAG /gm)].length, 1);
  assert.match(file, /\r\n$/);
  assert.doesNotMatch(file, /[^\x20-\x7e\r\n]|\.(lib|include)|\\|\.control/);
});

test('readback reconstructs unequal nets, ordered pins and ground from explicit geometry', () => {
  assert.deepEqual(verifySeriesRLAsc(file, graph), {
    '0': ['RDAMP.two', 'REFZ.REF', 'VRAIL.N'],
    SUPPLY: ['LSTORE.one', 'VRAIL.P'],
    LOAD_FEED: ['LSTORE.two', 'RDAMP.one'],
  });
  // Value/direction/analysis comparison to the real immutable Series RL deck.
  const deck = createSeriesRLProfile().makeDeck(graph);
  for (const [ref, pins, value] of [
    ['VRAIL','SUPPLY 0 DC','6'],['LSTORE','SUPPLY LOAD_FEED','470u'],['RDAMP','LOAD_FEED 0','39'],
  ]) {
    assert.ok(deck.includes(ref+' '+pins+' '+value));
    assert.ok(file.includes('SYMATTR InstName '+ref+'\r\nSYMATTR Value '+value+'\r\n'));
  }
  assert.match(deck, /tran 0\.10u 100u 0 0\.10u uic/);
  assert.match(file, /!\.tran 0 100u 0 0\.10u uic/);
  assert.match(file, /SYMATTR SpiceLine Rser=0/);
});

for (const [name, change] of [
  ['other value', g=>g.components[2].value='47 Ω'],
  ['other circuit', g=>g.components.splice(2,1)],
  ['different pin assignment', g=>{g.components[0].pins={P:'0',N:'SUPPLY'};}],
  ['control-line injection', g=>g.components[0].ref='VRAIL\r\nTEXT 1 1 Left 2 !.include a.lib'],
  ['missing ground', g=>g.components.pop()],
]) test('export rejects '+name, () => {
  const changed=structuredClone(graph);
  change(changed);
  assert.throws(()=>exportSeriesRLAsc(changed), /qualified Series RL/);
});

for (const [name, from, to, why] of [
  ['one pixel open','WIRE 96 192 96 64','WIRE 96 191 96 64',/off-grid/],
  ['grid-aligned open','WIRE 96 192 96 64','WIRE 96 176 96 64',/contact/],
  ['gapped right branch','WIRE 352 288 352 176\r\n','',/contact/],
  ['extra ground','FLAG 96 416 0','FLAG 96 416 0\r\nFLAG 352 416 0',/inventory/],
  ['incorrect ground placement','FLAG 96 416 0','FLAG 96 64 0',/open or short/],
  ['renamed node hiding a gap','FLAG 96 416 0','FLAG 96 416 0\r\nFLAG 96 64 SUPPLY',/unsupported record/],
  ['short across the source','FLAG 96 416 0','WIRE 96 192 96 272\r\nFLAG 96 416 0',/symbol body/],
  ['wrong voltage polarity','SYMBOL voltage 96 176 R0','SYMBOL voltage 96 176 R180',/unsupported record/],
  ['wrong symbol','SYMBOL ind 336 80 R0','SYMBOL res 336 80 R0',/symbol attributes/],
  ['wrong scale','SYMATTR Value 470u','SYMATTR Value 470',/value mismatch/],
  ['changed ideality','SYMATTR SpiceLine Rser=0','SYMATTR SpiceLine Rser=1m',/parasitics/],
  ['foreign SPICE control','!.tran 0 100u 0 0.10u uic','!.include external.lib',/unsupported record/],
  ['unexpected crossing','FLAG 96 416 0','WIRE 32 128 368 128\r\nFLAG 96 416 0',/crossing/],
  ['unattached ground','FLAG 96 416 0','FLAG 32 416 0',/contact/],
]) test('readback rejects '+name, () => {
  assert.ok(file.includes(from));
  assert.throws(()=>verifySeriesRLAsc(file.replace(from,to),graph),why);
});
