// LTspice .asc export: the file is read back with an independent parser that uses the pin
// positions from LTspice's own symbol files, and the netlist it implies must match the
// netlist Studio simulates, element by element, with Studio's net names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const assets = new URL('../public/ohmspire/assets/engine/', import.meta.url);
const file = name => readFileSync(new URL(name, assets), 'utf8');
const ground = { ref: 'GND', type: 'ground', value: '0 V', pins: { REF: '0' } };
// Pin positions in SpiceOrder, read from the stock LTspice .asy files (not from the exporter).
const PINS = {"LED":[[16,0],[16,64]],"bi":[[0,0],[0,80]],"bv":[[0,16],[0,96]],"cap":[[16,0],[16,64]],"current":[[0,0],[0,80]],"diode":[[16,0],[16,64]],"e":[[0,16],[0,96],[-48,32],[-48,80]],"f":[[0,0],[0,80]],"g":[[0,96],[0,16],[-48,32],[-48,80]],"h":[[0,16],[0,96]],"ind":[[16,16],[16,96]],"njf":[[48,0],[0,64],[48,96]],"nmos":[[48,0],[0,80],[48,96]],"nmos4":[[48,0],[0,80],[48,96],[48,48]],"npn":[[64,0],[0,48],[64,96]],"pjf":[[48,0],[0,64],[48,96]],"pmos":[[48,0],[0,80],[48,96]],"pmos4":[[48,0],[0,80],[48,96],[48,48]],"pnp":[[64,0],[0,48],[64,96]],"polcap":[[16,0],[16,64]],"res":[[16,16],[16,96]],"schottky":[[16,0],[16,64]],"sw":[[0,16],[0,96],[-48,80],[-48,32]],"voltage":[[0,16],[0,96]],"zener":[[16,0],[16,64]]};
const ROT = { R0: (x, y) => [x, y], R90: (x, y) => [-y, x], R180: (x, y) => [-x, -y], R270: (x, y) => [y, -x], M0: (x, y) => [-x, y], M90: (x, y) => [-y, -x], M180: (x, y) => [x, -y], M270: (x, y) => [y, x] };

function parseAsc(text) {
  const lines = text.split('\n'), syms = [], wires = [], flags = [], texts = [], frames = [];
  assert.equal(lines[0], 'Version 4');
  assert.match(lines[1], /^SHEET 1 \d+ \d+$/);
  for (const l of lines.slice(2)) {
    if (!l) continue; let m;
    if ((m = l.match(/^SYMBOL (\S+) (-?\d+) (-?\d+) (R0|R90|R180|R270|M0|M90|M180|M270)$/))) syms.push({ name: m[1], x: +m[2], y: +m[3], rot: m[4], attr: {} });
    else if ((m = l.match(/^SYMATTR (InstName|Value) (.*)$/))) syms.at(-1).attr[m[1]] = m[2];
    else if ((m = l.match(/^WIRE (-?\d+) (-?\d+) (-?\d+) (-?\d+)$/))) wires.push(m.slice(1).map(Number));
    else if ((m = l.match(/^FLAG (-?\d+) (-?\d+) (\S+)$/))) flags.push({ x: +m[1], y: +m[2], name: m[3] });
    else if ((m = l.match(/^TEXT (-?\d+) (-?\d+) (Left|Right|Center) (\d) ([!;])(.*)$/))) texts.push({ kind: m[5], body: m[6] });
    else if ((m = l.match(/^LINE Normal (-?\d+) (-?\d+) (-?\d+) (-?\d+)$/))) frames.push(m.slice(1).map(Number));
    else assert.fail('unparsed line: ' + l);
    assert.match(l, /^[\x20-\x7e]*$/, 'ASCII only');
  }
  return { syms, wires, flags, texts, frames };
}
// The netlist LTspice would build: wires join coincident ends, flags name nets, and a net
// without a flag gets a name of LTspice's own (here "?x_y").
function netlistOf({ syms, wires, flags }) {
  const parent = new Map(), add = k => parent.has(k) || parent.set(k, k);
  const find = k => { while (parent.get(k) !== k) k = parent.get(k); return k; };
  for (const [a, b, c, d] of wires) { add(a + ',' + b); add(c + ',' + d); parent.set(find(a + ',' + b), find(c + ',' + d)); }
  const label = new Map();
  for (const f of flags) { const k = f.x + ',' + f.y; add(k); const r = find(k); assert.ok(!label.has(r) || label.get(r) === f.name, 'two labels on one wire'); label.set(r, f.name); }
  const seen = new Set();
  const inside = (x, y, [x1, y1, x2, y2]) => (x1 === x2 && x === x1 && y > Math.min(y1, y2) && y < Math.max(y1, y2)) || (y1 === y2 && y === y1 && x > Math.min(x1, x2) && x < Math.max(x1, x2));
  const lines = syms.map(s => {
    assert.ok(PINS[s.name], 'stock symbol ' + s.name);
    return [s.attr.InstName, ...PINS[s.name].map(([px, py]) => {
      const [dx, dy] = ROT[s.rot](px, py), k = (s.x + dx) + ',' + (s.y + dy);
      assert.ok(!seen.has(k), 'two pins at one point'); seen.add(k); add(k);
      for (const w of wires) assert.ok(!inside(s.x + dx, s.y + dy, w), 'pin in the middle of a wire');
      return label.get(find(k)) ?? '?' + find(k).replace(',', '_');
    }), s.attr.Value].join(' ');
  });
  for (const [a, b, c, d] of wires) for (const [x, y] of [[a, b], [c, d]]) for (const w of wires) assert.ok(!inside(x, y, w), 'a wire end lands in the middle of another wire');
  return lines;
}

