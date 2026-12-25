'use strict';
// Run record for Circuit Studio: the exact netlist, what it was run with, part
// readings, a lab report, local drafts, guided examples and plain next steps for
// errors. It only reads what Studio has already checked; it never draws,
// approves or simulates anything itself.
{
const app=document.querySelector('.studio-app'),right=document.querySelector('.studio-right'),L=globalThis.ohmspireLab;
if(app&&right&&L){
const {eng,sampleAt,extrema,escapeText,el,download}=L;
const $=id=>document.getElementById(id);
const examples=globalThis.ohmspireExamples?.all??{};
const draftKey='ohmspire-draft-v1';
let record=null,had=false,finishedAt=null,finishedRun=null,sequence=0;

const panel=el('section',{class:'lab',id:'run-record','aria-labelledby':'lab-title'});
// Analyses and the record use the full width under the chat and schematic.
const wide=el('div',{class:'studio-wide'},panel);
app.append(wide);
// Shown when the plotted points are too far apart for the circuit (see coarseStep).
const coarseBox=el('p',{class:'lab-warn',id:'sim-coarse',role:'status',hidden:true});
$('sim-chart')?.before(coarseBox);
function coarseText(){
 const c=record?.graph&&globalThis.resolveStudioSimulation?.(record.graph)?.coarse;
 if(!c)return '';
 const fix=c.suggestedStop?' To check, set Run length to '+eng(c.suggestedStop,'s')+' under Edit simulation timing and run again.':' Treat sharp peaks and edges as unreliable.';
 return 'Time step too coarse: points are '+eng(c.step,'s')+' apart, but '+c.refs.join(' with ')+(c.ringing?' can ring every ':' can change in about ')+eng(c.time,'s')+'. Peaks and edges may read much lower than they are.'+fix;
}
function renderCoarse(){
 const text=record?coarseText():'';
 coarseBox.textContent=text;coarseBox.hidden=!text;
 warnRow.textContent=text;warnRow.hidden=!text;
}
const warnRow=el('p',{class:'lab-warn',hidden:true});
const title=el('h3',{id:'lab-title'},'Transient run record'),chip=el('span',{class:'lab-chip',role:'status'});
const intro=el('p',{class:'lab-note'});
const body=el('div',{class:'lab-body'});
panel.append(el('div',{class:'lab-head'},title,chip),intro,body);
const section=(name,open)=>{const d=el('details',{class:'lab-section'},el('summary',{},name));d.open=!!open;const inner=el('div',{class:'lab-inner'});d.append(inner);return {d,inner};};
const netlist=section('Exact netlist and provenance',true),models=section('Models used'),readings=section('Readings at a moment'),observed=section('What this run showed'),expected=section('Compare with the hand calculation',true),report=section('Lab report');
body.append(warnRow,netlist.d,models.d,readings.d,observed.d,expected.d,report.d);

const phases={not_run:'No transient run yet',running:'Running',completed:'Transient run complete',failed:'Transient run failed',startup_failed:'Simulator didn’t start'};
function facts(rows){const dl=el('dl',{class:'lab-facts'});for(const [k,v] of rows)dl.append(el('dt',{},k),el('dd',{},v));return dl;}
const hex=buffer=>[...new Uint8Array(buffer)].map(b=>b.toString(16).padStart(2,'0')).join('');
const completed=()=>record?.phase==='completed'&&record.waveforms&&record.provenance?.circuit_revision===record.revision;
const probes=()=>completed()&&record.waveforms.probe&&record.waveforms.probes?record.waveforms.probes:null;
const signalName=t=>t.kind==='node'?'Voltage at '+t.net:t.ref+': '+t.label;
const unitOf=t=>t.kind==='speed'?'rpm':t.unit;
const scaled=t=>{const k=(t.sign??1)*(t.kind==='speed'?60/(2*Math.PI):1);return record.waveforms.probe.columns[t.name]?.map(v=>v*k);};

// ---- netlist ----
function renderNetlist(){
 netlist.inner.replaceChildren();
 if(!record.deck){netlist.inner.append(el('p',{class:'lab-empty'},'This circuit has no supported analysis, so there is no netlist to show. Simulate stays off.'));return;}
 const pre=el('pre',{class:'lab-code',tabIndex:0,'aria-label':'Generated netlist'},record.deck);
 const copy=el('button',{type:'button',class:'button'},'Copy netlist'),save=el('button',{type:'button',class:'button'},'Download .cir');
 copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(record.deck);copy.textContent='Copied';}catch{copy.textContent='Copy was blocked. Select the text instead';}});
 save.addEventListener('click',()=>download('ohmspire-netlist.cir','text/plain',record.deck));
 const hash=el('dd',{},'Working out the checksum…'),match=el('dd',{},completed()?'Checking…':'No finished run yet');
 const settings=record.deck.split('\n').filter(l=>/^(\.options|option |tran |\.tran|ac |dc |op$)/.test(l)).join(' · ')||'Fixed reference settings (see netlist)';
 const run=record.provenance;
 const list=facts([['Engine',(record.engineVersion??'unknown')+' (in this browser)'],['Engine SHA-256',record.engineHash??'not recorded'],['Settings',settings],
  ['Drawing revision',record.revision],['Run number',completed()?String(run.run_id):'none'],['Finished',completed()&&finishedAt?finishedAt:'not run'],
  ['Samples',completed()?String(run.sample_count):'none'],['Pass/fail criterion','None. A finished run is not a pass or fail.'],['Limits','Simulation only, not a hardware test.']]);
 list.append(el('dt',{},'Netlist SHA-256'),hash,el('dt',{},'Same bytes the simulator ran'),match);
 netlist.inner.append(pre,el('div',{class:'lab-actions'},copy,save),list);
 if(record.probeDeck&&record.probeDeck!==record.deck){
  const extra=el('pre',{class:'lab-code',tabIndex:0},record.probeDeck);
  netlist.inner.append(el('details',{},el('summary',{},'Second netlist used to record part signals'),el('p',{class:'lab-note'},'The same circuit and analysis, with extra lines that save every part’s signal. The simulator does not report a checksum for this one.'),extra));
 }
 const mine=++sequence,deck=record.deck;
 (async()=>{
  if(!globalThis.crypto?.subtle){hash.textContent='This browser can’t compute a checksum here.';match.textContent='Not checked';return;}
  const h=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(deck)));
  if(mine!==sequence||record?.deck!==deck)return;
  hash.textContent=h;
  match.textContent=!completed()?'No finished run yet':h===record.provenance.deck_sha256?'Yes, the checksums match':'No. The checksums differ, so don’t rely on this record.';
 })().catch(()=>{hash.textContent='The checksum couldn’t be computed.';match.textContent='Not checked';});
}

