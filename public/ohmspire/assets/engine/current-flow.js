'use strict';
// Current flow on the drawn schematic, worked out from the simulation itself.
// Each part's simulated terminal currents feed its node; on a node whose wiring
// is a tree, Kirchhoff's current law then fixes the current in every wire run.
// Dots move along a run in the direction of its current, faster for more of
// it. A node with a part whose terminal currents the run didn't record, or with
// wiring that loops, gets no dots rather than a guess.
(function () {
const NS = 'http://www.w3.org/2000/svg';

// Current INTO the part at each pin, one array per pin, or null when unknown.
function pinCurrents(part, col) {
  const c = i => col(i), t = part.type, out = {};
  const neg = a => a && a.map(x => -x), add = (a, b) => a && b && a.map((x, i) => x + b[i]);
  const two = (a, b, i) => { if (!i) return null; out[a] = i; out[b] = neg(i); return out; };
  if (['resistor', 'capacitor', 'ecap', 'lamp', 'ldr', 'ntc', 'inductor', 'switch', 'pbno', 'pbnc'].includes(t)) return two('one', 'two', c(0));
  if (t === 'buzzer' || t === 'motor') return two('P', 'N', c(0));
  // Ideal op-amp: inputs draw nothing; its output is referenced to ground inside the model, so the
  // output current returns through the ground symbol (see the ground balance in flowRuns).
  if (t === 'opamp') { const o = c(0); return o && { INP: o.map(() => 0), INN: o.map(() => 0), OUT: neg(o) }; }
  // Logic gates: inputs draw nothing, a high output sources from VCC, a low output sinks to GND.
  if (['and', 'or', 'nand', 'nor', 'xor', 'not', 'schmitt'].includes(t)) {
    const [o, v] = [c(0), c(1)]; if (!o || !v) return null;
    const zero = o.map(() => 0), r = { Y: neg(o), VCC: v, GND: o.map((x, i) => x - v[i]), A: zero };
    if ('B' in part.pins) r.B = zero;
    return r;
  }
  if (['vdc', 'vac', 'pulse', 'battery'].includes(t)) return two('P', 'N', c(0));
  if (['diode', 'schottky', 'led', 'zener'].includes(t)) return two('A', 'K', c(0));
  if (t === 'isrc') { const i = c(0); return i && { P: neg(i), N: i }; }
  if (t === 'nmos' || t === 'pmos' || t === 'njfet' || t === 'pjfet') {
    const i = c(0); if (!i) return null;
    return { D: i, S: neg(i), G: i.map(() => 0) };
  }
  if (t === 'npn' || t === 'pnp') {
    const ic = c(0), ib = c(1); if (!ic || !ib) return null;
    return { C: ic, B: ib, E: neg(add(ic, ib)) };
  }
  if (t === 'pot') {
    const a = c(0), b = c(1); if (!a || !b) return null;
    return { one: a, W: b.map((x, i) => x - a[i]), two: neg(b) };
  }
  if (t === 'xfmr') {
    const a = c(0), b = c(1); if (!a || !b) return null;
    return { P1: a, P2: neg(a), S1: b, S2: neg(b) };
  }
  if (t === 'spdt') {
    const a = c(0), b = c(1); if (!a || !b) return null;
    return { COM: add(a, b), A: neg(a), B: neg(b) };
  }
  if (t === 'dpdt') {
    const [a1, b1, a2, b2] = [c(0), c(1), c(2), c(3)]; if (!a1 || !b1 || !a2 || !b2) return null;
    return { COM1: add(a1, b1), A1: neg(a1), B1: neg(b1), COM2: add(a2, b2), A2: neg(a2), B2: neg(b2) };
  }
  if (t === 'vreg' || t === 'lm317') {
    const [o, i] = [c(0), c(1)]; if (!o || !i) return null;
    return { IN: i, OUT: neg(o), [t === 'vreg' ? 'GND' : 'ADJ']: o.map((x, k) => x - i[k]) };
  }
  if (t === 'lm358' || t === 'tl072') {
    const [o, v, e, ip, im] = [0, 1, 2, 3, 4].map(c); if (![o, v, e, ip, im].every(Boolean)) return null;
    return { OUT: neg(o), VCC: v, VEE: e, INP: ip, INN: im };
  }
  if (t === 'ne555') {
    const [o, v, d, k] = [c(0), c(1), c(2), c(3)]; if (!o || !v || !d || !k) return null;
    const zero = o.map(() => 0);
    return { OUT: neg(o), VCC: v, DIS: d, CTRL: k, TRIG: zero, THR: zero, RESET: zero, GND: o.map((x, i) => x - v[i] - d[i] - k[i]) };
  }
  if (t === 'relay') {
    const [a, b, d] = [c(0), c(1), c(2)]; if (!a || !b || !d) return null;
    return { COIL1: a, COIL2: neg(a), COM: add(b, d), NO: neg(b), NC: neg(d) };
  }
  if (t === 'bridge') {
    const [a, b, d, e] = [c(0), c(1), c(2), c(3)]; if (!a || !b || !d || !e) return null;
    return { AC1: a.map((x, i) => x - d[i]), AC2: b.map((x, i) => x - e[i]), P: neg(add(a, b)), N: add(d, e) };
  }
  if (t === 'ground') return { REF: null };
  return null;
}

// Wire runs with their current, from the drawn SVG and one finished run.
function flowRuns(svg, graph, symbols, probes, probe) {
  const n = probe?.time?.length ?? 0;
  if (!n || !probes?.parts) return [];
  const column = (ref, k) => { const i = probes.parts[ref]?.currents?.[k]; const a = i === undefined ? null : probe.columns['s' + i]; return a?.length === n ? a : null; };
  const at = new Map();
  for (const g of svg.querySelectorAll('.ss-symbols > g[data-ref]')) {
    const m = g.getAttribute('transform')?.match(/-?\d+(?:\.\d+)?/g)?.map(Number);
    if (m?.length === 6) at.set(g.dataset.ref, (x, y) => Math.round(m[0] * x + m[2] * y + m[4]) + ',' + Math.round(m[1] * x + m[3] * y + m[5]));
  }
  const byNet = new Map(), shape = new Map();
  const edge = (net, a, b, via = []) => {
    if (a === b) return;
    if (!byNet.has(net)) byNet.set(net, []);
    byNet.get(net).push([a, b]);
    shape.set(a + '|' + b, via); shape.set(b + '|' + a, [...via].reverse());
  };
  for (const line of svg.querySelectorAll('.ss-wires > line[data-wire]')) {
    const v = k => Math.round(+line.getAttribute(k));
    edge(line.dataset.wire, v('x1') + ',' + v('y1'), v('x2') + ',' + v('y2'));
  }
  // A wire that hops over another net is drawn as a path: straight, a half circle, straight.
  for (const path of svg.querySelectorAll('.ss-wires > path[data-wire]')) {
    const d = path.getAttribute('d') ?? '', pts = [];
    for (const [, cmd, args] of d.matchAll(/([MLA])([^MLA]*)/g)) {
      const n = args.trim().split(/[\s,]+/).map(Number);
      if (cmd === 'A' && pts.length && n.length === 7) {
        const [sx, sy] = pts[pts.length - 1], [ex, ey] = [n[5], n[6]], r = n[0];
        const len = Math.hypot(ex - sx, ey - sy) || 1, ux = (ex - sx) / len, uy = (ey - sy) / len;
        const cx = (sx + ex) / 2, cy = (sy + ey) / 2, side = n[4] ? 1 : -1, px = uy * side, py = -ux * side, c = Math.SQRT1_2;
        pts.push([cx + r * (-ux * c + px * c), cy + r * (-uy * c + py * c)], [cx + r * px, cy + r * py], [cx + r * (ux * c + px * c), cy + r * (uy * c + py * c)], [ex, ey]);
      } else if (n.length === 2) pts.push(n);
    }
    if (pts.length < 2) continue;
    const key = ([x, y]) => Math.round(x) + ',' + Math.round(y);
    edge(path.dataset.wire, key(pts[0]), key(pts[pts.length - 1]), pts.slice(1, -1).map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)));
  }
  const currents = new Map(graph.components.map(p => [p.ref, pinCurrents(p, k => column(p.ref, k))]));
  const runs = [];
  for (const [net, edges] of byNet) {
    // Current entering the node at each terminal point.
    const inject = new Map(); let known = true, earth = null;
    for (const part of graph.components) for (const [pin, where] of Object.entries(part.pins)) {
      if (where !== net) continue;
      const into = currents.get(part.ref), place = at.get(part.ref), pos = symbols[part.type]?.pins?.[pin]?.at;
      if (!into || !(pin in into) || !place || !pos) { known = false; break; }
      const key = place(pos[0], pos[1]);
      if (into[pin] === null) { earth ??= key; continue; }
      const sum = inject.get(key) ?? new Float64Array(n);
      for (let i = 0; i < n; i++) sum[i] -= into[pin][i];
      inject.set(key, sum);
    }
    if (!known) continue;
    if (earth !== null) {
      const rest = new Float64Array(n);
      for (const a of inject.values()) for (let i = 0; i < n; i++) rest[i] -= a[i];
      const sum = inject.get(earth) ?? new Float64Array(n);
      for (let i = 0; i < n; i++) sum[i] += rest[i];
      inject.set(earth, sum);
    }
    const adj = new Map();
    for (const [a, b] of edges) {
      if (!adj.has(a)) adj.set(a, []); if (!adj.has(b)) adj.set(b, []);
      adj.get(a).push(b); adj.get(b).push(a);
    }
    if (![...inject.keys()].every(k => adj.has(k))) continue;
    if (edges.length !== adj.size - 1) continue; // a loop: the split between paths is not defined
    // Root the tree, then each edge carries the total injected below it.
    const root = adj.keys().next().value, parent = new Map([[root, null]]), order = [root];
    for (let i = 0; i < order.length; i++) for (const q of adj.get(order[i])) if (!parent.has(q)) { parent.set(q, order[i]); order.push(q); }
    if (order.length !== adj.size) continue;
    const below = new Map();
    for (let i = order.length - 1; i > 0; i--) {
      const v = order[i], s = below.get(v) ?? new Float64Array(n), own = inject.get(v);
      if (own) for (let k = 0; k < n; k++) s[k] += own[k];
      below.set(v, s);
      const up = parent.get(v), t = below.get(up) ?? new Float64Array(n);
      for (let k = 0; k < n; k++) t[k] += s[k];
      below.set(up, t);
    }
    // Join straight-through points into runs between junctions and terminals.
    const stop = v => adj.get(v).length !== 2 || inject.has(v);
    const seen = new Set();
    for (const v of order) {
      if (!stop(v)) continue;
      for (const w of adj.get(v)) {
        const key = v < w ? v + '|' + w : w + '|' + v;
        if (seen.has(key)) continue;
        const pts = [v]; let prev = v, cur = w;
        seen.add(key);
        pts.push(...shape.get(v + '|' + w));
        while (!stop(cur)) {
          pts.push(cur);
          const next = adj.get(cur).find(x => x !== prev);
          const k2 = cur < next ? cur + '|' + next : next + '|' + cur;
          seen.add(k2); pts.push(...shape.get(cur + '|' + next)); prev = cur; cur = next;
        }
        pts.push(cur);
        // The edge leaving pts[0]: its current, read in the direction pts[0] -> pts[1].
        const a = v, b = w;
        const flow = parent.get(a) === b ? below.get(a) : below.get(b).map(x => -x);
        runs.push({ net, points: pts, flow });
      }
    }
  }
  return runs;
}