function boot() {
  const scope = vm.createContext({ console, performance, structuredClone, URL, TextEncoder, TextDecoder, crypto });
  scope.globalThis = scope; scope.self = scope;
  for (const f of ['netlist-input.js', 'compiler-symbols.js', 'browser-compiler.js', 'auto-layout.js', 'fixture-policy.js', 'series-rl.js', 'simulation-profile.js', 'asc-export.js'])
    vm.runInContext(file(f), scope, { filename: f });
  return graphRaw => {
    const graph = scope.ohmspireCircuitInput.parseGraph({ schema: 1, ...graphRaw, components: [...graphRaw.components, ground] });
    const c = scope.ohmspireAutoLayout(graph, scope.ohmspireCompilerSymbols, scope.ohmspireCompile, performance.now() + 8000, 1500, 1)[0];
    assert.ok(c, graphRaw.title + ': a layout fits');
    const profile = scope.resolveStudioSimulation(graph);
    assert.ok(profile, graphRaw.title + ': a qualified analysis');
    const netNames = {};
    for (const t of profile.probes.list) { const m = t.kind === 'node' && /^v\((\S+)\)$/.exec(t.expr); if (m) netNames[m[1]] = t.net; }
    const deck = profile.makeDeck();
    return { deck, netNames, out: scope.ohmspireAscExport({ deck, graph, svgText: c.svg, title: graphRaw.title, netNames }) };
  };
}

// Numbers compared by value, so 1e+3, 1000 and 1k agree; "DC 12" and "12" agree.
const SUF = { t: 1e12, g: 1e9, meg: 1e6, k: 1e3, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15 };
const num = t => { const z = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(meg|[tgkmunpf])?$/i.exec(t); return z ? String(Number((Number(z[1]) * (z[2] ? SUF[z[2].toLowerCase()] : 1)).toPrecision(5))) : t; };
const canon = l => l.replace(/[(),]/g, m => ' ' + m + ' ').replace(/\s+/g, ' ').trim().split(' ').filter(t => !/^dc$/i.test(t)).map(num);

