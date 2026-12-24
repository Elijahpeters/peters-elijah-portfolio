import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {catalogue,makePlan,verifyPlan,verifyResult,decodeResult,hashes,ENGINE_SHA} from '../experiments/ohmspire-curated-model/model-pilot.mjs';
import {solveApproved} from '../experiments/ohmspire-curated-model/run-pilot.mjs';
const models=catalogue();
const evidence=process.env.MODEL_EVIDENCE_DIR;
if(evidence)fs.mkdirSync(evidence,{recursive:true});
const x=(ref,i,input,output)=>({ref,modelId:models[i].id,modelDigest:models[i].recordDigest,pins:{IN:input,OUT:output,REF:'0'}});
const graph=(mV,instances,loads=[])=>({format:'ohmspire-experimental-model-graph-v1',analysis:'op',source:{ref:'VEX',positiveNet:'IN',negativeNet:'0',millivolts:mV},instances,loads});
const basic=()=>graph(6000,[x('X1',0,'IN','OUT')]);
const parallel=(a,b)=>a*b/(a+b);
const close=(v,expected,tol=1e-10)=>assert.ok(Math.abs(v-expected)<=tol,JSON.stringify({v,expected,tol}));
let executed=0,comparisons=0,maxVoltage=0,maxCurrent=0;
async function run(name,g,expected,expectedA){
 const p=makePlan(g),a=p.manifest.approvalDigest;
 const r=await solveApproved(p,a);
 executed++;
 assert.equal(r.receipt.engineHash,ENGINE_SHA);
 assert.equal(r.receipt.performanceVerdict,'NOT_TESTED');
 assert.equal(r.receipt.state,'DESCRIPTIVE_ONLY');
 assert.deepEqual(verifyResult(p,a,r.raw,r.receipt),r.receipt);
 assert.deepEqual(Object.keys(r.receipt.voltages).sort(),Object.keys(expected).sort());
 for(const [n,v] of Object.entries(expected)){
   close(r.receipt.voltages[n],v);maxVoltage=Math.max(maxVoltage,Math.abs(r.receipt.voltages[n]-v));comparisons++;
 }
 close(r.receipt.sourceBranchA,expectedA);maxCurrent=Math.max(maxCurrent,Math.abs(r.receipt.sourceBranchA-expectedA));comparisons++;
 if(evidence){fs.writeFileSync(path.join(evidence,name+'.cir'),p.deck);fs.writeFileSync(path.join(evidence,name+'.dat'),r.raw);fs.writeFileSync(path.join(evidence,name+'.json'),JSON.stringify({plan:p,receipt:r.receipt,expected,expectedA,diagnostic:{log:r.log,ms:r.ms,heapBytes:r.heapBytes}},null,2)+'\n');}
 return {p,r};
}
test('allow-listed original resistor model identity, definition bytes, provenance and port order',()=>{
 for(const m of models){assert.equal(hashes.hash(m.definition),m.definitionHash);const {recordDigest,...record}=m;assert.equal(hashes.digest(record),recordDigest);assert.equal(m.manufacturerPart,null);assert.equal(m.rightsDisposition,'ORIGINAL_EXPERIMENT_ONLY');assert.equal(m.ports.length,3);}
 assert.notEqual(models[0].recordDigest,models[1].recordDigest);
 // Returned copies must not mutate the internal registry.
 const altered=catalogue();altered[0].upperOhm=1;altered[0].ports.reverse();
 assert.equal(catalogue()[0].upperOhm,1000);
 const p=makePlan(basic());assert.deepEqual(p.manifest.orderedInstances[0].terminals.map(t=>t.role),['IN','OUT','REF']);
 const q=makePlan(graph(6000,[x('X1',1,'IN','OUT')]));assert.deepEqual(q.manifest.orderedInstances[0].terminals.map(t=>t.role),['REF','OUT','IN']);
 assert.match(q.deck,/X1 0 n2 n1 OHM_DIV_L3/);
});
test('genuine OP: individual models, loads, chain, parallel instances',async()=>{
 await run('model-a',basic(),{IN:6,OUT:4},-0.002);
 await run('model-b-order',graph(12000,[x('X1',1,'IN','OUT')]),{IN:12,OUT:3},-0.003);
 const loads=[{ref:'RLOAD',a:'OUT',b:'0',ohms:1000}];
 await run('loaded',graph(6000,[x('X1',0,'IN','OUT')],loads),{IN:6,OUT:2.4},-0.0036);
 const eq=parallel(2000,4000),mid=6*eq/(1000+eq);
 await run('cascade-ab',graph(6000,[x('X2',1,'MID','OUT'),x('X1',0,'IN','MID')]),{IN:6,MID:mid,OUT:mid/4},-6/(1000+eq));
 const rt=parallel(1000,3000),rb=parallel(2000,1000);
 await run('parallel-ab',graph(8500,[x('X1',0,'IN','OUT'),x('X2',1,'IN','OUT')]),{IN:8.5,OUT:8.5*rb/(rt+rb)},-8.5/(rt+rb));
 const sameModel=graph(6000,[x('X2',0,'MID','OUT'),x('X1',0,'IN','MID')]);
 const p=makePlan(sameModel);
 assert.equal(p.deck.match(/\.subckt /g).length,1);
 const rev=structuredClone(sameModel);rev.instances.reverse();assert.deepEqual(makePlan(rev),p);
});
test('fresh deterministic seeded chains, boundaries and independent Thevenin reference',async()=>{
 let seed=0x2473fd21;const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
 for(let k=0;k<18;k++){
   const count=k<4?k+1:1+next()%4;
   const mV=k===0?100:k===1?12000:100+next()%11901;
   const rload=k===0?100:k===1?20000:100+next()%19901;
   const nets=['IN',...Array.from({length:count},(_,i)=>'OUT'+(i+1))];
   const codes=Array.from({length:count},()=>next()%2);
   const g=graph(mV,codes.map((c,i)=>x('X'+(i+1),c,nets[i],nets[i+1])),[{ref:'RLOAD',a:nets.at(-1),b:'0',ohms:rload}]);
   // Closed-form recursive equivalent resistance, independent of nodal implementation.
   const t=codes.map(c=>c?3000:1000),b=codes.map(c=>c?1000:2000);
   const eq=Array(count);let z=rload;
   for(let i=count-1;i>=0;i--){eq[i]=parallel(b[i],z);z=t[i]+eq[i];}
   const ref={IN:mV/1000};for(let i=0;i<count;i++)ref[nets[i+1]]=ref[nets[i]]*eq[i]/(t[i]+eq[i]);
   await run('seeded-'+String(k).padStart(2,'0'),g,ref,-ref.IN/z);
 }
});
test('strict refusal: invalid model identity, unauthorized source/paths, topology or fields',()=>{
 const mutations=[
  g=>g.analysis='tran',g=>g.format='studio-ui',g=>g.source.millivolts=99,g=>g.source.millivolts=12001,g=>g.source.millivolts=1.5,g=>g.source.negativeNet='OUT',g=>g.source.positiveNet='0',g=>g.source.ref='BAD',g=>g.source.script='.control',
  g=>g.instances[0].modelId='UNKNOWN',g=>g.instances[0].modelDigest='0'.repeat(64),g=>g.instances[0].modelDigest=models[1].recordDigest,
  g=>g.instances[0].definition='.subckt poison',g=>g.instances[0].include='/etc/passwd',g=>g.instances[0].lib='https://example.invalid',
  g=>g.instances[0].parameters={R:10},g=>g.instances[0].pins.REF='IN',g=>g.instances[0].pins.IN='OUT',g=>g.instances[0].pins.OUT='0',
  g=>g.instances[0].pins.OUT='OUT\n.control',g=>delete g.instances[0].pins.OUT,g=>g.instances[0].pins.GND='0',
  g=>g.instances.push(structuredClone(g.instances[0])),g=>g.instances.push(x('X2',0,'ISLAND','ISLOUT')),
  g=>g.instances=[],g=>g.instances=Array.from({length:5},(_,i)=>x('X'+i,0,'IN','OUT'+i)),
  g=>g.loads=[{ref:'R0',a:'OUT',b:'0',ohms:99}],g=>g.loads=[{ref:'R0',a:'OUT',b:'0',ohms:20001}],
  g=>g.loads=[{ref:'R0',a:'OUT',b:'OUT',ohms:100}],g=>g.loads=[{ref:'R0',a:'OUT',b:'0',ohms:1.1}],g=>g.rawSpice='V1 a 0 5',
 ];
 for(const f of mutations){const g=basic();f(g);assert.throws(()=>makePlan(g));}
 console.log(JSON.stringify({invalid_graph_mutations:mutations.length}));
});
test('preserve external approval: graph, source, pin order, model, registry, deck, and forged digest mutations',()=>{
 const p=makePlan(basic()),a=p.manifest.approvalDigest;
 assert.deepEqual(verifyPlan(p,a),p);
 const mutations=[
  q=>q.deck+='\n.include /etc/passwd',q=>q.deck=q.deck.replace('1000','999'),q=>q.manifest.deckHash='f'.repeat(64),
  q=>q.manifest.registryHash='0'.repeat(64),q=>q.manifest.models[0].definitionHash='0'.repeat(64),
  q=>q.manifest.orderedInstances[0].terminals.reverse(),q=>q.manifest.orderedInstances[0].terminals[0].alias='0',
  q=>q.manifest.expandedResistors[0].ohms=100,q=>q.manifest.sourceHash='0'.repeat(64),q=>q.manifest.columns.reverse(),
  q=>q.graph.source.millivolts=5000,q=>q.graph.instances[0].pins.OUT='OTHER',q=>{q.graph.instances[0].modelId=models[1].id;q.graph.instances[0].modelDigest=models[1].recordDigest},
  q=>q.manifest.approvalDigest='0'.repeat(64),q=>q.manifest.engineHash='0'.repeat(64),q=>q.manifest.analysis='tran',
 ];
 for(const f of mutations){const q=structuredClone(p);f(q);assert.throws(()=>verifyPlan(q,a));}
 const newGraph=basic();newGraph.source.millivolts=5000;const forged=makePlan(newGraph);
 assert.throws(()=>verifyPlan(forged,a));assert.throws(()=>verifyPlan(p,null));
 console.log(JSON.stringify({approval_mutations:mutations.length+2}));
});
test('result shape, direction, nodal values, stale receipt and hash corruption',async()=>{
 const {p,r}=await run('receipt-control',basic(),{IN:6,OUT:4},-.002),a=p.manifest.approvalDigest;
 const parts=r.raw.trim().split(/\r?\n/);const nums=parts[1].trim().split(/\s+/);
 const modified=(i,v)=>parts[0]+'\n'+nums.map((s,j)=>i===j?v:s).join(' ')+'\n';
 const bad=[
  r.raw.replace('caseid','time'),r.raw.replace('v(n1)','v(n2)'),r.raw+'\n'+parts[1],parts[0],modified(0,'2'),modified(1,'6.1'),modified(2,'NaN'),
  modified(2,'Infinity'),modified(2,'4.1'),modified(3,'0.002'),modified(3,'-0.003'),modified(2,'4junk'),r.raw+' '.repeat(4096)
 ];
 for(const raw of bad)assert.throws(()=>decodeResult(p,a,raw));
 const mutations=[
  q=>q.resultDigest='0'.repeat(64),q=>q.rawHash='0'.repeat(64),q=>q.performanceVerdict='PASS',q=>q.voltages.OUT=5,
  q=>q.sourceBranchA=Math.abs(q.sourceBranchA),q=>q.approvalDigest='0'.repeat(64),q=>q.engineVersion='ngspice-46'
 ];
 for(const f of mutations){const q=structuredClone(r.receipt);f(q);assert.throws(()=>verifyResult(p,a,r.raw,q));}
 // A fully recomputed approval/result pair for edited graph is not a receipt for old approval.
 const edited=basic();edited.source.millivolts=9000;const ep=makePlan(edited);assert.throws(()=>decodeResult(ep,a,r.raw));
 console.log(JSON.stringify({raw_mutations:bad.length,receipt_mutations:mutations.length+1,actual_op_decks:executed,closed_form_numeric_comparisons:comparisons,max_voltage_error_V:maxVoltage,max_current_error_A:maxCurrent}));
});
test('existing Studio paste importer fails closed for external directives and nonprimitive devices in non-title rows',()=>{
 const c=vm.createContext({console});
 vm.runInContext(fs.readFileSync(new URL('../public/ohmspire/assets/engine/netlist-input.js',import.meta.url),'utf8'),c);
 for(const unsupported of ['.include /tmp/file.lib','.lib anything','.subckt Z A B','X1 IN OUT foo','B1 OUT 0 V={v(IN)}','E1 OUT 0 IN 0 1','F1 OUT 0 V1 2','G1 OUT 0 IN 0 1m','H1 OUT 0 V1 1k','S1 OUT 0 IN 0 SM']){
   assert.throws(()=>c.ohmspireCircuitInput.parseNetlist('Importer negative control\nV1 IN 0 DC 1\nR1 IN OUT 1k\nR2 OUT 0 1k\n'+unsupported+'\n.end'));
 }
});
test('original models expand into canonical actual existing resistor symbol graphs, independently admitted',()=>{
 const c=vm.createContext({console,crypto,TextEncoder,TextDecoder,URL,performance,structuredClone});
 c.self=c;
 const assets=new URL('../public/ohmspire/assets/engine/',import.meta.url);
 for(const script of ['compiler-symbols.js','browser-compiler.js','auto-layout.js','fixture-policy.js','graph-admission.js'])vm.runInContext(fs.readFileSync(new URL(script,assets),'utf8'),c,{filename:script});
 const cases=[basic(),graph(8500,[x('X1',0,'IN','MID'),x('X2',1,'MID','OUT')],[{ref:'RLOAD',a:'OUT',b:'0',ohms:2000}])];
 for(const [i,g] of cases.entries()){
  const p=makePlan(g);
  const edges=p.manifest.expandedResistors;
  const expanded={schema:1,title:'Model expanded teaching fixture '+i,mode:'schematic-only',components:[
   {ref:'V1',type:'vdc',value:(g.source.millivolts/1000)+' V',pins:{P:g.source.positiveNet,N:'0'}},
   ...edges.map((r,j)=>({ref:'R'+(j+1),type:'resistor',value:r.ohms+' Ω',pins:{one:r.a,two:r.b}})),
   {ref:'GND',type:'ground',value:'0 V',pins:{REF:'0'}}
  ]};
  const row=c.ohmspireAutoLayout(expanded,c.ohmspireCompilerSymbols,c.ohmspireCompile,performance.now()+8000,1500,1)[0];assert.ok(row);
  const a=c.createSchematicGraphAdmission(c.reviewPolicy.symbols).admit(row.project).design;
  assert.deepEqual(JSON.parse(JSON.stringify(a.components)),expanded.components);
  if(evidence){
   fs.writeFileSync(path.join(evidence,'expanded-'+i+'.svg'),row.svg);
   fs.writeFileSync(path.join(evidence,'expanded-'+i+'.json'),JSON.stringify({approvedModelDigest:p.manifest.approvalDigest,expanded,project:row.project,limitation:'Existing graph structural admission only. Not a new symbol, not DOM Schematic Integrity Gate and not Studio integration.'},null,2)+'\n');
  }
 }
});