// Relay contacts on the drawing follow the simulated latch: 1 is released (NC), 0 pulled in (NO).
const relayBlade = { released: '50,38 8,-40', pulled: '50,38 92,-40' };
function relayContacts(svg, graph, probes, probe) {
  const n = probe?.time?.length ?? 0, out = [];
  for (const part of graph.components) {
    if (part.type !== 'relay') continue;
    const k = probes?.parts?.[part.ref]?.state, col = k === undefined ? null : probe.columns['s' + k];
    const blade = [...svg.querySelectorAll('.ss-symbols > g[data-ref]')].find(g => g.dataset.ref === part.ref)
      ?.querySelector('polyline[points="' + relayBlade.released + '"]');
    if (col?.length === n && blade) out.push({ blade, state: col });
  }
  return out;
}

// Motors turn on the drawing by the shaft angle the simulation gives: the angle is the running
// integral of the simulated speed, so the drawing ramps up, coasts, stops and reverses exactly as
// the run does, in the same slow motion as the rest of the playback. Where that would still be too
// fast to see (above about 1.2 turns a second on screen) the motor is slowed further, and the
// factor is reported so the page can say how much slower than real it is drawn.
const rotorTicks = ['0,-38 0,-58', '98,60 118,60', '0,158 0,178', '-98,60 -118,60'];
function motorRotors(svg, graph, probes, probe, loop) {
  const n = probe?.time?.length ?? 0, time = probe?.time, out = [];
  if (!n) return out;
  const span = time[n - 1] - time[0] || 1;
  for (const part of graph.components) {
    if (part.type !== 'motor') continue;
    const k = probes?.parts?.[part.ref]?.speed, w = k === undefined ? null : probe.columns['s' + k];
    const g = [...svg.querySelectorAll('.ss-symbols > g[data-ref]')].find(x => x.dataset.ref === part.ref);
    if (w?.length !== n || !g) continue;
    const angle = new Float64Array(n);
    let top = 0;
    for (let i = 1; i < n; i++) { angle[i] = angle[i - 1] + (w[i] + w[i - 1]) / 2 * (time[i] - time[i - 1]); }
    for (const x of w) top = Math.max(top, Math.abs(x));
    const onScreen = top / (2 * Math.PI) * span / loop; // turns per second at the playback rate
    const extra = onScreen > 1.2 ? 1.2 / onScreen : 1;
    const rotor = svg.ownerDocument.createElementNS(NS, 'g');
    rotor.setAttribute('class', 'ss-rotor'); rotor.setAttribute('aria-hidden', 'true');
    for (const pts of rotorTicks) {
      const t = svg.ownerDocument.createElementNS(NS, 'polyline');
      t.setAttribute('points', pts); t.setAttribute('fill', 'none'); t.setAttribute('stroke-width', '10');
      rotor.append(t);
    }
    g.append(rotor);
    out.push({ ref: part.ref, rotor, angle, w, extra, slower: loop / span / extra });
  }
  return out;
}

