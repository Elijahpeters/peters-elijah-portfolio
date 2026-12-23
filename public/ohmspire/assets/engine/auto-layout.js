'use strict';
// Automatic placement for a checked circuit graph that arrives without a layout.
// It only chooses where each symbol sits and which way it faces. Connectivity is
// never changed: every candidate goes through the normal compiler, and the page
// still runs the independent integrity gate on whatever the compiler returns.
(function () {
const sources = new Set(['vdc', 'vac', 'pulse', 'isrc', 'battery']);
const twoPin = {resistor: ['one', 'two'], capacitor: ['one', 'two'], inductor: ['one', 'two'],
  diode: ['A', 'K'], schottky: ['A', 'K'], led: ['A', 'K'], zener: ['A', 'K'], switch: ['one', 'two'], pbno: ['one', 'two'], pbnc: ['one', 'two'],
  ecap: ['one', 'two'], lamp: ['one', 'two'], ldr: ['one', 'two'], ntc: ['one', 'two'], buzzer: ['P', 'N']};
const diodeLike = new Set(['diode', 'schottky', 'led', 'zener']);
const snap = n => Math.round(n / 50) * 50;
const GROUND = '0';

function nets(part) { return Object.values(part.pins); }

// Column (signal depth) for every non-ground part: sources first, then breadth
// first along shared nets, never walking through the ground net.
function levels(parts, skipRails) {
  // With a signal source present, DC supply rails do not count as a signal
  // path, so a bias network does not collapse into the first column.
  const rails = new Set();
  if (skipRails && parts.some(p => p.type === 'vac' || p.type === 'pulse'))
    for (const p of parts) if (p.type === 'vdc' || p.type === 'battery') for (const n of nets(p)) if (n !== GROUND) rails.add(n);
  const byNet = new Map();
  for (const p of parts) for (const n of nets(p)) if (n !== GROUND && !rails.has(n)) {
    if (!byNet.has(n)) byNet.set(n, []);
    byNet.get(n).push(p);
  }
  const level = new Map(), queue = [];
  const starts = parts.filter(p => sources.has(p.type) && (!rails.size || (p.type !== 'vdc' && p.type !== 'battery')));
  for (const p of (starts.length ? starts : parts.slice(0, 1))) { level.set(p.ref, 0); queue.push(p); }
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i], k = level.get(p.ref);
    for (const n of nets(p)) if (n !== GROUND && !rails.has(n)) for (const q of byNet.get(n) ?? []) {
      if (level.has(q.ref)) continue;
      // A part that only touches a source's own nets stays one column on.
      level.set(q.ref, k + 1); queue.push(q);
    }
  }
  // DC supplies sit in the first column; anything still unplaced goes last.
  for (const p of parts) if (!level.has(p.ref) && (p.type === 'vdc' || p.type === 'battery')) level.set(p.ref, 0);
  let max = Math.max(0, ...level.values());
  for (const p of parts) if (!level.has(p.ref)) level.set(p.ref, max + 1);
  // Gates and other multi-pin parts whose supply comes straight from a source
  // stay where their signal path puts them; nothing else to do here.
  return {level, byNet};
}

// Facing for each symbol. Shunt parts point their ground pin down, series parts
// lie flat with the pin that faces the earlier column on the left.
function orient(part, level, netColumn, variant) {
  const {type, pins} = part;
  if (sources.has(type) || type === 'motor') return [pins.P === GROUND && pins.N !== GROUND ? 180 : 0, false];
  if (type === 'ground') return [0, false];
  if (type === 'npn' || type === 'nmos') return [0, false];
  if (type === 'pmos' || type === 'pnp') return [0, variant.flipHighSide !== false];
  if (twoPin[type]) {
    const [first, second] = diodeLike.has(type) ? ['K', 'A'] : ['one', 'two'];
    const a = pins[first], b = pins[second];
    const vertical = a === GROUND || b === GROUND || variant.allVertical;
    if (diodeLike.has(type)) {
      // Diode artwork: K at the left, A at the right when angle is 0.
      if (vertical) return [b === GROUND ? 90 : a === GROUND ? 270 : (netColumn(b) <= netColumn(a) ? 90 : 270), false];
      return [netColumn(a) <= netColumn(b) ? 0 : 180, false];
    }
    // Passive artwork: one at the top, two at the bottom when angle is 0.
    if (vertical) return [a === GROUND ? 180 : 0, false];
    return [netColumn(a) <= netColumn(b) ? 270 : 90, false];
  }
  return [0, false];
}

