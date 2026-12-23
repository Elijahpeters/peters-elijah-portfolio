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
const driver=edges=>({kind:'proposal',title:'Solenoid driver',message:'A logic-level MOSFET switches the solenoid from 24 V.',parts:[
 {type:'vdc',value:24,terminals:['V24','0']},
 {type:'pulse',value:5,terminals:['GATE','0'],...edges},
 {type:'nmos',value:0,terminals:['DRAIN','GATE','0']},
 {type:'resistor',value:12,terminals:['V24','MID']},
 {type:'inductor',value:0.1,terminals:['MID','DRAIN']},
 {type:'diode',value:0,terminals:['DRAIN','V24']},
]});
const pulseOf=out=>out.answer?.graph?.components?.find(c=>c.type==='pulse');
function mock(t,replies){
 const seen=[];
 t.mock.method(globalThis,'fetch',async(_,opt)=>{seen.push(JSON.parse(JSON.parse(opt.body).input));return reply(replies[seen.length-1]);});
 return seen;
}
const request='Solenoid driver on 24 V: a 12 ohm resistor in series with a 100 mH coil, switched by a logic-level MOSFET from a 5 V pulse, with a flyback diode across the coil';

test('an unasked edge time of 0 or a fraction of a microsecond is dropped, not refused',async t=>{
 for(const edges of [{pulseRiseUs:0,pulseFallUs:0},{pulseRiseUs:0.1,pulseFallUs:0.01}]){
  const seen=mock(t,[driver(edges)]);
  const out=await ask([request]);
  assert.equal(out.answer?.kind,'proposal',JSON.stringify(out));
  assert.equal(seen.length,1);
  const p=pulseOf(out);
  assert.ok(p,'pulse source drawn');
  assert.equal(p.pulseRiseUs,undefined);
  assert.equal(p.pulseFallUs,undefined);
  t.mock.restoreAll();
 }
});

test('a fractional edge time above 1 µs is rounded to whole microseconds',async t=>{
 mock(t,[driver({pulseRiseUs:2.4,pulseFallUs:3.6})]);
 const out=await ask([request]);
 assert.equal(out.answer?.kind,'proposal');
 assert.equal(pulseOf(out).pulseRiseUs,2);
 assert.equal(pulseOf(out).pulseFallUs,4);
});

test('an edge time the user typed still wins, and one below 1 µs is still refused',async t=>{
 let seen=mock(t,[driver({pulseRiseUs:0})]);
 let out=await ask([request+'. Give the pulse a 5 µs rise time and a 5 µs fall time']);
 assert.equal(out.answer?.kind,'proposal',JSON.stringify(out));
 assert.equal(pulseOf(out).pulseRiseUs,5);
 assert.equal(pulseOf(out).pulseFallUs,5);
 t.mock.restoreAll();
 seen=mock(t,[driver({pulseRiseUs:0.5}),driver({pulseRiseUs:0.5})]);
 out=await ask([request+'. Give the pulse a 0.5 µs rise time']);
 assert.notEqual(out.answer?.kind,'proposal');
});

test('an edge time that is too long is still refused',async t=>{
 mock(t,[driver({pulseRiseUs:200000}),driver({pulseRiseUs:200000})]);
 const out=await ask([request]);
 assert.notEqual(out.answer?.kind,'proposal');
});
