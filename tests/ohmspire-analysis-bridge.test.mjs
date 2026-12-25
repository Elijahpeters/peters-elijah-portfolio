import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {Worker} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
const assets=new URL('../public/ohmspire/assets/engine/',import.meta.url);
const scope=vm.createContext({console,crypto,TextEncoder,TextDecoder,URL,performance,structuredClone,setTimeout,clearTimeout,AbortController});
for(const file of ['fixture-data.js','series-rl.js','fixture-policy.js','graph-admission.js','simulation-profile.js','compiler-symbols.js','browser-compiler.js','auto-layout.js','ac-profile.js','ac-derived.js','dc-profile.js','extra-profile.js','analysis-batch.js','repro-profile.js','analysis-bridge.js']){
 vm.runInContext(fs.readFileSync(new URL(file,assets),'utf8'),scope,{filename:file});
}
const bank=scope.reviewPolicy.symbols,ac=scope.ohmspireAC,copy=structuredClone;
const source=(value='0 V')=>({ref:'VLearn',type:'vdc',value,pins:{P:'IN',N:'0'}});
const resistor=(ref,value,a,b)=>({ref,type:'resistor',value,pins:{one:a,two:b}});
const cap=(value='100 nF')=>({ref:'CView',type:'capacitor',value,pins:{one:'OUT',two:'0'}});
const ground={ref:'GND',type:'ground',value:'0 V',pins:{REF:'0'}};
const graph=(parts)=>({schema:1,title:'Independent integration fixture',mode:'schematic-only',components:copy([...parts,ground])});
const rc=(c='100 nF')=>graph([source(),resistor('RView','1 kΩ','IN','OUT'),cap(c)]);
const divider=()=>graph([source('8 V'),resistor('RTop','3 kΩ','IN','OUT'),resistor('RBottom','2 kΩ','OUT','0')]);
function compile(g){
 const b=scope.ohmspireAutoLayout(g,scope.ohmspireCompilerSymbols,scope.ohmspireCompile,performance.now()+8000,1500,1)[0];
 assert.ok(b,'Actual Studio compiler produced graph and schematic');
 return {svg:b.svg,project:b.project};
}
async function row(g){const c=compile(g);return {...c,revision:await ac.digest(ac.stable({...c,model:null,deck:null}))};}
const configAC={mode:'ac',sweep:'lin',startHz:1500,stopHz:1700,points:3,sourceRef:'VLearn',magnitudeV:1,phaseDeg:0,inputNet:'IN',outputNet:'OUT'};
const configOP={mode:'op',temperatureC:27};
const configDC={mode:'dc',temperatureC:27,axes:[{kind:'voltage',ref:'VLearn',unit:'mV',start:-1000,stop:1000,step:1000},{kind:'resistance',ref:'RBottom',unit:'ohm',start:1000,stop:2000,step:1000}]};
function makeWorker(mode,mutate,started){
 const w=new Worker(new URL('./helpers/ohmspire-analysis-worker.mjs',import.meta.url),{workerData:{mode}});
 const a={postMessage:m=>{started?.(m);w.postMessage(m)},terminate:()=>void w.terminate()};
 w.on('message',data=>{if((data?.result||data?.bundle)&&mutate)mutate(data);a.onmessage?.({data})});
 w.on('error',err=>a.onerror?.(err));w.on('messageerror',err=>a.onmessageerror?.(err));return a;
}
async function harness(g,options={}){
 let current=await row(g),gateCount=0,workers=0;const events=[];
 // In Node, use the actual graph admission and exactly the full gate's revision
 // digest, with a test double for the independent browser DOM geometry gate.
 // The real Studio wiring supplies createSchematicIntegrityGate(...).verify.
 const gate={async verify(c){
  gateCount++;scope.createSchematicGraphAdmission(bank).admit(c.project);
  if(options.rejectGate?.())throw Error('Geometry gate refused (test double)');
  return {revision:await ac.digest(ac.stable({...c,model:null,deck:null}))};
 }};
 const bridge=scope.createStudioAnalysisBridge({gate,current:()=>current,bank,metricProvider:()=>import(new URL('observed-metrics.mjs',assets)),compile:async g=>compile(g),workerFactory:mode=>{workers++;return makeWorker(mode,options.mutate,options.started)},onState:e=>events.push(e),...options.bridge});
 return {bridge,events,get workers(){return workers},get gateCount(){return gateCount},get row(){return current},setRow:r=>current=r};
}
const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<=tol, a+' != '+b);
const sha=s=>createHash('sha256').update(s).digest('hex');
function record(name,e){if(process.env.BRIDGE_EVIDENCE_DIR){const dir=process.env.BRIDGE_EVIDENCE_DIR;fs.writeFileSync(dir+'/'+name+'.json',JSON.stringify(e,null,2));for(const [i,a] of e.artifacts.entries()){fs.writeFileSync(dir+'/'+name+'-'+(i+1)+'.cir',a.deck);fs.writeFileSync(dir+'/'+name+'-'+(i+1)+'.dat',a.raw);}}}
async function solve(h,settings,name){
 const p=await h.bridge.propose(settings);assert.equal(p.revision,h.row.revision);
 assert.equal(h.workers,0,'No execution before approval');
 await assert.rejects(h.bridge.simulate(),/Approve/);
 await assert.rejects(h.bridge.approve({digest:'0'.repeat(64),reviewId:p.reviewId}),/matching/);
 const a=await h.bridge.approve({digest:p.digest,reviewId:p.reviewId});assert.equal(a.digest,p.digest);
 const output=await h.bridge.simulate();assert.equal(output.revision,h.row.revision);assert.equal(output.performanceVerdict,'NOT_TESTED');assert.equal(output.status,'DESCRIPTIVE_ONLY');
 for(const v of output.artifacts){assert.equal(sha(v.deck),v.deckHash);assert.equal(sha(v.raw),v.rawHash);assert.deepEqual(v.id?v.request.approval[v.id].deckSha256:v.request.approval.deckHash,v.deckHash);}
 assert.equal(JSON.stringify(JSON.parse(await h.bridge.exportResult('json'))),JSON.stringify(output));
 if(output.artifacts.length===1&&settings.mode!=='tran'){assert.equal(await h.bridge.exportResult('cir'),output.artifacts[0].deck);assert.equal(await h.bridge.exportResult('dat'),output.artifacts[0].raw);}
 record(name,output);return output;
}
test('Actual AC worker: verified RC phasors, exact exports and edited circuit rejection',async()=>{
 const h=await harness(rc());const out=await solve(h,configAC,'ac');
 for(const r of out.result.data){const w=2*Math.PI*r.frequencyHz*1e-4;near(r.transferReal,1/(1+w*w));near(r.transferImag,-w/(1+w*w));}
 const derived=await h.bridge.describeAC({referenceGainDb:0});assert.equal(derived.derived.performanceVerdict,'NOT_TESTED');assert.equal(derived.derived.crossings.length,1);assert.equal(derived.runDigest,out.digest);
 const old=h.row;h.bridge.invalidate();h.setRow(await row(rc('220 nF')));await assert.rejects(h.bridge.exportResult(),/No current/);
 const p=await h.bridge.propose(configAC);await h.bridge.approve({digest:p.digest,reviewId:p.reviewId});const edited=await h.bridge.simulate();
 for(const r of edited.result.data){const w=2*Math.PI*r.frequencyHz*2.2e-4;near(r.transferReal,1/(1+w*w));near(r.transferImag,-w/(1+w*w));}
 assert.notEqual(edited.plan.digest,out.plan.digest);assert.notEqual(edited.runId,out.runId);record('ac-edited',edited);
 h.bridge.invalidate();h.setRow(old);await assert.rejects(h.bridge.exportResult(),/No current/);
});
test('Transient provenance: real main and secondary solver decks, signed analytical RL control',async()=>{
 const h=await harness(scope.studioSeriesRL.graph);const e=await solve(h,{mode:'tran'},'tran');
 assert.equal(e.artifacts.length,2);
 assert.equal(await h.bridge.exportResult('cir-main'),e.artifacts[0].deck);
 assert.equal(await h.bridge.exportResult('dat-probe'),e.artifacts[1].raw);
 const rows=scope.ohmspireRepro.decode(e.result.outputs.main.raw,e.plan.manifest.main);
 for(const [t,i] of rows)near(i,6/39*(1-Math.exp(-39*t/470e-6)),1e-5);
 assert.equal(e.result.receipt.outputs.main.samples,1011);
 const v=e.plan.manifest.signalMapping.list.find(x=>x.kind==='node'&&x.net==='SUPPLY');
 const window={start:rows[1][0],end:rows.at(-1)[0],maxGap:e.plan.manifest.probe.maxStep*2};
 const m=await h.bridge.measureObservation({path:'probe',vector:v.name},{kind:'average',window});
 near(m.measurement.value,6,1e-8);assert.equal(m.performanceVerdict,'NOT_TESTED');assert.equal(m.rawHash,e.artifacts[1].rawHash);
 await assert.rejects(h.bridge.measureObservation({path:'main',vector:v.name},{kind:'average',window}),/different sampling grid/);
 h.bridge.invalidate();await assert.rejects(h.bridge.measureObservation({path:'probe',vector:v.name},{kind:'average',window}),/No current/);

});
test('Mandatory separate probe omission cannot become an accepted transient result',async()=>{
 const h=await harness(scope.studioSeriesRL.graph,{mutate:d=>{d.bundle.outputs.probe=null}});
 const p=await h.bridge.propose({mode:'tran'});await h.bridge.approve({digest:p.digest,reviewId:p.reviewId});await assert.rejects(h.bridge.simulate());await assert.rejects(h.bridge.exportResult('json'),/No current/);
});
test('Genuine operating point: signed voltage, current and power, no transient endpoint',async()=>{
 const h=await harness(divider());const e=await solve(h,configOP,'op');assert.match(e.artifacts[0].deck,/\nop\n/);assert.doesNotMatch(e.artifacts[0].deck,/\ntran /);
 const r=e.result.data[0];near(r.nodeVoltagesV.OUT,3.2);near(r.devices.find(x=>x.ref==='VLearn').currentA,-.0016);near(r.devices.find(x=>x.ref==='RBottom').powerAbsorbedW,.00512);
});
test('Genuine nested DC sweep: every signed coordinate and resistance',async()=>{
 const h=await harness(divider());const e=await solve(h,configDC,'dc');assert.equal(e.result.data.length,6);
 for(const r of e.result.data){const [v,b]=r.coordinates;near(r.nodeVoltagesV.OUT,v.value/1000*b.value/(3000+b.value));near(r.devices.find(x=>x.ref==='RBottom').effectiveResistanceOhm,b.value);}
});
test('Seeded Monte Carlo: every variation compiled and admitted, actual AC results',async()=>{
 const h=await harness(rc());const settings={mode:'monte-carlo',analysis:configAC,spec:{kind:'monte-carlo',axes:[{ref:'RView',tolerancePpm:50000},{ref:'CView',tolerancePpm:100000}],runs:4,seed:1234,sampleIndex:1}};
 const e=await solve(h,settings,'mc');assert.equal(h.workers,4);assert.equal(e.result.plots.length,4);assert.ok(h.gateCount>=16);
 for(const p of e.result.plots){assert.equal(p.receipt.performanceVerdict,'NOT_TESTED');const [r,c]=p.values.map(v=>v.nanoSI/1e9);const sample=p.receipt.data[1];near(sample.magnitude,1/Math.hypot(1,2*Math.PI*sample.frequencyHz*r*c));}
 assert.equal(e.result.summary.histogram.buckets.reduce((a,b)=>a+b,0),4);await assert.rejects(h.bridge.exportResult('cir'),/Batch exports/);
});
test('Additional typed analyses execute native commands, not invented formulas',async t=>{
 const base={sourceRef:'VLearn',inputNet:'IN',outputNet:'OUT',temperatureC:27};
 for(const mode of ['tf','sens','temperature','noise','pz','four'])await t.test(mode,async()=>{
  let g=divider(),a={...base,mode};
  if(mode==='noise')a={...a,startHz:10,stopHz:1000,pointsPerDecade:5};
  if(mode==='pz')g=graph([source('8 V'),resistor('RTop','3 kΩ','IN','OUT'),resistor('RBottom','2 kΩ','OUT','0'),cap()]);
  if(mode==='four')g=graph([{...source('1 V peak'),type:'vac',sineHz:500},resistor('RTop','3 kΩ','IN','OUT'),resistor('RBottom','2 kΩ','OUT','0')]);
  const h=await harness(g);const e=await solve(h,a,mode);
  assert.match(e.artifacts[0].deck,new RegExp('\\n'+(mode==='temperature'?'op':mode==='four'?'fourier':mode)+'[ \\n]'));
  if(mode==='tf')near(e.result.data.gain,.4);if(mode==='pz')near(e.result.data.poles[0].realRadPerS,-1/(1200*100e-9),1e-5);
  if(mode==='temperature')near(e.result.data.outputV,3.2);if(mode==='four')near(e.result.data.harmonics[1].peakV,.4,1e-5);
 });
});
test('Reject out-of-domain, incomplete, bad mode and gate failure before worker',async()=>{
 const h=await harness(rc());for(const a of [{...configAC,outputNet:'UNDEFINED'},{...configAC,mode:'bogus'},{...configAC,points:0},{...configAC,phaseDeg:NaN},configOP])await assert.rejects(h.bridge.propose(a));
 assert.equal(h.workers,0);
 const denied=await harness(divider(),{rejectGate:()=>true});await assert.rejects(denied.bridge.propose(configOP),/Geometry gate refused/);assert.equal(denied.workers,0);
});
test('Mutated raw table, modified receipt, unreadable run identity, unknown warning rejected',async t=>{
 for(const [name,mutate] of [['raw',d=>{d.diagnostic.rawDat=d.diagnostic.rawDat.replace(/\n[^\n]+\n/,'\n');}],['receipt',d=>{d.result.data[0].gainDb+=10;}],['identity',d=>{d.result.runId+=1;}],['warning',d=>{d.diagnostic.log.push('Warning: injected');}]]){
  await t.test(name,async()=>{const h=await harness(rc(),{mutate});const p=await h.bridge.propose(configAC);await h.bridge.approve({digest:p.digest,reviewId:p.reviewId});await assert.rejects(h.bridge.simulate());await assert.rejects(h.bridge.exportResult(),/No current/);});
 }
});
test('Cancellation after actual Worker starts, stale approval, and old output cannot return',async()=>{
 let mark;const started=new Promise(resolve=>mark=resolve);
 const h=await harness(rc(),{started:()=>mark()});let p=await h.bridge.propose(configAC);await h.bridge.approve({digest:p.digest,reviewId:p.reviewId});
 const task=h.bridge.simulate();const reject=assert.rejects(task,/cancel|stale/i);await started;h.bridge.invalidate('Circuit edited');await reject;
 await assert.rejects(h.bridge.exportResult(),/No current/);
 const old=h.row;h.setRow(await row(rc('220 nF')));h.setRow(old);await assert.rejects(h.bridge.approve({digest:p.digest,reviewId:p.reviewId}),/matching/);
});
test('Identical restored graph and settings cannot reuse a stale displayed approval ticket',async()=>{
 const h=await harness(divider());
 const old=await h.bridge.propose(configOP);
 h.bridge.invalidate();const fresh=await h.bridge.propose(configOP);
 assert.equal(old.digest,fresh.digest);assert.notEqual(old.reviewId,fresh.reviewId);
 await assert.rejects(h.bridge.approve({digest:old.digest,reviewId:old.reviewId}),/matching/);
 await h.bridge.approve({digest:fresh.digest,reviewId:fresh.reviewId});const x=await h.bridge.simulate();assert.equal(x.plan.reviewId,fresh.reviewId);
});
test('Production hookup is restricted to real Studio gate and no fixture source',()=>{
 const source=fs.readFileSync(new URL('studio-generation.js',assets),'utf8');
 assert.match(source,/createStudioAnalysisBridge\?\.\(/);assert.match(source,/gate:\{verify:c=>\(gate\?\?=globalThis.createSchematicIntegrityGate/);
 assert.match(source,/ohmspireAnalysis/);assert.match(source,/async function applyOnce[^\n]+\n    advanced\?\.invalidate/);
 assert.doesNotMatch(fs.readFileSync(new URL('analysis-bridge.js',assets),'utf8'),/ohmspireFixtures|Math\.random|fetch\(/);
});