// ---- models ----
const ideal=new Set(['resistor','capacitor','ecap','inductor','vdc','vac','pulse','battery','isrc','switch','pbno','pbnc','spdt','dpdt','pot','xfmr']);
function modelNote(p){
 if(p.modelPart)return ['Fitted model','Fitted from '+p.modelPart+' datasheet values. It is not the manufacturer’s own model.'];
 if(ideal.has(p.type))return ['Idealised',p.type==='ecap'?'Ideal capacitor: polarity, leakage and ripple rating are not modelled.':'Ideal part: no tolerance, temperature change or parasitics.'];
 return ['Generic teaching model','Stands in for a typical part of this kind. It is not a specific part number.'];
}
function renderModels(){
 const rows=record.graph.components.filter(p=>p.type!=='ground');
 const table=el('table',{class:'lab-table'},el('caption',{},'Which parts are idealised'),el('thead',{},el('tr',{},el('th',{scope:'col'},'Part'),el('th',{scope:'col'},'Value'),el('th',{scope:'col'},'Model'))));
 const tb=el('tbody');table.append(tb);
 for(const p of rows){const [kind,why]=modelNote(p);tb.append(el('tr',{},el('th',{scope:'row'},p.ref),el('td',{},p.value),el('td',{},el('b',{},kind+'. '),why)));}
 models.inner.replaceChildren(el('div',{class:'lab-scroll'},table),el('p',{class:'lab-note'},record.note||'No extra assumptions were listed for this run.'),el('p',{class:'lab-note'},'Heat, board layout and wiring parasitics are not simulated.'));
}