function checkMatches({ deck, netNames, out }) {
  const asc = parseAsc(out.text), drawn = netlistOf(asc);
  const flagNames = new Set(['0', ...asc.flags.map(f => f.name)]);
  const directive = asc.texts.filter(t => t.kind === '!').flatMap(t => t.body.split('\\n'));
  const rn = n => n === '0' ? '0' : netNames[n] ?? n;
  const rx = t => t.replace(/\b([vV])\(([^()]*)\)/g, (m, v, a) => v + '(' + a.split(',').map(z => rn(z.trim())).join(',') + ')');
  let inSub = false, inCtl = false; const top = [];
  for (const raw of deck.split('\n').slice(1)) {
    const t = raw.trim();
    if (/^\.control/i.test(t)) inCtl = true; if (/^\.endc/i.test(t)) { inCtl = false; continue; }
    if (/^\.subckt/i.test(t)) inSub = true; if (/^\.ends/i.test(t)) { inSub = false; continue; }
    if (!inCtl && !inSub && t && !/^[.*+]/.test(t)) top.push(t);
  }
  const auto = new Map();
  for (const line of top) {
    const name = line.split(/\s+/)[0], shown = out.names?.[name] ?? name;
    const a = drawn.find(x => x.split(' ')[0] === shown), b = directive.find(x => x.split(' ')[0] === name);
    assert.ok(!!a !== !!b, name + ' appears exactly once');
    if (!a) continue;
    const f = (/^B/i.test(name) ? line.replace(/[{}]/g, '') : line).split(/\s+/).map((x, i) => i ? rx(rn(x)) : shown);
    let want = canon(f.join(' ')); const got = canon(a);
    if (/^M/i.test(name) && got.length === want.length - 1) want = [...want.slice(0, 4), ...want.slice(5)];
    assert.equal(got.length, want.length, 'drawn ' + a + ' matches simulated ' + f.join(' '));
    for (let i = 1; i < got.length; i++) if (got[i].startsWith('?')) {
      // An unlabelled net must stand for exactly one simulated net, and that net for one drawn net.
      assert.ok(!auto.has(got[i]) || auto.get(got[i]) === want[i], 'unlabelled net joins ' + auto.get(got[i]) + ' and ' + want[i]);
      for (const [k, v] of auto) assert.ok(k === got[i] || v !== want[i], 'net ' + want[i] + ' drawn as two pieces');
      auto.set(got[i], want[i]); got[i] = want[i];
    }
    assert.equal(got.join(' '), want.join(' '), 'drawn ' + a + ' matches simulated ' + f.join(' '));
  }
  const directiveNodes = new Set(directive.filter(l => /^[A-Z]/i.test(l)).flatMap(l => l.split(/\s+/).slice(1, 3)));
  let sub = false;
  for (const line of [...drawn, ...directive]) {
    if (/^\.subckt/i.test(line)) sub = true;
    if (/^\.ends/i.test(line)) { sub = false; continue; }
    if (sub || line.startsWith('.')) continue;
    for (const m of line.matchAll(/\b[vV]\(([^()]*)\)/g)) for (const n of m[1].split(',').map(z => z.trim()))
      if (!n.includes('.')) assert.ok(flagNames.has(n) || directiveNodes.has(n), 'expression node ' + n + ' exists in the drawing');
  }
  assert.ok(directive.some(l => /^\.tran /.test(l)), 'has .tran');
  return asc;
}

