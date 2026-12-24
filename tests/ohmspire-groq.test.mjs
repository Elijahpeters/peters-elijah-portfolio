import test from 'node:test';
import assert from 'node:assert/strict';
import { ohmspireApi } from '../worker/ohmspire-api.js';

const env={GROQ_API_KEY:'mock-groq',GEMINI_API_KEY:'mock-gemini',OHMSPIRE_BACKOFF_MS:'0',OHMSPIRE_JITTER_MS:'0'};
const part=(type,value,terminals,settings=[])=>({type,ref:null,value,terminals,mpn:null,settings});
const circuit=(parts,extra={})=>({kind:'proposal',message:'A simple circuit.',title:'RC filter',unmodeledDevice:null,requiredMpns:[],transientStopUs:null,timingBindings:[],parts,unsupported:null,...extra});
const rc=circuit([part('vac',1,['IN','0'],[{name:'sineHz',value:500}]),part('resistor',1000,['IN','OUT']),part('capacitor',1e-7,['OUT','0'])]);
const groq=value=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}],usage:{}}));
const gemini=value=>new Response(JSON.stringify({status:'completed',output_text:JSON.stringify(value)}));
const gem={kind:'chat',message:'from the backup'};

async function send(e,replies,body={turns:['500 Hz sine into a 1 kΩ and 100 nF low-pass filter']},path='/_preview/ask'){
 const calls=[],real=globalThis.fetch,quiet=console.log;
 globalThis.fetch=async(url,init)=>{calls.push({url:String(url),body:JSON.parse(init.body),headers:init.headers});return replies.shift()();};
 console.log=()=>{};
 try{
  const res=await ohmspireApi(new Request('https://x.test'+path,{method:'POST',headers:{origin:'https://x.test','sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)}),e);
  const lines=(await res.text()).trim().split('\n').map(JSON.parse);
  return {calls,last:lines.at(-1)};
 }finally{globalThis.fetch=real;console.log=quiet;}
}

test('Groq answers first and its settings list becomes part fields',async()=>{
 const {calls,last}=await send(env,[()=>groq(rc)]);
 assert.equal(calls.length,1);
 assert.match(calls[0].url,/api\.groq\.com/);
 assert.equal(calls[0].headers.authorization,'Bearer mock-groq');
 assert.equal(last.answer.kind,'proposal');
 assert.equal(last.answer.graph.components.find(c=>c.sineHz).sineHz,500);
});

test('the strict schema lists every property as required and closes every object',async()=>{
 const {calls}=await send(env,[()=>groq(rc)]);
 const walk=node=>{
  if(!node||typeof node!=='object')return;
  if(node.properties){assert.equal(node.additionalProperties,false);assert.deepEqual([...node.required].sort(),Object.keys(node.properties).sort());}
  Object.values(node).forEach(walk);
 };
 walk(calls[0].body.response_format.json_schema.schema);
 assert.equal(calls[0].body.response_format.json_schema.strict,true);
});

for(const status of [400,401,413,429,503]){
 test('Gemini takes over when Groq returns '+status,async()=>{
  const fail=()=>new Response('{}',{status,headers:status===429?{'retry-after':'30'}:{}});
  const replies=status===503||status===400?[fail,fail,()=>gemini(gem)]:[fail,()=>gemini(gem)];
  const {calls,last}=await send(env,replies);
  assert.match(calls.at(-1).url,/googleapis/);
  assert.equal(last.answer.message,'from the backup');
 });
}

test('a correction Groq has no tokens left for goes to Gemini',async()=>{
 const broken=circuit([part('vdc',5,['IN','0']),part('resistor',1000,['IN','OUT'])]);
 const fixed={kind:'clarify',message:'What should OUT connect to?'};
 const {calls,last}=await send(env,[()=>groq(broken),()=>new Response('{}',{status:429}),()=>gemini(fixed)]);
 assert.equal(calls.length,3);
 assert.match(calls[2].url,/googleapis/);
 assert.ok(calls[2].body.input.includes('rejectedProposal'));
 assert.equal(last.answer.kind,'clarify');
});

test('the home chat asks Groq first with Gemini as backup, and no Groq key means Gemini only',async()=>{
 const turns={conversation:[{role:'user',text:'hello'}]};
 const home=await send(env,[()=>groq({kind:'chat',message:'Hello there.',brief:null})],turns,'/ohmspire/api/chat');
 assert.match(home.calls[0].url,/api\.groq\.com/);
 assert.equal(home.last.answer.message,'Hello there.');
 const down=await send(env,[()=>new Response('{}',{status:429}),()=>gemini({kind:'chat',message:'from the backup'})],turns,'/ohmspire/api/chat');
 assert.match(down.calls.at(-1).url,/googleapis/);
 assert.equal(down.last.answer.message,'from the backup');
 const plain=await send({GEMINI_API_KEY:'mock'},[()=>gemini(gem)]);
 assert.match(plain.calls[0].url,/googleapis/);
});

test('the provider can be pinned for a comparison',async()=>{
 const only=await send({...env,OHMSPIRE_PROVIDER:'gemini'},[()=>gemini(gem)]);
 assert.match(only.calls[0].url,/googleapis/);
});

test('a part name the user never wrote is dropped, so Studio numbers the part',async()=>{
 const named=circuit([{...part('vdc',9,['IN','0']),ref:'BATTERY'},{...part('resistor',890,['IN','A']),ref:'Rlimit'},{...part('led',0,['A','0']),ref:'LED1'}]);
 const {calls,last}=await send(env,[()=>groq(named)],{turns:['9 V battery, a resistor Rlimit and an LED']});
 assert.equal(calls.length,1);
 assert.deepEqual(last.answer.parts.map(p=>p.ref),['V1','Rlimit','D1']);
});

test('Gemini answers with invented part names are numbered by Studio too',async()=>{
 const p=(type,ref,value,terminals)=>({type,ref,value,terminals});
 const reply={kind:'proposal',message:'A circuit.',title:'LED',parts:[p('vdc','BATTERY',9,['IN','0']),p('resistor','Rlim',890,['IN','A']),p('led','LED1',0,['A','0'])]};
 const {last}=await send({GEMINI_API_KEY:'mock'},[()=>gemini(reply)],{turns:['Light an LED from 9 V']});
 assert.deepEqual(last.answer.parts.map(x=>x.ref),['V1','Rlim','D1']);
});