// ---- readings ----
const through={resistor:['one','two'],capacitor:['one','two'],ecap:['one','two'],inductor:['one','two'],lamp:['one','two'],ldr:['one','two'],ntc:['one','two'],diode:['A','K'],schottky:['A','K'],led:['A','K'],zener:['A','K']};
const node=n=>n==='0'?'0 V (ground)':n;
function direction(t,v){
 if(t.kind!=='current'||v===null||Math.abs(v)<1e-12)return '';
 const p=record.waveforms.probes.parts[t.ref],pins=through[p?.type];
 if(!pins||t.label==='Coil current')return v<0?'Opposite to the labelled direction':'In the labelled direction';
 const [a,b]=pins.map(k=>node(p.pins[k]));
 return 'From '+(v<0?b+' to '+a:a+' to '+b);
}
let cursor=0.5,picked=null;
function renderReadings(){
 readings.inner.replaceChildren();
 const set=probes();
 if(!set){readings.inner.append(el('p',{class:'lab-empty'},completed()?'This run didn’t record part signals, so there are no readings to show.':'Press Simulate to read voltages and currents at any moment of the run.'));return;}
 const {time}=record.waveforms.probe;
 const slider=el('input',{type:'range',min:'0',max:'1000',step:'1',value:String(Math.round(cursor*1000)),id:'lab-cursor'});
 const at=el('output',{for:'lab-cursor'});
 const tb=el('tbody');
 const table=el('table',{class:'lab-table'},el('caption',{class:'sr'},'Readings at the chosen time'),el('thead',{},el('tr',{},el('th',{scope:'col'},'Signal'),el('th',{scope:'col'},'Value'),el('th',{scope:'col'},'Direction'))),tb);
 const rows=set.list.filter(t=>t.kind!=='state').map(t=>{
  const value=el('td'),dir=el('td');
  let head=signalName(t);
  if(t.ref){const b=el('button',{type:'button',class:'lab-pick','aria-pressed':String(picked===t.ref)},signalName(t));b.addEventListener('click',()=>highlight(t.ref));head=b;}
  const tr=el('tr',{'data-ref':t.ref??''},el('th',{scope:'row'},head),value,dir);tb.append(tr);
  return {t,values:scaled(t),value,dir};
 });
 function paint(){
  const t=time[0]+(time[time.length-1]-time[0])*cursor;
  at.textContent='t = '+eng(t,'s');slider.setAttribute('aria-valuetext',at.textContent);
  for(const r of rows){const v=r.values?sampleAt(time,r.values,t):null;r.value.textContent=eng(v,unitOf(r.t));r.dir.textContent=direction(r.t,v);}
 }
 slider.addEventListener('input',()=>{cursor=Number(slider.value)/1000;paint();});
 paint();
 readings.inner.append(el('label',{class:'lab-slider',for:'lab-cursor'},'Time ',slider,at),el('div',{class:'lab-scroll'},table),el('p',{class:'lab-note'},'Values are interpolated between this run’s own samples and shown to four significant figures. Choose a part name to highlight it.'));
}
function highlight(ref){
 picked=picked===ref?null:ref;
 for(const tr of readings.inner.querySelectorAll('tr[data-ref]')){const on=!!picked&&tr.dataset.ref===picked;tr.classList.toggle('lab-on',on);tr.querySelector('.lab-pick')?.setAttribute('aria-pressed',String(on));}
 for(const g of document.querySelectorAll('#schematic svg g[data-ref]'))g.classList.toggle('lab-hi',!!picked&&g.dataset.ref===picked);
 if(picked)for(const b of document.querySelectorAll('#sim-parts button'))if(b.textContent.trim()===picked){b.click();break;}
}