const check = boot();
const circuits = [
  { title: 'Relay changeover', transientStopUs: 10000, components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'S1', type: 'switch', value: 'Closed 1-6 ms', pins: { one: 'VIN', two: 'C' } },
    { ref: 'K1', type: 'relay', value: '12 V relay', pins: { COIL1: 'C', COIL2: '0', COM: 'VIN', NO: 'L', NC: 'NC1' } },
    { ref: 'LP1', type: 'lamp', value: '12 V 5 W', pins: { one: 'L', two: '0' } },
    { ref: 'R1', type: 'resistor', value: '1 kΩ', pins: { one: 'NC1', two: '0' } }] },
  { title: 'Transistors', components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'V2', type: 'pulse', value: '0 to 5 V', pins: { P: 'G', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '100 Ω', pins: { one: 'VCC', two: 'D' } },
    { ref: 'Q1', type: 'nmos', value: 'N-channel MOSFET', pins: { G: 'G', D: 'D', S: '0' } },
    { ref: 'R2', type: 'resistor', value: '10 kΩ', pins: { one: 'G', two: 'B' } },
    { ref: 'R3', type: 'resistor', value: '1 kΩ', pins: { one: 'VCC', two: 'CQ' } },
    { ref: 'Q2', type: 'npn', value: 'NPN BJT', pins: { B: 'B', C: 'CQ', E: '0' } }] },
  { title: 'Motor with flyback', transientStopUs: 200000, components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VIN', N: '0' } },
    { ref: 'M1', type: 'motor', value: '12 V motor', pins: { P: 'VIN', N: 'A' } },
    { ref: 'D1', type: 'diode', value: 'Silicon diode', pins: { A: 'A', K: 'VIN' } },
    { ref: 'R1', type: 'resistor', value: '1 Ω', pins: { one: 'A', two: '0' } }] },
  { title: 'Inverting amp', components: [
    { ref: 'V1', type: 'vdc', value: '12 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'V2', type: 'vdc', value: '12 V', pins: { P: '0', N: 'VEE' } },
    { ref: 'V3', type: 'vac', value: '100 mV peak', pins: { P: 'IN', N: '0' } },
    { ref: 'R1', type: 'resistor', value: '10 kΩ', pins: { one: 'IN', two: 'INN' } },
    { ref: 'R2', type: 'resistor', value: '100 kΩ', pins: { one: 'INN', two: 'OUT' } },
    { ref: 'U1', type: 'lm358', value: 'LM358', pins: { INP: '0', INN: 'INN', OUT: 'OUT', VCC: 'VCC', VEE: 'VEE' } }] },
  { title: '555 relay motor', transientStopUs: 1000000, components: [{"ref": "BT1", "type": "battery", "value": "12 V", "pins": {"P": "VCC", "N": "0"}}, {"ref": "U1", "type": "ne555", "value": "NE555", "pins": {"GND": "0", "TRIG": "THR", "OUT": "OUT", "RESET": "VCC", "CTRL": "CTL", "THR": "THR", "DIS": "DIS", "VCC": "VCC"}}, {"ref": "R1", "type": "resistor", "value": "1 kΩ", "pins": {"one": "VCC", "two": "DIS"}}, {"ref": "R2", "type": "resistor", "value": "68 kΩ", "pins": {"one": "DIS", "two": "THR"}}, {"ref": "C1", "type": "capacitor", "value": "10 µF", "pins": {"one": "THR", "two": "0"}}, {"ref": "C2", "type": "capacitor", "value": "10 nF", "pins": {"one": "CTL", "two": "0"}}, {"ref": "R3", "type": "resistor", "value": "1 kΩ", "pins": {"one": "OUT", "two": "B"}}, {"ref": "Q1", "type": "npn", "value": "NPN BJT", "pins": {"C": "COIL", "B": "B", "E": "0"}}, {"ref": "K1", "type": "relay", "value": "12 V relay", "pins": {"COIL1": "VCC", "COIL2": "COIL", "COM": "VCC", "NO": "MOT", "NC": "NC"}}, {"ref": "D1", "type": "diode", "value": "Silicon diode", "pins": {"A": "COIL", "K": "VCC"}}, {"ref": "M1", "type": "motor", "value": "12 V motor", "pins": {"P": "MOT", "N": "0"}}, {"ref": "D2", "type": "diode", "value": "Silicon diode", "pins": {"A": "0", "K": "MOT"}}, {"ref": "R4", "type": "resistor", "value": "1 kΩ", "pins": {"one": "MOT", "two": "LEDA"}}, {"ref": "D3", "type": "led", "value": "LED", "pins": {"A": "LEDA", "K": "0"}}] },
];

for (const raw of circuits) test('.asc export reads back as the simulated netlist: ' + raw.title, () => {
  const result = check(raw);
  const asc = checkMatches(result);
  assert.ok(asc.syms.length >= 3);
});

