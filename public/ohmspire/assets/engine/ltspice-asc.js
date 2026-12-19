import { verifySeriesRLAsc } from './ltspice-asc-integrity.js';

// R0 native LTspice 24.1.9 library anchors in SpiceOrder. Only references
// the installed symbol names; no vendor artwork or models are included.
const parts = Object.freeze({
  vdc: { symbol: 'voltage', origin: [96, 176], pins: [['P', 0, 16], ['N', 0, 96]], units: /^([1-9]\d*) V$/, suffix: '' },
  inductor: { symbol: 'ind', origin: [336, 80], pins: [['one', 16, 16], ['two', 16, 96]], units: /^([1-9]\d*) µH$/, suffix: 'u' },
  resistor: { symbol: 'res', origin: [336, 272], pins: [['one', 16, 16], ['two', 16, 96]], units: /^([1-9]\d*) Ω$/, suffix: '' },
  ground: { origin: [96, 416], pins: [['REF', 0, 0]] },
});
const compare = (a, b) => a[1] - b[1] || a[0] - b[0];

// These are routing lanes, not a second netlist. The pin groups come from
// the canonical graph. The qualified loop has one upper and one return rail
// and a direct L-to-R link in the right-hand column.
function route(points, ground) {
  if (ground) {
    if (points.length !== 3) throw Error('Unexpected return topology');
    const [left, right] = points.filter(p => p !== ground).sort((a, b) => a[0] - b[0]);
    if (left[0] !== ground[0] || left[1] >= ground[1] || right[1] >= ground[1]) throw Error('Unexpected return geometry');
    return [left, ground, [right[0], ground[1]], right];
  }
  if (points.length !== 2) throw Error('Unexpected Series RL topology');
  const [a, b] = [...points].sort(compare);
  if (a[0] === b[0]) return [a, b];
  const y = Math.min(a[1], b[1]) - 32;
  return [a, [a[0], y], [b[0], y], b];
}

export function exportSeriesRLAsc(graph) {
  if (!globalThis.createSeriesRLProfile().admits(graph)) throw Error('LTspice export supports only the qualified Series RL design');
  const nets = new Map(), symbols = [];
  let ground;
  for (const part of graph.components) {
    const spec = parts[part.type], [x,y] = spec.origin;
    for (const [pin, dx, dy] of spec.pins) {
      const net = part.pins[pin], point = [x + dx, y + dy];
      if (!nets.has(net)) nets.set(net, []);
      nets.get(net).push(point);
      if (part.type === 'ground') ground = point;
    }
    if (part.type === 'ground') continue;
    const [, value] = spec.units.exec(part.value);
    symbols.push(`SYMBOL ${spec.symbol} ${x} ${y} R0`, `SYMATTR InstName ${part.ref}`, `SYMATTR Value ${value}${spec.suffix}`);
    // LTspice defaults inductors to nonzero series resistance unless explicit.
    if (part.type === 'inductor') symbols.push('SYMATTR SpiceLine Rser=0');
  }
  const wires = Array.from(nets, ([net, points]) => {
    const path = route(points, net === '0' ? ground : null);
    return path.slice(1).map((b, i) => `WIRE ${b.join(' ')} ${path[i].join(' ')}`);
  }).flat();
  const asc = ['Version 4', 'SHEET 1 640 544', ...wires, `FLAG ${ground.join(' ')} 0`, ...symbols,
    'TEXT 96 464 Left 2 !.tran 0 100u 0 0.10u uic', ''].join('\r\n');
  verifySeriesRLAsc(asc, graph);
  return asc;
}
