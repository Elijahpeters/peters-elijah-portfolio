import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { trace,measure,displayDecimate,mandatoryLimit,intervalRelation,productionRegistry,probeTrace,signedPower,resistiveDelivery,ratingWarning } from '../experiments/ohmspire-metrics/metrics.mjs';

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

const prov={revision:'a'.repeat(64),deckHash:'b'.repeat(64),engineHash:'c'.repeat(64),runId:2,vector:'test',path:'main',version:'ngspice-47'};
const win=(start,end,maxGap)=>({start,end,maxGap});
const evidence=process.env.METRIC_EVIDENCE_DIR;
function save(name,v){if(evidence)writeFileSync(join(evidence,name+'.json'),JSON.stringify(v,null,2)+'\n');}
const near=(x,y,tol)=>assert.ok(Math.abs(x-y)<=tol,JSON.stringify({actual:x,expected:y,tolerance:tol}));
test('exact interpolant integration and time windows preserve signed values',async()=>{
  const t=await trace([[0,-2],[2,2]],'V',prov),w=win(.5,1.5,2);
  const results=[];
  for(const [kind,value] of [['min',-1],['max',1],['peakAbs',1],['peakToPeak',2],['average',0],['rms',Math.sqrt(1/3)]]){
    const m=await measure(t,prov,{kind,window:w});near(m.value,value,1e-14);assert.equal(m.performanceVerdict,'NOT_TESTED');results.push(m);
  }
  save('synthetic-interpolant',results);
  const specs=[{kind:'average',window:win(.5,1.5,1.99)},{kind:'rms',window:win(0,2.1,2)},{kind:'rms',window:win(2,1,2)},{kind:'gainMargin',window:w}];
  for (const spec of specs)await assert.rejects(measure(t,prov,spec));
  const bad=structuredClone(t);bad.points[0][1]++;
  await assert.rejects(measure(bad,prov,{kind:'max',window:w}),/digest mismatch/);
  await assert.rejects(measure(t,{...prov,runId:3},{kind:'max',window:w}),/Stale/);
  for(const points of [[[0,1],[0,2]],[[1,1],[0,2]],[[0,1],[1,NaN]],[[0,1],[1,Infinity]]])await assert.rejects(trace(points,'V',prov));
});
test('transition, similarity screen, settling tail and narrow-pulse counterexample',async()=>{
  const ramp=await trace([[0,0],[1,1],[2,2],[3,3],[4,4],[5,5],[6,5],[7,5],[8,5],[9,5],[10,5]],'V',prov);
  near((await measure(ramp,prov,{kind:'riseTime',window:win(0,5,1),low:.5,high:4.5})).value,4,1e-12);
  const fall=await trace(ramp.points.map(([t,v])=>[t,5-v]),'V',prov);
  near((await measure(fall,prov,{kind:'fallTime',window:win(0,5,1),low:.5,high:4.5})).value,4,1e-12);
  await assert.rejects(measure(ramp,prov,{kind:'fallTime',window:win(0,5,1),low:.5,high:4.5}));
  near((await measure(ramp,prov,{kind:'overshoot',window:win(0,10,1),initial:0,target:5,band:.1})).value,0,1e-12);
  // 10s window is not long enough to meet explicit five maxGap dwell after 4.9s? 5.1s yes.
  near((await measure(ramp,prov,{kind:'settlingObserved',window:win(0,10,1),initial:0,target:5,band:.1})).value,4.9,1e-12);
  await assert.rejects(measure(ramp,prov,{kind:'settlingObserved',window:win(0,7,1),initial:0,target:5,band:.1}),/dwell/);
  const triangle=Array.from({length:21},(_,j)=>[j/4,[-1,0,1,0][j%4]]);
  const t=await trace(triangle,'V',prov),w=win(0,5,.25);
  near((await measure(t,prov,{kind:'frequency',threshold:0,window:w})).value,1,1e-12);
  near((await measure(t,prov,{kind:'ripplePeriodic',threshold:0,window:w})).value,2,1e-12);
  const drift=await trace(triangle.map(([x,y])=>[x,y*(1+.2*x)]),'V',prov);
  await assert.rejects(measure(drift,prov,{kind:'ripplePeriodic',threshold:0,window:w}),/not similar/);
  await assert.rejects(measure(t,prov,{kind:'ripplePeriodic',threshold:0,window:win(0,2,.25)}),/complete observed cycles/);
  const sparse=await trace([[0,0],[1,0]],'V',prov);
  assert.equal((await measure(sparse,prov,{kind:'max',window:win(0,1,1)})).value,0);
  // A hidden pulse could be 10 V between these endpoints. The only numerical
  // claim is sampled/interpolant max; mandatory target can never pass from this.
  assert.equal(mandatoryLimit({id:'hidden-peak',kind:'max',unit:'V',operator:'atMost',lower:null,upper:1}).verdict,'UNSUPPORTED');
});
test('decimation keeps every per-bucket min/max in chronological order; no measurement on display data',async()=>{
  const pts=Array.from({length:10001},(_,i)=>[i*1e-5,Math.sin(i)+((i===4321)?88:(i===7890)?-99:0)]);
  const t=await trace(pts,'A',prov),before=t.hash;
  for(const cap of [4,5,31,512,1000,10000]){
    const d=await displayDecimate(t,prov,cap);
    assert.ok(d.displayCount<=cap);assert.deepEqual(d.points[0],pts[0]);assert.deepEqual(d.points.at(-1),pts.at(-1));
    assert.ok(d.points.some(x=>x[0]===pts[4321][0]));assert.ok(d.points.some(x=>x[0]===pts[7890][0]));
    assert.ok(d.points.every((x,i)=>!i||x[0]>d.points[i-1][0]));
    await assert.rejects(measure(d,prov,{kind:'max',window:win(0,.1,1)}),/raw trace/);
    assert.equal(t.hash,before);assert.equal(t.points.length,pts.length);
  }
});
test('mandatory limit arithmetic respects inclusive boundaries without granting a qualified PASS',()=>{
  const target={id:'test',kind:'average',unit:'V',operator:'between',lower:2,upper:3};
  assert.equal(intervalRelation({low:2,high:3},target),'CONTAINED');
  assert.equal(intervalRelation({low:1,high:2},target),'OVERLAP');
  assert.equal(intervalRelation({low:1,high:1.9},target),'DISJOINT');
  assert.equal(intervalRelation({low:3,high:3},{operator:'atMost',lower:null,upper:3}),'CONTAINED');
  assert.equal(intervalRelation({low:3,high:4},{operator:'atLeast',lower:4,upper:null}),'OVERLAP');
  assert.throws(()=>intervalRelation({low:NaN,high:2},target));
  assert.equal(mandatoryLimit(target).verdict,'UNSUPPORTED');
  assert.throws(()=>mandatoryLimit({...target,bounds:{low:2.5,high:2.5}}));
  assert.throws(()=>{productionRegistry.test={};});
  assert.deepEqual(Object.keys(productionRegistry),[]);
});
const component=(ref,type,value,pins)=>({ref,type,value,pins});
const source=(v='5 V')=>component('Vsource','vdc',v,{P:'SUPPLY',N:'0'});
const resistor=(ref,value,one,two)=>component(ref,'resistor',value,{one,two});
const ground=()=>component('G','ground','0 V',{REF:'0'});
const divider=()=>({schema:1,title:'Metric divider',mode:'schematic-only',components:[source(),resistor('Rtop','1 kΩ','SUPPLY','OUT'),resistor('Rload','2 kΩ','OUT','0'),ground()]});
const rc=()=>({schema:1,title:'Metric RC',mode:'schematic-only',components:[source(),resistor('Rtop','1 kΩ','SUPPLY','OUT'),component('Cload','capacitor','1 µF',{one:'OUT',two:'0'}),ground()]});
async function solve(s,graph,id){
  const profile=s.scope.resolveStudioSimulation(graph);
  assert.ok(profile);
  const deck=profile.makeDeck(),deckHash=createHash('sha256').update(deck).digest('hex');
  const expected={revision:prov.revision,runId:id,profileId:profile.id,deckHash,engineHash:profile.engineHash,version:profile.version};
  await s.scope.onmessage({data:{graph,...expected}});
  const receipt=s.inbox.shift();assert.ok(!receipt.error,JSON.stringify(receipt));assert.ok(receipt.probe);
  return {graph,expected,receipt,profile,deck,probeDeck:profile.makeProbeDeck?.()??null};
}
function evidenceRun(name,r,output){
  if(!evidence)return;
  writeFileSync(join(evidence,name+'.cir'),r.deck);if(r.probeDeck)writeFileSync(join(evidence,name+'-expected-probe.cir'),r.probeDeck);
  save(name,{graph:r.graph,expected:r.expected,receipt:r.receipt,probeMapping:r.profile.probes,expectedProbeDeckHash:r.probeDeck?createHash('sha256').update(r.probeDeck).digest('hex'):null,output});
}
test('actual ngspice WASM divider signed power, with independently calculated energy and load fraction',async()=>{
  const r=await solve(await bootWorker(),divider(),1);
  const w=win(r.receipt.probe.time[0],r.receipt.probe.time.at(-1),.001);
  const output=await resistiveDelivery({...r,window:w,outputRef:'Rload'});
  const i=5/3000,input=5*i,load=i*i*2000,other=i*i*1000;
  near(output.inputW,input,1e-10);near(output.outputW,load,1e-10);near(output.otherResistorW,other,1e-10);near(output.fraction,2/3,1e-8);
  assert.ok(output.powers.find(p=>p.ref==='Vsource').absorbedAverageW<0);
  const p=output.powers.find(p=>p.ref==='Rload');
  assert.equal(ratingWarning(p,null).status,'RATING_UNKNOWN');
  const rating={ref:'Rload',kind:'maxAveragePower',unit:'W',value:.004,provenance:'Fixture user-specified limit; not manufacturer rating',conditions:'Nominal example condition'};
  assert.equal(ratingWarning(p,rating).status,'SAMPLED_OVER_LIMIT_WARNING');
  assert.equal(ratingWarning(p,{...rating,value:.01}).status,'NO_SAMPLED_OVER_LIMIT');
  assert.throws(()=>ratingWarning(p,{...rating,ref:'Rwrong'}));
  await assert.rejects(resistiveDelivery({...r,window:w,outputRef:'Vsource'}));
  const pair=await probeTrace({...r,ref:'Rload'});pair.expectedA.runId=99;
  await assert.rejects(signedPower(pair,w),/Mixed evidence/);
  const invalid={...r,receipt:{...r.receipt,deckHash:'0'.repeat(64)}};
  await assert.rejects(probeTrace({...invalid,ref:'Rload'}),/Stale/);
  evidenceRun('divider',r,{output,analytical:{i,input,load,other},ratingWarning:ratingWarning(p,rating)});
  console.log(JSON.stringify({case:'divider',points:r.receipt.probe.time.length,inputW:output.inputW,outputW:output.outputW,ratio:output.fraction,residualW:output.residualW}));
});
test('actual ngspice WASM RC and RL transient metrics vs closed-form references, separate probe path stays unqualified',async()=>{
  const s=await bootWorker();
  const R=await solve(s,rc(),2),p=await probeTrace({...R,ref:'Cload'}),w=win(.001,.004,.001);
  const expectedAvg=5*(1-(.001/(w.end-w.start))*(Math.exp(-w.start/.001)-Math.exp(-w.end/.001)));
  const expectedRms=5*Math.sqrt(1-2*.001/(w.end-w.start)*(Math.exp(-w.start/.001)-Math.exp(-w.end/.001))+.0005/(w.end-w.start)*(Math.exp(-2*w.start/.001)-Math.exp(-2*w.end/.001)));
  const avg=await measure(p.v,p.expectedV,{kind:'average',window:w}),rms=await measure(p.v,p.expectedV,{kind:'rms',window:w});
  near(avg.value,expectedAvg,.01);near(rms.value,expectedRms,.01);
  const rise=await measure(p.v,p.expectedV,{kind:'riseTime',window:win(p.v.points[0][0],Math.min(.006,p.v.points.at(-1)[0]),.001),low:.5,high:4.5});
  near(rise.value,.001*Math.log(9),.00001);
  await assert.rejects(resistiveDelivery({...R,outputRef:'Cload',window:w}),/pure resistive/);
  evidenceRun('rc',R,{avg,rms,rise,reference:{expectedAvg,expectedRms,expectedRise:.001*Math.log(9)}});
  const rl=await solve(s,structuredClone(s.scope.studioSeriesRL.graph),3);
  const tp=await probeTrace({...rl,ref:'RDAMP'}),tw=win(.00002,.00008,.000001);
  const tau=.00047/39,iss=6/39,d=tw.end-tw.start;
  const e1=Math.exp(-tw.start/tau),e2=Math.exp(-tw.end/tau);
  const averageSquared=iss**2*(1-2*tau/d*(e1-e2)+tau/(2*d)*(e1**2-e2**2));
  const power=await signedPower(tp,tw);
  near(power.absorbedAverageW,39*averageSquared,.001);
  assert.equal(power.probeDeckBinding,'NOT_AVAILABLE_IN_EXISTING_RECEIPT');
  const corrupt=structuredClone(rl.receipt);delete corrupt.probe;
  await assert.rejects(probeTrace({...rl,receipt:corrupt,ref:'RDAMP'}),/Missing/);
  evidenceRun('rl',rl,{power,reference:{analyticalW:39*averageSquared}});
  console.log(JSON.stringify({case:'rc/rl',rc:avg.value,expectedAvg,rms:rms.value,expectedRms,rise:rise.value,rl:power.absorbedAverageW,expectedRL:39*averageSquared,rcSamples:R.receipt.probe.time.length,rlSamples:rl.receipt.probe.time.length}));
});
test('actual sinusoidal resistor load: measured cycles and RMS are descriptive, signed product reconciles with ideal formula',async()=>{
 const g={schema:1,title:'Metric sine',mode:'schematic-only',components:[
  {...component('Vsource','vac','2 V peak',{P:'SUPPLY',N:'0'}),sineHz:1000},resistor('Rload','1 kΩ','SUPPLY','0'),ground()],transientStopUs:10000};
 const r=await solve(await bootWorker(),g,4);
 const p=await probeTrace({...r,ref:'Rload'}),w=win(.001,.009,.001);
 const results=[];
 for(const [kind,target,tol] of [['frequency',1000,1],['ripplePeriodic',4,.02],['rms',Math.SQRT2,.01],['average',0,.002]]){
   const spec={kind,window:w,...(['frequency','ripplePeriodic'].includes(kind)?{threshold:0}:{})};
   const value=await measure(p.v,p.expectedV,spec);near(value.value,target,tol);assert.equal(value.performanceVerdict,'NOT_TESTED');results.push(value);
 }
 const power=await signedPower(p,w);near(power.absorbedAverageW,.002,.00002);
 evidenceRun('sine',r,{results,power,refs:{frequencyHz:1000,peakToPeakV:4,rmsV:Math.SQRT2,averageV:0,averageW:.002}});
 console.log(JSON.stringify({case:'sine',results:results.map(x=>[x.kind,x.value]),absorbedAverageW:power.absorbedAverageW,samples:r.receipt.probe.time.length}));
});
test('simultaneously sloping synthetic voltage/current requires product integral, not endpoint trapezoid',async()=>{
 const expectedV={...prov,vector:'R1:V(P,N)'},expectedA={...prov,vector:'R1:I(in P, out N)'};
 const v=await trace([[0,0],[1,2]],'V',expectedV),a=await trace([[0,0],[1,3]],'A',expectedA);
 const pair={ref:'R1',type:'resistor',positive:'P',negative:'N',v,a,expectedV,expectedA,probeDeckBinding:'SAME_MAIN_DECK'};
 const pow=await signedPower(pair,win(0,1,1));near(pow.absorbedAverageW,2,1e-14);near(pow.deliveredAverageW,-2,1e-14);
 const changed=structuredClone(pair);changed.a=await trace([[0,0],[.5,1.5],[1,3]],'A',expectedA);
 await assert.rejects(signedPower(changed,win(0,1,1)),/Different observation grids/);
});
test('exact sample endpoints survive large cancellation at a clipping boundary',async()=>{
 const t=await trace([[0,1e90],[1,1],[2,-1e90]],'V',prov);
 assert.equal((await measure(t,prov,{kind:'max',window:win(1,2,1)})).value,1);
});
test('reversed resistor terminals retain negative voltage and current but positive absorbed power',async()=>{
 const g=divider();g.components.find(p=>p.ref==='Rload').pins={one:'0',two:'OUT'};
 const r=await solve(await bootWorker(),g,5),t=await probeTrace({...r,ref:'Rload'}),w=win(r.receipt.probe.time[0],r.receipt.probe.time.at(-1),.001);
 const v=(await measure(t.v,t.expectedV,{kind:'average',window:w})).value;
 const i=(await measure(t.a,t.expectedA,{kind:'average',window:w})).value;
 near(v,-10/3,1e-8);near(i,-5/3000,1e-10);
 const power=await signedPower(t,w);near(power.absorbedAverageW,(5/3000)**2*2000,1e-10);
 evidenceRun('divider-reversed',r,{v,i,power,reference:{v:-10/3,i:-5/3000,absorbedW:(5/3000)**2*2000}});
 console.log(JSON.stringify({case:'reversed resistor',v,i,powerW:power.absorbedAverageW,samples:r.receipt.probe.time.length}));
});
