import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {ohmspireApi} from '../worker/ohmspire-api.js';

const engine=new URL('../public/ohmspire/assets/engine/',import.meta.url);
const file=name=>readFileSync(new URL(name,engine),'utf8');
const parts=[
 {type:'vdc',ref:'V1',value:5,terminals:['VIN','0']},
 {type:'resistor',ref:'R1',value:330,terminals:['VIN','ANODE']},
 {type:'led',ref:'D1',value:0,terminals:['ANODE','0']},
];

test('generic LED is proposed, drawn with light arrows, checked and simulated as an electrical LED',async()=>{
 const previous=globalThis.fetch;
 globalThis.fetch=async()=>Response.json({status:'completed',output_text:JSON.stringify({
  kind:'proposal',title:'Glowing LED',message:'A 5 V LED with a 330 ohm current-limiting resistor.',parts,
 })});
 try{
  const response=await ohmspireApi(new Request('https://studio.local/_preview/ask',{
   method:'POST',headers:{origin:'https://studio.local','sec-fetch-site':'same-origin','content-type':'application/json'},
   body:JSON.stringify({turns:['Draw a glowing LED powered by 5 V with a 330 ohm series resistor.']})
  }),{GEMINI_API_KEY:'test'});
  const answer=(await response.text()).trim().split('\n').map(JSON.parse).at(-1).answer;
  assert.equal(answer.kind,'proposal',JSON.stringify(answer));
  assert.equal(answer.graph.components.find(p=>p.ref==='D1').value,'LED');
  assert.match(answer.notes.join(' '),/generic LED model/);
  const scope=vm.createContext({performance,TextEncoder,crypto});
  for(const name of ['compiler-symbols.js','browser-compiler.js','auto-layout.js','fixture-policy.js','graph-admission.js','series-rl.js','simulation-profile.js','netlist-input.js'])
   vm.runInContext(file(name),scope,{filename:name});
  const graph=scope.ohmspireCircuitInput.parseGraph(answer.graph),bank=scope.ohmspireCompilerSymbols;
  assert.deepEqual(Object.keys(bank.led.pins),['K','A']);
  assert.match(bank.led.art,/M-25 -75 L10 -110/);
  scope.ohmspireValidateElectricalGraph(JSON.stringify(graph),bank);
  const compiled=scope.ohmspireAutoLayout(graph,bank,scope.ohmspireCompile,performance.now()+4500,1500,4,false)[0];
  assert.ok(compiled,'the new symbol must route successfully');
  assert.ok(scope.createSchematicGraphAdmission(scope.reviewPolicy.symbols).admit(compiled.project));
  const led=compiled.project.circuit.components.find(p=>p.reference==='D1');
  assert.equal(led.kind,'led');
  assert.deepEqual(Array.from(led.pins,p=>[p.name,p.pin_id]),[['K','1'],['A','2']]);
  const bad=structuredClone(compiled.project);
  bad.circuit.nets.find(n=>n.name==='ANODE').connections.find(c=>c.component_ref==='D1').pin_id='1';
  assert.throws(()=>scope.createSchematicGraphAdmission(scope.reviewPolicy.symbols).admit(bad));

  const inbox=[];
  const worker=vm.createContext({console,crypto,TextEncoder,TextDecoder,URL,performance,
   WorkerGlobalScope:class {},location:{href:'http://localhost/series-worker.js'},
   postMessage:m=>inbox.push(m),
   fetch:async()=>({ok:true,arrayBuffer:async()=>Uint8Array.from(readFileSync(new URL('ngspice.wasm',engine))).buffer}),
   importScripts:(...names)=>names.forEach(name=>vm.runInContext(file(name.slice(2)),worker,{filename:name}))});
  worker.self=worker;
  vm.runInContext(file('series-worker.js'),worker);
  for(let i=0;i<100&&!inbox.length;i++)await new Promise(r=>setTimeout(r,20));
  assert.equal(inbox.shift()?.ready,true);
  const profile=worker.resolveStudioSimulation(graph);
  assert.ok(profile,'LED must have a simulation profile');
  assert.match(profile.makeDeck(),/\.model DLED D\(IS=1e-20 N=2 RS=8/);
  assert.match(profile.note,/generic LED|generic diode/);
  await worker.onmessage({data:{graph,revision:'a'.repeat(64),runId:1,profileId:profile.id,
   deckHash:await profile.hash(new TextEncoder().encode(profile.makeDeck()))}});
  const run=inbox.shift();
  assert.equal(run.error,undefined,JSON.stringify(run));
  assert.equal(run.version,'ngspice-47');
  const currentProbe=profile.probes.parts.D1.current;
  const current=run.probe?.columns['s'+currentProbe]?.at(-1);
  const expected=(5-2.2)/330; // Approximate forward drop of this generic LED at 8–9 mA.
  assert.ok(Math.abs(current-expected)<0.0005,`LED current ${current} A differs from ${expected} A`);
 }finally{globalThis.fetch=previous;}
});
