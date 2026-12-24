'use strict';
// Ohmspire design assistant. On the private preview Worker it is always on. On
// any other site it turns on only once that site's Worker says it is set up
// (GET /_preview/ask answers {"ready":true}); until then, or if it never does,
// the chat keeps its keyword matcher. An answer is a proposal only: approval,
// drawing, the integrity gate and the solver still run on the visitor's page.
{
const previewHost='ohmspire-gemini-preview.peterselijah11.workers.dev';
const kinds=new Set(['chat','clarify','proposal','unsupported']);
const stages=new Set(['reading','designing','waiting','checking']);
const onStudio=()=>location.protocol==='https:'&&location.pathname.startsWith('/ohmspire/circuit-studio/');
const onHome=()=>/^\/ohmspire\/$/.test(location.pathname);
let ready=onStudio()&&location.hostname===previewHost;
function available(){return ready;}
function checked(body,home){
  if(home){
    if(!['chat','pcb','circuit'].includes(body?.kind)||typeof body.message!=='string'||!body.message.trim()||body.message.length>700||
      (body.kind==='circuit'&&(typeof body.brief!=='string'||!body.brief.trim()||body.brief.length>2000)))throw Error('the answer was not in the expected form');
    return body;
  }
  if(!kinds.has(body?.kind)||typeof body.message!=='string'||!body.message.trim()||body.message.length>(body.kind==='chat'?1600:700))throw Error('the answer was not in the expected form');
  if(body.kind==='proposal'&&(!body.graph||!Array.isArray(body.graph.components)))throw Error('the proposal had no circuit');
  return body;
}
// The Worker streams one JSON object per line: progress stages as the work
// really happens, then the answer or an error.
async function ask(turns,previousProposal,signal,{onProgress,home=false,studioContext,measured}={}){
  const timer=new AbortController(), stop=()=>timer.abort();
  const timeout=setTimeout(stop,100000);
  signal?.addEventListener('abort',stop,{once:true});
  try{
    const response=await fetch(home?'/ohmspire/api/chat':'/_preview/ask',{method:'POST',credentials:'same-origin',redirect:'error',
      headers:{'content-type':'application/json'},body:JSON.stringify(home?{conversation:turns}:{turns,previousProposal,...(studioContext?{studioContext}:{}),...(measured?{measured}:{})}),signal:timer.signal});
    if(!/ndjson/.test(response.headers.get('content-type')||'')){
      const text=await response.text();
      if(text.length>200000)throw Error('the answer was too large');
      let body;
      try{body=JSON.parse(text);}catch{throw Error('the answer was not readable');}
      if(!response.ok)throw Error(typeof body?.error==='string'?body.error.slice(0,300).replace(/\.$/,''):'request failed');
      return checked(body,home);
    }
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let buffer='',size=0,last=null;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>250000)throw Error('the answer was too large');
      buffer+=decoder.decode(value,{stream:true});
      for(let i;(i=buffer.indexOf('\n'))>=0;){
        const line=buffer.slice(0,i).trim();buffer=buffer.slice(i+1);
        if(!line)continue;
        let item;
        try{item=JSON.parse(line);}catch{throw Error('the answer was not readable');}
        if(typeof item?.progress==='string'){if(stages.has(item.progress))onProgress?.(item.progress);}
        else last=item;
      }
    }
    if(!last)throw Error('the answer stopped early');
    if(typeof last.error==='string')throw Error(last.error.slice(0,300).replace(/\.$/,''));
    return checked(last.answer,home);
  }catch(err){
    if(signal?.aborted){const e=new Error('Cancelled');e.name='AbortError';throw e;}
    throw err?.name==='AbortError'?Error('it took too long'):err;
  }finally{clearTimeout(timeout);signal?.removeEventListener('abort',stop);}
}
const whenReady=()=>readiness;
// Who made Ohmspire is a fixed fact, so it is answered here, the same every time and
// with no AI call. Only questions about Ohmspire itself match, not about a circuit.
const ownerText='Ohmspire AI was created by Elijah Peters, who owns it and builds it. I help you design circuits, draw them and simulate them. Tell me what you would like to build.';
function ownerReply(text){
  const t=String(text??'').toLowerCase().replace(/[’']/g,"'").replace(/\s+/g,' ').trim();
  if(t.length>160)return null;
  const about="(?:you|u|ya|yourself|ohmspire(?: ai)?|this (?:ai|assistant|bot|app|website|site|tool))";
  const verb='(?:own(?:s|ed)?|made|make[s]?|create[sd]?|built|build[s]?|develop(?:s|ed)?|design(?:s|ed)?|program(?:med|s)?|founded|invented|is behind)';
  const role='(?:owner|creator|maker|developer|founder|author|builder|designer|inventor|boss)';
  return new RegExp('\\bwho(?: is|\'s| are|\'re)?(?: the)? '+role+' of '+about+'\\b').test(t)||
    new RegExp('\\bwho(?: (?:is|was|has|really|actually|exactly))? '+verb+' '+about+'\\b').test(t)||
    new RegExp('\\b(?:who|what)(?: is|\'s| are|s) (?:your|ohmspire\'s) '+role+'\\b').test(t)||
    new RegExp('\\b(?:tell me about|do you know) (?:your|ohmspire\'s) '+role+'\\b').test(t)||
    /^(?:who are you|who r u|who are u|what are you)\??$/.test(t)?ownerText:null;
}
globalThis.ohmspireAssistant=Object.freeze({available,ask,whenReady,ownerReply});
// When the chat really is connected to Ohmspire, say that instead of the
// public page's note.
function connected(){
  const note=document.querySelector('.studio-info .studio-ask-note');
  if(note)note.textContent='Ohmspire reads your request and proposes a circuit. Nothing is drawn until you approve it. The integrity gate then checks the drawing, and Simulate unlocks only if that check passes. You can also paste a SPICE netlist.';
}
let readiness=Promise.resolve(ready);
if(ready)connected();
else if(onStudio()||onHome()){
  readiness=fetch('/_preview/ask',{method:'GET',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(5000),headers:{accept:'application/json'}})
    .then(r=>r.ok&&/json/.test(r.headers.get('content-type')||'')?r.json():null)
    .then(body=>{if(body?.ready===true){ready=true;connected();}return ready;})
    .catch(()=>false);
}
}

// Compares a proposed circuit's simulated behaviour with what the request asked
// for. Only circuits that make their own timing are judged: with a sine or pulse
// source, a stated frequency describes the input, not something to measure.
{
const maxStopUs=5000000;
function targets(text){
  const t=String(text??'');
  let hz=null,duty=null,m;
  if((m=t.match(/(\d+(?:\.\d+)?)\s*(k?)Hz\b/i)))hz=Number(m[1])*(m[2]?1000:1);
  else if((m=t.match(/\bevery\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)\b/i)))hz=1/Number(m[1]);
  else if(/\b(?:once (?:a|per) second|every second)\b/i.test(t))hz=1;
  else if(/\btwice (?:a|per) second\b/i.test(t))hz=2;
  if((m=t.match(/(\d{1,2})\s*%\s*duty/i)??t.match(/duty(?:\s*cycle)?\s*(?:of|=|:|at)?\s*(?:about|around|roughly)?\s*(\d{1,2})\s*%/i)))duty=Number(m[1]);
  if(!(hz>0))hz=null;
  return hz===null&&duty===null?null:{hz,duty};
}
function stopFor(graph,want){
  if(!want?.hz||(graph.components??[]).some(p=>p.type==='vac'||p.type==='pulse'))return null;
  return Math.max(20,Math.min(maxStopUs,Math.ceil(4/want.hz*1e6)));
}
// Frequency and duty of one two-level signal, or null if it isn't one.
function cycle(time,v){
  let lo=Infinity,hi=-Infinity;
  for(const x of v){if(x<lo)lo=x;if(x>hi)hi=x;}
  const swing=hi-lo;
  if(!(swing>=1))return null;
  let flat=0;
  for(const x of v)if(x<lo+.2*swing||x>hi-.2*swing)flat++;
  if(flat/v.length<.85)return null;
  const rises=[],falls=[];
  let high=v[0]>lo+swing/2;
  for(let i=1;i<v.length;i++){
    if(!high&&v[i]>lo+.6*swing){high=true;rises.push(time[i]);}
    else if(high&&v[i]<lo+.4*swing){high=false;falls.push(time[i]);}
  }
  if(rises.length<2)return null;
  const a=rises.at(-2),b=rises.at(-1),fall=falls.find(f=>f>a&&f<b);
  if(fall===undefined)return null;
  return {hz:1/(b-a),duty:100*(fall-a)/(b-a),swing};
}
// null: matches, or cannot be judged. Otherwise what was measured.
function judge(want,probe,stopUs){
  if(!want||!probe?.time?.length||!probe.nodes?.length)return null;
  const found=probe.nodes.map(v=>cycle(probe.time,v)).filter(Boolean);
  if(!found.length)return want.hz&&stopUs/1e6>=3/want.hz?{hz:0,duty:null}:null;
  const off=c=>(want.hz?Math.abs(c.hz-want.hz)/want.hz/.25:0)+(want.duty!==null?Math.abs(c.duty-want.duty)/8:0);
  if(found.some(c=>(!want.hz||Math.abs(c.hz-want.hz)<=.25*want.hz)&&(want.duty===null||Math.abs(c.duty-want.duty)<=8)))return null;
  const best=found.sort((a,b)=>off(a)-off(b)||b.swing-a.swing)[0];
  return {hz:Number(best.hz.toPrecision(3)),duty:Math.round(best.duty)};
}
// Runs the circuit once in the same browser solver the Simulate button uses.
// The node voltages out of a solver result.
function nodesOf(profile,probe){
  const set=profile.probes;
  if(!set||!probe)return null;
  return {time:probe.time,nodes:Object.values(set.nets).map(i=>probe.columns[set.list[i].name]).filter(Boolean)};
}
function run(graph,signal){
  return new Promise(resolve=>{
    let worker,timer;
    const done=out=>{clearTimeout(timer);worker?.terminate();signal?.removeEventListener('abort',stop);resolve(out);};
    const stop=()=>done(null);
    try{
      const profile=globalThis.resolveStudioSimulation(graph);
      if(!profile)return done(null);
      worker=new Worker(new URL('./series-worker.js',base));
      timer=setTimeout(stop,12000);
      signal?.addEventListener('abort',stop,{once:true});
      worker.onerror=stop;
      worker.onmessage=async({data})=>{
        if(data.fatal||data.error)return done(null);
        if(!data.ready)return done(nodesOf(profile,data.probe));
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(profile.makeDeck()));
        const deckHash=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
        worker.postMessage({graph,revision:'0'.repeat(64),runId:1,profileId:profile.id,deckHash});
      };
    }catch{done(null);}
  });
}
// A proposal that should switch at a stated rate or duty is simulated before it is
// shown. A miss goes back to the assistant, twice at most; what still misses is said.
async function hold(text,answer,{parse,run:solve,again,signal,onCheck}){
  const want=answer.kind==='proposal'&&targets(text);
  if(!want)return answer;
  const measure=async proposal=>{
    try{
      const stop=stopFor(parse(proposal.graph),want);
      if(stop===null)return null;
      // Long enough to show the behaviour, unless the request set a run length.
      const given=proposal.graph.transientStopUs;
      if(given===undefined)proposal.graph.transientStopUs=stop;
      onCheck?.();
      const probe=await solve(parse(proposal.graph),signal);
      if(!probe){if(given===undefined)delete proposal.graph.transientStopUs;return null;}
      return judge(want,probe,proposal.graph.transientStopUs);
    }catch{return null;}
  };
  const lacks=a=>a.message.includes('Not in this circuit');
  let miss=await measure(answer);
  for(let round=0;round<2&&miss&&!signal?.aborted;round++){
    let next;
    try{next=await again({title:answer.title,parts:answer.parts},{...miss,wantHz:want.hz,wantDuty:want.duty});}
    catch(err){if(err?.name==='AbortError')throw err;break;}
    // A correction may not cost a requested part.
    if(next.kind!=='proposal'||lacks(next)&&!lacks(answer))break;
    answer=next;miss=await measure(answer);
  }
  if(!miss)return answer;
  const asked=[want.hz?want.hz+' Hz':'',want.duty!==null?want.duty+' % duty':''].filter(Boolean).join(' and ');
  return {...answer,message:answer.message+' In simulation '+words(miss)+'; you asked for '+asked+'.'};
}
const base=globalThis.document?.currentScript?.src??'http://localhost/';
const words=m=>m.hz===0?'nothing in it switches on and off':'it switches at '+m.hz+' Hz with '+m.duty+' % duty';
globalThis.ohmspireRequestCheck=Object.freeze({targets,stopFor,cycle,judge,run,words,nodesOf,hold,maxStopUs});
}