test('.asc export frames parts that have no stock LTspice symbol, with leads to their pins, and keeps their SPICE lines', () => {
  const result = check(circuits[3]);
  assert.deepEqual([...result.out.partsWithoutSymbol], ['U1']);
  const asc = parseAsc(result.out.text);
  assert.ok(asc.texts.some(t => t.kind === ';' && /^U1\\nLM358$/.test(t.body)), 'the frame is named with the part and its value');
  for (const role of ['INP', 'INN', 'OUT', 'VCC', 'VEE']) assert.ok(asc.texts.some(t => t.kind === ';' && t.body === role), 'pin ' + role + ' is named');
  assert.ok(asc.frames.length >= 4 + 5, 'a frame and a lead for each pin');
  assert.ok(asc.texts.some(t => t.kind === '!' && /^XU1 /m.test(t.body.split('\\n').join('\n'))));
  assert.ok(asc.texts.some(t => t.kind === '!' && /\.subckt /i.test(t.body)));
});

test('.asc export joins drawn parts with real wires and uses clean names and values', () => {
  const result = check(circuits[1]);
  const asc = parseAsc(result.out.text), drawn = netlistOf(asc);
  assert.ok(asc.wires.length >= 6, 'parts are wired, not only labelled');
  assert.ok(drawn.some(l => /^V1 /.test(l)) && !drawn.some(l => /^VV1 /.test(l)), drawn.join('\n'));
  assert.ok(drawn.some(l => /^R1 \S+ \S+ 100$/.test(l)) && drawn.some(l => /^R2 \S+ \S+ 10k$/.test(l)), drawn.join('\n'));
  assert.ok(!/e\+\d/.test(asc.syms.map(s => s.attr.Value).join(' ')), 'no raw exponents in values');
});

test('.asc export renames nodes inside behavioural expressions', () => {
  const result = check(circuits[0]);
  const directive = parseAsc(result.out.text).texts.filter(t => t.kind === '!').flatMap(t => t.body.split('\\n'));
  assert.ok(directive.some(l => /^BK1A \S+ 0 V=abs\(v\(C,\S+\)\)$/.test(l)), directive.join('\n'));
});

test('a layout drawn from a reordered list still returns the parts in the order given', () => {
  const scope = vm.createContext({ console, performance, structuredClone, URL, TextEncoder, TextDecoder, crypto });
  scope.globalThis = scope; scope.self = scope;
  for (const f of ['netlist-input.js', 'compiler-symbols.js', 'browser-compiler.js', 'auto-layout.js'])
    vm.runInContext(file(f), scope, { filename: f });
  // A lab-sheet 555 monostable with the chip near the end: it only fits once the chip is placed early.
  const graph = scope.ohmspireCircuitInput.parseGraph({ schema: 1, title: '555 monostable', components: [
    { ref: 'V1', type: 'vdc', value: '9 V', pins: { P: 'VCC', N: '0' } },
    { ref: 'S1', type: 'pbno', value: 'Held 10-20 ms', pins: { one: 'TRIG', two: '0' } },
    { ref: 'R1', type: 'resistor', value: '10 kΩ', pins: { one: 'VCC', two: 'TRIG' } },
    { ref: 'R2', type: 'resistor', value: '100 kΩ', pins: { one: 'VCC', two: 'THR' } },
    { ref: 'C1', type: 'capacitor', value: '1 µF', pins: { one: 'THR', two: '0' } },
    { ref: 'C2', type: 'capacitor', value: '10 nF', pins: { one: 'CTL', two: '0' } },
    { ref: 'U1', type: 'ne555', value: 'NE555', pins: { GND: '0', TRIG: 'TRIG', OUT: 'VOUT', RESET: 'VCC', CTRL: 'CTL', THR: 'THR', DIS: 'THR', VCC: 'VCC' } },
    { ref: 'R3', type: 'resistor', value: '1 kΩ', pins: { one: 'VOUT', two: '0' } }, ground] });
  const out = scope.ohmspireAutoLayout(graph, scope.ohmspireCompilerSymbols, scope.ohmspireCompile, performance.now() + 15000, 1500, 4);
  assert.ok(out.length);
  for (const c of out) assert.equal(JSON.stringify(c.project.design_inputs), JSON.stringify(graph), 'the page compares this with what it sent');
});
