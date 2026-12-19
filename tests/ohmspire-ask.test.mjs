// The homepage and Circuit Studio prompt boxes share one keyword table. The AI
// assistant is not live, so these checks make sure the boxes only point to
// what exists and never claim to design or simulate anything themselves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const assets = join(process.cwd(), 'public/ohmspire/assets');
const rulesIn = (file) => {
  const s = readFileSync(join(assets, file), 'utf8');
  const m = s.match(/\/\* ask-rules:start \*\/([\s\S]*?)\/\* ask-rules:end \*\//);
  assert.ok(m, file + ' has the shared rule block');
  return m[1];
};

test('homepage and Circuit Studio use the same keyword rules', () => {
  assert.equal(rulesIn('landing.js'), rulesIn('ui.js'));
});

test('requests route only to existing examples, PCB is coming later, the rest is honest', () => {
  const ctx = {};
  vm.runInNewContext(rulesIn('landing.js') + '\nthis.matchAsk=matchAsk;this.askNames=askNames;', ctx);
  const { matchAsk, askNames } = ctx;
  const cases = {
    'Simulate a series RL circuit': ['example', 'series-rl'],
    'Show me a buck converter': ['example', 'buck'],
    'Full-wave bridge rectifier': ['example', 'bridge'],
    'common emitter amplifier please': ['example', 'amplifier'],
    'a schmitt trigger oscillator': ['example', 'oscillator'],
    'low-side motor driver': ['example', 'motor'],
    'an AND gate': ['example', 'logic'],
    'design a low pass filter': ['studio', null],
    'Lay out a PCB for my board': ['pcb', null],
    'PCB for a buck converter': ['pcb', 'buck'],
    'write me a poem': ['none', null],
    '': ['none', null],
  };
  for (const [text, [kind, example]] of Object.entries(cases)) {
    const m = matchAsk(text);
    assert.equal(m.kind, kind, text);
    assert.equal(m.example, example, text);
  }
  const examples = JSON.parse(JSON.stringify(Object.keys(askNames))).filter((k) => k !== 'series-rl').sort();
  const fixtures = readFileSync(join(assets, 'engine/fixture-data.js'), 'utf8');
  for (const key of examples) assert.match(fixtures, new RegExp('"' + key + '": \\{"svg"'), key + ' exists in Circuit Studio');
});

test('the prompt boxes say plainly that the assistant is not live', () => {
  const home = readFileSync(join(process.cwd(), 'public/ohmspire/index.html'), 'utf8');
  const studio = readFileSync(join(process.cwd(), 'public/ohmspire/circuit-studio/index.html'), 'utf8');
  assert.match(home, /The AI assistant isn’t live yet/);
  assert.match(studio, /The AI assistant isn’t live yet/);
  assert.match(studio, /this chat matches keywords to circuits Ohmspire already has/);
  assert.match(readFileSync(join(assets, 'landing.js'), 'utf8'), /AI assistant isn’t live yet/);
});
