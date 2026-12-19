'use strict';
(() => {
const stable=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
const approved=globalThis.studioSeriesRL;
const signature=stable(approved.graph);
const elements={
  vdc:[['P','N'], /^([1-9][0-9]*) V$/,1],
  resistor:[['one','two'], /^([1-9][0-9]*) Ω$/,1],
  inductor:[['one','two'], /^([1-9][0-9]*) µH$/,1e-6]
};
function makeDeck(graph){
  const analysis=resolve(graph);
  if(!analysis||analysis.id!==id)throw Error('No qualified analysis for this circuit graph');
  const lines=['Series RL: ideal DC startup from zero inductor current'];
  for(const part of graph.components){
    if(part.type==='ground')continue;
    const [pins,rule,scale]=elements[part.type];
    const n=Number(part.value.match(rule)[1]);
    const val=scale===1?String(n):n+'u';
    lines.push([part.ref,...pins.map(p=>part.pins[p]),...(part.type==='vdc'?['DC']:[]),val,...(part.type==='inductor'?['IC=0']:[])].join(' '));
  }
  return lines.concat(['.control','set wr_singlescale','set wr_vecnames','option numdgt=16','tran 0.10u 100u 0 0.10u uic','wrdata /waveforms.dat '+analysis.vector,'.endc','.end','']).join('\n');
}
const id='series-rl-transient-v1';
const version='ngspice-47';
const engineHash='82a58eb5fc62c021bb5195ccde95ef0bdd4adc25923dc99e7aafbc67e909e018';
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
// Construct a trusted analysis from electrical roles, not fixture IDs, labels or title.
const keyword=/^[A-Z][A-Z0-9_]{0,31}(?![\s\S])/;
const pins={vdc:['P','N'],vac:['P','N'],resistor:['one','two'],inductor:['one','two'],
  capacitor:['one','two'],diode:['A','K'],ground:['REF']};
const prefix={vdc:'V',vac:'V',resistor:'R',inductor:'L',capacitor:'C',diode:'D'};
const bridgeId='bridge-rectifier-transient-v1';
function members(graph){
  if(graph?.schema!==1||!Array.isArray(graph.components)||![4,8].includes(graph.components.length))return null;
  const refs=new Set(), types=Object.create(null);
  for(const p of graph.components){
    if(typeof p?.type!=='string'||!Object.hasOwn(pins,p.type)||typeof p.ref!=='string'||!keyword.test(p.ref)||refs.has(p.ref)||
       (prefix[p.type]&&!p.ref.startsWith(prefix[p.type]))||typeof p.value!=='string'||!p.pins||
       Object.keys(p.pins).length!==pins[p.type].length||
       !pins[p.type].every(k=>Object.hasOwn(p.pins,k)&&typeof p.pins[k]==='string'&&(p.pins[k]==='0'||keyword.test(p.pins[k]))))return null;
    refs.add(p.ref);(types[p.type]??=[]).push(p);
  }
  const ground=types.ground;
  return ground?.length===1&&ground[0].pins.REF==='0'&&ground[0].value==='0 V'?types:null;
}
const terminals=(p,x,y)=>(p.pins.one===x&&p.pins.two===y)||(p.pins.one===y&&p.pins.two===x);
const value=(p,re,min,max)=>{
  const m=p.value.match(re), n=m?.[0]===p.value?Number(m[1]):NaN;
  return Number.isFinite(n)&&n>=min&&n<=max?n:null;
};
function resolve(graph){
  const k=members(graph);
  if(!k)return null;
  if(graph.components.length===4&&k.vdc?.length===1&&k.resistor?.length===1&&k.inductor?.length===1){
    const [v]=k.vdc,[r]=k.resistor,[l]=k.inductor;
    const from=l.pins.one,to=l.pins.two;
    if(v.value!=='6 V'||r.value!=='39 Ω'||l.value!=='470 µH'||v.pins.N!=='0'||
       from==='0'||to==='0'||from===to||v.pins.P!==from||!terminals(r,to,'0'))return null;
    return {id,vector:'i('+l.ref+')',end:100e-6};
  }
  if(graph.components.length!==8||k.vac?.length!==1||k.resistor?.length!==1||k.capacitor?.length!==1||k.diode?.length!==4)return null;
  const [v]=k.vac,[r]=k.resistor,[c]=k.capacitor;
  const x=v.pins.P,y=v.pins.N,out=c.pins.one;
  if(c.pins.two!=='0'||new Set([x,y,out,'0']).size!==4||!terminals(r,out,'0'))return null;
  if(![[x,out],[y,out],['0',x],['0',y]].every(([a,z])=>k.diode.filter(d=>d.pins.A===a&&d.pins.K===z&&d.value==='Silicon diode').length===1))return null;
  const vrms=value(v,/^(\d{1,2}(?:\.\d{1,3})?) V RMS$/,8,10);
  const cf=value(c,/^(\d{2,3}(?:\.\d{1,3})?) µF$/,80,120);
  const rk=value(r,/^(\d(?:\.\d{1,3})?) kΩ$/,0.8,1.2);
  if(vrms===null||cf===null||rk===null)return null;
  const vector='v('+out+')';
  return {id:bridgeId,vector,end:0.1,deck:[
    'Full-wave rectifier: 50 Hz, generic silicon diodes',
    v.ref+' '+x+' '+y+' SIN(0 '+(vrms*Math.SQRT2).toPrecision(15)+' 50)',
    ...k.diode.map(d=>d.ref+' '+d.pins.A+' '+d.pins.K+' DGEN'),
    c.ref+' '+out+' 0 '+cf+'u IC=0',
    r.ref+' '+r.pins.one+' '+r.pins.two+' '+rk+'k',
    '.model DGEN D(IS=1e-9 N=1.8 RS=0.1 CJO=20p)', '.options method=gear',
    '.control','set wr_singlescale','set wr_vecnames','option numdgt=16',
    'tran 0.1m 100m 0 0.1m uic','wrdata /waveforms.dat '+vector,'.endc','.end',''
  ].join('\n')};
}
globalThis.resolveStudioSimulation=graph=>{
  const analysis=resolve(graph);
  return analysis&&Object.freeze({id:analysis.id,vector:analysis.vector,end:analysis.end,version,engineHash,hash,
    makeDeck:()=>analysis.deck??makeDeck(graph)});
};
globalThis.studioSimulationDisplay=profileId=>profileId===bridgeId?
  {quantity:'Output voltage',unit:'V',timeUnit:'ms',timeScale:1000,valueScale:1,max:16,end:0.1,note:'50 Hz assumed; generic silicon diodes. Not a hardware prediction.'}:
  {quantity:'Inductor current',unit:'mA',timeUnit:'µs',timeScale:1e6,valueScale:1000,max:0.16,end:100e-6,note:''};
globalThis.createSeriesRLProfile=()=>Object.freeze({
  id,version,engineHash,hash,admits:graph=>stable(graph)===signature,makeDeck,input:JSON.stringify(approved,null,2)
});
})();
