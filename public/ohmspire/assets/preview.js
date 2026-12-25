'use strict';
// The analysis preview page: typed controls, charts and exports over the SAMPLE
// data in preview-fixtures.js. Nothing here reaches Circuit Studio's results.
{
const F=globalThis.ohmspireFixtures,L=globalThis.ohmspireLab,root=document.getElementById('preview');
if(F&&L&&root){
const {eng,el,download}=L;
const NS='http://www.w3.org/2000/svg';
// Colour-blind-safe set; each series also has its own dash pattern and a name.
const colours=['#0052b4','#b35900','#00795c','#8a2d6b'],dashes=['','8 4','2 4','12 4 2 4'];
const watermark='SAMPLE DATA, NOT A SIMULATION';
const sv=(tag,attrs={},text)=>{const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!=null)n.textContent=text;return n;};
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

// ---- charts ----
// A narrower drawing on phones keeps the labels readable.
const narrow=matchMedia('(max-width:560px)').matches;
const W=narrow?380:720,H=narrow?290:320,pad={l:narrow?54:70,r:narrow?26:20,t:62,b:46};
function chart({title,xLabel,yLabel,xLog,series,marker,cursor,bars}){
 const xs=series.flatMap(s=>s.x),ys=series.flatMap(s=>s.y);
 let x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
 if(bars){y0=0;}
 if(y1===y0){y1+=1;y0-=1;}
 if(x1===x0){x1+=1;x0-=1;}
 const tx=v=>xLog?Math.log10(v):v;
 // Decibels and degrees are plain numbers; other units take an SI prefix.
 const tick=v=>/^(dB|degrees|Runs)$/.test(yLabel)?String(Number(v.toFixed(Math.abs(v)<10?1:0))).replace('-','−'):eng(v);
 const X=v=>pad.l+(tx(v)-tx(x0))/(tx(x1)-tx(x0))*(W-pad.l-pad.r),Y=v=>H-pad.b-(v-y0)/(y1-y0)*(H-pad.t-pad.b);
 const svg=sv('svg',{viewBox:'0 0 '+W+' '+H,role:'img','aria-label':title+'. Sample data. '+yLabel+' against '+xLabel+'.',xmlns:NS,'font-family':'sans-serif','font-size':13});
 svg.append(sv('rect',{width:W,height:H,fill:'#ffffff'}),sv('text',{x:W/2,y:H/2,'text-anchor':'middle','font-size':narrow?19:34,'font-weight':700,fill:'#000000','fill-opacity':.08},watermark),sv('text',{x:pad.l,y:18,fill:'#10203d','font-weight':700},title),sv('text',{x:W-pad.r,y:narrow?34:18,'text-anchor':'end',fill:'#9f3038','font-weight':700,'font-size':narrow?11:13},watermark));
  for(let i=0;i<=4;i++){
  const yv=y0+(y1-y0)*i/4,xv=xLog?Math.pow(10,tx(x0)+(tx(x1)-tx(x0))*i/4):x0+(x1-x0)*i/4;
  svg.append(sv('line',{x1:pad.l,x2:W-pad.r,y1:Y(yv),y2:Y(yv),stroke:'#dbe3ee'}),sv('text',{x:pad.l-8,y:Y(yv)+4,'text-anchor':'end',fill:'#405471'},tick(yv)),sv('line',{x1:X(xv),x2:X(xv),y1:pad.t,y2:H-pad.b,stroke:'#eef2f8'}),sv('text',{x:X(xv),y:H-pad.b+18,'text-anchor':'middle',fill:'#405471'},eng(xv)));
 }
 svg.append(sv('text',{x:(pad.l+W-pad.r)/2,y:H-8,'text-anchor':'middle',fill:'#10203d'},xLabel+(xLog?' (log scale)':'')),sv('text',{x:8,y:pad.t-8,fill:'#10203d'},yLabel==='degrees'?'deg':yLabel));
 series.forEach(s=>{
  const k=s.style??0;
  if(bars){const bw=(W-pad.l-pad.r)/s.x.length;s.y.forEach((v,i)=>svg.append(sv('rect',{x:pad.l+i*bw+2,y:Y(v),width:bw-4,height:H-pad.b-Y(v),fill:colours[k]})));}
  else svg.append(sv('polyline',{points:s.x.map((v,i)=>X(v).toFixed(1)+','+Y(s.y[i]).toFixed(1)).join(' '),fill:'none',stroke:colours[k],'stroke-width':2.2,'stroke-dasharray':dashes[k]}));
 });
 // The key sits above the plot so it never covers a curve.
 series.forEach((s,i)=>{if(series.length>1){const step=(W-pad.l-pad.r)/series.length,x=pad.l+i*step,k=s.style??0;svg.append(sv('line',{x1:x,x2:x+22,y1:46,y2:46,stroke:colours[k],'stroke-width':2.2,'stroke-dasharray':dashes[k]}),sv('text',{x:x+27,y:50,fill:'#10203d','font-size':narrow?11:12},narrow?s.short??s.name:s.name));}});
 if(marker&&marker.x>=x0&&marker.x<=x1)svg.append(sv('circle',{cx:X(marker.x),cy:Y(marker.y),r:5,fill:'#ffffff',stroke:'#9f3038','stroke-width':2.5}),sv('text',{x:X(marker.x)-9,y:Y(marker.y)+18,'text-anchor':'end',fill:'#9f3038'},marker.label));
 if(cursor!=null&&cursor>=x0&&cursor<=x1)svg.append(sv('line',{x1:X(cursor),x2:X(cursor),y1:pad.t,y2:H-pad.b,stroke:'#10203d','stroke-dasharray':'3 3'}));
 return svg;
}
const provenance=r=>'Sample '+r.run+'. '+r.source+'. Settings: '+Object.entries(r.settings).map(([k,v])=>k+'='+v).join(', ')+'. Verdict: NOT TESTED.';
function exportBar(svgs){
 const svgText=()=>{
  const out=sv('svg',{xmlns:NS,viewBox:'0 0 '+W+' '+(svgs.length*H+60),width:W,height:svgs.length*H+60,'font-family':'sans-serif','font-size':12});
  out.append(sv('rect',{width:W,height:svgs.length*H+60,fill:'#ffffff'}));
  svgs.forEach((s,i)=>{const c=s().cloneNode(true);c.setAttribute('y',i*H);c.setAttribute('height',H);c.setAttribute('width',W);out.append(c);});
  const words=(watermark+'. '+provenance(result)).match(/.{1,105}(\s|$)/g)??[];
  words.slice(0,3).forEach((line,i)=>out.append(sv('text',{x:12,y:svgs.length*H+18+i*16,fill:'#10203d'},line.trim())));
  return new XMLSerializer().serializeToString(out);
 };
 const a=el('button',{type:'button',class:'btn outline'},'Export SVG'),b=el('button',{type:'button',class:'btn outline'},'Export PNG');
 a.addEventListener('click',()=>{if(result)download('ohmspire-SAMPLE-'+result.kind+'.svg','image/svg+xml',svgText());});
 b.addEventListener('click',async()=>{
  if(!result)return;
  const name='ohmspire-SAMPLE-'+result.kind+'.png',url=URL.createObjectURL(new Blob([svgText()],{type:'image/svg+xml'}));
  try{
   const img=new Image();img.src=url;await img.decode();
   const c=el('canvas',{width:W*2,height:(svgs.length*H+60)*2});c.getContext('2d').drawImage(img,0,0,c.width,c.height);
   c.toBlob(blob=>{if(blob)download(name,'image/png',blob);else status.textContent='The PNG couldn’t be made. Try SVG.';},'image/png');
  }catch{status.textContent='The PNG couldn’t be made. Try SVG.';}finally{URL.revokeObjectURL(url);}
 });
 return el('div',{class:'lab-actions'},a,b);
}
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