// ---- observed ----
function observedRows(){
 const {time}=record.waveforms.probe??{};
 const set=probes();
 if(!set){const pts=record.waveforms.points;return [{name:'Main output',unit:record.waveforms.unit,x:extrema(pts.map(p=>p[0]),pts.map(p=>p[1]))}];}
 return set.list.filter(t=>t.kind!=='state').map(t=>({name:signalName(t),unit:unitOf(t),x:extrema(time,scaled(t))}));
}
const flat=x=>x.max-x.min<=Math.max(1e-12,Math.abs(x.max)*1e-6);
const describe=r=>r.x&&flat(r.x)?r.name+': stays at '+eng(r.x.final,r.unit)+'.':r.x?r.name+': ends at '+eng(r.x.final,r.unit)+', lowest '+eng(r.x.min,r.unit)+' at '+eng(r.x.minAt,'s')+', highest '+eng(r.x.max,r.unit)+' at '+eng(r.x.maxAt,'s')+'.':r.name+': not recorded.';
function renderObserved(){
 observed.inner.replaceChildren();
 if(!completed()){observed.inner.append(el('p',{class:'lab-empty'},'Nothing observed yet. Press Simulate.'));return;}
 const list=el('ul',{class:'lab-list'});
 for(const r of observedRows())list.append(el('li',{},describe(r)));
 observed.inner.append(el('p',{class:'lab-note'},'Observed from the samples of this run. These are not qualified measurements and carry no uncertainty figure.'),list);
}

// ---- guided examples ----
const shape=graph=>JSON.stringify((graph?.components??[]).filter(p=>p.type!=='ground').map(p=>[p.type,p.value,Object.values(p.pins)]).sort());
function matching(){
 const read=globalThis.ohmspireCircuitInput?.parseNetlist;
 if(!read||!record)return null;
 const mine=shape(record.graph);
 for(const x of Object.values(examples)){try{if(shape(read(x.netlist).graph)===mine)return x;}catch{}}
 return null;
}
function renderExpected(){
 const x=matching();
 expected.d.hidden=!x;expected.inner.replaceChildren();
 if(!x)return;
 const set=probes(),list=el('ul',{class:'lab-list'});
 for(const c of x.checks){
  let got=null;
  if(set&&c.net in set.nets){
   const t=set.list[set.nets[c.net]],values=scaled(t),{time}=record.waveforms.probe;
   got=c.at==='end'?values.at(-1):c.at==='max'?extrema(time,values)?.max:sampleAt(time,values,c.at);
  }
  list.append(el('li',{},el('b',{},c.label+'. '),'By hand: '+eng(c.value,c.unit)+' ('+c.formula+'). This run: '+(got==null?(completed()?'not recorded':'press Simulate'):eng(got,c.unit)+(Math.abs(got-c.value)<=c.tolerance?', within '+eng(c.tolerance,c.unit)+' of the hand value':', further than '+eng(c.tolerance,c.unit)+' from the hand value'))+'.'));
 }
 expected.inner.append(el('p',{class:'lab-note'},x.title+'. '+(x.learn??'')),list,el('p',{class:'lab-note'},(x.limit??'')+' Agreement on this example says nothing about other circuits.'));
}

// ---- lab report ----
function reportHtml(){
 const rows=record.graph.components.filter(p=>p.type!=='ground');
 const e=escapeText,set=probes(),{points,probe,unit}=record.waveforms;
 const names=set?set.list.filter(t=>t.kind!=='state'):[];
 const columns=names.map(t=>scaled(t));
 const csv=set?[['time (s)',...names.map(t=>signalName(t)+' ('+unitOf(t)+')')].join(','),...probe.time.map((t,i)=>[t,...columns.map(c=>c?c[i]:'')].join(','))].join('\n')
  :['time (s),value ('+unit+')',...points.map(p=>p.join(','))].join('\n');
 const p=record.provenance;
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+e(record.title)+' | Ohmspire lab report</title></head><body>'+
  '<h1>'+e(record.title)+'</h1><p>Ohmspire lab report. Simulation only, not a hardware test. No pass or fail criterion was applied.</p>'+
  '<h2>Circuit</h2>'+record.svg+'<ul>'+rows.map(r=>'<li>'+e(r.ref+': '+r.value+'. '+modelNote(r).join('. '))+'</li>').join('')+'</ul>'+
  '<h2>Run identity</h2><ul>'+[['Engine',p.engine_version],['Engine SHA-256',p.engine_sha256],['Netlist SHA-256',p.deck_sha256],['Drawing revision',p.circuit_revision],['Run number',p.run_id],['Samples',p.sample_count],['Finished',finishedAt??'not recorded']].map(([k,v])=>'<li>'+e(k+': '+v)+'</li>').join('')+'</ul>'+
  '<h2>Assumptions</h2><p>'+e(record.note||'None listed.')+'</p>'+(coarseText()?'<h2>Resolution warning</h2><p>'+e(coarseText())+'</p>':'')+
  '<h2>Exact netlist</h2><pre>'+e(record.deck)+'</pre>'+(record.probeDeck&&record.probeDeck!==record.deck?'<h2>Netlist used to record part signals</h2><pre>'+e(record.probeDeck)+'</pre>':'')+
  '<h2>Observed from the samples</h2><ul>'+observedRows().map(r=>'<li>'+e(describe(r))+'</li>').join('')+'</ul><p>These are not qualified measurements and carry no uncertainty figure.</p>'+
  '<h2>Raw samples (CSV)</h2><pre>'+e(csv)+'</pre><h2>Scope</h2><p>Heat, board layout, wiring parasitics, part tolerance and physical behaviour were not tested.</p></body></html>';
}
function renderReport(){
 const b=el('button',{type:'button',class:'button primary',disabled:!completed()||!record.deck},'Download lab report (.html)');
 b.addEventListener('click',()=>{if(completed())download('ohmspire-lab-report.html','text/html',reportHtml());});
 report.inner.replaceChildren(el('p',{class:'lab-note'},completed()?'The circuit, the exact netlist, run identity, assumptions, observed values and raw samples in one file.':'Available after a finished run of the circuit on screen.'),b);
}

