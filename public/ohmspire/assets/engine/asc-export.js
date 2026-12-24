'use strict';
// LTspice schematic (.asc) export, built from the same ngspice deck that Studio simulates and
// laid out like Studio's own drawing. Studio's wires are copied across (scaled to LTspice's grid),
// and every part that is a single stock LTspice element (resistor, capacitor, inductor, source,
// diode, transistor) is placed as that symbol where it sits in Studio, turned to match, with short
// wires to Studio's pin ends. Parts Studio models with several SPICE lines (relay, switch, 555,
// motor, gates, op-amps, potentiometer) are drawn as a labelled frame: their pin ends carry net
// labels and their SPICE lines go into a directive with the same node names, so the exported
// circuit still simulates. Models, subcircuits, options and the .tran line follow as directives.
// Pin positions come from LTspice's own symbol files (lib/sym/*.asy).
(function () {
// name: [symbol, [[x, y], ...] in SpiceOrder]
const SYM = {
  R: ['res', [[16, 16], [16, 96]]],
  C: ['cap', [[16, 0], [16, 64]]],
  L: ['ind', [[16, 16], [16, 96]]],
  V: ['voltage', [[0, 16], [0, 96]]],
  I: ['current', [[0, 0], [0, 80]]],
  D: ['diode', [[16, 0], [16, 64]]],
  npn: ['npn', [[64, 0], [0, 48], [64, 96]]],
  pnp: ['pnp', [[64, 0], [0, 48], [64, 96]]],
  nmos: ['nmos', [[48, 0], [0, 80], [48, 96]]],
  pmos: ['pmos', [[48, 0], [0, 80], [48, 96]]],
  nmos4: ['nmos4', [[48, 0], [0, 80], [48, 96], [48, 48]]],
  pmos4: ['pmos4', [[48, 0], [0, 80], [48, 96], [48, 48]]],
  njf: ['njf', [[48, 0], [0, 64], [48, 96]]],
  pjf: ['pjf', [[48, 0], [0, 64], [48, 96]]],
  S: ['sw', [[0, 16], [0, 96], [-48, 80], [-48, 32]]],
  BV: ['bv', [[0, 16], [0, 96]]],
  BI: ['bi', [[0, 0], [0, 80]]],
  E: ['e', [[0, 16], [0, 96], [-48, 32], [-48, 80]]],
  G: ['g', [[0, 96], [0, 16], [-48, 32], [-48, 80]]],
  F: ['f', [[0, 0], [0, 80]]],
  H: ['h', [[0, 16], [0, 96]]]
};
const NODES = { R: 2, C: 2, L: 2, V: 2, I: 2, D: 2, Q: 3, J: 3, S: 4, B: 2, E: 4, G: 4, F: 2, H: 2 };
// Studio parts drawn as one stock symbol.
const DRAWN = new Set(['resistor', 'capacitor', 'ecap', 'inductor', 'vdc', 'battery', 'pulse', 'vac', 'diode', 'led', 'zener',
  'schottky', 'lamp', 'buzzer', 'ldr', 'ntc', 'npn', 'pnp', 'nmos', 'pmos', 'njfet', 'pjfet']);
const SCALE = 0.64; // Studio's 50-unit grid becomes 32 on LTspice's 16-unit grid
// LTspice orientations: R90 maps (x, y) to (-y, x); M mirrors x first.
const ORIENT = {
  R0: ([x, y]) => [x, y], R90: ([x, y]) => [-y, x], R180: ([x, y]) => [-x, -y], R270: ([x, y]) => [y, -x],
  M0: ([x, y]) => [-x, y], M90: ([x, y]) => [-y, -x], M180: ([x, y]) => [x, -y], M270: ([x, y]) => [y, x]
};

// A plain number as an engineer writes it: 1e+3 -> 1k, 1e-2 -> 10m, 9.9999999999e-6 -> 10u.
const UNITS = [[1e12, 'T'], [1e9, 'G'], [1e6, 'Meg'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'u'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f']];
function eng(x) {
  if (!Number.isFinite(x)) return String(x);
  if (x === 0) return '0';
  const a = Math.abs(x);
  let i = UNITS.findIndex(([s]) => a >= s * 0.9999995);
  if (i < 0) i = UNITS.length - 1;
  let v = Number((x / UNITS[i][0]).toPrecision(6));
  if (Math.abs(v) >= 1000 && i > 0) { i--; v = Number((x / UNITS[i][0]).toPrecision(6)); }
  return String(v) + UNITS[i][1];
}
const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
const tidy = t => NUMBER.test(t) ? eng(Number(t)) : t;
// Tidy every bare number in a part or source value, inside PULSE(...) and the like too.
const tidyValue = v => v.replace(/(^|[\s(,])([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)(?=$|[\s),])/g, (m, pre, n) => pre + eng(Number(n)))
  .replace(/^DC\s+(\S+)$/i, '$1');

// Split the deck into top-level element lines and directive lines (models, subcircuits, options, .tran).
function splitDeck(deck) {
  const lines = deck.split(/\r?\n/), elements = [], directives = [];
  let inSub = false, inControl = false, tran = null;
  for (let k = 1; k < lines.length; k++) { // line 0 is the SPICE title
    const line = lines[k].trim();
    if (!line || line.startsWith('*')) continue;
    const low = line.toLowerCase();
    if (low.startsWith('.control')) { inControl = true; continue; }
    if (low.startsWith('.endc')) { inControl = false; continue; }
    if (inControl) { if (/^tran\s/.test(low)) tran = '.' + line.split(/\s+/).map((t, i) => i ? tidy(t) : t).join(' '); continue; }
    if (low.startsWith('.subckt')) inSub = true;
    if (inSub || line.startsWith('.') || line.startsWith('+')) {
      if (low !== '.end') directives.push(line);
      if (low.startsWith('.ends')) inSub = false;
      continue;
    }
    elements.push(line);
  }
  if (tran) directives.push(tran);
  return { elements, directives: directives.map(ltB) };
}

function modelTypes(directives) {
  const types = new Map();
  for (const d of directives) {
    const m = d.match(/^\.model\s+(\S+)\s+([A-Za-z]+)/i);
    if (m) types.set(m[1].toUpperCase(), m[2].toUpperCase());
  }
  return types;
}

// Which symbol an element line takes, and how many leading fields are nodes; null = no stock symbol.
function symbolFor(fields, types) {
  const kind = fields[0][0].toUpperCase();
  if (kind === 'Q') { const t = types.get((fields[4] ?? '').toUpperCase()); return t === 'PNP' ? ['pnp', 3] : t === 'NPN' ? ['npn', 3] : null; }
  if (kind === 'M') {
    const t = types.get((fields[5] ?? '').toUpperCase()), p = t === 'PMOS' ? 'pmos' : t === 'NMOS' ? 'nmos' : null;
    if (!p) return null;
    return fields[4] === fields[3] ? [p, 4, true] : [p + '4', 4];
  }
  if (kind === 'J') { const t = types.get((fields[4] ?? '').toUpperCase()); return t === 'PJF' ? ['pjf', 3] : t === 'NJF' ? ['njf', 3] : null; }
  if (kind === 'B') { const rest = fields.slice(3).join(' '); return /^v\s*=/i.test(rest) ? ['BV', 2] : /^i\s*=/i.test(rest) ? ['BI', 2] : null; }
  if (kind in NODES && kind in SYM || ['S', 'E', 'G', 'F', 'H'].includes(kind)) return [kind, NODES[kind]];
  return null;
}

// Which Studio part an element belongs to: the longest part reference found right after its letter.
function ownerOf(name, refs) {
  const body = name.slice(1).toUpperCase();
  let best = null;
  for (const r of refs) if (body.startsWith(r.toUpperCase()) && (!best || r.length > best.length)) best = r;
  return best;
}
// How many leading fields of an element line are nodes (null: all but the last, for X lines).
function nodeCount(f) {
  const kind = f[0][0].toUpperCase();
  if (kind === 'X') { let last = f.length - 1; while (last > 1 && f[last].includes('=')) last--; return last - 1; }
  if (kind === 'K') return 0;
  return NODES[kind] ?? null;
}

const ascii = s => s.replace(/[^\x20-\x7e]/g, '?');
// ngspice wraps behavioural expressions in braces; LTspice reads B-source expressions (and .param
// names inside them) without braces, so they are dropped on B lines only.
const ltB = line => /^B\S*\s/i.test(line.trim()) ? line.replace(/[{}]/g, '') : line;

const key = ([x, y]) => x + ',' + y;
const straight = (a, b, c) => (a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1]);
// Is p on segment [a, b], ends included?
function onSeg(p, [a, b]) {
  if (a[0] === b[0]) return p[0] === a[0] && p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);
  if (a[1] === b[1]) return p[1] === a[1] && p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]);
  return false;
}
// Where two axis-aligned segments meet: null, a point, or 'overlap'.
function meet([a, b], [c, d]) {
  const x1 = Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0])), x2 = Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0]));
  const y1 = Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1])), y2 = Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1]));
  if (x1 > x2 || y1 > y2) return null;
  return x1 === x2 && y1 === y2 ? [x1, y1] : 'overlap';
}

