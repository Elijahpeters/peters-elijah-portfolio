import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ohmspireApi} from '../worker/ohmspire-api.js';

test('Studio offers only catalogue-verified models, and recovers when D1 is out of quota', async () => {
 const real='1N4148', unknown=['XQ','424279'].join('');
 const env={GEMINI_API_KEY:'mock-key',PARTS:{prepare(){reads++;return {bind(){return {async all(){throw Error('Daily read quota');}};}};}},LIB:{
  async get(key){return key==='parts/1n4148.json'?{json:async()=>record}:null;},
  async list(){return {objects:[{key:'parts/1n4148.json'}]};},
 }};
 const record={id:'test-entry',mpn:real,manufacturer:'Catalogue maker',category:'Diode',pins:[{number:1},{number:2}]};
 const inputs=[];let choose=real,required=[],reads=0;
 const original=globalThis.fetch;
 globalThis.fetch=async (_url,options)=>{
  const payload=JSON.parse(JSON.parse(options.body).input);inputs.push(payload);
  return Response.json({status:'completed',output_text:JSON.stringify({
   kind:'proposal',title:choose+' bench',message:'Uses '+choose,requiredMpns:required,parts:[
    {type:'vdc',ref:'VBench',value:5,terminals:['VIN','0']},
    {type:'resistor',ref:'RLimit',value:1000,terminals:['VIN','VOUT']},
    {type:'diode',ref:'DCheck',mpn:choose,value:0,terminals:['VOUT','0']},
   ],
  })});
 };
 const ask=async (turns,previousProposal)=>{
  const response=await ohmspireApi(new Request('https://studio.example/_preview/ask',{
   method:'POST',headers:{origin:'https://studio.example','sec-fetch-site':'same-origin','content-type':'application/json'},
   body:JSON.stringify({turns,previousProposal}),
  }),env);
  assert.equal(response.status,200);
  const last=(await response.text()).trim().split('\n').map(JSON.parse).at(-1);
  assert.ok(last.answer,JSON.stringify(last));return last.answer;
 };
 try{
  const first=await ask(['Create a small forward-diode bench from a supply through a resistor.']);
  assert.deepEqual(inputs[0].catalogCandidates,[{type:'diode',mpn:real,fittedModel:true}]);
  assert.equal(first.graph.components.find(p=>p.ref==='DCheck').modelPart,real);
  assert.equal(first.library.DCheck.mpn,real);
  assert.equal(first.parts.find(p=>p.ref==='DCheck').mpn,real);
  const firstProposal={title:first.title,parts:first.parts};
  const next=await ask(['Create a diode bench.','Keep the diode for a second run.'],firstProposal);
  assert.equal(next.graph.components.find(p=>p.ref==='DCheck').modelPart,real);
  choose=unknown;
  const fabricated=await ask(['Choose a diode for a quick bench.']);
  assert.equal(fabricated.kind,'proposal');
  assert.ok(!JSON.stringify(fabricated).includes(unknown));
  assert.ok(!fabricated.graph.components.find(p=>p.ref==='DCheck').modelPart);
  required=[unknown];
  const unavailable=await ask(['I need diode '+unknown+' for this bench.']);
  assert.equal(unavailable.kind,'clarify');
  assert.ok(!unavailable.graph);
  const search=await ohmspireApi(new Request('https://studio.example/_preview/parts?q=1N4'),env);
  assert.equal(search.status,200);
  assert.match(await search.text(),new RegExp(real));
  assert.equal(reads,1,'the D1 error opens a cooldown; later reads use backup storage');
 }finally{globalThis.fetch=original;}
});