function render(){
 const empty=!record;
 body.hidden=empty;
 chip.dataset.state=empty?(had?'stale':'empty'):record.phase;
 chip.textContent=empty?(had?'Out of date':'Empty'):phases[record.phase]??record.phase;
 intro.textContent=empty?(had?'The circuit changed, so the earlier netlist, readings and report were removed. They come back after the new drawing passes its check.':'Approve a circuit and its netlist, models and run details appear here.'):'For the circuit on screen only. Any edit removes it, even if you change the value back.';
 if(empty){picked=null;renderCoarse();return;}
 renderCoarse();
 renderNetlist();renderModels();renderReadings();renderObserved();renderExpected();renderReport();
}
app.addEventListener('studio:record',({detail})=>{
 const before=record;
 record=detail;
 if(record){had=true;
  if(record.phase==='completed'&&finishedRun!==record.provenance?.run_id+record.revision){finishedRun=record.provenance?.run_id+record.revision;finishedAt=new Date().toISOString();}
  if(record.revision!==before?.revision){picked=null;saveDraft(record.graph);}
 }
 render();
});
render();

// ---- local drafts ----
const chatColumn=document.querySelector('.studio-ask'),box=$('studio-ask'),mode=$('studio-input-mode');
function saveDraft(graph){
 try{localStorage.setItem(draftKey,JSON.stringify({version:1,savedAt:new Date().toISOString(),graph}));}
 catch{draftNote.textContent='This browser isn’t allowing storage, so your last circuit won’t be kept.';draftNote.hidden=false;}
}
function loadDraft(){
 try{const d=JSON.parse(localStorage.getItem(draftKey));return d?.version===1&&Array.isArray(d.graph?.components)&&d.graph.components.length?d:null;}catch{return null;}
}
function fill(kind,text){
 if(!box||!mode)return;
 mode.value=kind;box.value=text;
 mode.dispatchEvent(new Event('change',{bubbles:true}));box.dispatchEvent(new Event('input',{bubbles:true}));
 box.focus({preventScroll:true});
}
const draftNote=el('p',{class:'lab-note',role:'status',hidden:true});
const saved=loadDraft();
if(chatColumn){
 const anchor=chatColumn.querySelector('.studio-chat-history');
 chatColumn.insertBefore(draftNote,anchor);
 if(saved){
  const restore=el('button',{type:'button',class:'button'},'Restore it'),forget=el('button',{type:'button',class:'button'},'Forget it');
  const bar=el('div',{class:'lab-draft'},el('p',{},'Your last circuit from '+new Date(saved.savedAt).toLocaleString()+' is saved in this browser only.'),el('div',{class:'lab-actions'},restore,forget));
  restore.addEventListener('click',()=>{fill('graph',JSON.stringify(saved.graph));bar.remove();draftNote.textContent='Restored as a draft. Press send, check the parts, then approve it again. No earlier result is carried over.';draftNote.hidden=false;});
  forget.addEventListener('click',()=>{try{localStorage.removeItem(draftKey);}catch{}bar.remove();});
  chatColumn.insertBefore(bar,anchor);
 }
}
// ---- example links: fill the box, never send ----
const wanted=new URLSearchParams(location.search).get('guide');
if(wanted&&Object.hasOwn(examples,wanted)){fill('netlist',examples[wanted].netlist);draftNote.textContent='“'+examples[wanted].title+'” is in the box. Press send, check the parts, then approve.';draftNote.hidden=false;}

