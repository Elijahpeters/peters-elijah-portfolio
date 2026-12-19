'use strict';
// Theme and the Settings sheet, the same as the homepage.
{
const root=document.documentElement,dlg=document.getElementById('settings'),cur=document.getElementById('cur');
const label={system:'Following your device',light:'Light theme on',dark:'Dark theme on'};
const storeKey='ohmspire-theme';
function getMode(){let m='system';try{m=localStorage.getItem(storeKey)||'system'}catch{}return label[m]?m:'system'}
function setMode(m,save){if(m==='system')delete root.dataset.theme;else root.dataset.theme=m;if(save){try{localStorage.setItem(storeKey,m)}catch{}}for(const i of document.querySelectorAll('input[name=theme]'))i.checked=i.value===m;if(cur)cur.textContent=label[m]}
setMode(getMode(),false);
addEventListener('pageshow',()=>setMode(getMode(),false));addEventListener('storage',e=>{if(e.key===storeKey||e.key===null)setMode(getMode(),false)});
for(const r of document.querySelectorAll('input[name=theme]'))r.addEventListener('change',()=>setMode(r.value,true));
function closeS(){if(!dlg)return;if(dlg.close)dlg.close();else dlg.removeAttribute('open')}
function openS(){if(!dlg)return;if(dlg.showModal)dlg.showModal();else dlg.setAttribute('open','');document.querySelector('input[name=theme]:checked')?.focus()}
for(const id of ['openS','openS2'])document.getElementById(id)?.addEventListener('click',openS);
document.getElementById('closeS')?.addEventListener('click',closeS);
dlg?.addEventListener('click',e=>{if(e.target===dlg)closeS()});
}