function candidate(graph, variant, bank) {
  const parts = graph.components;
  const ground = parts.find(p => p.type === 'ground');
  const rest = parts.filter(p => p !== ground);
  const {level} = levels(rest, variant.skipRails);
  const columns = [];
  for (const p of rest) (columns[level.get(p.ref)] ??= []).push(p);
  // Long or crowded signal layers can exceed the sheet even when all parts
  // fit. Offer a compact pass that packs the same level-ordered parts into
  // bounded columns instead of giving each signal depth a full column.
  let filled = columns.filter(Boolean);
  if (variant.packRows) {
    const ordered = filled.flatMap(col => col.slice().sort((a, b) =>
      a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
    filled = Array.from({length: Math.ceil(ordered.length / variant.packRows)},
      (_, c) => ordered.slice(c * variant.packRows, (c + 1) * variant.packRows));
  }
  // Barycentric ordering keeps connected parts on similar rows.
  const row = new Map();
  filled[0].forEach((p, i) => row.set(p.ref, i));
  const netRows = new Map();
  const noteRows = col => {
    for (const p of col) for (const n of nets(p)) if (n !== GROUND) {
      if (!netRows.has(n)) netRows.set(n, []);
      netRows.get(n).push(row.get(p.ref));
    }
  };
  noteRows(filled[0]);
  for (let c = 1; c < filled.length; c++) {
    const col = filled[c];
    const score = p => {
      const rows = nets(p).flatMap(n => netRows.get(n) ?? []);
      return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : 1e3;
    };
    if (variant.order !== 'given') col.sort((a, b) => score(a) - score(b) || (a.ref < b.ref ? -1 : 1));
    if (variant.order === 'reverse') col.reverse();
    col.forEach((p, i) => row.set(p.ref, i));
    noteRows(col);
  }
  const colIndex = new Map();
  filled.forEach((col, c) => col.forEach(p => colIndex.set(p.ref, c)));
  const netCol = new Map();
  for (const p of rest) for (const n of nets(p)) netCol.set(n, Math.min(netCol.get(n) ?? 99, colIndex.get(p.ref)));
  const netColumn = n => netCol.get(n) ?? 0;

  // Row pitch grows with the tallest symbol, and each column is as wide as its
  // widest symbol plus its label, so pin escapes and labels have room.
  const facing = new Map(rest.map(p => [p.ref, orient(p, level, netColumn, variant)]));
  const extent = new Map();
  let tallest = 0;
  for (const p of rest) {
    const [angle, flip] = facing.get(p.ref), sy = bank[p.type];
    const m = [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]][angle / 90].map((n, k) => flip && k >= 2 ? -n : n);
    const pts = Object.values(sy.pins).map(([q]) => q).concat([[sy.body[0], sy.body[1]], [sy.body[2], sy.body[3]]])
      .map(([u, v]) => [m[0] * u + m[2] * v, m[1] * u + m[3] * v]);
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const label = Math.trunc(Math.max(p.ref.length * 0.68, p.value.length * 0.62) * 48) + 20;
    const horizontal = !!twoPin[p.type] && Math.max(...xs) - Math.min(...xs) > Math.max(...ys) - Math.min(...ys);
    extent.set(p.ref, {left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), label, horizontal});
    tallest = Math.max(tallest, Math.max(...ys) - Math.min(...ys));
  }
  const rowH = snap(Math.max(variant.rowH, tallest + (variant.rowClearance ?? 200)));
  const widths = filled.map(col => snap(Math.max(variant.colW,
    ...col.map(p => { const e = extent.get(p.ref);
      return variant.labelsAbove && e.horizontal ? Math.max(e.right - e.left + 160, e.label + 100) : e.right - e.left + e.label + 160; }))));
  const left = widths.map((_, c) => widths.slice(0, c).reduce((a, b) => a + b, 0));
  const {margin, rowStart = 150} = variant;
  const tall = Math.max(...filled.map(col => col.length));
  const placements = Object.create(null), label_at = Object.create(null);
  for (const p of rest) {
    const c = colIndex.get(p.ref), r = row.get(p.ref), e = extent.get(p.ref);
    const x = snap(margin + left[c] - e.left);
    const y = snap(margin + rowStart + r * rowH);
    const [angle, flip] = facing.get(p.ref);
    placements[p.ref] = flip ? [x, y, angle, true] : [x, y, angle];
    const lift = sources.has(p.type) ? variant.sourceLabelDy ?? -20 : -20;
    label_at[p.ref] = variant.labelsAbove && e.horizontal ? [x + e.left + 20, y + e.top - 120] : [x + e.right + 40, y + lift];
  }
  const sheetW = snap(Math.max(600, margin * 2 + left.at(-1) + widths.at(-1)));
  let sheetH = snap(Math.max(600, margin * 2 + rowStart + (tall - 1) * rowH + 450));
  if (ground) {
    // One reference symbol along the bottom, under the column that uses it most.
    const uses = filled.map(col => col.filter(p => nets(p).includes(GROUND)).length);
    const best = uses.indexOf(Math.max(...uses));
    const gy = snap(margin + rowStart + (tall - 1) * rowH + variant.groundDrop);
    const gx = snap(margin + left[Math.max(0, best)] + variant.groundShift);
    placements[ground.ref] = [gx, gy, 0];
    sheetH = Math.max(sheetH, snap(gy + 250));
  }
  if (Math.max(sheetW,sheetH) > (variant.maxSheet ?? 3200)) return null;
  return {sheet: [sheetW, sheetH], placements, label_at};
}

