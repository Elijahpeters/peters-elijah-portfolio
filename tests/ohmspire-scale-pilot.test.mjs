import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {suite,plan,sha,canonical} from '../experiments/ohmspire-scale/cases.mjs';
import {execute,verify} from '../experiments/ohmspire-scale/runner.mjs';
const dir=process.env.SCALE_EVIDENCE_DIR;
let samples=0,maxV=0,maxI=0;
test('12 genuine solver workloads including 500 parts and 20-second bounded transient',{timeout:120000},async t=>{
 for(const [i,spec] of suite.entries())await t.test(spec.kind+' '+spec.parts+' '+spec.seconds+'s',async()=>{
   const result=await execute(spec,{runId:i+1});
   assert.deepEqual(result.stages,['loading','solving','extracting']);
   const checks=verify(spec,result);
   samples+=checks.rows;maxV=Math.max(maxV,checks.maxVoltageErrorV);maxI=Math.max(maxI,checks.maxCurrentErrorA);
   console.log(JSON.stringify({spec,checks,solveMs:result.diagnostic.solveMs,wallMs:result.wallMs,heapBytes:result.diagnostic.heapBytes}));
 });
 console.log(JSON.stringify({rows:samples,maxV,maxI}));
});
test('mutations: unapproved plan, incomplete samples, altered axis, wrong observation, forged verdict and receipt',async()=>{
 const spec=suite.at(-1),res=await execute(spec);
 for(const mutate of [
   r=>r.revision='0'.repeat(64), r=>r.receipt.meta.steps--,
   r=>r.deck+='\n',r=>r.rawHash='0'.repeat(64),r=>r.performanceVerdict='PASS',
   r=>r.raw=r.raw.replace('v(n1)','v(x1)'),
   r=>r.raw=r.raw.split('\n').filter((_,i)=>i!==50).join('\n'),
   r=>r.raw=r.raw.split('\n').map((s,i)=>i===20?s.replace(/\S+/, '0.1234'):s).join('\n'),
   r=>r.raw=r.raw.split('\n').map((s,i)=>i===300?s.trimEnd().replace(/\S+$/, '1e6'):s).join('\n'),
 ]){
   const changed=structuredClone(res);mutate(changed);
   // Recompute digest except the hash mutation; absence of authentication is
   // disclosed, but table checks catch physically bad or incomplete samples.
   if(changed.raw!==res.raw)changed.rawHash=sha(changed.raw);
   assert.throws(()=>verify(spec,changed), 'Mutation not rejected: '+String(mutate));
 }
 for(const spec of [{kind:'series-r',parts:501,seconds:0},{kind:'parallel-rc',parts:500,seconds:21},{kind:'series-r',parts:25,seconds:0,deck:'.end'},{kind:'arbitrary',parts:25,seconds:0}])assert.throws(()=>plan(spec));
});
test('worker timeout and live cancellation at actual ngspice solve; fresh run succeeds',async()=>{
 const spec=suite.at(-1);
 await assert.rejects(execute(spec,{timeoutMs:1}),/Timeout; worker terminated/);
 const c=new AbortController(),stages=[];
 await assert.rejects(execute(spec,{runId:100,signal:c.signal,onStage:s=>{stages.push(s);if(s==='solving')c.abort()}}),/Cancelled; worker terminated/);
 assert.deepEqual(stages,['loading','solving']);
 const fresh=await execute(spec,{runId:101});assert.equal(fresh.performanceVerdict,'NOT_TESTED');assert.equal(verify(spec,fresh).rows,1001);
 console.log('Actual worker timeout and cancellation, fresh 500-part re-run verified');
});
const assets=new URL('../public/ohmspire/assets/engine/',import.meta.url);
function graph(parts,stop){
 const n=parts-2;
 return {schema:1,title:'Scale admission boundary',mode:'schematic-only',...(stop===undefined?{}:{transientStopUs:stop}),components:[{ref:'VScale',type:'vdc',value:'5 V',pins:{P:'VIN',N:'0'}},...Array.from({length:n},(_,i)=>({ref:'R'+(i+1),type:'resistor',value:'1 kΩ',pins:{one:i?'N'+i:'VIN',two:i===n-1?'0':'N'+(i+1)}})),{ref:'GND',type:'ground',value:'0 V',pins:{REF:'0'}}]};
}
test('real compiler and graph-admission/profile ceilings remain unchanged',()=>{
 const scope=vm.createContext({console,TextEncoder,TextDecoder,performance,structuredClone,crypto});
 for(const f of ['compiler-symbols.js','browser-compiler.js','graph-admission.js','fixture-policy.js','series-rl.js','simulation-profile.js','auto-layout.js'])vm.runInContext(readFileSync(new URL(f,assets),'utf8'),scope,{filename:f});
 const bank=scope.ohmspireCompilerSymbols;
 assert.doesNotThrow(()=>scope.ohmspireValidateElectricalGraph(JSON.stringify(graph(24,5000000)),bank));
 assert.throws(()=>scope.ohmspireValidateElectricalGraph(JSON.stringify(graph(25,5000000)),bank),/Component budget exceeded/);
 assert.throws(()=>scope.ohmspireValidateElectricalGraph(JSON.stringify(graph(24,5000001)),bank),/Invalid transient duration/);
 const admit=scope.createSchematicGraphAdmission(scope.reviewPolicy.symbols);
 const wrapper={format:'ohmspire-schematic-project-v1',simulation_status:'not_supported',layout:{},circuit:{},design_inputs:graph(25,5000000)};
 assert.throws(()=>admit.admit(wrapper),/component budget/);
 wrapper.design_inputs=graph(24,5000001);
 assert.throws(()=>admit.admit(wrapper),/Invalid transient duration/);
 assert.ok(scope.resolveStudioSimulation(graph(24,5000000)),'24 total parts including ground accepted electrically by transient compiler');
 assert.equal(scope.resolveStudioSimulation(graph(25,5000000)),null);
 assert.equal(scope.resolveStudioSimulation(graph(24,5000001)),null);
 // Genuine layout attempt at positive small-size control. No DOM gate here.
 const built=scope.ohmspireAutoLayout(graph(6),bank,scope.ohmspireCompile,performance.now()+8000,1500,1)[0];
 assert.ok(built);admit.admit(built.project);
 console.log('Compiler electrical admission: 24/5 s accepted, 25 and >5 s refused; graph gate refuses both; 6-part layout builds/admitted.');
});
