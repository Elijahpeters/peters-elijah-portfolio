'use strict';
// Part stress after a run: each rated part's voltage, current and power from the simulated
// waveforms, set against what that kind of part can take. A part pushed well past its rating
// is reported as burnt, one a little past it as running hot. Ratings come from the part's own
// value where it has one (an LED's current, a lamp's or relay's voltage), from its part
// number where Studio knows it, and otherwise from a typical part of that kind, which the
// message says.
{
const E12=[1,1.2,1.5,1.8,2.2,2.7,3.3,3.9,4.7,5.6,6.8,8.2];
const nextE12=ohms=>{if(!(ohms>0))return null;const d=10**Math.floor(Math.log10(ohms));for(const m of [...E12,10])if(m*d>=ohms*0.999)return m*d;return 10*d;};
const ohmText=r=>r>=1e6?+(r/1e6).toPrecision(2)+' MΩ':r>=1e3?+(r/1e3).toPrecision(2)+' kΩ':+r.toPrecision(2)+' Ω';
const num=(x,d=2)=>String(+x.toPrecision(d));
const amps=a=>{const m=Math.abs(a);return m>=1?num(a,3)+' A':m>=1e-3?num(a*1e3,3)+' mA':num(a*1e6,3)+' µA';};
const watts=w=>Math.abs(w)>=1?num(w,3)+' W':num(w*1e3,3)+' mW';
const volts=v=>num(v,3)+' V';
const times=(x,r)=>{const k=x/r;return k>=10?'about '+Math.round(k)+' times':k>=2?'about '+num(k,2)+' times':'more than';};

// Typical parts, by part number and by kind.
const diodes={'1N4148':{a:0.2,peak:2,vr:75,name:'1N4148'},'1N4001':{a:1,peak:30,vr:50,name:'1N4001'},'1N4007':{a:1,peak:30,vr:1000,name:'1N4007'},
  '1N5819':{a:1,peak:25,vr:40,name:'1N5819'},'BAT54':{a:0.2,peak:0.6,vr:30,name:'BAT54'}};
const genericDiode={diode:{a:1,peak:30,vr:400,name:'a typical 1 A silicon diode',typical:true},schottky:{a:1,peak:25,vr:40,name:'a typical 1 A Schottky diode',typical:true}};
const bjts={'2N3904':{ic:0.2,vce:40,p:0.625,name:'2N3904'},'BC547B':{ic:0.1,vce:45,p:0.5,name:'BC547B'},'2N3906':{ic:0.2,vce:40,p:0.625,name:'2N3906'},'BC557B':{ic:0.1,vce:45,p:0.5,name:'BC557B'}};
const genericBjt={ic:0.8,vce:40,p:0.625,name:'a typical small transistor (800 mA, 40 V, 0.625 W)',typical:true};
const genericFet={nmos:{ic:5,vce:60,p:2,name:'a typical power MOSFET without a heatsink (5 A, 60 V, 2 W)',typical:true},
  pmos:{ic:5,vce:60,p:2,name:'a typical power MOSFET without a heatsink (5 A, 60 V, 2 W)',typical:true},
  njfet:{ic:0.05,vce:25,p:0.3,name:'a typical small JFET (50 mA, 25 V)',typical:true},pjfet:{ic:0.05,vce:25,p:0.3,name:'a typical small JFET (50 mA, 25 V)',typical:true}};
const zeners={'1N4733A':1,'1N4742A':1,'BZX79C3V3':0.5};
const resistorPower={resistor:0.25,pot:0.5,ldr:0.1,ntc:0.25};
const supplyMax={ne555:[16,18,'NE555'],lm358:[30,32,'LM358'],tl072:[30,36,'TL072'],and:[5.5,6.5,'SN74LVC1G08'],or:[5.5,6.5,'SN74LVC1G32'],nand:[5.5,6.5,'SN74LVC1G00'],
  nor:[5.5,6.5,'SN74LVC1G02'],xor:[5.5,6.5,'SN74LVC1G86'],not:[5.5,6.5,'SN74LVC1G04'],schmitt:[5.5,6.5,'SN74LVC1G14']};
const contacts={switch:[3,'a typical toggle switch (3 A)'],pbno:[0.5,'a typical push button (0.5 A)'],pbnc:[0.5,'a typical push button (0.5 A)'],
  spdt:[3,'a typical switch (3 A)'],dpdt:[3,'a typical switch (3 A)'],relay:[10,'a typical relay contact (10 A)']};

globalThis.ohmspireBurnCheck=function burnCheck({graph,probe,probes}){
  if(!graph||!probe?.columns||!probes?.parts)return null;
  const n=probe.time.length;if(!n)return null;
  const zero=new Array(n).fill(0);
  const col=i=>{const row=probes.list[i];const c=row&&probe.columns[row.name];return c?(row.sign&&row.sign!==1?c.map(x=>x*row.sign):c):null;};
  const node=net=>net==='0'?zero:Object.hasOwn(probes.nets,net)?col(probes.nets[net]):null;
  const diff=(a,b)=>{const x=node(a),y=node(b);return x&&y?x.map((v,i)=>v-y[i]):null;};
  const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
  const peak=a=>a.reduce((m,x)=>Math.max(m,Math.abs(x)),0);
  const rms=a=>Math.sqrt(a.reduce((s,x)=>s+x*x,0)/a.length);
  const topVolts=Math.max(0,...Object.keys(probes.nets).map(k=>peak(node(k)??[0])));
  const out=[];
  const say=(ref,state,text)=>out.push({ref,state,text});
  // A measure set against a rating: above burnAt it fails, above hotAt it is running past its rating.
  const judge=(ref,value,hotAt,burnAt,burnt,hot)=>{if(value>burnAt)say(ref,'burnt',burnt());else if(value>hotAt)say(ref,'hot',hot());};
  for(const p of graph.components){
    const row=probes.parts[p.ref];if(!row)continue;
    const t=p.type,pins=p.pins,ref=p.ref;
    const across=row.across?diff(row.across[0],row.across[1]):null;
    const cur=k=>row.currents[k]!==undefined?col(row.currents[k]):null;
    if(t==='led'){
      const r=globalThis.ohmspireLedRating?.(p.value)??{amps:0.02,volts:2,builtIn:0};
      const i=cur(0);if(!i)continue;
      const avg=mean(i.map(x=>Math.max(0,x))),top=Math.max(...i),back=-Math.min(...i);
      const rated=r.amps*1000;
      const fix=()=>{const ohms=nextE12((topVolts-r.volts)/r.amps);return ohms&&topVolts>r.volts+0.5&&!r.builtIn?' Put a resistor of about '+ohmText(ohms)+' in series with it.':' Lower the current through it.';};
      if(back>0.001)say(ref,'burnt',ref+' burnt out: it was driven backwards past the 5 V an LED can block, and '+amps(back)+' went through it the wrong way. Turn it round.');
      else if(avg>r.amps*2.5||top>r.amps*5)say(ref,'burnt',ref+' burnt out: '+amps(avg)+' went through it on average'+(top>avg*1.5?', '+amps(top)+' at its peak':'')+'. It is rated '+num(rated,3)+' mA, so it would fail within moments.'+fix());
      else if(avg>r.amps*1.25)say(ref,'hot',ref+' is running past its rating: '+amps(avg)+' on average against '+num(rated,3)+' mA. It will dim and wear out early.'+fix());
    }else if(['diode','schottky','zener'].includes(t)){
      const i=cur(0),v=across;if(!i||!v)continue;
      const fwd=mean(i.map(x=>Math.max(0,x))),top=Math.max(...i),rev=-Math.min(...v);
      if(t==='zener'){
        const pmax=zeners[p.modelPart]??0.5,pw=mean(i.map((x,k)=>Math.abs(x*v[k])));
        judge(ref,pw,pmax,pmax*2,()=>ref+' burnt out: it took '+watts(pw)+' on average, '+times(pw,pmax)+' the '+num(pmax)+' W a Zener like it can handle. Add more series resistance.',
          ()=>ref+' is running hot: '+watts(pw)+' against its '+num(pmax)+' W rating.');
        continue;
      }
      const d=diodes[p.modelPart]??genericDiode[t];
      if(rev>d.vr*1.1)say(ref,'burnt',ref+' broke down: '+volts(rev)+' across it backwards, more than the '+d.vr+' V '+(d.typical?d.name:'a '+d.name)+' can block.');
      else if(fwd>d.a*2||top>d.peak)say(ref,'burnt',ref+' burnt out: '+amps(fwd)+' on average'+(top>fwd*1.5?' and '+amps(top)+' at its peak':'')+', past what '+(d.typical?d.name:'a '+d.name)+' can carry. Something must limit the current through it.');
      else if(fwd>d.a)say(ref,'hot',ref+' is running hot: '+amps(fwd)+' on average, past the '+amps(d.a)+' '+(d.typical?d.name:'a '+d.name)+' is rated for.');
    }else if(t==='bridge'){
      const each=[0,1,2,3].map(cur).filter(Boolean);if(!each.length)continue;
      const fwd=Math.max(...each.map(i=>mean(i.map(x=>Math.max(0,x)))));
      judge(ref,fwd,1,2,()=>ref+' burnt out: '+amps(fwd)+' on average through one of its diodes, past what a typical 2 A bridge can carry.',()=>ref+' is running hot: '+amps(fwd)+' through one of its diodes, past a typical bridge\'s 1 A per diode.');
    }else if(Object.hasOwn(resistorPower,t)){
      const prated=resistorPower[t];
      const pw=t==='pot'?(()=>{const a=diff(pins.one,pins.W),b=diff(pins.W,pins.two),ia=cur(0),ib=cur(1);return a&&b&&ia&&ib?mean(a.map((x,k)=>Math.abs(x*ia[k])+Math.abs(b[k]*ib[k]))):null;})():
        across&&cur(0)?mean(across.map((x,k)=>Math.abs(x*cur(0)[k]))):null;
      if(pw===null)continue;
      const what={resistor:'a standard ¼ W resistor',pot:'a typical ½ W potentiometer',ldr:'a typical 100 mW LDR',ntc:'a typical ¼ W thermistor'}[t];
      judge(ref,pw,prated,prated*2,()=>ref+' burnt: '+watts(pw)+' on average, '+times(pw,prated)+' the '+(prated<1?num(prated*1000)+' mW':prated+' W')+' that '+what+' can take. It would smoke and char.',
        ()=>ref+' is running hot: '+watts(pw)+' on average, more than '+what+' is made for. Use a part with a higher power rating.');
    }else if(t==='capacitor'||t==='ecap'){
      if(!across)continue;
      const vr=t==='ecap'?50:50,top=peak(across),back=-Math.min(...across);
      if(t==='ecap'&&back>1)say(ref,'burnt',ref+' failed: it was charged backwards, '+volts(back)+' against its marked polarity. An electrolytic capacitor bulges or vents like that. Turn it round.');
      else judge(ref,top,vr,vr*1.2,()=>ref+' broke down: '+volts(top)+' across it, past the '+vr+' V a typical capacitor like it is rated for.',()=>ref+' is near its limit: '+volts(top)+' against a typical '+vr+' V rating.');
    }else if(t==='npn'||t==='pnp'||Object.hasOwn(genericFet,t)){
      const spec=(t==='npn'||t==='pnp')?bjts[p.modelPart]??genericBjt:genericFet[t];
      const i=cur(0),v=across;if(!i||!v)continue;
      const ic=mean(i.map(Math.abs)),top=peak(i),vce=peak(v),pw=mean(i.map((x,k)=>Math.abs(x*v[k])));
      const named=spec.typical?spec.name:'a '+spec.name;
      if(vce>spec.vce*1.1)say(ref,'burnt',ref+' broke down: '+volts(vce)+' across it, past the '+spec.vce+' V '+named+' can stand.');
      else if(pw>spec.p*2||ic>spec.ic*2||top>spec.ic*4)say(ref,'burnt',ref+' burnt out: '+(pw>spec.p*2?watts(pw)+' of heat on average, past the '+num(spec.p)+' W':amps(top>spec.ic*4?top:ic)+' through it, past the '+amps(spec.ic))+' that '+named+' can take.');
      else if(pw>spec.p||ic>spec.ic)say(ref,'hot',ref+' is running hot: '+(pw>spec.p?watts(pw)+' of heat on average':amps(ic)+' through it')+', past '+named+'\'s rating. It needs a bigger part or a heatsink.');
    }else if(['lamp','motor','buzzer','relay'].includes(t)){
      const m=/^(\d+(?:\.\d+)?) V/.exec(p.value);if(!m)continue;
      const rated=+m[1],v=t==='relay'?diff(pins.COIL1,pins.COIL2):across;if(!v)continue;
      const vr=rms(v),limits={lamp:[1.1,1.5,'its filament would blow'],motor:[1.3,2,'its winding would overheat and burn'],buzzer:[1.2,1.6,'it would burn out'],relay:[1.2,1.6,'its coil would overheat and burn']}[t];
      const what=t==='relay'?ref+'\'s coil':ref;
      judge(ref,vr/rated,limits[0],limits[1],()=>what+' burnt out: '+volts(vr)+' across it on average, '+times(vr,rated)+' its '+rated+' V rating, so '+limits[2]+'.',
        ()=>what+' is over-driven: '+volts(vr)+' against its '+rated+' V rating. It runs hot and will not last.');
      if(t==='relay'){
        const c=[cur(1),cur(2)].filter(Boolean).map(i=>mean(i.map(Math.abs)));
        const ic=Math.max(0,...c);if(ic>20)say(ref,'burnt',ref+'\'s contacts welded: '+amps(ic)+' through them, past '+contacts.relay[1]+'.');
        else if(ic>10&&!out.some(o=>o.ref===ref))say(ref,'hot',ref+'\'s contacts are carrying '+amps(ic)+', past '+contacts.relay[1]+'.');
      }
    }else if(Object.hasOwn(contacts,t)){
      const each=row.currents.map(k=>col(k)).filter(Boolean);if(!each.length)continue;
      const ic=Math.max(...each.map(i=>mean(i.map(Math.abs)))),[rated,name]=contacts[t];
      judge(ref,ic,rated,rated*2,()=>ref+'\'s contacts burnt: '+amps(ic)+' through them on average, past '+name+'.',()=>ref+' is carrying '+amps(ic)+', past '+name+'.');
    }else if(Object.hasOwn(supplyMax,t)){
      const [hot,max,name]=supplyMax[t];
      const v=t==='lm358'||t==='tl072'?diff(pins.VCC,pins.VEE):diff(pins.VCC,pins.GND);if(!v)continue;
      const top=peak(v);
      judge(ref,top,hot,max,()=>ref+' burnt out: '+volts(top)+' on its supply pins, past the '+max+' V an '+name+' can take.',()=>ref+' is past its recommended supply: '+volts(top)+' against '+hot+' V for an '+name+'.');
      if(t==='ne555'&&!out.some(o=>o.ref===ref)){const i=cur(0);if(i){const io=peak(i);judge(ref,io,0.2,0.4,()=>ref+' burnt out: '+amps(io)+' from its output, past the 200 mA a 555 can drive.',()=>ref+'\'s output is past the 200 mA a 555 can drive ('+amps(io)+').');}}
    }else if(t==='vreg'||t==='lm317'){
      const vin=t==='vreg'?diff(pins.IN,pins.GND):diff(pins.IN,pins.OUT);const io=cur(0),vdrop=diff(pins.IN,pins.OUT);if(!vin)continue;
      const top=peak(vin),max=t==='vreg'?35:40;
      if(top>max)say(ref,'burnt',ref+' burnt out: '+volts(top)+' '+(t==='vreg'?'at its input':'from input to output')+', past the '+max+' V it can take.');
      else if(io&&vdrop){const pw=mean(io.map((x,k)=>Math.abs(x*vdrop[k])));if(pw>2)say(ref,'hot',ref+' is running hot: '+watts(pw)+' of heat, more than it can shed without a heatsink. It would shut itself down until it cools.');}
    }
  }
  const order={burnt:0,hot:1};
  out.sort((a,b)=>order[a.state]-order[b.state]);
  return {parts:out,checked:graph.components.filter(p=>probes.parts[p.ref]).length};
};
}
