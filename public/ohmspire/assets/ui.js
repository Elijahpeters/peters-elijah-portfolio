'use strict';
const root=document.documentElement, themeMenu=document.querySelector('.themes'), themeBtn=themeMenu.querySelector('summary'), nav=document.querySelector('#primary'), navBtn=document.querySelector('.hamb');
const storeKey='ohmspire-theme';
function readTheme(){try{return localStorage.getItem(storeKey)}catch{return null}}
const values=['system','light','dark'];
function setTheme(preference){const value=values.includes(preference)?preference:'system';if(value==='system')delete root.dataset.theme;else root.dataset.theme=value;
  themeBtn.setAttribute('aria-label','Choose color theme (current: '+value+')');
  document.querySelectorAll('input[name=theme]').forEach(i=>{i.checked=i.value===value;});
}
setTheme(readTheme());
window.addEventListener('pageshow',()=>{const saved=readTheme();if(saved!==null)setTheme(saved);});
window.addEventListener('storage',e=>{if(e.key===storeKey||e.key===null)setTheme(readTheme());});
for(const i of document.querySelectorAll('input[name=theme]'))i.addEventListener('change',e=>{
  const value=e.target.value;setTheme(value);try{localStorage.setItem(storeKey,value)}catch{};
});
function closeNav(focus){delete nav.dataset.open;navBtn.setAttribute('aria-expanded','false');if(focus)navBtn.focus();}
function closeTheme(focus){themeMenu.open=false;if(focus)themeBtn.focus();}
navBtn.addEventListener('click',e=>{if(nav.hasAttribute('data-open'))closeNav(false);else{closeTheme(false);nav.dataset.open='';navBtn.setAttribute('aria-expanded','true');if(e.detail===0)nav.querySelector('.mobile-links a').focus();}});
themeMenu.addEventListener('toggle',()=>{if(themeMenu.open)closeNav(false)});
document.addEventListener('click',e=>{if(!themeMenu.contains(e.target))closeTheme(false);if(!nav.contains(e.target)&&!navBtn.contains(e.target))closeNav(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(themeMenu.open)closeTheme(true);else if(nav.hasAttribute('data-open'))closeNav(true);}});
matchMedia('(min-width:741px)').addEventListener('change',e=>{if(e.matches)closeNav(false);});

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
const box=document.getElementById('studio-ask'),go=document.getElementById('studio-ask-go'),out=document.getElementById('studio-ask-out');
if(box&&go&&out){
 const sync=()=>{go.disabled=!box.value.trim()};
 const say=t=>{out.textContent=t};
 function open(example){
  if(example==='series-rl'){document.getElementById('series-load')?.click();return true}
  const pick=document.getElementById('fixture');
  if(!pick||![...pick.options].some(o=>o.value===example))return false;
  pick.value=example;pick.dispatchEvent(new Event('change'));return true;
 }
 function send(){
  const text=box.value.trim();if(!text)return;
  const m=matchAsk(text);
  if(m.kind==='example'&&open(m.example))say(m.example==='series-rl'?'Loaded the series RL example. Press Simulate series RL to run it in your browser.':'Loaded the '+askNames[m.example]+'. It’s schematic only for now.');
  else if(m.kind==='pcb')say(m.example&&open(m.example)?'PCB Studio is coming later, so Ohmspire can’t lay out a board yet. I loaded the '+askNames[m.example]+' schematic instead.':'PCB Studio is coming later, so Ohmspire can’t lay out a board yet. The schematic tools here work today.');
  else if(m.kind==='studio'||m.kind==='example')say('There’s no ready-made example for that yet. Pick a reference circuit from the list, or load the series RL example.');
  else say('The Ohmspire AI assistant isn’t live yet, so it can’t build from a description. Pick a reference circuit from the list, or load the series RL example.');
 }
 go.addEventListener('click',send);
 box.addEventListener('input',sync);
 box.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send()}});
 sync();
 // a request handed over from the homepage
 addEventListener('load',()=>{
  const p=new URLSearchParams(location.search),ask=(p.get('ask')||'').slice(0,300),example=p.get('example');
  if(!ask&&!example)return;
  history.replaceState(null,'',location.pathname);
  if(ask){box.value=ask;sync();send();}
  else if(example in askNames&&open(example))say(example==='series-rl'?'Loaded the series RL example. Press Simulate series RL to run it in your browser.':'Loaded the '+askNames[example]+'.');
 });
}
}
