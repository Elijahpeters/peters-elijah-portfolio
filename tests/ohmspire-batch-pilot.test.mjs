import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
const assets=new URL('../public/ohmspire/assets/engine/',import.meta.url);
const experiment=new URL('../experiments/ohmspire-ac/',import.meta.url);
const batchCode=fs.readFileSync(new URL('../experiments/ohmspire-batch/batch.js',import.meta.url),'utf8');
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
 scope=vm.createContext({console,crypto,TextEncoder,TextDecoder,URL,performance,structuredClone,setTimeout,clearTimeout,AbortController,
 WorkerGlobalScope:class{},location:{href:'http://localhost/ac-worker.js'},
 postMessage:m=>inbox.push(m),
 fetch:async name=>{assert.equal(name,'./ngspice.wasm');return {ok:true,arrayBuffer:async()=>Uint8Array.from(bytes('ngspice.wasm')).buffer};},
 importScripts(...names){for(const n of names){assert.match(n,/^\.\/[a-z-]+\.js$/);if(n==='./ac-profile.js')load(scope,'ac-profile.js');else run(scope,n.slice(2));}}});
 scope.self=scope;load(scope,'ac-worker.js');
 for(let j=0;j<200&&!inbox.length;j++)await new Promise(res=>setTimeout(res,10));
 assert.equal(inbox.shift()?.ready,true);
 for(const n of ['compiler-symbols.js','browser-compiler.js','auto-layout.js'])run(scope,n);
 load(scope,'ac-session.js');
 ac=scope.ohmspireAC;bank=scope.reviewPolicy.symbols;vm.runInContext(batchCode,scope,{filename:'batch.js'});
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
let batch;
const compiler=graph=>{const row=scope.ohmspireAutoLayout(graph,scope.ohmspireCompilerSymbols,scope.ohmspireCompile,performance.now()+8000,1500,1)[0];assert.ok(row);return {svg:row.svg,project:row.project};};
// This harness uses graph admission and an independently computed revision
// surrogate; actual DOM integrity gate must be wired and browser-tested.
const gate=async c=>{
 scope.createSchematicGraphAdmission(bank).admit(c.project);
 return {revision:await ac.digest(ac.stable({project:c.project,svg:c.svg,model:null,deck:null}))};
};
const bn=()=>({kind:'sweep',axes:[{ref:'RHarbor',values:[500e9,1000e9,2000e9]},{ref:'CQuartz',values:[50,200]}],runs:null,seed:null,sampleIndex:10});
const runs=[];let execution=0;
async function prepared(spec=bn()){
 const base=compile(low());return batch.plan(base,specAC(),spec,bank,compiler);
}
const specAC=()=>spec();
async function execute(p,opts={}){
 return batch.execute(p,{bank,gate,executionId:++execution,approvedDigest:p.manifest.digest,currentRevision:()=>p.manifest.base.revision,
 run:async req=>{const reply=await call(req);assert.ok(reply.result,JSON.stringify(reply));runs.push({req,reply});return reply.result;},...opts});
}
function independent(p,result){
 assert.equal(result.performanceVerdict,'NOT_TESTED');
 let max=0;
 for(const plot of result.plots){
  const c=p.children[plot.id-1];
  const g=c.candidate.project.design_inputs;
  const R=Number(g.components.find(x=>x.ref==='RHarbor').value.split(' ')[0]),C=Number(g.components.find(x=>x.ref==='CQuartz').value.split(' ')[0]);
  for(const row of plot.receipt.data){
   const v=2*Math.PI*row.frequencyHz*R*C;
   const reference=[1/(1+v*v),-v/(1+v*v)];
   max=Math.max(max,Math.hypot(row.transferReal-reference[0],row.transferImag-reference[1]));
  }
 }
 assert.ok(max<1e-8,'Independent RC transfer reference');return max;
}
function record(name,p,result){
 if(!process.env.BATCH_EVIDENCE_DIR)return;
 const d=process.env.BATCH_EVIDENCE_DIR;
 fs.writeFileSync(d+'/'+name+'.json',JSON.stringify({plan:p,result},null,2));
 for(const [i,run] of runs.entries()){
  fs.writeFileSync(d+'/'+name+'-'+(i+1)+'.cir',p.children[i].deck);
  fs.writeFileSync(d+'/'+name+'-'+(i+1)+'.dat',run.reply.diagnostic.rawDat);
 }
}
test('nested parameter sweep, each child a genuine separate AC solver run',async()=>{
 await boot();batch=scope.ohmspireBatch;
 const p=await prepared();const seen=[];
 const out=await execute(p,{onProgress:(n,total)=>seen.push([n,total])});
 assert.equal(out.plots.length,6);assert.equal(p.manifest.totalRows,186);
 assert.equal(new Set(p.children.map(c=>c.approval.deckHash)).size,6);
 assert.deepEqual(seen,Array.from({length:6},(_,i)=>[i+1,6]));
 console.log('nested',JSON.stringify({plots:6,rows:186,maxError:independent(p,out)}));
 assert.equal((await batch.accept(p,out,bank,out.executionId)).digest,out.digest);record('nested',p,out);runs.length=0;
});
test('seeded Monte Carlo and corners: independent sampling and electrical controls',async()=>{
 const axes=[{ref:'RHarbor',tolerancePpm:100000},{ref:'CQuartz',tolerancePpm:200000}];
 const mc={kind:'monte-carlo',axes,runs:8,seed:1618033,sampleIndex:20};
 const p=await prepared(mc),again=await prepared(mc),changed=await prepared({...mc,seed:17});
 assert.deepEqual(p.children.map(c=>c.values),again.children.map(c=>c.values));
 assert.notDeepEqual(p.children.map(c=>c.values),changed.children.map(c=>c.values));
 for(const child of p.children){assert.ok(child.values[0].nanoSI>=900e9&&child.values[0].nanoSI<=1100e9);assert.ok(child.values[1].nanoSI>=80&&child.values[1].nanoSI<=120);}
 const out=await execute(p);
 assert.equal(out.summary.histogram.buckets.reduce((a,b)=>a+b,0),8);
 console.log('monte-carlo',JSON.stringify({plots:8,rows:248,maxError:independent(p,out),seed:mc.seed,summary:out.summary.histogram}));record('mc',p,out);runs.length=0;
 const corner=await prepared({kind:'corners',axes,runs:null,seed:null,sampleIndex:10});
 assert.equal(corner.children.length,4);
 assert.equal(new Set(corner.children.map(c=>JSON.stringify(c.values))).size,4);
 const co=await execute(corner);console.log('corners',JSON.stringify({plots:4,rows:124,maxError:independent(corner,co)}));record('corners',corner,co);runs.length=0;
});
test('reject invalid grid, tolerance, seed, target, duplicate axis, and budget',async()=>{
 for(const change of [{kind:'x'},{axes:[]},{axes:[{ref:'VBeacon',values:[1,2]}]},{axes:[{ref:'RHarbor',values:[1,1]}]},{axes:[{ref:'RHarbor',values:[3,1]}]},{axes:[{ref:'RHarbor',values:[1,2]},{ref:'RHarbor',values:[3,4]}]},{sampleIndex:31},{seed:1},{runs:3},{axes:[{ref:'RHarbor',values:Array.from({length:5},(_,i)=>(i+1)*500e9)},{ref:'CQuartz',values:[10,20,30,40,50]}]}])await assert.rejects(prepared({...bn(),...change}));
 for(const change of [{seed:0},{runs:25},{axes:[{ref:'CQuartz',tolerancePpm:1}]},{axes:[{ref:'RHarbor',tolerancePpm:200001}]}])await assert.rejects(prepared({kind:'monte-carlo',axes:[{ref:'RHarbor',tolerancePpm:100000}],seed:123,runs:2,sampleIndex:10,...change}));
});
test('refuse compiler or manifest substitution, incomplete results and stale/cancelled batch',async()=>{
 const p=await prepared();
 for(const mutate of [
  x=>x.children.pop(),x=>x.children[0].deck+='\n* mutated',x=>x.children[0].values[0].nanoSI++,
  x=>x.children[0].candidate.project.design_inputs.components[1].pins.one='OUT',
  x=>x.manifest.runCount--,x=>x.manifest.spec.axes[0].values[0]++,x=>x.manifest.children.reverse(),
  x=>x.manifest.base.revision='0'.repeat(64),x=>x.children.reverse(),x=>x.manifest.digest='a'.repeat(64)
 ]){const moved=copy(p);mutate(moved);await assert.rejects(batch.verifyPlan(moved,bank));}
 await assert.rejects(batch.plan(p.base,specAC(),bn(),bank,g=>{g.components[0].value='2 V';return compiler(g);}),/unapproved graph field/);
 await assert.rejects(execute(p,{approvedDigest:'0'.repeat(64)}),/approval missing/);
 await assert.rejects(execute(p,{currentRevision:()=>''}),/stale/);
 await assert.rejects(execute(p,{gate:async()=>({revision:'bad'})}),/integrity/);
 const cancel=new AbortController();cancel.abort();await assert.rejects(execute(p,{signal:cancel.signal}),/cancelled/);
 const one=await call(batch.request(p.children[0],1));
 await assert.rejects(batch.result(p,[one.result],bank,1),/Missing child plot/);
 let issued=0;const mid=new AbortController();
 await assert.rejects(execute(p,{signal:mid.signal,run:async req=>{issued++;const rep=await call(req);mid.abort();return rep.result;}}),/cancelled/);assert.equal(issued,1);
 const out=await execute(p);await assert.rejects(batch.accept(p,out,bank,out.executionId+1));
 await assert.rejects(execute(p,{executionId:0}),/execution identity/);
 for(const f of [r=>r.plots.reverse(),r=>r.summary.max+=1,r=>r.performanceVerdict='PASS',r=>r.plots[0].receipt.data[0].gainDb=999,r=>r.plots.pop()]){const moved=copy(out);f(moved);await assert.rejects(batch.accept(p,moved,bank,out.executionId));}
});
test('session-issued run identity blocks replay, invalidate and restore require clean approval',async()=>{
 const p=await prepared({...bn(),axes:[{ref:'RHarbor',values:[800e9,900e9]}]});
 let prior=[],replay=false,position=0,rev=p.manifest.base.revision;
 const session=batch.createSession({bank,gate,currentRevision:()=>rev,run:async req=>{
  if(replay)return prior[position++];
  const response=await call(req);assert.ok(response.result);prior.push(response.result);return response.result;
 }});
 await assert.rejects(session.simulate());
 await session.approve(p,p.manifest.digest);
 const first=await session.simulate();assert.equal((await session.exportResult()).result.digest,first.digest);
 replay=true;await assert.rejects(session.simulate(),/identity|mode/);
 await assert.rejects(session.exportResult(),/No current/);
 replay=false;prior=[];await session.simulate();session.invalidate();rev=p.manifest.base.revision;
 await assert.rejects(session.exportResult(),/No current/);await assert.rejects(session.simulate());
 await session.approve(p,p.manifest.digest);const fresh=await session.simulate();assert.notEqual(first.executionId,fresh.executionId);
});
