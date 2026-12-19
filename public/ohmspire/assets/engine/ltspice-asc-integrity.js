// Independent readback of the deliberately small emitted ASC subset. No
// router output, drawing metadata, net labels or emitter helpers are trusted.
const intrinsic = {
  voltage: { type: 'vdc', prefix: 'V', pins: { P: [0, 16], N: [0, 96] }, unit: ' V', suffix: '' },
  ind: { type: 'inductor', prefix: 'L', pins: { one: [16, 16], two: [16, 96] }, unit: ' µH', suffix: 'u' },
  res: { type: 'resistor', prefix: 'R', pins: { one: [16, 16], two: [16, 96] }, unit: ' Ω', suffix: '' },
};
const require = (ok, message) => { if (!ok) throw Error('Invalid LTspice export: ' + message); };
const point = ([x, y]) => x + ',' + y;
const inside = ([x, y]) => x >= 0 && x < 640 && y >= 0 && y < 544 && x % 16 === 0 && y % 16 === 0;

export function verifySeriesRLAsc(asc, graph) {
  require(typeof asc === 'string' && asc.length <= 2048 && /^[\x20-\x7e\r\n]+$/.test(asc), 'invalid file bytes');
  const lines = asc.trimEnd().split(/\r?\n/);
  require(lines.shift() === 'Version 4' && lines.shift() === 'SHEET 1 640 544', 'invalid sheet');
  const wires = [], flags = [], symbols = [];
  let directive = false;
  while (lines.length) {
    const line = lines.shift();
    const m = line.match(/^SYMBOL (voltage|ind|res) (\d{1,3}) (\d{1,3}) R0$/);
    if (m) {
      const [, kind, sx, sy] = m, x = Number(sx), y = Number(sy);
      const spec = intrinsic[kind];
      const ref = lines.shift()?.match(/^SYMATTR InstName ([A-Z][A-Z0-9]*)$/)?.[1];
      const value = lines.shift()?.match(/^SYMATTR Value ([1-9]\d{0,5}u?)$/)?.[1];
      require(ref?.startsWith(spec.prefix) && value && inside([x,y]), 'invalid symbol attributes');
      if (kind === 'ind') require(lines.shift() === 'SYMATTR SpiceLine Rser=0', 'unexpected inductor parasitics');
      symbols.push({ref, value, spec, x, y});
      continue;
    }
    const w = line.match(/^WIRE (\d{1,3}) (\d{1,3}) (\d{1,3}) (\d{1,3})$/);
    if (w) {
      const [x1,y1,x2,y2] = w.slice(1).map(Number);
      require(inside([x1,y1]) && inside([x2,y2]) && ((x1===x2)!==(y1===y2)), 'off-grid, zero-length or diagonal wire');
      wires.push([[x1,y1],[x2,y2]]);
      continue;
    }
    const f = line.match(/^FLAG (\d{1,3}) (\d{1,3}) 0$/);
    if (f) { flags.push(f.slice(1).map(Number)); continue; }
    require(line === 'TEXT 96 464 Left 2 !.tran 0 100u 0 0.10u uic' && !directive, 'unsupported record or directive');
    directive = true;
  }
  require(directive && symbols.length === 3 && flags.length === 1 && inside(flags[0]) && wires.length > 0 && wires.length <= 12, 'unexpected inventory');
  const terms = new Map();
  const add = (xy, term) => {
    require(inside(xy) && !terms.has(point(xy)), 'overlapping or off-sheet terminal');
    terms.set(point(xy), term);
  };
  const found = new Set();
  for (const {ref, value, spec, x, y} of symbols) {
    const expected = graph.components.find(c => c.ref === ref);
    require(expected?.type === spec.type && !found.has(ref), 'symbol or reference mismatch');
    found.add(ref);
    const n = expected.value.endsWith(spec.unit) && expected.value.slice(0, -spec.unit.length);
    require(n && value === n + spec.suffix, 'component value mismatch');
    for (const [role,[dx,dy]] of Object.entries(spec.pins)) {
      require(typeof expected.pins[role] === 'string', 'unknown pin role');
      add([x+dx,y+dy], {pin:ref+'.'+role, net:expected.pins[role]});
    }
  }
  const grounds = graph.components.filter(c=>c.type==='ground');
  require(grounds.length===1 && grounds[0].pins.REF==='0' && graph.components.length===found.size+1, 'ground mismatch');
  const ground = point(flags[0]);
  add(flags[0], {pin:grounds[0].ref+'.REF',net:'0'});

  const adjacency = new Map(), interior = new Set();
  const link = (a,b) => {
    if (!adjacency.has(a)) adjacency.set(a,new Set());
    require(!adjacency.get(a).has(b), 'duplicate wire segment');
    adjacency.get(a).add(b);
  };
  for (const [start,end] of wires) {
    const dx = Math.sign(end[0]-start[0])*16, dy = Math.sign(end[1]-start[1])*16;
    let [x,y]=start, previous=null;
    for (;;) {
      const here = point([x,y]), middle = here!==point(start) && here!==point(end);
      require(!interior.has(here) && !(middle && (adjacency.has(here)||terms.has(here))), 'crossing, overlap or implicit junction');
      require(!symbols.some(s=>y>s.y+16 && y<s.y+96 &&
        Math.abs(x-(s.x+Object.values(s.spec.pins)[0][0]))<=16), 'wire crosses a symbol body');
      if (middle) interior.add(here);
      if (previous!==null) { link(previous,here); link(here,previous); }
      if (here===point(end)) break;
      previous=here; x+=dx; y+=dy;
    }
  }
  for (const [xy, term] of terms) {
    const degree=adjacency.get(xy)?.size;
    require(xy===ground ? degree===1 || degree===2 : degree===1, 'incorrect wire contact at '+term.pin);
  }
  for (const [xy,edges] of adjacency) require(terms.has(xy) || edges.size===2, 'open or branching wire');
  const seen = new Set(), groups = new Map();
  for (const start of adjacency.keys()) {
    if (seen.has(start)) continue;
    const stack=[start], pins=[];
    while (stack.length) {
      const xy=stack.pop();
      if (seen.has(xy)) continue;
      seen.add(xy);
      if (terms.has(xy)) pins.push(terms.get(xy));
      stack.push(...adjacency.get(xy));
    }
    require(pins.length>1 && pins.every(p=>p.net===pins[0].net), 'unintended open or short');
    require(!groups.has(pins[0].net), 'split electrical net');
    groups.set(pins[0].net,pins.map(p=>p.pin).sort());
  }
  return Object.fromEntries(groups);
}
