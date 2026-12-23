'use strict';
// LTspice schematic (.asc) export, built from the same ngspice deck that Studio simulates.
// Every top-level element with a built-in LTspice symbol (R, C, L, V, I, D, Q, M, J, S, B, E, F, G, H)
// is placed as that symbol, near the part it belongs to on Studio's drawing. Each pin gets a short
// wire and a net label, so connectivity comes from the labels and never from where symbols happen
// to sit. Elements LTspice has no stock symbol for (subcircuit instances such as the motor, gates
// and op-amps, and coupling lines) go into a SPICE directive block with the same node names, so
// the exported circuit still simulates. Models, subcircuits, options and the .tran line follow
// as directives. Pin positions come from LTspice's own symbol files (lib/sym/*.asy).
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
const CELL = 224, STUB = 32;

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
    if (inControl) { if (/^tran\s/.test(low)) tran = '.' + line; continue; }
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

// Which symbol an element line takes, and how many leading fields are nodes; null = directive.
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

const ascii = s => s.replace(/[^\x20-\x7e]/g, '?');
// ngspice wraps behavioural expressions in braces; LTspice reads B-source expressions (and .param
// names inside them) without braces, so they are dropped on B lines only.
const ltB = line => /^B\S*\s/i.test(line.trim()) ? line.replace(/[{}]/g, '') : line;