// Show the two lower legs of a loaded DC divider side by side. Keep
// matching narrow and offer the existing generic layouts as fallbacks.
function dividerLayout(graph) {
  const parts=graph.components;
  if(parts.length!==5)return null;
  const supply=parts.find(p=>p.type==='vdc'&&p.pins.N===GROUND);
  const ground=parts.find(p=>p.type==='ground');
  const resistors=parts.filter(p=>p.type==='resistor');
  if(!supply||!ground||resistors.length!==3||supply.pins.P===GROUND)return null;
  const vin=supply.pins.P;
  const upper=resistors.find(p=>nets(p).includes(vin)&&!nets(p).includes(GROUND));
  if(!upper)return null;
  const tap=nets(upper).find(n=>n!==vin);
  const lower=resistors.filter(p=>p!==upper);
  if(!lower.every(p=>nets(p).includes(tap)&&nets(p).includes(GROUND)))return null;
  const [a,b]=lower;
  const down=p=>p.pins.two===GROUND?0:180;
  return {sheet:[2050,1450],placements:{
    [supply.ref]:[300,750,0],[upper.ref]:[750,400,upper.pins.one===vin?270:90],
    [a.ref]:[1150,750,down(a)],[b.ref]:[1650,750,down(b)],[ground.ref]:[1150,1150,0]
  },label_at:{
    [supply.ref]:[415,730],[upper.ref]:[625,260],
    [a.ref]:[1240,730],[b.ref]:[1740,730]
  }};
}

// A full bridge reads as two vertical diode legs and a parallel load.
function bridgeLayout(graph) {
  const known=graph.components;
  const vs=known.find(p=>p.type==='vac'),g=known.find(p=>p.type==='ground');
  const r=known.find(p=>p.type==='resistor'),c=known.find(p=>p.type==='capacitor');
  const di=known.filter(p=>p.type==='diode');
  if(known.length!==8||!vs||!g||!r||!c||di.length!==4)return null;
  const {P:a,N:b}=vs.pins,o=nets(c).find(n=>n!==GROUND);
  if(!o||new Set([a,b,o,GROUND]).size!==4||!nets(r).includes(o)||!nets(r).includes(GROUND)||!nets(c).includes(GROUND))return null;
  const locate=(x,y)=>di.find(d=>d.pins.A===x&&d.pins.K===y);
  const [d1,d2,d3,d4]=[[a,o],[b,o],[GROUND,a],[GROUND,b]].map(([a,b])=>locate(a,b));
  if(!d1||!d2||!d3||!d4)return null;
  const align=p=>p.pins.two===GROUND?0:180;
  return {sheet:[3050,2150],placements:{
    [vs.ref]:[400,1050,0],[d1.ref]:[1000,650,90],[d2.ref]:[1600,650,90],
    [d3.ref]:[1000,1450,90],[d4.ref]:[1600,1450,90],
    [c.ref]:[2200,1050,align(c)],[r.ref]:[2650,1050,align(r)],[g.ref]:[1600,1850,0]},
    label_at:{[vs.ref]:[550,1050],[d1.ref]:[1100,650],[d2.ref]:[1700,650],
      [d3.ref]:[1100,1450],[d4.ref]:[1700,1450],[c.ref]:[2300,1050],[r.ref]:[2750,1050]}};
}