{
/* ask-rules:start */
// Keyword matching only. The AI assistant is not live, so nothing here designs,
// simulates or invents a result; it only points to what Ohmspire already has.
const askRules=[
 {to:'pcb',re:/\b(pcb|printed circuit|footprints?|gerbers?|copper|stack-?up|vias?|board layout|lay ?out|layouts?)\b/i},
 {to:'series-rl',re:/\b(rl|r-l|series rl|rl circuit|l\/r|inductor current|resistor and inductor|inductor and resistor)\b/i},
 {to:'buck',re:/\b(buck|step-?down|dc-?dc|dc to dc)\b/i},
 {to:'bridge',re:/\b(rectifiers?|bridge|ac to dc|ac-dc|full-?wave)\b/i},
 {to:'amplifier',re:/\b(amplifiers?|amp|common[- ]emitter|bjt)\b/i},
 {to:'oscillator',re:/\b(oscillators?|schmitt|astable|square wave|clock)\b/i},
 {to:'motor',re:/\b(motors?|low-?side|mosfet driver)\b/i},
 {to:'logic',re:/\b(and gate|logic gates?|logic|gates?)\b/i},
 {to:'studio',re:/\b(circuits?|schematics?|filters?|resistors?|capacitors?|inductors?|op-?amps?|dividers?|leds?|transistors?|diodes?|voltage|current|simulate|simulation|spice|ngspice|regulators?|converters?|sensors?)\b/i}
];
const askNames={'series-rl':'series RL simulation',buck:'P-channel asynchronous buck',bridge:'full-wave bridge rectifier',amplifier:'common-emitter amplifier',oscillator:'Schmitt-trigger RC oscillator',motor:'low-side DC motor driver',logic:'powered two-input AND gate'};
function matchAsk(text){
 const t=String(text||'').slice(0,300);
 const hits=askRules.filter(r=>r.re.test(t)).map(r=>r.to);
 const example=hits.find(h=>h in askNames)||null;
 if(hits[0]==='pcb')return {kind:'pcb',example};
 if(example)return {kind:'example',example};
 if(hits.includes('studio'))return {kind:'studio',example:null};
 return {kind:'none',example:null};
}
/* ask-rules:end */
// Chat, explicit approval and checked generation.
const $=id=>document.getElementById(id);
const box=$('studio-ask'),go=$('studio-ask-go'),out=$('studio-ask-out'),app=document.querySelector('.studio-app');
if(box&&go&&out&&app){
 const simReason=$('series-unavailable');
 // Natural language still uses the 300-character keyword matcher. The same
 // approval flow also accepts a bounded structured graph + layout.
 box.maxLength=32768;
 let waiting=null, approvedStatus=null, generation=null;
 const sync=()=>{go.disabled=!box.value.trim()};
 const explain=text=>{if(simReason)simReason.textContent=text};
 function withdraw(){
  if(!waiting)return;
  waiting.button.disabled=true;
  waiting.lock();
  waiting.status.textContent='Proposal withdrawn. Send your new request to continue.';
  waiting=null;
  explain('Generate a circuit first');
 }
 const supported='Series RL circuit, buck converter, bridge rectifier, common-emitter amplifier, Schmitt-trigger RC oscillator, low-side DC motor driver, or two-input AND gate';
 const partName={vdc:'DC supply',vac:'AC source',pulse:'pulse source',resistor:'resistor',capacitor:'capacitor',inductor:'inductor',ground:'ground'};
 const units={vdc:'V',resistor:'Ω',capacitor:'F',inductor:'H'};
 const sampleValue={vdc:'31 V',resistor:'39 Ω',capacitor:'10 µF',inductor:'470 µH',vac:'9 V RMS',pulse:'0 to 5 V'};
 function editValue(part,text){
  let value=text.trim().replace(/ +/g,' ');
  // Bare numeric edits retain the proposed unit (and AC/pulse qualifiers).
  // Range and polarity are checked by the schematic and simulation gates.
  if(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)){
   const unit=part.value.slice(part.value.indexOf(' '));
   const prefix=part.type==='pulse'?part.value.replace(/[+-]?\d+(?:\.\d+)? V$/,''):'';
   value=part.type==='pulse'?prefix+value+' V':value+unit;
  }
  value=value.replace(/(^| to )\+/g,'$1').replace(/(^| to )(-?)\./g,(_,prefix,sign)=>prefix+sign+'0.')
   .replace(/(\d)\.(?= )/g,'$1').replace(/ u(?=[VFHΩ](?: |$))/,' µ');
  if(value===part.value)return value;
  if(value.length>24)return null;
  if(Object.hasOwn(units,part.type)){
   return new RegExp(String.raw`^-?\d+(?:\.\d+)? [kmµn]?`+units[part.type]+'$').test(value)?value:null;
  }
  if(part.type==='vac')return /^-?\d{1,9}(?:\.\d{1,8})? m?V (?:peak|RMS)$/.test(value)?value:null;
  if(part.type==='pulse')return /^-?\d{1,9}(?:\.\d{1,8})? to -?\d{1,9}(?:\.\d{1,8})? V$/.test(value)?value:null;
  return null;
 }
 function resetProposal(){
  withdraw();
  if(!approvedStatus)return;
  generation?.clear();
  approvedStatus.textContent='Proposal withdrawn. Send your new request to continue.';
  approvedStatus=null;
 }
 function makeMatch(text){
  if(text.startsWith('{')){
   try{
    if(new TextEncoder().encode(text).length>32768)throw Error();
    const project=JSON.parse(text),graph=project?.graph;
    if(!project?.layout||graph?.schema!==1||typeof graph.title!=='string'||graph.title.length>80||
       !Array.isArray(graph.components)||graph.components.length<2||graph.components.length>24||
       !graph.components.every(p=>p&&typeof p.ref==='string'&&p.ref.length<=24&&typeof p.type==='string'&&
          typeof p.value==='string'&&p.value.length<=24))throw Error();
    return {example:'circuit-project',name:graph.title,structured:text,parts:graph.components.map(({ref,type,value})=>({
     ref,kind:Object.hasOwn(partName,type)?partName[type]:undefined,value
    }))};
   }catch{return null;}
  }
  const match=matchAsk(text);
  const key=match.kind==='example'?match.example:null;
  const row=globalThis.reviewCircuits?.[key]?.project;
  const source=key==='series-rl'?globalThis.studioSeriesRL:row&&{graph:row.design_inputs,layout:row.layout};
  if(!source?.graph)return null;
  return {example:key,source,name:key==='series-rl'?'Series RL circuit':askNames[key],parts:source.graph.components.map(({ref,type,value})=>({
   ref,type,kind:partName[type],value
  }))};
 }
 function send({keepInput=false}={}){
  const text=box.value.trim();
  if(!text)return;
  resetProposal();
  explain('Generate a circuit first');
  const user=document.createElement('p'),reply=document.createElement('div'),message=document.createElement('p');
  user.className='studio-ask-out';message.className='studio-ask-out';
  user.textContent='You: '+(text.startsWith('{')?'Circuit project JSON':text.slice(0,300));
  const proposal=makeMatch(text);
  message.textContent=proposal?'Ohmspire: '+(proposal.structured?'Review the supplied graph for ':'Matched ')+proposal.name+'. Parts and values:':
   text.startsWith('{')?'Ohmspire: Supply a circuit project with a canonical graph and layout, no more than 32 KiB.':
   'Ohmspire: I couldn’t match that request. Today I can match a '+supported+'.';
  if(proposal){
   const list=document.createElement('ul');list.className='studio-ask-out';
   const fields=[];
   for(const part of proposal.parts){
    const item=document.createElement('li');
    const caption=part.ref+(part.kind?' ('+part.kind+')':'')+': ';
    const preview=document.createElement('span');
    preview.textContent=caption+part.value;item.append(preview);
    if(proposal.source&&Object.hasOwn(sampleValue,part.type)){
     const label=document.createElement('label'),input=document.createElement('input');
     label.hidden=true;label.textContent=caption;
     input.type='text';input.value=part.value;input.size=12;input.maxLength=24;
     input.spellcheck=false;input.autocomplete='off';
     label.append(input);item.append(label);
     fields.push({part,preview,label,input});
    }
    list.append(item);
   }
   const card=document.createElement('section'),controls=document.createElement('p'),status=document.createElement('p');
   card.setAttribute('aria-label','Circuit proposal');
   controls.className='studio-ask-out';
   status.className='studio-ask-out';
   status.setAttribute('role','status');
   const button=document.createElement('button');
   button.type='button';
   button.className='button primary studio-approve';
   button.textContent='Approve and generate';
   const edit=document.createElement('button');
   edit.type='button';edit.className='button';edit.textContent='Edit values';
   const hint='Type a number to keep the current unit, or include a different unit. Nothing draws until you approve.';
   if(fields.length)controls.append(edit,' ');
   controls.append(button);
   card.append(message,list,controls,status);
   reply.append(card);
   let editing=false;
   function snapshot(paint){
    const changes=new Map();
    let problem;
    for(const {part,input} of fields){
     const value=editValue(part,input.value);
     if(value===null)problem??='Enter a valid value and unit for '+part.ref+' (for example, '+sampleValue[part.type]+').';
     else if(value!==part.value)changes.set(part.ref,value);
     if(paint)input.setAttribute('aria-invalid',String(value===null));
    }
    if(paint){button.disabled=!!problem;status.textContent=problem??hint;}
    return problem?null:changes;
   }
   const pending={button,status,lock:()=>{
    edit.disabled=true;
    for(const {input} of fields)input.readOnly=true;
   }};
   edit.addEventListener('click',event=>{
    if(!event.isTrusted||waiting!==pending||editing)return;
    editing=true;edit.disabled=true;
    for(const {part,preview,label,input} of fields){
     preview.hidden=true;label.hidden=false;
     input.addEventListener('input',()=>{if(waiting===pending)snapshot(true);});
     input.addEventListener('blur',()=>{
      if(waiting!==pending)return;
      const value=editValue(part,input.value);
      if(value!==null)input.value=value;
     });
    }
    snapshot(true);fields[0].input.focus();
   });
   waiting=pending;
   explain('Approve the circuit first');
   button.addEventListener('click',event=>{
    if(!event.isTrusted||waiting!==pending||button.disabled)return;
    const changes=editing?snapshot(true):new Map();
    if(!changes)return;
    let structured=proposal.structured;
    if(changes.size){
     // Only replace allowed values in the approved example's graph. Do not
     // normalize user-supplied JSON or touch topology, pin roles or layout.
     const {graph,layout}=proposal.source;
     structured=JSON.stringify({graph:{...graph,components:graph.components.map(part=>
      changes.has(part.ref)?{...part,value:changes.get(part.ref)}:part)},layout});
    }
    pending.lock();
    waiting=null;
    button.disabled=true;
    approvedStatus=status;
    // Direct handoff from this trusted, current approval only. A synthetic
    // event, query parameter or example chip cannot start the compiler.
    generation??=globalThis.createStudioGeneration?.(app);
    if(generation)void generation.generate({example:proposal.example,structured,status,button});
    else status.textContent='I couldn’t draw that circuit. The schematic tools didn’t load. Reload to try again.';
   });
  }else reply.append(message);
  out.replaceChildren(user,reply);
  if(!keepInput)box.value='';
  sync();
 }
 go.addEventListener('click',()=>send());
 box.addEventListener('input',()=>{resetProposal();sync()});
 box.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send()}});
 for(const chip of document.querySelectorAll('.studio-chips [data-ask]'))chip.addEventListener('click',()=>{
  box.value=chip.dataset.ask;send({keepInput:true});box.focus();
 });
 sync();

 // Handoff from the homepage/editor uses the same Chat path, never the engine.
 addEventListener('load',()=>{
  const p=new URLSearchParams(location.search),ask=(p.get('ask')||'').slice(0,300),example=p.get('example');
  if(!ask&&!example)return;
  p.delete('ask');p.delete('example');
  const remaining=p.toString();
  history.replaceState(null,'',location.pathname+(remaining?'?'+remaining:'')+location.hash);
  box.value=ask||(example==='series-rl'?'series RL circuit':Object.hasOwn(askNames,example)?askNames[example]:'');
  send({keepInput:true});
 });
}

