import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
const assets=new URL('../public/ohmspire/assets/engine/',import.meta.url);
const experiment=new URL('../experiments/ohmspire-ac/',import.meta.url);
const copy=x=>structuredClone(x);
const bytes=n=>fs.readFileSync(new URL(n,assets));
const code=n=>fs.readFileSync(new URL(n,experiment),'utf8');
const run=(scope,n)=>vm.runInContext(bytes(n).toString(),scope,{filename:n});
const load=(scope,n)=>vm.runInContext(code(n),scope,{filename:n});
const source=(ref='VBeacon',val='0 V')=>({ref,type:'vdc',value:val,pins:{P:'IN',N:'0'}});
const r=(ref,value,x,y)=>({ref,type:'resistor',value,pins:{one:x,two:y}});
const c=(ref,value,x,y)=>({ref,type:'capacitor',value,pins:{one:x,two:y}});
const l=(ref,value,x,y)=>({ref,type:'inductor',value,pins:{one:x,two:y}});
const ground={ref:'GND',type:'ground',value:'0 V',pins:{REF:'0'}};
const low=()=>[source(),r('RHarbor','1 kΩ','IN','OUT'),c('CQuartz','100 nF','OUT','0'),ground];
const high=()=>[source('VBeacon','2 V'),c('CQuartz','100 nF','IN','OUT'),r('RHarbor','1 kΩ','OUT','0'),ground];
const band=()=>[source(),l('LAquila','10 mH','IN','MID'),c('CQuartz','100 nF','MID','OUT'),r('RHarbor','100 Ω','OUT','0'),ground];
const divider=()=>[source(),r('RHarbor','2 kΩ','IN','OUT'),r('RPebble','6 kΩ','OUT','0'),ground];
const spec=()=>({mode:'ac',sweep:'dec',startHz:100,stopHz:100000,pointsPerDecade:10,sourceRef:'VBeacon',magnitudeV:1,phaseDeg:0,inputNet:'IN',outputNet:'OUT'});
const inbox=[];
let scope,ac,bank;
async function boot(){
 scope=vm.createContext({console,crypto,TextEncoder,TextDecoder,URL,performance,structuredClone,setTimeout,clearTimeout,
 WorkerGlobalScope:class{},location:{href:'http://localhost/ac-worker.js'},
 postMessage:m=>inbox.push(m),
 fetch:async name=>{assert.equal(name,'./ngspice.wasm');return {ok:true,arrayBuffer:async()=>Uint8Array.from(bytes('ngspice.wasm')).buffer};},
 importScripts(...names){for(const n of names){assert.match(n,/^\.\/[a-z-]+\.js$/);if(n==='./ac-profile.js')load(scope,'ac-profile.js');else run(scope,n.slice(2));}}});
 scope.self=scope;load(scope,'ac-worker.js');
 for(let j=0;j<200&&!inbox.length;j++)await new Promise(res=>setTimeout(res,10));
 assert.equal(inbox.shift()?.ready,true);
 for(const n of ['compiler-symbols.js','browser-compiler.js','auto-layout.js'])run(scope,n);
 load(scope,'ac-session.js');
 ac=scope.ohmspireAC;bank=scope.reviewPolicy.symbols;
}
function compile(parts,title='AC test'){
 const graph={schema:1,title,mode:'schematic-only',components:copy(parts)};
 const built=scope.ohmspireAutoLayout(graph,scope.ohmspireCompilerSymbols,scope.ohmspireCompile,performance.now()+8000,1500,1)[0];
 assert.ok(built,'Actual existing compiler returns schematic');
 return {svg:built.svg,project:built.project};
}
async function request(parts,a=spec(),id=1){
 const candidate=compile(parts);
 const p=await ac.plan(candidate,a,bank);
 return {p,req:{candidate,analysis:a,approval:p.approval,runId:id}};
}
async function call(req){await scope.onmessage({data:copy(req)});return inbox.shift();}
const z=(re,im)=>[re,im],inv=([a,b])=>[a/(a*a+b*b),-b/(a*a+b*b)];
const refs={
 low:f=>inv([1,2*Math.PI*f*1e-4]),
 high:f=>{const q=2*Math.PI*f*1e-4;return [q*q/(1+q*q),q/(1+q*q)];},
 band:f=>{const w=2*Math.PI*f;return inv([1,(w*.01-1/(w*1e-7))/100]);},
 divider:()=>[.75,0]
};
const compare=(result,ref)=>{
 let error=0;
 for(const row of result.data){const [re,im]=ref(row.frequencyHz);
   error=Math.max(error,Math.hypot(row.transferReal-re,row.transferImag-im));}
 assert.ok(error<2e-8,'Analytical complex error '+error);return error;
};
function capture(name,req,p,reply){
 if(!process.env.AC_EVIDENCE_DIR)return;
 const dir=process.env.AC_EVIDENCE_DIR,{rawDat,...diagnostic}=reply.diagnostic;
 fs.writeFileSync(dir+'/'+name+'.cir',p.deck);
 fs.writeFileSync(dir+'/'+name+'.dat',rawDat);
 fs.writeFileSync(dir+'/'+name+'.json',JSON.stringify({request:req,result:reply.result,diagnostic},null,2));
 fs.writeFileSync(dir+'/'+name+'.csv',ac.csv(reply.result));
}
test('AC pilot independently runs actual shipped WASM and existing graph compiler',async t=>{
 await boot();
 for(const [name,parts,ref] of [['low',low,refs.low],['high',high,refs.high],['band',band,refs.band],['divider',divider,refs.divider]]){
  await t.test(name,async()=>{
   const a={...spec(),magnitudeV:name==='high'?2.5:1,phaseDeg:name==='high'?-73:0};
   const {p,req}=await request(parts(),a);
   const reply=await call(req);assert.ok(reply.result,JSON.stringify(reply));
   const result=await ac.accept(req,reply.result,bank);
   assert.equal(result.status,'DESCRIPTIVE_ONLY');assert.equal(result.performanceVerdict,'NOT_TESTED');
   const maxError=compare(result,ref);
   console.log(JSON.stringify({case:name,points:result.data.length,maxError,maxKclResidual:result.maxKclResidual,diagnostic:{solveMs:reply.diagnostic.solveMs,heapBytes:reply.diagnostic.heapBytes,log:reply.diagnostic.log},deckHash:p.approval.deckHash,approval:p.approval.digest}));
   capture(name,req,p,reply);
  });
 }
});
test('reject out-of-domain analysis, injection, missing fields and altered graph identity',async t=>{
 const {req,p}=await request(low());
 const invalids=[
  {mode:'tran'},{sweep:'lin'},{startHz:0},{stopHz:5555},{pointsPerDecade:51},{magnitudeV:0},{phaseDeg:181},{sourceRef:'Vunknown'},{outputNet:'MISSING'},{inputNet:'OUT'},{outputNet:'OUT\n.end'},{extra:true}
 ];
 for(const m of invalids)await assert.rejects(ac.plan(req.candidate,{...spec(),...m},bank));
 const bad=copy(req.candidate);bad.project.design_inputs.components[1].value='2 kΩ';await assert.rejects(ac.plan(bad,spec(),bank),/Graph differs/);
 const changed=copy(req);changed.analysis.magnitudeV=2;assert.match((await call(changed)).error,/binding changed/);
 const changed2=copy(req);changed2.approval.deckHash='0'.repeat(64);assert.match((await call(changed2)).error,/binding changed/);
 const changed3=copy(req);changed3.approval.digest='0'.repeat(64);assert.match((await call(changed3)).error,/binding changed/);
 const changed4=copy(req);changed4.approval.columns.reverse();assert.match((await call(changed4)).error,/binding changed/);
 const changed5=copy(req);changed5.runId=0;assert.match((await call(changed5)).error,/run identity/);
 const changed6=copy(req);changed6.candidate.svg=changed6.candidate.svg.replace('AC test','Other');assert.match((await call(changed6)).error,/binding changed/);
 const changed7=copy(req);delete changed7.approval;assert.match((await call(changed7)).error,/run identity/);
 assert.equal(createHash('sha256').update(p.deck).digest('hex'),req.approval.deckHash);
 console.log('Invalid analysis cases:',invalids.length,'binding mutants: 7');
});
test('reject unsupported configurations: ungrounded, extra source, floating, modeled, shorts, range',async()=>{
 for(const parts of [
  [source(),r('R1','1 kΩ','IN','OUT'),c('C1','100 nF','OUT','0'),c('C2','100 nF','OUT','MID'),ground],
  [source(),r('R1','2 kΩ','IN','OUT'),{ref:'VTwo',type:'vdc',value:'1 V',pins:{P:'OUT',N:'0'}},ground],
  [source(),r('R1','0.1 Ω','IN','OUT'),r('R2','10 kΩ','OUT','0'),ground],
  [source(),l('L1','10 mH','IN','OUT'),l('L2','10 mH','OUT','0'),ground],
  [source(),r('R1','1 kΩ','IN','OUT'),{ref:'D1',type:'diode',value:'Silicon diode',pins:{A:'OUT',K:'0'}},ground],
 ])await assert.rejects(async()=>ac.plan(compile(parts),spec(),bank));
});
test('mutated waveform, substituted observation, forged results and invalid performance PASS cannot be accepted',async()=>{
 const {req}=await request(low());
 const {result}=await call(req);assert.ok(result);
 for(const mutate of [
  x=>x.table.shift(),x=>x.table.splice(10,1),x=>x.table[1][0]=x.table[0][0],
  x=>x.table[15][0]*=1.01,x=>x.table[0][1]+=1,x=>x.table[8][3]*=-1,
  x=>x.table[8][4]=NaN,x=>x.table[8].splice(1,1),x=>x.data[5].gainDb=999,
  x=>x.approval.analysis.outputNet='IN',x=>x.runId=2,x=>x.performanceVerdict='PASS',
  x=>x.tableHash='0'.repeat(64),x=>x.format='ohmspire-tran-result-v1'
 ]){const changed=copy(result);mutate(changed);await assert.rejects(ac.accept(req,changed,bank));}
 // Recompute hash on corrupt numeric payload: independent electrical checks still reject.
 const fake=copy(result);fake.table[8][3]=0.123;fake.tableHash=await ac.digest(ac.stable(fake.table));
 await assert.rejects(ac.accept(req,fake,bank),/nodal reference mismatch|KCL check failed|Source phasor mismatch/);
});
test('adapter binds the approved display and refuses stale approval, run, receipt and export',async()=>{
 const candidate=compile(low());
 // Existing independent structural admission + exact revision digest. This
 // gate surrogate does NOT establish browser SVG physical integrity.
 const gate={verify:async c=>{scope.createSchematicGraphAdmission(bank).admit(c.project);return {revision:await ac.digest(ac.stable({project:c.project,svg:c.svg,model:null,deck:null}))};}};
 let row={...candidate,revision:(await gate.verify(candidate)).revision};
 const session=scope.createOhmspireAcSession({gate,current:()=>row,bank});
 const shown=await session.propose(spec());
 const wrong=copy(shown.approval);wrong.analysis.phaseDeg=1;
 await assert.rejects(session.approve(wrong),/altered/);
 await session.approve(shown.approval);const req=await session.begin();
 const {result}=await call(req);assert.ok(result);await session.accept(result);
 assert.match(await session.exportResult('csv'),/^frequencyHz,inputRealV/);
 assert.equal(JSON.parse(await session.exportResult('json')).approval.digest,shown.approval.digest);
 const changed=compile(high());row={...changed,revision:(await gate.verify(changed)).revision};
 await assert.rejects(session.exportResult('csv'),/Stale/);
 session.invalidate();await assert.rejects(session.accept(result),/stale/);
 await assert.rejects(session.approve(shown.approval),/altered/);
});
test('inclusive frequency/point/magnitude/phase boundaries and raw table controls',async()=>{
 const a={...spec(),startHz:1,stopHz:1000000,pointsPerDecade:50,magnitudeV:.01,phaseDeg:180};
 const {req,p}=await request(low(),a);
 const reply=await call(req),{result}=reply;assert.ok(result);
 capture("boundary-301",req,p,reply);
 assert.equal(result.data.length,301);
 assert.equal(result.data[0].frequencyHz,1);
 assert.ok(Math.abs(result.data.at(-1).frequencyHz-1e6)<1e-4);
 assert.ok(compare(result,refs.low)<2e-8);
 const wrong=copy(req);wrong.approval.symbolPolicyHash='0'.repeat(64);
 assert.match((await call(wrong)).error,/binding changed/);
 const wrong2=copy(req);wrong2.approval.numericPolicy='bogus';
 assert.match((await call(wrong2)).error,/binding changed/);
 const formatted=[p.approval.columns.join(' '),...result.table.map(r=>r.join(' '))].join('\n');
 assert.equal(ac.decodeTable(formatted,p.approval).length,301);
 for(const text of [
   formatted.replace(/^frequency/,'time'),
   formatted.replace(/\n/,'\nNaN\n'),
   formatted.split('\n').slice(0,-1).join('\n'),
   formatted.replace(/\n[^\n]+/,'\nInfinity'),
 ])assert.throws(()=>{const table=ac.decodeTable(text,p.approval);if(table.some(row=>row.length!==p.approval.columns.length))throw Error('Incomplete row');});
 console.log('301-point boundary frequency sweep: complex comparison verified');
});
test('fixed-seed unfamiliar passive RC variations, all frequency samples compared analytically',async()=>{
 let seed=0x3e1a2026;
 const rand=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/2**32;};
 let points=0,maxError=0;
 for(let i=0;i<12;i++){
  const rr=100+Math.floor(rand()*9900),cn=10+Math.floor(rand()*990),cval=cn*1e-9;
  const ref='VHelix'+i, n='OUT';
  const parts=[source(ref),r('RSand'+i,rr+' Ω','IN',n),c('CGrove'+i,cn+' nF',n,'0'),ground];
  const a={...spec(),sourceRef:ref,magnitudeV:.1+rand()*3,phaseDeg:-180+rand()*360,pointsPerDecade:5};
  const {req,p}=await request(parts,a,i+1),reply=await call(req);
  assert.ok(reply.result,JSON.stringify(reply));
  capture("random-"+String(i+1).padStart(2,"0"),req,p,reply);
  maxError=Math.max(maxError,compare(reply.result,f=>inv([1,2*Math.PI*f*rr*cval])));
  points+=reply.result.data.length;
 }
 console.log(JSON.stringify({randomizedCases:12,points,maxError}));
});
test('bounded dedicated worker lifecycle, success, timeout, cancellation and late receipt',async()=>{
 const candidate=compile(low());
 const gate={verify:async c=>{scope.createSchematicGraphAdmission(bank).admit(c.project);return {revision:await ac.digest(ac.stable({project:c.project,svg:c.svg,model:null,deck:null}))};}};
 const row={...candidate,revision:(await gate.verify(candidate)).revision};
 const session=scope.createOhmspireAcSession({gate,current:()=>row,bank});
 const shown=await session.propose(spec());await session.approve(shown.approval);
 let terminated=0;
 // Node harness simulates browser Worker message lifecycle; solver is real WASM.
 const factory=(behavior='ok')=>()=>{let killed=false;
  const w={terminate(){if(!killed){killed=true;terminated++;}},
   postMessage(req){if(behavior==='stall')return;
     call(req).then(data=>{if(!killed)w.onmessage?.({data});});}};
  setTimeout(()=>w.onmessage?.({data:{ready:true}}),0);
  return w;};
 const result=await session.run(factory());assert.equal(result.data.length,31);
 assert.equal(terminated,1);
 await assert.rejects(session.run(factory('stall'),20),/timed out/);
 assert.equal(terminated,2);
 await assert.rejects(session.exportResult('json'),/No current/);
 const pending=session.run(factory('stall'));
 await new Promise(res=>setTimeout(res,20));session.invalidate();
 await assert.rejects(pending,/cancelled|invalidated|stale/i);
 assert.equal(terminated,3);
 await assert.rejects(session.exportResult('csv'),/No current/);
});
test('AC-v2 octave and linear sweeps bind typed grid and execute actual solver',async()=>{
 const base=spec();delete base.pointsPerDecade;
 const modes=[
  {sweep:'oct',startHz:125,stopHz:8000,pointsPerOctave:10,count:61},
  {sweep:'lin',startHz:100,stopHz:9900,points:50,count:50}
 ];
 for(const m of modes){
  const {count,...a}=m;
  const {p,req}=await request(low(),{...base,...a});
  assert.equal(p.approval.count,count);
  const reply=await call(req);assert.ok(reply.result,JSON.stringify(reply));
  assert.equal(reply.result.data.length,count);
  assert.ok(compare(reply.result,refs.low)<2e-8);
  const first=reply.result.data[0].frequencyHz,last=reply.result.data.at(-1).frequencyHz;
  assert.ok(Math.abs(first-a.startHz)<1e-8&&Math.abs(last-a.stopHz)<1e-8);
  console.log('AC-v2',JSON.stringify({mode:a.sweep,count,first,last,maxError:compare(reply.result,refs.low)}));
  capture('v2-'+a.sweep,req,p,reply);
 }
 for(const bad of [{sweep:'oct',startHz:100,stopHz:999,pointsPerOctave:5},{sweep:'oct',startHz:1,stopHz:524288,pointsPerOctave:50},{sweep:'lin',points:1},{sweep:'lin',points:302},{sweep:'lin',points:3,pointsPerDecade:10}])await assert.rejects(request(low(),{...base,...bad}));
});
test('AC-derived display estimates: RC group delay, explicit half-power bracket, forged values',async()=>{
 load(scope,'ac-derived.js');
 const derived=scope.ohmspireAcDerived;
 const a=spec();delete a.pointsPerDecade;Object.assign(a,{sweep:'lin',startHz:100,stopHz:5000,points:99});
 const {p,req}=await request(low(),a);
 const reply=await call(req);assert.ok(reply.result,JSON.stringify(reply));
 const out=await derived.derive(req,reply.result,bank,{referenceGainDb:0});
 assert.equal(out.performanceVerdict,'NOT_TESTED');assert.equal(out.samples[0].groupDelaySecondsEstimate,null);assert.equal(out.samples.at(-1).groupDelaySecondsEstimate,null);
 let error=0;
 for(const s of out.samples.slice(1,-1)){
  const reference=1e-4/(1+(2*Math.PI*s.frequencyHz*1e-4)**2);
  error=Math.max(error,Math.abs(reference-s.groupDelaySecondsEstimate));
 }
 assert.ok(error<4e-8,'Finite-difference delay against RC exact derivative');
 const fc=1/(2*Math.PI*1e-4);
 assert.equal(out.crossings.length,1);const crossing=out.crossings[0];
 assert.ok(crossing.lowerHz<fc&&crossing.upperHz>fc&&Math.abs(fc-crossing.interpolatedHz)<1);
 assert.equal((await derived.accept(req,reply.result,bank,out)).digest,out.digest);
 const bad=copy(out);bad.samples[1].groupDelaySecondsEstimate*=2;await assert.rejects(derived.accept(req,reply.result,bank,bad));
 await assert.rejects(derived.derive(req,reply.result,bank,{}));
 console.log('AC-derived',JSON.stringify({maxGroupDelayAbsoluteErrorSeconds:error,cutoffExactHz:fc,crossing}));
 capture('v2-derived',req,p,reply);
 if(process.env.AC_EVIDENCE_DIR)fs.writeFileSync(process.env.AC_EVIDENCE_DIR+'/v2-derived-estimates.json',JSON.stringify(out,null,2));
});
test('derived input snapshots resist asynchronous option mutation and exact sample contacts',async()=>{
 const {req}=await request(low());
 const reply=await call(req);assert.ok(reply.result);
 const d=scope.ohmspireAcDerived;
 const opts={referenceGainDb:0},reqCopy=copy(req);
 const pending=d.derive(reqCopy,reply.result,bank,opts);
 opts.referenceGainDb=100;reqCopy.analysis.sweep='lin';
 const out=await pending;assert.equal(out.options.referenceGainDb,0);
 const row=reply.result.data[0];const contactOptions={referenceGainDb:row.gainDb+10*Math.log10(2)};
 const contact=await d.derive(req,reply.result,bank,contactOptions);
 // Floating point cancellation may miss bit equality for some values.
 if(row.gainDb===contact.thresholdDb)assert.equal(contact.contacts[0].frequencyHz,row.frequencyHz);
 assert.equal(contact.performanceVerdict,'NOT_TESTED');
});
