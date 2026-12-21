import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {cleanStudioContext,ohmspireApi} from '../worker/ohmspire-api.js';

const source=readFileSync('public/ohmspire/assets/engine/studio-generation.js','utf8');
const calculate=vm.runInNewContext(source+'\n;studioChatRunSummary');
const row={revision:'test-revision'};
const time=[0,.002,.009];
const probes={list:[
 {name:'s0',net:'SENSE',unit:'V'},
 {name:'s1',ref:'V1',unit:'A',label:'Current out of +',sign:-1},
]};
const run={row,phase:'completed',provenance:{circuit_revision:row.revision},
 waveforms:{probe:{time,columns:{s0:[.22,2.1,1.4],s1:[-.0001,-.0009,-.0007]}},probes}};
const components=[
 {ref:'V1',type:'vac',value:'8 V peak',pins:{P:'IN',N:'0'},sineHz:1400},
 {ref:'R1',type:'resistor',value:'12 kΩ',pins:{one:'IN',two:'SENSE'}},
 {ref:'C1',type:'capacitor',value:'0.18 μF',pins:{one:'SENSE',two:'0'}},
];
test('summaries identify voltages versus currents, polarity, timings, and revision',()=>{
 const out=calculate(run,row);
 assert.equal(out.stopSeconds,.009);
 assert.equal(out.samples,3);
 assert.equal(out.traces[0].min,.22);
 assert.equal(out.traces[0].max,2.1);
 assert.equal(out.traces[0].maxAtSeconds,.002);
 assert.equal(out.traces[0].final,1.4);
 assert.equal(out.traces[0].peakToPeak,1.88);
 assert.equal(out.traces[1].max,.0009);
 assert.equal(calculate(run,{revision:'replacement'}),null);
 assert.equal(calculate({...run,phase:'failed'},row),null);
 assert.equal(calculate({...run,provenance:{circuit_revision:'old'}},row),null);
 assert.equal(calculate(null,row),null);
});
test('transport omits unknown traces and rejects malformed component context',()=>{
 const results=JSON.parse(JSON.stringify(calculate(run,row)));
 const clean=cleanStudioContext({components,simulation:{...results,traces:[...results.traces,{...results.traces[0],net:'UNRELATED'}],rawWaveform:[99]}});
 assert.equal(clean.simulation.traces.length,2);
 assert.equal(clean.components[2].value,'0.18 μF');
 assert.equal(clean.simulation.rawWaveform,undefined);
 assert.equal(cleanStudioContext({components:[...components,{ref:'R2',type:'resistor',value:{},pins:{}}]}),null);
});
test('fresh qualitative and numeric follow-ups reach the model with current schematic and verified-run summary',async t=>{
 const origin='https://site.test';
 let sent, instruction;
 const explanation='Measured SENSE maximum was 2.1 V at 2 ms. '+ 'The capacitor current depends on the rate of change of its voltage. '.repeat(12);
 t.mock.method(globalThis,'fetch',async(_,opt)=>{
   const up=JSON.parse(opt.body);sent=JSON.parse(up.input);instruction=up.system_instruction;
   return Response.json({status:'completed',output_text:JSON.stringify({kind:'chat',message:explanation})});
 });
 for(const [turns,useRun] of [
  [['How did you get SENSE?','Can you plug in actual values for me?'],true],
  [['The drawing is there but I haven’t run it. Show me the math for the RC time constant.'],false],
  [['¿En qué instante llegó al máximo el voltaje de SENSE?'],true],
  [['Don’t change the circuit. What current did the source deliver at the end?'],true],
 ]){
  const res=await ohmspireApi(new Request(origin+'/_preview/ask',{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},
   body:JSON.stringify({turns,studioContext:{components,simulation:useRun?calculate(run,row):null}})}),{GEMINI_API_KEY:'mock'});
  const lines=(await res.text()).trim().split('\n').map(JSON.parse);
  assert.equal(lines.at(-1).answer.kind,'chat');
  assert.equal(lines.at(-1).answer.message,explanation.trim());
  assert.equal(lines.at(-1).answer.graph,undefined);
  assert.equal(sent.currentMessage,turns.at(-1));
  assert.equal(sent.activeCircuit.components[1].value,'12 kΩ');
  assert.equal(sent.activeCircuit.simulation?.traces[0].max,useRun?2.1:undefined);
  assert.match(instruction,/use simulation\.traces for the actual numbers/);
 }
});