{
const app=document.querySelector('.studio-app'),card=$('simcard'),runBtn=$('series-run'),pill=document.querySelector('#workbar .pill');
// Connect the approved simulator presentation to the visitor run state or legacy QA controls.
if(app&&card&&runBtn){
 const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
 // Simulator card: opens on Simulate and replays the samples ngspice really computed.
 const T=$('sim-t'),I=$('sim-i'),N=$('sim-n'),OF=$('sim-of'),line=$('sim-line'),msg=$('sim-msg'),st=$('sim-state');
 let anim=0;
 function cardState(s,label,text){card.dataset.state=s;st.textContent=label;if(text!==undefined)msg.textContent=text;}
 function reset(){cancelAnimationFrame(anim);line.setAttribute('points','');T.textContent='0.0';I.textContent='0.000';N.textContent='0';OF.textContent='/ 0';}
 runBtn.addEventListener('click',event=>{
  if(runBtn.disabled||runBtn.inert||(!pill&&!event.isTrusted))return;
  reset();card.hidden=false;card.classList.remove('pop');void card.offsetWidth;card.classList.add('pop');
  cardState('running','Running','Simulation running, please wait…');
 });
 document.addEventListener('simulation:completed',e=>{
  const out=e.detail,pts=out.points,total=pts.length;
  const result=$('series-results');
  const isCurrent=()=>app.dataset.integrity==='valid'&&app.dataset.revision===out.revision&&
   result.dataset.revision===out.revision&&Number.isSafeInteger(out.runId)&&result.dataset.runId===String(out.runId);
  if(!total||!isCurrent())return;
  const view=out.view??studioSimulationDisplay(out.profileId);
  const min=view.min??0,range=view.max-min||1;
  const chart=$('sim-chart'),axes=chart.querySelectorAll('text');
  chart.setAttribute('aria-label',view.quantity+' over time ('+view.unit+')');
  axes[0].textContent=Number((view.max*view.valueScale).toPrecision(4)).toString();
  axes[1].textContent=Number((min*view.valueScale).toPrecision(4)).toString();
  axes[2].textContent=String(view.end*view.timeScale)+' '+view.timeUnit;
  T.nextElementSibling.textContent=view.timeUnit;
  I.nextElementSibling.textContent=view.unit;
  I.closest('div').querySelector('span').textContent=view.unit==='V'?'Voltage':'Current';
  const xy=([t,i])=>(30+362*t/view.end).toFixed(1)+','+(135-125*(i-min)/range).toFixed(1);
  card.hidden=false;OF.textContent='/ '+total;
  cardState('replay','Running','Simulation running, please wait… showing the samples ngspice computed, in order.');
  const dur=still?0:2400,t0=performance.now();
  const step=now=>{
   if(!isCurrent())return;
   const k=dur?Math.min(total,Math.max(1,Math.round(total*(now-t0)/dur))):total;
   const p=pts[k-1];
   T.textContent=(view.timeScale*p[0]).toFixed(1);I.textContent=(view.valueScale*p[1]).toFixed(3);N.textContent=String(k);
   line.setAttribute('points',pts.slice(0,k).map(xy).join(' '));
   if(k<total){anim=requestAnimationFrame(step);return;}
   cardState('done','Complete',out.version+' computed '+total+' samples in this browser in '+Math.round(out.solveMs)+' ms. A finished run isn’t a pass/fail check.'+(view.note?' '+view.note:''));
  };
  cancelAnimationFrame(anim);anim=requestAnimationFrame(step);
 });
 document.addEventListener('simulation:reset',()=>{
  reset();card.hidden=true;cardState('idle','Idle','Press Simulate to run the circuit.');
 });
 document.addEventListener('simulation:unavailable',()=>{
  reset();card.hidden=false;cardState('failed','Failed',$('series-status').textContent);
 });
 document.addEventListener('simulation:unsupported',()=>{reset();card.hidden=false;cardState('na','Not available','Simulation isn’t available for this circuit yet.');});
 document.addEventListener('simulation:loading',()=>{reset();card.hidden=false;cardState('na','Loading','The simulator is still loading in your browser. Try again in a moment.');});
 if(!pill)app.addEventListener('studio:simulation-state',event=>{
  const {phase,message}=event.detail;
  if(phase==='failed'||phase==='startup_failed'){reset();card.hidden=false;cardState('failed','Failed',message);}
  if(phase==='not_run'){reset();card.hidden=false;cardState('idle','Cancelled',message);}
 });
 if(pill)new MutationObserver(()=>{
  const r=pill.dataset.run;
  if(r==='failed'&&card.dataset.state==='running')cardState('failed','Failed',$('series-status').textContent||'The simulation failed. No result is shown.');
  if(r==='not_run'&&card.dataset.state==='running')cardState('idle','Cancelled','Simulation cancelled. No result is shown.');
 }).observe(pill,{attributes:true,attributeFilter:['data-run']});

}
}

