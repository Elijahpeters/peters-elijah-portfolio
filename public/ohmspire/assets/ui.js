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
// Circuit Studio flow. Every step shown is a step the page really takes:
// read the words, match them to a circuit Ohmspire already has, run the
// connection check, then draw. Nothing here designs a circuit or invents numbers.
const $=id=>document.getElementById(id);
const box=$('studio-ask'),go=$('studio-ask-go'),out=$('studio-ask-out'),think=$('think'),app=document.querySelector('.studio-app');
if(box&&go&&out&&think&&app){
 const panel=$('panel'),nameEl=$('circuit-name'),emptyText=$('panel-empty-text'),schem=$('schematic'),picker=$('fixture'),loadRL=$('series-load'),runBtn=$('series-run'),pill=document.querySelector('#workbar .pill'),card=$('simcard');
 const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const wait=ms=>new Promise(r=>setTimeout(r,still?0:ms));
 let busy=false,token=0;
 const sync=()=>{go.disabled=busy||!box.value.trim()};
 const say=t=>{out.textContent=t};
 function stage(s){panel.dataset.stage=s;app.dataset.stage=s;runBtn.inert=s!=='shown';}
 function steps(list){think.replaceChildren();think.hidden=false;return list.map(t=>{const li=document.createElement('li');li.textContent=t;think.append(li);return li;});}
 function mark(li,state,text){li.dataset.state=state;if(text)li.textContent=text;}
 function settle(){return new Promise(resolve=>{
  let seen=false;
  const done=v=>{mo.disconnect();clearTimeout(t);resolve(v)};
  const mo=new MutationObserver(()=>{const v=app.dataset.integrity;if(v==='checking')seen=true;else if(seen&&(v==='valid'||v==='invalid'))done(v);});
  mo.observe(app,{attributes:true,attributeFilter:['data-integrity']});
  const t=setTimeout(()=>done(app.dataset.integrity==='valid'?'valid':'timeout'),20000);
 });}
 function open(example){
  if(example==='series-rl'){loadRL.click();return true}
  if(![...picker.options].some(o=>o.value===example))return false;
  picker.value=example;picker.dispatchEvent(new Event('change'));return true;
 }
 function finish(){busy=false;sync();}
 async function run(text){
  const my=++token;busy=true;sync();say('');card.hidden=true;
  if(panel.dataset.stage!=='shown'){stage('empty');emptyText.textContent='Working on your request…';}
  const [s1,s2,s3,s4]=steps(['Reading your request','Matching it to circuits Ohmspire has','Checking the schematic’s connections','Drawing schematic']);
  mark(s1,'active');await wait(450);if(my!==token)return;mark(s1,'done');
  mark(s2,'active');await wait(600);if(my!==token)return;
  const m=matchAsk(text);
  if(!m.example){
   mark(s2,'stop',m.kind==='pcb'?'PCB Studio is coming later':'No matching circuit yet');s3.remove();s4.remove();
   say(m.kind==='pcb'?'PCB Studio is coming later, so Ohmspire can’t lay out a board yet. Ask for a circuit instead, like a series RL circuit or a buck converter.':m.kind==='studio'?'There’s no ready-made circuit for that yet. Try a series RL circuit, a buck converter, a bridge rectifier, an amplifier, an oscillator, a motor driver or a logic gate.':'The AI assistant isn’t live yet, so it can’t design from a description. Try a series RL circuit, a buck converter or a bridge rectifier.');
   if(panel.dataset.stage!=='shown')emptyText.textContent='Describe a circuit on the left and Ohmspire will draw it here.';
   finish();return;
  }
  mark(s2,'done','Matched: '+askNames[m.example]);
  mark(s3,'active');stage('working');nameEl.textContent='';emptyText.textContent='Checking the schematic’s connections…';
  const settled=settle();
  if(!open(m.example)){mark(s3,'stop','That circuit isn’t available here');s4.remove();stage('empty');finish();return;}
  const v=await settled;if(my!==token)return;
  if(v!=='valid'){
   mark(s3,'stop','The schematic didn’t pass the connection check');s4.remove();stage('empty');
   emptyText.textContent='Ohmspire only shows schematics that pass its connection check.';
   say('That schematic didn’t pass the check, so it isn’t shown. Try again or ask for another circuit.');finish();return;
  }
  mark(s3,'done');mark(s4,'active');
  schem.classList.remove('flow-draw');void schem.offsetWidth;schem.classList.add('flow-draw');stage('drawing');
  await wait(1900);if(my!==token)return;
  mark(s4,'done','Schematic drawn');
  nameEl.textContent=document.querySelector('#workbar b').textContent;stage('shown');
  const next=pill.dataset.run==='schematic_only'?'Simulation isn’t available for this circuit.':'Press Simulate to run it.';
  say((m.kind==='pcb'?'PCB Studio is coming later, so here is the schematic for the '+askNames[m.example]+'.':'Schematic ready.')+' '+next);
  finish();
 }
 function send(){const t=box.value.trim();if(t&&!busy)run(t);}
 go.addEventListener('click',send);
 box.addEventListener('input',sync);
 box.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send()}});
 for(const c of document.querySelectorAll('.studio-chips [data-ask]'))c.addEventListener('click',()=>{if(busy)return;box.value=c.dataset.ask;sync();send();});
 stage('empty');sync();

 // Simulator card: opens on Simulate and replays the samples ngspice really computed.
 const T=$('sim-t'),I=$('sim-i'),N=$('sim-n'),OF=$('sim-of'),line=$('sim-line'),msg=$('sim-msg'),st=$('sim-state');
 let anim=0;
 function cardState(s,label,text){card.dataset.state=s;st.textContent=label;if(text!==undefined)msg.textContent=text;}
 function reset(){cancelAnimationFrame(anim);line.setAttribute('points','');T.textContent='0.0';I.textContent='0.000';N.textContent='0';OF.textContent='/ 0';}
 runBtn.addEventListener('click',()=>{
  if(runBtn.disabled||runBtn.inert)return;
  reset();card.hidden=false;card.classList.remove('pop');void card.offsetWidth;card.classList.add('pop');
  cardState('running','Running','Simulation running, please wait…');
 });
 const xy=([t,i])=>(30+362*t/1e-4).toFixed(1)+','+(135-125*i/0.16).toFixed(1);
 document.addEventListener('simulation:completed',e=>{
  const out=e.detail,pts=out.points,total=pts.length;
  const result=$('series-results');
  const isCurrent=()=>app.dataset.integrity==='valid'&&app.dataset.revision===out.revision&&
   result.dataset.revision===out.revision&&Number.isSafeInteger(out.runId)&&result.dataset.runId===String(out.runId);
  if(!total||!isCurrent())return;
  card.hidden=false;OF.textContent='/ '+total;
  cardState('replay','Running','Simulation running, please wait… showing the samples ngspice computed, in order.');
  const dur=still?0:2400,t0=performance.now();
  const step=now=>{
   if(!isCurrent())return;
   const k=dur?Math.min(total,Math.max(1,Math.round(total*(now-t0)/dur))):total;
   const p=pts[k-1];
   T.textContent=(1e6*p[0]).toFixed(1);I.textContent=(1e3*p[1]).toFixed(3);N.textContent=String(k);
   line.setAttribute('points',pts.slice(0,k).map(xy).join(' '));
   if(k<total){anim=requestAnimationFrame(step);return;}
   cardState('done','Complete',out.version+' computed '+total+' samples in this browser in '+Math.round(out.solveMs)+' ms. A finished run isn’t a pass/fail check.');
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
 new MutationObserver(()=>{
  const r=pill.dataset.run;
  if(r==='failed'&&card.dataset.state==='running')cardState('failed','Failed',$('series-status').textContent||'The simulation failed. No result is shown.');
  if(r==='not_run'&&card.dataset.state==='running')cardState('idle','Cancelled','Simulation cancelled. No result is shown.');
 }).observe(pill,{attributes:true,attributeFilter:['data-run']});

 // a request handed over from the homepage
 addEventListener('load',()=>{
  const p=new URLSearchParams(location.search),ask=(p.get('ask')||'').slice(0,300),example=p.get('example');
  if(!ask&&!example)return;
  history.replaceState(null,'',location.pathname);
  box.value=ask||(example in askNames?askNames[example]:'');sync();send();
 });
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
