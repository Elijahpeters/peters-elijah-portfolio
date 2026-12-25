import test from 'node:test';
import {frequencyMetrics} from '../experiments/ohmspire-metrics/ac-metrics.mjs';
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
test('actual AC pilot RC -3 dB and group delay estimates against analytical reference',async()=>{
 await boot();
 const {p,req}=await request(low(),{...spec(),pointsPerDecade:50});
 const reply=await call(req);assert.ok(reply.result,JSON.stringify(reply));
 const adapter=(rq,rs,b)=>ac.accept(rq,rs,b);
 const cutoff=await frequencyMetrics(req,reply.result,bank,adapter,{kind:'lowpass3dB',referenceGainDb:0});
 const delay=await frequencyMetrics(req,reply.result,bank,adapter,{kind:'groupDelay'});
 const expectedHz=1/(2*Math.PI*1e-4);
 assert.ok(Math.abs(cutoff.value-expectedHz)<1);
 assert.ok(cutoff.observedBracketHz[0]<expectedHz&&cutoff.observedBracketHz[1]>expectedHz);
 let maxErr=0;
 // Compare each interval mean group delay with analytic phase difference,
 // not with an exact point derivative (the output is an interval estimate).
 for(const s of delay.segments){
   const exact=(Math.atan(2*Math.PI*s.toHz*1e-4)-Math.atan(2*Math.PI*s.fromHz*1e-4))/(2*Math.PI*(s.toHz-s.fromHz));
   maxErr=Math.max(maxErr,Math.abs(s.delayS-exact));
 }
 assert.ok(maxErr<1e-12);
 assert.equal(cutoff.performanceVerdict,'NOT_TESTED');assert.equal(delay.performanceVerdict,'NOT_TESTED');
 for(const spec of [{kind:'gainMargin'},{kind:'lowpass3dB',referenceGainDb:100},{kind:'groupDelay',unknown:true}])
   await assert.rejects(frequencyMetrics(req,reply.result,bank,adapter,spec));
 const bad=copy(reply.result);bad.data[3].phaseDeg++;
 await assert.rejects(frequencyMetrics(req,bad,bank,adapter,{kind:'groupDelay'}));
 if(process.env.METRIC_EVIDENCE_DIR){
   fs.writeFileSync(process.env.METRIC_EVIDENCE_DIR+'/ac-lowpass.cir',p.deck);
   fs.writeFileSync(process.env.METRIC_EVIDENCE_DIR+'/ac-lowpass.dat',reply.diagnostic.rawDat);
   fs.writeFileSync(process.env.METRIC_EVIDENCE_DIR+'/ac-lowpass.json',JSON.stringify({req,result:reply.result,cutoff,delay,ref:{expectedHz,maxErr}},null,2)+'\n');
 }
 console.log(JSON.stringify({case:'AC lowpass',points:reply.result.data.length,cutoffHz:cutoff.value,expectedHz,groupDelayIntervals:delay.segments.length,maxDelayErrorS:maxErr}));
});