// Editor page: the same honest matching. Editing isn't switched on, so this never claims to change anything.
{
 const ebox=document.getElementById('editor-ask'),ego=document.getElementById('editor-ask-go'),eout=document.getElementById('editor-ask-out');
 if(ebox&&ego&&eout){
  const esync=()=>{ego.disabled=!ebox.value.trim()};
  function esend(){
   const text=ebox.value.trim();if(!text)return;
   const m=matchAsk(text);eout.replaceChildren();
   const add=t=>eout.append(document.createTextNode(t));
   add('Editing isn’t switched on yet, so Ohmspire can’t change a schematic here. ');
   if(m.example){const a=document.createElement('a');a.href='../?ask='+encodeURIComponent(text);a.textContent='Draw the '+askNames[m.example]+' in Circuit Studio';add('It can still ');eout.append(a);add(' instead.');}
   else add(m.kind==='pcb'?'PCB Studio is coming later too.':'You can ask Circuit Studio for a series RL circuit, a buck converter or a bridge rectifier.');
  }
  ego.addEventListener('click',esend);ebox.addEventListener('input',esync);
  ebox.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();esend()}});
  esync();
 }
}
}

/* feedback:start */
{
const fdlg=document.getElementById('feedback'),fopen=document.getElementById('openF');
if(fdlg&&fopen){
 // FormSubmit delivers the message by email. Nothing is stored on this site.
 const feedbackUrl='https://formsubmit.co/ajax/42c4ec36902d87fd758ad1b45c01fd35';
 const msg=document.getElementById('fb-msg'),em=document.getElementById('fb-email'),hp=document.getElementById('fb-website'),send=document.getElementById('fb-send'),lbl=document.getElementById('fb-label'),st=document.getElementById('fb-status');
 // FormSubmit sends the email before it answers, which can take a while, so wait up to a minute for its answer
 const waitMs=60000;
 let opened=0,state='idle',count=0;
 const fsync=()=>{send.dataset.state=state;send.disabled=state!=='idle'||msg.value.trim().length<3;};
 const setLabel=t=>{lbl.textContent=t};
 const clearNote=()=>{st.textContent='';delete st.dataset.state;};
 const note=(kind,t)=>{st.dataset.state=kind;st.textContent=t;};
 const failed=t=>{state='idle';setLabel('Try again');note('err',t);fsync();};
 const done=()=>{state='sent';setLabel('Sent');clearNote();msg.value='';em.value='';fsync();};
 const fclose=()=>{if(fdlg.close)fdlg.close();else fdlg.removeAttribute('open')};
 fopen.addEventListener('click',()=>{opened=Date.now();if(state!=='sending'){state='idle';setLabel('Send');clearNote();}fsync();if(fdlg.showModal)fdlg.showModal();else fdlg.setAttribute('open','');msg.focus();});
 document.getElementById('closeF').addEventListener('click',fclose);
 fdlg.addEventListener('click',e=>{if(e.target===fdlg)fclose()});
 msg.addEventListener('input',()=>{if(state==='sent'){state='idle';setLabel('Send');clearNote();}fsync();});
 send.addEventListener('click',async()=>{
  const text=msg.value.trim(),reply=em.value.trim();
  if(state!=='idle'||text.length<3)return;
  if(text.length>2000){note('err','Keep the message under 2,000 characters.');return;}
  if(reply&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(reply)){note('err','That email address doesn’t look right.');return;}
  // spam checks: a hidden field people never fill, a box sent too fast to be typed, and a cap per visit
  if(hp.value||Date.now()-opened<1500){done();return;}
  if(count>=3){note('err','Thanks, we’ve got your messages. Please try again later.');return;}
  state='sending';setLabel('Sending…');clearNote();fsync();
  const ctl=typeof AbortController==='function'?new AbortController():null;
  let timer=0;
  const late=new Promise((_,no)=>{timer=setTimeout(()=>{if(ctl)ctl.abort();no(new Error('late'))},waitMs)});
  try{
   const r=await Promise.race([fetch(feedbackUrl,{method:'POST',referrerPolicy:'origin',signal:ctl?ctl.signal:undefined,headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({message:text,email:reply||'not given',page:location.pathname,_subject:'Ohmspire feedback',_template:'box',_captcha:'false',_honey:''})}),late]);
   const raw=await Promise.race([r.text(),late]);
   let d={};try{d=JSON.parse(raw)}catch{}
   if(r.ok&&String(d.success)==='true'){count++;done();}
   else if(/activat/i.test(String(d.message||''))){failed('Feedback is being switched on. Please try again a little later.');}
   else{failed('The message couldn’t be sent just now. Please try again.'+(r.status?' (code '+r.status+')':''));}
  }catch(e){
   if(e&&(e.message==='late'||e.name==='AbortError'))failed('The mail service didn’t answer. Please try again.');
   else failed('The message couldn’t be sent. Check your connection and try again.');
  }finally{clearTimeout(timer);}
 });
 fsync();
}
}
/* feedback:end */