// Passive ladders have a natural signal path, with one or more branches
// from each tap to the return. Do not make every part on that path occupy
// an entire label-width column: place series labels above and stack shunts.
function ladderLayouts(graph) {
  const parts = graph.components;
  const supplies = parts.filter(p => sources.has(p.type));
  const ground = parts.find(p => p.type === 'ground');
  if (supplies.length !== 1 || supplies[0].pins.N !== GROUND || !ground) return [];
  const supply = supplies[0], start = supply.pins.P;
  const passives = parts.filter(p => p !== ground && p !== supply);
  if (passives.some(p => !['resistor', 'capacitor', 'inductor'].includes(p.type))) return [];
  const adj = new Map();
  for (const p of passives) {
    const [a,b] = nets(p);
    if (a === b) return [];
    if (a !== GROUND) (adj.get(a) ?? (adj.set(a, []), adj.get(a))).push([b,p]);
    if (b !== GROUND) (adj.get(b) ?? (adj.set(b, []), adj.get(b))).push([a,p]);
  }
  const output = ['VOUT','OUT','OUTPUT'].find(n => n !== start && adj.has(n));
  if (!output) return [];
  const seen = new Set([start]);
  const path = (n) => {
    if (n === output) return [];
    for (const [m,p] of adj.get(n) ?? []) {
      if (m === GROUND || seen.has(m)) continue;
      seen.add(m);
      const tail = path(m);
      if (tail) return [[m,p], ...tail];
    }
    return null;
  };
  const trunk = path(start);
  if (!trunk || trunk.length < 3) return [];
  const used = new Set(trunk.map(([,p])=>p));
  const taps = new Set([start,...trunk.map(([n])=>n)]);
  const branchNodes = new Set();
  const branches = new Map();
  for (const tap of taps) {
    const rows = [];
    for (const [next,part] of adj.get(tap) ?? []) {
      if (used.has(part)) continue;
      used.add(part);
      const row = [[tap,part]];
      let node = next;
      while (node !== GROUND) {
        if (taps.has(node) || branchNodes.has(node) || adj.get(node)?.length !== 2) return [];
        branchNodes.add(node);
        const unused = adj.get(node).filter(([,p])=>!used.has(p));
        if (unused.length !== 1) return [];
        used.add(unused[0][1]); row.push([node,unused[0][1]]); node = unused[0][0];
      }
      rows.push(row);
    }
    if (rows.length > 2) return [];
    rows.sort((a,b)=>a.length-b.length);
    branches.set(tap,rows);
  }
  if (used.size !== passives.length) return [];
  const layouts = [];
  for (const pitch of [600,650,550]) for (const spread of [250,200,300]) {
    const x0=250,y0=350;
    const placements = Object.create(null), label_at = Object.create(null);
    placements[supply.ref] = [x0,750,0]; label_at[supply.ref] = [x0+110,730];
    let gy = 1250;
    for (const [i,tap] of [...taps].entries()) {
      const x=x0+i*pitch;
      if(i<trunk.length){
        const part=trunk[i][1], px=snap(x+pitch/2);
        placements[part.ref]=[px,y0,part.pins.one===tap?270:90];
        label_at[part.ref]=[px-100,y0-160];
      }
      const rows=branches.get(tap);
      rows.forEach((row,j)=>row.forEach(([upper,part],k)=>{
        const px=x+(j===0?0:spread), py=750+k*450;
        placements[part.ref]=[px,py,part.pins.one===upper?0:180];
        label_at[part.ref]=[px+75,py-20];
        gy=Math.max(gy,py+450);
      }));
    }
    const w=snap(x0+trunk.length*pitch+spread+350);
    if(w>3200||gy+250>3200)continue;
    placements[ground.ref]=[x0,gy,0];
    layouts.push({sheet:[w,gy+250],placements,label_at});
  }
  return layouts;
}

