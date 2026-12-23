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
async function ask(turns,previousProposal,signal,{onProgress,home=false,studioContext}={}){
  const timer=new AbortController(), stop=()=>timer.abort();
  const timeout=setTimeout(stop,100000);
  signal?.addEventListener('abort',stop,{once:true});
  try{
    const response=await fetch(home?'/ohmspire/api/chat':'/_preview/ask',{method:'POST',credentials:'same-origin',redirect:'error',
      headers:{'content-type':'application/json'},body:JSON.stringify(home?{conversation:turns}:{turns,previousProposal,...(studioContext?{studioContext}:{})}),signal:timer.signal});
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
