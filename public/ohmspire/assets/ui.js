'use strict';
// Theme and the Settings sheet, the same as the homepage.
{
const root=document.documentElement,dlg=document.getElementById('settings'),cur=document.getElementById('cur');
const label={system:'Following your device',light:'Light theme on',dark:'Dark theme on'};
const storeKey='ohmspire-theme';
// Dark is the default look; Light and Follow device stay in Settings for anyone who picks them.
function getMode(){let m='dark';try{m=localStorage.getItem(storeKey)||'dark'}catch{}return label[m]?m:'dark'}
function setMode(m,save){root.dataset.theme=m;if(save){try{localStorage.setItem(storeKey,m)}catch{}}for(const i of document.querySelectorAll('input[name=theme]'))i.checked=i.value===m;if(cur)cur.textContent=label[m]}
setMode(getMode(),false);
addEventListener('pageshow',()=>setMode(getMode(),false));addEventListener('storage',e=>{if(e.key===storeKey||e.key===null)setMode(getMode(),false)});
for(const r of document.querySelectorAll('input[name=theme]'))r.addEventListener('change',()=>setMode(r.value,true));
function closeS(){if(!dlg)return;if(dlg.close)dlg.close();else dlg.removeAttribute('open')}
function openS(){if(!dlg)return;if(dlg.showModal)dlg.showModal();else dlg.setAttribute('open','');document.querySelector('input[name=theme]:checked')?.focus()}
for(const id of ['openS','openS2'])document.getElementById(id)?.addEventListener('click',openS);
// The Studio icon bar has its own Feedback button; it opens the same feedback box.
document.getElementById('openF2')?.addEventListener('click',()=>document.getElementById('openF')?.click());
// Circuit Studio: on wide or sideways screens the icon bar is a slim strip on the left
// or right edge that folds down to one small button and remembers both choices.
{const rail=document.querySelector('.tabs');
if(rail&&document.querySelector('.studio-app')&&typeof rail.append==='function'){
 const key='ohmspire-rail-folded',root=document.documentElement,flip=document.createElement('button');
 flip.type='button';flip.className='tb rail-flip';
 const paint=on=>{root.classList.toggle('rail-folded',on);flip.setAttribute('aria-expanded',String(!on));
  flip.setAttribute('aria-label',on?'Show menu':'Hide menu');
  flip.innerHTML=on?'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Menu</span>'
   :'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(root.classList.contains('rail-right')?'M9 6l6 6-6 6':'M15 6l-6 6 6 6')+'"/></svg>';};
 let folded=false;try{folded=localStorage.getItem(key)==='1';}catch{}
 paint(folded);
 flip.addEventListener('click',()=>{folded=!folded;paint(folded);try{localStorage.setItem(key,folded?'1':'0');}catch{}});
 // The strip can sit on the left or the right edge. Drag the grip to the other
 // side, or tap it, and the choice is remembered.
 const sideKey='ohmspire-rail-side',grip=document.createElement('button');
 grip.type='button';grip.className='tb rail-grip';
 grip.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';
 let side='left';try{if(localStorage.getItem(sideKey)==='right')side='right';}catch{}
 const place=(s,save)=>{side=s;root.classList.toggle('rail-right',s==='right');
  const other=s==='right'?'left':'right';grip.setAttribute('aria-label','Move menu to the '+other);
  if(save){try{localStorage.setItem(sideKey,s);}catch{}}paint(folded);};
 place(side,false);
 // Up and down: the strip keeps the height you drop it at (as a share of the
 // screen), stays clear of the top bar and on screen, and the arrow keys move it too.
 const yKey='ohmspire-rail-y',railMode=matchMedia('(min-width:1001px),(orientation:landscape) and (max-height:600px)');
 let yFrac=null;try{const v=parseFloat(localStorage.getItem(yKey));if(v>=0&&v<=1)yFrac=v;}catch{}
 const clampY=c=>{const h=rail.offsetHeight||0,top=72+h/2,bottom=innerHeight-12-h/2;return bottom<top?innerHeight/2:Math.min(bottom,Math.max(top,c));};
 const placeY=()=>{if(!railMode.matches||folded||yFrac===null){rail.style.top='';return;}rail.style.top=clampY(yFrac*innerHeight)+'px';};
 const saveY=c=>{yFrac=Math.round(clampY(c)/innerHeight*1000)/1000;try{localStorage.setItem(yKey,String(yFrac));}catch{}placeY();};
 const centreY=()=>{const r=rail.getBoundingClientRect();return r.top+r.height/2;};
 placeY();addEventListener('resize',placeY);railMode.addEventListener?.('change',placeY);
 flip.addEventListener('click',placeY);
 grip.addEventListener('keydown',e=>{if(!railMode.matches)return;
  const step=e.key==='ArrowUp'?-40:e.key==='ArrowDown'?40:0;
  if(step){e.preventDefault();saveY(centreY()+step);}
  else if(e.key==='Home'){e.preventDefault();yFrac=null;try{localStorage.removeItem(yKey);}catch{}placeY();}});
 let drag=null;
 grip.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,c:centreY(),id:e.pointerId,moved:false};grip.setPointerCapture?.(e.pointerId);});
 grip.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.moved&&Math.hypot(dx,dy)<8)return;drag.moved=true;root.classList.add('rail-dragging');rail.style.transform='translate('+dx+'px,calc(-50% + '+dy+'px))';});
 const drop=e=>{if(!drag||e.pointerId!==drag.id)return;const {moved,c,y}=drag;drag=null;
  root.classList.remove('rail-dragging');rail.style.transform='';
  if(moved){e.preventDefault();place(e.clientX>innerWidth/2?'right':'left',true);if(railMode.matches)saveY(c+e.clientY-y);grip.dataset.dragged='1';}};
 grip.addEventListener('pointerup',drop);
 grip.addEventListener('pointercancel',e=>{if(drag&&e.pointerId===drag.id){drag=null;root.classList.remove('rail-dragging');rail.style.transform='';}});
 grip.addEventListener('click',()=>{if(grip.dataset.dragged){delete grip.dataset.dragged;return;}place(side==='right'?'left':'right',true);});
 rail.prepend(grip);
 rail.append(flip);
}}
document.getElementById('closeS')?.addEventListener('click',closeS);
dlg?.addEventListener('click',e=>{if(e.target===dlg)closeS()});
}

// Circuit Studio layout: the simulator under the schematic (default) or beside it.
// The choice is offered only where the screen is wide enough, and remembered.
{const app=document.querySelector('.studio-app'),toggle=document.getElementById('layout-toggle');
if(app&&toggle){
 const key='ohmspire-studio-layout',label=toggle.querySelector('span');
 const paint=side=>{if(side)app.dataset.layout='side';else delete app.dataset.layout;
  toggle.setAttribute('aria-pressed',String(side));
  if(label)label.textContent=side?'Stacked':'Side by side';
  toggle.title=side?'Put the simulator back under the schematic':'Show the simulator beside the schematic';};
 let side=false;try{side=localStorage.getItem(key)==='side';}catch{}
 paint(side);
 toggle.addEventListener('click',()=>{side=!side;paint(side);try{localStorage.setItem(key,side?'side':'stacked');}catch{}
  dispatchEvent(new Event('resize'));});
}}