const variants = [];
for (const [colW, rowH] of [[550, 500], [650, 550], [500, 450], [750, 650], [450, 450], [850, 700], [400, 400]])
  for (const skipRails of [true, false])
    for (const order of ['bary', 'reverse'])
      for (const groundShift of [100, 250])
        variants.push({colW, rowH, margin: 150, order, groundDrop: 400, groundShift, skipRails});
variants.push({colW: 600, rowH: 550, margin: 200, order: 'given', groundDrop: 500, groundShift: 150, allVertical: true, skipRails: true});
variants.push({colW: 650, rowH: 600, margin: 200, order: 'bary', groundDrop: 450, groundShift: 150, flipHighSide: false, skipRails: true});
// Alternatives. These never replace a drawing above that passes the check; they
// are offered after it. Labels on parts that lie flat along the signal path go
// above the part, which narrows each column, and source labels can sit higher
// or lower beside the source so they clear the wires that leave it.
const alternatives = [];
for (const [colW, rowH] of [[450, 600], [400, 650], [500, 700], [350, 600]])
  for (const skipRails of [true, false])
    for (const order of ['bary', 'reverse'])
      for (const sourceLabelDy of [-20, -120, 80])
        alternatives.push({colW, rowH, margin: 150, order, groundDrop: 400, groundShift: 100, skipRails, labelsAbove: true, sourceLabelDy});
for (const [colW, rowH] of [[550, 500], [650, 550], [750, 650]])
  for (const order of ['bary', 'reverse'])
    for (const sourceLabelDy of [-120, 80])
      alternatives.push({colW, rowH, margin: 150, order, groundDrop: 400, groundShift: 100, skipRails: true, sourceLabelDy});

// Readability score of a compiled drawing: total wire length, wire crossings
// and sheet area. Lower is better.
function score(candidate) {
  const svg = candidate.svg;
  const segments = (svg.match(/<line [^>]*data-wire=/g) ?? []).length;
  const crossings = (svg.match(/data-crossing=/g) ?? []).length;
  const [w, h] = candidate.project.layout.sheet;
  return segments + 2 * crossings + 25 * crossings + w * h / 40000;
}

