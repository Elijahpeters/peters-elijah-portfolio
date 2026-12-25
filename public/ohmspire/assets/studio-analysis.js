'use strict';
// Analyses in Circuit Studio: operating point, frequency response, DC sweep and
// Monte Carlo through app.ohmspireAnalysis. This file only collects settings and
// shows what comes back. The bridge checks the drawing, waits for approval, runs
// ngspice 47 and verifies the result; nothing here makes or changes a number.
{
const app=document.querySelector('.studio-app'),right=document.querySelector('.studio-right'),L=globalThis.ohmspireLab;
if(app&&right&&L){
const {eng,el,download,chart,chartExports}=L;
const panel=el('section',{class:'lab',id:'analysis','aria-labelledby':'an-title'});
const record=document.getElementById('run-record');
if(record)record.before(panel);else app.append(panel);

const chip=el('span',{class:'lab-chip',role:'status'});
const intro=el('p',{class:'lab-note'},'Runs ngspice 47 in this browser on the checked circuit above. Check the settings, approve them, then run. Results are descriptive, not a pass or fail.');
const body=el('div',{class:'lab-body'});
panel.append(el('div',{class:'lab-head'},el('h3',{id:'an-title'},'Analyses'),chip),intro,body);
const kinds={op:'Operating point',ac:'Frequency response (AC)',dc:'DC sweep','monte-carlo':'Monte Carlo (AC)'};
const picker=el('select',{id:'an-kind'});for(const [v,t] of Object.entries(kinds))picker.append(el('option',{value:v},t));
picker.value='op';
const form=el('div',{class:'pv-form'}),blocked=el('div',{class:'lab-next',hidden:true}),message=el('p',{class:'lab-note',role:'status'});
const button=(text,primary)=>el('button',{type:'button',class:'button'+(primary?' primary':'')},text);
const check=button('Check settings',true),approve=button('Approve this analysis'),run=button('Run'),cancel=button('Cancel');
const actions=el('div',{class:'lab-actions'},check,approve,run,cancel);
const review=el('div'),view=el('div',{class:'an-view'}),historic=el('div');
body.append(el('label',{class:'pv-field',for:'an-kind'},el('span',{},'Analysis'),picker),blocked,form,actions,message,review,view,historic);

// The drawing on screen, the reviewed plan, and runs the user chose to keep.
let drawing=null,plan=null,shown=null,kept=[],phase='empty',busy=false,token=0;
const engine=()=>app.ohmspireAnalysis;

// ---- what this circuit supports ----
const real=()=>drawing?.graph.components.filter(p=>p.type!=='ground')??[];
const netsOf=p=>Object.values(p.pins);
const nets=()=>[...new Set(real().flatMap(netsOf))].filter(n=>n!=='0').sort();
const sources=()=>real().filter(p=>p.type==='vdc');
const volts=p=>{const m=p?.value.match(/^([\d.]+) ([mkµn]?)V$/);return m?Number(m[1])*({'':1,m:1e-3,k:1e3,'µ':1e-6,n:1e-9})[m[2]]:null;};
const ohms=p=>{const m=p?.value.match(/^([\d.]+) ([kMm]?)Ω$/);return m?Number(m[1])*({'':1,k:1e3,M:1e6,m:1e-3})[m[2]]:null;};
function unsupported(kind){
 const parts=real();
 if(drawing.graph.transientStopUs!==undefined)return {text:'This circuit carries a set run length (a .tran line, or one added for Simulate), and these analyses can’t take it yet.',strip:true};
 if(kind==='op'||kind==='dc'){
  const other=parts.filter(p=>p.type!=='resistor'&&p.type!=='vdc');
  return other.length?{text:kinds[kind]+' takes resistors and DC voltage sources only. This circuit also has '+other.map(p=>p.ref).join(', ')+'.'}:null;
 }
 const other=parts.filter(p=>!['resistor','capacitor','inductor','vdc'].includes(p.type));
 if(other.length||sources().length!==1)return {text:'AC analyses take one DC voltage source with resistors, capacitors and inductors. '+(other.length?'This circuit also has '+other.map(p=>p.ref).join(', ')+'.':'This circuit has '+sources().length+' such sources.')};
 if(sources()[0].pins.N!=='0')return {text:'For AC, the source’s negative terminal must be on ground.'};
 return null;
}

// ---- forms ----
const field=(label,id,value,attrs={})=>el('label',{class:'pv-field',for:id},el('span',{},label),el('input',{id,type:'number',step:'any',value:String(value),...attrs}));
function choice(label,id,options,value){
 const s=el('select',{id});for(const [v,t] of options)s.append(el('option',{value:v},t));
 if(value!==undefined)s.value=value;
 return el('label',{class:'pv-field',for:id},el('span',{},label),s);
}
const byId=id=>document.getElementById(id);
function num(id,name){
 const x=byId(id).value.trim(),n=x===''?NaN:Number(x);
 if(!Number.isFinite(n))throw Error('Enter a number for '+name);
 return n;
}
function whole(value,name){
 const n=Math.round(value);
 if(Math.abs(value-n)>1e-6)throw Error(name);
 return n;
}
const outputDefault=()=>nets().find(n=>n==='OUT')??nets().find(n=>n!==sources()[0]?.pins.P)??nets()[0];
const acFields=()=>[
 choice('Output node','an-out',nets().map(n=>[n,n]),outputDefault()),
 choice('Sweep','an-sweep',[['dec','Points per decade'],['oct','Points per octave'],['lin','Linear']],'dec'),
 field('Start (Hz)','an-start',10),field('Stop (Hz)','an-stop',100000),field('Points (per decade, octave or in total)','an-points',20),
 field('AC excitation (V), added on top of the source’s DC value','an-mag',1),field('Excitation phase (°)','an-phase',0)
];
const passives=()=>real().filter(p=>['resistor','capacitor','inductor'].includes(p.type));
const axisOptions=()=>[...sources().map(p=>['voltage:'+p.ref,p.ref+' voltage (V)']),...real().filter(p=>p.type==='resistor').map(p=>['resistance:'+p.ref,p.ref+' resistance (Ω)']),['temperature:','Temperature (°C), ideal parts don’t change']];
function axisFields(n){
 const source=sources()[0],v=volts(source)||5;
 const wrap=el('div',{class:'pv-form an-axis'});
 const pick=choice(n===1?'Sweep':'Second sweep (optional)','an-x'+n,n===1?axisOptions():[['','None'],...axisOptions().filter(o=>o[0]!=='temperature:')],n===1&&source?'voltage:'+source.ref:'');
 const start=field('From','an-from'+n,0),stop=field('To','an-to'+n,v),step=field('Step','an-step'+n,Number((v/10).toPrecision(3)));
 pick.querySelector('select').addEventListener('change',e=>{
  const [kind,ref]=e.target.value.split(':'),part=real().find(p=>p.ref===ref);
  const set=(f,x)=>{f.querySelector('input').value=String(x);};
  if(kind==='voltage'){const max=volts(part)||5;set(start,0);set(stop,max);set(step,Number((max/10).toPrecision(3)));}
  else if(kind==='resistance'){const r=Math.round(ohms(part)||1000);set(start,r);set(stop,r*3);set(step,r);}
  else if(kind==='temperature'){set(start,0);set(stop,80);set(step,10);}
 });
 wrap.append(pick,start,stop,step);return wrap;
}
const temperature=()=>field('Temperature (°C)','an-temp',27,{step:'1'});
const forms={
 op:()=>[temperature()],
 ac:acFields,
 dc:()=>[temperature(),axisFields(1),axisFields(2)],
 'monte-carlo':()=>{
  const options=[['','None'],...passives().map(p=>[p.ref,p.ref+' ('+p.value+')'])],p=passives();
  return [...acFields(),
   choice('Vary part','an-mc1',options,p[0]?.ref??''),field('Its tolerance (±%)','an-tol1',5),
   choice('And part (optional)','an-mc2',options,p[1]?.ref??''),field('Its tolerance (±%)','an-tol2',10),
   field('Runs (2 to 24)','an-runs',10,{step:'1'}),field('Seed','an-seed',1234,{step:'1'}),
   field('Compare gain at (Hz), nearest sample is used','an-at',1000)];
 }
};
function acSettings(){
 const sweep=byId('an-sweep').value,src=sources()[0];
 const key=sweep==='dec'?'pointsPerDecade':sweep==='oct'?'pointsPerOctave':'points';
 return {mode:'ac',sweep,startHz:num('an-start','the start frequency'),stopHz:num('an-stop','the stop frequency'),[key]:num('an-points','the points'),
  sourceRef:src.ref,magnitudeV:num('an-mag','the excitation'),phaseDeg:num('an-phase','the phase'),inputNet:src.pins.P,outputNet:byId('an-out').value};
}
function axis(n){
 const [kind,ref]=byId('an-x'+n).value.split(':');
 if(!kind)return null;
 const from=num('an-from'+n,'the sweep start'),to=num('an-to'+n,'the sweep end'),step=num('an-step'+n,'the sweep step');
 const scale=kind==='voltage'?1000:1,unit={voltage:'mV',resistance:'ohm',temperature:'degC'}[kind];
 const fine=kind==='voltage'?'Voltages must be whole millivolts':kind==='resistance'?'Resistances must be whole ohms':'Temperatures must be whole degrees';
 return {kind,ref:ref||null,unit,start:whole(from*scale,fine),stop:whole(to*scale,fine),step:whole(step*scale,fine)};
}
function settings(){
 const kind=picker.value;
 if(kind==='op')return {mode:'op',temperatureC:num('an-temp','the temperature')};
 if(kind==='ac')return acSettings();
 if(kind==='dc')return {mode:'dc',temperatureC:num('an-temp','the temperature'),axes:[axis(1),axis(2)].filter(Boolean)};
 const analysis=acSettings(),axes=[];
 for(const n of [1,2]){
  const ref=byId('an-mc'+n).value;
  if(ref)axes.push({ref,tolerancePpm:whole(num('an-tol'+n,'the tolerance')*10000,'Tolerance has too many decimal places')});
 }
 if(!axes.length)throw Error('Choose at least one part to vary');
 const at=num('an-at','the comparison frequency'),count=analysis.points??null;
 const base=analysis.sweep==='oct'?2:10,per=analysis.pointsPerDecade??analysis.pointsPerOctave;
 const freqs=analysis.sweep==='lin'?Array.from({length:Math.min(count,301)},(_,i)=>analysis.startHz+(analysis.stopHz-analysis.startHz)*i/(count-1))
  :Array.from({length:Math.min(301,Math.round(Math.log(analysis.stopHz/analysis.startHz)/Math.log(base))*per+1)},(_,i)=>analysis.startHz*base**(i/per));
 let sampleIndex=0;freqs.forEach((f,i)=>{if(Math.abs(Math.log(f/at))<Math.abs(Math.log(freqs[sampleIndex]/at)))sampleIndex=i;});
 return {mode:'monte-carlo',analysis,spec:{kind:'monte-carlo',axes,runs:num('an-runs','the number of runs'),seed:num('an-seed','the seed'),sampleIndex}};
}

// ---- errors in plain words ----
const advice=[
 [/conflicting|transient/i,'Build the circuit again without its .tran line, then approve it.'],
 [/Floating|DC path/i,'Give every node a resistive path to a source or ground.'],
 [/outside|domain|budget|limit|exceed|bound/i,'Use fewer points or parts, or values inside the supported range (for example resistors 100 Ω to 100 kΩ for DC work).'],
 [/whole|exact|decade|octave|grid|frequency|integer|sweep/i,'Check the start, stop and step: ranges must divide evenly, and log sweeps must span whole decades or octaves.'],
 [/timed out|deadline/i,'Use fewer points or runs, then check the settings again.'],
 [/Invalid value|designator|component|source|node|terminal/i,'This analysis can’t take one of the parts or values in this circuit yet.']
];
const explain=error=>{const text=String(error?.message??error),hit=advice.find(([re])=>re.test(text));return text+(/[.!?]$/.test(text)?'':'.')+(hit?' '+hit[1]:'');};

// ---- state ----
const names={empty:'Needs a circuit',stale:'Ready',planning:'Checking',review:'Check the settings',approved:'Approved',running:'Running',completed:'Analysis complete',failed:'Failed'};
function paintState(){
 const why=drawing?unsupported(picker.value):null;
 const state=!drawing?'empty':phase;
 chip.textContent=names[state]??state;chip.dataset.state=state==='failed'?'failed':state==='completed'?'completed':'';
 check.disabled=!drawing||!!why||busy;
 approve.disabled=!drawing||phase!=='review'||busy;
 run.disabled=!drawing||!plan||!(phase==='approved'||phase==='completed'||phase==='failed')||busy;
 cancel.disabled=!(busy||phase==='planning'||phase==='running');
}
function clearResult(note){
 shown=null;
 view.replaceChildren(el('p',{class:'lab-empty'},note));
}
function reset(note){plan=null;review.replaceChildren();clearResult(note);}
function invalidate(reason){
 token++;busy=false;
 engine()?.invalidate(reason);
 reset('No results for these settings yet.');message.textContent='';
 phase=drawing?'stale':'empty';paintState();
}
function build(){
 form.replaceChildren();blocked.hidden=true;blocked.replaceChildren();
 if(!drawing){form.hidden=true;actions.hidden=true;message.textContent='Approve a circuit and it can be analysed here.';return;}
 actions.hidden=false;
 const why=unsupported(picker.value);
 form.hidden=!!why;
 if(why){
  blocked.hidden=false;blocked.append(el('p',{},why.text));
  if(why.strip){
   const b=button('Put a copy without it in the box');
   b.addEventListener('click',()=>{
    const box=byId('studio-ask'),mode=byId('studio-input-mode');if(!box||!mode)return;
    const graph=structuredClone(drawing.graph);delete graph.transientStopUs;
    mode.value='graph';box.value=JSON.stringify(graph);
    mode.dispatchEvent(new Event('change',{bubbles:true}));box.dispatchEvent(new Event('input',{bubbles:true}));
    app.querySelector('[role=tab][data-view=chat]')?.click();box.focus({preventScroll:true});box.scrollIntoView({block:'center'});
    message.textContent='It’s in the box. Press send, check the parts, approve it, then come back here.';
   });
   blocked.append(el('div',{class:'lab-actions'},b));
  }
 }else form.append(...forms[picker.value]());
}
app.addEventListener('studio:record',({detail})=>{
 const same=detail&&drawing&&detail.revision===drawing.revision;
 if(same){drawing=detail;return;}
 const had=!!drawing;drawing=detail;token++;busy=false;
 build();
 reset(drawing?'No results for this circuit yet.':had?'The circuit changed, so its results were removed.':'Nothing to show yet.');
 message.textContent=drawing?'':had?'The circuit changed. Approve the new drawing to analyse it.':'Approve a circuit and it can be analysed here.';
 phase=drawing?'stale':'empty';paintState();renderKept();
});
app.addEventListener('studio:analysis-state',({detail})=>{
 phase=detail.phase;
 if(phase!=='completed'&&shown)clearResult('The earlier result was removed.');
 if(phase==='stale'){plan=null;review.replaceChildren();}
 if(phase==='running')clearResult(detail.progress?'Running: '+detail.progress.completed+' of '+detail.progress.total+' runs checked.':'Running…');
 if(phase==='planning')message.textContent='Checking the circuit and these settings…';
 paintState();
});
picker.addEventListener('change',()=>{invalidate('Analysis changed');build();paintState();});
form.addEventListener('input',()=>{if(phase!=='stale'||plan)invalidate('Settings changed');else token++;});
form.addEventListener('change',()=>{if(plan)invalidate('Settings changed');});

check.addEventListener('click',async()=>{
 const api=engine();if(!api)return;
 let wanted;
 try{wanted=settings();}catch(e){message.textContent=explain(e);return;}
 busy=true;plan=null;review.replaceChildren();message.textContent='';
 let pending;
 try{
  pending=api.propose(wanted);
  const mine=++token;paintState();
  const made=await pending;
  if(mine!==token||api.state().planDigest!==made.digest||api.state().reviewId!==made.reviewId)return;
  plan=made;busy=false;renderPlan();message.textContent='Read what will run, then approve it.';
 }catch(e){if(api.state().phase!=='stale'){busy=false;message.textContent=explain(e);}}
 paintState();
});
approve.addEventListener('click',async()=>{
 const api=engine();if(!api||!plan)return;
 const mine=++token;busy=true;paintState();
 try{
  await api.approve({digest:plan.digest,reviewId:plan.reviewId});
  if(mine!==token)return;
  message.textContent='Approved. Press Run.';
 }catch(e){if(mine!==token)return;plan=null;review.replaceChildren();message.textContent=explain(e);}
 busy=false;paintState();
});
run.addEventListener('click',async()=>{
 const api=engine();if(!api||!plan)return;
 const mine=++token;busy=true;shown=null;message.textContent='';paintState();
 try{
  const envelope=await api.simulate();
  const now=api.state();
  if(mine!==token||now.phase!=='completed'||now.runId!==envelope.runId||now.revision!==envelope.revision||now.planDigest!==envelope.plan.digest||now.reviewId!==envelope.plan.reviewId||drawing?.revision!==envelope.revision)return;
  let derived=null;
  if(envelope.mode==='ac'){
   const gains=envelope.result.data.map(r=>r.gainDb).filter(Number.isFinite);
   if(gains.length)derived=await api.describeAC({referenceGainDb:Math.max(...gains)}).catch(()=>null);
   if(mine!==token)return;
  }
  busy=false;shown={envelope,derived};renderResult();message.textContent='Analysis run '+envelope.runId+' finished and passed its checks.';
 }catch(e){if(mine!==token)return;busy=false;clearResult('No result.');message.textContent=explain(e);}
 paintState();
});
cancel.addEventListener('click',()=>{invalidate('Cancelled');message.textContent='Cancelled. Check the settings again to run.';});

// ---- review ----
const code=text=>el('pre',{class:'lab-code',tabIndex:0},text);
function facts(rows){const dl=el('dl',{class:'lab-facts'});for(const [k,v] of rows)dl.append(el('dt',{},k),el('dd',{},v));return dl;}
const short=h=>String(h??'').slice(0,12);
function describe(s){
 if(s.mode==='op')return 'Operating point at '+s.temperatureC+' °C.';
 if(s.mode==='ac')return 'AC from '+eng(s.startHz,'Hz')+' to '+eng(s.stopHz,'Hz')+', '+(s.points?s.points+' points':(s.pointsPerDecade??s.pointsPerOctave)+' points per '+(s.sweep==='dec'?'decade':'octave'))+', '+s.magnitudeV+' V at '+s.phaseDeg+'° on '+s.sourceRef+', output '+s.outputNet+'.';
 if(s.mode==='dc')return 'DC sweep at '+s.temperatureC+' °C: '+s.axes.map(a=>(a.ref??'temperature')+' from '+axisText(a,a.start)+' to '+axisText(a,a.stop)+' in steps of '+axisText(a,a.step)).join(', then ')+'.';
 return 'Monte Carlo, '+s.spec.runs+' runs, seed '+s.spec.seed+', varying '+s.spec.axes.map(a=>a.ref+' ±'+a.tolerancePpm/10000+'%').join(' and ')+'. '+describe(s.analysis);
}
const partValue=v=>eng(v.nanoSI/1e9,(v.label.match(/(Ω|F|H)$/)??[''])[0]);
const axisText=(a,ticks)=>a.kind==='voltage'?eng(ticks/1000,'V'):a.kind==='resistance'?eng(ticks,'Ω'):ticks+' °C';
function renderPlan(){
 const decks=el('details',{},el('summary',{},plan.decks.length>1?'The '+plan.decks.length+' netlists that will run':'The netlist that will run'));
 for(const d of plan.decks){
  if(plan.decks.length>1)decks.append(el('p',{class:'lab-note'},'Run '+d.id+': '+(d.values??[]).map(v=>v.ref+' = '+partValue(v)).join(', ')));
  decks.append(code(d.deck));
 }
 review.replaceChildren(el('p',{class:'lab-next'},describe(plan.settings)),decks,facts([['Drawing revision',short(plan.revision)],['Plan checksum',short(plan.digest)]]));
}

// ---- results ----
const svgBox=()=>el('div',{class:'pv-chart'});
const table=(caption,heads,rows)=>{
 const tb=el('tbody');for(const r of rows)tb.append(el('tr',{},...r.map((c,i)=>el(i?'td':'th',i?{}:{scope:'row'},c))));
 return el('div',{class:'lab-scroll'},el('table',{class:'lab-table'},el('caption',{},caption),el('thead',{},el('tr',{},...heads.map(h=>el('th',{scope:'col'},h)))),tb));
};
const exportsFor=(svgs,caption)=>chartExports({svgs,name:'ohmspire-'+shown.envelope.mode+'-run'+shown.envelope.runId,caption,className:'button',onError:()=>{message.textContent='The PNG couldn’t be made. Try SVG.';}});
const caption=()=>'ngspice 47, run '+shown.envelope.runId+', drawing '+short(shown.envelope.revision)+', plan '+short(shown.envelope.plan.digest)+'. '+describe(shown.envelope.plan.settings)+' Descriptive only, not tested against a requirement.';
function cursorBox(count,paint){
 const out=el('output',{for:'an-cursor'}),input=el('input',{type:'range',id:'an-cursor',min:'0',max:String(count-1),value:String(Math.floor(count/2))});
 const go=()=>{out.textContent=paint(Number(input.value));input.setAttribute('aria-valuetext',out.textContent);};
 input.addEventListener('input',go);go();
 return el('label',{class:'lab-slider',for:'an-cursor'},'Cursor ',input,out);
}
const db=v=>v===null?'undefined':v.toFixed(2)+' dB',deg=v=>v===null?'undefined':v.toFixed(1)+'°';
const bodeSeries=(rows,key,name,style,short)=>({name,short,style,x:rows.map(p=>p.frequencyHz),y:rows.map(p=>p[key]??NaN)});
const results={
 op(){
  const d=shown.envelope.result.data[0];
  return [table('Node voltages',['Node','Voltage'],Object.entries(d.nodeVoltagesV).filter(([n])=>n!=='0').map(([n,v])=>[n,eng(v,'V')])),
   table('Parts',['Part','Voltage','Current','Power absorbed'],d.devices.map(x=>[x.ref+' ('+x.from+' to '+x.to+')',eng(x.voltageV,'V'),eng(x.currentA,'A'),eng(x.powerAbsorbedW,'W')])),
   el('p',{class:'lab-note'},'Current is positive in the direction shown. A negative power means the part supplies it.')];
 },
 ac(){
  const rows=shown.envelope.result.data,log=shown.envelope.plan.settings.sweep!=='lin';
  const mag=svgBox(),ph=svgBox();let m,p;
  const cross=shown.derived?.derived.crossings??[];
  const old=(key)=>kept.map((k,i)=>bodeSeries(k.rows,key,'Kept run '+k.run,i+1,'kept '+k.run));
  const slider=cursorBox(rows.length,i=>{
   const at=rows[i].frequencyHz;
   const series=key=>[bodeSeries(rows,key,'This run',0,'now'),...old(key)];
   m=chart({title:'Gain',xLabel:'Frequency (Hz)',yLabel:'dB',xLog:log,series:series('gainDb'),cursor:at});
   p=chart({title:'Phase',xLabel:'Frequency (Hz)',yLabel:'degrees',xLog:log,series:series('phaseDeg'),cursor:at});
   mag.replaceChildren(m);ph.replaceChildren(p);
   return eng(at,'Hz')+': '+db(rows[i].gainDb)+', '+deg(rows[i].phaseDeg);
  });
  const keep=button('Keep this run to compare');
  keep.disabled=kept.length>=3||kept.some(k=>k.run===shown.envelope.runId);
  keep.addEventListener('click',()=>{kept.push({run:shown.envelope.runId,revision:shown.envelope.revision,settings:describe(shown.envelope.plan.settings),rows:structuredClone(rows)});renderResult();renderKept();});
  return [mag,ph,slider,
   el('p',{class:'lab-next'},cross.length?cross.map(c=>'Gain crosses 3 dB below its highest sample near '+eng(c.interpolatedHz,'Hz')+' ('+c.direction+', between '+eng(c.lowerHz,'Hz')+' and '+eng(c.upperHz,'Hz')+').').join(' '):'No crossing 3 dB below the highest sample was found between two samples of this sweep.'),
   el('p',{class:'lab-note'},'That frequency is interpolated from samples, not a qualified measurement.'),
   el('div',{class:'lab-actions'},keep),exportsFor([()=>m,()=>p],caption)];
 },
 dc(){
  const data=shown.envelope.result.data,axes=shown.envelope.plan.settings.axes,[inner,outer]=axes;
  const si=(a,t)=>a.kind==='voltage'?t/1000:t;
  const options=[...Object.keys(data[0].nodeVoltagesV).filter(n=>n!=='0').map(n=>['v:'+n,'Voltage at '+n]),...data[0].devices.flatMap((d,i)=>[['i:'+i,d.ref+' current'],['p:'+i,d.ref+' power absorbed']])];
  const out=sources()[0]?.pins.P,start=options.find(o=>o[0]==='v:OUT')??options.find(o=>o[0].startsWith('v:')&&o[0]!=='v:'+out)??options[0];
  const signal=choice('Show','an-signal',options,start[0]),wrap=svgBox(),slot=el('div');
  const valueOf=(row,key)=>{const [k,id]=key.split(':');return k==='v'?row.nodeVoltagesV[id]:data.length&&row.devices[id][k==='i'?'currentA':'powerAbsorbedW'];};
  let svg;
  const groups=outer?[...new Set(data.map(r=>r.coordinates[1].value))].map(t=>({t,rows:data.filter(r=>r.coordinates[1].value===t)})):[{t:null,rows:data}];
  const x=groups[0].rows.map(r=>si(inner,r.coordinates[0].value));
  const xName=inner.kind==='temperature'?'Temperature (°C)':inner.ref+(inner.kind==='voltage'?' (V)':' (Ω)');
  function paint(){
   const key=signal.querySelector('select').value,unit=key[0]==='v'?'V':key[0]==='i'?'A':'W';
   const series=groups.map((g,i)=>({name:outer?outer.ref+' = '+axisText(outer,g.t):'',short:outer?axisText(outer,g.t):'',style:i,x,y:g.rows.map(r=>valueOf(r,key))}));
   slot.replaceChildren(cursorBox(x.length,i=>{
    svg=chart({title:options.find(o=>o[0]===key)[1],xLabel:xName,yLabel:unit,series,cursor:x[i]});
    wrap.replaceChildren(svg);
    return axisText(inner,groups[0].rows[i].coordinates[0].value)+': '+series.map(s=>(s.name?s.name+', ':'')+eng(s.y[i],unit)).join('; ');
   }));
  }
  signal.querySelector('select').addEventListener('change',paint);
  paint();
  return [signal,wrap,slot,groups.length>4?el('p',{class:'lab-note'},groups.length+' curves. The cursor line lists each one.'):'',exportsFor([()=>svg],caption)];
 },
 'monte-carlo'(){
  const {summary,plots}=shown.envelope.result,f=eng(summary.frequencyHz,'Hz'),log=shown.envelope.plan.settings.analysis.sweep!=='lin';
  const curves=chart({title:'Gain, every run',xLabel:'Frequency (Hz)',yLabel:'dB',xLog:log,legend:false,cursor:summary.frequencyHz,series:plots.map((p,i)=>({...bodeSeries(p.receipt.data,'gainDb','Run '+p.id,i),thin:true}))});
  const {min,max,buckets}=summary.histogram,n=buckets.length,flat=max===min;
  const gains=summary.points.map(p=>p.magnitude);
  const hist=chart({title:'Output ÷ input at '+f,xLabel:'Ratio',yLabel:'Runs',bars:true,series:[{x:flat?[min-1,min,min+1,min+2,min+3]:[min,...[1,2,3].map(i=>min+(max-min)*i/4),max],y:buckets,style:0}]});
  return [el('div',{class:'pv-chart'},curves),el('div',{class:'pv-chart'},hist),
   facts([['Runs',String(gains.length)],['Smallest',min.toPrecision(5)],['Mean',summary.mean.toPrecision(5)],['Largest',max.toPrecision(5)]]),
   table('Each run at '+f,['Run','Part values','Output ÷ input','Gain'],summary.points.map(p=>[String(p.id),p.values.map(v=>v.ref+' = '+partValue(v)).join(', '),p.magnitude.toPrecision(5),db(p.gainDb)])),
   el('p',{class:'lab-note'},'Uniform random values inside each tolerance, repeatable from the seed. It is not how real parts are distributed, not a worst case and not a yield.'),
   exportsFor([()=>curves,()=>hist],caption)];
 }
};
function renderResult(){
 if(!shown)return;
 const {envelope}=shown,a=envelope.artifacts,batch=envelope.mode==='monte-carlo';
 const save=(format,label,type,ext)=>{
  const b=button(label);
  b.addEventListener('click',async()=>{
   try{const text=await engine().exportResult(format);if(shown?.envelope===envelope)download('ohmspire-'+envelope.mode+'-run'+envelope.runId+'.'+ext,type,text);}
   catch(e){message.textContent=explain(e);}
  });
  return b;
 };
 const downloads=el('div',{class:'lab-actions'},save('json','Full record (.json)','application/json','json'),
  ...(batch?[]:[save('cir','Netlist (.cir)','text/plain','cir'),save('dat','Raw data (.dat)','text/plain','dat')]),
  ...(envelope.mode==='ac'||envelope.mode==='dc'?[save('csv','Table (.csv)','text/csv','csv')]:[]));
 const proof=el('details',{},el('summary',{},'Netlist and provenance'),facts([['Engine','ngspice 47 (in this browser)'],['Engine SHA-256',envelope.plan.manifest.engineHash??envelope.plan.manifest.base?.engineHash??'see full record'],
  ['Drawing revision',envelope.revision],['Plan checksum',envelope.plan.digest],['Run number',String(envelope.runId)],['Started',envelope.startedAt],['Finished',envelope.finishedAt],['Result checksum',envelope.digest]]));
 for(const x of a){
  proof.append(el('p',{class:'lab-note'},(a.length>1?'Netlist, run '+envelope.plan.decks[a.indexOf(x)].id:'Netlist that ran')+'. SHA-256 '+x.deckHash+'. Raw data SHA-256 '+x.rawHash+'.'),code(x.deck));
 }
 view.replaceChildren(el('h4',{},kinds[envelope.mode]),...results[envelope.mode](),downloads,proof,el('p',{class:'lab-note'},'Not tested against any requirement, and not a hardware test.'));
}
function renderKept(){
 if(!kept.length){historic.replaceChildren();return;}
 const clear=button('Clear kept runs');
 clear.addEventListener('click',()=>{kept=[];renderKept();renderResult();});
 historic.replaceChildren(el('details',{},el('summary',{},'Kept runs (historical, '+kept.length+')'),
  el('ul',{class:'lab-list'},...kept.map(k=>el('li',{},'Run '+k.run+', drawing '+short(k.revision)+(k.revision===drawing?.revision?'':' (not the drawing on screen)')+'. '+k.settings))),
  el('p',{class:'lab-note'},'Kept runs are drawn dashed beside a new AC result. They are never exported as current.'),el('div',{class:'lab-actions'},clear)));
}
build();clearResult('Nothing to show yet.');paintState();
}
}
