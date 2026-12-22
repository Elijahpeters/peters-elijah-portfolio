import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { ohmspireApi } from '../worker/ohmspire-api.js';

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
  assert.equal(rejected.error, 'Unexpected simulation profile');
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
  // A different, structurally valid circuit must not be mistaken for the
  // reference circuit, but it can use the generic bounded transient path.
  for(const change of [
    g=>{const p=g.components.find(p=>p.ref==='D1');[p.pins.A,p.pins.K]=[p.pins.K,p.pins.A];},
    g=>{g.components.find(p=>p.ref==='C1').pins.two='AC1';},
    g=>{g.components.find(p=>p.ref==='RL').value='0.79 kΩ';},
  ]){
    const variant=structuredClone(original);change(variant);
    const fallback=scope.resolveStudioSimulation(variant);
    assert.ok(fallback);
    assert.notEqual(fallback.id,profile.id);
    assert.equal((await submit(variant)).error,'Unexpected simulation profile');
  }
  const edits=[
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

test('checked graph translator runs diverse active and passive circuits', {timeout:60000}, async t=>{
  const {scope,inbox}=await bootWorker();
  bridgeFixture(scope);
  const graph=key=>structuredClone(scope.reviewCircuits[key].project.design_inputs);
  const component=(ref,type,value,pins)=>({ref,type,value,pins});
  const rc={schema:1,components:[
    component('VS','vdc','5 V',{P:'VIN',N:'0'}),
    component('RS','resistor','1 kΩ',{one:'VIN',two:'MID'}),
    component('C1','capacitor','1 µF',{one:'MID',two:'0'}),
    component('G','ground','0 V',{REF:'0'})
  ]};
  const divider=structuredClone(rc);
  divider.components[2]=component('R2','resistor','2 kΩ',{one:'MID',two:'0'});
  const renamed=structuredClone(rc);
  renamed.components.reverse();
  renamed.components.find(p=>p.type==='vdc').value='4 V';
  renamed.components.find(p=>p.type==='resistor').value='2 kΩ';
  for(const p of renamed.components){
    p.ref+='NEW';
    for(const [k,n] of Object.entries(p.pins))if(n!=='0')p.pins[k]='CASE_'+n;
  }
  const native=process.env.NGSPICE_47&&resolve(process.env.NGSPICE_47);
  if(!native)t.diagnostic('Active/passive native parity NOT TESTED (set NGSPICE_47).');
  else assert.match(execFileSync(native,['--version'],{encoding:'utf8'}),/ngspice-47/);
  const dir=mkdtempSync(join(tmpdir(),'ohmspire-checked-'));
  const submit=async (input,slot)=>{
    const profile=scope.resolveStudioSimulation(input);
    assert.ok(profile,'expected valid graph '+slot);
    const deck=profile.makeDeck(),deckHash=createHash('sha256').update(deck).digest('hex');
    await scope.onmessage({data:{graph:input,revision:'f'.repeat(64),runId:slot+1,profileId:profile.id,deckHash}});
    return {deck,deckHash,out:inbox.shift(),profile};
  };
  const cases=Object.entries({amplifier:graph('amplifier'),oscillator:graph('oscillator'),buck:graph('buck'),
    motor:graph('motor'),logic:graph('logic'),rc,divider,renamed});
  try{
    for(const [i,[name,input]] of cases.entries()){
      const {deck,deckHash,out,profile}=await submit(input,i);
      t.diagnostic(JSON.stringify({name,error:out.error,samples:out.points?.length,range:out.points&&[Math.min(...out.points.map(p=>p[1])),Math.max(...out.points.map(p=>p[1]))],final:out.points?.at(-1), deckHash, solveMs:out.solveMs, heapBytes:out.heapBytes}));
      if(process.env.DEBUG_DECKS)writeFileSync(join(process.env.DEBUG_DECKS,name+'.cir'),deck);

      assert.equal(out.error,undefined,name);
      assert.equal(out.version,'ngspice-47');
      assert.equal(out.deckHash,deckHash);
      assert.ok(Math.abs(out.points.at(-1)[0]-profile.end)<=1e-9,name);
      const pts=out.points;
      const at=x=>pts.reduce((a,b)=>Math.abs(b[0]-x)<Math.abs(a[0]-x)?b:a)[1];
      if(name==='amplifier') {
        assert.ok(at(0.00225)<-0.015&&at(0.00275)>0.015,'inverted sine; gain exceeds unity');
      }else if(name==='oscillator'){
        const rises=pts.filter(([x,v],j)=>j&&x>0.005&&v>=2.5&&pts[j-1][1]<2.5);
        assert.ok(rises.length>=3&&rises.every(([x],j)=>!j||(x-rises[j-1][0]>0.011&&x-rises[j-1][0]<0.015)));
        assert.ok(Math.min(...pts.map(p=>p[1]))<0.1&&Math.max(...pts.map(p=>p[1]))>4.8);
      }else if(name==='buck'){
        const tail=pts.filter(([x])=>x>0.0015).map(([,v])=>v);
        const mean=tail.reduce((a,b)=>a+b,0)/tail.length;
        assert.ok(mean>3&&mean<7,'bounded step-down operation');
        assert.match(deck,/^MQH N\d+ N\d+ (N\d+) \1 MPGEN/m,'actual PMOS with body tied to source');
      }else if(name==='motor'){
        assert.ok(at(0.003)>2&&at(0.00405)>0.5&&Math.abs(at(0.0055))<0.1,
          'current builds, persists through flyback, then decays');
      }else if(name==='logic'){
        for(const [x,high] of [[0.0005,false],[0.0015,false],[0.0025,false],[0.0035,true]])
          assert.ok(high?at(x)>3.1:Math.abs(at(x))<0.1,'AND truth table at '+x);
      }else if(name==='rc')assert.ok(Math.abs(at(0.001)-5*(1-Math.exp(-1)))<0.0002);
      else if(name==='renamed')assert.ok(Math.abs(at(0.002)-4*(1-Math.exp(-1)))<0.0002);
      else if(name==='divider')assert.ok(Math.abs(at(0.005)-10/3)<1e-8);

      if(native){
        writeFileSync(join(dir,'verify.cir'),deck.replace('/waveforms.dat','waveforms.dat'));
        rmSync(join(dir,'waveforms.dat'),{force:true});
        execFileSync(native,['-n','-b','verify.cir'],{cwd:dir,encoding:'utf8'});
        const ref=readFileSync(join(dir,'waveforms.dat'),'utf8').trim().split(/\r?\n/).slice(1)
          .map(line=>line.trim().split(/\s+/).map(Number));
        assert.equal(ref.length,out.points.length,name+' sample count');
        const maxTimeDelta=Math.max(...ref.map(([x],j)=>Math.abs(x-out.points[j][0])));
        const maxAmplitudeDelta=Math.max(...ref.map(([,y],j)=>Math.abs(y-out.points[j][1])));
        t.diagnostic(JSON.stringify({name,maxTimeDelta,maxAmplitudeDelta}));
        assert.ok(maxTimeDelta<=1e-9&&maxAmplitudeDelta<=1e-5,name+' native parity');
      }
    }
    const invalid=[
      g=>{g.components[0].type='admits_spice';},
      g=>{g.components[0].value='5 V\n.end';},
      g=>{g.components[0].pins.EXTRA='0';},
      g=>{g.components[0].value='31 V';},
      g=>{g.components[0].pins.P='DANGLING';},
      g=>{g.components.push(component('VNEW','vdc','6 V',{P:'VIN',N:'0'}));},
      g=>{g.components.push(component('RA','resistor','200 Ω',{one:'ISO_A',two:'ISO_B'}),
         component('RB','resistor','300 Ω',{one:'ISO_B',two:'ISO_A'}));},
      g=>{for(let i=0;i<24;i++)g.components.push(component('RA'+i,'resistor','1 Ω',{one:'MID',two:'0'}));},
      g=>{g.components[1].value='1 Henry';},
      g=>{g.components[0].pins.P='MID\n.end';}
    ];
    const unexpected=[];
    const validDeck=scope.resolveStudioSimulation(rc,reason=>unexpected.push(reason)).makeDeck();
    assert.deepEqual(unexpected,[]);
    for(const [edit,expected] of [
      [invalid[0], 'no supported simulation model for '+rc.components[0].ref],
      [invalid[3], rc.components[0].ref+' is outside the supported value range (0.001–30 V)'],
      [invalid[4], 'the run needs one ground and no dangling nets'],
      [invalid[5], 'ideal voltage sources form a conflicting loop'],
      [invalid[7], 'the browser supports 3–24 components, including ground'],
    ]){
      const graph=structuredClone(rc);
      edit(graph);
      const reasons=[];
      assert.equal(scope.resolveStudioSimulation(graph,reason=>reasons.push(reason)),null);
      assert.deepEqual(reasons,[expected]);
    }
    for(const edit of invalid){
      const g=structuredClone(rc);edit(g);
      assert.equal(scope.resolveStudioSimulation(g),null);
      await scope.onmessage({data:{graph:g,revision:'d'.repeat(64),runId:1,profileId:'checked-graph-transient-v1',
        deckHash:createHash('sha256').update(validDeck).digest('hex')}});
      const result=inbox.shift();
      assert.equal(result.error,'No qualified analysis for this circuit graph');
      assert.equal(result.points,undefined);
    }
    t.diagnostic('10 out-of-contract graphs rejected before the solver; no waveform returned.');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('allowlisted datasheet fits run in Studio ngspice WASM and differ from generic devices', {timeout:20000}, async t=>{
  const {scope,inbox}=await bootWorker();
  vm.runInContext(file('netlist-input.js').toString(),scope);
  vm.runInContext(file('compiler-symbols.js').toString(),scope);
  vm.runInContext(file('browser-compiler.js').toString(),scope);
  vm.runInContext(file('auto-layout.js').toString(),scope);
  vm.runInContext(file('fixture-policy.js').toString(),scope);
  vm.runInContext(file('graph-admission.js').toString(),scope);
  const admit=scope.createSchematicGraphAdmission(scope.reviewPolicy.symbols).admit;
  const select=graph=>scope.resolveStudioSimulation(graph);
  const run=async (graph,profile)=>{
    const deckHash=createHash('sha256').update(profile.makeDeck()).digest('hex');
    await scope.onmessage({data:{graph,revision:'d'.repeat(64),runId:1,profileId:profile.id,deckHash}});
    const out=inbox.shift();
    assert.equal(out.error,undefined);
    assert.equal(out.version,'ngspice-47');
    assert.ok(out.probe);
    return out;
  };
  const ground={ref:'GND',type:'ground',value:'0 V',pins:{REF:'0'}};
  for(const [name,type,label,resistance,lo,hi] of [
    ['1N4148','diode','Silicon diode','4.3 kΩ',.58,.65],
    ['1N5819','schottky','Schottky','47 Ω',.27,.33],
    ['BAT54','schottky','Schottky','470 Ω',.32,.39],
  ]){
    const raw={title:name+' forward check',components:[
      {ref:'VFeed',type:'vdc',value:'5 V',pins:{P:'VIN',N:'0'}},
      {ref:'RSet',type:'resistor',value:resistance,pins:{one:'VIN',two:'VOUT'}},
      {ref:'DCheck',type,value:label,pins:{A:'VOUT',K:'0'},modelPart:name},
      ground,
    ]};
    const graph=scope.ohmspireCircuitInput.parseGraph(raw);
    graph.components[2]={...graph.components[2],ref:'DReviewed'}; // Same spread used by review edits.
    const profile=select(graph);
    assert.match(profile.note,new RegExp(name+' datasheet-fitted model'));
    assert.match(profile.makeDeck(),new RegExp('DDReviewed [^ ]+ 0 '+name+'_OJ'));
    const candidate=scope.ohmspireAutoLayout(graph,scope.ohmspireCompilerSymbols,scope.ohmspireCompile,performance.now()+4500,1500,1)[0];
    assert.equal(candidate.project.design_inputs.components[2].modelPart,name);
    assert.equal(admit(candidate.project).design.components[2].modelPart,name);
    const fitted=await run(graph,profile);
    const volt=fitted.probe.columns['s'+profile.probes.nets.VOUT].at(-1);
    assert.ok(volt>lo&&volt<hi,name+' forward voltage='+volt);
    const generic=structuredClone(graph);
    delete generic.components[2].modelPart;
    const gp=select(generic);
    const plain=await run(generic,gp);
    assert.match(gp.note,/generic diode/);
    assert.doesNotMatch(gp.makeDeck(),/_OJ/);
    assert.ok(Math.abs(volt-plain.probe.columns['s'+gp.probes.nets.VOUT].at(-1))>.01);
    t.diagnostic(name+' Vf='+volt.toFixed(5)+' V');
  }
  for(const [name,supply,baseR,betaMin,betaMax,currentMin,currentMax] of [
    ['2N3904','1 V','5.6 kΩ',100,300,.005,.02],
    ['BC547B','0.8 V','20 kΩ',200,450,.001,.004],
  ]){
    const graph=scope.ohmspireCircuitInput.parseGraph({title:name+' collector check',components:[
      {ref:'VCollector',type:'vdc',value:'1 V',pins:{P:'COL',N:'0'}},
      {ref:'VBias',type:'vdc',value:supply,pins:{P:'IN',N:'0'}},
      {ref:'RBase',type:'resistor',value:baseR,pins:{one:'IN',two:'BASE'}},
      {ref:'QCheck',type:'npn',value:'NPN BJT',pins:{C:'COL',B:'BASE',E:'0'},modelPart:name},
      ground,
    ]});
    const profile=select(graph);
    assert.match(profile.note,new RegExp(name+' datasheet-fitted model'));
    assert.match(profile.makeDeck(),new RegExp('QQCheck [^ ]+ [^ ]+ 0 '+name+'_OJ'));
    const out=await run(graph,profile);
    const [ic,ib]=profile.probes.parts.QCheck.currents.map(idx=>out.probe.columns['s'+idx].at(-1));
    assert.ok(ic>currentMin&&ic<currentMax,name+' Ic='+ic);
    assert.ok(ic/ib>betaMin&&ic/ib<betaMax,name+' beta='+ic/ib);
    t.diagnostic(name+' Ic='+(ic*1e3).toFixed(3)+' mA, beta='+(ic/ib).toFixed(1));
  }
  // PNP parts: emitter at 1 V, collector to ground, base pulled down through RBase.
  for(const [name,baseR,betaMin,betaMax,currentMin,currentMax] of [
    ['2N3906','6.8 kΩ',100,300,.005,.02],
    ['BC557B','33 kΩ',200,450,.001,.006],
  ]){
    const graph=scope.ohmspireCircuitInput.parseGraph({title:name+' collector check',components:[
      {ref:'VEmitter',type:'vdc',value:'1 V',pins:{P:'EM',N:'0'}},
      {ref:'RBase',type:'resistor',value:baseR,pins:{one:'BASE',two:'0'}},
      {ref:'QCheck',type:'pnp',value:'PNP BJT',pins:{C:'0',B:'BASE',E:'EM'},modelPart:name},
      ground,
    ]});
    const profile=select(graph);
    assert.match(profile.note,new RegExp(name+' datasheet-fitted model'));
    assert.match(profile.makeDeck(),new RegExp('QQCheck [^ ]+ [^ ]+ [^ ]+ '+name+'_OJ'));
    const out=await run(graph,profile);
    const [ic,ib]=profile.probes.parts.QCheck.currents.map(idx=>Math.abs(out.probe.columns['s'+idx].at(-1)));
    assert.ok(ic>currentMin&&ic<currentMax,name+' Ic='+ic);
    assert.ok(ic/ib>betaMin&&ic/ib<betaMax,name+' beta='+ic/ib);
    t.diagnostic(name+' Ic='+(ic*1e3).toFixed(3)+' mA, beta='+(ic/ib).toFixed(1));
  }
  // N-channel JFETs: drain current at VGS = 0 sits in the datasheet IDSS range,
  // and the channel is off past the datasheet's most negative VGS(off).
  for(const [name,idssMin,idssMax,offGate] of [
    ['2N5457',.001,.005,'6 V'],
    ['J113',.002,.06,'3 V'],
  ]){
    const make=gate=>scope.ohmspireCircuitInput.parseGraph({title:name+' drain check',components:[
      {ref:'VDrain',type:'vdc',value:'10 V',pins:{P:'DR',N:'0'}},
      gate?{ref:'VGate',type:'vdc',value:gate,pins:{P:'0',N:'GATE'}}:{ref:'RGate',type:'resistor',value:'1 MΩ',pins:{one:'GATE',two:'0'}},
      {ref:'JCheck',type:'njfet',value:'N-channel JFET',pins:{D:'DR',G:'GATE',S:'0'},modelPart:name},
      ground,
    ]});
    const on=make(null),pon=select(on);
    assert.match(pon.note,new RegExp(name+' datasheet-fitted model'));
    assert.match(pon.makeDeck(),new RegExp('JJCheck [^ ]+ [^ ]+ [^ ]+ '+name+'_OJ'));
    const idss=Math.abs((await run(on,pon)).probe.columns['s'+pon.probes.parts.JCheck.currents[0]].at(-1));
    assert.ok(idss>idssMin&&idss<idssMax,name+' IDSS='+idss);
    const off=make(offGate),poff=select(off);
    const leak=Math.abs((await run(off,poff)).probe.columns['s'+poff.probes.parts.JCheck.currents[0]].at(-1));
    assert.ok(leak<1e-5,name+' off current='+leak);
    t.diagnostic(name+' IDSS='+(idss*1e3).toFixed(3)+' mA, off at -'+offGate+': '+leak.toExponential(2)+' A');
  }
  const b=bridgeFixture(scope);
  b.components.filter(p=>p.type==='diode')[0].modelPart='1N4148';
  const bp=select(b);
  assert.match(bp.note,/1N4148 datasheet-fitted model/);
  assert.match(bp.note,/remaining diodes use a generic model/);
  await run(b,bp);
  // Unknown models, wrong type and SPICE-like text cannot enter a simulator deck.
  for(const fake of ['__proto__','BAT54','1N4148\n.end','UNLISTED']) {
    b.components.find(p=>p.type==='diode').modelPart=fake;
    assert.throws(()=>scope.ohmspireCircuitInput.parseGraph(b),/Unsupported part-specific simulation model/);
    assert.equal(select(b),null);
  }
});

test('dense circuits compile through the automatic-layout worker and run the admitted graph in ngspice', {timeout:25000}, async t=>{
  const {scope,inbox}=await bootWorker();
  const compiled=[];
  const layoutScope=vm.createContext({
    performance, TextEncoder, postMessage: text=>compiled.push(JSON.parse(text)),
    importScripts: (...names)=>names.forEach(name=>vm.runInContext(file(name).toString(),layoutScope,{filename:name}))
  });
  layoutScope.self=layoutScope;
  for(const script of ['netlist-input.js','compiler-worker.js','fixture-policy.js','graph-admission.js'])
    vm.runInContext(file(script).toString(),layoutScope,{filename:script});
  const gate=layoutScope.createSchematicGraphAdmission(layoutScope.reviewPolicy.symbols);
  const cases=[
    [22, 'VOUT', 30, `* Two independently driven bridge inputs and two-stage filter
VA IN_A 0 SIN(0 6 1k)
VB IN_B 0 SIN(0 4 1.7k)
RA IN_A A_MID 68
LA A_MID A 3.3m
CA A_MID 0 220n
RDA A 0 2.2k
RB IN_B B_MID 100
LB B_MID B 2.2m
CB B_MID 0 330n
RDB B 0 3.3k
D1 A RECT_P DGEN
D2 B RECT_P DGEN
D3 RECT_N A DGEN
D4 RECT_N B DGEN
CRES RECT_P RECT_N 1u
RBLEED RECT_P RECT_N 22k
RREF RECT_N 0 1Meg
RF1 RECT_P FILTER_MID 330
CF1 FILTER_MID RECT_N 2.2u
RF2 FILTER_MID VOUT 680
CF2 VOUT RECT_N 4.7u
RLOAD VOUT RECT_N 4.7k
.tran 10u 30m
.end`],
    [10, 'B', 16, `* Two independent diode limiters, not a rectifier
VS IN 0 SIN(0 5 850)
RA IN A 560
RB IN B 1.3k
DA1 A 0 DGEN
DA2 0 A DGEN
DB1 B MID DSCH
DB2 MID B DSCH
RM MID 0 390
CB B 0 18n
LA A MID 330u
.tran 10u 16m
.end`],
    [8, 'O', 11, `* AC coupled diode steering against a DC bias
VI IN 0 SIN(0 2 1400)
VB BIAS 0 DC 1.2
CI IN AC 100n
RM O 0 3.3k
D1 AC O DGEN
D2 O AC DGEN
D3 O BIAS DGEN
D4 0 O DGEN
.tran 10u 11m
.end`],

    [19, 'OUTA', 12, `* Coupled RLC filter, 19 parts
VA INA 0 PULSE(0 3 0.4m 20u 30u 0.7m 2.4m)
VB INB 0 PULSE(0 2 1.2m 20u 30u 0.45m 3.1m)
RA INA A1 150
LA A1 A2 2.2m
RISOA A2 OUTA 47
CA1 A1 0 100n
CA2 OUTA 0 220n
RLOADA OUTA 0 2.2k
RB INB B1 220
LB B1 B2 3.3m
RISOB B2 OUTB 68
CB1 B1 0 68n
CB2 OUTB 0 150n
RLOADB OUTB 0 3.3k
CC A2 B2 47n
RC A1 B1 1.5k
ROUT OUTA OUTB 4.7k
DAB OUTA OUTB DSCH
DBA OUTB OUTA DSCH
.tran 10u 12m
.end`],
    [19, 'PC', 6, `* Three staggered sensing channels on a shared return
VA IA 0 PULSE(0 3 0.2m 10u 10u 0.4m 1.1m)
VB IB 0 PULSE(0 2 0.3m 10u 10u 0.3m 1.4m)
VC IC 0 PULSE(0 1 0.5m 10u 10u 0.2m 1.8m)
RA IA NA 100
RB IB NB 120
RC IC NC 220
LA NA PA 1m
LB NB PB 2m
LC NC PC 3m
CA PA 0 47n
CB PB 0 68n
CC PC 0 100n
RLA PA 0 2k
RLB PB 0 3k
RLC PC 0 4k
CX NA NB 10n
CY NB NC 22n
RAB PA PB 5k
RBC PB PC 7k
.tran 10u 6m
.end`],
    [17, 'OUT', 9, `* One pulse through seven loaded stages with end-to-start coupling
V1 IN 0 PULSE(0 2 0.3m 20u 25u 0.55m 2.1m)
R1 IN A 100
R2 A B 120
R3 B C 150
R4 C D 180
R5 D E 220
R6 E F 270
R7 F OUT 330
C1 A 0 22n
C2 B 0 47n
C3 C 0 68n
C4 D 0 100n
C5 E 0 150n
C6 F 0 180n
C7 OUT 0 220n
LFB A F 2.2m
RLOAD OUT 0 1.5k
.tran 10u 9m
.end`],
    [23, 'FENNEC', 20, `* Cross-wired RC mesh on independent rails
VSaffron SUNRAIL 0 DC 9
VMonsoon TIDERAIL 0 PULSE(1 5 2m 15u 25u 30m 60m)
REmber SUNRAIL IBIS 470
RThicket IBIS KESTREL 820
RJuniper KESTREL ORYX 1.2k
RSlate ORYX FENNEC 560
RCairn FENNEC 0 3.3k
RHarbor TIDERAIL MARLIN 680
RDrift MARLIN PUFFIN 750
RReef PUFFIN MANTA 1.5k
RShale MANTA GECKO 910
RShoal GECKO 0 4.7k
RVine IBIS PUFFIN 2.2k
RCanopy KESTREL MANTA 1.8k
RRavine ORYX GECKO 2.7k
CMist IBIS 0 47n
CDew KESTREL 0 68n
CBrine MARLIN 0 82n
CFoam PUFFIN 0 120n
CPebble GECKO 0 180n
CGust ORYX PUFFIN 33n
CTwilight KESTREL FENNEC 56n
CSpindrift IBIS MANTA 100n
.tran 10u 20m
.end`],
  ];
  const origin='https://site.test';
  let model;
  const modelFetch=t.mock.method(globalThis,'fetch',async(_url,{body})=>{
    assert.doesNotMatch(JSON.parse(body).system_instruction??'',/bridge simulation uses a separate qualification/);
    return Response.json({status:'completed',output_text:JSON.stringify(model)});
  });
  const ask=async(turn)=>{
    const response=await ohmspireApi(new Request(origin+'/_preview/ask',{
      method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},
      body:JSON.stringify({turns:[turn]})
    }),{GEMINI_API_KEY:'test',OHMSPIRE_BACKOFF_MS:'0',OHMSPIRE_JITTER_MS:'0'});
    return (await response.text()).trim().split('\n').map(JSON.parse).at(-1);
  };
  const scale={V:1,mV:1e-3,'Ω':1,'kΩ':1e3,'MΩ':1e6,H:1,mH:1e-3,'µH':1e-6,mF:1e-3,'µF':1e-6,nF:1e-9,pF:1e-12};
  const densePrompt='I want to see how a voltage step spreads through a cross-wired RC network. '+
    'VMonsoon pulses from 1 V to 5 V; it starts at 2 ms, stays high for 30 ms and repeats every 60 ms, '+
    'with a 15 microsecond rise and a 25 microsecond fall. Run the simulation for 20 ms.';
  for(const [index,[count,node,stopMs,netlist]] of cases.entries()){
    const expected=structuredClone(layoutScope.ohmspireCircuitInput.parseNetlist(netlist).graph);
    let graph=expected;
    if(index<3||count===23){
      const parts=expected.components.filter(p=>p.type!=='ground').map(({ref,type,value,pins,sineHz,...timing})=>{
        if(type==='pulse')return {ref,type,value:5,terminals:Object.values(pins),...timing}; // exercise recovery when the model omits the low level
        const [n,u]=value.split(' ');
        return {ref,type,value:scale[u]===undefined?0:Number(n)*scale[u],terminals:Object.values(pins),
          ...(sineHz===undefined?{}:{sineHz})};
      });
      model={kind:'proposal',title:expected.title,message:'Here is the circuit for review.',parts,
        transientStopUs:stopMs*1000};
      const previousCalls=modelFetch.mock.callCount();
      const {answer,error}=await ask([
        'Build a bridge with two independent sine inputs and two output filter sections.',
        'Build two diode limiter branches with the same AC input, not a rectifier.',
        'Draw an AC-coupled diode steering network with a separate DC bias.',
      ][index]??densePrompt);
      assert.equal(error,undefined);
      assert.equal(answer?.kind,'proposal');
      assert.equal(modelFetch.mock.callCount()-previousCalls,1);
      graph=answer.graph;
      for(const p of graph.components){
        const original=expected.components.find(x=>x.ref===p.ref);
        assert.deepEqual(p.pins,original.pins,p.ref+' preserves its terminals');
        assert.equal(p.sineHz,original.sineHz);
        assert.equal(p.value,original.value);
      }
    }
    assert.equal(graph.components.length,count+1); // includes the ground symbol
    layoutScope.onmessage({data:{graph:JSON.stringify(graph),autoLayout:true}});
    const {error,candidates}=compiled.shift();
    assert.equal(error,undefined);
    assert.ok(candidates?.length);
    const candidate=candidates[0];
    const admitted=gate.admit(candidate.project);
    assert.deepEqual(structuredClone(admitted.design),graph);
    assert.equal([...candidate.svg.matchAll(/data-ref=/g)].length,count+1);
    const profile=scope.resolveStudioSimulation(admitted.design);
    assert.ok(profile);
    const deckHash=createHash('sha256').update(profile.makeDeck()).digest('hex');
    await scope.onmessage({data:{graph:admitted.design,revision:'e'.repeat(64),runId:1,profileId:profile.id,deckHash}});
    const output=inbox.shift();
    assert.equal(output.error,undefined);
    assert.equal(output.version,'ngspice-47');
    const samples=output.probe.columns['s'+profile.probes.nets[node]];
    assert.ok(samples.length>100&&samples.every(Number.isFinite));
    const peak=Math.max(...samples);
    if(count===22){
      const trace=n=>output.probe.columns['s'+profile.probes.nets[n]];
      const rectLow=trace('RECT_N');
      const differential=n=>trace(n).map((v,i)=>v-rectLow[i]).slice(-650);
      const ripple=arr=>Math.max(...arr)-Math.min(...arr);
      const rect=differential('RECT_P'),filtered=differential('VOUT');
      assert.ok(Math.min(...filtered)>3&&Math.max(...filtered)<10,'filtered DC should be positive');
      assert.ok(ripple(filtered)<ripple(rect)*.6,'two RC stages should reduce differential ripple');
      assert.match(profile.makeDeck(),/SIN\(0 6e\+0 1000\)/);
      assert.match(profile.makeDeck(),/SIN\(0 4e\+0 1700\)/);
      t.diagnostic('Differential ripple: '+ripple(rect).toFixed(3)+' V at bridge, '+ripple(filtered).toFixed(3)+' V at output.');
    }else if(count===23){
      const tide=output.probe.columns['s'+profile.probes.nets.TIDERAIL];
      const gecko=output.probe.columns['s'+profile.probes.nets.GECKO];
      assert.ok(Math.abs(tide[0]-1)<1e-9);
      assert.ok(Math.abs(tide.at(-1)-5)<1e-9);
      // Independently obtained with the resistive nodal equations (capacitors open in steady state).
      assert.ok(Math.abs(samples.at(-1)-4.0027734)<.001);
      assert.ok(Math.abs(gecko.at(-1)-4.4731897)<.001);
      assert.match(profile.makeDeck(),/PULSE\(1e\+0 5e\+0 /);
    }else assert.ok(peak>.1&&peak<3.2,node+' peak='+peak);
    assert.ok(Math.abs(output.probe.time.at(-1)-stopMs/1000)<1e-9);
    t.diagnostic(count+' components, '+node+' peak '+peak.toFixed(4)+' V, '+stopMs+' ms');
  }
  const alternate=await ask(densePrompt.replace('pulses from 1 V to 5 V','pulses with a low level of 1 V and a high level of 5 V'));
  assert.equal(alternate.answer?.graph?.components.find(p=>p.ref==='VMonsoon')?.value,'1 to 5 V');
  const negative=await ask(densePrompt.replace('pulses from 1 V to 5 V','pulses with -1 V low and 5 V high'));
  assert.notEqual(negative.answer?.kind,'proposal','a negative low level must never be reinterpreted as a positive one');

});

test('a transient whose natural sample spacing misses the stop still returns a complete waveform', {timeout:15000}, async t=>{
  const {scope,inbox}=await bootWorker();
  const inputScope=vm.createContext({});
  vm.runInContext(file('netlist-input.js').toString(),inputScope);
  const deck=`* RLC user case
VQuasar QUASAR 0 DC 8
VSleet SLEET 0 PULSE(0.7 4.6 0.8m 18u 31u 0.92m 3.17m)
VChime CHIME 0 SIN(0 1.8 1370)
RFlare QUASAR TOPAZ 390
RFlint TOPAZ RAVEN 620
RDrizzle SLEET LAGOON 510
RClove CHIME NIMBUS 750
RForge TOPAZ LAGOON 2.2k
RThorn NIMBUS RAVEN 1.3k
RWeft LAGOON SABLE 1.8k
RSpoke NIMBUS 0 3.3k
RPerch RAVEN 0 2.7k
RAnchor SABLE 0 4.7k
RSeam RAVEN SABLE 910
LBramble LAGOON RAVEN 3.9m
LGlint NIMBUS SABLE 6.8m
CQuill TOPAZ 0 68n
CDroplet LAGOON 0 120n
CFeather RAVEN 0 150n
CGravel SABLE 0 220n
CThread TOPAZ SABLE 39n
CMirror LAGOON NIMBUS 56n
CFringe RAVEN CHIME 82n
.tran 10u 13.6m
.end`;
  const {graph}=inputScope.ohmspireCircuitInput.parseNetlist(deck);
  const cases=[
    [13600,1370],[13817,997],[15379,1699],[7091,2501],[9637,1999],[24563,733],
  ];
  for(const [i,[us,hz]] of cases.entries()){
    const changed=structuredClone(graph);
    changed.transientStopUs=us;
    changed.components.find(p=>p.ref==='VChime').sineHz=hz;
    const profile=scope.resolveStudioSimulation(changed);
    assert.ok(profile);
    const deckHash=createHash('sha256').update(profile.makeDeck()).digest('hex');
    await scope.onmessage({data:{graph:changed,revision:'e'.repeat(64),runId:i+1,profileId:profile.id,deckHash}});
    const result=inbox.shift();
    assert.equal(result.error,undefined,'stop '+us+' µs, '+hz+' Hz');
    assert.equal(result.version,'ngspice-47');
    assert.ok(result.probe.time.length>1000&&result.probe.time.length<=2001);
    assert.ok(Math.abs(result.probe.time.at(-1)-us/1e6)<1e-12);
    const samples=n=>result.probe.columns['s'+profile.probes.nets[n]];
    assert.ok(Math.abs(Math.min(...samples('SLEET'))-.7)<1e-6);
    assert.ok(Math.abs(Math.max(...samples('SLEET'))-4.6)<1e-6);
    if(i===0){
      assert.ok(Math.abs(Math.max(...samples('RAVEN'))-4.245674)<.002);
      assert.ok(Math.abs(Math.max(...samples('SABLE'))-2.883666)<.002);
    }
    t.diagnostic(hz+' Hz: stop '+us+' µs, '+result.probe.time.length+' samples');
  }
});

test('new divider and filter pass real ngspice measurements to calculation chat', async t=>{
  const {scope,inbox}=await bootWorker();
  const summary=vm.runInNewContext(file('studio-generation.js').toString()+'\n;studioChatRunSummary');
  vm.runInContext(file('netlist-input.js').toString(),scope);
  const origin='https://site.test';
  let measurement;
  t.mock.method(globalThis,'fetch',async(_,opt)=>{
    const input=JSON.parse(JSON.parse(opt.body).input);
    measurement=input.activeCircuit?.simulation?.traces.find(p=>p.net==='SENSE');
    return Response.json({status:'completed',output_text:JSON.stringify({kind:'chat',message:'Measured SENSE maximum: '+measurement?.max+' V.'})});
  });
  // Include the capacitor's startup term; the first peak exceeds steady state.
  const wt=2*Math.PI*.1, phase=Math.atan(wt);
  const rcPeak=Math.max(...Array.from({length:9001},(_,i)=>{
    const time=i*1e-6;
    return 2/Math.hypot(1,wt)*(Math.sin(2*Math.PI*1000*time-phase)+Math.sin(phase)*Math.exp(-time/1e-4));
  }));
  for(const [i,rows,request,expected,tolerance] of [
    [1,'VBench IN 0 DC 9\nRFeed IN SENSE 2k\nRLoad SENSE 0 1k','Can you work out SENSE numerically instead of describing the parts?',3,.00001],
    [2,'VTone IN 0 SIN(0 2 1000)\nRFeed IN SENSE 1k\nCLag SENSE 0 100n','What maximum did SENSE reach in this run?',rcPeak,.002]
  ]){
    const parsed=scope.ohmspireCircuitInput.parseNetlist(rows+'\n.tran 10u 9m\n.end');
    const graph=structuredClone(parsed.graph??parsed);
    const profile=scope.resolveStudioSimulation(graph);
    assert.ok(profile);
    const row={revision:String(i).repeat(64)};
    const deckHash=createHash('sha256').update(profile.makeDeck(graph)).digest('hex');
    await scope.onmessage({data:{graph,revision:row.revision,runId:i,profileId:profile.id,deckHash}});
    const out=inbox.shift();
    assert.equal(out.error,undefined);
    const simulation=summary({row,phase:'completed',provenance:{circuit_revision:out.revision},
     waveforms:{points:out.points,probe:out.probe,probes:profile.probes}},row);
    const r=await ohmspireApi(new Request(origin+'/_preview/ask',{method:'POST',
      headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},
      body:JSON.stringify({turns:[request],studioContext:{components:graph.components,simulation}})}),{GEMINI_API_KEY:'mock'});
    const answer=(await r.text()).trim().split('\n').map(JSON.parse).at(-1).answer;
    assert.equal(answer?.kind,'chat');
    assert.ok(Math.abs(measurement.max-expected)<tolerance,JSON.stringify(measurement));
  }
});
