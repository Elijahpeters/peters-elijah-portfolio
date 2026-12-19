import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const assets = new URL('../public/ohmspire/assets/engine/', import.meta.url);
const file = name => readFileSync(new URL(name, assets));

async function bootWorker(){
  // Use the real worker scripts and WASM. Only worker I/O is adapted to Node.
  // This is not a browser/rendering test.
  const inbox = [];
  const allowedImports = new Set(['./ngspice.js', './series-rl.js', './simulation-profile.js']);
  const scope = vm.createContext({
    console, crypto, TextEncoder, TextDecoder, URL, performance,
    WorkerGlobalScope: class {},
    location: { href: 'http://localhost/series-worker.js' },
    postMessage: message => inbox.push(message),
    fetch: async name => {
      assert.equal(name, './ngspice.wasm');
      const binary = file(name);
      return { ok: true, arrayBuffer: async () => Uint8Array.from(binary).buffer };
    },
    importScripts: (...names) => {
      for (const name of names) {
        assert.ok(allowedImports.has(name), 'unexpected worker import');
        vm.runInContext(file(name).toString(), scope, { filename: name });
      }
    }
  });
  scope.self = scope;
  vm.runInContext(file('series-worker.js').toString(), scope, { filename: 'series-worker.js' });
  for (let n = 0; n < 100 && !inbox.length; n++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(inbox.shift()?.ready, true, 'verified engine starts');

  return {scope,inbox};
}

test('shipped ngspice WASM matches the recorded Series RL reference', { timeout: 8000 }, async () => {
  const {scope,inbox}=await bootWorker();
  const graph = structuredClone(scope.studioSeriesRL.graph);
  const revision = 'a'.repeat(64);
  const profile = scope.createSeriesRLProfile();
  const deckHash = createHash('sha256').update(profile.makeDeck(graph)).digest('hex');
  assert.equal(deckHash, '07fbe8f7c7fe2113999eaf1a99d270c91ef32518adc695df245dc57fbcfaec00');
  const payload = { graph, revision, runId: 1, profileId: profile.id, deckHash };
  await scope.onmessage({ data: payload });
  const run = inbox.shift();
  assert.notEqual(run, undefined);
  assert.equal(run.error, undefined);
  assert.equal(run.version, 'ngspice-47');
  assert.equal(run.revision, revision);
  assert.equal(run.runId, 1);
  assert.equal(run.profileId, profile.id);
  assert.equal(run.deckHash, deckHash);
  assert.equal(run.engineHash, profile.engineHash);
  assert.equal(run.points.length, 1011);
  const [time, current] = run.points.at(-1);
  assert.ok(Math.abs(time - 100e-6) < 1e-12);
  assert.equal((current * 1000).toFixed(3), '153.808');
  console.log(JSON.stringify({ version: run.version, samples: run.points.length, time, current,
    deck: run.deckHash, binary: run.engineHash, solveMs: run.solveMs }));

  for (const patch of [{profileId:'wrong'}, {deckHash:'0'.repeat(64)}, {runId:0}]) {
    await scope.onmessage({ data: { ...payload, ...patch } });
    const error = inbox.shift();
    assert.ok(error.error);
    assert.equal(error.points, undefined);
  }

  graph.components.find(part => part.type === 'resistor').value = '47 Ω';
  await scope.onmessage({ data: payload });
  const rejected = inbox.shift();
  assert.equal(rejected.error, 'No qualified analysis for this circuit graph');
  assert.equal(rejected.points, undefined);
});

function bridgeFixture(scope) {
  vm.runInContext(file('fixture-data.js').toString(), scope);
  return structuredClone(scope.reviewCircuits.bridge.project.design_inputs);
}

test('simulation admission uses topology, pins and values, not the fixture name', async () => {
  const {scope,inbox}=await bootWorker();
  const original=bridgeFixture(scope);
  const graph=structuredClone(original);
  delete graph.id;
  graph.title='Unseen bridge circuit';
  graph.components.reverse();
  for(const p of graph.components){
    p.ref+='X';
    for(const [pin,net] of Object.entries(p.pins))if(net!=='0')p.pins[pin]='N_'+net;
    if(p.type==='vac')p.value='9.5 V RMS';
  }
  const profile=scope.resolveStudioSimulation(graph);
  assert.equal(profile.id,'bridge-rectifier-transient-v1');
  assert.match(profile.makeDeck(),/D1X N_AC1 N_PLUS DGEN/);
  assert.match(profile.makeDeck(),/wrdata \/waveforms.dat v\(N_PLUS\)/);
  const submit=async variant=>{
    await scope.onmessage({data:{graph:variant,revision:'c'.repeat(64),runId:1,profileId:profile.id,
      deckHash:createHash('sha256').update(profile.makeDeck()).digest('hex')}});
    return inbox.shift();
  };
  const valid=await submit(graph);
  assert.equal(valid.error,undefined);
  assert.ok(valid.points.length>1000);
  const edits=[
    g=>{const p=g.components.find(p=>p.ref==='D1');[p.pins.A,p.pins.K]=[p.pins.K,p.pins.A];},
    g=>{g.components.find(p=>p.ref==='D2').pins.A='AC1';},
    g=>{g.components.find(p=>p.ref==='VAC').pins.N='0';},
    g=>{g.components.find(p=>p.ref==='C1').pins.two='AC1';},
    g=>{g.components.find(p=>p.ref==='RL').value='0.79 kΩ';},
    g=>{g.components.find(p=>p.ref==='D1').value='1N4007';},
    g=>{g.components.find(p=>p.ref==='VAC').value='9 V RMS\n.end';},
    g=>{g.components.find(p=>p.ref==='D4').ref='D3';},
    g=>{g.components.find(p=>p.ref==='C1').pins.one='PLUS\n.end';},
    g=>{g.components.find(p=>p.ref==='D3').pins.EXTRA='0';},
  ];
  for(const change of edits){
    const broken=structuredClone(original);change(broken);
    assert.equal(scope.resolveStudioSimulation(broken),null);
    const result=await submit(broken);
    assert.equal(result.error,'No qualified analysis for this circuit graph');
    assert.equal(result.points,undefined);
  }
});

test('real ngspice WASM rectifies at 100 Hz for the nominal graph and all eight range corners', {timeout:12000}, async t=>{
  const {scope,inbox}=await bootWorker();
  const nominal=bridgeFixture(scope);
  const dir=mkdtempSync(join(tmpdir(),'ohmspire-bridge-'));
  const native=process.env.NGSPICE_47&&resolve(process.env.NGSPICE_47);
  if(!native)t.diagnostic('Native parity NOT TESTED: set NGSPICE_47 to the native ngspice 47 executable.');
  else assert.match(execFileSync(native,['--version'],{encoding:'utf8'}),/ngspice-47/);
  const corner=(v,c,r)=>{
    const g=structuredClone(nominal);
    g.components.find(p=>p.type==='vac').value=v+' V RMS';
    g.components.find(p=>p.type==='capacitor').value=c+' µF';
    g.components.find(p=>p.type==='resistor').value=r+' kΩ';
    return g;
  };
  const variants=[nominal,...[8,10].flatMap(v=>[80,120].flatMap(c=>[0.8,1.2].map(r=>corner(v,c,r))))];
  try{
    for(const [i,graph] of variants.entries()){
      const profile=scope.resolveStudioSimulation(graph);
      const deck=profile.makeDeck(),deckHash=createHash('sha256').update(deck).digest('hex');
      await scope.onmessage({data:{graph,revision:'e'.repeat(64),runId:i+1,profileId:profile.id,deckHash}});
      const out=inbox.shift();
      assert.equal(out.error,undefined);
      assert.equal(out.deckHash,deckHash);
      assert.equal(out.version,'ngspice-47');
      assert.ok(Math.abs(out.points.at(-1)[0]-0.1)<=1e-9);
      const tail=out.points.filter(([t])=>t>=0.08);
      assert.ok(tail.every(([,v])=>v>=6&&v<=15));
      const peaks=tail.filter(([,v],j)=>j>0&&j<tail.length-1&&v>tail[j-1][1]&&v>=tail[j+1][1]);
      assert.equal(peaks.length,2);
      assert.ok(peaks[1][0]-peaks[0][0]>=0.009&&peaks[1][0]-peaks[0][0]<=0.011);
      let maxTimeError=null,maxVoltageError=null;
      if(native){
        writeFileSync(join(dir,'verify.cir'),deck.replace('/waveforms.dat','waveforms.dat'));
        rmSync(join(dir,'waveforms.dat'),{force:true});
        execFileSync(native,['-n','-b','verify.cir'],{cwd:dir,encoding:'utf8'});
        const ref=readFileSync(join(dir,'waveforms.dat'),'utf8').trim().split(/\r?\n/).slice(1).map(line=>line.trim().split(/\s+/).map(Number));
        assert.equal(ref.length,out.points.length);
        maxTimeError=Math.max(...ref.map(([t],j)=>Math.abs(t-out.points[j][0])));
        maxVoltageError=Math.max(...ref.map(([,v],j)=>Math.abs(v-out.points[j][1])));
        assert.ok(maxTimeError<=1e-9,'time delta '+maxTimeError);
        assert.ok(maxVoltageError<=1e-5,'voltage delta '+maxVoltageError);
      }
      t.diagnostic(JSON.stringify({variant:i,samples:out.points.length,final:out.points.at(-1),peaks,maxTimeError,maxVoltageError,deckHash}));
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});