// Dot speed in drawing units per second for a current in amps. It depends on the current alone,
// not on the rest of the circuit, so a bigger resistor always means slower dots. Currents span
// too many decades for speed to be strictly proportional, so it follows the 0.3 power: ten times
// the current moves twice as fast (1 mA = 200/s, 10 mA = 400/s, 0.1 mA = 100/s), and under 10 nA
// nothing moves.
const flowSpeed = amps => Math.min(600, Math.max(6, 200 * Math.pow(Math.abs(amps) / 1e-3, 0.3)));
globalThis.studioFlowSpeed = flowSpeed; // for tests

// Mount dots on one drawing. Returns a dispose function with count (wire runs
// that carry dots) and control: pause(on), playing(), and an onTime callback.
// With reduced motion the run is shown still, at its end, until Play is pressed.
globalThis.mountCurrentFlow = function mountCurrentFlow(svg, { graph, symbols, probes, probe, onTime = () => {}, startPaused = false }) {
  const none = count => Object.assign(() => {}, { count, pause() {}, playing: () => false });
  if (!svg || !probe?.time?.length) return none(0);
  const runs = flowRuns(svg, graph, symbols, probes, probe), contacts = relayContacts(svg, graph, probes, probe), motors = motorRotors(svg, graph, probes, probe, 4);
  let peak = 0;
  for (const r of runs) for (const x of r.flow) peak = Math.max(peak, Math.abs(x));
  const floor = Math.max(1e-8, peak * 1e-6), dots = runs.length && peak > 1e-8;
  if (!dots && !contacts.length && !motors.length) return none(0);
  const layer = svg.ownerDocument.createElementNS(NS, 'g');
  layer.setAttribute('class', 'ss-flow'); layer.setAttribute('aria-hidden', 'true');
  const paths = (dots ? runs : []).map(r => {
    const el = svg.ownerDocument.createElementNS(NS, 'polyline');
    el.setAttribute('points', r.points.map(p => p.replace(',', ' ')).join(' '));
    el.setAttribute('fill', 'none'); el.setAttribute('stroke-width', '22'); el.setAttribute('stroke-linecap', 'round');
    el.setAttribute('stroke-dasharray', '0 70');
    layer.append(el);
    return { el, flow: r.flow, offset: 0 };
  });
  svg.querySelector('.ss-wires')?.after(layer);
  const time = probe.time, n = time.length, t0 = time[0], span = time[n - 1] - t0, loop = 4;
  const still = startPaused || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // The run plays back over four seconds, then again; the playhead stops while paused.
  let last = null, frame = 0, i = 0, head = still ? loop * 0.999 : 0, paused = still;
  const draw = dt => {
    const want = t0 + (head % loop) / loop * span;
    while (i < n - 1 && time[i + 1] <= want) i++;
    if (time[i] > want) { i = 0; while (i < n - 1 && time[i + 1] <= want) i++; }
    for (const p of paths) {
      const x = p.flow[i];
      if (Math.abs(x) < floor) { p.el.style.opacity = '0'; continue; }
      p.el.style.opacity = '1';
      p.offset -= Math.sign(x) * flowSpeed(x) * dt;
      p.el.setAttribute('stroke-dashoffset', (p.offset % 70).toFixed(1));
    }
    for (const c of contacts) c.blade.setAttribute('points', c.state[i] < 0.5 ? relayBlade.pulled : relayBlade.released);
    for (const m of motors) m.rotor.setAttribute('transform', 'rotate(' + (m.angle[i] * m.extra * 180 / Math.PI % 360).toFixed(1) + ' 0 60)');
    onTime(time[i], motors.map(m => ({ ref: m.ref, rpm: m.w[i] * 60 / (2 * Math.PI), slower: m.slower })));
  };
  const step = now => {
    if (!layer.isConnected) return;
    frame = requestAnimationFrame(step);
    if (svg.ownerDocument.hidden) { last = now; return; }
    const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000); last = now;
    if (paused) return;
    head += dt;
    draw(dt);
  };
  draw(0);
  frame = requestAnimationFrame(step);
  return Object.assign(() => {
    cancelAnimationFrame(frame); layer.remove();
    for (const c of contacts) c.blade.setAttribute('points', relayBlade.released);
    for (const m of motors) m.rotor.remove();
  }, { count: paths.length + contacts.length + motors.length, pause(on) { paused = on; last = null; }, playing: () => !paused });
};
globalThis.studioCurrentFlowRuns = flowRuns; // for tests
})();