// Studio's drawing as geometry: part transforms and wire segments, read from its SVG text.
function readSvg(svgText) {
  const parts = new Map(), segs = [];
  for (const m of svgText.matchAll(/<g\b([^>]*\bdata-ref="([^"]+)"[^>]*)>/g)) {
    const t = m[1].match(/transform="matrix\(([^)]*)\)"/);
    if (t) parts.set(m[2], t[1].trim().split(/[\s,]+/).map(Number));
  }
  for (const m of svgText.matchAll(/<(line|path)\b([^>]*\bdata-wire="([^"]*)"[^>]*?)\/?>/g)) {
    const attrs = m[2], get = n => (attrs.match(new RegExp('\\b' + n + '="([^"]*)"')) ?? [])[1];
    let a, b;
    if (m[1] === 'line') { a = [+get('x1'), +get('y1')]; b = [+get('x2'), +get('y2')]; }
    else { // a hop over another wire: its two ends, joined straight (LTspice never joins plain crossings)
      const nums = (get('d') ?? '').match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      if (nums.length < 4) continue;
      a = [nums[0], nums[1]]; b = [nums.at(-2), nums.at(-1)];
    }
    if ([...a, ...b].every(Number.isFinite)) segs.push([a, b]);
  }
  return { parts, segs };
}
function svgTextOf(svg) {
  if (typeof svg === 'string') return svg;
  if (svg && typeof svg.outerHTML === 'string') return svg.outerHTML;
  return '';
}