// Resizable panels (screens 720 px and wider): drag the bottom edge of the
// schematic or of the waveform, and in side by side the edge between the two.
// Sizes are remembered; double-click an edge or press Home on it to reset.
{const app=document.querySelector('.studio-app'),right=document.querySelector('.studio-right'),
 panel=document.getElementById('panel'),chart=document.getElementById('sim-chart'),simrow=document.querySelector('.simrow');
if(app&&right&&panel&&chart&&simrow&&typeof matchMedia==='function'){
 const wide=matchMedia('(min-width:720px)'),sideMode=()=>app.dataset.layout==='side'&&innerWidth>=1200;
 const load=k=>{try{const v=parseFloat(localStorage.getItem(k));return Number.isFinite(v)?v:null;}catch{return null;}};
 const store=(k,v)=>{try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,String(v));}catch{}};
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
 const edge=(cls,label,orient)=>{const h=document.createElement('div');h.className='resize-edge '+cls;h.tabIndex=0;
  h.setAttribute('role','separator');h.setAttribute('aria-orientation',orient);h.setAttribute('aria-label',label);
  h.title=label+'. Drag, or use the arrow keys. Double-click to reset.';return h;};
 function wire(h,axis,get,set,save,reset){
  h.addEventListener('pointerdown',e=>{if(e.button!==0||!wide.matches)return;e.preventDefault();
   const start=axis==='y'?e.clientY:e.clientX,base=get();h.setPointerCapture?.(e.pointerId);app.classList.add('resizing');
   const move=ev=>set(base+((axis==='y'?ev.clientY:ev.clientX)-start));
   const up=()=>{h.removeEventListener('pointermove',move);h.removeEventListener('pointerup',up);h.removeEventListener('pointercancel',up);
    app.classList.remove('resizing');save();};
   h.addEventListener('pointermove',move);h.addEventListener('pointerup',up);h.addEventListener('pointercancel',up);});
  h.addEventListener('keydown',e=>{const step={ArrowUp:-20,ArrowDown:20,ArrowLeft:-20,ArrowRight:20}[e.key];
   if(step&&(axis==='y')===(e.key==='ArrowUp'||e.key==='ArrowDown')){e.preventDefault();set(get()+step);save();}
   else if(e.key==='Home'){e.preventDefault();reset();}});
  h.addEventListener('dblclick',reset);
 }
 // Schematic height.
 const pKey='ohmspire-schematic-height',pEdge=edge('resize-row resize-schematic','Resize the schematic','horizontal');
 let pH=load(pKey);
 const pSet=v=>{pH=Math.round(clamp(v,320,Math.max(320,innerHeight*1.6)));paintP();};
 const paintP=()=>{if(pH&&wide.matches){panel.style.height=pH+'px';panel.style.minHeight=pH+'px';}else{panel.style.height='';panel.style.minHeight='';}};
 wire(pEdge,'y',()=>panel.getBoundingClientRect().height,pSet,()=>store(pKey,pH),()=>{pH=null;store(pKey,null);paintP();});
 panel.after(pEdge);
 // Waveform height: the chart stretches, while its labels, the beam and line widths keep their shape.
 const cKey='ohmspire-waveform-height',cEdge=edge('resize-row resize-waveform','Resize the waveform','horizontal'),beam=document.getElementById('sim-beam');
 let cH=load(cKey);
 const fixShapes=()=>{
  const r=chart.getBoundingClientRect(),on=!!chart.style.height&&r.width>0&&r.height>0,k=on?(r.width/400)/(r.height/150):1;
  for(const t of chart.querySelectorAll('text')){const y=parseFloat(t.getAttribute('y'))||0;
   if(on)t.setAttribute('transform','translate(0 '+(y*(1-k)).toFixed(2)+') scale(1 '+k.toFixed(4)+')');else t.removeAttribute('transform');}
  if(beam){const cy=parseFloat(beam.getAttribute('cy'))||0;
   if(on)beam.setAttribute('transform','translate(0 '+(cy*(1-k)).toFixed(2)+') scale(1 '+k.toFixed(4)+')');else beam.removeAttribute('transform');}
 };
 const paintC=()=>{if(cH&&wide.matches){chart.style.height=cH+'px';chart.setAttribute('preserveAspectRatio','none');chart.classList.add('stretched');}
  else{chart.style.height='';chart.removeAttribute('preserveAspectRatio');chart.classList.remove('stretched');}fixShapes();};
 const cSet=v=>{cH=Math.round(clamp(v,120,900));paintC();};
 wire(cEdge,'y',()=>chart.getBoundingClientRect().height,cSet,()=>store(cKey,cH),()=>{cH=null;store(cKey,null);paintC();});
 // The handle sits on the simulator card's bottom border, the same as the schematic's, and the graph
 // inside grows or shrinks with it.
 (document.getElementById('simcard')??chart).after(cEdge);
 if(beam&&typeof MutationObserver==='function')new MutationObserver(()=>{if(chart.style.height)fixShapes();}).observe(beam,{attributes:true,attributeFilter:['cy']});
 const ticks=document.getElementById('sim-ticks');if(ticks&&typeof MutationObserver==='function')new MutationObserver(()=>{if(chart.style.height)fixShapes();}).observe(ticks,{childList:true});
 // Side by side: the edge between the schematic and the simulator.
 const sKey='ohmspire-side-split',sEdge=edge('resize-col','Resize the schematic and simulator columns','vertical');
 let sFrac=load(sKey);
 const sWidth=()=>right.getBoundingClientRect().width;
 const placeS=()=>{const on=sideMode()&&wide.matches;sEdge.hidden=!on;
  if(on){const w=sWidth();if(sFrac)right.style.setProperty('--side-left',Math.round(clamp(sFrac*w,420,w-356))+'px');else right.style.removeProperty('--side-left');
   sEdge.style.left=(panel.offsetLeft+panel.offsetWidth+2)+'px';sEdge.style.top=panel.offsetTop+'px';sEdge.style.height=panel.offsetHeight+'px';}
  else right.style.removeProperty('--side-left');};
 const sSet=v=>{const w=sWidth();sFrac=clamp(v,420,w-356)/w;placeS();};
 wire(sEdge,'x',()=>panel.getBoundingClientRect().width,sSet,()=>store(sKey,sFrac&&Math.round(sFrac*1000)/1000),()=>{sFrac=null;store(sKey,null);placeS();});
 right.append(sEdge);
 const all=()=>{paintP();paintC();placeS();};
 all();addEventListener('resize',all);wide.addEventListener?.('change',all);
 if(typeof ResizeObserver==='function'){const ro=new ResizeObserver(()=>{fixShapes();placeS();});ro.observe(chart);ro.observe(panel);}
 if(typeof MutationObserver==='function')new MutationObserver(placeS).observe(app,{attributes:true,attributeFilter:['data-layout','class']});
}}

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
 const latest=$('studio-chat-latest');
 const followChat=latest&&globalThis.followOhmspireChat?.(out,latest);
 // Natural language still uses the 300-character keyword matcher. The same
 // approval flow also accepts a bounded structured graph + layout.
 box.maxLength=32768;
 let waiting=null, approvedStatus=null, generation=null, reopenApproved=null;
 // Draw it yourself: a blank drawing opened straight into the editor, with no AI request.
 document.getElementById('draw-blank')?.addEventListener('click',async e=>{
  if(!e.isTrusted)return;
  generation??=globalThis.createStudioGeneration?.(app);
  if(!generation?.blank)return;
  approvedStatus=null;
  await generation.blank();
  if(app.dataset.integrity==='draft')app.dispatchEvent(new CustomEvent('studio:edit-open'));
 });
 const revise=$('studio-revise');
 revise?.addEventListener('click',event=>{if(event.isTrusted)reopenApproved?.();});
 const inputMode=$('studio-input-mode'),netlistHint=$('studio-netlist-hint'),switchNetlist=$('studio-use-netlist');
 const modeOf=()=>['netlist','graph'].includes(inputMode?.value)?inputMode.value:'description';
 const placeholders={description:'For example, build a series RL circuit',netlist:'Paste your SPICE netlist',graph:'Paste your circuit graph as JSON'};
 const sync=()=>{
  const mode=modeOf();
  go.disabled=!box.value.trim();
  box.placeholder=placeholders[mode];
  if(netlistHint)netlistHint.hidden=mode!=='description'||!reader()?.looksLikeNetlist(box.value);
 };
 function chooseMode(mode){
  if(inputMode)inputMode.value=mode;
  sync();
 }
 inputMode?.addEventListener('change',sync);
 switchNetlist?.addEventListener('click',()=>{chooseMode('netlist');box.focus();});
 const explain=text=>{if(simReason)simReason.textContent=text};
 function withdraw(){
  if(!waiting)return;
  waiting.button.disabled=true;
  waiting.lock();
  waiting.status.textContent='Replaced by a newer proposal.';
  waiting=null;
  if(!approvedStatus)explain('Generate a circuit first');
 }
 const supported='Series RL circuit, buck converter, bridge rectifier, common-emitter amplifier, Schmitt-trigger RC oscillator, low-side DC motor driver, or two-input AND gate';
 const partName={vdc:'DC supply',vac:'AC source',pulse:'pulse source',resistor:'resistor',capacitor:'capacitor',inductor:'inductor',ground:'ground',
  diode:'diode',schottky:'Schottky diode',npn:'NPN transistor',nmos:'N-channel MOSFET',pmos:'P-channel MOSFET',motor:'DC motor',and:'AND gate',or:'OR gate',nand:'NAND gate',nor:'NOR gate',xor:'XOR gate',not:'NOT gate (inverter)',schmitt:'Schmitt inverter',
  led:'LED',zener:'Zener diode',pnp:'PNP transistor',switch:'switch',pot:'potentiometer',isrc:'current source',
  njfet:'N-channel JFET',pjfet:'P-channel JFET',opamp:'op-amp',xfmr:'transformer',
  battery:'battery',ecap:'electrolytic capacitor',lamp:'lamp',bridge:'bridge rectifier',relay:'relay',vreg:'78xx regulator',lm317:'LM317 regulator',ne555:'555 timer',lm358:'LM358 op-amp',tl072:'TL072 op-amp',ldr:'light-dependent resistor',ntc:'NTC thermistor',buzzer:'buzzer',
  pbno:'push button, normally open',pbnc:'push button, normally closed',spdt:'SPDT switch',dpdt:'DPDT switch'};
 // Loaded after this file, so look it up when a message is sent.
 const reader=()=>globalThis.ohmspireCircuitInput;
 // A pasted netlist, or a circuit graph with no layout, is drawn by automatic placement.
 function fromGraph(graph,notes=[]){
  return {example:'circuit-project',name:graph.title,structured:JSON.stringify(graph),autoLayout:true,notes,source:{graph},
   parts:graph.components.filter(p=>p.type!=='ground').map(({ref,type,value})=>({ref,type,kind:partName[type],value}))};
 }
 const refPrefix={vdc:'V',vac:'V',pulse:'V',resistor:'R',capacitor:'C',inductor:'L',diode:'D',schottky:'D',npn:'Q',nmos:'M',pmos:'M',led:'D',zener:'D',pnp:'Q',switch:'S',pot:'R',isrc:'I',njfet:'J',pjfet:'J',opamp:'U',xfmr:'T',battery:'B',ecap:'C',lamp:'L',bridge:'D',relay:'K',vreg:'U',lm317:'U',ne555:'U',lm358:'U',tl072:'U',ldr:'R',ntc:'RT',buzzer:'BZ',pbno:'S',pbnc:'S',spdt:'S',dpdt:'S'};
 const validRef=(part,name)=>/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(name)&&name[0].toUpperCase()===(refPrefix[part.type]??part.ref[0].toUpperCase())&&!['SCHEMATIC_RETURN','CONSTRUCTOR'].includes(name.toUpperCase());
 const units={vdc:'V',resistor:'Ω',capacitor:'F',inductor:'H',battery:'V',ecap:'F'};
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
  if(part.type==='led'){
   // An LED's rating in any order and case: "5v led", "red 2v 20ma", "LED 3.2 V 20 mA".
   const t=value.toLowerCase();if(!/\bled\b/.test(t)&&!/\d/.test(t))return null;
   const colour=t.match(/\b(red|yellow|green|blue|white)\b/)?.[1], v=t.match(/(\d{1,2}(?:\.\d{1,2})?) ?v\b/)?.[1], ma=t.match(/(\d{1,4}) ?ma\b/)?.[1];
   if(t.replace(/\b(red|yellow|green|blue|white|led)\b|\d{1,2}(?:\.\d{1,2})? ?v\b|\d{1,4} ?ma\b/g,'').trim())return null;
   const out=(colour?colour[0].toUpperCase()+colour.slice(1)+' ':'')+'LED'+(v?' '+(+v)+' V':'')+(ma?' '+(+ma)+' mA':'');
   return out==='LED'||globalThis.ohmspireLedRating?.(out)?out:null;
  }
  if(part.type==='vac')return /^-?\d{1,9}(?:\.\d{1,8})? m?V (?:peak|RMS)$/.test(value)?value:null;
  if(part.type==='ldr')return /^LDR at \d{1,5}(?:\.\d{1,2})? lux$/.test(value)?value:null;
  if(part.type==='ntc')return /^\d{1,4}(?:\.\d{1,3})? [kM]?Ω NTC at -?\d{1,3}(?:\.\d)? degC$/.test(value)?value:null;
  if(part.type==='buzzer')return /^\d{1,2}(?:\.\d{1,2})? V \d{1,3}(?:\.\d)? mA buzzer$/.test(value)?value:null;
  if(part.type==='relay')return /^\d{1,2}(?:\.\d{1,2})? V relay$/.test(value)?value:null;
  if(part.type==='lamp')return /^\d{1,3}(?:\.\d{1,3})? V \d{1,3}(?:\.\d{1,3})? W$/.test(value)?value:null;
  if(part.type==='pulse'){
   const m=/^(\d{1,2}(?:\.\d{1,3})?) to (\d{1,2}(?:\.\d{1,3})?) V$/.exec(value);
   return m&&+m[1]<+m[2]&&+m[2]>=1&&+m[2]<=15?value:null;
  }
  return null;
 }
 // The drawing editor (a later block) names parts and reads values the same way.
 globalThis.ohmspireStudioText=Object.freeze({partName,editValue});
 function makeMatch(text,mode){
  if(mode==='graph'){
   let value;
   try{value=JSON.parse(text);}catch{return {error:'The JSON is incomplete or invalid. Try the JSON divider example for the format'};}
   if(!reader())return {error:'The circuit importer is still loading. Try again in a moment'};
   try{
    if(new TextEncoder().encode(text).length>32768)throw Error('Keep the circuit JSON under 32 KiB');
    const graph=reader().parseGraph(value), proposal=fromGraph(graph);
    if(!Object.hasOwn(value,'layout'))return proposal;
    if(!value.layout||typeof value.layout!=='object'||!Array.isArray(value.layout.sheet)||!value.layout.placements||!value.layout.label_at)
     throw Error('The layout needs a sheet, placements and label_at. Omit layout to let Studio draw it');
    return {...proposal,autoLayout:false,source:{graph,layout:value.layout},structured:JSON.stringify({graph,layout:value.layout})};
   }catch(err){return {error:err.message};}
  }
  const input=reader();
  if(mode==='netlist'){
   try{const {graph,notes}=input.parseNetlist(text);return {...fromGraph(graph,notes),inputWarnings:notes};}catch(err){return {error:err.message};}
  }
  const match=matchAsk(text);
  const key=match.kind==='example'?match.example:null;
  const row=globalThis.reviewCircuits?.[key]?.project;
  const source=key==='series-rl'?globalThis.studioSeriesRL:row&&{graph:row.design_inputs,layout:row.layout};
  if(!source?.graph)return null;
  return {example:key,source,name:key==='series-rl'?'Series RL circuit':askNames[key],parts:source.graph.components.filter(p=>p.type!=='ground').map(({ref,type,value})=>({
   ref,type,kind:partName[type],value
  }))};
 }
 // A rolling status line, with the checklist behind Show steps. A stage moves
 // only when that work starts; nothing is filled in ahead of time.
 const stageSets={ask:[['reading','Reading your request'],['designing','Mulling over a design'],['checking','Checking the proposal'],['ready','Ready for your review']],
  draw:[['drawing','Drawing the schematic'],['checking','Checking connections'],['ready','Ready to simulate']]};
 function progressLine(set,onCancel){
  const el=document.createElement('div'),line=document.createElement('p'),dot=document.createElement('span'),label=document.createElement('span');
  const actions=document.createElement('p'),more=document.createElement('button'),list=document.createElement('ol');
  el.className='studio-progress';el.dataset.state='busy';line.className='sp-line';line.setAttribute('role','status');
  dot.className='sp-dot';dot.setAttribute('aria-hidden','true');line.append(dot,label);
  actions.className='sp-actions';more.type='button';more.className='sp-more';more.textContent='Show steps';more.setAttribute('aria-expanded','false');
  list.className='sp-steps';list.hidden=true;actions.append(more);
  const rows=stageSets[set].map(([key,text])=>{const li=document.createElement('li');li.textContent=text;li.dataset.state='todo';list.append(li);return {key,li,text};});
  let cancel=null,current=-1,slowTimer=0;
  if(onCancel){cancel=document.createElement('button');cancel.type='button';cancel.className='sp-more';cancel.textContent='Cancel';cancel.addEventListener('click',onCancel);actions.append(cancel);}
  el.append(line,actions,list);
  more.addEventListener('click',()=>{list.hidden=!list.hidden;more.textContent=list.hidden?'Show steps':'Hide steps';more.setAttribute('aria-expanded',String(!list.hidden));});
  const slow=()=>{if(el.dataset.state==='busy')label.textContent='Taking a little longer…';};
  return {el,
   stage(key){
    const i=rows.findIndex(r=>r.key===key);
    if(i<current||i<0)return;
    current=i;clearTimeout(slowTimer);
    const ready=key==='ready';
    rows.forEach((r,j)=>{r.li.dataset.state=j<i||ready?'done':j===i?'now':'todo';});
    label.textContent=rows[i].text+(ready?'':'…');
    el.dataset.state=ready?'done':'busy';
    if(ready)cancel?.remove();else slowTimer=setTimeout(slow,15000);
   },
   slow(){clearTimeout(slowTimer);slow();},
   stop(text){clearTimeout(slowTimer);el.dataset.state='stopped';label.textContent=text;cancel?.remove();rows.forEach(r=>{if(r.li.dataset.state==='now')r.li.dataset.state='todo';});}};
 }
 // Phones show one view at a time. Nothing moves the visitor off Chat before
 // they approve a proposal.
 const phone=matchMedia('(max-width:719px)');
 const tabs=[...document.querySelectorAll('.studio-tabs [data-view]')];
 function setView(view){
  app.dataset.view=view;
  for(const t of tabs)t.setAttribute('aria-selected',String(t.dataset.view===view));
 }
 for(const t of tabs)t.addEventListener('click',()=>setView(t.dataset.view));
 setView('chat');
 // Wider screens: the chat column folds away so the schematic and simulator get the
 // width, and comes back with the draft and the conversation as they were.
 const fold=document.createElement('button'),unfold=document.createElement('button');
 fold.type=unfold.type='button';fold.className='studio-fold';unfold.className='studio-unfold';
 fold.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg><span>Hide chat</span>';
 unfold.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg><span>Show chat</span>';
 fold.title='Hide chat';fold.setAttribute('aria-expanded','true');fold.setAttribute('aria-label','Hide the chat to give the schematic and simulator more room');
 unfold.hidden=true;
 function setFold(on){
  app.classList.toggle('chat-folded',on);fold.setAttribute('aria-expanded',String(!on));unfold.hidden=!on;
  if(on)unfold.focus({preventScroll:true});else document.getElementById('studio-ask')?.focus({preventScroll:true});
 }
 fold.addEventListener('click',()=>setFold(true));unfold.addEventListener('click',()=>setFold(false));
 const askTop=document.querySelector('.studio-ask-top'),right=document.querySelector('.studio-right');
 if(typeof askTop?.append==='function'&&typeof right?.prepend==='function'){askTop.append(fold);right.prepend(unfold);}
 const examples=document.querySelector('.studio-examples');
 // Where the Ohmspire preview is available, plain-language requests go to it. Its
 // answer is only a proposal: the same approval, drawing, gate and solver follow.
 let asking=null, previous=null;
 const turns=[];
 // Chat bubbles: who said it stays in the text for screen readers, and the
 // bubble's side and colour show it on screen.
 const whoSaid=[['You: ','you'],['Ohmspire: ','ohmspire']];
 function markSpeakers(){
  for(const p of out.querySelectorAll('.studio-ask-out')){
   const first=p.firstChild;
   if(first?.nodeType!==3)continue;
   const hit=whoSaid.find(([prefix])=>first.data.startsWith(prefix));
   if(!hit)continue;
   const tag=document.createElement('span');tag.className='sr';tag.textContent=hit[0];
   first.data=first.data.slice(hit[0].length);p.insertBefore(tag,first);p.dataset.who=hit[1];
  }
 }
 if(typeof MutationObserver==='function')new MutationObserver(markSpeakers).observe(out,{childList:true,subtree:true,characterData:true});
 function addTurn(...nodes){
  const entry=document.createElement('div');
  entry.className='studio-chat-turn';
  entry.append(...nodes);
  const last=out.lastElementChild;
  last?.querySelector('[data-studio-retry]')?.remove();
  out.append(entry);
  // Keep the current review card reachable even in a long tab-local thread.
  for(const old of Array.from(out.children).slice(0,-12)){
   if(!old.contains(waiting?.button??null))old.remove();
  }
  return entry;
 }
 function cancelAsk(){
  if(!asking)return;
  const {controller,progress}=asking;
  asking=null;
  controller.abort();
  progress.stop('Cancelled.');
 }

 function send({keepInput=false,mode=modeOf(),request=box.value}={}){
  const original=request,text=mode==='description'?original:original.trim();
  if(!text.trim())return;
  followChat?.();
  cancelAsk();
  const netlist=mode==='netlist';
  const assistant=globalThis.ohmspireAssistant;
  const owner=mode==='description'?assistant?.ownerReply?.(text):null;
  if(owner){
   const user=document.createElement('p');user.className='studio-ask-out studio-you';user.textContent='You: '+text;
   const reply=document.createElement('p');reply.className='studio-ask-out';reply.textContent='Ohmspire: '+owner;
   if(!keepInput)box.value='';sync();addTurn(user,reply);
   return;
  }
  if(mode==='description'&&assistant?.available()){
   if(text.length>2000){
    const warning=document.createElement('p');
    warning.setAttribute('role','alert');
    warning.textContent='This request is over 2,000 characters. Shorten it before sending. Nothing was submitted.';
    addTurn(warning);
    return;
   }
   const user=document.createElement('p');
   user.className='studio-ask-out studio-you';
   user.textContent='You: '+text;
   if(!keepInput)box.value='';
   sync();
   const controller=new AbortController();
   const input=[...turns,text].slice(-5);
   const progress=progressLine('ask',()=>{if(asking===job)cancelAsk();});
   const job=asking={controller,progress};
   const entry=addTurn(user,progress.el);
   const options={studioContext:generation?.chatContext?.(),onProgress:stage=>{
    if(asking!==job)return;
    if(stage==='waiting')progress.slow();else progress.stage(stage);
   }};
   assistant.ask(input,previous,controller.signal,options).then(answer=>{
    const check=globalThis.ohmspireRequestCheck;
    return !check?answer:check.hold(text,answer,{signal:controller.signal,parse:graph=>reader().parseGraph(graph),
     run:check.run,onCheck:()=>progress.stage('checking'),
     again:(prior,measured)=>assistant.ask(input,prior,controller.signal,{...options,measured})});
   }).then(answer=>{
    if(asking!==job)return;
    asking=null;
    turns.splice(0,turns.length,...input);
    let found=null;
    if(answer.kind==='proposal'){
     try{found=fromGraph(reader().parseGraph(answer.graph),Array.isArray(answer.notes)?answer.notes.filter(n=>typeof n==='string').map(n=>n.slice(0,240)):[]);found.library=answer.library&&typeof answer.library==='object'?answer.library:{};previous={title:answer.title,parts:answer.parts,...(answer.graph.transientStopUs===undefined?{}:{transientStopUs:answer.graph.transientStopUs})};}
     catch(err){found={error:err.message};}
    }
    if(found&&!found.error){progress.stage('ready');present(text,found,{assistant:answer.message,progress,entry});}
    else {progress.stop('');present(text,found,{assistant:answer.message,entry});}
   },err=>{
    if(asking!==job||err?.name==='AbortError')return;
    asking=null;
    // Say plainly that Ohmspire failed and offer the same request again. The
    // saved-circuit keyword list is not an answer to a plain-language request.
    progress.stop('');
    const why=String(err?.message||'no reply').replace(/\.$/,'').slice(0,300);
    const message=document.createElement('p'),again=document.createElement('button');
    message.className='studio-ask-out studio-ask-error';
    message.textContent=(/^Ohmspire/.test(why)?why:'Ohmspire didn’t answer this time ('+why+')')+'.';
    again.type='button';again.className='button';again.textContent='Try again';again.dataset.studioRetry='';
    again.addEventListener('click',()=>{if(asking||entry!==out.lastElementChild)return;send({request:text,keepInput:true,mode:'description'});});
    message.append(' ',again);
    entry.replaceChildren(user,message);
   });
   return;
  }
  const found=makeMatch(text,mode);
  present(text,found,{netlist,graphInput:mode==='graph'});
  if(!keepInput&&(!netlist||!found?.error))box.value='';
  sync();
 }
 function present(text,found,{netlist=false,graphInput=false,assistant=null,note=null,progress=null,entry=null}={}){
  const user=document.createElement('p'),reply=document.createElement('div'),message=document.createElement('p');
  user.className='studio-ask-out';message.className='studio-ask-out';
  user.textContent='You: '+(graphInput?'Circuit graph (JSON)':netlist?'A netlist with '+text.split(/\r?\n/).filter(l=>l.trim()).length+' lines':text);
  const proposal=found?.error?null:found;
  if(!entry)entry=addTurn();
  if(assistant!==null&&!proposal){
   message.textContent='Ohmspire: '+(found?.error?'The assistant suggested a circuit I couldn’t draw. '+found.error.replace(/\.$/,'')+'.':assistant);
   entry.replaceChildren(user,message);
   if(note){const p=document.createElement('p');p.className='studio-ask-out studio-ask-note';p.textContent=note;entry.append(p);}
   return;
  }
  message.textContent=proposal?'Ohmspire: '+(assistant?assistant.replace(/\s+$/,''):(proposal.autoLayout?'Here is the circuit I read: ':proposal.structured?'Review the supplied graph for ':'Matched ')+proposal.name+'.'):
   found?.error?'Ohmspire: I couldn’t read that circuit. '+found.error.replace(/\.$/,'')+'.':
   graphInput?'Ohmspire: Supply a circuit graph, with or without a layout, no more than 32 KiB.':
   'Ohmspire: I couldn’t match that request. Today I can match a '+supported+', or you can paste a SPICE netlist.';
  if(proposal){
   withdraw();
   const list=document.createElement('ul');list.className='studio-ask-out';
   const fields=[];
   const semiconductorTypes=new Set(['diode','schottky','npn','nmos','pmos','led','zener','pnp','njfet','pjfet','bridge','lm317','ne555','lm358','tl072']);
   for(const part of proposal.parts){
    const item=document.createElement('li');
    const caption=part.ref+(part.kind?' ('+part.kind+')':'')+': ';
    const preview=document.createElement('span');
    const lib=proposal.library?.[part.ref];
    const fitted=proposal.source?.graph?.components.find(p=>p.ref===part.ref)?.modelPart;
    const catalog=lib&&typeof lib.mpn==='string';
    preview.textContent=caption+part.value+(catalog?', '+lib.mpn.slice(0,40)+(typeof lib.maker==='string'?' ('+lib.maker.slice(0,40)+')':''):'')+
      (fitted?' · '+(catalog?'':fitted+' ')+'datasheet-fitted model':semiconductorTypes.has(part.type)?' · generic simulation model':'');
    item.append(preview);
    if(proposal.source){
     const row=document.createElement('div'),refLabel=document.createElement('label'),refInput=document.createElement('input');
     row.hidden=true;
     refLabel.textContent='Part name ('+part.ref+') ';
     refInput.type='text';refInput.value=part.ref;refInput.size=12;refInput.maxLength=24;
     refInput.spellcheck=false;refInput.autocomplete='off';refInput.autocapitalize='characters';
     refInput.style.maxWidth='100%';
     refLabel.append(refInput);row.append(refLabel);
     let input=null;
     if(Object.hasOwn(sampleValue,part.type)){
      const label=document.createElement('label');
      label.textContent=' Value ('+part.ref+') ';
      input=document.createElement('input');
      input.type='text';input.value=part.value;input.size=12;input.maxLength=24;
      input.spellcheck=false;input.autocomplete='off';input.style.maxWidth='100%';
      label.append(input);row.append(label);
     }else{
      const descriptor=document.createElement('span');descriptor.textContent=' '+part.value;row.append(descriptor);
     }
     item.append(row);fields.push({part,preview,row,refInput,input});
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
   edit.type='button';edit.className='button';edit.textContent='Edit parts';
   const hint='Use unique part names such as RL or RLOAD. Values keep their unit unless you enter a different one.';
   // A review card: a short summary, with parts and assumptions one tap away.
   card.className='studio-review';controls.className='studio-review-actions';
   controls.append(button);
   if(fields.length)controls.append(edit);
   const partsBox=document.createElement('details'),partsHead=document.createElement('summary');
   partsBox.className='studio-more';partsHead.textContent='Parts and values ('+proposal.parts.length+')';
   partsBox.open=true;
   partsBox.append(partsHead,list);
   card.append(message,partsBox);
   const timingSources=proposal.source?.graph.components.filter(p=>p.type==='pulse'||p.type==='vac')??[];
   const timingFields=[];
   let timingControl;
   if(proposal.source){
    const timing=document.createElement('section'),summary=document.createElement('p'),details=document.createElement('details'),heading=document.createElement('summary'),fieldsBox=document.createElement('div');
    timing.setAttribute('aria-label','Simulation timing');summary.className='studio-ask-out';
    summary.setAttribute('aria-live','polite');details.className='studio-more';heading.textContent='Edit simulation timing';
    const put=(key,caption,value,lo,hi,source=null)=>{
     const row=document.createElement('p'),label=document.createElement('label'),input=document.createElement('input');
     label.textContent=caption+' ';input.type='number';input.min=lo;input.max=hi;
     input.step=key==='sineHz'?1:0.001;input.value=value??'';input.placeholder='Auto';input.style.maxWidth='100%';
     label.append(input);row.append(label);fieldsBox.append(row);timingFields.push({key,input,source,lo,hi,caption});
    };
    const ms=v=>v===undefined?undefined:v/1000;
    put('transientStopUs','Run length (ms)',ms(proposal.source.graph.transientStopUs),.02,5000);
    for(const src of timingSources){
     if(src.type==='vac'){
      put('sineHz',src.ref+' frequency (Hz)',src.sineHz,10,10000,src);continue;
     }
     put('pulseDelayUs',src.ref+' start delay (ms)',ms(src.pulseDelayUs),0,100,src);
     put('pulseRiseUs',src.ref+' rise time (ms)',ms(src.pulseRiseUs),.001,100,src);
     if(!src.heldStep){
      put('pulseFallUs',src.ref+' fall time (ms)',ms(src.pulseFallUs),.001,100,src);
      put('pulseHighUs',src.ref+' high time (ms)',ms(src.pulseHighUs),.1,50,src);
      put('pulsePeriodUs',src.ref+' period (ms)',ms(src.pulsePeriodUs),.101,100,src);
     }
    }
    const help=document.createElement('p');help.className='studio-ask-out';help.textContent='Blank fields use Studio’s defaults. A high time without a period produces one pulse.';
    details.append(heading,help,fieldsBox);timing.append(summary,details);card.append(timing);
    timingControl={summary,details};
   }
   function updateTimingSummary(graph){
    if(!timingControl)return;
    const lines=['Run: '+(graph.transientStopUs===undefined?'automatic':graph.transientStopUs/1000+' ms')];
    for(const p of graph.components){
     if(p.type==='vac')lines.push(p.ref+': '+(p.sineHz===undefined?'automatic frequency':p.sineHz+' Hz'));
     if(p.type!=='pulse')continue;
     const explicit=p.heldStep||p.pulseHighUs!==undefined||p.pulsePeriodUs!==undefined;
     const edges=', '+(p.pulseRiseUs??.1)+' µs rise'+(p.pulseRiseUs===undefined?' (default)':'')+(p.heldStep?'':', '+(p.pulseFallUs??.1)+' µs fall'+(p.pulseFallUs===undefined?' (default)':''));
     if(!explicit){lines.push(p.ref+': automatic start, high time and period'+edges);continue;}
     const start=(p.pulseDelayUs??1000)/1000;
     const high=(p.pulseHighUs??Math.floor(p.pulsePeriodUs/2))/1000;
     lines.push(p.ref+': '+(p.heldStep?'held step at '+start+' ms':start+' ms start'+(p.pulseDelayUs===undefined?' (default)':'')+', '+high+' ms high'+(p.pulseHighUs===undefined?' (default)':'')+(p.pulsePeriodUs===undefined?', one pulse':', every '+p.pulsePeriodUs/1000+' ms'))+edges);
    }
    timingControl.summary.replaceChildren(...lines.map(line=>{const el=document.createElement('span');el.style.display='block';el.textContent=line;return el;}));
   }
   if(proposal.source)updateTimingSummary(proposal.source.graph);
   const shownNotes=proposal.notes?.filter(n=>!timingControl||!/^Transient duration:/.test(n)&&!timingSources.some(src=>[src.ref+' starts low',src.ref+' first pulse starts',src.ref+' sine source:', 'One rising step on '+src.ref+' at'].some(prefix=>n.startsWith(prefix))));
   if(proposal.inputWarnings?.length){
    const warnings=document.createElement('ul');warnings.className='studio-ask-out studio-notes';
    for(const warning of proposal.inputWarnings){const li=document.createElement('li');li.textContent=warning;warnings.append(li);}
    card.append(warnings);
    button.textContent='Approve with these changes';
   }else if(shownNotes?.length){
    const notes=document.createElement('ul');notes.className='studio-ask-out studio-notes';
    for(const note of shownNotes.slice(0,12)){const li=document.createElement('li');li.textContent=note;notes.append(li);}
    const notesBox=document.createElement('details'),notesHead=document.createElement('summary');
    notesBox.className='studio-more';notesHead.textContent='Assumptions and notes ('+Math.min(12,shownNotes.length)+')';
    notesBox.append(notesHead,notes);card.append(notesBox);
   }
   edit.addEventListener('click',()=>{partsBox.open=true;});
   card.append(controls,status);
   reply.append(card);
   let editing=false, revising=false, lastApplied=null;
   let appliedRefs=new Map(proposal.parts.map(p=>[p.ref,p.ref]));
   function snapshot(paint){
    const changes=new Map(),counts=new Map();
    for(const p of proposal.source.graph.components.filter(p=>p.type==='ground'))counts.set(p.ref.toUpperCase(),1);
    for(const {refInput} of fields){const ref=refInput.value.trim().toUpperCase();counts.set(ref,(counts.get(ref)??0)+1);}
    let problem;
    for(const {part,refInput,input} of fields){
     const ref=refInput.value.trim(),value=input?editValue(part,input.value):part.value;
     const good=validRef(part,ref),duplicate=counts.get(ref.toUpperCase())>1;
     if(!good)problem??='Use 1–24 letters, digits or underscores for '+part.ref+', starting with '+(refPrefix[part.type]??part.ref[0])+'.';
     else if(duplicate)problem??='The part name '+ref+' is already in use.';
     if(value===null)problem??='Enter a valid value and unit for '+part.ref+' (for example, '+sampleValue[part.type]+').';
     if(good&&!duplicate&&value!==null&&(ref!==part.ref||value!==part.value))changes.set(part.ref,{ref,value});
     if(paint){refInput.setAttribute('aria-invalid',String(!good||duplicate));input?.setAttribute('aria-invalid',String(value===null));}
    }
    const graph=proposal.source?.graph;
    const components=graph?.components.map(p=>({...p,...(changes.get(p.ref)??{})}));
    const updated=graph?{...graph,components}:null;
    let timingChanged=false;
    for(const {key,input,source,lo,hi,caption} of timingFields){
     const old=source??graph;
     const target=source?components.find(p=>p.ref===(changes.get(source.ref)?.ref??source.ref)):updated;
     const scale=key==='sineHz'?1:1000, raw=input.value, v=Number(raw)*scale;
     const bad=input.validity.badInput||raw!==''&&(!Number.isFinite(v)||v<lo*scale||v>hi*scale||Math.abs(v-Math.round(v))>1e-8);
     if(paint)input.setAttribute('aria-invalid',String(bad));
     if(bad){problem??=caption+' must be between '+lo+' and '+hi+' at the supported precision.';continue;}
     if(raw===''){delete target[key];timingChanged||=old[key]!==undefined;}
     else{target[key]=Math.round(v);timingChanged||=target[key]!==old[key];}
    }
    for(const p of components??[]){
     if(p.type!=='pulse')continue;
     if(p.heldStep&&Number(p.value.split(' ')[0])!==0)problem??=p.ref+': a held step must start at 0 V.';
     if(p.pulseHighUs!==undefined&&p.pulsePeriodUs!==undefined&&p.pulseHighUs>=p.pulsePeriodUs)problem??=p.ref+': the period must be longer than the high time.';
     if(p.pulsePeriodUs!==undefined&&(p.pulseHighUs??Math.floor(p.pulsePeriodUs/2))+(p.pulseRiseUs??.1)+(p.pulseFallUs??.1)>=p.pulsePeriodUs)problem??=p.ref+': the high time plus both edges must fit within the period.';
     const timed=p.heldStep||p.pulseHighUs!==undefined||p.pulsePeriodUs!==undefined;
     if(p.pulseDelayUs!==undefined&&!timed)problem??=p.ref+': enter a high time or period with the start delay.';
     if(timed&&updated.transientStopUs!==undefined&&(p.pulseDelayUs??1000)>=updated.transientStopUs)problem??=p.ref+': start the source before the simulation ends.';
    }
    if(paint){
     button.disabled=!!problem;status.textContent=problem??(revising?'These changes aren’t applied yet. Any waveform still belongs to the approved circuit.':editing?hint:'Review the settings, then approve.');
     if(!problem&&updated)updateTimingSummary(updated);
    }
    return problem?null:{changes,updated,timingChanged};

   }
   const pending={button,status,lock:()=>{
    edit.disabled=true;
    for(const {input} of timingFields)input.readOnly=true;
    for(const {refInput,input} of fields){refInput.readOnly=true;if(input)input.readOnly=true;}
   }};
   function enableFields(){
    editing=true;edit.disabled=true;partsBox.open=true;
    for(const {preview,row,refInput,input} of fields){
     preview.hidden=true;row.hidden=false;refInput.readOnly=false;if(input)input.readOnly=false;
    }
    for(const {input} of timingFields)input.readOnly=false;
    timingControl?.details.setAttribute('open','');
    snapshot(true);fields[0]?.refInput.focus();
   }
   edit.addEventListener('click',event=>{
    if(event.isTrusted&&waiting===pending&&!editing)enableFields();
   });
   for(const {part,refInput,input} of fields){
    const changed=()=>{if(waiting===pending)snapshot(true);};
    refInput.addEventListener('input',changed);input?.addEventListener('input',changed);
    input?.addEventListener('blur',()=>{
     if(waiting!==pending)return;
     const value=editValue(part,input.value);
     if(value!==null)input.value=value;
    });
   }
   waiting=pending;
   for(const {input} of timingFields)input.addEventListener('input',()=>{if(waiting===pending)snapshot(true);});
   function reopen(){
    if(approvedStatus!==status||app.dataset.integrity!=='valid')return;
    if(waiting&&waiting!==pending){status.textContent='Review the newer proposal before editing this circuit.';return;}
    waiting=pending;revising=true;
    button.textContent='Apply changes and check';
    if(phone.matches)setView('chat');
    enableFields();
    card.scrollIntoView({block:'nearest'});
   }
   if(!approvedStatus)explain('Approve the circuit first');
   button.addEventListener('click',event=>{
    if(!event.isTrusted||waiting!==pending||button.disabled)return;
    const approved=proposal.source?snapshot(true):{changes:new Map()};
    if(!approved)return;
    const {changes,updated,timingChanged}=approved;
    const graphKey=updated?JSON.stringify(updated):null;
    if(revising&&graphKey===lastApplied){status.textContent='No changes to apply. The current simulation result is unchanged.';return;}
    let structured=proposal.structured;
    if(changes.size||timingChanged||revising){
     const {layout}=proposal.source;
     const rename=ref=>changes.get(ref)?.ref??ref;
     const edited=updated;
     const rekey=obj=>Object.fromEntries(Object.entries(obj).map(([ref,v])=>[rename(ref),v]));
     const editedLayout=layout?{...layout,placements:rekey(layout.placements),label_at:rekey(layout.label_at)}:null;
     structured=JSON.stringify(proposal.autoLayout?edited:{graph:edited,layout:editedLayout});
     if(assistant!==null&&previous){
      previous={...previous,parts:previous.parts.map(p=>{
       const original=Array.from(appliedRefs).find(([,current])=>current===p.ref)?.[0]??p.ref;
       const part=edited.components.find(x=>x.ref===rename(original));
       if(!part)return p;
       const copy={...p,ref:part.ref};
       const number=parseFloat(part.value);
       const factor=part.value.includes('MΩ')?1e6:/kΩ|kH|kV/.test(part.value)?1e3:/m[ΩFHV]/.test(part.value)?1e-3:/[µμ][FHV]/.test(part.value)?1e-6:/n[FH]/.test(part.value)?1e-9:/pF/.test(part.value)?1e-12:1;
       if(part.value!==proposal.source.graph.components.find(row=>row.ref===original)?.value||lastApplied!==null){
        const value=part.type==='pulse'?parseFloat(part.value.match(/to\s+([\d.]+)/)?.[1]):number*factor;
        if(['resistor','capacitor','inductor','vdc','vac','pulse'].includes(part.type)&&Number.isFinite(value))copy.value=value;
       }
       if(part.type==='pulse'){delete copy.pulseLowV;if(number!==0)copy.pulseLowV=number;}
       for(const key of ['pulseHighUs','pulsePeriodUs','pulseDelayUs','pulseRiseUs','pulseFallUs','sineHz']){delete copy[key];if(Object.hasOwn(part,key))copy[key]=part[key];}
       return copy;
      })};
      appliedRefs=new Map(proposal.parts.map(p=>[p.ref,rename(p.ref)]));
      delete previous.transientStopUs;
      if(Object.hasOwn(edited,'transientStopUs'))previous.transientStopUs=edited.transientStopUs;
     }
    }
    lastApplied=graphKey;
    pending.lock();
    if(revise)revise.hidden=true;
    waiting=null;
    button.disabled=true;
    approvedStatus=status;reopenApproved=fields.length?reopen:null;
    // Direct handoff from this trusted, current approval only. A synthetic
    // event, query parameter or example chip cannot start the compiler.
    generation??=globalThis.createStudioGeneration?.(app);
    if(generation){
     const drawing=progressLine('draw');
     card.insertBefore(drawing.el,status);
     const follow=new MutationObserver(()=>{
      const state=app.dataset.integrity;
      if(approvedStatus!==status){follow.disconnect();drawing.stop('Stopped.');return;}
      if(state==='drawing')drawing.stage('drawing');
      else if(state==='checking'){drawing.stage('drawing');drawing.stage('checking');}
      else if(state==='valid'){drawing.stage('ready');follow.disconnect();if(revise)revise.hidden=!reopenApproved;if(phone.matches)setView('schematic');}
      else if(state==='invalid'){drawing.stop('The drawing didn’t pass the check. Simulate stays off.');follow.disconnect();}
     });
     follow.observe(app,{attributes:true,attributeFilter:['data-integrity']});
     if(revising){
      message.textContent='Edits applied. Run Simulate for an updated result after the schematic passes its checks.';
      button.textContent='Changes submitted';
     }
     editing=false;revising=false;
     void generation.generate({example:proposal.example,structured,autoLayout:!!proposal.autoLayout,status,button});
    }
    else status.textContent='I couldn’t draw that circuit. The schematic tools didn’t load. Reload to try again.';
   });
  }else reply.append(message);
  if(note){const p=document.createElement('p');p.className='studio-ask-out studio-ask-note';p.textContent=note;reply.append(p);}
  entry.replaceChildren(user,...(progress?[progress.el]:[]),reply);
 }
 go.addEventListener('click',()=>send());
 box.addEventListener('input',sync);
 box.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send()}});
 for(const chip of document.querySelectorAll('.studio-chips [data-ask]'))chip.addEventListener('click',()=>{
  box.value=chip.dataset.ask;chooseMode('description');if(examples)examples.open=false;send({keepInput:true});box.focus();
 });
 const sampleNetlists={rc:'RC low-pass filter\nV1 IN 0 DC 5\nR1 IN OUT 1k\nC1 OUT 0 1u\n.end',
  rlc:'Series RLC step response\nV1 IN 0 DC 10\nR1 IN A 10\nL1 A OUT 1m\nC1 OUT 0 10u\n.end'};
 const graphChip=document.querySelector('[data-graph-example]');
 graphChip?.addEventListener('click',()=>{
  box.value=JSON.stringify({schema:1,title:'JSON voltage divider',components:[
   {ref:'V1',type:'vdc',value:'6 V',pins:{P:'VIN',N:'0'}},
   {ref:'R1',type:'resistor',value:'2 kΩ',pins:{one:'VIN',two:'VOUT'}},
   {ref:'R2',type:'resistor',value:'1 kΩ',pins:{one:'VOUT',two:'0'}},
  ]},null,2);
  chooseMode('graph');box.focus();
 });
 // A small circuit with a switch and a potentiometer, to try the live controls.
 const liveExamples={
  'switch-pot':{schema:1,title:'Switch and potentiometer',components:[
   {ref:'V1',type:'vdc',value:'12 V',pins:{P:'VIN',N:'0'}},
   {ref:'S1',type:'switch',value:'Closed',pins:{one:'VIN',two:'A'}},
   {ref:'RV1',type:'pot',value:'10 kΩ at 50%',pins:{one:'A',W:'VOUT',two:'0'}},
   {ref:'RL',type:'resistor',value:'10 kΩ',pins:{one:'VOUT',two:'0'}},
  ]},
  'bridge-lamp':{schema:1,title:'Bridge supply and lamp',components:[
   {ref:'V1',type:'vac',value:'12 V peak',pins:{P:'AC1',N:'AC2'}},
   {ref:'D1',type:'bridge',value:'Bridge rectifier',pins:{AC1:'AC1',AC2:'AC2',P:'VDC',N:'0'}},
   {ref:'C1',type:'ecap',value:'1000 µF',pins:{one:'VDC',two:'0'}},
   {ref:'S1',type:'switch',value:'Closed',pins:{one:'VDC',two:'VL'}},
   {ref:'LP1',type:'lamp',value:'12 V 2 W',pins:{one:'VL',two:'0'}},
  ]},
  // S1 energises the coil from 1 to 4 ms: the contact moves from NC to NO, then back once the coil current decays.
  'relay-changeover':{schema:1,title:'Relay changeover',components:[
   {ref:'V1',type:'vdc',value:'12 V',pins:{P:'VCOIL',N:'0'}},
   {ref:'S1',type:'switch',value:'Closed 1-4 ms',pins:{one:'VCOIL',two:'C'}},
   {ref:'K1',type:'relay',value:'12 V relay',pins:{COIL1:'C',COIL2:'0',COM:'VL',NO:'LNO',NC:'LNC'}},
   {ref:'D1',type:'diode',value:'Silicon diode',pins:{A:'0',K:'C'}},
   {ref:'V2',type:'vdc',value:'12 V',pins:{P:'VL',N:'0'}},
   {ref:'LP1',type:'lamp',value:'12 V 5 W',pins:{one:'LNO',two:'0'}},
   {ref:'LP2',type:'lamp',value:'12 V 5 W',pins:{one:'LNC',two:'0'}},
  ]},
  // A full second, so the motor has time to spin up, coast down after S1 opens, and stop.
  'motor-spin':{schema:1,title:'Motor spin-up and coast',transientStopUs:1000000,components:[
   {ref:'V1',type:'vdc',value:'12 V',pins:{P:'S',N:'0'}},
   {ref:'S1',type:'switch',value:'Closed 50-600 ms',pins:{one:'S',two:'A'}},
   {ref:'M1',type:'motor',value:'12 V motor',pins:{P:'A',N:'0'}},
   {ref:'D1',type:'diode',value:'Silicon diode',pins:{A:'0',K:'A'}},
  ]}};
 for(const chip of document.querySelectorAll('[data-live-example]'))chip.addEventListener('click',()=>{
  const graph=liveExamples[chip.dataset.liveExample];if(!graph)return;
  box.value=JSON.stringify(graph,null,2);
  chooseMode('graph');if(examples)examples.open=false;send({keepInput:true,mode:'graph'});box.focus();
 });
 for(const chip of document.querySelectorAll('.studio-chips [data-netlist]'))chip.addEventListener('click',()=>{
  if(!Object.hasOwn(sampleNetlists,chip.dataset.netlist))return;
  box.value=sampleNetlists[chip.dataset.netlist];chooseMode('netlist');if(examples)examples.open=false;send({keepInput:true,mode:'netlist'});box.focus();
 });
 sync();

 // Handoff from the homepage/editor uses the same Chat path, never the engine.
 addEventListener('load',async()=>{
  const handoff=globalThis.ohmspireStudioHandoff?.consume();
  if(handoff){
   // Wait for the production readiness probe; never run the keyword matcher
   // on a natural-language handoff while the probe is still in flight.
   await globalThis.ohmspireAssistant?.whenReady();
   if(box.value.trim())return;
   box.value=handoff;chooseMode('description');
   if(globalThis.ohmspireAssistant?.available())send({keepInput:true});
   else{
    const notice=document.createElement('p');
    notice.className='studio-ask-out';notice.setAttribute('role','status');
    notice.textContent='Your request is here, but Ohmspire isn’t connected right now. Try sending it again shortly.';
    addTurn(notice);sync();
   }
   return;
  }
  const p=new URLSearchParams(location.search),ask=(p.get('ask')||'').slice(0,300),example=p.get('example');
  if(!ask&&!example)return;
  p.delete('ask');p.delete('example');
  const remaining=p.toString();
  history.replaceState(null,'',location.pathname+(remaining?'?'+remaining:'')+location.hash);
  box.value=ask||(example==='series-rl'?'series RL circuit':Object.hasOwn(askNames,example)?askNames[example]:'');
  chooseMode('description');send({keepInput:true});
 });
}

