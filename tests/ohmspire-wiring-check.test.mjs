import test from 'node:test';
import assert from 'node:assert/strict';
import { ohmspireApi } from '../worker/ohmspire-api.js';
const origin='https://site.test';
const env={GEMINI_API_KEY:'mock',OHMSPIRE_BACKOFF_MS:'0',OHMSPIRE_JITTER_MS:'0'};
async function ask(turns){
 const request=new Request(origin+'/_preview/ask',{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify({turns})});
 const response=await ohmspireApi(request,env);
 return (await response.text()).trim().split('\n').map(JSON.parse).at(-1);
}
const reply=value=>Response.json({status:'completed',output_text:JSON.stringify(value)});
const solenoid=(load,diode)=>({kind:'proposal',title:'Solenoid driver',message:'A logic-level MOSFET switches the solenoid from 24 V.',parts:[
 {type:'vdc',value:24,terminals:['V24','0']},
 {type:'pulse',value:5,terminals:['GATE','0']},
 {type:'nmos',value:0,terminals:['DRAIN','GATE','0']},
 ...load,
 {type:'diode',value:0,terminals:diode},
]});
const parallelLoad=[{type:'resistor',value:12,terminals:['V24','DRAIN']},{type:'inductor',value:0.1,terminals:['V24','DRAIN']}];
const seriesLoad=[{type:'resistor',value:12,terminals:['V24','MID']},{type:'inductor',value:0.1,terminals:['MID','DRAIN']}];
const request='12 ohm in series with 100 mH, a flyback diode and a logic-level MOSFET on 24 V';

test('the reviewed solenoid driver: parallel load and backwards flyback diode go back for correction',async t=>{
 const seen=[];let replies=[];
 t.mock.method(globalThis,'fetch',async(_,opt)=>{seen.push(JSON.parse(JSON.parse(opt.body).input));return reply(replies[seen.length-1]);});
 // Wrong twice: never passed to the page as a drawable circuit.
 replies=[solenoid(parallelLoad,['V24','DRAIN']),solenoid(parallelLoad,['V24','DRAIN'])];
 let out=await ask([request]);
 assert.notEqual(out.answer?.kind,'proposal');
 assert.match(seen[1].rejectedProposal.reason,/in parallel, but the request says in series/);
 // Series fixed but the diode still backwards: refused with the short reason.
 seen.length=0;replies=[solenoid(seriesLoad,['V24','DRAIN']),solenoid(seriesLoad,['DRAIN','V24'])];
 out=await ask([request]);
 assert.match(seen[1].rejectedProposal.reason,/D\w* shorts the supply V\w* whenever M\w* conducts.*cathode on the supply side/);
 assert.equal(out.answer?.kind,'proposal');
 // Correct at once: one call, no correction.
 seen.length=0;replies=[solenoid(seriesLoad,['DRAIN','V24'])];
 out=await ask([request]);
 assert.equal(out.answer?.kind,'proposal');
 assert.equal(seen.length,1);
});

test('an LED straight across the supply is refused, a resistor in series is fine',async t=>{
 const seen=[];let replies=[];
 t.mock.method(globalThis,'fetch',async(_,opt)=>{seen.push(JSON.parse(JSON.parse(opt.body).input));return reply(replies[seen.length-1]);});
 const led=extra=>({kind:'proposal',title:'LED',message:'An LED on 5 V.',parts:[{type:'vdc',value:5,terminals:['VCC','0']},...extra]});
 replies=[led([{type:'led',value:0,terminals:['VCC','0']},{type:'resistor',value:1000,terminals:['VCC','0']}]),
  led([{type:'resistor',value:330,terminals:['VCC','A']},{type:'led',value:0,terminals:['A','0']}])];
 const out=await ask(['Light an LED from 5 V']);
 assert.match(seen[1].rejectedProposal.reason,/shorts the supply V\w* directly|reaches the − side directly/);
 assert.equal(out.answer?.kind,'proposal');
});

test('in parallel with is checked the other way round',async t=>{
 const seen=[];let replies=[];
 t.mock.method(globalThis,'fetch',async(_,opt)=>{seen.push(JSON.parse(JSON.parse(opt.body).input));return reply(replies[seen.length-1]);});
 const rc=pins=>({kind:'proposal',title:'RC',message:'A resistor and a capacitor on 5 V.',parts:[{type:'vdc',value:5,terminals:['VIN','0']},{type:'resistor',value:1000,terminals:['VIN','OUT']},
  {type:'resistor',value:10000,terminals:pins},{type:'capacitor',value:1e-6,terminals:['OUT','0']}]});
 replies=[rc(['VIN','0']),rc(['OUT','0'])];
 const out=await ask(['10 kΩ in parallel with 1 µF from OUT to ground, fed through 1 kΩ from 5 V']);
 assert.match(seen[1].rejectedProposal.reason,/must be in parallel/);
 assert.equal(out.answer?.kind,'proposal');
});
