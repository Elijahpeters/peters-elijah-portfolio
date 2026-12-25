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
const partKey=/^[A-Za-z][A-Za-z0-9_]{0,31}(?![\s\S])/;
const keyword=/^[A-Z][A-Z0-9_]{0,31}(?![\s\S])/;
const pins={vdc:['P','N'],vac:['P','N'],resistor:['one','two'],inductor:['one','two'],
  capacitor:['one','two'],diode:['A','K'],ground:['REF']};
const prefix={vdc:'V',vac:'V',resistor:'R',inductor:'L',capacitor:'C',diode:'D',battery:'V',ecap:'C',lamp:'R',relay:'K',ldr:'R',ntc:'R',buzzer:'R'};
const bridgeId='bridge-rectifier-transient-v1';
function referenceMembers(graph){
  if(graph?.schema!==1||!Array.isArray(graph.components)||![4,8].includes(graph.components.length))return null;
  const refs=new Set(), types=Object.create(null);
  for(const p of graph.components){
    if(typeof p?.type!=='string'||!Object.hasOwn(pins,p.type)||typeof p.ref!=='string'||!partKey.test(p.ref)||refs.has(p.ref.toUpperCase())||
       (prefix[p.type]&&p.ref[0].toUpperCase()!==prefix[p.type])||typeof p.value!=='string'||!p.pins||
       Object.keys(p.pins).length!==pins[p.type].length||
       !pins[p.type].every(k=>Object.hasOwn(p.pins,k)&&typeof p.pins[k]==='string'&&(p.pins[k]==='0'||(p.pins[k]!=='GND'&&keyword.test(p.pins[k])))))return null;
    refs.add(p.ref.toUpperCase());(types[p.type]??=[]).push(p);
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
  schottky:['A','K'],schmitt:['A','GND','Y','VCC'],and:['A','B','GND','Y','VCC'],or:['A','B','GND','Y','VCC'],nand:['A','B','GND','Y','VCC'],nor:['A','B','GND','Y','VCC'],xor:['A','B','GND','Y','VCC'],not:['A','GND','Y','VCC'],motor:['P','N'],
  led:['A','K'],zener:['A','K'],pnp:['B','C','E'],
  switch:['one','two'],pot:['one','W','two'],isrc:['P','N'],
  njfet:['G','D','S'],pjfet:['G','D','S'],opamp:['INP','INN','OUT'],xfmr:['P1','P2','S1','S2'],
  pbno:['one','two'],pbnc:['one','two'],spdt:['COM','A','B'],dpdt:['COM1','A1','B1','COM2','A2','B2'],
  battery:['P','N'],ecap:['one','two'],lamp:['one','two'],bridge:['AC1','AC2','P','N'],
  relay:['COIL1','COIL2','COM','NO','NC'],vreg:['IN','GND','OUT'],lm317:['IN','ADJ','OUT'],
  ne555:['GND','TRIG','OUT','RESET','CTRL','THR','DIS','VCC'],
  lm358:['INP','INN','VCC','VEE','OUT'],tl072:['INP','INN','VCC','VEE','OUT'],
  ldr:['one','two'],ntc:['one','two'],buzzer:['P','N']
};
// Every switch-like part runs from a schedule: its state at the start (1 = closed,
// or at B) and the times it changes, in seconds. Times are 0.001 to 1000 ms.
const switchTypes=new Set(['switch','pbno','pbnc','spdt','dpdt']);
const ms=String.raw`(\d{1,4}(?:\.\d{1,3})?)`;
function switchSchedule(t,v){
  let m,start,edges=[];
  if(t==='switch'){
    if((m=/^(Closed|Open)$/.exec(v)))start=m[1]==='Closed'?1:0;
    else if((m=new RegExp('^(Closes|Opens) at '+ms+' ms$').exec(v))){start=m[1]==='Closes'?0:1;edges=[+m[2]];}
    else if((m=new RegExp('^(Closed|Open) '+ms+'-'+ms+' ms$').exec(v))){start=m[1]==='Closed'?0:1;edges=[+m[2],+m[3]];}
  }else if(t==='pbno'||t==='pbnc'){
    const rest=t==='pbno'?0:1;
    if(v==='Released')start=rest;
    else if(v==='Held')start=1-rest;
    else if((m=new RegExp('^Held '+ms+'-'+ms+' ms$').exec(v))){start=rest;edges=[+m[1],+m[2]];}
  }else{
    if(v==='At A'||v==='At B')start=v==='At B'?1:0;
    else if((m=new RegExp('^At B from '+ms+' ms$').exec(v))){start=0;edges=[+m[1]];}
    else if((m=new RegExp('^At B '+ms+'-'+ms+' ms$').exec(v))){start=0;edges=[+m[1],+m[2]];}
  }
  if(start===undefined||edges.some((e,i)=>e<0.001||e>1000||i&&e<=edges[i-1]))return null;
  return {start,edges:edges.map(e=>e/1000)};
}
function controlSource(name,{start,edges},invert=false){
  const s=k=>invert?1-k:k;
  if(!edges.length)return name+' 0 DC '+s(start);
  const points=['0 '+s(start)];let state=start;
  for(const e of edges){points.push(sf(e)+' '+s(state));state=1-state;points.push(sf(e+1e-7)+' '+s(state));}
  return name+' 0 PWL('+points.join(' ')+')';
}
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
  nmos:['N-channel MOSFET','MNGEN','.model MNGEN NMOS(LEVEL=1 VTO=2.5 KP=0.05 LAMBDA=0.02 RD=0.06 RS=0.06 IS=1e-10)'],
  // Generic red LED: about 1.9 V at 10 mA. Generic small-signal PNP, the NPN's mirror.
  led:['LED','DLED','.model DLED D(IS=1e-22 N=1.6 RS=2 BV=5 IBV=10u CJO=30p)'],
  pnp:['PNP BJT','QPNP','.model QPNP PNP(IS=1e-14 BF=150 VAF=75 CJE=10p CJC=4p TF=0.4n)'],
  // Generic small-signal JFETs: pinch-off at 2 V, about 5 mA with the gate tied to the source.
  njfet:['N-channel JFET','JNGEN','.model JNGEN NJF(VTO=-2 BETA=1.25m LAMBDA=0.01 RD=10 RS=10 CGS=3p CGD=3p IS=1e-14)'],
  pjfet:['P-channel JFET','JPGEN','.model JPGEN PJF(VTO=-2 BETA=1.25m LAMBDA=0.01 RD=10 RS=10 CGS=3p CGD=3p IS=1e-14)']
};
// A generic Zener breaks down at its labelled voltage at 5 mA; 1.8 to 30 V.
const zenerValue=/^(\d{1,2}(?:\.\d{1,2})?) V Zener$/;
// A rated LED, for example Red LED 2 V 20 mA, 5 V LED or Blue LED 3.2 V 20 mA. The colour sets the
// usual forward voltage when none is given. A 5 V or 12 V LED has its series resistor built in, so its
// junction keeps the colour's voltage and the rest drops across that resistor at the rated current.
const ledColours={Red:2,Yellow:2.1,Green:2.2,Blue:3.2,White:3.2};
const ledValue=/^(?:(Red|Yellow|Green|Blue|White) )?(?:(\d{1,2}(?:\.\d{1,2})?) V )?LED(?: (\d{1,2}(?:\.\d{1,2})?) V)?(?: (\d{1,4}) mA)?$/;
function ledRating(value){
  const m=ledValue.exec(value);
  if(!m||(m[2]&&m[3]))return null;
  const colour=m[1]??'Red',v=m[2]??m[3],mA=m[4]??'20';
  const volts=v===undefined?ledColours[colour]:+v,amps=+mA/1000;
  if(!(volts>=1.5&&volts<=24&&amps>=0.001&&amps<=1))return null;
  const junction=volts>=4?ledColours[colour]:volts, rs=volts>=4?Math.max(2,(volts-junction)/amps):2;
  const vj=junction-amps*(volts>=4?0:rs), is=1e-18, n=vj/(0.025865*Math.log(amps/is+1));
  const name='DL'+Math.round(junction*100)+'X'+Math.round(amps*1e4)+'X'+Math.round(rs*10);
  return {colour,volts,amps,builtIn:volts>=4?Math.round(rs):0,name,
    model:'.model '+name+' D(IS=1e-18 N='+n.toFixed(4)+' RS='+(+rs.toFixed(3))+' BV=5 IBV=10u CJO=30p)'};
}
globalThis.ohmspireLedRating=ledRating;
const zenerModel=v=>['DZ'+String(v).replace('.','V'),'.model DZ'+String(v).replace('.','V')+' D(IS=1e-12 N=1.3 RS=2 BV='+v+' IBV=5m CJO=60p)'];
/*
 * Part-number models from openjellybean 0.7.0, exact source:
 * https://github.com/xdylanm/openjellybean/blob/ebffcc24a0743779d649e7aaf9208c1d55c8d753/jellybean.lib
 * Independently fitted to public datasheets; not manufacturer models.
 * MIT License
 *
 * Copyright (c) 2026 openjellybean contributors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
// openjellybean 0.7.0 (MIT) zener and op-amp subcircuits, copied unchanged.
const fittedZeners=Object.freeze({'1N4733A':[5.1,[".subckt 1N4733A_OJ a k", "X1 a k ZENER_OJ params: VZ=5.1 IZT=49m RZ=7 NK=2", ".ends"]],'1N4742A':[12,[".subckt 1N4742A_OJ a k", "X1 a k ZENER_OJ params: VZ=12 IZT=21m RZ=9 NK=1", ".ends"]],'BZX79C3V3':[3.3,[".subckt BZX79C3V3_OJ a k", "X1 a k ZENER_OJ params: VZ=3.3 IZT=5m RZ=85 NK=3", ".ends"]],'BZX79C4V7':[4.7,[".subckt BZX79C4V7_OJ a k", "X1 a k ZENER_OJ params: VZ=4.7 IZT=5m RZ=50 NK=2.5", ".ends"]],'BZX79C5V1':[5.1,[".subckt BZX79C5V1_OJ a k", "X1 a k ZENER_OJ params: VZ=5.1 IZT=5m RZ=40 NK=2", ".ends"]],'BZX79C5V6':[5.6,[".subckt BZX79C5V6_OJ a k", "X1 a k ZENER_OJ params: VZ=5.6 IZT=5m RZ=15 NK=1.5", ".ends"]],'BZX79C6V2':[6.2,[".subckt BZX79C6V2_OJ a k", "X1 a k ZENER_OJ params: VZ=6.2 IZT=5m RZ=6 NK=1", ".ends"]],'BZX79C9V1':[9.1,[".subckt BZX79C9V1_OJ a k", "X1 a k ZENER_OJ params: VZ=9.1 IZT=5m RZ=6 NK=1", ".ends"]],'BZX79C12':[12,[".subckt BZX79C12_OJ a k", "X1 a k ZENER_OJ params: VZ=12 IZT=5m RZ=10 NK=1", ".ends"]],'BZX79C15':[15,[".subckt BZX79C15_OJ a k", "X1 a k ZENER_OJ params: VZ=15 IZT=5m RZ=10 NK=1", ".ends"]]});
const zenerBase=[".subckt ZENER_OJ a k params: VZ=5.1 IZT=5m RZ=40 NK=1.5", ".param RSER={max(RZ - NK*0.025865/IZT, 0.01)}", ".param VOFS={VZ - IZT*RSER - NK*0.025865*ln(IZT/1e-12)}", "Df  a k dfwd", "Vof k n1 {VOFS}", "Dbk n1 n2 dknee", "Rz  n2 a {RSER}", ".model dfwd  D(IS=3n N=1.8 RS=0.5 CJO=40p VJ=0.75 M=0.4 TT=50n)", ".model dknee D(IS=1e-12 N={NK})", ".ends ZENER_OJ"];
const realOpamps=Object.freeze({"LM358": ["LM358_OJ", [".subckt LM358_OJ inp inn vcc vee out", "X1 inp inn vcc vee out OPAMP_OJ params: GBW=0.8e6 SR=0.3e6 AOL=100k IB=-20n", "+ RIN=10Meg CIN=3p ISC=30m IQ=0.35m VOH=1.5 VOL=0.02 ROUT=100 FP2=1.5e6", ".ends LM358_OJ"]], "TL072": ["TL07X_OJ", [".subckt TL07X_OJ inp inn vcc vee out", "X1 inp inn vcc vee out OPAMP_OJ params: GBW=3.5e6 SR=13e6 AOL=200k IB=30p", "+ RIN=1e12 CIN=3p ISC=30m IQ=1.4m VOH=1.5 VOL=1.5 ROUT=100 FP2=4.5e6", ".ends TL07X_OJ"]]});
const opampBase=[".subckt OPAMP_OJ inp inn vcc vee out params: GBW=3e6 SR=13e6 AOL=200k", "+ VOS=0 IB=30p RIN=1e12 CIN=3p ISC=30m IQ=1.4m VOH=1.5 VOL=1.5 ROUT=100 FP2=4.5e6", ".param CC=1n", ".param IMAX={SR*CC}", ".param GM={6.2831853*GBW*CC}", ".param VLIN={IMAX/GM}", "Bmid mid 0 V={(V(vcc)+V(vee))/2}", "Iq   vcc vee {IQ}", "Vos  inp inp1 {VOS}", "Ibp  inp mid {IB}", "Ibn  inn mid {IB}", "Rin  inp1 inn {RIN}", "Cinp inp1 mid {CIN}", "Cinn inn mid {CIN}", "Bg   mid int I={IMAX}*tanh((V(inp1)-V(inn))/{VLIN})", "Cc   int mid {CC}", "Rint int mid {AOL/GM}", "Bhi  nhi 0 V=V(vcc)-{VOH}", "Blo  nlo 0 V=V(vee)+{VOL}", "Dhi  int nhi dclamp", "Dlo  nlo int dclamp", "E2   p2a 0 int 0 1", "Rp2  p2a p2 1k", "Cp2  p2 0 {1/(6.2831853*FP2*1k)}", "Bx   x 0 V=(V(p2)-V(out))/({ROUT}*{ISC})", "Bsrc vcc out I={ISC}*0.5*(abs(V(x))+V(x))/pwr(1+V(x)*V(x)*V(x)*V(x),0.25)", "Bsnk out vee I={ISC}*0.5*(abs(V(x))-V(x))/pwr(1+V(x)*V(x)*V(x)*V(x),0.25)", ".model dclamp D(IS=1e-15 N=0.02)", ".ends OPAMP_OJ"];
const fittedModels=Object.freeze({
  '1N4148':['diode', '1N4148_OJ', [".model 1N4148_OJ D(IS=2.9n N=1.85 RS=0.9 BV=100 IBV=100u","+ CJO=2p VJ=0.5 M=0.33 TT=2.5n EG=1.11 XTI=3)"]],
  '1N5819':['schottky', '1N5819_OJ', [".model 1N5819_OJ D(IS=1.6u N=1.05 RS=0.057 BV=40 IBV=1m","+ CJO=300p VJ=0.5 M=0.45 TT=0 EG=0.69 XTI=2)"]],
  'BAT54':['schottky', 'BAT54_OJ', [".model BAT54_OJ D(IS=14n N=1 RS=1.1 BV=30 IBV=10u","+ CJO=13.5p VJ=0.3 M=0.39 TT=0 EG=0.69 XTI=2)"]],
  '2N3904':['npn', '2N3904_OJ', [".model 2N3904_OJ NPN(IS=1e-14 NF=1 BF=200 VAF=90 IKF=0.07 ISE=4e-14 NE=1.5","+ BR=4 NR=1 VAR=20 IKR=0.1 ISC=1e-13 NC=2","+ RB=10 RE=0.3 RC=1","+ CJE=6p VJE=0.7 MJE=0.33 CJC=5p VJC=0.6 MJC=0.33 FC=0.5","+ TF=0.4n XTF=2 VTF=10 ITF=0.1 TR=30n","+ EG=1.11 XTI=3 XTB=1.5)"]],
  'BC547B':['npn', 'BC547B_OJ', [".model BC547B_OJ NPN(IS=1.8e-14 NF=1 BF=330 VAF=65 IKF=0.12 ISE=5e-14 NE=1.5","+ BR=4 NR=1 VAR=20 IKR=0.1 ISC=1e-13 NC=2","+ RB=40 RE=0.4 RC=1.2","+ CJE=10p VJE=0.7 MJE=0.33 CJC=4p VJC=0.6 MJC=0.33 FC=0.5","+ TF=0.45n XTF=2 VTF=10 ITF=0.1 TR=50n","+ EG=1.11 XTI=3 XTB=1.5)"]],
  '2N3906':['pnp', '2N3906_OJ', [".model 2N3906_OJ PNP(IS=1e-14 NF=1 BF=200 VAF=35 IKF=0.08 ISE=4e-14 NE=1.5", "+ BR=4 NR=1 VAR=15 IKR=0.08 ISC=1e-13 NC=2", "+ RB=10 RE=0.4 RC=1.5", "+ CJE=8p VJE=0.7 MJE=0.33 CJC=6.5p VJC=0.6 MJC=0.33 FC=0.5", "+ TF=0.5n XTF=2 VTF=10 ITF=0.1 TR=40n", "+ EG=1.11 XTI=3 XTB=1.5)"]],
  'BC557B':['pnp', 'BC557B_OJ', [".model BC557B_OJ PNP(IS=1.8e-14 NF=1 BF=330 VAF=40 IKF=0.1 ISE=5e-14 NE=1.5", "+ BR=6 NR=1 VAR=15 IKR=0.08 ISC=1e-13 NC=2", "+ RB=40 RE=0.6 RC=1.2", "+ CJE=12p VJE=0.7 MJE=0.33 CJC=7p VJC=0.6 MJC=0.33 FC=0.5", "+ TF=0.95n XTF=2 VTF=10 ITF=0.1 TR=60n", "+ EG=1.11 XTI=3 XTB=1.5)"]],
  '2N5457':['njfet', '2N5457_OJ', [".model 2N5457_OJ NJF(VTO=-3.06 BETA=3.2e-4 LAMBDA=3.3e-3 RD=20 RS=20", "+ CGS=3.2p CGD=5.5p PB=1 IS=1e-14 FC=0.5)"]],
  'J113':['njfet', 'J113_OJ', [".model J113_OJ NJF(VTO=-1.5 BETA=8.3e-3 LAMBDA=0.035 RD=12 RS=12", "+ CGS=13p CGD=9p PB=1.25 IS=1e-15 FC=0.5)"]]
});
const fittedFor=p=>typeof p?.modelPart==='string'&&Object.hasOwn(fittedModels,p.modelPart)&&fittedModels[p.modelPart][0]===p.type?fittedModels[p.modelPart]:null;
const describeFit=p=>p.ref+': '+p.modelPart+' datasheet-fitted model (not a manufacturer SPICE model)';
const blocks={
  and:['SN74LVC1G08','FUNCAND',[
    '.subckt FUNCAND A B Y VP VN',
    'Bdrive SRC VN V={v(VP,VN)*0.25*(1+tanh((v(A,VN)-0.5*v(VP,VN))/0.05))*(1+tanh((v(B,VN)-0.5*v(VP,VN))/0.05))}',
    'Rdrive SRC YI 25','Vsy YI Y 0','Cout Y VN 20p','Vsp VP VPI 0','Bshift VPI VN I={max(i(Vsy),0)}','.ends FUNCAND'
  ]],
  or:['SN74LVC1G32','FUNCOR',[
    '.subckt FUNCOR A B Y VP VN',
    'BA HA VN V={0.5*(1+tanh((v(A,VN)-0.5*v(VP,VN))/0.05))}',
    'BB HB VN V={0.5*(1+tanh((v(B,VN)-0.5*v(VP,VN))/0.05))}',
    'Bdrive SRC VN V={v(VP,VN)*(1-(1-v(HA,VN))*(1-v(HB,VN)))}',
    'Rdrive SRC YI 25','Vsy YI Y 0','Cout Y VN 20p','Vsp VP VPI 0','Bshift VPI VN I={max(i(Vsy),0)}','.ends FUNCOR'
  ]],
  nand:['SN74LVC1G00','FUNCNAND',[
    '.subckt FUNCNAND A B Y VP VN',
    'BA HA VN V={0.5*(1+tanh((v(A,VN)-0.5*v(VP,VN))/0.05))}',
    'BB HB VN V={0.5*(1+tanh((v(B,VN)-0.5*v(VP,VN))/0.05))}',
    'Bdrive SRC VN V={v(VP,VN)*(1-v(HA,VN)*v(HB,VN))}',
    'Rdrive SRC YI 25','Vsy YI Y 0','Cout Y VN 20p','Vsp VP VPI 0','Bshift VPI VN I={max(i(Vsy),0)}','.ends FUNCNAND'
  ]],
  nor:['SN74LVC1G02','FUNCNOR',[
    '.subckt FUNCNOR A B Y VP VN',
    'BA HA VN V={0.5*(1+tanh((v(A,VN)-0.5*v(VP,VN))/0.05))}',
    'BB HB VN V={0.5*(1+tanh((v(B,VN)-0.5*v(VP,VN))/0.05))}',
    'Bdrive SRC VN V={v(VP,VN)*((1-v(HA,VN))*(1-v(HB,VN)))}',
    'Rdrive SRC YI 25','Vsy YI Y 0','Cout Y VN 20p','Vsp VP VPI 0','Bshift VPI VN I={max(i(Vsy),0)}','.ends FUNCNOR'
  ]],
  xor:['SN74LVC1G86','FUNCXOR',[
    '.subckt FUNCXOR A B Y VP VN',
    'BA HA VN V={0.5*(1+tanh((v(A,VN)-0.5*v(VP,VN))/0.05))}',
    'BB HB VN V={0.5*(1+tanh((v(B,VN)-0.5*v(VP,VN))/0.05))}',
    'Bdrive SRC VN V={v(VP,VN)*(v(HA,VN)+v(HB,VN)-2*v(HA,VN)*v(HB,VN))}',
    'Rdrive SRC YI 25','Vsy YI Y 0','Cout Y VN 20p','Vsp VP VPI 0','Bshift VPI VN I={max(i(Vsy),0)}','.ends FUNCXOR'
  ]],
  not:['SN74LVC1G04','FUNCNOT',[
    '.subckt FUNCNOT A Y VP VN',
    'BA HA VN V={0.5*(1+tanh((v(A,VN)-0.5*v(VP,VN))/0.05))}',
    'Bdrive SRC VN V={v(VP,VN)*(1-v(HA,VN))}',
    'Rdrive SRC YI 25','Vsy YI Y 0','Cout Y VN 20p','Vsp VP VPI 0','Bshift VPI VN I={max(i(Vsy),0)}','.ends FUNCNOT'
  ]],
  schmitt:['SN74LVC1G14','FUNCSCH',[
    '.subckt FUNCSCH A Y VP VN',
    'Bctl CTRL VN V={v(A,VN)/max(v(VP,VN),0.1)}',
    'Rstate VPI ST 10k','Sstate ST VN CTRL VN HYS off','Cstate ST VN 100p',
    '.model HYS SW(RON=1 ROFF=1e12 VT=0.5 VH=0.15)',
    'Bdrive SRC VN V={v(ST,VN)}','Rdrive SRC YI 25','Vsy YI Y 0','Cout Y VN 20p','Vsp VP VPI 0','Bshift VPI VN I={max(i(Vsy),0)}','.ends FUNCSCH'
  ]],
  // Idealised op-amp: open-loop gain 100,000 with one pole at 100 Hz (10 MHz
  // gain-bandwidth), no supply pins, output limited smoothly to ±14 V. The pole
  // node is clamped near ±30 V so the op-amp comes out of saturation within
  // microseconds instead of unwinding a huge internal voltage (that slowed
  // oscillators such as the Wien bridge well below 1/(2πRC)).
  opamp:['Ideal op-amp','OPIDEAL',[
    '.subckt OPIDEAL INP INN OUT',
    'Bgain A 0 V={1e4*tanh(10*(v(INP)-v(INN)))}','Rpole A P 1k','Cpole P 0 1.5915u',
    'Vchi CHI 0 30','Vclo CLO 0 -30','Dchi P CHI DCLAMP','Dclo CLO P DCLAMP','.model DCLAMP D(IS=1e-14 N=1)',
    'Bout O 0 V={14*tanh(v(P)/14)}','Vsense O OUT 0',
    '.ends OPIDEAL'
  ]],
  motor:['12 V motor','GENMOTOR',[
    '.subckt GENMOTOR P N',
    'Vsense P RP 0','Ra RP LP 4','La LP EMF 1m',
    'BEMF EMF N V={0.02*v(SPEED)}',
    'Btorque 0 SPEED I={0.02*i(Vsense)}','Cj SPEED 0 20u','Rb SPEED 0 10k',
    '.ends GENMOTOR'
  ]]
};
// Every node voltage and every part current, so each part on the schematic can
// show its own waveform. Element and node names follow the deck being probed.
const probeLimit=48;
function probeSet(graph,nodeOf,elemOf){
  const list=[], parts=Object.create(null), nets=Object.create(null);
  const add=(expr,meta)=>{list.push({name:'s'+list.length,expr,...meta});return list.length-1;};
  for(const n of [...new Set(graph.components.flatMap(p=>Object.values(p.pins)))].filter(n=>n!=='0').sort())
    nets[n]=add('v('+nodeOf(n)+')',{kind:'node',net:n,unit:'V'});
  for(const p of graph.components){
    if(p.type==='ground')continue;
    const e=elemOf(p),pins=p.pins,row={type:p.type,pins:{...pins},current:null,currents:[]};
    const current=(expr,label,sign=1)=>{const i=add(expr,{kind:'current',ref:p.ref,label,unit:'A',sign});row.currents.push(i);row.current??=i;};
    if(p.type==='buzzer'){row.across=[pins.P,pins.N];current('@'+e.toLowerCase()+'[i]','Current');}
    else if(['resistor','capacitor','ecap','lamp','ldr','ntc'].includes(p.type)){row.across=[pins.one,pins.two];current('@'+e.toLowerCase()+'[i]','Current');}
    else if(p.type==='bridge'){row.across=[pins.P,pins.N];current('@d'+p.ref.toLowerCase()+'a[id]','Current, AC1 to +');current('@d'+p.ref.toLowerCase()+'b[id]','Current, AC2 to +');current('@d'+p.ref.toLowerCase()+'c[id]','Current, − to AC1');current('@d'+p.ref.toLowerCase()+'d[id]','Current, − to AC2');}
    else if(p.type==='inductor'){row.across=[pins.one,pins.two];current('i('+e+')','Current');}
    else if(p.type==='vreg'||p.type==='lm317'){row.across=[pins.OUT,p.type==='vreg'?pins.GND:'0'];current('i(VR'+p.ref+'O)','Output current');current('i(VR'+p.ref+'I)','Input current');}
    else if(p.type==='ne555'){row.across=[pins.OUT,pins.GND];current('i(VQ'+p.ref+'O)','Output current');current('i(VQ'+p.ref+'V)','Supply current');current('i(VQ'+p.ref+'D)','Discharge current');current('i(VQ'+p.ref+'C)','Control current');}
    else if(p.type==='relay'){row.across=[pins.COIL1,pins.COIL2];current('i(L'+p.ref+'C)','Coil current');current('i(VS'+p.ref+'NO)','Current, common to NO');current('i(VS'+p.ref+'NC)','Current, common to NC');row.state=add('v(XK'+p.ref+'S)',{kind:'state',ref:p.ref,label:'Contact: 1 released (NC), 0 pulled in (NO)',unit:'',sign:1});}
    else if(['vdc','vac','pulse','battery'].includes(p.type)){row.across=[pins.P,pins.N];current('i('+e+')','Current out of +',-1);}
    else if(p.type==='zener'&&p.modelPart){row.across=[pins.A,pins.K];current('i(VZ'+p.ref+')','Forward current');}
    else if(p.type==='lm358'||p.type==='tl072'){row.across=[pins.OUT,'0'];current('i(VA'+p.ref+'O)','Output current');current('i(VA'+p.ref+'V)','Positive supply current');current('i(VA'+p.ref+'E)','Negative supply current');current('i(VA'+p.ref+'P)','+ input current');current('i(VA'+p.ref+'N)','− input current');}
    else if(['diode','schottky','led','zener'].includes(p.type)){row.across=[pins.A,pins.K];current('@'+e.toLowerCase()+'[id]','Forward current');}
    else if(['switch','pbno','pbnc'].includes(p.type)){row.across=[pins.one,pins.two];current('i(VS'+p.ref+')','Current');}
    else if(p.type==='spdt'){row.across=[pins.A,pins.B];current('i(VS'+p.ref+'A)','Current, common to A');current('i(VS'+p.ref+'B)','Current, common to B');}
    else if(p.type==='dpdt'){row.across=[pins.A1,pins.B1];for(const k of ['1','2']){current('i(VS'+p.ref+'A'+k+')','Pole '+k+' current, common to A');current('i(VS'+p.ref+'B'+k+')','Pole '+k+' current, common to B');}}
    else if(p.type==='pot'){row.across=[pins.one,pins.two];current('@r'+p.ref.toLowerCase()+'a[i]','Current, pin 1 to wiper');current('@r'+p.ref.toLowerCase()+'b[i]','Current, wiper to pin 3');}
    else if(p.type==='isrc'){row.across=[pins.P,pins.N];current('i(VI'+p.ref+')','Current out of +');}
    else if(p.type==='njfet'||p.type==='pjfet'){row.across=[pins.D,pins.S];current('@'+e.toLowerCase()+'[id]','Drain current');}
    else if(p.type==='opamp'){row.across=[pins.OUT,'0'];current('i(v.'+e.toLowerCase()+'.vsense)','Output current');}
    else if(p.type==='xfmr'){row.across=[pins.P1,pins.P2];current('i(L'+p.ref+'P)','Primary current');current('i(L'+p.ref+'S)','Secondary current');}
    else if(p.type==='pnp'){row.across=[pins.E,pins.C];current('@'+e.toLowerCase()+'[ic]','Current out of collector',-1);current('@'+e.toLowerCase()+'[ib]','Current out of base',-1);}
    else if(p.type==='npn'){row.across=[pins.C,pins.E];current('@'+e.toLowerCase()+'[ic]','Collector current');current('@'+e.toLowerCase()+'[ib]','Base current');}
    else if(p.type==='nmos'||p.type==='pmos'){row.across=[pins.D,pins.S];current('@'+e.toLowerCase()+'[id]','Drain current');}
    else if(p.type==='motor'){row.across=[pins.P,pins.N];current('i(v.'+e.toLowerCase()+'.vsense)','Armature current');row.speed=add('v('+e.toLowerCase()+'.speed)',{kind:'speed',ref:p.ref,label:'Shaft speed',unit:'rad/s',sign:1});}
    else if(pins.Y){row.across=[pins.Y,pins.GND];current('i(v.'+e.toLowerCase()+'.vsy)','Output current');current('i(v.'+e.toLowerCase()+'.vsp)','Supply current');}
    else row.across=null;
    parts[p.ref]=row;
  }
  return list.length>probeLimit?null:{list,parts,nets};
}
// Control lines that save, resample and write every probe vector.
function probeControl(set,file,primary){
  const lines=['save all',...set.list.filter(v=>v.expr.startsWith('@')).map(v=>'save '+v.expr)];
  const after=[];
  const names=[];
  if(primary){after.push('let observed = '+primary);names.push('observed');}
  for(const v of set.list){after.push('let '+v.name+' = '+v.expr);names.push(v.name);}
  after.push('linearize '+names.join(' '),'wrdata '+file+' '+names.join(' '));
  return {before:lines,after,names};
}
const genericId='checked-graph-transient-v1';
// Resolution check: are the plotted points close enough together to show the
// quickest change the parts can make? Time constants are estimated from the
// resistors beside each capacitor and inductor, so this is a warning, not proof.
// A sine on its own changes slowly, so only step-like circuits are checked.
function coarseStep(parts,pulses,switchTimes,dcOnly,step){
  if(!pulses.length&&!switchTimes.length&&!dcOnly)return null;
  const of=(...t)=>parts.filter(x=>t.includes(x.t));
  const fixed=new Set(['0',...of('vdc','pulse','vac').filter(x=>x.r.pins.N==='0').map(x=>x.r.pins.P)]);
  const free=x=>Object.values(x.r.pins).filter(n=>!fixed.has(n));
  const beside=x=>of('resistor').filter(r=>Object.values(r.r.pins).some(n=>n!=='0'&&Object.values(x.r.pins).includes(n)));
  let worst=null;
  const consider=(limit,time,refs,ringing)=>{if(limit>0&&(!worst||limit<worst.limit))worst={limit,time,refs,ringing};};
  for(const l of of('inductor')){
    // L/R only where no capacitor shares the joint: a capacitor there holds the
    // voltage, so a converter's output resistor does not set the pace.
    const held=new Set(of('capacitor','ecap').flatMap(free));
    const near=of('resistor').filter(r=>Object.values(r.r.pins).some(n=>n!=='0'&&!held.has(n)&&Object.values(l.r.pins).includes(n)));
    if(near.length){const r=near.reduce((a,b)=>b.amount>a.amount?b:a),tau=l.amount/r.amount;consider(tau/5,tau,[l.r.ref,r.r.ref],false);}
    for(const c of of('capacitor','ecap'))if(free(l).some(n=>free(c).includes(n))){const period=2*Math.PI*Math.sqrt(l.amount*c.amount);consider(period/10,period,[l.r.ref,c.r.ref],true);}
  }
  for(const c of of('capacitor','ecap')){
    const near=beside(c);
    if(free(c).length&&near.length){const r=near.reduce((a,b)=>b.amount<a.amount?b:a),tau=c.amount*r.amount;consider(tau/5,tau,[c.r.ref,r.r.ref],false);}
  }
  if(!worst||step<=worst.limit*1.001)return null;
  // A set run length is plotted in 1000 steps: suggest one that resolves the
  // change and still reaches every timed source and switch.
  const latest=Math.max(0,...switchTimes,...pulses.map(({r})=>(r.pulseDelayUs??1000)/1e6));
  const max=worst.limit*1000,mag=10**Math.floor(Math.log10(max));
  const nice=[5,2,1].map(m=>m*mag).find(v=>v<=max*1.001);
  const suggestedStop=nice>latest*1.2&&nice>=20e-6&&nice<=5?nice:null;
  return Object.freeze({step,time:worst.time,refs:worst.refs,ringing:worst.ringing,suggestedStop});
}
// Preserve the existing default of 20 input cycles for the conventional
// explicitly timed bridge. This selects an observation window, not admission.
function conventionalBridge(graph){
  const k=referenceMembers(graph);
  if(!k||k.vac?.length!==1||k.diode?.length!==4||k.resistor?.length!==1||k.capacitor?.length!==1)return false;
  const [v]=k.vac,[r]=k.resistor,[c]=k.capacitor;
  const [a,b]=[v.pins.P,v.pins.N],out=c.pins.one==='0'?c.pins.two:c.pins.one;
  return new Set([a,b,out,'0']).size===4&&terminals(c,out,'0')&&terminals(r,out,'0')&&
    [[a,out],[b,out],['0',a],['0',b]].every(([x,y])=>k.diode.some(d=>d.pins.A===x&&d.pins.K===y));
}
function compileGeneric(graph,reject){
  const rows=graph?.components;
  const stop=graph?.transientStopUs;
  if(graph&&Object.hasOwn(graph,'transientStopUs')&&(!Number.isInteger(stop)||stop<20||stop>5000000))return reject('invalid transient duration');
  if(graph?.schema!==1||!Array.isArray(rows)||rows.length<3||rows.length>24)return reject('the browser supports 3–24 components, including ground');
  const used=new Set(), edges=new Map(), vRoots=new Map(), models=new Map(), parts=[];
  const checkNet=n=>typeof n==='string'&&(n==='0'||keyword.test(n));
  for(const r of rows){
    if(!r||typeof r.ref!=='string'||!partKey.test(r.ref))return reject('a component identifier is unsupported');
    if(!Object.hasOwn(supported,r.type))return reject('no supported simulation model for '+r.ref);
    if(used.has(r.ref.toUpperCase())||typeof r.value!=='string'||r.value.length>64||!r.pins||
       Object.keys(r.pins).length!==supported[r.type].length)return reject('unsupported value or pin definition for '+r.ref);
    const ports=supported[r.type].map(k=>Object.hasOwn(r.pins,k)?r.pins[k]:null);
    const diodeConnected=r.type==='npn'&&r.pins.B===r.pins.C&&r.pins.E!==r.pins.B||
      r.type==='pot'&&r.pins.one!==r.pins.two&&(r.pins.W===r.pins.one||r.pins.W===r.pins.two)||
      r.type==='opamp'&&r.pins.INP!==r.pins.INN&&(r.pins.OUT===r.pins.INN||r.pins.OUT===r.pins.INP)||
      r.type==='xfmr'&&r.pins.P1!==r.pins.P2&&r.pins.S1!==r.pins.S2||
      r.type==='dpdt'&&![r.pins.A1,r.pins.B1].includes(r.pins.COM1)&&![r.pins.A2,r.pins.B2].includes(r.pins.COM2)&&r.pins.COM1!==r.pins.COM2||
      r.type==='relay'&&r.pins.COIL1!==r.pins.COIL2&&new Set([r.pins.COM,r.pins.NO,r.pins.NC]).size===3&&[r.pins.NO,r.pins.NC].every(n=>n!==r.pins.COIL1&&n!==r.pins.COIL2)||
      r.type==='ne555'&&(k=>k.every((a,i)=>k.every((b,j)=>j<=i||r.pins[a]!==r.pins[b]||new Set(['TRIG|THR','RESET|VCC','THR|DIS','TRIG|DIS']).has([a,b].sort((x,y)=>['GND','TRIG','OUT','RESET','CTRL','THR','DIS','VCC'].indexOf(x)-['GND','TRIG','OUT','RESET','CTRL','THR','DIS','VCC'].indexOf(y)).join('|')))))(Object.keys(r.pins))||
      ['lm358','tl072'].includes(r.type)&&r.pins.INP!==r.pins.INN&&(r.pins.OUT===r.pins.INN||r.pins.OUT===r.pins.INP)&&new Set([r.pins.INP,r.pins.INN,r.pins.VCC,r.pins.VEE]).size===4;
    if(!ports.every(checkNet)||(!diodeConnected&&!['resistor','capacitor','ecap'].includes(r.type)&&new Set(ports).size!==ports.length))return reject('unsupported terminal connections on '+r.ref);
    used.add(r.ref.toUpperCase());
    // A battery runs as an ideal DC source and an electrolytic as an ideal capacitor.
    const t=({battery:'vdc',ecap:'capacitor'})[r.type]??r.type;
    if(Object.hasOwn(r,'sineHz')&&(t!=='vac'||!Number.isInteger(r.sineHz)||r.sineHz<10||r.sineHz>10000))return reject('invalid sine frequency for '+r.ref);
    for(const k of ['pulseRiseUs','pulseFallUs'])
      if(Object.hasOwn(r,k)&&(t!=='pulse'||(r.heldStep&&k==='pulseFallUs')||!Number.isInteger(r[k])||r[k]<1||r[k]>100000))return reject('invalid pulse edge time for '+r.ref);
    if(r.pulsePeriodUs!==undefined&&(r.pulseRiseUs!==undefined||r.pulseFallUs!==undefined)&&(r.pulseHighUs??Math.floor(r.pulsePeriodUs/2))+(r.pulseRiseUs??.1)+(r.pulseFallUs??.1)>=r.pulsePeriodUs)return reject('pulse high time plus both edges must fit the period for '+r.ref);
    if(Object.hasOwn(r,'pulseDelayUs')&&(t!=='pulse'||!Number.isInteger(r.pulseDelayUs)||r.pulseDelayUs<0||r.pulseDelayUs>100000||(!r.heldStep&&!Object.hasOwn(r,'pulseHighUs')&&!Object.hasOwn(r,'pulsePeriodUs'))))return reject('invalid pulse delay for '+r.ref);
    if(Object.hasOwn(r,'heldStep')&&(t!=='pulse'||r.heldStep!==true||Object.hasOwn(r,'pulseHighUs')))return reject('invalid held-step settings for '+r.ref);
    if(Object.hasOwn(r,'pulsePeriodUs')&&(r.type!=='pulse'||r.heldStep===true||!Number.isInteger(r.pulsePeriodUs)||r.pulsePeriodUs<101||r.pulsePeriodUs>100000||(r.pulseHighUs??Math.floor(r.pulsePeriodUs/2))>= r.pulsePeriodUs))return reject('invalid pulse period for '+r.ref);
    if(Object.hasOwn(r,'pulseHighUs')&&(t!=='pulse'||!Number.isInteger(r.pulseHighUs)||r.pulseHighUs<100||r.pulseHighUs>50000))return reject('invalid custom pulse high time for '+r.ref);
    if(t==='ground'){if(ports[0]!=='0'||r.value!=='0 V')return reject('every ground symbol must be the 0 V node');vRoots.set('ground',true);continue;}
    for(const net of new Set(ports)){if(!edges.has(net))edges.set(net,[]);edges.get(net).push(r);}
    let amount;
    if(t==='ldr'){
      // Generic GL5528-class LDR: 10 kΩ at 10 lux, gamma 0.7, so R = 10 kΩ · (lux / 10)^-0.7.
      const m=/^LDR at ([0-9]{1,5}(?:\.[0-9]{1,2})?) lux$/.exec(r.value);
      if(!m||+m[1]<0.1||+m[1]>10000)return reject(r.ref+' needs a light level from 0.1 to 10000 lux, written like "LDR at 100 lux"');
      amount=Math.min(1e6,1e4*(+m[1]/10)**-0.7);
    }else if(t==='ntc'){
      // Beta model with B = 3950 K: R = R25 · exp(B · (1/T − 1/298.15 K)), no self-heating.
      const m=/^([0-9]{1,4}(?:\.[0-9]{1,3})?) ([kM]?)Ω NTC at (-?[0-9]{1,3}(?:\.[0-9])?) degC$/.exec(r.value);
      const r25=m?+m[1]*({'':1,k:1e3,M:1e6})[m[2]]:0;
      if(!m||r25<100||r25>1e6||+m[3]<-40||+m[3]>125)return reject(r.ref+' needs 100 Ω to 1 MΩ at 25 °C and a temperature from -40 to 125 °C, written like "10 kΩ NTC at 50 degC"');
      amount=r25*Math.exp(3950*(1/(+m[3]+273.15)-1/298.15));
    }else if(t==='buzzer'){
      // An active buzzer drawn as its rated current at its rated voltage: R = V / I.
      const m=/^([0-9]{1,2}(?:\.[0-9]{1,2})?) V ([0-9]{1,3}(?:\.[0-9])?) mA buzzer$/.exec(r.value);
      if(!m||+m[1]<1.5||+m[1]>24||+m[2]<1||+m[2]>100)return reject(r.ref+' needs a rating from 1.5 to 24 V and 1 to 100 mA, written like "5 V 30 mA buzzer"');
      amount=+m[1]/(+m[2]/1000);
    }else if(t==='vreg'){
      if(!/^78(?:05|09|12|15)$/.test(r.value))return reject(r.ref+' needs a 7805, 7809, 7812 or 7815');
      amount=+r.value.slice(2);
    }else if(t==='lm317'||t==='ne555'||t==='lm358'||t==='tl072'){
      if(r.value!==({lm317:'LM317',ne555:'NE555',lm358:'LM358',tl072:'TL072'})[t])return reject('unsupported value for '+r.ref);
    }else if(t==='relay'){
      const m=/^([0-9]{1,2}(?:\.[0-9]{1,2})?) V relay$/.exec(r.value);
      if(!m||+m[1]<3||+m[1]>48)return reject(r.ref+' needs a coil rating from 3 to 48 V, written like "5 V relay"');
      amount=+m[1];
    }else if(t==='lamp'){
      // A filament lamp at its rated point: R = V² / P, held fixed (hot resistance).
      const m=/^([0-9]{1,3}(?:\.[0-9]{1,3})?) V ([0-9]{1,3}(?:\.[0-9]{1,3})?) W$/.exec(r.value);
      if(!m||+m[1]<1||+m[1]>48||+m[2]<0.05||+m[2]>100)return reject(r.ref+' needs a rating from 1 to 48 V and 0.05 to 100 W');
      amount=+m[1]*+m[1]/+m[2];
    }else if(t==='bridge'){
      if(r.value!=='Bridge rectifier')return reject('unsupported value for '+r.ref);
    }else if(Object.hasOwn(ranges,t)){
      const m=numberUnits.exec(r.value),[units,min,max]=ranges[t];
      if(!m||!units.includes(m[2]))return reject('unsupported value or units for '+r.ref);
      amount=+m[1]*unitScale[m[2]];
      if(amount<min||amount>max)return reject(r.ref+' is outside the supported value range ('+min+'–'+max+' '+({vdc:'V',resistor:'Ω',capacitor:'F',inductor:'H'}[t])+')');
    }else if(t==='pulse'){
      const levels=/^(\d{1,2}(?:\.\d{1,3})?) to (\d{1,2}(?:\.\d{1,3})?) V$/.exec(r.value);
      amount=levels?+levels[2]:null;
      if(amount===null||amount<1||amount>15||+levels[1]>=amount||(r.heldStep&&+levels[1]!==0))return reject('unsupported pulse levels for '+r.ref+' (0 V ≤ low < high ≤ 15 V, high at least 1 V)');
    }else if(t==='vac'){
      // Volt-scale sources are taken as 50 Hz mains, millivolt sources as a 1 kHz test signal.
      const m=/^([0-9]{1,4}(?:\.[0-9]{1,3})?) (V RMS|V peak|mV peak|mV RMS)(?![\s\S])/.exec(r.value);
      const peak=m&&+m[1]*(m[2].endsWith('RMS')?Math.SQRT2:1)*(m[2].startsWith('mV')?0.001:1);
      if(!m||!(peak>0)||peak>34)return reject('unsupported AC source settings for '+r.ref+' (up to 24 V RMS)');
      amount=[peak,r.sineHz??(m[2].startsWith('mV')?1000:50)];
    }else if(switchTypes.has(t)){
      amount=switchSchedule(t,r.value);
      if(!amount)return reject(r.ref+' needs a supported switch setting with change times from 0.001 to 1000 ms, in order');
    }else if(t==='pot'){
      const m=/^([0-9]{1,7}(?:\.[0-9]{1,6})?) (Ω|kΩ|MΩ) at ([0-9]{1,3})%$/.exec(r.value);
      const total=m?+m[1]*unitScale[m[2]]:null;
      if(!m||total<100||total>1e6||+m[3]>100)return reject(r.ref+' needs 100 Ω to 1 MΩ and a wiper setting from 0% to 100%');
      amount={total,top:Math.max(total*+m[3]/100,1e-3),bottom:Math.max(total*(100-+m[3])/100,1e-3)};
    }else if(t==='xfmr'){
      const m=/^([0-9]{1,4}(?:\.[0-9]{1,6})?):([0-9]{1,4}(?:\.[0-9]{1,6})?)$/.exec(r.value);
      const ratio=m&&+m[2]>0?+m[1]/+m[2]:null;
      if(!ratio||ratio<0.01||ratio>100)return reject(r.ref+' needs a turns ratio from 1:100 to 100:1');
      amount=ratio;
    }else if(t==='isrc'){
      const m=/^([0-9]{1,7}(?:\.[0-9]{1,6})?) (µA|mA|A)$/.exec(r.value);
      amount=m?+m[1]*{'µA':1e-6,mA:1e-3,A:1}[m[2]]:null;
      if(amount===null||amount<1e-6||amount>1)return reject(r.ref+' needs a current from 1 µA to 1 A');
    }else if(t==='zener'){
      const m=zenerValue.exec(r.value);
      amount=m?+m[1]:null;
      if(amount===null||amount<1.8||amount>30)return reject(r.ref+' needs a Zener voltage from 1.8 to 30 V');
    }else if(t==='led'&&r.value!=='LED'){
      amount=ledRating(r.value);
      if(!amount)return reject(r.ref+' needs an LED rating from 1.5 to 24 V and 1 to 1000 mA, written like "Red LED 2 V 20 mA"');
    }else if(r.value!==(settings[t]??blocks[t])?.[0])return reject('no supported simulation model for '+r.ref+' at its specified value');
    parts.push({r,t,ports,amount});
  }
  // An unused relay or switch contact, or a 555 control pin, may be left open, as on a real board.
  const openPins={relay:['NO','NC'],spdt:['A','B'],dpdt:['A1','B1','A2','B2'],ne555:['CTRL']};
  const bare=(net,items)=>items.length===1&&net!=='0'&&(([r])=>{const roles=Object.keys(r.pins).filter(k=>r.pins[k]===net);return roles.length===1&&openPins[r.type]?.includes(roles[0]);})(items);
  if(!vRoots.has('ground')||[...edges].some(([net,items])=>items.length<2&&!bare(net,items)))return reject('the run needs one ground and no dangling nets');
  const reached=new Set(['0']), todo=['0'];
  for(const n of todo)for(const r of edges.get(n)??[])for(const k of Object.values(r.pins)){
    if(!reached.has(k)){reached.add(k);todo.push(k);}
  }
  if(reached.size!==edges.size)return reject('some nets have no connection path to ground');
  if(!parts.some(({t})=>['vdc','pulse','vac','isrc'].includes(t)))return reject('the run needs a supported excitation source');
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
  for(const {t,r} of ['and','or','nand','nor','xor','not','schmitt'].flatMap(byType)){
    if(!isRail(r.pins.VCC,r.pins.GND,1.65,5.5)||sourceNets.has(r.pins.Y))return reject(r.ref+' needs a 1.65–5.5 V DC rail and an output not driven by a source');
    for(const key of t==='schmitt'||t==='not'?['A']:['A','B']){
      const stimuli=allSources.filter(x=>x.r.pins.P===r.pins[key]);
      const rail=byType('vdc').find(x=>x.r.pins.P===r.pins.VCC&&x.r.pins.N===r.pins.GND);
      if(stimuli.some(x=>x.t==='vac'||x.r.pins.N!==r.pins.GND||x.amount>rail.amount))return reject('an input source on '+r.ref+' does not match its supply rails');
    }
  }
  const pulses=byType('pulse').sort((a,b)=>(a.r.ref<b.r.ref?-1:1));
  const half=byType('pmos');
  let end=0.01,maxstep=0.00001;
  const custom=pulses.filter(p=>Object.hasOwn(p.r,'pulseHighUs'));
  const widthUs=r=>r.pulseHighUs??Math.floor(r.pulsePeriodUs/2);
  const repeats=pulses.filter(({r})=>Object.hasOwn(r,'pulsePeriodUs'));
  const held=pulses.filter(p=>p.r.heldStep===true);

  let observation,quantity='Node voltage',unit='V';
  const notes=new Set();
  if(half.length){end=0.002;maxstep=0.000001;}
  if(byType('schmitt').length){end=0.08;maxstep=0.00005;}
  if(byType('motor').length){end=0.04;maxstep=0.000025;}
  if(['and','or','nand','nor','xor','not'].some(t=>byType(t).length)&&!byType('schmitt').length&&!byType('motor').length){end=0.008;maxstep=0.000005;}
  for(const {amount:[,freq]} of byType('vac'))if(freq===50){end=Math.max(end,0.1);maxstep=Math.min(maxstep,0.0001);}
  const sine=byType('vac');
  const tuned=sine.some(p=>Object.hasOwn(p.r,'sineHz'));
  let fastestHz=0;
  if(tuned){
    const frequencies=sine.map(p=>p.amount[1]);
    fastestHz=Math.max(...frequencies);
    const sineWindow=(conventionalBridge(graph)?20:10)/Math.min(...frequencies);
    const hasOtherTiming=pulses.length||half.length||['schmitt','motor','and','or','nand','nor','xor','not'].some(t=>byType(t).length);
    end=hasOtherTiming?Math.max(end,sineWindow):sineWindow;
    maxstep=Math.min(hasOtherTiming?maxstep:Infinity,1/(100*fastestHz));
  }

  if(held.length)end=Math.max(end,0.01,...held.map(({r})=>r.pulseDelayUs===undefined?0:r.pulseDelayUs/1e6+0.002));
  const switchTimes=parts.filter(x=>switchTypes.has(x.t)).flatMap(x=>x.amount.edges);
  const switchAt=Math.max(0,...switchTimes);
  if(switchTimes.length)end=Math.max(end,switchAt+0.002);
  if(custom.length){
    end=Math.max(end,Math.max(...custom.map(({r})=>(r.pulseDelayUs??1000)+r.pulseHighUs+2000))/1e6);
    maxstep=Math.min(maxstep,...custom.map(({r})=>r.pulseHighUs/30e6));
  }
  if(repeats.length){
    end=Math.max(end,Math.max(...repeats.map(({r})=>(r.pulseDelayUs??1000)+3*r.pulsePeriodUs))/1e6);
    maxstep=Math.min(maxstep,...repeats.map(({r})=>Math.min(widthUs(r),r.pulsePeriodUs-widthUs(r))/30e6));
  }
  if(stop!==undefined){
    end=stop/1e6;
    if(pulses.some(({r})=>(r.pulseDelayUs??(r.heldStep||r.pulseHighUs!==undefined||r.pulsePeriodUs!==undefined?1000:-1))>=stop))return reject('the transient duration ends before a requested source transition');
    if(switchTimes.some(at=>at*1e6>=stop))return reject('the transient duration ends before a requested switch change');
    maxstep=Math.min(maxstep,end/1000);
    notes.add('Requested transient duration: '+stop/1000+' ms');
  }
  // Keep the written waveform to at most 2000 samples; the solver step stays fine.
  let outstep=end/maxstep>2000?end/2000:maxstep;
  if(repeats.some(({r})=>outstep>Math.min(widthUs(r),r.pulsePeriodUs-widthUs(r))/8e6))return reject('the simulation window is too long to plot the requested pulse timing');
  if(tuned&&outstep*fastestHz>1/20)return reject('the simulation window is too long to plot the fastest sine. Try frequencies closer together or a shorter pulse');
  if(end/maxstep>20000)maxstep=end/20000;
  // DC-only passive or diode circuits: size the window from the parts, so a
  // slow RC is not cut short and a fast RLC is not sampled too coarsely.
  const dcOnly=!pulses.length&&!byType('vac').length&&!half.length&&!byType('schmitt').length&&!byType('motor').length&&!['and','or','nand','nor','xor','not'].some(t=>byType(t).length);
  let tstep=outstep;
  if(dcOnly){
    const values=t=>byType(t).map(x=>x.amount);
    const rs=values('resistor'),cs=values('capacitor'),ls=values('inductor');
    const rHi=rs.length?Math.max(...rs):1e3,rLo=rs.length?Math.min(...rs):1;
    const taus=[...cs.map(c=>c*rHi),...ls.map(l=>l/rLo)];
    for(const l of ls)for(const c of cs)taus.push(2*Math.PI*Math.sqrt(l*c));
    if(taus.length){
      const slow=Math.max(...taus),fast=Math.min(...taus);
      if(stop===undefined){
        end=Math.min(1,Math.max(20e-6,5*slow+switchAt));
        const nice=10**Math.floor(Math.log10(end)),m=end/nice;
        end=(m<=1?1:m<=2?2:m<=5?5:10)*nice;
      }
      tstep=end/1000;
      maxstep=Math.max(end/20000,Math.min(tstep,fast/20));
    }
  }
  // Amplifier circuits with capacitors (oscillators, active filters): a coarse step
  // shifts or damps the oscillation, so the solver step follows the fastest local RC,
  // each capacitor with the smallest resistor on either of its nodes.
  if(['opamp','lm358','tl072'].some(t=>byType(t).length)){
    const rs=byType('resistor'),local=[];
    for(const c of [...byType('capacitor'),...byType('ecap')]){
      const near=rs.filter(x=>x.ports.some(n=>n!=='0'&&c.ports.includes(n))).map(x=>x.amount);
      if(near.length&&c.amount)local.push(c.amount*Math.min(...near));
    }
    if(local.length)maxstep=Math.max(end/20000,Math.min(maxstep,Math.min(...local)/50));
  }
  if(end/maxstep>20000||end/tstep>4800||pulses.length>4)return reject('the requested analysis exceeds the browser run limits');
  // ngspice linearizes on the output grid and omits an off-grid stop point,
  // even when its adaptive solver reached that stop. Fit whole intervals to
  // the requested duration without loosening the worker's endpoint check.
  // Round slightly inward (at most 0.4 ps) so floating point accumulation at
  // the last grid point cannot put it beyond tstop and drop a whole sample.
  const outputIntervals=Math.ceil(end/tstep-1e-9);
  const outputStep=(end/outputIntervals*(1-4e-13)).toExponential(16);
  const coarse=coarseStep(parts,pulses,switchTimes,dcOnly,end/outputIntervals);
  const chosen=['and','or','nand','nor','xor','not','schmitt'].flatMap(byType)[0]??byType('motor')[0]??['opamp','lm358','tl072'].flatMap(byType)[0]??byType('npn')[0]??half[0];
  if(['opamp','lm358','tl072'].includes(chosen?.t)){observation='v('+node(chosen.r.pins.OUT)+')';quantity='Op-amp output';}
  else if(chosen?.t==='motor'){observation='i(v.x'+chosen.r.ref+'.vsense)';quantity='Armature current';unit='A';}
  else if(['and','or','nand','nor','xor','not','schmitt'].includes(chosen?.t)){observation='v('+node(chosen.r.pins.Y)+')';quantity='Logic output';}
  else if(chosen?.t==='npn'){
    const q=chosen.r.pins.C;
    // An output coupling capacitor leads to a load, not into another active part. In a
    // multivibrator the capacitor from the collector feeds the other transistor's base,
    // so the plotted node stays the collector and the title says what it is.
    const active=new Set(['npn','pnp','nmos','pmos','njfet','pjfet','opamp','lm358','tl072','ne555']);
    const intoActive=n=>(edges.get(n)??[]).some(x=>active.has(x.type));
    const coupled=(edges.get(q)??[]).find(p=>p.type==='capacitor'&&Object.values(p.pins).some(n=>n!==q&&!sourceNets.has(n)&&n!=='0'&&!intoActive(n)));
    const n=coupled?Object.values(coupled.pins).find(n=>n!==q):q;
    observation='v('+node(n)+')';quantity=coupled?'Amplifier output':chosen.r.ref+' collector voltage';
  }else if(chosen?.t==='pmos'){
    const d=chosen.r.pins.D;
    const choke=(edges.get(d)??[]).find(p=>p.type==='inductor'&&Object.values(p.pins).some(n=>n!==d&&!sourceNets.has(n)));
    const n=choke?Object.values(choke.pins).find(n=>n!==d):d;
    observation='v('+node(n)+')';quantity=choke?'Converter output':chosen.r.ref+' drain voltage';
  }else{
    const candidates=[...edges.keys()].filter(n=>n!=='0').sort((a,b)=>Number(sourceNets.has(a))-Number(sourceNets.has(b))||(a<b?-1:1));
    if(!candidates.length)return reject('no non-ground node is available to measure');
    observation='v('+node(candidates[0])+')';quantity='Voltage at '+candidates[0];
  }
  const lines=['Checked graph: bounded transient (illustrative models, not hardware validation)'];
  const probes=probeSet(graph,node,r=>(Object.hasOwn(settings,r.type)||r.type==='zener'?{npn:'Q',pnp:'Q',pmos:'M',nmos:'M',njfet:'J',pjfet:'J'}[r.type]??'D':r.type==='pulse'?'V':prefix[r.type]??'X')+r.ref);
  if(!probes)return reject('the circuit has too many parts to probe in the browser');
  for(const {r,t,ports,amount} of parts){
    const p=r.pins;
    const name=r.ref;
    if(Object.hasOwn(settings,t)){
      const fitted=fittedFor(r);
      const [,genericName,genericDefinition]=settings[t];
      const rated=t==='led'&&amount?amount:null;
      const model=fitted?.[1]??rated?.name??genericName;
      models.set(model,fitted?.[2]??(rated?[rated.model]:[genericDefinition]));
      if(t==='npn'||t==='pnp')lines.push('Q'+name+' '+[p.C,p.B,p.E].map(node).concat(model).join(' '));
      else if(t==='njfet'||t==='pjfet')lines.push('J'+name+' '+[p.D,p.G,p.S].map(node).concat(model).join(' '));
      else if(t==='pmos'||t==='nmos')lines.push('M'+name+' '+[p.D,p.G,p.S,p.S].map(node).concat(model,'W=1m L=10u').join(' '));
      else lines.push('D'+name+' '+[p.A,p.K].map(node).concat(model).join(' '));
      notes.add(fitted?describeFit(r):rated?name+': '+rated.colour.toLowerCase()+' LED, '+(rated.builtIn?rated.volts+' V type with a built-in '+rated.builtIn+' Ω resistor':'about '+rated.volts+' V')+' at '+Math.round(rated.amps*1000)+' mA':t==='npn'||t==='pnp'?'generic BJT':t.endsWith('mos')?'generic MOSFET':t.endsWith('jfet')?'generic JFET, 2 V pinch-off, about 5 mA at zero gate voltage':t==='led'?'generic red LED, about 1.9 V at 10 mA':'generic diode');
    }else if(switchTypes.has(t)){
      // Each contact is an ngspice switch behind a 0 V sense source; hidden
      // control sources follow the schedule. 0.01 Ω closed, 1 GΩ open.
      models.set('SWOHM',['.model SWOHM SW(RON=0.01 ROFF=1e9 VT=0.5 VH=0)']);
      const contact=(tag,from,to,control)=>lines.push('VS'+name+tag+' '+node(from)+' XS'+name+tag+' 0','S'+name+tag+' XS'+name+tag+' '+node(to)+' '+control+' 0 SWOHM');
      if(t==='spdt'||t==='dpdt'){
        lines.push('VC'+name+'B '+controlSource('XC'+name+'B',amount),'VC'+name+'A '+controlSource('XC'+name+'A',amount,true));
        const poles=t==='spdt'?[['',p.COM,p.A,p.B]]:[['1',p.COM1,p.A1,p.B1],['2',p.COM2,p.A2,p.B2]];
        for(const [k,com,a,b] of poles){contact('A'+k,com,a,'XC'+name+'A');contact('B'+k,com,b,'XC'+name+'B');}
        notes.add(name+': '+r.value.toLowerCase().replace(/\b(a|b)\b/g,c=>c.toUpperCase())+(amount.edges.length?' (starts at A otherwise)':'')+'; 0.01 Ω closed, 1 GΩ open');
      }else{
        lines.push('VC'+name+' '+controlSource('XC'+name,amount));
        contact('',p.one,p.two,'XC'+name);
        notes.add(name+': '+r.value[0].toLowerCase()+r.value.slice(1)+(t==='pbno'?' (normally open)':t==='pbnc'?' (normally closed)':'')+'; 0.01 Ω closed, 1 GΩ open');
      }
    }else if(t==='pot'){
      lines.push('R'+name+'A '+node(p.one)+' '+node(p.W)+' '+sf(amount.top),'R'+name+'B '+node(p.W)+' '+node(p.two)+' '+sf(amount.bottom));
      notes.add(name+': potentiometer as two resistors split at the wiper');
    }else if(t==='xfmr'){
      // Coupled windings: 1 H primary, secondary scaled by the turns ratio, k = 0.999.
      // A 1 GΩ leak to ground keeps an isolated winding's voltage defined.
      lines.push('L'+name+'P '+node(p.P1)+' '+node(p.P2)+' 1','L'+name+'S '+node(p.S1)+' '+node(p.S2)+' '+sf(1/(amount*amount)),'K'+name+' L'+name+'P L'+name+'S 0.999');
      for(const [k,net] of [['P',p.P2],['S',p.S2]])if(net!=='0')lines.push('R'+name+'G'+k+' '+node(net)+' 0 1e9');
      notes.add(name+': transformer '+r.value+' (1 H primary, coupling 0.999)');
    }else if(t==='isrc'){
      // Current leaves P into the circuit; the 0 V source reads it back.
      lines.push('I'+name+' '+node(p.N)+' XI'+name+' DC '+sf(amount),'VI'+name+' XI'+name+' '+node(p.P)+' 0');
      notes.add('ideal DC current source');
    }else if(t==='zener'&&r.modelPart){
      const [vz,definition]=fittedZeners[r.modelPart];
      if(vz!==amount)return reject(r.ref+' is a '+r.modelPart+', which is a '+vz+' V Zener');
      models.set('ZENER_OJ',zenerBase);models.set(r.modelPart+'_OJ',definition);
      lines.push('VZ'+name+' '+node(p.A)+' XZ'+name+' 0','X'+name+' XZ'+name+' '+node(p.K)+' '+r.modelPart+'_OJ');
      notes.add(describeFit(r));
    }else if(t==='zener'){
      const [model,definition]=zenerModel(amount);
      models.set(model,[definition]);
      lines.push('D'+name+' '+[p.A,p.K].map(node).concat(model).join(' '));
      notes.add('generic Zener, breakdown at its labelled voltage at 5 mA');
    }else if(t==='lm358'||t==='tl072'){
      // One amplifier section; 0 V sources read every pin current.
      const [model,definition]=realOpamps[r.value];
      models.set('OPAMP_OJ',opampBase);models.set(model,definition);
      const x='XA'+name;
      lines.push('VA'+name+'P '+node(p.INP)+' '+x+'P 0','VA'+name+'N '+node(p.INN)+' '+x+'N 0','VA'+name+'V '+node(p.VCC)+' '+x+'V 0',
        'VA'+name+'E '+node(p.VEE)+' '+x+'E 0','VA'+name+'O '+x+'O '+node(p.OUT)+' 0','X'+name+' '+[x+'P',x+'N',x+'V',x+'E',x+'O',model].join(' '));
      notes.add(name+': '+r.value+' openjellybean model, one section (not a manufacturer model; no input common-mode limits)');
    }else if(Object.hasOwn(blocks,t)){
      const [,model,sub]=blocks[t];models.set(model,sub);
      const ordered=t==='motor'||t==='opamp'?ports:['and','or','nand','nor','xor'].includes(t)?[p.A,p.B,p.Y,p.VCC,p.GND]:[p.A,p.Y,p.VCC,p.GND];
      lines.push('X'+name+' '+ordered.map(node).join(' ')+' '+model);
      notes.add(t==='motor'?'generic 12 V motor, no external load':t==='opamp'?'idealised op-amp: gain 100,000, 10 MHz gain-bandwidth, output limited to ±14 V, no supply pins':'functional logic, not manufacturer timing or power');
    }else if(t==='pulse'){
      const low=Number(r.value.split(' ')[0]);
      const index=pulses.findIndex(x=>x.r===r);
      const highSide=half.find(x=>x.r.pins.G===p.P);
      const highUs=r.pulsePeriodUs===undefined?r.pulseHighUs:widthUs(r);
      const edgeUs=(r.pulseRiseUs??.1)+(r.pulseFallUs??.1);
      const customEdges=r.pulseRiseUs!==undefined||r.pulseFallUs!==undefined;
      const rise=r.pulseRiseUs===undefined?'100n':sf(r.pulseRiseUs/1e6),fall=r.pulseFallUs===undefined?'100n':sf(r.pulseFallUs/1e6);
      if(customEdges)notes.add(name+': '+(r.pulseRiseUs??.1)+' µs rise'+(r.heldStep?'':', '+(r.pulseFallUs??.1)+' µs fall'));
      if((highUs!==undefined||r.heldStep)&&p.N!=='0')return reject(name+' needs a ground-referenced timed pulse');
      if(highSide&&low!==0)return reject(name+' needs a 0 V low level for the supported high-side drive');
      if((highUs!==undefined||r.heldStep)&&highSide&&!isRail(highSide.r.pins.S,p.N,amount,amount))return reject(name+' must match the high-side MOSFET supply');
      if(r.heldStep){
        const t=r.pulseDelayUs;
        const edge=r.pulseRiseUs!==undefined?((t??1000)===0?'0 0':'0 0 '+sf((t??1000)/1e6)+' 0')+' '+sf(((t??1000)+r.pulseRiseUs)/1e6):t===undefined?'0 0 1m 0 1.0001m':(t===0?'0 0':('0 0 '+sf(t/1e6)+' 0'))+' '+sf(t/1e6+1e-7);
        lines.push('V'+name+' '+ports.map(node).join(' ')+' PWL('+edge+' '+sf(amount)+')');
        notes.add(name+': single held step at '+(t??1000)/1000+' ms');
      }else if(highUs!==undefined){
        const width=highUs/1e6;
        const period=r.pulsePeriodUs===undefined?end+0.002:r.pulsePeriodUs/1e6;
        lines.push('V'+name+' '+ports.map(node).join(' ')+' PULSE('+sf(low)+' '+sf(amount)+' '+(r.pulseDelayUs===undefined?'1m':sf(r.pulseDelayUs/1e6))+' '+rise+' '+fall+' '+sf(width)+' '+sf(period)+')');
        notes.add(name+': '+highUs/1000+' ms high, '+(r.pulseDelayUs===undefined?'':r.pulseDelayUs/1000+' ms delay, ')+Number((period*1000).toFixed(3))+' ms period');
      }else if(highSide){
        if(p.N!=='0'||!isRail(highSide.r.pins.S,p.N,amount,amount))return reject(name+' must be ground-referenced and match the high-side MOSFET supply');
        if(customEdges&&8+edgeUs>=20)return reject(name+' edge times do not fit the default PWM period; set a longer period');
        lines.push('V'+name+' '+ports.map(node).join(' ')+' PULSE('+sf(amount)+' 0 1u '+rise+' '+fall+' 8u 20u)');
        notes.add('50 kHz PWM, 40% active-low duty');
      }else{
        const gateNodes=new Set(byType('nmos').map(x=>x.r.pins.G));
        const drive=gateNodes.has(p.P)||(edges.get(p.P)??[]).some(x=>x.type==='resistor'&&Object.values(x.pins).some(n=>gateNodes.has(n)));
        const period=drive?0.004:0.002*(2**index);
        const width=period/2-1e-7;
        if(customEdges&&width+edgeUs/1e6>=period)return reject(name+' edge times do not fit the default pulse period; set a longer period');
        lines.push('V'+name+' '+ports.map(node).join(' ')+' PULSE('+sf(low)+' '+sf(amount)+' '+sf(period/2)+' '+rise+' '+fall+' '+sf(width)+' '+sf(period)+')');
        notes.add(drive?'250 Hz gate PWM, 50% duty':name+': '+Number((width*1000).toFixed(4))+' ms high, '+Number((period*1000).toFixed(4))+' ms period');
      }
    }else if(t==='ldr'||t==='ntc'||t==='buzzer'){
      lines.push('R'+name+' '+ports.map(node).join(' ')+' '+sf(amount));
      const ohms=Number(amount.toPrecision(4));
      notes.add(name+': '+(t==='ldr'?'generic LDR (10 kΩ at 10 lux, gamma 0.7), '+ohms+' Ω at this light level, no response time':
        t==='ntc'?'NTC thermistor (B = 3950 K), '+ohms+' Ω at this temperature, no self-heating':'active buzzer as its rated current, '+ohms+' Ω; no sound or oscillation is modelled'));
    }else if(t==='vreg'||t==='lm317'){
      // Behavioural linear regulator. The output follows its set point until the input is
      // within 2 V of it, and the input supplies the output current (plus 5 mA quiescent
      // for the 78xx, or the 50 µA adjust current for the LM317). No current limit, no
      // thermal shutdown and no minimum load.
      const x='XR'+name, gnd=t==='vreg'?node(p.GND):'0';
      const target=t==='vreg'?sf(amount):'v('+node(p.ADJ)+')+1.25';
      lines.push('VR'+name+'I '+node(p.IN)+' '+x+'I 0','F'+name+' '+x+'I '+gnd+' VR'+name+'O 1',
        'B'+name+'O '+x+'O '+gnd+' V=max(0,min('+target+',v('+x+'I'+(t==='vreg'?','+gnd:'')+')-2))','VR'+name+'O '+x+'O '+node(p.OUT)+' 0');
      if(t==='vreg')lines.push('B'+name+'Q '+x+'I '+gnd+' I=5m*min(1,max(0,v('+x+'I,'+gnd+')/3))');
      else lines.push('I'+name+'A '+x+'I '+node(p.ADJ)+' 50u');
      notes.add(name+': '+(t==='vreg'?r.value+', '+amount+' V':'LM317, 1.25 V above ADJ, 50 µA out of ADJ')+', 2 V dropout, no current limit or thermal shutdown');
    }else if(t==='ne555'){
      // Behavioural NE555: three 5 kΩ divider resistors set the 1/3 and 2/3 thresholds,
      // two comparators set and reset a latch (trigger wins over threshold, RESET wins over
      // both), the output swings from GND to VCC - 1.7 V through 10 Ω, and the discharge
      // pin shorts to GND through 10 Ω while the output is low. Supply draws 0.6 mA per volt
      // plus whatever the output sources. 0 V sense sources read the pin currents.
      const x='X5'+name, g=node(p.GND), q=x+'Q';
      models.set('SW555',['.model SW555 SW(RON=1 ROFF=1e15 VT=0.5 VH=0.1)','.model SWD555 SW(RON=10 ROFF=1e9 VT=0.5 VH=0.1)']);
      lines.push('VQ'+name+'V '+node(p.VCC)+' '+x+'V 0','VQ'+name+'C '+node(p.CTRL)+' '+x+'C 0','VQ'+name+'D '+node(p.DIS)+' '+x+'D 0',
        'R'+name+'A '+x+'V '+x+'C 5k','R'+name+'B '+x+'C '+x+'L 5k','R'+name+'C '+x+'L '+g+' 5k',
        'B'+name+'S '+x+'S 0 V=u(v('+x+'L)-v('+node(p.TRIG)+'))*u(v('+node(p.RESET)+','+g+')-0.7)',
        'B'+name+'R '+x+'R 0 V=max(u(v('+node(p.THR)+')-v('+x+'C))*(1-u(v('+x+'L)-v('+node(p.TRIG)+'))),u(0.7-v('+node(p.RESET)+','+g+')))',
        'V'+name+'H '+x+'H 0 1','S'+name+'S '+q+' '+x+'H '+x+'S 0 SW555','S'+name+'R '+q+' 0 '+x+'R 0 SW555',
        'C'+name+'Q '+q+' 0 1n','R'+name+'Q '+q+' 0 1e15',
        'B'+name+'O '+x+'O '+g+' V=max(0,v('+x+'V,'+g+')-1.7)*u(v('+q+')-0.5)','R'+name+'O '+x+'O '+x+'P 10','VQ'+name+'O '+x+'P '+node(p.OUT)+' 0',
        'B'+name+'F '+x+'V '+g+' I=max(0,i(VQ'+name+'O))+6e-4*max(0,v('+x+'V,'+g+'))',
        'B'+name+'N '+x+'N 0 V=1-u(v('+q+')-0.5)','S'+name+'D '+x+'D '+g+' '+x+'N 0 SWD555');
      [...new Set([p.TRIG,p.THR,p.RESET])].filter(n=>n!=='0').forEach((n,k)=>lines.push('R'+name+'L'+k+' '+node(n)+' 0 1e12'));
      notes.add(name+': behavioural NE555, thresholds at 1/3 and 2/3 of VCC, output high at VCC - 1.7 V, no propagation delay');
    }else if(t==='relay'){
      // Generic small signal relay: a 0.36 W coil (R = V²/0.36) with a 2 ms L/R time constant.
      // A latch follows the coil current: it pulls in at 75% of the rated coil voltage and
      // drops out below 10%, with no mechanical delay. Contacts as in the switches: 0.01 Ω / 1 GΩ.
      const rc=amount*amount/0.36, k='XK'+name;
      models.set('SWOHM',['.model SWOHM SW(RON=0.01 ROFF=1e9 VT=0.5 VH=0)']);
      models.set('RLY'+name,['.model RLY'+name+' SW(RON=1 ROFF=1e9 VT='+sf(0.425*amount)+' VH='+sf(0.325*amount)+')']);
      lines.push('R'+name+'C '+node(p.COIL1)+' '+k+'C '+sf(rc),'L'+name+'C '+k+'C '+node(p.COIL2)+' '+sf(rc*0.002),
        'B'+name+'A '+k+'A 0 V=abs(v('+node(p.COIL1)+','+k+'C))','R'+name+'A '+k+'A 0 1e6',
        'V'+name+'P '+k+'P 0 1','R'+name+'P '+k+'P '+k+'S 1k','S'+name+'L '+k+'S 0 '+k+'A 0 RLY'+name,
        'B'+name+'N '+k+'N 0 V=1-v('+k+'S)','R'+name+'N '+k+'N 0 1e6',
        'VS'+name+'NO '+node(p.COM)+' XS'+name+'NO 0','S'+name+'NO XS'+name+'NO '+node(p.NO)+' '+k+'N 0 SWOHM',
        'VS'+name+'NC '+node(p.COM)+' XS'+name+'NC 0','S'+name+'NC XS'+name+'NC '+node(p.NC)+' '+k+'S 0 SWOHM');
      for(const net of [p.NO,p.NC])if(net!=='0')lines.push('R'+name+'G'+(net===p.NO?'O':'C')+' '+node(net)+' 0 1e9');
      notes.add(name+': generic '+r.value+', coil '+Number(rc.toPrecision(3))+' Ω, pulls in at '+Number((0.75*amount).toPrecision(3))+' V and drops out below '+Number((0.1*amount).toPrecision(3))+' V, no mechanical delay');
    }else if(t==='lamp'){
      lines.push('R'+name+' '+ports.map(node).join(' ')+' '+sf(amount));
      notes.add(name+': lamp as its hot resistance, '+Number(amount.toPrecision(4))+' Ω');
    }else if(t==='bridge'){
      // Four generic silicon diodes: AC1 and AC2 feed + through two, and - feeds them through two.
      models.set('DGEN',['.model DGEN D(IS=1e-9 N=1.8 RS=0.1 CJO=20p)']);
      lines.push('D'+name+'A '+node(p.AC1)+' '+node(p.P)+' DGEN','D'+name+'B '+node(p.AC2)+' '+node(p.P)+' DGEN',
        'D'+name+'C '+node(p.N)+' '+node(p.AC1)+' DGEN','D'+name+'D '+node(p.N)+' '+node(p.AC2)+' DGEN');
      notes.add(name+': bridge as four generic silicon diodes');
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
  const control=probeControl(probes,'/waveforms.dat',observation);
  const fast=end<2e-3;
  return {id:genericId,vector,vectors:control.names,probes,end,note,coarse,
    view:{quantity,unit,timeUnit:fast?'µs':'ms',timeScale:fast?1e6:1000,valueScale:1,end},
    deck:lines.concat([...models.values()].flat(),[
      (half.length?'.options method=trap':'.options method=gear'),'.control','set wr_singlescale','set wr_vecnames','option numdgt=16',
      ...control.before,
      'tran '+outputStep+' '+sf(end)+' 0 '+sf(maxstep)+(byType('npn').length&&!half.length&&!pulses.length&&!byType('ne555').length?'':' uic'),
      ...control.after,'.endc','.end',''
    ]).join('\n')};
}
function admit(graph,reject){
  const tagged=Array.isArray(graph?.components)?graph.components.filter(p=>p&&Object.hasOwn(p,'modelPart')):[];
  if(tagged.some(p=>!fittedFor(p)&&!(p.type==='zener'&&Object.hasOwn(fittedZeners,p.modelPart))))return reject('unsupported part-specific simulation model');
  const customized=graph?.components?.some?.(p=>p&&['sineHz','heldStep','pulseHighUs','pulsePeriodUs','pulseRiseUs','pulseFallUs'].some(k=>Object.hasOwn(p,k)));
  const reference=customized||graph?.transientStopUs!==undefined?null:resolve(graph);
  if(reference){
    if(!tagged.length)return reference;
    // For the qualified 50 Hz bridge keep topology, run settings and generic
    // reference decks unchanged. Only replace approved allowlisted diodes.
    const byRef=new Map(tagged.map(p=>[p.ref,fittedFor(p)]));
    const defs=new Map(tagged.map(p=>{const fit=fittedFor(p);return [fit[1],fit[2]];}));
    const lines=reference.deck.split('\n').map(line=>{
      const fitted=byRef.get(line.split(' ')[0]);
      return fitted&&line.endsWith(' DGEN')?line.slice(0,-4)+fitted[1]:line;
    });
    const control=lines.indexOf('.control');
    lines.splice(control,0,...[...defs.values()].flat());
    const note='Assumes a 50 Hz sine. '+tagged.map(describeFit).join('; ')+(tagged.length<4?'; remaining diodes use a generic model.':'.')+' Not a hardware prediction.';
    return {...reference,deck:lines.join('\n'),note,view:{quantity:'Output voltage',unit:'V',timeUnit:'ms',timeScale:1000,valueScale:1,end:reference.end}};
  }
  // Every non-reference design uses the same pin, model, topology and
  // resource checks, regardless of how many diodes or sources it contains.
  return compileGeneric(graph,reject);
}
// The qualified reference decks stay exactly as recorded. Part waveforms come
// from a second run of the same netlist and analysis that writes every probe.
function referenceProbe(graph,deck){
  const set=probeSet(graph,n=>n,p=>p.ref);
  if(!set)return null;
  const control=probeControl(set,'/probe.dat',null);
  const lines=deck.split('\n');
  const at=lines.indexOf('.control'),write=lines.findIndex(l=>l.startsWith('wrdata /waveforms.dat '));
  if(at<0||write<0)return null;
  lines.splice(write,1,...control.after);
  lines.splice(at+1,0,...control.before);
  return {set,names:control.names,deck:lines.join('\n')};
}
// A diode that conducts straight from the + side of a voltage source to its − side,
// with only wires, switches, relay contacts or MOSFET channels in the way, shorts that
// source whenever the path closes. The drawing can match the graph and still be wrong.
const wiringDiodes=new Set(['diode','schottky','led','zener']), wiringSources=new Set(['vdc','battery','pulse','vac']);
function wiringFault(rows){
  if(!Array.isArray(rows))return null;
  const parts=rows.filter(r=>r&&typeof r.ref==='string'&&r.pins&&typeof r.pins==='object');
  const links=[];
  for(const r of parts){
    const p=r.pins;
    if(r.type==='nmos'||r.type==='pmos')links.push([p.D,p.S,r.ref]);
    else if(['switch','pbno','pbnc'].includes(r.type))links.push([p.one,p.two,r.ref]);
    else if(r.type==='spdt')links.push([p.COM,p.A,r.ref],[p.COM,p.B,r.ref]);
    else if(r.type==='dpdt')links.push([p.COM1,p.A1,r.ref],[p.COM1,p.B1,r.ref],[p.COM2,p.A2,r.ref],[p.COM2,p.B2,r.ref]);
    else if(r.type==='relay')links.push([p.COM,p.NO,r.ref],[p.COM,p.NC,r.ref]);
  }
  const reach=start=>{
    const seen=new Map([[start,[]]]),queue=[start];
    while(queue.length){const n=queue.shift();for(const [a,b,ref] of links){const m=a===n?b:b===n?a:null;if(m!=null&&!seen.has(m)){seen.set(m,[...seen.get(n),ref]);queue.push(m);}}}
    return seen;
  };
  for(const s of parts.filter(r=>wiringSources.has(r.type))){
    const plus=reach(s.pins.P),minus=reach(s.pins.N);
    for(const d of parts.filter(r=>wiringDiodes.has(r.type))){
      if(!plus.has(d.pins.A)||!minus.has(d.pins.K))continue;
      const via=[...new Set([...plus.get(d.pins.A),...minus.get(d.pins.K)])];
      const coil=parts.some(r=>(r.type==='inductor'||r.type==='relay')&&Object.values(r.pins).some(n=>n===d.pins.A||n===d.pins.K));
      return d.ref+' would short '+s.ref+' ('+s.value+')'+(via.length?' whenever '+via.join(' and ')+' conduct'+(via.length===1?'s':''):'')+
        ': its anode is on the + side and its cathode reaches the − side'+(via.length?' through '+via.join(' and '):' directly')+', with nothing to limit the current'+
        (coil?'. A flyback diode belongs across the coil, with its cathode on the supply side':'. Add a resistor or load in that path, or turn the diode round');
    }
  }
  return null;
}
globalThis.studioWiringFault=wiringFault;
globalThis.resolveStudioSimulation=(graph,explain=()=>{})=>{
  // A diode with nothing to limit its current is still simulated: the run shows it burning out,
  // as it would on the bench. The page warns about it before Simulate.
  const analysis=admit(graph,reason=>{explain(reason);return null;});
  if(!analysis)return null;
  const deck=()=>analysis.deck??makeDeck(graph);
  const probe=analysis.probes?null:referenceProbe(graph,deck());
  return Object.freeze({id:analysis.id,vector:analysis.vector,vectors:analysis.vectors??[analysis.vector],end:analysis.end,version,engineHash,hash,note:analysis.note,view:analysis.view,
    coarse:analysis.coarse??null,probes:analysis.probes??probe?.set??null,probeVectors:analysis.probes?analysis.vectors.slice(1):probe?.names??null,
    makeDeck:deck,makeProbeDeck:probe?()=>probe.deck:null});
};
globalThis.studioSimulationDisplay=profileId=>profileId===bridgeId?
  {quantity:'Output voltage',unit:'V',timeUnit:'ms',timeScale:1000,valueScale:1,max:16,end:0.1,note:'50 Hz assumed; generic silicon diodes. Not a hardware prediction.'}:
  {quantity:'Inductor current',unit:'mA',timeUnit:'µs',timeScale:1e6,valueScale:1000,max:0.16,end:100e-6,note:''};
globalThis.createSeriesRLProfile=()=>Object.freeze({
  id,version,engineHash,hash,admits:graph=>stable(graph)===signature,makeDeck,input:JSON.stringify(approved,null,2)
});
})();