{
const app=document.querySelector('.studio-app'),card=$('simcard'),runBtn=$('series-run'),pill=document.querySelector('#workbar .pill');
// Connect the approved simulator presentation to the visitor run state or legacy QA controls.
if(app&&card&&runBtn){
 const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
 // Simulator card: opens on Simulate and replays the samples ngspice really computed.
 const T=$('sim-t'),I=$('sim-i'),N=$('sim-n'),OF=$('sim-of'),line=$('sim-line'),msg=$('sim-msg'),st=$('sim-state');
 let anim=0,liveRun=false;
 // Readouts: solver noise such as -1.84e-14 V shows as 0, never as -0.000 or in e-notation.
 const fixed=(x,d)=>{const s=Number(x).toFixed(d);return /^-0(\.0+)?$/.test(s)?s.slice(1):s;};
 // Graph frame, as in a SPICE plot window: numbered ticks on both axes with units, gridlines at
 // the ticks, a colour for each waveform and a legend. A second axis on the right takes the other
 // unit when voltages and currents are shown together.
 const SVGNS=$('sim-chart').namespaceURI,ticksG=$('sim-ticks'),tracesG=$('sim-traces'),gridP=$('sim-grid'),axisP=$('sim-axis'),legend=$('sim-legend');
 const PALETTE=['#4f8cff','#ff7a45','#2fbf71','#d55fd9','#e0a800','#17b3c4','#e5484d','#8d7bff'];
 const niceStep=(span,n)=>{const raw=Math.abs(span)/n||1,mag=10**Math.floor(Math.log10(raw));for(const m of [1,2,2.5,5,10])if(m*mag>=raw*0.999)return m*mag;return 10*mag;};
 const clean=v=>{const s=String(Number(v.toPrecision(6)));return s==='-0'?'0':s;};
 // Ticks over lo..hi; the range widens to whole steps so the trace never touches the frame.
 function niceAxis(lo,hi,n=5){
  if(!(hi>lo)){const d=Math.abs(hi)||1;lo-=d/2;hi+=d/2;}
  const step=niceStep(hi-lo,n),a=Math.floor(lo/step+1e-9)*step,b=Math.ceil(hi/step-1e-9)*step,ticks=[];
  for(let v=a;v<=b+step*1e-6;v+=step)ticks.push(Math.abs(v)<step*1e-9?0:v);
  return {lo:a,hi:b,ticks};
 }
 function timeTicks(end){const step=niceStep(end,5),ticks=[];for(let v=0;v<=end*(1+1e-9);v+=step)ticks.push(v);return ticks;}
 const svgEl=(tag,attrs,text)=>{const e=document.createElementNS(SVGNS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text!=null)e.textContent=text;return e;};
 // left/right: {lo,hi,unit} in display units (right may be null); time: end and unit, in display units.
 function paintFrame(left,right,tEnd,tUnit){
  const box={x0:55,x1:right?345:392,y0:10,y1:135};
  const L=niceAxis(left.lo,left.hi),R=right?niceAxis(right.lo,right.hi,L.ticks.length-1):null;
  const yL=v=>box.y1-(box.y1-box.y0)*(v-L.lo)/(L.hi-L.lo||1), yR=R?v=>box.y1-(box.y1-box.y0)*(v-R.lo)/(R.hi-R.lo||1):null;
  const tt=timeTicks(tEnd),x=t=>box.x0+(box.x1-box.x0)*t/(tEnd||1);
  let d='';for(const v of L.ticks)d+='M'+box.x0+' '+yL(v).toFixed(1)+'H'+box.x1;for(const t of tt)if(t>0)d+='M'+x(t).toFixed(1)+' '+box.y0+'V'+box.y1;
  gridP.setAttribute('d',d);
  axisP.setAttribute('d','M'+box.x0+' '+box.y0+'V'+box.y1+'H'+box.x1+(R?'V'+box.y0:''));
  const kids=[];
  for(const v of L.ticks)kids.push(svgEl('text',{x:box.x0-4,y:(yL(v)+3.5).toFixed(1),'text-anchor':'end'},clean(v)+left.unit));
  if(R)for(const v of R.ticks)kids.push(svgEl('text',{x:box.x1+4,y:(yR(v)+3.5).toFixed(1),'text-anchor':'start'},clean(v)+right.unit));
  tt.forEach((t,i)=>{const last=i===tt.length-1&&x(t)>box.x1-14;kids.push(svgEl('text',{x:x(t).toFixed(1),y:148,'text-anchor':i===0?'start':last?'end':'middle'},clean(t)+(i===tt.length-1?' '+tUnit:'')));});
  ticksG.replaceChildren(...kids);
  for(const t of chart0.querySelectorAll(':scope>text'))t.textContent='';
  return {box,x,yL,yR,L,R};
 }
 const chart0=$('sim-chart');
 function clearFrame(){ticksG?.replaceChildren();tracesG?.replaceChildren();gridP?.setAttribute('d','M55 10H392M55 45H392M55 80H392M55 115H392');axisP?.setAttribute('d','M55 10V135H392');if(legend){legend.hidden=true;legend.replaceChildren();}chart0.style.removeProperty('--trace');}
 // Scope sweep: once a run is shown, the trace keeps sweeping left to right like an oscilloscope.
 // It replays the samples ngspice already computed on a four-second loop (nothing new is simulated),
 // and follows the schematic's current-flow playhead whenever that is running, so both move together.
 const ghost=$('sim-ghost'),beam=$('sim-beam'),cursor=$('sim-cursor'),scopeBtn=$('sim-scope'),LOOP=4;
 let scope=null,scopeFrame=0,scopePaused=false,scopeHead=0,scopeLast=null,hover=false;
 const flow={live:false,playing:false,t:null};
 function syncScopeBtn(){
  if(!scopeBtn)return;
  const playing=flow.live?flow.playing:!scopePaused;
  scopeBtn.setAttribute('aria-pressed',String(!playing));scopeBtn.querySelector('span').textContent=playing?'Pause':'Play';
  scopeBtn.title=playing?'Pause the sweep':'Play the sweep';scopeBtn.querySelector('path')?.setAttribute('d',playing?'M9 6v12M15 6v12':'M8 5l11 7-11 7z');
 }
 function stopScope(){
  cancelAnimationFrame(scopeFrame);scope=null;hover=false;
  ghost?.setAttribute('points','');beam?.setAttribute('visibility','hidden');cursor?.setAttribute('visibility','hidden');
  if(scopeBtn)scopeBtn.hidden=true;
 }
 function scopeIndex(t){const time=scope.time;let lo=0,hi=time.length-1;while(lo<hi){const m=(lo+hi+1)>>1;if(time[m]<=t)lo=m;else hi=m-1;}return lo;}
 function paintScope(k){
  const p=scope.xy,[x,y]=p[k].split(',');
  line.setAttribute('points',p.slice(0,k+1).join(' '));ghost.setAttribute('points',p.slice(k).join(' '));
  beam.setAttribute('cx',x);beam.setAttribute('cy',y);cursor.setAttribute('x1',x);cursor.setAttribute('x2',x);
  if(!hover)scope.show(k);
 }
 function startScope(xy,time,show){
  stopScope();
  if(!ghost||!beam||!cursor||xy.length<2||still){line.setAttribute('points',xy.join(' '));return;}
  scope={xy,time,show};scopeHead=0;scopeLast=null;
  beam.setAttribute('visibility','visible');cursor.setAttribute('visibility','visible');
  if(scopeBtn)scopeBtn.hidden=false;syncScopeBtn();
  const t0=time[0],span=time[time.length-1]-t0;
  const tick=now=>{
   if(!scope)return;
   scopeFrame=requestAnimationFrame(tick);
   if(document.hidden||card.hidden){scopeLast=now;return;}
   const dt=scopeLast===null?0:Math.min(0.1,(now-scopeLast)/1000);scopeLast=now;
   let t;
   if(flow.live&&flow.t!==null){t=flow.t;scopeHead=span>0?(t-t0)/span*LOOP:0;}
   else{if(!scopePaused)scopeHead=(scopeHead+dt)%LOOP;t=t0+scopeHead/LOOP*span;}
   paintScope(scopeIndex(t));
  };
  scopeFrame=requestAnimationFrame(tick);
 }
 scopeBtn?.addEventListener('click',e=>{
  if(!e.isTrusted)return;
  if(flow.live){app.dispatchEvent(new CustomEvent('studio:flow-pause-request'));return;}
  scopePaused=!scopePaused;scopeLast=null;syncScopeBtn();
 });
 app.addEventListener('studio:flow-time',e=>{flow.t=Number.isFinite(e.detail?.t)?e.detail.t:null;});
 app.addEventListener('studio:flow-state',e=>{flow.live=!!e.detail?.live;flow.playing=!!e.detail?.playing;if(!flow.live)flow.t=null;else scopePaused=!flow.playing;syncScopeBtn();});
 const sweepNote=still?'':' The trace keeps sweeping through this same run, like a scope; nothing new is simulated.';
 function cardState(s,label,text){if(s!=='done')stopScope();card.dataset.state=s;st.textContent=label;if(text!==undefined)msg.textContent=text;}
 function reset(){stopScope();cancelAnimationFrame(anim);line.setAttribute('points','');T.textContent='—';I.textContent='—';N.textContent='0';OF.textContent='';
  $('sim-chart').querySelectorAll('text').forEach(a=>a.textContent='');clearFrame();
  I.closest('div').querySelector('span').textContent='Value';I.nextElementSibling.textContent='';T.nextElementSibling.textContent='';
 }
 function revealResult(){
  toSimulator();
  card.focus({preventScroll:true});
  card.scrollIntoView({block:'nearest',behavior:still?'instant':'smooth'});
 }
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
  const chart=$('sim-chart');
  chart.setAttribute('aria-label',view.quantity+' over time ('+view.unit+')');
  clearFrame();
  const frame=paintFrame({lo:min*view.valueScale,hi:view.max*view.valueScale,unit:view.unit},null,view.end*view.timeScale,view.timeUnit);
  chart.style.setProperty('--trace',PALETTE[0]);
  if(legend){const chip=document.createElement('span');chip.className='sim-chip';chip.setAttribute('role','listitem');chip.style.setProperty('--trace',PALETTE[0]);
   const it=document.createElement('button');it.type='button';it.setAttribute('aria-current','true');
   const sw=document.createElement('i');sw.setAttribute('aria-hidden','true');it.append(sw,document.createTextNode(view.quantity+' ('+view.unit+')'));chip.append(it);legend.replaceChildren(chip);legend.hidden=false;}
  T.nextElementSibling.textContent=view.timeUnit;
  I.nextElementSibling.textContent=view.unit;
  I.closest('div').querySelector('span').textContent=view.unit.endsWith('V')?'Voltage':'Current';
  const xy=([t,i])=>frame.x(t*view.timeScale).toFixed(1)+','+frame.yL(i*view.valueScale).toFixed(1);
  card.hidden=false;OF.textContent='/ '+total;
  cardState('replay','Running','Simulation running, please wait… showing the samples ngspice computed, in order.');
  const dur=still||liveRun?0:2400,t0=performance.now();liveRun=false;
  const step=now=>{
   if(!isCurrent())return;
   const k=dur?Math.min(total,Math.max(1,Math.round(total*(now-t0)/dur))):total;
   const p=pts[k-1];
   T.textContent=(view.timeScale*p[0]).toFixed(1);I.textContent=fixed(view.valueScale*p[1],3);N.textContent=String(k);
   line.setAttribute('points',pts.slice(0,k).map(xy).join(' '));
   if(k<total){anim=requestAnimationFrame(step);return;}
   cardState('done','Complete',out.version+' computed '+total+' samples in this browser in '+Math.round(out.solveMs)+' ms. A finished run isn’t a pass/fail check.'+(view.note?' '+view.note:'')+(out.probe?' Click any part on the schematic to see its own waveform.':'')+sweepNote);
   startScope(pts.map(xy),pts.map(p=>p[0]),j=>{const q=pts[j];T.textContent=(view.timeScale*q[0]).toFixed(1);I.textContent=fixed(view.valueScale*q[1],3);N.textContent=String(j+1);});
  };
  cancelAnimationFrame(anim);anim=requestAnimationFrame(step);
 });
 // Part waveforms: every node voltage and part current from the same run.
 const pickBox=$('sim-pick'),pickName=$('sim-pick-name'),pickModes=$('sim-pick-modes'),partsRow=$('sim-parts');
 let lastRun=null,picked=null,pickMode='v';
 const scaled=(values,unit)=>{
  const peak=Math.max(...values.map(Math.abs));
  for(const [f,p] of [[1,''],[1e-3,'m'],[1e-6,'µ']])if(peak>=f*0.9995)return {f,u:p+unit};
  return {f:1e-6,u:'µ'+unit};
 };
 const describe={resistor:'pin 1 to pin 2',capacitor:'pin 1 to pin 2',inductor:'pin 1 to pin 2',vdc:'+ to −',vac:'+ to −',pulse:'+ to −',
  diode:'anode to cathode',schottky:'anode to cathode',npn:'collector to emitter',nmos:'drain to source',pmos:'drain to source',motor:'+ to −',and:'output',or:'output',nand:'output',nor:'output',xor:'output',not:'output',schmitt:'output',
  led:'anode to cathode',zener:'anode to cathode',pnp:'emitter to collector',switch:'pin 1 to pin 2',pot:'pin 1 to pin 3',isrc:'+ to −',
  njfet:'drain to source',pjfet:'drain to source',opamp:'output to ground',xfmr:'primary',
  battery:'+ to −',ecap:'+ to −',lamp:'pin 1 to pin 2',bridge:'+ to −',relay:'coil',vreg:'output to ground',lm317:'output',ne555:'output to ground',lm358:'output',tl072:'output',ldr:'pin 1 to pin 2',ntc:'pin 1 to pin 2',buzzer:'+ to −',
  pbno:'pin 1 to pin 2',pbnc:'pin 1 to pin 2',spdt:'A to B',dpdt:'A1 to B1'};
 const plain=new Set(['resistor','capacitor','inductor','lamp','switch','pbno','pbnc','ldr','ntc']);
 const polarEnds={diode:['anode','cathode'],schottky:['anode','cathode'],led:['anode','cathode'],zener:['anode','cathode'],
  battery:['+','−'],vdc:['+','−'],ecap:['+','−'],buzzer:['+','−'],motor:['+','−']};
 // A diode, LED or electrolytic capacitor wired the wrong way round is named after each run,
 // with what that does, because the numbers alone (a minus sign) are easy to misread.
 function polarityNotes(out){
  const {probe,probes}=out??{};if(!probe||!probes?.parts)return [];
  const notes=[], zero=probe.time.map(()=>0), col=i=>probe.columns[probes.list[i].name];
  const node=n=>n==='0'?zero:Object.hasOwn(probes.nets,n)?col(probes.nets[n]):null, nm=n=>n==='0'?'0 V':n;
  const mean=v=>v.reduce((s,x)=>s+x,0)/(v.length||1);
  for(const [ref,part] of Object.entries(probes.parts)){
   if(!['led','diode','schottky','ecap'].includes(part.type)||!part.across)continue;
   const a=node(part.across[0]),b=node(part.across[1]);if(!a||!b)continue;
   const v=mean(a.map((x,i)=>x-b[i]));if(v>-1)continue;
   const cur=part.currents?.length?mean(col(part.currents[0]).map(x=>x*(probes.list[part.currents[0]].sign??1))):0;
   const amps=Math.abs(cur), shown=amps>=1e-3?(amps*1e3).toFixed(1)+' mA':amps>=1e-6?(amps*1e6).toFixed(0)+' µA':'almost no current';
   if(part.type==='ecap'){notes.push(ref+' is in backwards: its + side is on '+nm(part.across[0])+', '+Math.abs(v).toFixed(1)+' V below its − side on '+nm(part.across[1])+'. A real electrolytic capacitor wired this way heats up and can burst. In Edit drawing, tap '+ref+', then Reverse.');continue;}
   const kind='diode';
   notes.push(ref+' is in backwards: its anode is on '+nm(part.across[0])+' and its cathode on '+nm(part.across[1])+', so it sees '+Math.abs(v).toFixed(1)+' V the wrong way'+
    (amps>=1e-3?' and '+shown+' flows backwards through it. '+(part.type==='led'?'A real LED blocks only about 5 V the wrong way, so one wired like this would likely be damaged.':'A real '+kind+' passing that much current backwards would likely be damaged.'):', so it blocks'+(part.type==='led'?' and stays dark.':'.'))+
    ' In Edit drawing, tap '+ref+', then Reverse.');
  }
  return notes;
 }
 function showPolarity(out){
  let box=$('sim-polarity');
  const notes=polarityNotes(out);
  if(!notes.length){if(box)box.remove();return;}
  if(!box){box=document.createElement('div');box.id='sim-polarity';box.className='sim-polarity';box.setAttribute('role','status');$('sim-msg').after(box);}
  box.replaceChildren(...notes.map(t=>{const q=document.createElement('p');q.textContent=t;return q;}));
 }
 // Part check after each run: a part pushed past its rating is drawn burnt (a flash, then
 // charred with smoke rising) or hot (a glowing pulse), and listed under the graph with why.
 function clearBurn(){
  for(const g of document.querySelectorAll('.ss-symbols>g.is-burnt,.ss-symbols>g.is-hot'))g.classList.remove('is-burnt','is-hot');
  for(const g of document.querySelectorAll('.burn-fx'))g.remove();
  $('sim-burn')?.remove();
 }
 function showBurn(run){
  clearBurn();
  if(typeof globalThis.ohmspireBurnCheck!=='function'||!drawnParts)return;
  let res=null;try{res=globalThis.ohmspireBurnCheck({graph:{components:drawnParts},probe:run.probe,probes:run.probes});}catch{res=null;}
  if(!res)return;
  const box=document.createElement('div');box.id='sim-burn';box.className='sim-burn';box.setAttribute('role','status');
  const head=document.createElement('p');head.className='sim-burn-head';
  head.textContent=res.parts.length?(res.parts.filter(p=>p.state==='burnt').length?'Part check: something burnt':'Part check: running hot'):'Part check: every part is within its rating ('+res.checked+' checked)';
  box.append(head);
  if(res.parts.length){const ul=document.createElement('ul');
   for(const q of res.parts){const li=document.createElement('li');li.className='is-'+q.state;li.textContent=q.text;ul.append(li);}
   box.append(ul);}
  ($('sim-polarity')??$('sim-msg')).after(box);
  const calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
  for(const svg of document.querySelectorAll('#schematic svg')){
   const ns=svg.namespaceURI;
   for(const q of res.parts){
    const g=svg.querySelector('.ss-symbols>g[data-ref="'+q.ref+'"]');if(!g)continue;
    g.classList.add(q.state==='burnt'?'is-burnt':'is-hot');
    const m=(g.getAttribute('transform')??'').match(/-?\d+(?:\.\d+)?/g)?.map(Number);if(!m||m.length<6)continue;
    const [x,y]=[m[4],m[5]];
    const fx=document.createElementNS(ns,'g');fx.setAttribute('class','burn-fx is-'+q.state+(calm?' is-calm':''));fx.setAttribute('pointer-events','none');
    if(q.state==='burnt'){
     const flash=document.createElementNS(ns,'circle');for(const [k,v] of Object.entries({cx:x,cy:y,r:140,class:'burn-flash'}))flash.setAttribute(k,v);fx.append(flash);
     for(let i=0;i<4;i++){const c=document.createElementNS(ns,'circle');
      for(const [k,v] of Object.entries({cx:x+110+(i%2)*40,cy:y-20-i*10,r:30+i*5,class:'burn-smoke','style':'animation-delay:'+(i*0.55).toFixed(2)+'s'}))c.setAttribute(k,v);fx.append(c);}
    }
    const w=q.state==='burnt'?190:150, tag=document.createElementNS(ns,'g');tag.setAttribute('class','burn-tag');
    const r=document.createElementNS(ns,'rect'), t=document.createElementNS(ns,'text');
    for(const [k,v] of Object.entries({x:x-w/2,y:y-210,width:w,height:62,rx:14}))r.setAttribute(k,v);
    for(const [k,v] of Object.entries({x,y:y-164,'text-anchor':'middle'}))t.setAttribute(k,v);
    t.textContent=q.state==='burnt'?'Burnt':'Hot';tag.append(r,t);fx.append(tag);
    svg.append(fx);
   }
  }
 }
 function traces(hit){
  const {probe,probes}=lastRun, col=i=>probe.columns[probes.list[i].name], zero=probe.time.map(()=>0);
  const node=n=>n==='0'?zero:Object.hasOwn(probes.nets,n)?col(probes.nets[n]):null;
  if(hit.kind==='net'){const v=node(hit.id);return v?[{key:'v',label:'Voltage',title:'Voltage at '+hit.id+' (to ground)',unit:'V',values:v}]:[];}
  const part=probes.parts[hit.id];
  if(!part)return [];
  const out=[];
  if(part.across){let [na,nb]=part.across, a=node(na), b=node(nb);
   if(a&&b){
    // Name the two nodes, so the sign reads plainly: "R1 voltage, N1 to N2" is N1 minus N2.
    // A part with no polarity is read from its higher end, so a plain resistor never shows a minus.
    const mean=v=>v.reduce((s,x)=>s+x,0)/(v.length||1), nm=n=>n==='0'?'0 V':n;
    if(plain.has(part.type)&&mean(a)<mean(b))[na,nb,a,b]=[nb,na,b,a];
    const ends=polarEnds[part.type];
    out.push({key:'v',label:'Voltage',title:hit.id+' voltage, '+(ends?ends[0]+' ('+nm(na)+') to '+ends[1]+' ('+nm(nb)+')':plain.has(part.type)?nm(na)+' to '+nm(nb):(describe[part.type]??'across')),unit:'V',values:a.map((x,i)=>x-b[i])});
   }}
  for(const i of part.currents){const row=probes.list[i];
   out.push({key:'i'+i,label:row.label,title:hit.id+' '+row.label.toLowerCase(),unit:'A',values:col(i).map(x=>x*(row.sign??1))});}
  return out;
 }
 // Waveforms on the graph: each part or node you pick is added in its own colour, up to six;
 // picking a part already shown swaps its waveform (voltage or current) in place.
 let shown=[],active=null,colourNext=0;
 function draw(trace,hit){
  cancelAnimationFrame(anim);
  const id=hit?(hit.kind+':'+hit.id):'pick';
  const name=(hit?.kind==='net'?'Node '+hit.id:hit?.id??'')+(trace.label&&hit?.kind!=='net'?' '+trace.label.toLowerCase():'');
  const at=shown.findIndex(s=>s.id===id);
  const entry={id,hit,trace,name,colour:at>=0?shown[at].colour:PALETTE[colourNext++%PALETTE.length]};
  if(at>=0)shown[at]=entry;else{shown.push(entry);if(shown.length>6)shown.shift();}
  active=entry;
  render();
 }
 function render(){
  if(!active||!lastRun)return;
  const view=lastRun.view,time=lastRun.probe.time,chart=$('sim-chart');
  // One axis per unit: the active waveform's unit on the left, the other unit on the right.
  const units=[active.trace.unit,...new Set(shown.map(s=>s.trace.unit).filter(u=>u!==active.trace.unit))];
  const axisFor=u=>{const vals=shown.filter(s=>s.trace.unit===u).flatMap(s=>s.trace.values);
   const {f,u:pu}=scaled(vals,u);return {f,unit:pu,lo:Math.min(0,...vals)/f,hi:Math.max(0,...vals)/f};};
  const left=axisFor(units[0]),right=units[1]?axisFor(units[1]):null;
  const frame=paintFrame(left,right,view.end*view.timeScale,view.timeUnit);
  const xyOf=s=>{const ax=s.trace.unit===units[0]?left:right,y=s.trace.unit===units[0]?frame.yL:frame.yR;
   return time.map((t,i)=>frame.x(t*view.timeScale).toFixed(1)+','+y(s.trace.values[i]/ax.f).toFixed(1));};
  tracesG.replaceChildren(...shown.filter(s=>s!==active).map(s=>svgEl('polyline',{points:xyOf(s).join(' '),stroke:s.colour})));
  chart.style.setProperty('--trace',active.colour);
  chart.setAttribute('aria-label',shown.map(s=>s.name).join(', ')+' over time');
  const f=active.trace.unit===units[0]?left.f:right.f,u=active.trace.unit===units[0]?left.unit:right.unit;
  const showAt=i=>{T.textContent=String(Number((view.timeScale*time[i]).toPrecision(4)));I.textContent=fixed(active.trace.values[i]/f,3);N.textContent=String(i+1);};
  T.nextElementSibling.textContent=view.timeUnit;I.nextElementSibling.textContent=u;
  I.closest('div').querySelector('span').textContent=active.trace.unit==='V'?'Voltage':'Current';
  N.textContent=String(time.length);OF.textContent='/ '+time.length;
  showAt(time.length-1);
  chart.onpointermove=e=>{const r=chart.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*400;
   const t=Math.max(0,Math.min(1,(x-frame.box.x0)/(frame.box.x1-frame.box.x0)))*view.end;let k=0;while(k<time.length-1&&time[k]<t)k++;hover=true;showAt(k);};
  chart.onpointerleave=()=>{hover=false;showAt(time.length-1);};
  pickName.textContent=active.trace.title;
  if(legend){
   legend.replaceChildren(...shown.map(s=>{
    const chip=document.createElement('span');chip.className='sim-chip';chip.setAttribute('role','listitem');chip.style.setProperty('--trace',s.colour);
    const b=document.createElement('button');b.type='button';b.setAttribute('aria-current',String(s===active));
    b.title=s===active?s.trace.title:'Read '+s.name;
    const sw=document.createElement('i');sw.setAttribute('aria-hidden','true');b.append(sw,document.createTextNode(s.name));
    b.addEventListener('click',()=>{active=s;render();});chip.append(b);
    if(shown.length>1){const x=document.createElement('button');x.type='button';x.className='sim-chip-x';x.textContent='×';x.setAttribute('aria-label','Remove '+s.name+' from the graph');
     x.addEventListener('click',()=>{shown=shown.filter(q=>q!==s);if(active===s)active=shown.at(-1);render();});chip.append(x);}
    return chip;}));
   legend.hidden=false;
  }
  cardState('done','Complete','Showing '+shown.map(s=>s.name).join(', ')+'. Tap another part to add its waveform in a new colour; tap a name below the graph to read it, or × to remove it.'+sweepNote);
  startScope(xyOf(active),time,showAt);
 }
 function showPick(hit){
  picked=hit;
  app.dispatchEvent(new CustomEvent('studio:pick-mark',{detail:hit}));
  const live=lastRun&&lastRun.revision===app.dataset.revision&&$('series-results').dataset.runId===String(lastRun.runId)&&app.dataset.integrity==='valid';
  card.hidden=false;
  if(!live){
   pickBox.hidden=true;
   cardState('na','Not run',runBtn.disabled?'There is no waveform for '+hit.id+'. '+($('series-unavailable').textContent||'Simulation isn’t available for this circuit').replace(/\.$/,'')+'.':'Press Simulate to see the waveform for '+hit.id+'.');
   return;
  }
  if(!lastRun.probe||!lastRun.probes){pickBox.hidden=true;cardState('na','Not available','Part waveforms aren’t available for this run.');return;}
  const list=traces(hit);
  if(!list.length){pickBox.hidden=true;cardState('done','Complete',hit.type==='ground'||hit.id==='0'?'Ground is the 0 V reference, so it has no waveform of its own.':'There is no waveform for '+hit.id+'.');return;}
  if(!list.some(t=>t.key===pickMode))pickMode=(list.find(t=>t.key[0]===pickMode[0])??list[0]).key;
  pickModes.replaceChildren(...list.map(t=>{const b=document.createElement('button');b.type='button';b.textContent=t.label;
   b.setAttribute('aria-pressed',String(t.key===pickMode));b.addEventListener('click',()=>{pickMode=t.key;showPick(picked);});return b;}));
  pickModes.hidden=list.length<2;pickBox.hidden=false;
  draw(list.find(t=>t.key===pickMode),hit);
  for(const b of partsRow.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.kind===hit.kind&&b.dataset.id===hit.id));
 }
 function listParts(){
  partsRow.replaceChildren();
  if(!lastRun?.probe||!lastRun.probes){partsRow.hidden=true;return;}
  const label=document.createElement('p');label.textContent='Waveform for:';
  partsRow.append(label);
  const add=(kind,id,text)=>{const b=document.createElement('button');b.type='button';b.dataset.kind=kind;b.dataset.id=id;b.textContent=text;
   b.setAttribute('aria-pressed','false');b.addEventListener('click',()=>showPick({kind,id}));partsRow.append(b);};
  for(const ref of Object.keys(lastRun.probes.parts))add('part',ref,ref);
  for(const net of Object.keys(lastRun.probes.nets))add('net',net,'Node '+net);
  partsRow.hidden=false;
 }
 // On phones the waveform lives on the Simulator tab.
 const toSimulator=()=>{if(matchMedia('(max-width:719px)').matches)document.querySelector('.studio-tabs [data-view=simulator]')?.click();};
 runBtn.addEventListener('click',()=>{if(!runBtn.disabled)toSimulator();});
 // While editing the drawing, a tap selects the part to edit and the page stays put.
 app.addEventListener('studio:pick',e=>{if(editing)return;showPick(e.detail);revealResult();});
 document.addEventListener('simulation:completed',e=>{
  const out=e.detail;
  if(out.revision!==app.dataset.revision||app.dataset.integrity!=='valid'||$('series-results').dataset.runId!==String(out.runId))return;
  lastRun={revision:out.revision,runId:out.runId,probe:out.probe??null,probes:out.probes??null,view:out.view??studioSimulationDisplay(out.profileId)};
  showPolarity(lastRun);
  showBurn(lastRun);
  picked=null;pickBox.hidden=true;shown=[];active=null;colourNext=0;listParts();
  if(keepPick){const k=keepPick;keepPick=null;showPick(k);}
  if(liveNoteText.startsWith('Running'))liveNote('Updated. The graph shows the new run.');
 });

 // Live controls: flip a switch or move a potentiometer and the circuit runs
 // again. Each change is redrawn and checked before it is simulated.
 const liveBox=$('sim-live');
 let liveParts=null,keepPick=null,liveNoteText='';
 const choices={switch:['Closed','Open'],pbno:['Released','Held'],pbnc:['Released','Held'],spdt:['At A','At B'],dpdt:['At A','At B']};
 function liveNote(text){liveNoteText=text;const el=liveBox?.querySelector('.sim-live-msg');if(el)el.textContent=text;}
 function ask(event,ref,value){if(event.isTrusted)app.dispatchEvent(new CustomEvent('studio:retune-request',{detail:{ref,value}}));}
 function renderLive(){
  if(!liveBox)return;
  liveBox.replaceChildren();
  if(!liveParts){liveBox.hidden=true;return;}
  const head=document.createElement('p');head.className='sim-live-head';head.textContent='Change a part and the circuit runs again';
  liveBox.append(head);
  for(const part of liveParts){
   const row=document.createElement('div');row.className='sim-live-row';
   const name=document.createElement('span');name.className='sim-live-name';name.textContent=part.ref;
   if(part.type==='pot'){
    const m=/^(.+) at (\d{1,3})%$/.exec(part.value);if(!m)continue;
    const slider=document.createElement('input');slider.type='range';slider.min='0';slider.max='100';slider.step='1';slider.value=m[2];
    slider.id='sim-live-'+part.ref;slider.setAttribute('aria-label',part.ref+' wiper position in percent');
    const out=document.createElement('output');out.htmlFor=slider.id;out.textContent=m[2]+'%';
    slider.addEventListener('input',()=>{out.textContent=slider.value+'%';});
    slider.addEventListener('change',e=>{if(slider.value!==m[2])ask(e,part.ref,m[1]+' at '+slider.value+'%');});
    row.append(name,slider,out);
   }else{
    const group=document.createElement('div');group.className='sim-live-seg';group.setAttribute('role','group');group.setAttribute('aria-label',part.ref+' position');
    for(const v of choices[part.type]){
     const b=document.createElement('button');b.type='button';b.textContent=v;b.setAttribute('aria-pressed',String(part.value===v));
     b.addEventListener('click',e=>{if(part.value!==v)ask(e,part.ref,v);});group.append(b);
    }
    row.append(name,group);
    if(!choices[part.type].includes(part.value)){const now=document.createElement('small');now.textContent='Now: '+part.value;row.append(now);}
   }
   liveBox.append(row);
  }
  const msgEl=document.createElement('p');msgEl.className='sim-live-msg';msgEl.setAttribute('aria-live','polite');msgEl.textContent=liveNoteText;
  liveBox.append(msgEl);liveBox.hidden=false;
 }
 app.addEventListener('studio:simulation-state',({detail})=>{if(['failed','startup_failed','not_run'].includes(detail.phase)&&liveNoteText.startsWith('Running'))liveNote('That run didn’t finish, so the graph is empty. The simulator shows why.');});
 app.addEventListener('studio:admitted',e=>{liveParts=e.detail?.parts??null;if(!liveParts)liveNoteText='';renderLive();});
 // Editing the drawn circuit. Every change is redrawn and re-checked by Studio
 // before it shows; a change that doesn't pass leaves the circuit as it was.
 const editToggle=$('edit-schematic'), editBox=$('schem-edit');
 let drawnParts=null, drawnDraft=null, hasGround=false, editing=false, editRef=null, editBusy=false, editNote='', canUndo=false, canRedo=false;
 // Picking a part from the palette: the next tap on the drawing puts it there.
 let placeType=null, paletteQuery='';
 const looseNet=n=>/^NC_\d+$/.test(n);
 // Drawing a wire: off, waiting for the first pin, or holding it until the second pin is clicked.
 let wire=false, wireFrom=null, foldedForEdit=false, editNet=null, wasDraft=false;
 const wireNote='Press on a pin end (a dot) or a wire and drag to where the wire goes. Let go on an empty spot to put a corner there, then drag on from it. Tapping one dot and then another works too.';
 function setWire(on,from=null){
  wire=on;wireFrom=on?from:null;
  if(on)app.dataset.wire='on';else delete app.dataset.wire;
  app.dispatchEvent(new CustomEvent('studio:wire-mode',{detail:{on,from:wireFrom}}));
 }
 // Editing gets the room: the chat folds away and the schematic grows, then both come back on Done.
 // While a part waits to be placed, a banner on the drawing says so, and the drawing is
 // brought into view, so the next tap on a phone lands on it and not on the list.
 const partWord=t=>t==='ground'?'ground symbol':/^[A-Z0-9]{2,}/.test(kindName(t))?kindName(t):kindName(t).toLowerCase();
 function placeBanner(){
  document.querySelector('.place-hint')?.remove();
  const s=document.getElementById('schematic');if(!placeType||!s)return;
  const b=document.createElement('div');b.className='place-hint';b.setAttribute('role','status');
  const t=document.createElement('span');t.textContent='Tap the drawing where the '+partWord(placeType)+' goes';
  const x=document.createElement('button');x.type='button';x.textContent='Cancel';
  x.addEventListener('click',()=>{setPlace(null);editNote='';renderEdit();});
  b.append(t,x);s.append(b);
 }
 function setPlace(type){
  placeType=type;
  if(type){app.dataset.place='on';delete app.dataset.tool;}else delete app.dataset.place;
  placeBanner();
 }
 // The editor's tools, as in a SPICE editor: select, wire, cut and label. Placing a part is its own step.
 let paletteOpen=true;
 const toolNotes={select:'Tap a part or a wire to edit it. Drag a part to move it, or drag a wire to move the whole branch it joins.',wire:wireNote,
  cut:'Tap a piece of wire to cut it. The pins on the far side get a node of their own.',label:'Tap a wire to name its node.'};
 const toolNow=()=>wire?'wire':app.dataset.tool==='cut'?'cut':app.dataset.tool==='label'?'label':'select';
 function setTool(t){
  setPlace(null);
  if(t!=='wire')setWire(false);
  if(t==='cut'||t==='label')app.dataset.tool=t;else delete app.dataset.tool;
  if(t==='wire')setWire(true);
  if(t!=='select'){editRef=null;if(t!=='label')editNet=null;app.dispatchEvent(new CustomEvent('studio:pick-mark',{detail:null}));}
  editNote=toolNotes[t];
 }
 function setBig(on){
  app.classList.toggle('editing-big',on);
  if(!on)setPlace(null);
  app.dispatchEvent(new CustomEvent('studio:wire-mode',{detail:{on:wire,from:wireFrom}}));
  if(on&&!app.classList.contains('chat-folded')){document.querySelector('.studio-fold')?.click();foldedForEdit=true;}
  else if(!on&&foldedForEdit){foldedForEdit=false;if(app.classList.contains('chat-folded'))document.querySelector('.studio-unfold')?.click();}
  if(!on){setWire(false);delete app.dataset.tool;}
  dispatchEvent(new Event('resize'));
 }
 const editAsk=(event,detail)=>{if(event.isTrusted&&!editBusy)app.dispatchEvent(new CustomEvent('studio:edit-request',{detail}));};
 const icon=d=>'<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>';
 function editButton(label,svg,onClick,{text='',disabled=false,cls=''}={}){
  const b=document.createElement('button');b.type='button';b.className='edit-btn'+(cls?' '+cls:'');b.setAttribute('aria-label',label);b.title=label;
  b.innerHTML=svg+(text?'<span>'+text+'</span>':'');b.disabled=disabled||editBusy;b.addEventListener('click',onClick);return b;
 }
 function renderEdit(){
  if(!editToggle||!editBox)return;
  editToggle.hidden=!drawnParts;
  if(!drawnParts){editing=false;editRef=null;}
  if(app.classList.contains('editing-big')!==editing)setBig(editing);
  editToggle.setAttribute('aria-pressed',String(editing));
  editToggle.classList.toggle('is-on',editing);
  editBox.hidden=!editing;
  if(!editing){editBox.replaceChildren();return;}
  const part=drawnParts.find(p=>p.ref===editRef)??null;
  if(!part)editRef=null;
  editBox.replaceChildren();
  const head=document.createElement('div');head.className='edit-head';
  const title=document.createElement('p');title.className='edit-title';
  if(part||!drawnNets().includes(editNet))editNet=null;
  title.textContent=part?'Editing '+part.ref+' · '+(globalThis.ohmspireStudioText?.partName[part.type]??part.type):editNet?'Wire on node '+(editNet==='0'?'0 (ground)':editNet):'Tap a part or a wire on the drawing to edit it';
  const history=document.createElement('div');history.className='edit-history';
  history.append(
   editButton('Undo',icon('M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3'),e=>editAsk(e,{op:'undo'}),{disabled:!canUndo}),
   editButton('Redo',icon('m15 14 5-5-5-5M20 9H9a5 5 0 0 0 0 10h3'),e=>editAsk(e,{op:'redo'}),{disabled:!canRedo}),
   editButton('Finish editing',icon('M5 12l4 4 10-10'),e=>{editing=false;renderEdit();if(app.dataset.integrity==='draft')editAsk(e,{op:'finish'});},{text:'Done',cls:'edit-done'}));
  head.append(title,history);editBox.append(head);
  const bar=document.createElement('div');bar.className='edit-toolbar';bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','Editing tools');
  const now=toolNow(), tool=(t,label,d,text,key)=>{
   const b=editButton(label+' ('+key+')',icon(d),()=>{setTool(t===now&&t!=='select'?'select':t);renderEdit();},{text,cls:'edit-tool'+(t===now&&!placeType?' is-on':'')});
   b.setAttribute('aria-pressed',String(t===now&&!placeType));return b;};
  const parts=editButton((paletteOpen?'Hide':'Show')+' the parts list (P)',icon('M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z'),()=>{paletteOpen=!paletteOpen;renderEdit();},{text:'Parts',cls:'edit-tool'+(paletteOpen?' is-on':'')});
  parts.setAttribute('aria-expanded',String(paletteOpen));
  const gnd=editButton('Place the ground symbol (G)',icon('M12 4v8M6 12h12M8.5 15.5h7M10.5 19h3'),()=>{setTool('select');setPlace('ground');editNote='Now tap the drawing where ground goes.';renderEdit();},
   {text:'Ground',cls:'edit-tool'+(placeType==='ground'?' is-on':'')});
  bar.append(parts,
   tool('select','Select and move','M5 3l13 8-6 1.5L9 19z','Select','Esc'),
   tool('wire',wire?'Stop drawing wires':'Draw a wire between two pins','M4 18h5V6h6v12h5',wire?'Wiring…':'Wire','W'),
   tool('cut','Cut a wire','M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.1 7.9 20 20M8.1 16.1 20 4','Cut','X'),
   tool('label','Name a node','M3 12V4h8l10 10-8 8zM7.5 7.5h.01','Label','N'),gnd);
  editBox.append(bar);
  const msg=document.createElement('p');msg.className='edit-msg';msg.setAttribute('aria-live','polite');msg.textContent=editNote;editBox.append(msg);
  if(part){
   const tools=document.createElement('div');tools.className='edit-tools';
   const pad=document.createElement('div');pad.className='edit-pad';pad.setAttribute('role','group');pad.setAttribute('aria-label','Move '+part.ref);
   for(const [label,d,dx,dy] of [['Move left','M15 6l-6 6 6 6',-1,0],['Move up','M6 15l6-6 6 6',0,-1],['Move down','M6 9l6 6 6-6',0,1],['Move right','M9 6l6 6-6 6',1,0]])
    pad.append(editButton(label+' '+part.ref,icon(d),e=>editAsk(e,{op:'move',ref:part.ref,dx,dy})));
   tools.append(pad,
    editButton('Rotate '+part.ref,icon('M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7'),e=>editAsk(e,{op:'rotate',ref:part.ref}),{text:'Rotate'}),
    editButton('Flip '+part.ref,icon('M12 3v18M8 7 4 12l4 5M16 7l4 5-4 5'),e=>editAsk(e,{op:'mirror',ref:part.ref}),{text:'Flip'}),
    ...(['led','diode','schottky','zener','ecap','battery','vdc','buzzer','motor'].includes(part.type)?[editButton('Turn '+part.ref+' around (swap its + and − or A and K)',icon('M7 7h11l-3-3M17 17H6l3 3'),e=>editAsk(e,{op:'reverse',ref:part.ref}),{text:'Reverse'})]:[]),
    editButton('Copy '+part.ref+' in parallel',icon('M9 9h11v11H9zM5 15H4V4h11v1'),e=>editAsk(e,{op:'duplicate',ref:part.ref}),{text:'Copy'}),
    editButton('Delete '+part.ref,icon('M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3'),e=>editAsk(e,{op:'delete',ref:part.ref}),{text:'Delete',cls:'edit-danger'}));
   editBox.append(tools);
   // Connections: each pin's node, changeable to any node already in the circuit.
   const wires=document.createElement('div');wires.className='edit-wires';
   const nets=drawnNets();
   for(const [pin,net] of Object.entries(part.pins??{})){
    const id='edit-pin-'+part.ref+'-'+pin;
    const row=document.createElement('label');row.className='edit-wire';row.htmlFor=id;
    const name=document.createElement('span');name.textContent=pinName(part.type,pin);
    const pick=document.createElement('select');pick.id=id;pick.disabled=editBusy;
    const nc=document.createElement('option');nc.value='';nc.textContent='Not connected';nc.selected=looseNet(net);pick.append(nc);
    for(const n of nets){const o=document.createElement('option');o.value=n;o.textContent=n==='0'?'0 (ground)':n;o.selected=n===net;pick.append(o);}
    pick.addEventListener('change',e=>editAsk(e,pick.value?{op:'connect',ref:part.ref,pin,net:pick.value}:{op:'loose',ref:part.ref,pin}));
    row.append(name,pick);wires.append(row);
   }
   if(wires.children.length)editBox.append(wires);
   if(!['bridge','opamp','diode','schottky','npn','pnp','nmos','pmos','njfet','pjfet','ground'].includes(part.type)){
    const form=document.createElement('form');form.className='edit-value';
    const id='edit-value-'+part.ref;
    const lab=document.createElement('label');lab.htmlFor=id;lab.textContent='Value';
    const input=document.createElement('input');input.id=id;input.value=part.value;input.autocomplete='off';input.spellcheck=false;input.maxLength=24;input.disabled=editBusy;
    const set=document.createElement('button');set.type='submit';set.className='edit-btn edit-set';set.textContent='Set';set.disabled=editBusy;
    form.addEventListener('submit',e=>{e.preventDefault();const v=globalThis.ohmspireStudioText?.editValue(part,input.value)??null;if(v===null){editNote='That value isn’t in a form Studio reads. Keep the unit, for example '+part.value+'.';renderEdit();return;}editAsk(e,{op:'value',ref:part.ref,value:v});});
    form.append(lab,input,set);editBox.append(form);
   }
  }
  if(!part&&editNet){
   // A wire: each pin on this node can be moved to another dot, or disconnected.
   const list=document.createElement('div');list.className='edit-wires';
   for(const p of drawnParts??[])for(const [pin,net] of Object.entries(p.pins??{})){
    if(net!==editNet||p.type==='ground')continue;
    const row=document.createElement('div');row.className='edit-wire';
    const name=document.createElement('span');name.textContent=p.ref+' '+pinName(p.type,pin);
    const mv=document.createElement('button');mv.type='button';mv.className='edit-btn';mv.textContent='Move';mv.disabled=editBusy;
    mv.setAttribute('aria-label','Move the wire from '+p.ref+' '+pinName(p.type,pin)+' to another pin');
    mv.addEventListener('click',()=>{setWire(true,{ref:p.ref,pin,name:p.ref+' '+pinName(p.type,pin),net,move:true});editNote='Click the dot to move '+p.ref+' '+pinName(p.type,pin)+' to.';renderEdit();});
    const cut=document.createElement('button');cut.type='button';cut.className='edit-btn edit-danger';cut.textContent='Disconnect';cut.disabled=editBusy;
    cut.setAttribute('aria-label','Disconnect '+p.ref+' '+pinName(p.type,pin)+' from this wire');
    cut.addEventListener('click',e=>editAsk(e,{op:'loose',ref:p.ref,pin}));
    row.append(name,mv,cut);list.append(row);
   }
   editBox.append(list);
   if(editNet!=='0'){
    const form=document.createElement('form');form.className='edit-value edit-label';
    const id='edit-label-'+editNet;
    const lab=document.createElement('label');lab.htmlFor=id;lab.textContent='Label';
    const input=document.createElement('input');input.id=id;input.autocomplete='off';input.spellcheck=false;input.maxLength=16;input.disabled=editBusy;
    input.placeholder='VOUT';input.value=/^N\d+$/.test(editNet)||looseNet(editNet)?'':editNet;
    const set=document.createElement('button');set.type='submit';set.className='edit-btn edit-set';set.textContent='Set';set.disabled=editBusy;
    form.addEventListener('submit',e=>{e.preventDefault();if(!input.value.trim())return;editAsk(e,{op:'label',net:editNet,name:input.value});});
    form.append(lab,input,set);editBox.append(form);
    if(toolNow()==='label')queueMicrotask(()=>{if(document.activeElement===document.body||!editBox.contains(document.activeElement))input.focus();});
   }
  }
  // The parts list stays open while editing, so parts can be placed one after another.
  if(!editNet&&paletteOpen&&toolNow()==='select')editBox.append(renderPalette());
  if(drawnDraft?.problems?.length)editBox.append(renderProblems());
 }
 const partDefaults={resistor:'1 kΩ',capacitor:'10 µF',ecap:'100 µF',inductor:'1 mH',pot:'10 kΩ at 50%',ldr:'LDR at 100 lux',ntc:'10 kΩ NTC at 50 degC',
  diode:'Silicon diode',schottky:'Schottky',led:'Red LED 2 V 20 mA',zener:'5.1 V Zener',npn:'NPN BJT',pnp:'PNP BJT',nmos:'N-channel MOSFET',pmos:'P-channel MOSFET',
  njfet:'N-channel JFET',pjfet:'P-channel JFET',vdc:'5 V',vac:'5 V peak',battery:'9 V',isrc:'1 mA',switch:'Closed',pbno:'Released',pbnc:'Released',
  relay:'12 V relay',lamp:'12 V 5 W',buzzer:'5 V 30 mA buzzer',motor:'12 V motor',xfmr:'2:1',bridge:'Bridge rectifier',opamp:'Ideal op-amp',
  lm358:'LM358',tl072:'TL072',ne555:'NE555',vreg:'7805',lm317:'LM317',not:'SN74LVC1G04',schmitt:'SN74LVC1G14',and:'SN74LVC1G08',or:'SN74LVC1G32',nand:'SN74LVC1G00',nor:'SN74LVC1G02',xor:'SN74LVC1G86'};
 const partLabel=t=>{const n=globalThis.ohmspireStudioText?.partName[t]??t;return n.charAt(0).toUpperCase()+n.slice(1);};
 let addType='resistor';
 const partWords={resistor:'R res ohm',capacitor:'C cap',ecap:'C cap electrolytic polarised',inductor:'L coil choke',pot:'RV pot variable resistor',ldr:'light sensor photo',ntc:'thermistor temperature',
  diode:'D rectifier',schottky:'D diode',led:'D light diode',zener:'D diode regulator',npn:'Q BJT transistor',pnp:'Q BJT transistor',nmos:'Q FET transistor',pmos:'Q FET transistor',
  njfet:'Q FET transistor',pjfet:'Q FET transistor',vdc:'V source battery supply',vac:'V source sine mains',battery:'BT cell supply',isrc:'I source',switch:'S toggle',pbno:'SW button switch',pbnc:'SW button switch',
  relay:'K coil',lamp:'LP bulb light',buzzer:'BZ sounder',motor:'M DC',xfmr:'T',bridge:'BR rectifier',opamp:'U amplifier',lm358:'U op-amp',tl072:'U op-amp',ne555:'U timer 555',vreg:'U regulator 7805',lm317:'U regulator',
  and:'U logic gate',or:'U logic gate',nand:'U logic gate',nor:'U logic gate',xor:'U logic gate',not:'U logic gate inverter',schmitt:'U logic gate trigger',ground:'GND 0V earth reference'};
 const groups=[['Passive',['resistor','capacitor','ecap','inductor','pot','ldr','ntc']],['Sources',['ground','vdc','battery','vac','isrc']],['Diodes',['diode','led','zener','schottky','bridge']],
  ['Transistors',['npn','pnp','nmos','pmos','njfet','pjfet']],['Chips',['opamp','lm358','tl072','ne555','vreg','lm317']],['Logic',['and','or','nand','nor','xor','not','schmitt']],
  ['Switches and loads',['switch','pbno','pbnc','relay','lamp','buzzer','motor','xfmr']]];
 const kindName=t=>t==='ground'?'Ground (0 V)':partLabel(t);
 // The palette: every part Studio can draw, searchable. Pick one, then tap the drawing where it goes.
 // Each part in the list shows its own schematic symbol, drawn from the same art as the drawing.
 const iconCache=new Map();
 function partIcon(t){
  const sym=globalThis.reviewPolicy?.symbols?.[t];
  if(!sym?.art||!Array.isArray(sym.body))return null;
  if(!iconCache.has(t)){
   const xs=[sym.body[0],sym.body[2]],ys=[sym.body[1],sym.body[3]];
   for(const {at} of Object.values(sym.pins??{}))if(Array.isArray(at)){xs.push(at[0]);ys.push(at[1]);}
   const x0=Math.min(...xs)-20,y0=Math.min(...ys)-20,w=Math.max(...xs)+20-x0,h=Math.max(...ys)+20-y0,side=Math.max(w,h);
   // The HTML parser puts an svg tag in the SVG namespace by itself.
   const tpl=document.createElement('template');
   tpl.innerHTML='<svg class="edit-part-icon" aria-hidden="true" fill="none" stroke="currentColor" viewBox="'+[x0-(side-w)/2,y0-(side-h)/2,side,side].join(' ')+'" stroke-width="'+Math.max(7,side/26)+'">'+sym.art+'</svg>';
   iconCache.set(t,tpl.content.firstElementChild);
  }
  return iconCache.get(t).cloneNode(true);
 }
 // On a phone the list can push the drawing off screen: bring it back so the next tap lands on it.
 function showDrawing(){const s=document.getElementById('schematic');if(!s)return;const r=s.getBoundingClientRect();if(r.top<0||r.top>innerHeight*0.5)s.scrollIntoView({block:'start',behavior:'smooth'});}
 function renderPalette(){
  const box=document.createElement('div');box.className='edit-palette';
  const top=document.createElement('div');top.className='edit-palette-top';
  const sl=document.createElement('label');sl.htmlFor='edit-search';sl.className='sr';sl.textContent='Search parts';
  const search=document.createElement('input');search.type='search';search.id='edit-search';search.placeholder='Search parts: resistor, LED, 555…';search.value=paletteQuery;search.autocomplete='off';search.spellcheck=false;search.disabled=editBusy;
  top.append(sl,search);
  const list=document.createElement('div');list.className='edit-palette-list';
  const items=[];
  for(const [title,types] of groups){
   const sec=document.createElement('div');sec.className='edit-palette-group';
   const h=document.createElement('p');h.className='edit-palette-head';h.textContent=title;sec.append(h);
   for(const t of types){
    if(t!=='ground'&&!(t in partDefaults)||t!=='ground'&&!globalThis.ohmspireStudioText?.partName[t])continue;
    const b=document.createElement('button');b.type='button';b.className='edit-btn edit-part'+(placeType===t?' is-on':'');
    const art=partIcon(t), nm=document.createElement('span');nm.textContent=kindName(t);if(art)b.append(art);b.append(nm);
    b.dataset.type=t;b.setAttribute('aria-pressed',String(placeType===t));b.disabled=editBusy;
    b.addEventListener('click',()=>{
     if(placeType===t){setPlace(null);editNote='';renderEdit();return;}
     setWire(false);setPlace(t);addType=t;editRef=null;editNet=null;app.dispatchEvent(new CustomEvent('studio:pick-mark',{detail:null}));
     editNote='Now tap the drawing where the '+partWord(t)+' goes. If that spot is taken, it goes in the nearest free one.';renderEdit();showDrawing();
    });
    sec.append(b);items.push([b,(kindName(t)+' '+(partWords[t]??'')+' '+t).toLowerCase(),sec]);
   }
   list.append(sec);
  }
  const filter=()=>{const q=search.value.trim().toLowerCase();paletteQuery=search.value;
   for(const [b,words] of items)b.hidden=!!q&&!q.split(/\s+/).every(w=>words.includes(w));
   for(const sec of list.children)sec.hidden=![...sec.querySelectorAll('.edit-part')].some(b=>!b.hidden);};
  search.addEventListener('input',filter);filter();
  box.append(top,list);
  if(placeType&&placeType!=='ground'){
   const f=document.createElement('div');f.className='edit-field edit-place-value';
   const vl=document.createElement('label');vl.htmlFor='edit-add-value';vl.textContent='Value for the new '+kindName(placeType).toLowerCase();
   const vi=document.createElement('input');vi.id='edit-add-value';vi.value=partDefaults[placeType];vi.maxLength=32;vi.autocomplete='off';vi.disabled=editBusy;
   vi.addEventListener('input',()=>{partDefaults[placeType]=vi.value;});
   f.append(vl,vi);box.append(f);
  }
  return box;
 }
 function problemText(q){
  if(q.kind==='empty')return 'Pick a part from the list, then tap the drawing to place it';
  if(q.kind==='ground')return 'There’s no ground (0 V) yet. Add Ground from Sources';
  if(q.kind==='island'){const r=q.refs??[q.ref];return r.length>1?r.slice(0,-1).join(', ')+' and '+r.at(-1)+' are wired together but not to ground yet':r[0]+' isn’t wired to ground yet';}
  if(q.type==='ground')return q.ref==='GND'?'The ground symbol isn’t wired to anything':'Ground symbol '+q.ref+' isn’t wired to anything';
  return q.ref+' '+pinName(q.type,q.pin)+' isn’t connected';
 }
 function renderProblems(){
  const box=document.createElement('div');box.className='edit-problems';
  const h=document.createElement('p');h.className='edit-problems-head';h.textContent='Not finished yet, so Simulate waits:';box.append(h);
  const ul=document.createElement('ul');
  const all=drawnDraft.problems.map(problemText);
  for(const t of all.slice(0,5)){const li=document.createElement('li');li.textContent=t;ul.append(li);}
  if(all.length>5){const li=document.createElement('li');li.textContent='and '+(all.length-5)+' more';ul.append(li);}
  box.append(ul);return box;
 }
 // Simulate says why it waits while the drawing isn't finished.
 runBtn?.addEventListener('click',e=>{
  if(!drawnDraft?.problems?.length)return;
  e.preventDefault();e.stopImmediatePropagation();
  editNote='Simulate waits until the circuit is finished: '+drawnDraft.problems.slice(0,3).map(problemText).join('; ')+'.';renderEdit();
 },true);
 function drawnNets(){
  const nets=[...new Set((drawnParts??[]).flatMap(p=>Object.values(p.pins??{})))].filter(n=>!looseNet(n));
  return ['0',...nets.filter(n=>n!=='0').sort()];
 }
 const pinNames={one:'Pin 1',two:'Pin 2',P:'+',N:'−',A:'Anode',K:'Cathode',C:'Collector',B:'Base',E:'Emitter',D:'Drain',G:'Gate',S:'Source',W:'Wiper',
  INP:'+ input',INN:'− input',OUT:'Output',COM:'Common',AC1:'AC 1',AC2:'AC 2',P1:'Primary 1',P2:'Primary 2',S1:'Secondary 1',S2:'Secondary 2',VCC:'Supply',GND:'Ground',Y:'Output'};
 function pinName(type,pin){
  if(type==='pot'&&pin==='two')return 'Pin 3';
  if((type==='spdt'||type==='dpdt')&&/^[AB]\d?$/.test(pin))return 'Throw '+pin;
  if(type==='bridge'&&(pin==='P'||pin==='N'))return pin==='P'?'+ output':'− output';
  return pinNames[pin]??pin;
 }
 editToggle?.addEventListener('click',()=>{editing=!editing;editRef=null;editNote=editing?'Tap a part to move, turn, rewire or delete it. Tap it again to let go. Every change is checked before it shows.':'';renderEdit();});
 app.addEventListener('studio:drawn',e=>{drawnParts=e.detail?.parts??null;drawnDraft=e.detail?.draft??null;hasGround=!!e.detail?.ground;if(editRef)app.dispatchEvent(new CustomEvent('studio:pick-mark',{detail:{kind:'part',id:editRef}}));renderEdit();});
 app.addEventListener('studio:pick',e=>{
  // Tapping an open pin ring starts a wire from it, even when Wire wasn't pressed.
  if(editing&&!wire&&e.detail?.kind==='pin'){setPlace(null);editRef=null;editNet=null;setWire(true);}
  if(!editing||!wire||e.detail?.kind!=='pin')return;
  const {ref,pin}=e.detail,drawn=drawnParts?.find(p=>p.ref===ref),type=drawn?.type,name=ref+' '+pinName(type,pin),net=drawn?.pins?.[pin];
  if(wireFrom?.move){const from=wireFrom;setWire(false);editNet=null;if(net&&!editBusy)app.dispatchEvent(new CustomEvent('studio:edit-request',{detail:{op:'connect',ref:from.ref,pin:from.pin,net}}));return;}
  if(!wireFrom){setWire(true,{ref,pin,name,net});editNote='From '+name+'. Now click another pin, or any point on a wire.';renderEdit();return;}
  if(wireFrom.ref===ref&&wireFrom.pin===pin){setWire(true);editNote=wireNote;app.dispatchEvent(new CustomEvent('studio:pick-mark',{detail:null}));renderEdit();return;}
  const from=wireFrom;setWire(true);
  if(!editBusy)app.dispatchEvent(new CustomEvent('studio:edit-request',{detail:{op:'join',ref:from.ref,pin:from.pin,toRef:ref,toPin:pin}}));
 });
 app.addEventListener('studio:pick',e=>{
  if(!editing||!wire||e.detail?.kind!=='net')return;
  const net=e.detail.id;
  if(!wireFrom){editNote='Start a wire on a pin end (a dot), then click another pin or a wire.';renderEdit();return;}
  const from=wireFrom;
  if(from.move){setWire(false);editNet=null;if(!editBusy)app.dispatchEvent(new CustomEvent('studio:edit-request',{detail:{op:'connect',ref:from.ref,pin:from.pin,net}}));return;}
  setWire(true);
  if(!editBusy)app.dispatchEvent(new CustomEvent('studio:edit-request',{detail:{op:'join',ref:from.ref,pin:from.pin,toNet:net}}));
 });
 // Placing a part from the palette: the drawing reports where it was tapped, on its own grid.
 app.addEventListener('studio:place-at',e=>{
  if(!editing||!placeType||editBusy)return;
  const type=placeType;let value=type==='ground'?'0 V':(partDefaults[type]??'');
  if(type==='led')value=globalThis.ohmspireStudioText?.editValue({type:'led',value:'LED'},value)??value;
  setPlace(null);
  app.dispatchEvent(new CustomEvent('studio:edit-request',{detail:{op:'add-at',type,value,x:e.detail.x,y:e.detail.y}}));
 });
 app.addEventListener('studio:wire-miss',()=>{if(!editing||!wire)return;
  editNote=wireFrom?'That missed. Drag or tap onto another pin end (a dot) or a wire.':'That missed. Press on a pin end (a dot) or a wire and drag to where the wire goes.';renderEdit();});
 app.addEventListener('studio:wire-reset',()=>{if(wire&&wireFrom&&!wireFrom.move)setWire(true);});
 // A corner was left on an empty spot: the wire carries on from it.
 app.addEventListener('studio:wire-bend',e=>{if(!editing||!wire)return;
  const f=e.detail?.from,drawn=f&&drawnParts?.find(p=>p.ref===f.ref);
  if(f&&(!wireFrom||wireFrom.ref!==f.ref||wireFrom.pin!==f.pin))setWire(true,{ref:f.ref,pin:f.pin,name:f.ref+' '+pinName(drawn?.type,f.pin),net:drawn?.pins?.[f.pin]});
  editNote=(e.detail?.count>1?'Another corner added.':'Corner added.')+' Drag on from it to the next corner, or onto the pin or wire it goes to.';renderEdit();});
 app.addEventListener('studio:cut-miss',e=>{if(!editing)return;
  editNote=e.detail?.restored?'Put that piece back.':e.detail?.loop?'Cut that piece, shown dashed. Node '+e.detail.net+' is still joined the other way round its loop of wire, so cut one more piece of that loop to split it.':'No wire there. Tap on a wire to cut it.';renderEdit();});
 // Keys, as in a SPICE editor. They work only while editing and not while typing in a field.
 addEventListener('keydown',e=>{
  if(!editing||e.defaultPrevented||e.altKey)return;
  const t=e.target;if(t instanceof HTMLElement&&(t.isContentEditable||['INPUT','SELECT','TEXTAREA'].includes(t.tagName)))return;
  const k=e.key.length===1?e.key.toLowerCase():e.key, mod=e.ctrlKey||e.metaKey;
  const ask=detail=>{e.preventDefault();editAsk(e,detail);};
  if(mod&&k==='z'&&!e.shiftKey)return canUndo&&ask({op:'undo'});
  if(mod&&(k==='y'||k==='z'&&e.shiftKey))return canRedo&&ask({op:'redo'});
  if(mod&&k==='r')return editRef&&ask({op:'rotate',ref:editRef});
  if(mod&&k==='e')return editRef&&ask({op:'mirror',ref:editRef});
  if(mod)return;
  if((k==='Delete'||k==='Backspace')&&editRef)return ask({op:'delete',ref:editRef});
  const tools={w:'wire',F3:'wire',x:'cut',n:'label',F4:'label',Escape:'select'};
  if(tools[k]){e.preventDefault();setTool(tools[k]==='select'||toolNow()!==tools[k]?tools[k]:'select');if(k==='Escape'){editRef=null;editNet=null;}renderEdit();return;}
  if(k==='p'){e.preventDefault();paletteOpen=!paletteOpen;renderEdit();return;}
  const quick={r:'resistor',c:'capacitor',l:'inductor',d:'diode',v:'vdc',g:'ground'}[k];
  if(quick&&!e.shiftKey){
   e.preventDefault();setTool('select');setPlace(quick);editNote='Now tap the drawing where the '+partWord(quick)+' goes. Esc cancels.';renderEdit();
  }
 });
 app.addEventListener('studio:edit-open',()=>{editing=true;editRef=null;editNote='Pick a part from the list, then tap the drawing where it goes.';renderEdit();});
 app.addEventListener('studio:pick',e=>{if(editing&&!wire&&e.detail?.kind==='net'){editNet=editNet===e.detail.id&&toolNow()!=='label'?null:e.detail.id;editRef=null;editNote=editNet&&toolNow()==='label'?'Type a name for this node. A name another node already has joins the two.':editNet?'Move a pin to another dot, or disconnect it. A disconnected pin stays on the drawing with an open end.':'';if(!editNet)app.dispatchEvent(new CustomEvent('studio:pick-mark',{detail:null}));renderEdit();}});
 app.addEventListener('studio:pick',e=>{if(editing&&!wire&&e.detail?.kind==='part'){editNet=null;editRef=editRef===e.detail.id?null:e.detail.id;editNote='';
  if(!editRef)app.dispatchEvent(new CustomEvent('studio:pick-mark',{detail:null}));renderEdit();}});
 app.addEventListener('studio:edit',e=>{
  const {phase,message,op}=e.detail??{};
  canUndo=!!e.detail?.canUndo;canRedo=!!e.detail?.canRedo;
  editBusy=phase==='drawing';
  if(phase==='drawing'){wasDraft=!!drawnDraft;if(['add-at','loose','mirror'].includes(op))editNote='Redrawing…';}
  editNote=phase==='drawing'?'Redrawing and checking…':phase==='failed'?(message??'That change didn’t work, so the circuit stays as it was.'):
   op==='delete'?'Removed. Undo brings it back.':op==='add'||op==='duplicate'?'Added. Tap it to move or rewire it.':op==='connect'?(e.detail.draft?'Rewired.':'Rewired. The drawing passed its check.'):op==='join'?(e.detail.shorted?.length?e.detail.shorted.join(' and ')+(e.detail.shorted.length>1?' now have':' now has')+' both ends on the same node, so '+(e.detail.shorted.length>1?'they are':'it is')+' shorted out and carries no current. Undo takes the wire back.':e.detail.draft?'Wired. Next: drag from another dot, or tap a dot and then a pin or wire.':'Wired. The drawing passed its check.'):op==='undo'?'Undone.':op==='redo'?'Redone.':phase==='done'?'Done. The drawing passed its check.':editNote;
  if(phase==='done'&&op==='delete')editRef=null;
  if(op==='add-at'&&phase==='done'&&e.detail.placed?.[0]){editRef=e.detail.placed[0];app.dispatchEvent(new CustomEvent('studio:pick-mark',{detail:{kind:'part',id:editRef}}));
   editNote='Placed '+editRef+'. Its open pin ends show as rings. Tap Wire, then a ring and the pin or wire it goes to.';}
  if(op==='loose'&&phase==='done')editNote='Disconnected. That pin stays on the drawing with an open end.';
  if(op==='mirror'&&phase==='done')editNote='Flipped.';
  if(op==='unroute'&&phase==='done')editNote='Cut. That piece was on the route you drew for '+(e.detail.net==='0'?'0 V':e.detail.net)+', so that node now takes a plain route. Draw it again with Wire for another path.';
  if(op==='reverse'&&phase==='done'){const q=drawnParts?.find(p=>p.ref===e.detail.ref), k=Object.keys(e.detail.pins??{});editNote='Turned '+e.detail.ref+' around. '+k.map(x=>pinName(q?.type,x)+' is now on '+(e.detail.pins[x]==='0'?'0 V':e.detail.pins[x])).join(', ')+'.';}
  if(op==='move-group'&&phase==='done')editNote='Moved the branch together. Undo puts it back.';
  if(op==='cut'&&phase==='done'){const away=(e.detail.cut?.away??[]).map(([r,q])=>r+' '+pinName(drawnParts?.find(p=>p.ref===r)?.type,q));
   editNote='Cut. '+(away.length===1?away[0]+' now has an open end, shown as a ring.':away.join(', ')+' are now on a node of their own.')+' Undo puts the wire back.';}
  if(op==='label'&&phase==='done'){const n=e.detail.named;editNet=null;
   editNote=(e.detail.merged?'Labelled '+n+'. Another node already had that name, so the two are now joined.':'Labelled '+n+'.')+
    (e.detail.unlabelled?.includes(n)?' The name is set, but it shows on the drawing once that node has a wire with room for it.':'');}
  if(phase==='done'&&wasDraft&&e.detail.draft===false)editNote=(op==='label'||e.detail.shorted?.length?editNote+' ':'')+'The circuit is complete and passed its check, so Simulate is ready.';
  renderEdit();
 });
 app.addEventListener('studio:retune',({detail:d})=>{
  if(d.phase==='drawing'){keepPick=picked??keepPick;liveNote('Redrawing with '+d.ref+' at '+d.value+'…');}
  else if(d.phase==='simulating'){liveRun=true;liveNote('Running the circuit again…');}
  else if(d.phase==='failed'){liveRun=false;keepPick=null;liveNote(d.message);}
 });
 function discardTrace(){
  lastRun=null;picked=null;pickBox.hidden=true;partsRow.hidden=true;partsRow.replaceChildren();$('sim-polarity')?.remove();clearBurn();
  app.dispatchEvent(new CustomEvent('studio:pick-mark',{detail:null}));
  const chart=$('sim-chart');chart.onpointermove=chart.onpointerleave=null;
 }
 document.addEventListener('simulation:reset',discardTrace);
 document.addEventListener('simulation:started',discardTrace);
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
  if(phase==='running'&&card.dataset.state!=='running'){
   reset();card.hidden=false;
   if(!liveRun){card.classList.remove('pop');void card.offsetWidth;card.classList.add('pop');}
   cardState('running','Running','Simulation running, please wait…');
   if(!liveRun)revealResult();
  }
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