// Lay the circuit out several ways and return the clearest few that compile,
// best first. The page runs the independent integrity gate on them in that order.
// A first call behaves as before, so a circuit that already drew cleanly keeps
// the same drawing. If none of those pass the gate, the page asks again with
// more=true and gets up to eight different drawings: the rest of the original
// placements, the ladder drawing, and alternatives with labels moved clear of
// the wires. Nothing here changes a connection, a label or a value, and every
// drawing still goes through the same compiler and the same gate.
globalThis.ohmspireAutoLayout = function (graph, bank, compile, deadline, budget = 1500, keep = 4, more = false) {
  let lastError = 'No layout fits on the largest sheet';
  const started = performance.now(), seen = new Set(), found = [];
  let drawn = graph;
  const attempt = (layout, tier, s) => {
    const raw = JSON.stringify({graph: drawn, layout});
    if (seen.has(raw)) return;
    seen.add(raw);
    try {
      const out = compile(raw, bank, deadline);
      // A drawing made from the reordered list still hands back the parts in the
      // order the user gave, so the page's check sees exactly the submitted graph.
      if (drawn !== graph) {
        const byRef = new Map(out.project.design_inputs.components.map(p => [p.ref, p]));
        out.project.design_inputs = {...out.project.design_inputs, components: graph.components.map(p => byRef.get(p.ref))};
      }
      found.push({out, tier, s: s ?? score(out)});
    }
    catch (err) { lastError = String(err?.message || err).split('\n')[0]; }
  };
  const byScore = (a, b) => a.s - b.s;
  let first = [];
  const tiers = g => {
    const preferred = dividerLayout(g) ?? bridgeLayout(g);
    if (preferred && performance.now() <= deadline) attempt(preferred, 0, -1);
    for (const variant of variants) {
      const now = performance.now();
      if (now > deadline || (found.length >= 4 && now - started > budget)) break;
      const layout = candidate(g, variant, bank);
      if (layout) attempt(layout, 1);
    }
    if (!first.length) first = found.slice().sort(byScore).slice(0, 4);
    if (more || !found.length) {
      for (const layout of ladderLayouts(g)) { if (performance.now() > deadline) break; attempt(layout, 2); }
      for (const variant of alternatives) {
        if (performance.now() > deadline || found.filter(f => f.tier === 3).length >= 8) break;
        const layout = candidate(g, variant, bank);
        if (layout) attempt(layout, 3);
      }
    }
    if (more || !found.length) {
      for (const [packRows, rowH, colW] of [[4, 550, 450], [5, 450, 450], [4, 500, 500], [5, 450, 550]]) {
        for (const order of ['bary', 'reverse']) {
          if (performance.now() > deadline || found.filter(f => f.tier === 4).length >= 3) break;
          const layout = candidate(g, {packRows, rowH, colW, margin: 150, order,
            groundDrop: 400, groundShift: 100, skipRails: true, labelsAbove: true}, bank);
          if (layout) attempt(layout, 4);
        }
      }
    }
    if (more || !found.length) {
      // For a full sheet, spend less space on margins and row gutters before
      // declaring the graph undrawable. The normal routing checks still apply.
      for (const packRows of [4, 5]) for (const order of ['bary', 'reverse']) {
        if (performance.now() > deadline || found.filter(f => f.tier === 5).length >= 2) break;
        const layout = candidate(g, {packRows, rowH: 450, colW: 450, margin: 100, rowStart: 200, rowClearance: 150,
          order, groundDrop: 400, groundShift: 150, skipRails: true, labelsAbove: true}, bank);
        if (layout) attempt(layout, 5);
      }
    }
    if (more || !found.length) {
      for (const [packRows, rowH, colW, order, labelsAbove, skipRails] of [
        [4, 650, 560, 'bary', true, false], [5, 650, 600, 'bary', true, false],
        [6, 600, 700, 'reverse', false, false], [5, 750, 640, 'reverse', true, true],
        [6, 650, 650, 'given', true, false], [4, 720, 700, 'bary', false, true],
        [5, 700, 750, 'bary', true, true], [6, 680, 750, 'bary', false, true],
        [6, 750, 700, 'reverse', true, false], [5, 650, 780, 'given', false, false]
      ]) {
        if (performance.now() > deadline || found.filter(f => f.tier === 6).length >= 3) break;
        const layout = candidate(g, {packRows, rowH, colW, order, labelsAbove, skipRails, maxSheet: 4800,
          margin: 150, rowStart: 250, rowClearance: 220, groundDrop: 400, groundShift: 150}, bank);
        if (layout && Math.max(...layout.sheet) > 3200) attempt(layout, 6);
      }
    }
  };
  tiers(graph);
  // Placement and routing follow the order parts are listed in. When nothing fits, try
  // again with the part that has the most pins listed second. The parts, values and
  // connections stay exactly as given; only the list order (and so the drawing) changes.
  if (!found.length) {
    const pins = p => Object.keys(p.pins).length, parts = graph.components;
    const big = parts.reduce((a, p) => pins(p) > pins(a) ? p : a, parts[0]);
    if (pins(big) > 3 && parts.indexOf(big) > 1) { drawn = {...graph, components: [parts[0], big, ...parts.slice(1).filter(p => p !== big)]}; tiers(drawn); }
  }
  if (!found.length) throw new Error('Could not lay out this circuit automatically (' + lastError.slice(0, 100) + ')');
  if (!more) return found.sort(byScore).slice(0, keep).map(f => f.out);
  // Second call: everything the first call did not offer, ladder and moved-label
  // drawings first, then the remaining original placements.
  const rest = found.filter(f => !first.includes(f)).sort((a, b) => (a.tier >= 2 ? 0 : 1) - (b.tier >= 2 ? 0 : 1) || byScore(a, b));
  // Reserve one retry for a roomier sheet when the compact drawings failed inspection.
  const roomy = rest.findIndex(f => f.tier === 6);
  if (roomy > 0) rest.unshift(...rest.splice(roomy, 1));
  const out = [];
  let bytes = 0;
  for (const f of rest) {
    const size = JSON.stringify(f.out).length;
    if (out.length >= 8 || (out.length && bytes + size > 1100000)) break;
    out.push(f.out); bytes += size;
  }
  if (!out.length) throw new Error('Could not lay out this circuit automatically (no other drawing fits)');
  return out;
};
})();
