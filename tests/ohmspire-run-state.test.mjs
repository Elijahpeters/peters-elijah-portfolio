// Checks that the Circuit Studio badge and the JSON export follow the run
// state of the exact schematic revision on screen. The schematic gate, the
// canvas and both workers are replaced by small stand-ins so the real
// fixture-review.js and simulation-ui.js can run in Node. The waveform here is
// a stand-in too; the engine's own numbers are checked in the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const engine = join(process.cwd(), 'public/ohmspire/assets/engine');
const source = (name) => readFileSync(join(engine, name), 'utf8');

// ---- a very small DOM ------------------------------------------------------
class El {
  constructor(tag, props = {}) {
    this.tagName = tag.toUpperCase(); this.children = []; this.parent = null;
    this.dataset = {}; this.attrs = {}; this.listeners = {}; this.hidden = false;
    this.disabled = false; this.open = false; this.value = ''; this.title = '';
    this._text = ''; this.classList = new Set(); this.style = { setProperty() {} };
    const { cls, id, data, ...rest } = props;
    if (cls) for (const c of cls.split(' ')) this.classList.add(c);
    if (id) this.id = id;
    if (data) Object.assign(this.dataset, data);
    Object.assign(this, rest);
    this.classList.add = this.classList.add.bind(this.classList);
  }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this._text = String(v); this.children = []; }
  append(...kids) { for (const k of kids) { if (typeof k === 'string') this._text += k; else { k.parent = this; this.children.push(k); } } }
  prepend(k) { k.parent = this; this.children.unshift(k); }
  replaceChildren(...kids) { this.children = []; this._text = ''; this.append(...kids); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  add(opt) { this.append(opt); }
  set innerHTML(html) {
    this.children = []; this._text = '';
    if (html.includes('class="drawing"')) this.append(new El('div', { cls: 'drawing' }));
    if (html.includes('zoom-stage')) this.append(new El('div', { cls: 'zoom-stage' }));
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  removeEventListener() {}
  dispatchEvent(e) { for (const fn of this.listeners[e.type] ?? []) fn(e); return true; }
  click() { this.dispatchEvent({ type: 'click' }); }
  focus() {}
  matches(sel) {
    return sel.split(/(?=[.#[])/).every((part) => {
      if (part.startsWith('.')) return this.classList.has(part.slice(1));
      if (part.startsWith('#')) return this.id === part.slice(1);
      if (part.startsWith('[')) { const key = part.slice(1, -1).replace(/^data-/, ''); return key in this.dataset; }
      return this.tagName === part.toUpperCase();
    });
  }
  *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
  querySelectorAll(sel) {
    const steps = sel.trim().split(/\s+/);
    let found = [this];
    for (let i = 0; i < steps.length; i++) {
      if (steps[i] === '>') { const s = steps[++i]; found = found.flatMap((n) => n.children.filter((c) => c.matches(s))); continue; }
      found = found.flatMap((n) => [...n.walk()].filter((c) => c.matches(steps[i])));
    }
    return [...new Set(found)];
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
}

function buildPage() {
  const ids = {};
  const mk = (tag, props, kids = []) => { const e = new El(tag, props); if (e.id) ids[e.id] = e; e.append(...kids); return e; };
  const pill = mk('span', { cls: 'pill' });
  const workbar = mk('div', { cls: 'workbar', id: 'workbar' }, [mk('div', {}, [mk('b'), mk('span')]), pill]);
  const items = mk('div', { cls: 'export-items' }, [
    mk('p'),
    ...['svg', 'png', 'json'].map((t) => mk('button', { data: { export: t } })),
    mk('p'), mk('p', { cls: 'muted' }),
  ]);
  const panel = mk('details', { id: 'fixture-export', hidden: true }, [mk('summary'), items]);
  const picker = mk('select', { id: 'fixture' });
  const workspace = mk('section', { cls: 'workspace' }, [
    workbar, mk('div', { cls: 'workbar schematic-select' }, [mk('div', {}, [picker]), panel]),
    mk('textarea', { id: 'graph-request' }), mk('button', { id: 'graph-generate' }),
    mk('p', { id: 'fixture-notice' }), mk('button', { id: 'fixture-restore', hidden: true }),
    mk('button', { id: 'series-load' }), mk('button', { id: 'series-run', hidden: true, disabled: true }),
    mk('button', { id: 'series-cancel', hidden: true }), mk('p', { id: 'series-status' }),
    mk('section', { id: 'schematic' }), mk('p', { id: 'series-results' }), mk('figure', { id: 'series-waveform', hidden: true }),
  ]);
  return { ids, workspace, pill, panel, picker };
}

const stable = (x) => x === null || typeof x !== 'object' ? JSON.stringify(x) : Array.isArray(x) ? '[' + x.map(stable).join(',') + ']' : '{' + Object.keys(x).sort().map((k) => JSON.stringify(k) + ':' + stable(x[k])).join(',') + '}';
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(check) {
  for (let i = 0; i < 100 && !check(); i++) await tick(5);
  assert.ok(check(), 'worker did not finish the expected step');
}

async function boot({ startupFails = false, startupHeld = false } = {}) {
  const page = buildPage();
  const downloads = [];
  const solver = { mode: 'ok', hold: false, pending: [] };
  const g = globalThis;
  g.document = {
    currentScript: { src: 'https://example.test/ohmspire/assets/engine/x.js' },
    getElementById: (id) => page.ids[id] ?? null,
    querySelector: (sel) => (sel === '.workspace' ? page.workspace : page.workspace.querySelector(sel)),
    createElement: (tag) => new El(tag),
    createElementNS: (ns, tag) => new El(tag),
    importNode: () => new El('svg', { cls: 'diagram' }),
  };
  g.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
  g.Option = class extends El { constructor(text, value) { super('option'); this.text = text; this.value = value; } };
  g.matchMedia = () => ({ matches: true });
  g.mountSchematicCanvas = () => () => {};
  g.URL.createObjectURL = (blob) => { downloads.push(blob); return 'blob:test'; };
  g.URL.revokeObjectURL = () => {};
  g.Worker = class {
    constructor(url) { this.kind = String(url).includes('series-worker') ? 'series' : 'compiler'; if (this.kind === 'series') {
        const reply = () => this.onmessage?.({ data: startupFails ? { fatal: 'Engine unavailable' } : { ready: true } });
        if (startupHeld) solver.finishStartup = reply;
        else setTimeout(reply, 0);
      } }
    terminate() { this.dead = true; }
    postMessage(msg) {
      if (this.kind === 'compiler') {
        const { graph, layout } = JSON.parse(msg);
        const project = { format: 'ohmspire-schematic-project-v1', circuit: { name: 'Fresh series RL branch' }, design_inputs: graph, layout, simulation_status: 'not_supported' };
        setTimeout(() => this.onmessage?.({ data: JSON.stringify({ svg: '<svg viewBox="0 0 10 10"/>', project, compile_ms: 1 }) }), 0);
        return;
      }
      const reply = () => {
        if (this.dead) return;
        if (solver.mode === 'error') { this.onmessage?.({ data: { revision: msg.revision, runId: msg.runId, error: 'ngspice did not complete the transient analysis' } }); return; }
        const points = Array.from({ length: 1011 }, (_, k) => [k === 1010 ? 1e-4 : k * 0.099e-6, k === 1010 ? 0.153808 : 0.15 * k / 1010]);
        this.onmessage?.({ data: { revision: msg.revision, runId: msg.runId, points, version: 'ngspice-47', profileId: msg.profileId, deckHash: solver.mode==='wrong-deck'?'0'.repeat(64):msg.deckHash, engineHash: createSeriesRLProfile().engineHash, solveMs: 1, heapBytes: 1 } });
      };
      if (solver.hold) solver.pending.push(reply); else setTimeout(reply, 0);
    }
  };
  g.reviewPolicy = {};
  g.reviewCircuits = {
    buck: { svg: '<svg viewBox="0 0 10 10"/>', project: { format: 'ohmspire-schematic-project-v1', circuit: { name: 'P-channel asynchronous buck' }, design_inputs: { components: [{ ref: 'RL', type: 'resistor', value: '24 Ω', pins: {} }] }, layout: {}, simulation_status: 'not_supported' } },
  };
  g.createSchematicIntegrityGate = () => ({
    async verify(candidate) {
      const { svg, project } = structuredClone(candidate);
      if (project.simulation_status !== 'not_supported') throw new Error('Not a schematic-only revision');
      const revision = createHash('sha256').update(stable({ project, svg, model: null, deck: null })).digest('hex');
      return Object.freeze({ svg, project, revision, root: new El('svg', { attrs: { viewBox: '0 0 10 10' } }), evidence: {} });
    },
  });
  for (const name of ['series-rl.js', 'simulation-profile.js', 'simulation-ui.js', 'compiler-client.js', 'fixture-review.js']) vm.runInThisContext(source(name), { filename: name });
  await tick(5);
  const exportJson = async () => {
    const before = downloads.length;
    page.panel.querySelector('[data-export]'); // ensure present
    page.panel.querySelectorAll('[data-export]').find((b) => b.dataset.export === 'json').click();
    for (let i = 0; i < 20 && downloads.length === before; i++) await tick(2);
    assert.equal(downloads.length, before + 1, 'JSON export produced a file');
    return JSON.parse(await downloads.at(-1).text());
  };
  return { ...page, solver, exportJson };
}

test('badge and JSON export follow the run state of the current revision', async () => {
  const s = await boot();
  const { ids, pill, panel } = s;

  // Schematic-only example
  assert.equal(pill.textContent, 'SCHEMATIC ONLY');
  assert.equal(pill.dataset.run, 'schematic_only');
  const buck = await s.exportJson();
  assert.equal(buck.simulation_status, 'not_supported');
  assert.deepEqual(Object.keys(buck), ['format', 'circuit', 'design_inputs', 'layout', 'simulation_status']);

  // Series RL, before a run
  ids['series-load'].click();
  await tick(10);
  assert.equal(pill.textContent, 'NOT RUN');
  assert.equal(ids['series-run'].hidden, false);
  assert.equal((await s.exportJson()).simulation_status, 'not_run');

  // Running, then completed
  s.solver.hold = true;
  ids['series-run'].click();
  assert.equal(pill.textContent, 'RUNNING');
  await tick(5);
  const running = await s.exportJson();
  assert.equal(running.simulation_status, 'running');
  assert.equal(Object.hasOwn(running, 'simulation_provenance'), false);
  assert.equal(Object.hasOwn(running, 'simulation_startup_error'), false);
  await until(() => s.solver.pending.length === 1);
  s.solver.hold = false; s.solver.pending.splice(0).forEach((f) => f());
  await until(() => s.pill.dataset.run === 'completed');
  assert.equal(pill.textContent, 'RUN COMPLETE');
  assert.match(pill.title, /not an engineering pass\/fail check/);
  assert.equal(ids['series-results'].textContent, 'Inductor current at 100.0 µs: 153.808 mA · 1011 samples');
  const done = await s.exportJson();
  assert.equal(done.simulation_status, 'completed');
  assert.deepEqual(Object.keys(done), ['format', 'circuit', 'design_inputs', 'layout', 'simulation_status', 'simulation_provenance']);
  const profile = createSeriesRLProfile();
  assert.deepEqual(done.simulation_provenance, {
    circuit_revision: s.workspace.dataset.revision,
    run_id: 1,
    deck_sha256: createHash('sha256').update(profile.makeDeck(done.design_inputs)).digest('hex'),
    profile_id: profile.id,
    engine_sha256: profile.engineHash,
    engine_version: 'ngspice-47',
    sample_count: 1011,
  });
  assert.doesNotMatch(JSON.stringify(done), /pass/i);

  // Editing the graph clears the result from the UI and blocks export
  ids['graph-request'].value += ' ';
  ids['graph-request'].dispatchEvent({ type: 'input' });
  assert.equal(pill.textContent, 'NOT VALIDATED');
  assert.equal(ids['series-results'].textContent, '');
  assert.equal(ids['series-results'].dataset.revision, undefined);
  assert.deepEqual(ids['series-status'].dataset, {});
  assert.equal(ids['series-waveform'].hidden, true);
  assert.equal(panel.hidden, true);

  // Restoring the same circuit does not bring the old result back
  ids['fixture-restore'].click();
  await tick(10);
  assert.equal(pill.textContent, 'NOT RUN');
  assert.equal(ids['series-results'].textContent, '');
  const restored = await s.exportJson();
  assert.equal(restored.simulation_status, 'not_run');
  assert.equal(Object.hasOwn(restored, 'simulation_provenance'), false);

  // A failed run
  s.solver.mode = 'error';
  ids['series-run'].click();
  await until(() => pill.dataset.run === 'failed');
  assert.equal(pill.textContent, 'RUN FAILED');
  assert.equal((await s.exportJson()).simulation_status, 'failed');

  // A cancelled run goes back to not run
  s.solver.mode = 'ok'; s.solver.hold = true;
  await tick(5);
  ids['series-run'].click();
  assert.equal(pill.textContent, 'RUNNING');
  ids['series-cancel'].click();
  assert.equal(pill.textContent, 'NOT RUN');
  s.solver.pending.length = 0;
});

test('Simulate is active whenever a schematic is shown and never invents a result', async () => {
  const s = await boot();
  const { ids } = s;
  const run = ids['series-run'];
  const seen = [];
  ids['series-results'].addEventListener('simulation:unsupported', () => seen.push('unsupported'));
  // A schematic-only circuit is on screen: the button is active
  assert.equal(run.hidden, false);
  assert.equal(run.disabled, false);
  // Pressing it runs nothing and reports that simulation isn't available
  run.click();
  await tick(5);
  assert.deepEqual(seen, ['unsupported']);
  assert.equal(s.pill.textContent, 'SCHEMATIC ONLY');
  assert.equal(ids['series-results'].textContent, '');
  // Series RL: active, and a run disables it until it finishes
  ids['series-load'].click();
  await tick(10);
  assert.equal(run.disabled, false);
  s.solver.hold = true;
  run.click();
  assert.equal(run.disabled, true);
  await until(() => s.solver.pending.length === 1);
  s.solver.hold = false; s.solver.pending.splice(0).forEach((f) => f());
  await until(() => s.pill.dataset.run === 'completed');
  assert.equal(run.disabled, false);
  assert.equal(ids['series-results'].textContent, 'Inductor current at 100.0 µs: 153.808 mA · 1011 samples');
  // Changed values: still active, but pressing it gives no result
  const edited = JSON.parse(ids['graph-request'].value);
  edited.graph.components.find((c) => c.type === 'resistor').value = '47 Ω';
  ids['graph-request'].value = JSON.stringify(edited);
  ids['graph-generate'].click();
  await tick(10);
  assert.equal(run.disabled, false);
  run.click();
  await tick(5);
  assert.deepEqual(seen, ['unsupported', 'unsupported']);
  assert.equal(ids['series-results'].textContent, '');
});


test('solver startup failure does not masquerade as loading or attach a run', async () => {
  const s = await boot({ startupFails: true });
  const events = [];
  s.ids['series-results'].addEventListener('simulation:unavailable', () => events.push('unavailable'));
  s.ids['series-results'].addEventListener('simulation:loading', () => events.push('loading'));
  s.ids['series-load'].click();
  await tick(10);
  const untouched = await s.exportJson();
  assert.equal(untouched.simulation_status, 'not_run');
  assert.equal(Object.hasOwn(untouched, 'simulation_startup_error'), false);
  s.ids['series-run'].click();
  assert.deepEqual(events, ['unavailable']);
  assert.match(s.ids['series-status'].textContent, /could not start/);
  assert.equal(s.pill.dataset.run, 'startup_failed');
  const failed = await s.exportJson();
  assert.deepEqual(failed, { ...untouched, simulation_startup_error: 'solver_unavailable' });
  assert.equal(Object.hasOwn(failed, 'simulation_provenance'), false);
  assert.equal(s.ids['series-results'].textContent, '');
  assert.equal(s.ids['series-waveform'].hidden, true);
});

test('a mismatched result is rejected and cannot enter the export state', async () => {
  const s = await boot();
  s.ids['series-load'].click();
  await tick(10);
  s.solver.mode = 'wrong-deck';
  s.ids['series-run'].click();
  await until(() => s.pill.dataset.run === 'failed');
  assert.equal(s.pill.dataset.run, 'failed');
  assert.match(s.ids['series-status'].textContent, /could not be verified/);
  assert.equal(s.ids['series-results'].textContent, '');
  assert.equal((await s.exportJson()).simulation_status, 'failed');
});


test('startup failure eventually resolves an attempted loading state but not a restored revision', async () => {
  const s = await boot({ startupFails: true, startupHeld: true });
  s.ids['series-load'].click();
  await tick(10);
  s.ids['series-run'].click();
  assert.equal(s.pill.dataset.run, 'not_run');
  s.solver.finishStartup();
  assert.equal(s.pill.dataset.run, 'startup_failed');
  s.ids['graph-request'].dispatchEvent({ type: 'input' });
  s.ids['fixture-restore'].click();
  await tick(10);
  assert.equal(s.pill.dataset.run, 'not_run');
  const exported = await s.exportJson();
  assert.equal(exported.simulation_status, 'not_run');
  assert.equal(Object.hasOwn(exported, 'simulation_provenance'), false);
  assert.equal(Object.hasOwn(exported, 'simulation_startup_error'), false);
});

test('startup failure arriving after same-revision restore does not attach to the restored revision', async () => {
  const s = await boot({ startupFails: true, startupHeld: true });
  s.ids['series-load'].click();
  await tick(10);
  const revision = s.workspace.dataset.revision;
  s.ids['series-run'].click();
  s.ids['graph-request'].dispatchEvent({ type: 'input' });
  s.ids['fixture-restore'].click();
  await tick(10);
  assert.equal(s.workspace.dataset.revision, revision);
  s.solver.finishStartup();
  assert.equal(s.pill.dataset.run, 'not_run');
  const exported = await s.exportJson();
  assert.equal(exported.simulation_status, 'not_run');
  assert.equal(Object.hasOwn(exported, 'simulation_provenance'), false);
  assert.equal(Object.hasOwn(exported, 'simulation_startup_error'), false);
});