globalThis.ohmspireAscExport = function ohmspireAscExport({ deck, graph, svg, svgText, title = 'Ohmspire circuit', netNames = {} }) {
  const { elements, directives } = splitDeck(deck);
  const types = modelTypes(directives);
  const refs = graph.components.map(p => p.ref);
  const rename = n => n === '0' ? '0' : (netNames[n] ?? n);
  // Behavioural sources name nodes inside v(...); those follow the same renaming as the pins.
  const renameExpr = text => text.replace(/\b([vV])\(([^()]*)\)/g, (m, v, args) => v + '(' + args.split(',').map(a => rename(a.trim())).join(',') + ')');
  const bank = globalThis.ohmspireCompilerSymbols ?? {};
  const S = v => Math.round(v * SCALE / 16) * 16;
  const geo = readSvg(svgTextOf(svgText ?? svg));

  // Studio's pin ends for every part: anchor p and escape end q, scaled.
  const pinsOf = new Map();
  for (const p of graph.components) {
    const m = geo.parts.get(p.ref), sy = bank[p.type];
    if (!m || !sy) continue;
    const at = ([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    const list = Object.entries(sy.pins).map(([role, [local, normal]]) => {
      const pp = at(local), qq = [pp[0] + m[0] * normal[0] + m[2] * normal[1], pp[1] + m[1] * normal[0] + m[3] * normal[1]];
      return { role, net: p.pins[role], p: pp.map(S), q: qq.map(S) };
    });
    const frame = sy.body ? [at([sy.body[0], sy.body[1]]), at([sy.body[2], sy.body[3]])].map(v => v.map(S)) : null;
    pinsOf.set(p.ref, { list, frame });
  }
  const pinList = ref => pinsOf.get(ref)?.list ?? [];

  // Group the deck by owner and pick the parts that are one stock symbol each.
  const owned = new Map(), loose = [];
  for (const line of elements) {
    const f = line.split(/\s+/), owner = ownerOf(f[0], refs);
    if (!owner) { loose.push(f); continue; }
    if (!owned.has(owner)) owned.set(owner, []);
    owned.get(owner).push(f);
  }
  const drawn = new Map();
  for (const part of graph.components) {
    const fs = owned.get(part.ref);
    if (!DRAWN.has(part.type) || fs?.length !== 1 || !pinsOf.has(part.ref)) continue;
    const f = fs[0], sym = symbolFor(f, types);
    if (!sym) continue;
    const [k, count, bodyTied] = sym, [base, local] = SYM[k];
    const nodes = f.slice(1, 1 + (bodyTied ? 3 : count)).map(rename);
    const left = pinList(part.ref).slice(), roles = [];
    for (const n of nodes) { const i = left.findIndex(x => x.net === n); if (i < 0) break; roles.push(left.splice(i, 1)[0]); }
    if (roles.length !== nodes.length || left.length) continue;
    const asy = k === 'D' ? ({ led: 'LED', zener: 'zener', schottky: 'schottky' }[part.type] ?? base) : k === 'C' && part.type === 'ecap' ? 'polcap' : base;
    drawn.set(part.ref, { f, asy, local: local.slice(0, nodes.length), count, nodes, roles });
  }
  const boxed = graph.components.filter(p => p.type !== 'ground' && !drawn.has(p.ref));

  // Element names: VV1 becomes V1 where the part's own name already starts with the element's letter.
  const names = new Map(), taken = new Set(elements.map(l => l.split(/\s+/)[0].toUpperCase()));
  for (const [ref, d] of drawn) {
    const old = d.f[0], letter = old[0].toUpperCase();
    if (ref[0].toUpperCase() === letter && old.toUpperCase() === letter + ref.toUpperCase() && !taken.has(ref.toUpperCase())) names.set(old, ref);
  }
  const renameRefs = line => { let out = line; for (const [a, b] of names) out = out.replace(new RegExp('(?<![\\w.])' + a + '(?![\\w.])', 'gi'), b); return out; };

  // Studio's wires, scaled, plus short wires from each symbol pin to Studio's pin end.
  const segs = geo.segs.map(([a, b]) => [a.map(S), b.map(S)]).filter(([a, b]) => key(a) !== key(b));
  const symbols = [], symPins = new Set(), labelled = [];
  const route = (A, B, out) => {
    if (A[0] === B[0] || A[1] === B[1]) return [[A, B]];
    const C = Math.abs(out[0]) >= Math.abs(out[1]) ? [B[0], A[1]] : [A[0], B[1]]; // leave the pin outward first
    return [[A, C], [C, B]];
  };
  for (const [ref, d] of drawn) {
    const targets = d.roles.map(r => r.p), outs = d.roles.map(r => [r.q[0] - r.p[0], r.q[1] - r.p[1]]);
    let best = null;
    for (const [name, T] of Object.entries(ORIENT)) {
      if (name[0] === 'M' && d.local.length < 3) continue;
      const L = d.local.map(T);
      const med = ax => { const v = L.map((l, i) => targets[i][ax] - l[ax]).sort((a, b) => a - b); return Math.round(v[(v.length - 1) >> 1] / 16) * 16; };
      const o = [med(0), med(1)], A = L.map(l => [l[0] + o[0], l[1] + o[1]]);
      const c = [A.reduce((s, a) => s + a[0], 0) / A.length, A.reduce((s, a) => s + a[1], 0) / A.length];
      let cost = name[0] === 'M' ? 1 : 0;
      const wires = [], ends = [];
      A.forEach((a, i) => {
        const B = targets[i], out = [a[0] - c[0], a[1] - c[1]];
        cost += Math.abs(B[0] - a[0]) + Math.abs(B[1] - a[1]);
        // A wire that heads back across the symbol, or against Studio's own pin direction, looks wrong.
        if ((B[0] - a[0]) * out[0] + (B[1] - a[1]) * out[1] < 0) cost += 4000;
        if ((B[0] - a[0]) * outs[i][0] + (B[1] - a[1]) * outs[i][1] > 0) cost += 4000;
        if (key(a) !== key(B)) for (const w of route(a, B, out)) { wires.push(w); ends.push(B); }
      });
      // No symbol pin on an existing wire, and the new wires touch nothing but their own pin end.
      if (A.some((a, i) => segs.some(s => onSeg(a, s) && key(a) !== key(targets[i])))) continue;
      const bad = wires.some((w, i) => segs.some(s => { const x = meet(w, s); return x && (x === 'overlap' || key(x) !== key(ends[i]) || !(key(s[0]) === key(ends[i]) || key(s[1]) === key(ends[i]))); })) ||
        wires.some((w, i) => wires.some((v, j) => { if (j <= i) return false; const x = meet(w, v); if (!x) return false; if (x === 'overlap') return true; return !(ends[i] === ends[j] && (key(x) === key(w[1]) && key(x) === key(v[0]))); }));
      if (bad) continue;
      if (!best || cost < best.cost) best = { name, o, A, wires, cost };
    }
    if (!best) { // nothing fits cleanly: a label on each pin instead
      const n = targets.length, c = targets.reduce((s, t) => [s[0] + t[0] / n, s[1] + t[1] / n], [0, 0]).map(v => Math.round(v / 16) * 16);
      best = { name: 'R0', o: c, A: d.local.map(l => [l[0] + c[0], l[1] + c[1]]), wires: [], labels: true };
    }
    const value = tidyValue(renameExpr(ltB(d.f.join(' ')).split(/\s+/).slice(1 + d.count).join(' ')));
    symbols.push(`SYMBOL ${d.asy} ${best.o[0]} ${best.o[1]} ${best.name}`, `SYMATTR InstName ${names.get(d.f[0]) ?? d.f[0]}`, `SYMATTR Value ${ascii(value)}`);
    best.A.forEach((a, i) => {
      symPins.add(key(a));
      if (best.labels) { const stub = [a[0], a[1] + (i ? 32 : -32)]; segs.push([a, stub]); labelled.push([stub, d.nodes[i]], [targets[i], d.nodes[i]]); }
    });
    segs.push(...best.wires);
  }

  // One graph of wire ends; islands are the sets joined by shared ends.
  const parent = new Map(), adj = new Map(), pt = new Map();
  const find = k => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  const add = (k, p) => { if (!parent.has(k)) { parent.set(k, k); adj.set(k, new Set()); pt.set(k, p); } };
  for (const [a, b] of segs) {
    const ka = key(a), kb = key(b); add(ka, a); add(kb, b);
    parent.set(find(ka), find(kb)); adj.get(ka).add(kb); adj.get(kb).add(ka);
  }
  const islandNet = new Map();
  for (const part of graph.components) for (const r of pinList(part.ref)) if (parent.has(key(r.p))) islandNet.set(find(key(r.p)), r.net);

  // Labels: every ground symbol, the pins of framed parts, and nets the directives name or Studio splits.
  const flags = new Map();
  const flagAt = (p, net) => { if (!flags.has(key(p))) flags.set(key(p), net); };
  for (const part of graph.components) if (part.type === 'ground') for (const r of pinList(part.ref)) flagAt(r.p, '0');
  for (const part of boxed) for (const r of pinList(part.ref)) if (r.net !== '0' && parent.has(key(r.p))) flagAt(r.p, r.net);
  for (const [p, net] of labelled) flagAt(p, net);
  const mentioned = new Set(), directiveF = [...boxed.flatMap(p => owned.get(p.ref) ?? []), ...loose];
  for (const f of directiveF) {
    const count = nodeCount(f);
    for (const n of count === null ? [] : f.slice(1, 1 + count)) mentioned.add(rename(n));
    for (const m of f.join(' ').matchAll(/\b[vV]\(([^()]*)\)/g)) for (const a of m[1].split(',')) mentioned.add(rename(a.trim()));
  }
  for (const [, d] of drawn) for (const m of d.f.join(' ').matchAll(/\b[vV]\(([^()]*)\)/g)) for (const a of m[1].split(',')) mentioned.add(rename(a.trim()));
  const islandsOf = new Map();
  for (const [root, net] of islandNet) { if (!islandsOf.has(net)) islandsOf.set(net, []); islandsOf.get(net).push(root); }
  const named = new Set([...flags.keys()].filter(k => parent.has(k)).map(find));
  for (const [net, roots] of islandsOf) {
    if (net === '0' || !(mentioned.has(net) || roots.length > 1)) continue;
    for (const root of roots) {
      if (named.has(root)) continue;
      let spot = null; // the escape end of the first Studio pin on this island
      for (const part of graph.components) for (const r of pinList(part.ref)) if (!spot && parent.has(key(r.p)) && find(key(r.p)) === root && parent.has(key(r.q)) && !symPins.has(key(r.q))) spot = r.q;
      if (spot) { flagAt(spot, net); named.add(root); }
    }
  }

  // Each straight run becomes one wire; runs break at corners, junctions, pins and labels.
  const stops = new Set([...symPins, ...flags.keys()]);
  for (const part of graph.components) for (const r of pinList(part.ref)) stops.add(key(r.p));
  const isStop = k => { if (stops.has(k) || adj.get(k).size !== 2) return true; const [u, v] = [...adj.get(k)]; return !straight(pt.get(u), pt.get(k), pt.get(v)); };
  const done = new Set(), edge = (a, b) => a < b ? a + '|' + b : b + '|' + a, wires = [];
  const walk = (k, n) => {
    let prev = k, cur = n; done.add(edge(k, n));
    while (!isStop(cur) && cur !== k) { const next = [...adj.get(cur)].find(x => x !== prev); done.add(edge(cur, next)); prev = cur; cur = next; }
    wires.push([pt.get(k), pt.get(cur)]);
  };
  for (const [k, ns] of adj) if (isStop(k)) for (const n of ns) if (!done.has(edge(k, n))) walk(k, n);
  for (const [k, ns] of adj) for (const n of ns) if (!done.has(edge(k, n))) { stops.add(k); walk(k, n); } // a closed loop with no stop

  const body = [];
  for (const [a, b] of wires) body.push(`WIRE ${a[0]} ${a[1]} ${b[0]} ${b[1]}`);
  for (const [k, net] of flags) body.push(`FLAG ${k.replace(',', ' ')} ${ascii(net)}`);
  body.push(...symbols);

  // Framed parts: a box where Studio draws the part, named with its value.
  const notes = [];
  for (const part of boxed) {
    const frame = pinsOf.get(part.ref)?.frame;
    if (!frame) continue;
    const [[x1, y1], [x2, y2]] = frame, l = Math.min(x1, x2), r = Math.max(x1, x2), t = Math.min(y1, y2), b = Math.max(y1, y2);
    body.push(`LINE Normal ${l} ${t} ${r} ${t}`, `LINE Normal ${r} ${t} ${r} ${b}`, `LINE Normal ${r} ${b} ${l} ${b}`, `LINE Normal ${l} ${b} ${l} ${t}`);
    // Each pin gets a lead from the frame to its end, with the pin's name inside the frame,
    // so the wires visibly reach the part instead of stopping short of an empty box.
    for (const r0 of pinList(part.ref)) {
      const [px, py] = r0.p, ix = Math.min(r, Math.max(l, px)), iy = Math.min(b, Math.max(t, py));
      if (ix !== px || iy !== py) body.push(`LINE Normal ${px} ${py} ${ix} ${iy}`);
      const side = ix === l && px < l ? 'Left' : ix === r && px > r ? 'Right' : null;
      const tx = side === 'Left' ? ix + 6 : side === 'Right' ? ix - 6 : ix, ty = iy === t && py < t ? iy + 14 : iy === b && py > b ? iy - 14 : iy;
      notes.push({ ref: part.ref, x: tx, y: ty, align: side === 'Right' ? 'Right' : side === 'Left' ? 'Left' : 'Center', size: 0, text: r0.role });
    }
    notes.push({ ref: part.ref, x: Math.round((l + r) / 32) * 16, y: Math.round((t + b) / 32) * 16, align: 'Center', text: part.ref + '\\n' + part.value });
  }
  const subLines = directiveF.map(f => {
    const count = nodeCount(f), nodes = count === null ? f.slice(1) : f.slice(1, 1 + count);
    return renameRefs(ltB([f[0], ...(count === null ? nodes : nodes.map(rename)), ...(count === null ? [] : f.slice(1 + count).map(renameExpr))].join(' ')));
  });

  // Sheet size and the text blocks under the drawing.
  let maxX = 0, maxY = 0, minX = Infinity, minY = Infinity;
  for (const l of body) { const m = l.match(/^(?:WIRE|FLAG|SYMBOL \S+|LINE Normal) (-?\d+) (-?\d+)/); if (m) { maxX = Math.max(maxX, +m[1]); maxY = Math.max(maxY, +m[2]); minX = Math.min(minX, +m[1]); minY = Math.min(minY, +m[2]); } }
  if (!Number.isFinite(minX)) { minX = 0; minY = 0; }
  const textY = maxY + 160, out = ['Version 4', `SHEET 1 ${Math.max(880, maxX - minX + 400)} ${Math.max(680, maxY - minY + 600)}`];
  out.push(...body);
  for (const n of notes) out.push(`TEXT ${n.x} ${n.y} ${n.align ?? 'Left'} ${n.size ?? 1} ;${ascii(n.text)}`);
  out.push(`TEXT ${minX} ${textY} Left 2 ;${ascii(title)}\\nExported from Ohmspire Circuit Studio. Illustrative models, not hardware validation.`);
  if (subLines.length) out.push(`TEXT ${minX} ${textY + 96} Left 2 !${subLines.map(ascii).join('\\n')}`);
  out.push(`TEXT ${minX} ${textY + 96 + 32 * (subLines.length + 1)} Left 2 !${directives.map(renameRefs).map(ascii).join('\\n')}`);
  return { text: out.join('\n') + '\n', placed: [...drawn.values()].map(d => names.get(d.f[0]) ?? d.f[0]), names: Object.fromEntries(names),
    inDirective: subLines.map(l => l.split(' ')[0]), partsWithoutSymbol: boxed.map(p => p.ref) };
};
globalThis.ohmspireAscSymbols = SYM; // for tests
globalThis.ohmspireAscEng = eng; // for tests
})();