// ---- plain next steps for errors ----
const advice=[
 [/too many requests|in a minute|temporarily unavailable|reached its limit|didn’t answer in time/i,'The AI service is busy. Wait a minute and press Try again, or use a netlist, an example or Draw it yourself. None of those need the AI.'],
 [/incomplete or invalid|JSON/,'Check the pasted JSON is complete. An exported circuit project (.json) works as it is.'],
 [/\.model|custom model|No generic model|body connection/i,'Studio only runs models it has checked. Change that line to a listed part, or remove the custom model.'],
 [/needs a|used more than once|Invalid part name/i,'Fix the named part in your text, then send it again.'],
 [/drawing of it that passes|couldn’t draw|drawing took too long/i,'Try fewer parts, or build it in two steps with Draw it yourself.'],
 [/no supported analysis|Simulation blocked/i,'This circuit can be drawn but not simulated. Check it has a source, a ground and supported values.'],
 [/took too long|timed out/i,'Shorten the run time or use fewer parts, then press Simulate again.'],
 [/solver|couldn’t start|stopped responding|convergence|singular/i,'Check every node has a path to ground and no voltage sources are joined directly, then press Simulate again.'],
 [/Check failed|didn’t pass its check/i,'Nothing from that drawing was used. Send the request again to start over.']
];
const help=el('p',{class:'lab-next',role:'status',hidden:true});
chatColumn?.insertBefore(help,chatColumn.querySelector('.studio-askbox'));
const simHelp=el('p',{class:'lab-next',role:'status',hidden:true});
document.querySelector('.simrow')?.after(simHelp);
const failure=/fail|error|couldn|can’t|unavailable|invalid|blocked|stopped|too long|too many|incomplete|needs a|used more than once|didn’t|won’t/i;
function advise(target,text){
 const hit=failure.test(text)&&advice.find(([re])=>re.test(text));
 target.hidden=!hit;target.textContent=hit?'Next step: '+hit[1]:'';
}
const log=$('studio-ask-out');
if(log)new MutationObserver(()=>{advise(help,log.lastElementChild?.querySelector('.studio-ask-out, [role=status], p:last-child')?.textContent??'');}).observe(log,{childList:true,subtree:true,characterData:true});
app.addEventListener('studio:simulation-state',({detail})=>advise(simHelp,['failed','startup_failed'].includes(detail.phase)?detail.message||'simulation failed solver':''));
app.addEventListener('studio:record',({detail})=>{if(!detail)simHelp.hidden=true;});
// ---- first-run guidance ----
const steps=[...document.querySelectorAll('.studio-steps li')];
const setStep=name=>{for(const li of steps){if(li.dataset.step===name)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current');}};
app.addEventListener('studio:record',({detail})=>setStep(!detail?'describe':'simulate'));
if(log)new MutationObserver(()=>{if(!record&&log.querySelector('.studio-approve:not([disabled])'))setStep('approve');}).observe(log,{childList:true,subtree:true});
for(const b of document.querySelectorAll('.studio-starts button'))b.addEventListener('click',()=>{
 if(b.dataset.start==='netlist'){mode.value='netlist';mode.dispatchEvent(new Event('change',{bubbles:true}));box.focus();}
 else if(b.dataset.start==='examples'){const d=document.querySelector('.studio-examples');d.open=true;d.querySelector('summary').focus();}
 else{app.querySelector('[role=tab][data-view=schematic]')?.click();$('draw-blank')?.focus();}
});
}
}
