'use strict';
// The analysis preview page: typed controls, charts and exports over the SAMPLE
// data in preview-fixtures.js. Nothing here reaches Circuit Studio's results.
{
const F=globalThis.ohmspireFixtures,L=globalThis.ohmspireLab,root=document.getElementById('preview');
if(F&&L&&root){
const {eng,el}=L;
const chart=o=>L.chart({...o,watermark});
const watermark='SAMPLE DATA, NOT A SIMULATION';
const kinds={op:'Operating point',ac:'Frequency response (AC)',dc:'DC sweep',mc:'Monte Carlo'};
const caps={'100e-9':'100 nF','220e-9':'220 nF'};
let result=null,kind='ac',runNumber=0,kept=[];

const field=(label,id,value,attrs={})=>el('label',{class:'pv-field',for:id},el('span',{},label),Object.assign(el(attrs.options?'select':'input',{id}),attrs.options?{}:{type:'number',step:'any',value:String(value)}));
function select(label,id,options,value){const f=field(label,id,value,{options:true}),s=f.querySelector('select');for(const [v,t] of options)s.append(el('option',{value:v},t));s.value=value;return f;}
const forms={
 op:()=>[el('p',{class:'lab-note'},'Fixed sample circuit: 9 V, then 2 kΩ, then 1 kΩ to ground with a 1 kΩ load. It has no settings.')],
 ac:()=>[select('Sweep','ac-mode',[['dec','Per decade'],['oct','Per octave'],['lin','Linear']],'dec'),field('Start (Hz)','ac-start',10),field('Stop (Hz)','ac-stop',100000),field('Points','ac-points',20),field('AC excitation (V), separate from the source’s DC value of 0 V','ac-mag',1),select('Capacitor','ac-c',Object.entries(caps),'100e-9')],
 dc:()=>[field('Source start (V)','dc-start',-10),field('Source stop (V)','dc-stop',10),field('Step (V)','dc-step',1),field('Outer resistor 1 (Ω)','dc-r1',1000),field('Outer resistor 2 (Ω)','dc-r2',2200),field('Outer resistor 3 (Ω)','dc-r3',4700),field('Temperature (°C). Ideal parts don’t change with it','dc-temp',27)],
 mc:()=>[field('Runs (2 to 24)','mc-runs',20),field('Seed','mc-seed',1234),field('Resistor tolerance (±%)','mc-rt',5),field('Capacitor tolerance (±%)','mc-ct',10),select('Nominal capacitor','mc-c',Object.entries(caps),'100e-9')]
};
const num=id=>{const x=document.getElementById(id).value.trim();return x===''?NaN:Number(x);};
const make={
 op:()=>F.op(),
 ac:()=>F.ac({mode:document.getElementById('ac-mode').value,start:num('ac-start'),stop:num('ac-stop'),points:num('ac-points'),magnitude:num('ac-mag'),capacitance:num('ac-c')}),
 dc:()=>F.dc({start:num('dc-start'),stop:num('dc-stop'),step:num('dc-step'),resistances:[num('dc-r1'),num('dc-r2'),num('dc-r3')],temperatureC:num('dc-temp')}),
 mc:()=>F.monteCarlo({runs:num('mc-runs'),seed:num('mc-seed'),rTolerance:num('mc-rt'),cTolerance:num('mc-ct'),capacitance:num('mc-c')})
};

const picker=el('select',{id:'pv-kind'});for(const [v,t] of Object.entries(kinds))picker.append(el('option',{value:v},t));
picker.value=kind;
const form=el('div',{class:'pv-form'}),go=el('button',{type:'button',class:'btn primary'},'Show sample');
const status=el('p',{class:'lab-note',role:'status'}),view=el('div',{class:'pv-view'});
root.append(el('label',{class:'pv-field',for:'pv-kind'},el('span',{},'Analysis'),picker),form,el('div',{class:'lab-actions'},go),status,view);

function stale(){
 if(!result)return;
 result=null;status.textContent='Settings changed, so the old sample and its export were removed. Press Show sample.';view.replaceChildren(empty('Out of date.'));
}
const empty=text=>el('p',{class:'lab-empty'},text);
function setKind(k){kind=k;kept=[];result=null;runNumber=0;form.replaceChildren(...forms[k]());status.textContent='';view.replaceChildren(empty('Press Show sample to see this view.'));}
picker.addEventListener('change',()=>setKind(picker.value));
form.addEventListener('input',stale);
go.addEventListener('click',()=>{
 try{result={...make[kind](),run:++runNumber};status.textContent='Sample '+result.run+' shown. Calculated from formulas; not a simulation.';render();}
 catch(err){result=null;status.textContent='Not shown: '+err.message+'.';view.replaceChildren(empty('Nothing to show until the settings are valid.'));}
});

const exportBar=svgs=>L.chartExports({svgs,name:'ohmspire-SAMPLE-'+result.kind,caption:()=>watermark+'. '+provenance(result),className:'btn outline',onError:()=>{status.textContent='The PNG couldn’t be made. Try SVG.';}});
const provenance=r=>'Sample '+r.run+'. '+r.source+'. Settings: '+Object.entries(r.settings).map(([k,v])=>k+'='+v).join(', ')+'. Verdict: NOT TESTED.';
function overlayBar(){
 const keep=el('button',{type:'button',class:'btn outline',disabled:kept.length>=3||kept.some(k=>k.run===result.run)},'Keep as overlay'),clear=el('button',{type:'button',class:'btn outline',disabled:!kept.length},'Clear overlays');
 keep.addEventListener('click',()=>{kept.push(result);render();});
 clear.addEventListener('click',()=>{kept=[];render();});
 return el('div',{class:'lab-actions'},keep,clear);
}
function table(caption,heads,rows){
 const t=el('table',{class:'lab-table'},el('caption',{},caption+' (sample data)'),el('thead',{},el('tr',{},...heads.map(h=>typeof h==='string'?el('th',{scope:'col'},h):h))));
 const tb=el('tbody');for(const r of rows)tb.append(el('tr',{},...r.map((c,i)=>el(i?'td':'th',i?{}:{scope:'row'},c))));
 t.append(tb);return el('div',{class:'lab-scroll'},t);
}
const measurements=rows=>[el('h3',{},'Measurements'),table('Observed values and their definitions',['Measurement','Value','Definition','Limit','Verdict'],rows.map(([a,b,c])=>[a,b,c,'No qualified limit','NOT TESTED']))];
function cursorBox(label,count,paint){
 const out=el('output',{for:'pv-cursor'}),input=el('input',{type:'range',id:'pv-cursor',min:'0',max:String(count-1),value:String(Math.floor(count/2))});
 const run=()=>{out.textContent=paint(Number(input.value));input.setAttribute('aria-valuetext',out.textContent);};
 input.addEventListener('input',run);
 return {node:el('label',{class:'lab-slider',for:'pv-cursor'},label,input,out),run};
}
let sortKey='ref',sortUp=true;
const renders={
 op(){
  const heads=()=>[['ref','Device'],['v','Voltage'],['i','Current'],['p','Power absorbed']].map(([k,t])=>{
   const b=el('button',{type:'button',class:'lab-pick'},t+(sortKey===k?(sortUp?' ▲':' ▼'):''));
   b.addEventListener('click',()=>{sortUp=sortKey===k?!sortUp:true;sortKey=k;render();});
   return el('th',{scope:'col','aria-sort':sortKey===k?(sortUp?'ascending':'descending'):'none'},b);
  });
  const out=[el('p',{class:'lab-note'},'Node voltages: IN '+eng(result.data.nodes.IN,'V')+', OUT '+eng(result.data.nodes.OUT,'V')+'. A negative power means the device supplies it. Transistor figures such as gm or region are not shown because they aren’t supported.')];
  for(const group of ['Source','Resistor']){
   const rows=result.data.rows.filter(r=>r.group===group).sort((a,b)=>(sortKey==='ref'?a.ref.localeCompare(b.ref):a[sortKey]-b[sortKey])*(sortUp?1:-1));
   out.push(table(group+'s',heads(),rows.map(r=>[r.ref,eng(r.v,'V'),eng(r.i,'A'),eng(r.p,'W')])));
  }
  return out;
 },
 ac(){
  const runs=[...kept.filter(k=>k.run!==result.run),result],s=result.data.samples,cut=F.crossing(s);
  const hold={mag:null,phase:null},wrapM=el('div',{class:'pv-chart'}),wrapP=el('div',{class:'pv-chart'});
  const nameOf=r=>'Sample '+r.run+', C '+eng(r.settings.capacitance,'F');
  const named=key=>runs.map((r,i)=>({name:nameOf(r),short:eng(r.settings.capacitance,'F'),x:r.data.samples.map(p=>p.f),y:r.data.samples.map(p=>p[key]),style:i}));
  const log=result.settings.mode!=='lin';
  const cur=cursorBox('Cursor ',s.length,i=>{
   hold.mag=chart({title:'Gain',xLabel:'Frequency (Hz)',yLabel:'dB',xLog:log,series:named('db'),cursor:s[i].f,marker:cut&&{x:cut.f,y:cut.db,label:'−3 dB (sampled)'}});
   hold.phase=chart({title:'Phase',xLabel:'Frequency (Hz)',yLabel:'degrees',xLog:log,series:named('deg'),cursor:s[i].f});
   wrapM.replaceChildren(hold.mag);wrapP.replaceChildren(hold.phase);
   return eng(s[i].f,'Hz')+': '+s[i].db.toFixed(2)+' dB, '+s[i].deg.toFixed(1)+'°';
  });
  cur.run();
  return [wrapM,wrapP,cur.node,overlayBar(),exportBar([()=>hold.mag,()=>hold.phase]),
   el('p',{class:'lab-note'},'Gain and phase margin are not applicable: this passive filter has no feedback loop.'),
   ...measurements([['−3 dB frequency',cut?eng(cut.f,'Hz'):'Not bracketed by these samples','Gain 3.01 dB below 0 dB, interpolated between two samples'],['Phase there',cut?cut.deg.toFixed(1)+'°':'Not bracketed','Phase interpolated at the same place']])];
 },
 dc(){
  const {v,curves}=result.data,wrap=el('div',{class:'pv-chart'});let now=null;
  const cur=cursorBox('Cursor ',v.length,i=>{
   now=chart({title:'Resistor current',xLabel:'Source voltage (V)',yLabel:'A',series:curves.map((c,k)=>({name:'R = '+eng(c.r,'Ω'),short:eng(c.r,'Ω'),x:v,y:c.i,style:k})),cursor:v[i]});
   wrap.replaceChildren(now);
   return eng(v[i],'V')+': '+curves.map(c=>eng(c.i[i],'A')+' (local slope '+eng(c.slope,'A/V')+')').join(', ');
  });
  cur.run();
  return [wrap,cur.node,exportBar([()=>now]),...measurements(curves.map(c=>['Local slope, R = '+eng(c.r,'Ω'),eng(c.slope,'A/V'),'Change in current per volt between neighbouring points']))];
 },
 mc(){
  const vals=result.data.values.map(x=>x.cutoff),sorted=[...vals].sort((a,b)=>a-b),lo=sorted[0],hi=sorted.at(-1),bins=Array(5).fill(0);
  for(const x of vals)bins[hi>lo?Math.min(4,Math.floor((x-lo)/(hi-lo)*5)):0]++;
  const at=p=>sorted[Math.min(sorted.length-1,Math.max(0,Math.ceil(p*sorted.length)-1))];
  const centres=bins.map((_,i)=>lo+(hi-lo)*(i+.5)/5);
  const svg=chart({title:'Cutoff frequency across '+vals.length+' sample runs',xLabel:'Cutoff (Hz)',yLabel:'Runs',bars:true,series:[{x:hi>lo?[lo,...centres.slice(1,4),hi]:[lo,lo+1,lo+2,lo+3,lo+4],y:bins,style:0}]});
  return [el('div',{class:'pv-chart'},svg),exportBar([()=>svg]),
   table('Histogram',['Cutoff range','Runs'],bins.map((n,i)=>[eng(lo+(hi-lo)*i/5,'Hz')+' to '+eng(lo+(hi-lo)*(i+1)/5,'Hz'),String(n)])),
   ...measurements([['Runs',String(vals.length),'Number of sampled part-value pairs'],['Sampled median',eng(at(.5),'Hz'),'Middle of these runs only'],['Sampled 10th to 90th percentile',eng(at(.1),'Hz')+' to '+eng(at(.9),'Hz'),'Nearest-rank over these runs only'],['Yield','NOT TESTED','Needs a measured, qualified specification']]),
   el('p',{class:'lab-note'},'Uniform random values inside the tolerance. This is not a model of how real parts are distributed, and it does not give a worst case.')];
 }
};
function render(){
 if(!result)return;
 view.replaceChildren(el('p',{class:'pv-flag'},watermark),...renders[result.kind](),el('p',{class:'lab-note'},provenance(result)));
}
setKind(kind);
}
}