globalThis.ohmspireAscExport = function ohmspireAscExport({ deck, graph, svg, title = 'Ohmspire circuit', netNames = {} }) {
  const { elements, directives } = splitDeck(deck);
  const types = modelTypes(directives);
  const refs = graph.components.map(p => p.ref);
  const rename = n => n === '0' ? '0' : (netNames[n] ?? n);
  // Behavioural sources name nodes inside v(...); those must follow the same renaming as the pins.
  const renameExpr = text => text.replace(/\b([vV])\(([^()]*)\)/g, (m, v, args) => v + '(' + args.split(',').map(a => rename(a.trim())).join(',') + ')');
  // Where each part sits on Studio's drawing, scaled to LTspice units.
  const at = new Map();
  for (const g of svg?.querySelectorAll?.('.ss-symbols > g[data-ref]') ?? []) {
    const m = g.getAttribute('transform')?.match(/-?\d+(?:\.\d+)?/g)?.map(Number);
    if (m?.length === 6) at.set(g.dataset.ref, [m[4], m[5]]);
  }
  const taken = new Set(), out = ['Version 4'], body = [], extra = [], placed = [], notes = [];
  const cellFor = (ref, k) => {
    const [x, y] = at.get(ref) ?? [0, 0];
    let cx = Math.round(x * 0.64 / CELL) + k, cy = Math.round(y * 0.64 / CELL);
    while (taken.has(cx + ',' + cy)) cx++;
    taken.add(cx + ',' + cy);
    return [cx * CELL, cy * CELL];
  };
  const perOwner = new Map();
  for (const line of elements) {
    const f = line.split(/\s+/), owner = ownerOf(f[0], refs) ?? '';
    const sym = symbolFor(f, types);
    if (!sym) { extra.push({ line, f, owner }); continue; }
    const [key, count, bodyTied] = sym, [base, pins] = SYM[key];
    const ownerType = graph.components.find(p => p.ref === owner)?.type;
    // Same pins, the symbol that matches the part: LED, Zener, Schottky and polarised capacitor.
    const asy = key === 'D' ? ({ led: 'LED', zener: 'zener', schottky: 'schottky' }[ownerType] ?? base) : key === 'C' && ownerType === 'ecap' ? 'polcap' : base;
    const k = perOwner.get(owner) ?? 0; perOwner.set(owner, k + 1);
    const [ox, oy] = cellFor(owner, k);
    const nodes = f.slice(1, 1 + count).map(rename);
    const value = renameExpr(ltB(f.join(' ')).split(/\s+/).slice(1 + count).join(' '));
    body.push(`SYMBOL ${asy} ${ox} ${oy} R0`, `SYMATTR InstName ${f[0]}`, `SYMATTR Value ${ascii(value)}`);
    const used = pins;
    const xs = used.map(p => p[0]), ys = used.map(p => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    used.forEach(([px, py], i) => {
      if (bodyTied && i === 3) return; // 3-pin MOSFET symbols tie the body to the source themselves
      const dx = px - cx, dy = py - cy;
      const [sx, sy] = Math.abs(dy) > Math.abs(dx) ? [0, Math.sign(dy) || 1] : [Math.sign(dx) || 1, 0];
      const x1 = ox + px, y1 = oy + py, x2 = x1 + sx * STUB, y2 = y1 + sy * STUB;
      body.push(`WIRE ${x1} ${y1} ${x2} ${y2}`, `FLAG ${x2} ${y2} ${nodes[i]}`);
    });
    placed.push(f[0]);
  }
  // Parts with no stock LTspice symbol: their SPICE lines go into a directive, node names unchanged.
  const subLines = [];
  for (const { f, owner } of extra) {
    const kind = f[0][0].toUpperCase();
    let count = kind === 'X' ? null : kind === 'K' ? 0 : NODES[kind] ?? null;
    if (kind === 'X') { // nodes run up to the subcircuit name, which is the last field without '='
      let last = f.length - 1; while (last > 1 && f[last].includes('=')) last--;
      count = last - 1;
    }
    const nodes = count === null ? f.slice(1) : f.slice(1, 1 + count);
    subLines.push(ltB([f[0], ...(count === null ? nodes : nodes.map(rename)), ...(count === null ? [] : f.slice(1 + count).map(renameExpr))].join(' ')));
    const part = graph.components.find(p => p.ref === owner);
    if (part && !notes.includes(owner)) notes.push(owner);
  }
  // Layout extents for the sheet and for the text blocks under the drawing.
  let maxX = 0, maxY = 0, minX = 0, minY = 0;
  for (const l of body) { const m = l.match(/^(?:WIRE|FLAG|SYMBOL \S+) (-?\d+) (-?\d+)/); if (m) { maxX = Math.max(maxX, +m[1]); maxY = Math.max(maxY, +m[2]); minX = Math.min(minX, +m[1]); minY = Math.min(minY, +m[2]); } }
  const textY = maxY + 96;
  out.push(`SHEET 1 ${Math.max(880, maxX - minX + 400)} ${Math.max(680, maxY - minY + 600)}`);
  out.push(...body);
  for (const ref of notes) {
    const p = graph.components.find(c => c.ref === ref), [x, y] = at.get(ref) ?? [0, 0];
    const [cx, cy] = [Math.round(x * 0.64 / 16) * 16, Math.round(y * 0.64 / 16) * 16];
    const why = extra.filter(e => e.owner === ref).every(e => /^K/i.test(e.f[0])) ? 'coupling line is in the SPICE directive below' : 'no LTspice symbol, simulated from the SPICE lines below';
    out.push(`TEXT ${cx} ${cy} Left 2 ;${ascii(ref + ' (' + p.type + ', ' + p.value + '): ' + why)}`);
  }
  out.push(`TEXT ${minX} ${textY} Left 2 ;${ascii(title)}\\nExported from Ohmspire Circuit Studio. Illustrative models, not hardware validation.`);
  if (subLines.length) out.push(`TEXT ${minX} ${textY + 64} Left 2 !${subLines.map(ascii).join('\\n')}`);
  out.push(`TEXT ${minX} ${textY + 64 + 32 * (subLines.length + 1)} Left 2 !${directives.map(ascii).join('\\n')}`);
  return { text: out.join('\n') + '\n', placed, inDirective: subLines.map(l => l.split(' ')[0]), partsWithoutSymbol: notes };
};
globalThis.ohmspireAscSymbols = SYM; // for tests
})();
