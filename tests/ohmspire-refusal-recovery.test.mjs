import test from 'node:test';
import assert from 'node:assert/strict';
import { ohmspireApi } from '../worker/ohmspire-api.js';
const origin='https://site.test';
const env={GEMINI_API_KEY:'mock',OHMSPIRE_BACKOFF_MS:'0',OHMSPIRE_JITTER_MS:'0'};
const unsupported=(item,alternative='Blinking indicator')=>({kind:'unsupported',message:'Can’t draw it.',unsupported:{why:'part_type',items:[item],alternative}});
const divider={kind:'proposal',title:'Voltage divider',message:'A 9 V supply feeds a two-resistor divider.',parts:[
 {type:'vdc',value:9,terminals:['VIN','0']},
 {type:'resistor',value:2000,terminals:['VIN','VOUT']},
 {type:'resistor',value:1000,terminals:['VOUT','0']},
]};
async function ask(turns){
 const request=new Request(origin+'/_preview/ask',{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify({turns})});
 const response=await ohmspireApi(request,env);
 return (await response.text()).trim().split('\n').map(JSON.parse).at(-1);
}
const reply=value=>Response.json({status:'completed',output_text:JSON.stringify(value)});

test('one repair when the assistant invents a blocker, matches a substring, or cites stale context',async t=>{
 let seen=[], item;
 t.mock.method(globalThis,'fetch',async(_,opt)=>{
  const payload=JSON.parse(JSON.parse(opt.body).input); seen.push(payload);
  return reply(seen.length===1?unsupported(item):divider);
 });
 for(const [turns,blocker] of [
  [['Pick a project I can simulate to practice reading voltages.'],'LED'],
  [['I’d like a controlled example; choose the topology yourself.'],'LED'],
  [['Show me a 555 timer.','Actually, forget that. Pick a simple circuit yourself.'],'555 timer'],
  [['Elige un circuito sencillo que pueda simular para practicar.'],'Zener diode'],
 ]){
  seen=[];item=blocker;
  const {answer}=await ask(turns);
  assert.equal(answer?.kind,'proposal');
  assert.equal(answer.parts.length,3);
  assert.equal(seen.length,2);
  assert.equal(seen[1].currentMessage,turns.at(-1));
  assert.deepEqual(seen[1].earlierUserMessages,turns.slice(0,-1));
  assert.match(seen[1].rejectedProposal.reason,/No unsupported requirement/);
 }
});

test('an explicit LED is no longer declined or substituted with a plain diode',async t=>{
 let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return reply(calls===1?unsupported('LED'):{kind:'proposal',title:'LED indicator',message:'A series resistor limits LED current.',parts:[
  {type:'vdc',value:5,terminals:['VIN','0']},
  {type:'resistor',value:330,terminals:['VIN','ANODE']},
  {type:'led',value:0,terminals:['ANODE','0']},
 ]});});
 const {answer}=await ask(['Use an LED and a series resistor, not a plain diode.']);
 assert.equal(answer?.kind,'proposal');
 assert.equal(answer.graph.components.find(p=>p.type==='led').value,'LED');
 assert.equal(answer.graph.components.some(p=>p.type==='diode'),false);
 assert.equal(calls,2);
});

test('a repeatedly invented blocker is not shown to the user',async t=>{
 let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return reply(unsupported('555 timer'));});
 const result=await ask(['Surprise me with a quick circuit experiment.']);
 assert.equal(calls,2);
 assert.match(result.error,/couldn’t finish a circuit proposal/);
 assert.doesNotMatch(result.error,/555 timer/);
 assert.equal(result.answer,undefined);
});

test('misclassified specialty devices never reach a generic proposal',async t=>{
 let response;
 t.mock.method(globalThis,'fetch',async()=>reply(response));
 const generic={...divider,parts:[...divider.parts.slice(0,2),{type:'diode',value:0,terminals:['VOUT','0']}]};
 for(const [prompt, model, name] of [
  ['Make a shunt regulator using a 4.7 V Zener.',generic,/Zener/],
  ['Show a diode circuit that senses light.',{...generic,unmodeledDevice:'photodiode'},/photodiode/],
 ]){
  response=model;
  const {answer}=await ask([prompt]);
  assert.equal(answer?.kind,'unsupported');
  assert.match(answer.message,name);
  assert.equal('graph' in answer,false);
 }
 response=generic;
 for(const prompt of ['Can you sketch a green light-emitting diode indicator off a coin cell?','Diseña un indicador con un diodo emisor de luz.']){
  const result=await ask([prompt]);
  assert.equal(result.answer,undefined,'a plain diode must not replace an LED');
 }
 for(const prompt of ['Build a silicon diode test circuit, not an LED.','This lab led me to a simple diode test; please build it.']){
  const {answer}=await ask([prompt]);
  assert.equal(answer?.kind,'proposal');
 }
 response={kind:'chat',message:'An LED typically has a different forward drop.'};
 assert.equal((await ask(['How does an LED work?'])).answer.kind,'chat');
});
