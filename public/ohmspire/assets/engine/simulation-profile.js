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
function referenceMembers(graph){
  if(graph?.schema!==1||!Array.isArray(graph.components)||![4,8].includes(graph.components.length))return null;
  const refs=new Set(), types=Object.create(null);
  for(const p of graph.components){
    if(typeof p?.type!=='string'||!Object.hasOwn(pins,p.type)||typeof p.ref!=='string'||!keyword.test(p.ref)||refs.has(p.ref)||
       (prefix[p.type]&&!p.ref.startsWith(prefix[p.type]))||typeof p.value!=='string'||!p.pins||
       Object.keys(p.pins).length!==pins[p.type].length||
       !pins[p.type].every(k=>Object.hasOwn(p.pins,k)&&typeof p.pins[k]==='string'&&(p.pins[k]==='0'||(p.pins[k]!=='GND'&&keyword.test(p.pins[k])))))return null;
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
  const k=referenceMembers(graph);
  if(!k)return null;
  if(graph.components.length===4&&k.vdc?.length===1&&k.resistor?.length===1&&k.inductor?.length===1){
    const [v]=k.vdc,[r]=k.resistor,[l]=k.inductor;
    const from=l.pins.one,to=l.pins.two;
    if(v.value!=='6 V'||r.value!=='39 Ω'||l.value!=='470 µH'||v.pins.N!=='0'||
       from==='0'||to==='0'||from===to||v.pins.P!==from||!terminals(r,to,'0'))return null;
    return {id,vector:'i('+l.ref+')',end:100e-6,note:''};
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
  return {id:bridgeId,vector,end:0.1,note:'Assumes a 50 Hz sine and generic silicon diodes. Not a hardware prediction.',deck:[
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
// Each entry declares the electrical pin order expected from the checked graph.
const supported={
  ...pins,pulse:['P','N'],npn:['B','C','E'],pmos:['G','D','S'],nmos:['G','D','S'],
  schottky:['A','K'],schmitt:['A','GND','Y','VCC'],and:['A','B','GND','Y','VCC'],motor:['P','N']
};
const numberUnits=/^([0-9]{1,7}(?:\.[0-9]{1,6})?) (Ω|kΩ|MΩ|pF|nF|µF|mF|H|mH|µH|V|mV)(?![\s\S])/;
const unitScale={'Ω':1,'kΩ':1e3,'MΩ':1e6,pF:1e-12,nF:1e-9,'µF':1e-6,mF:1e-3,H:1,mH:1e-3,'µH':1e-6,V:1,mV:1e-3};
const ranges={
  vdc:[['V','mV'],0.001,30],resistor:[['Ω','kΩ','MΩ'],1,1e6],
  capacitor:[['pF','nF','µF','mF'],1e-12,1e-3],inductor:[['µH','mH','H'],1e-6,1]
};
const sf=n=>Number(n.toPrecision(12)).toExponential();
const settings={
  diode:['Silicon diode','DGEN','.model DGEN D(IS=1e-9 N=1.8 RS=0.1 CJO=20p)'],
  schottky:['Schottky','DSCH','.model DSCH D(IS=2u N=1.1 RS=0.08 CJO=80p BV=40 IBV=100u)'],
  npn:['NPN BJT','QNPN','.model QNPN NPN(IS=1e-14 BF=150 VAF=75 CJE=10p CJC=4p TF=0.4n)'],
  pmos:['P-channel MOSFET','MPGEN','.model MPGEN PMOS(LEVEL=1 VTO=-2.5 KP=0.04 LAMBDA=0.02 RD=0.08 RS=0.08 IS=1e-10)'],
  nmos:['N-channel MOSFET','MNGEN','.model MNGEN NMOS(LEVEL=1 VTO=2.5 KP=0.05 LAMBDA=0.02 RD=0.06 RS=0.06 IS=1e-10)']
};
const blocks={
  and:['SN74LVC1G08','FUNCAND',[
    '.subckt FUNCAND A B Y VP VN',
    'Bdrive SRC VN V={v(VP,VN)*0.25*(1+tanh((v(A,VN)-0.5*v(VP,VN))/0.05))*(1+tanh((v(B,VN)-0.5*v(VP,VN))/0.05))}',
    'Rdrive SRC Y 25','Cout Y VN 20p','.ends FUNCAND'
  ]],
  schmitt:['SN74LVC1G14','FUNCSCH',[
    '.subckt FUNCSCH A Y VP VN',
    'Bctl CTRL VN V={v(A,VN)/max(v(VP,VN),0.1)}',
    'Rstate VP ST 10k','Sstate ST VN CTRL VN HYS off','Cstate ST VN 100p',
    '.model HYS SW(RON=1 ROFF=1e12 VT=0.5 VH=0.15)',
    'Bdrive SRC VN V={v(ST,VN)}','Rdrive SRC Y 25','Cout Y VN 20p','.ends FUNCSCH'
  ]],
  motor:['12 V motor','GENMOTOR',[
    '.subckt GENMOTOR P N',
    'Vsense P RP 0','Ra RP LP 4','La LP EMF 1m',
    'BEMF EMF N V={0.02*v(SPEED)}',
    'Btorque 0 SPEED I={0.02*i(Vsense)}','Cj SPEED 0 20u','Rb SPEED 0 10k',
    '.ends GENMOTOR'
  ]]
};
const genericId='checked-graph-transient-v1';
function compileGeneric(graph,reject){
  const rows=graph?.components;
  if(graph?.schema!==1||!Array.isArray(rows)||rows.length<3||rows.length>24)return reject('the browser supports 3–24 components, including ground');
  const used=new Set(), edges=new Map(), vRoots=new Map(), models=new Map(), parts=[];
  const checkNet=n=>typeof n==='string'&&(n==='0'||keyword.test(n));
  for(const r of rows){
    if(!r||typeof r.ref!=='string'||!keyword.test(r.ref))return reject('a component identifier is unsupported');
    if(!Object.hasOwn(supported,r.type))return reject('no supported simulation model for '+r.ref);
    if(used.has(r.ref)||typeof r.value!=='string'||r.value.length>64||!r.pins||
       Object.keys(r.pins).length!==supported[r.type].length)return reject('unsupported value or pin definition for '+r.ref);
    const ports=supported[r.type].map(k=>Object.hasOwn(r.pins,k)?r.pins[k]:null);
    if(!ports.every(checkNet)||new Set(ports).size!==ports.length)return reject('unsupported terminal connections on '+r.ref);
    used.add(r.ref);
    const t=r.type;
    if(t==='ground'){if(vRoots.has('ground')||ports[0]!=='0'||r.value!=='0 V')return reject('the run requires one 0 V ground');vRoots.set('ground',true);continue;}
    for(const net of ports){if(!edges.has(net))edges.set(net,[]);edges.get(net).push(r);}
    let amount;
    if(Object.hasOwn(ranges,t)){
      const m=numberUnits.exec(r.value),[units,min,max]=ranges[t];
      if(!m||!units.includes(m[2]))return reject('unsupported value or units for '+r.ref);
      amount=+m[1]*unitScale[m[2]];
      if(amount<min||amount>max)return reject(r.ref+' is outside the supported value range ('+min+'–'+max+' '+({vdc:'V',resistor:'Ω',capacitor:'F',inductor:'H'}[t])+')');
    }else if(t==='pulse'){
      amount=value(r,/^0 to (\d{1,2}(?:\.\d{1,3})?) V$/,1,15);
      if(amount===null)return reject('unsupported pulse amplitude for '+r.ref+' (1–15 V)');
    }else if(t==='vac'){
      const m=/^([0-9]{1,2}(?:\.[0-9]{1,3})?) (V RMS|mV peak)(?![\s\S])/.exec(r.value);
      if(!m||+m[1]<=0||+m[1]>24)return reject('unsupported AC source settings for '+r.ref);
      amount=[+m[1]*(m[2]==='V RMS'?Math.SQRT2:0.001),m[2]==='V RMS'?50:1000];
    }else if(r.value!==(settings[t]??blocks[t])?.[0])return reject('no supported simulation model for '+r.ref+' at its specified value');
    parts.push({r,t,ports,amount});
  }
  if(!vRoots.has('ground')||[...edges.values()].some(items=>items.length<2))return reject('the run needs one ground and no dangling nets');
  const reached=new Set(['0']), todo=['0'];
  for(const n of todo)for(const r of edges.get(n)??[])for(const k of Object.values(r.pins)){
    if(!reached.has(k)){reached.add(k);todo.push(k);}
  }
  if(reached.size!==edges.size)return reject('some nets have no connection path to ground');
  if(!parts.some(({t})=>['vdc','pulse','vac'].includes(t)))return reject('the run needs a supported excitation source');
  const byType=name=>parts.filter(x=>x.t===name);
  const allSources=parts.filter(({t})=>['vdc','pulse','vac'].includes(t));
  // Two paths of ideal voltage sources to the same potential would overconstrain the solve.
  const parents=new Map([...edges.keys()].map(n=>[n,n]));
  const root=n=>parents.get(n)===n?n:root(parents.get(n));
  for(const {ports:[a,b]} of allSources){if(root(a)===root(b))return reject('ideal voltage sources form a conflicting loop');parents.set(root(a),root(b));}
  const names=new Map([['0','0'],...[...edges.keys()].filter(n=>n!=='0').sort().map((n,i)=>[n,'N'+(i+1)])]);
  const node=n=>names.get(n);
  const sourceNets=new Set(allSources.flatMap(({ports})=>ports));
  const isRail=(p,n,min,max)=>byType('vdc').some(x=>x.ports[0]===p&&x.ports[1]===n&&x.amount>=min&&x.amount<=max);
  for(const {t,r} of [...byType('and'),...byType('schmitt')]){
    if(!isRail(r.pins.VCC,r.pins.GND,1.65,5.5)||sourceNets.has(r.pins.Y))return reject(r.ref+' needs a 1.65–5.5 V DC rail and an output not driven by a source');
    for(const key of t==='and'?['A','B']:['A']){
      const stimuli=allSources.filter(x=>x.r.pins.P===r.pins[key]);
      const rail=byType('vdc').find(x=>x.r.pins.P===r.pins.VCC&&x.r.pins.N===r.pins.GND);
      if(stimuli.some(x=>x.t==='vac'||x.r.pins.N!==r.pins.GND||x.amount>rail.amount))return reject('an input source on '+r.ref+' does not match its supply rails');
    }
  }
  const pulses=byType('pulse').sort((a,b)=>(a.r.ref<b.r.ref?-1:1));
  const half=byType('pmos');
  let end=0.01,maxstep=0.00001;
  let observation,quantity='Node voltage',unit='V';
  const notes=new Set();
  if(half.length){end=0.002;maxstep=0.000001;}
  if(byType('schmitt').length){end=0.08;maxstep=0.00005;}
  if(byType('motor').length){end=0.04;maxstep=0.000025;}
  if(byType('and').length&&!byType('schmitt').length&&!byType('motor').length){end=0.008;maxstep=0.000005;}
  for(const {amount:[,freq]} of byType('vac'))if(freq===50){end=Math.max(end,0.1);maxstep=Math.min(maxstep,0.0001);}
  if(end/maxstep>4800||pulses.length>4)return reject('the requested analysis exceeds the browser run limits');
  const chosen=byType('and')[0]??byType('schmitt')[0]??byType('motor')[0]??byType('npn')[0]??half[0];
  if(chosen?.t==='motor'){observation='i(v.x'+chosen.r.ref+'.vsense)';quantity='Armature current';unit='A';}
  else if(chosen?.t==='and'||chosen?.t==='schmitt'){observation='v('+node(chosen.r.pins.Y)+')';quantity='Logic output';}
  else if(chosen?.t==='npn'){
    const q=chosen.r.pins.C;
    const coupled=(edges.get(q)??[]).find(p=>p.type==='capacitor'&&Object.values(p.pins).some(n=>n!==q&&!sourceNets.has(n)));
    const n=coupled?Object.values(coupled.pins).find(n=>n!==q):q;
    observation='v('+node(n)+')';quantity='Amplifier output';
  }else if(chosen?.t==='pmos'){
    const d=chosen.r.pins.D;
    const choke=(edges.get(d)??[]).find(p=>p.type==='inductor'&&Object.values(p.pins).some(n=>n!==d&&!sourceNets.has(n)));
    const n=choke?Object.values(choke.pins).find(n=>n!==d):d;
    observation='v('+node(n)+')';quantity='Converter output';
  }else{
    const candidates=[...edges.keys()].filter(n=>n!=='0').sort((a,b)=>Number(sourceNets.has(a))-Number(sourceNets.has(b))||(a<b?-1:1));
    if(!candidates.length)return reject('no non-ground node is available to measure');
    observation='v('+node(candidates[0])+')';quantity='Voltage at '+candidates[0];
  }
  const lines=['Checked graph: bounded transient (illustrative models, not hardware validation)'];
  for(const {r,t,ports,amount} of parts){
    const p=r.pins;
    const name=r.ref;
    if(Object.hasOwn(settings,t)){
      const [,model,description]=settings[t];
      models.set(model,[description]);
      if(t==='npn')lines.push('Q'+name+' '+[p.C,p.B,p.E].map(node).concat(model).join(' '));
      else if(t==='pmos'||t==='nmos')lines.push('M'+name+' '+[p.D,p.G,p.S,p.S].map(node).concat(model,'W=1m L=10u').join(' '));
      else lines.push('D'+name+' '+[p.A,p.K].map(node).concat(model).join(' '));
      notes.add(t==='npn'?'generic BJT':t.endsWith('mos')?'generic MOSFET':'generic diode');
    }else if(Object.hasOwn(blocks,t)){
      const [,model,sub]=blocks[t];models.set(model,sub);
      const ordered=t==='motor'?ports:t==='and'?[p.A,p.B,p.Y,p.VCC,p.GND]:[p.A,p.Y,p.VCC,p.GND];
      lines.push('X'+name+' '+ordered.map(node).join(' ')+' '+model);
      notes.add(t==='motor'?'generic 12 V motor, no external load':'functional logic, not manufacturer timing or power');
    }else if(t==='pulse'){
      const index=pulses.findIndex(x=>x.r===r);
      const highSide=half.find(x=>x.r.pins.G===p.P);
      if(highSide){
        if(p.N!=='0'||!isRail(highSide.r.pins.S,p.N,amount,amount))return reject(name+' must be ground-referenced and match the high-side MOSFET supply');
        lines.push('V'+name+' '+ports.map(node).join(' ')+' PULSE('+sf(amount)+' 0 1u 100n 100n 8u 20u)');
        notes.add('50 kHz PWM, 40% active-low duty');
      }else{
        const gateNodes=new Set(byType('nmos').map(x=>x.r.pins.G));
        const drive=gateNodes.has(p.P)||(edges.get(p.P)??[]).some(x=>x.type==='resistor'&&Object.values(x.pins).some(n=>gateNodes.has(n)));
        const period=drive?0.004:0.002*(2**index);
        lines.push('V'+name+' '+ports.map(node).join(' ')+' PULSE(0 '+sf(amount)+' '+sf(period/2)+' 100n 100n '+sf(period/2-1e-7)+' '+sf(period)+')');
        notes.add(drive?'250 Hz gate PWM, 50% duty':'binary input pulses, 2/4 ms periods');
      }
    }else if(t==='vac'){
      const [peak,hz]=amount;
      lines.push('V'+name+' '+ports.map(node).join(' ')+' SIN(0 '+sf(peak)+' '+hz+')');
      notes.add(hz+' Hz sine');
    }else{
      lines.push(prefix[t]+name+' '+ports.map(node).join(' ')+(t==='vdc'?' DC ':' ')+sf(amount));
    }
  }
  const note='Assumptions: '+([...(notes.size?notes:['ideal passive components'])].join('; '))+'. Illustrative simulation, not hardware validation.';
  const vector='observed';
  return {id:genericId,vector,end,note,view:{quantity,unit,timeUnit:'ms',timeScale:1000,valueScale:1,end},
    deck:lines.concat([...models.values()].flat(),[
      (half.length?'.options method=trap':'.options method=gear'),'.control','set wr_singlescale','set wr_vecnames','option numdgt=16',
      'tran '+sf(maxstep)+' '+sf(end)+' 0 '+sf(maxstep)+(byType('npn').length&&!half.length&&!pulses.length?'':' uic'),
      'let '+vector+' = '+observation,'linearize '+vector,'wrdata /waveforms.dat '+vector,'.endc','.end',''
    ]).join('\n')};
}
function admit(graph,reject){
  const reference=resolve(graph);
  if(reference)return reference;
  // Keep the previously qualified bridge envelope fail-closed. Do not fall back
  // to another diode model or analysis for a rejected bridge variant.
  if(Array.isArray(graph?.components)&&graph.components.filter(p=>p?.type==='diode').length>=4&&graph.components.some(p=>p?.type==='vac'))return reject('the AC diode network is outside the qualified bridge analysis settings');
  return compileGeneric(graph,reject);
}
globalThis.resolveStudioSimulation=(graph,explain=()=>{})=>{
  const analysis=admit(graph,reason=>{explain(reason);return null;});
  return analysis&&Object.freeze({id:analysis.id,vector:analysis.vector,end:analysis.end,version,engineHash,hash,note:analysis.note,view:analysis.view,
    makeDeck:()=>analysis.deck??makeDeck(graph)});
};
globalThis.studioSimulationDisplay=profileId=>profileId===bridgeId?
  {quantity:'Output voltage',unit:'V',timeUnit:'ms',timeScale:1000,valueScale:1,max:16,end:0.1,note:'50 Hz assumed; generic silicon diodes. Not a hardware prediction.'}:
  {quantity:'Inductor current',unit:'mA',timeUnit:'µs',timeScale:1e6,valueScale:1000,max:0.16,end:100e-6,note:''};
globalThis.createSeriesRLProfile=()=>Object.freeze({
  id,version,engineHash,hash,admits:graph=>stable(graph)===signature,makeDeck,input:JSON.stringify(approved,null,2)
});
})();
