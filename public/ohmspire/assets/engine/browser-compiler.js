'use strict';
// Browser-side compiler; deliberately does not import or execute the integrity gate.
(function () {
const {hasOwn} = Object;
const encoder = new TextEncoder();
const identical = (a,b) => a===b || (Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>identical(x,b[i])));
const require = (ok,reason) => { if(!ok) throw new Error(reason); };
const object = o => o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===null;
const sorted = (items,cmp) => [...items].sort(cmp);
const cmp = (a,b) => a<b?-1:a>b?1:0;
const tuple = (a,b) => { for(let i=0;i<a.length&&i<b.length;i++){const c=cmp(a[i],b[i]);if(c)return c;}return cmp(a.length,b.length); };
const fields = (o,keys,maybe=[]) => {
  keys=[...keys];
  require(object(o)&&keys.every(k=>hasOwn(o,k))&&Object.keys(o).every(k=>keys.includes(k)||maybe.includes(k)),
    'Unsupported graph or layout fields');
};
const refName = s => typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,23}(?![\s\S])/.test(s)&&s.toUpperCase()!=='SCHEMATIC_RETURN'&&s.toLowerCase()!=='constructor';
const name = s => typeof s==='string'&&/^[A-Z][A-Z0-9_]{0,23}(?![\s\S])/.test(s)&&s!=='SCHEMATIC_RETURN';
const pair=(a,lo,hi,grid=1)=>require(Array.isArray(a)&&a.length===2&&a.every(x=>Number.isInteger(x)&&lo<=x&&x<=hi&&x%grid===0),'Invalid coordinates or sheet limits');
const dims={resistor:['Ω','ohm'],capacitor:['F','farad'],inductor:['H','henry'],vdc:['V','volt'],isrc:['A','ampere'],battery:['V','volt'],ecap:['F','farad']};
const scale={'':1,k:1e3,m:1e-3,'µ':1e-6,n:1e-9};
// An LED may carry its rating, for example Red LED 2 V 20 mA.
const ratedLed=(v=>{const m=/^(?:(Red|Yellow|Green|Blue|White) )?(?:(\d{1,2}(?:\.\d{1,2})?) V )?LED(?: (\d{1,2}(?:\.\d{1,2})?) V)?(?: (\d{1,4}) mA)?$/.exec(v);if(!m||(m[2]&&m[3]))return false;const V=m[2]??m[3],I=m[4];return(V===undefined||(+V>=1.5&&+V<=24))&&(I===undefined||(+I>=1&&+I<=1000));});
const fixed={diode:'Silicon diode',schottky:'Schottky',npn:'NPN BJT',nmos:'N-channel MOSFET',pmos:'P-channel MOSFET',led:'LED',pnp:'PNP BJT',njfet:'N-channel JFET',pjfet:'P-channel JFET',opamp:'Ideal op-amp',bridge:'Bridge rectifier',lm317:'LM317',ne555:'NE555',lm358:'LM358',tl072:'TL072'};
// Pins that may be left unconnected on a real board: an unused relay or switch contact, a 555 control pin.
const openPins={relay:['NO','NC'],spdt:['A','B'],dpdt:['A1','B1','A2','B2'],ne555:['CTRL']};
const num=String.raw`\p{Nd}{1,9}(?:\.\p{Nd}{1,8})?`;
const stimuli={vac:`${num} m?V (?:peak|RMS)`,pulse:`${num} to ${num} V`,motor:`${num} V motor`,zener:`${num} V Zener`,
  switch:`(?:Closed|Open|(?:Closes|Opens) at ${num} ms|(?:Closed|Open) ${num}-${num} ms)`,
  pbno:`(?:Released|Held|Held ${num}-${num} ms)`,pbnc:`(?:Released|Held|Held ${num}-${num} ms)`,
  spdt:`At (?:A|B|B from ${num} ms|B ${num}-${num} ms)`,dpdt:`At (?:A|B|B from ${num} ms|B ${num}-${num} ms)`,pot:`${num} [kM]?Ω at \\p{Nd}{1,3}%`,xfmr:`${num}:${num}`,lamp:`${num} V ${num} W`,relay:`${num} V relay`,vreg:'78(?:05|09|12|15)',ldr:`LDR at ${num} lux`,ntc:`${num} [kM]?Ω NTC at -?${num} degC`,buzzer:`${num} V ${num} mA buzzer`};
const aliases={IN:'VIN',OUT:'VOUT'};
const special={diode:'unmodelled_rectifier',schottky:'unmodelled_schottky',vac:'bench_sinusoidal_stimulus',pulse:'bench_pulse_stimulus'};
class FloatToken {constructor(value){this.value=value;}}
// Parse before normalization, so duplicate escaped keys and float/int token
// distinctions cannot be erased by the native JSON parser.
function decode(raw) {
  require(typeof raw==='string'&&encoder.encode(raw).length>0&&encoder.encode(raw).length<=32768,'Schematic request exceeds 32 KiB');
  let i=0;
  const skip=()=>{while(i<raw.length&&' \n\t\r'.includes(raw[i]))i++;};
  const pos=()=>{
    const before=raw.slice(0,i), lines=before.split('\n');
    return `line ${lines.length} column ${[...lines.at(-1)].length+1} (char ${[...before].length})`;
  };
  const fail=reason=>{throw Error(`${reason}: ${pos()}`);};
  const string=()=>{
    const start=i++;
    for(;i<raw.length;i++){
      if(raw[i]==='"')return JSON.parse(raw.slice(start,++i));
      if(raw[i]==='\\'){
        const p=i; const ch=raw[++i];
        if(ch===undefined){i=start;fail('Unterminated string starting at');}
        if(ch==='u'&&!/^[0-9a-fA-F]{4}$/.test(raw.slice(i+1,i+5)))fail('Invalid \\uXXXX escape');
        if(!'"\\/bfnrtu'.includes(ch)){i=p;fail('Invalid \\escape');}
      }else if(raw.charCodeAt(i)<32)fail('Invalid control character at');
    }
    i=start;fail('Unterminated string starting at');
  };
  // A stack of explicit containers keeps valid diagnostic work independent
  // of browser call-stack size. The 32 KiB byte cap bounds the whole parse.
  // Python's recursion ceiling varies with OS/build/call depth near its limit.
  const frames=[];
  let v;
  const append=x=>{
    const outer=frames.at(-1);
    if(!outer){v=x;return;}
    if(outer.list)outer.items.push(x);
    else outer.items.push([outer.key,x]);
    outer.state='after';
  };
  const finish=()=>{
    const frame=frames.pop();
    if(frame.list)return append(frame.items);
    const out=Object.create(null);
    for(const [k,x] of frame.items){require(!hasOwn(out,k),'Duplicate JSON field');out[k]=x;}
    append(out);
  };
  function consume(){
    skip();
    if(raw[i]==='"')return append(string());
    if(raw[i]==='['||raw[i]==='{'){
      const list=raw[i++]==='[';
      if(frames.length>=9990)
        throw Error('maximum recursion depth exceeded while decoding a JSON '+(list?'array':'object')+' from a unicode string');
      frames.push({list,state:'first',items:[]});
      return;
    }
    const a=raw.slice(i);
    if(/^(NaN|Infinity|-Infinity)/.test(a))throw Error('Non-finite JSON number');
    for(const [word,result] of [['true',true],['false',false],['null',null]])
      if(a.startsWith(word)){i+=word.length;return append(result);}
    const m=a.match(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/);
    if(!m)fail('Expecting value');
    i+=m[0].length;
    const decimal=/[.eE]/.test(m[0]),digits=m[0].length-Number(m[0].startsWith('-'));
    if(!decimal&&digits>4300)throw Error(`Exceeds the limit (4300 digits) for integer string conversion: value has ${digits} digits; use sys.set_int_max_str_digits() to increase the limit`);
    const n=Number(m[0]);
    append(decimal?new FloatToken(n):n);
  }
  consume();
  while(frames.length){
    skip();
    const frame=frames.at(-1),close=frame.list?']':'}';
    if(frame.state==='after'){
      if(raw[i]===close){i++;finish();continue;}
      if(raw[i]!==',')fail("Expecting ',' delimiter");
      i++;frame.state='item';continue;
    }
    if(frame.state==='first'&&raw[i]===close){i++;finish();continue;}
    if(!frame.list){
      if(raw[i]!=='"')fail('Expecting property name enclosed in double quotes');
      frame.key=string();
      skip();if(raw[i]!==':')fail("Expecting ':' delimiter");
      i++;
    }
    consume();
  }
  skip();if(i!==raw.length)fail('Extra data');
  require(object(v)&&Object.keys(v).length===2&&hasOwn(v,'graph')&&hasOwn(v,'layout'),'Expected only a graph and layout');
  return v;
}
function validateElectricalGraph(graph,bank,draft=false){
  fields(graph,['schema','title','mode','components'],['id','transientStopUs']);
  require(graph.schema===1&&graph.mode==='schematic-only','Only schematic-only graphs are admitted');
  require(typeof graph.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ()/.,+'_-]{0,79}(?![\s\S])/.test(graph.title)&&graph.title===graph.title.trim(),'Invalid circuit title');
  require(!hasOwn(graph,'id')||typeof graph.id==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,23}(?![\s\S])/.test(graph.id),'Invalid optional design ID');
  require(!Object.hasOwn(graph,'transientStopUs')||Number.isInteger(graph.transientStopUs)&&graph.transientStopUs>=20&&graph.transientStopUs<=5000000,'Invalid transient duration');
  const parts=graph.components, refs=new Set(), foldedRefs=new Set(), counts=new Map();
  require(Array.isArray(parts)&&parts.length>=(draft?0:2)&&parts.length<=24,'Component budget exceeded');
  for(const item of parts){
    fields(item,['ref','type','value','pins'],['pulseHighUs','heldStep','sineHz','pulsePeriodUs','pulseDelayUs','pulseRiseUs','pulseFallUs','modelPart']);
    require(!Object.hasOwn(item,'modelPart')||({'1N4148':'diode','1N5819':'schottky','BAT54':'schottky','2N3904':'npn','BC547B':'npn','2N3906':'pnp','BC557B':'pnp','2N5457':'njfet','J113':'njfet','1N4733A':'zener','1N4742A':'zener','BZX79C3V3':'zener','BZX79C4V7':'zener','BZX79C5V1':'zener','BZX79C5V6':'zener','BZX79C6V2':'zener','BZX79C9V1':'zener','BZX79C12':'zener','BZX79C15':'zener'}[item.modelPart]===item.type),'Unsupported part-specific simulation model');
    for(const k of ['pulseRiseUs','pulseFallUs'])require(!Object.hasOwn(item,k)||(item.type==='pulse'&&(!item.heldStep||k!=='pulseFallUs')&&Number.isInteger(item[k])&&item[k]>=1&&item[k]<=100000),'Invalid pulse edge time');
    require(!(item.pulsePeriodUs!==undefined&&(item.pulseRiseUs!==undefined||item.pulseFallUs!==undefined)&&( item.pulseHighUs??Math.floor(item.pulsePeriodUs/2))+(item.pulseRiseUs??.1)+(item.pulseFallUs??.1)>=item.pulsePeriodUs),'Pulse high time plus both edges must fit the period');
    require(!Object.hasOwn(item,'pulseDelayUs')||!(item.type!=='pulse'||!Number.isInteger(item.pulseDelayUs)||item.pulseDelayUs<0||item.pulseDelayUs>100000||(!item.heldStep&&!Object.hasOwn(item,'pulseHighUs')&&!Object.hasOwn(item,'pulsePeriodUs'))),'Invalid pulse delay');
    require(!hasOwn(item,'sineHz')||item.type==='vac'&&Number.isInteger(item.sineHz)&&item.sineHz>=10&&item.sineHz<=10000,'Invalid sine frequency');
    require(!hasOwn(item,'heldStep')||item.type==='pulse'&&item.heldStep===true&&!hasOwn(item,'pulseHighUs'),'Invalid held-step settings');
    require(!(hasOwn(item,'pulsePeriodUs')&&(item.type!=='pulse'||item.heldStep===true||!Number.isInteger(item.pulsePeriodUs)||item.pulsePeriodUs<101||item.pulsePeriodUs>100000||(item.pulseHighUs??Math.floor(item.pulsePeriodUs/2))>= item.pulsePeriodUs)),'Invalid pulse period');
    require(!hasOwn(item,'pulseHighUs')||item.type==='pulse'&&Number.isInteger(item.pulseHighUs)&&item.pulseHighUs>=100&&item.pulseHighUs<=50000,'Invalid custom pulse high time');
    const {ref,type,value,pins}=item;
    require(refName(ref)&&!foldedRefs.has(ref.toUpperCase()),'Invalid or repeated designator');refs.add(ref);foldedRefs.add(ref.toUpperCase());
    require(typeof type==='string'&&hasOwn(bank,type),'Unsupported component type');
    require(typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9 µΩ().+/_%:-]{0,23}(?![\s\S])/.test(value)&&value===value.trim(),'Invalid component value text');
    require(!hasOwn(fixed,type)||fixed[type]===value||type==='led'&&ratedLed(value),'Unverified part or mismatched symbol descriptor');
    require(!hasOwn(stimuli,type)||new RegExp('^'+stimuli[type]+'(?![\\s\\S])','u').test(value),'Unsupported stimulus or motor label');
    fields(pins,Object.keys(bank[type].pins));
    const nets=Object.values(pins);
    require(nets.every(n=>n==='0'||name(n)),'Invalid or reserved net name');
    const diodeConnected=type==='npn'&&pins.B===pins.C&&pins.E!==pins.B||
      type==='pot'&&pins.one!==pins.two&&(pins.W===pins.one||pins.W===pins.two)||
      type==='opamp'&&pins.INP!==pins.INN&&(pins.OUT===pins.INN||pins.OUT===pins.INP)||
      type==='xfmr'&&pins.P1!==pins.P2&&pins.S1!==pins.S2||
      type==='dpdt'&&![pins.A1,pins.B1].includes(pins.COM1)&&![pins.A2,pins.B2].includes(pins.COM2)&&pins.COM1!==pins.COM2||
      type==='relay'&&pins.COIL1!==pins.COIL2&&new Set([pins.COM,pins.NO,pins.NC]).size===3&&[pins.NO,pins.NC].every(n=>n!==pins.COIL1&&n!==pins.COIL2)||
      type==='ne555'&&(k=>k.every((a,i)=>k.every((b,j)=>j<=i||pins[a]!==pins[b]||new Set(['TRIG|THR','RESET|VCC','THR|DIS','TRIG|DIS']).has([a,b].sort((x,y)=>['GND','TRIG','OUT','RESET','CTRL','THR','DIS','VCC'].indexOf(x)-['GND','TRIG','OUT','RESET','CTRL','THR','DIS','VCC'].indexOf(y)).join('|')))))(Object.keys(pins))||
      ['lm358','tl072'].includes(type)&&pins.INP!==pins.INN&&(pins.OUT===pins.INN||pins.OUT===pins.INP)&&new Set([pins.INP,pins.INN,pins.VCC,pins.VEE]).size===4;
    // A resistor or capacitor with both ends on one node is shorted out, as on a real board: allowed.
    if(!diodeConnected&&!['resistor','capacitor','ecap'].includes(type)&&new Set(nets).size!==nets.length){
      // A relay's common may share the coil supply, so name the contact pins that really clash.
      const contacts=type==='relay'?[pins.COM,pins.NO,pins.NC]:[];
      const shared=contacts.find((net,index)=>contacts.indexOf(net)!==index)??(type==='relay'?[pins.NO,pins.NC].find(n=>n===pins.COIL1||n===pins.COIL2):undefined)??nets.find((net,index)=>nets.indexOf(net)!==index);
      const roles=Object.keys(pins).filter(role=>pins[role]===shared);
      const joined=roles.length===2?roles.join(' and '):roles.join(', ');
      throw new Error(ref+(nets.length===2?' has both pins':' has pins')+' ('+joined+') on '+shared+'. Connect them to different nodes.');
    }
    require(type!=='ground'||pins.REF==='0'&&value==='0 V','Reference symbol must use 0 V');
    require(!['and','or','nand','nor','xor','not','schmitt'].includes(type)||pins.GND==='0','Logic ground must be circuit reference');
    for(const n of new Set(nets))counts.set(n,(counts.get(n)||0)+1);
  }
  // A draft is a circuit still being drawn by hand: loose pins, no ground yet or parts
  // not yet joined are allowed so it can be shown and edited. It is never simulated.
  // Any number of ground symbols may be drawn; they are all the one 0 V node.
  const groundCount=parts.filter(p=>p.type==='ground').length;
  require(draft||groundCount>=1&&(counts.get('0')||0)>groundCount,'Missing circuit ground connection');
  for(const [net,count] of counts)if(!draft&&net!=='0'&&count<2){
    const part=parts.find(p=>Object.values(p.pins).includes(net));
    const roles=Object.keys(part.pins).filter(role=>part.pins[role]===net);
    // A relay or switch contact, or a 555 control pin, may be left unused, as on a real board.
    if(roles.length===1&&openPins[part.type]?.includes(roles[0]))continue;
    throw new Error('Dangling node '+net+' (only '+part.ref+'.'+roles.join('/')+')');
  }
  const reachable=new Set(['0']);
  for(const _ of parts)for(const p of parts){
    const n=Object.values(p.pins);if(n.some(k=>reachable.has(k)))n.forEach(k=>reachable.add(k));
  }
  require(draft||reachable.size===counts.size,'Disconnected circuit island');
  const nets=new Map();
  const components=parts.map(({ref,type,value:display,pins})=>{
    const canonicalPins=Object.entries(bank[type].pins).map(([role,[,,pin_id]])=>{
      const name=pins[role]==='0'?'SCHEMATIC_RETURN':pins[role];
      if(!nets.has(name))nets.set(name,[]);
      nets.get(name).push({component_ref:ref,pin_id});
      return {pin_id,name:role,role:null,no_connect:false};
    });
    let value=null,part_number=null;
    if(hasOwn(dims,type)){
      const [suffix,unit]=dims[type], m=display.match(new RegExp(`^(\\d+(?:\\.\\d+)?) ([kmµn]?)${suffix}(?![\\s\\S])`));
      require(m,'Expected explicit bounded SI display value');
      value={magnitude:Number(m[1])*scale[m[2]],unit};
      require(value.magnitude>0||type==='vdc','1 validation error for CircuitComponent');
    }
    if(['and','or','nand','nor','xor','not','schmitt'].includes(type)){
      require(display==={and:'SN74LVC1G08',or:'SN74LVC1G32',nand:'SN74LVC1G00',nor:'SN74LVC1G02',xor:'SN74LVC1G86',not:'SN74LVC1G04',schmitt:'SN74LVC1G14'}[type],'Unqualified symbol to part mapping');
      part_number=display;
    }
    if(type==='schmitt'||type==='not')canonicalPins.push({pin_id:'1',name:'NC',role:null,no_connect:true});
    return {reference:ref,kind:hasOwn(special,type)?special[type]:type,value,model_parameters:null,part_number,pins:canonicalPins};
  });
  for(const p of components)if(p.value){
    const m=p.value.magnitude;
    require(Number.isFinite(m)&&(m===0&&p.kind==='vdc'||m>=1e-12&&m<=1e9),'Value outside the bounded schematic range');
  }
  return {parts,refs,counts,circuit:{name:graph.title,ground_net:'SCHEMATIC_RETURN',components,nets:[...nets].map(([name,connections])=>({name,connections}))}};
}
function validateLayout(layout,{parts,refs,counts}){
  fields(layout,['sheet','placements','label_at'],['net_labels','wire_hints','ground_of']);
  pair(layout.sheet,600,4800,50);
  fields(layout.placements,refs);
  fields(layout.label_at,parts.filter(p=>p.type!=='ground').map(p=>p.ref));
  for(const a of Object.values(layout.placements)){
    require(Array.isArray(a)&&(a.length===3||a.length===4),'Invalid placement');
    pair(a.slice(0,2),0,4800,50);
    require([0,90,180,270].includes(a[2])&&(a.length===3||typeof a[3]==='boolean'),'Invalid symbol orientation');
  }
  for(const a of Object.values(layout.label_at))pair(a,0,4800);
  // Bends the user chose for a wire: the route for that node goes through these points in order.
  if(hasOwn(layout,'wire_hints')){
    require(object(layout.wire_hints)&&Object.keys(layout.wire_hints).length<=24&&Object.keys(layout.wire_hints).every(k=>counts.has(k)),'Invalid wire bends');
    for(const points of Object.values(layout.wire_hints)){
      require(Array.isArray(points)&&points.length>=1&&points.length<=8,'Invalid wire bends');
      for(const p of points)pair(p,50,4750,50);
    }
  }
  if(hasOwn(layout,'ground_of')){
    const grounds=new Set(parts.filter(p=>p.type==='ground').map(p=>p.ref));
    require(object(layout.ground_of)&&Object.entries(layout.ground_of).every(([r,g])=>refs.has(r)&&!grounds.has(r)&&grounds.has(g)),'Invalid ground choice');
  }
  if(hasOwn(layout,'net_labels')){
    require(object(layout.net_labels)&&Object.keys(layout.net_labels).length<=Math.min(24,counts.size)&&
      Object.keys(layout.net_labels).every(k=>k!=='0'&&counts.has(k)),'Invalid or excessive port labels');
    for(const [n,l] of Object.entries(layout.net_labels)){
      fields(l,['at','offset'],['display']);pair(l.at,0,4800,50);
      if(Array.isArray(l.offset))l.offset=l.offset.map(x=>x instanceof FloatToken?x.value:x);
      require((identical(l.offset,[12,-12])||identical(l.offset,[12,52]))&&
        (!hasOwn(l,'display')||l.display===n||(hasOwn(aliases,n)&&l.display===aliases[n])),'Invalid port label placement or alias');
    }
  }
}
const plus=(p,q)=>[p[0]+q[0],p[1]+q[1]];
const key=(p)=>p.join(',');
const pt=(k)=>k.split(',').map(Number);
const man=(p,q)=>Math.abs(p[0]-q[0])+Math.abs(p[1]-q[1]);
const steps=[[50,0],[0,50],[-50,0],[0,-50]];
const box=ps=>[Math.min(...ps.map(p=>p[0])),Math.min(...ps.map(p=>p[1])),Math.max(...ps.map(p=>p[0])),Math.max(...ps.map(p=>p[1]))];
const corners=([x,y,r,b])=>[[x,y],[x,b],[r,y],[r,b]];
const meet=(a,b)=>a[0]<=b[2]&&b[0]<=a[2]&&a[1]<=b[3]&&b[1]<=a[3];
const mult=([a,b,c,d],[x,y])=>[a*x+c*y,b*x+d*y];
function* cover([x,y,r,b],pad){
  for(let i=Math.ceil((x-pad)/50)*50;i<=r+pad;i+=50)
    for(let j=Math.ceil((y-pad)/50)*50;j<=b+pad;j+=50)yield [i,j];
}
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#x27;'})[c]);
const render=(tag,attr,body)=>`<${tag}${Object.entries(attr).map(([k,v])=>` ${k}="${escape(v)}"`).join('')}${body===undefined?'/>':`>${body}</${tag}>`}`;
const line=(p,q,attrs)=>render('line',{x1:p[0],y1:p[1],x2:q[0],y2:q[1],...attrs});
const repr=(p)=>`(${p[0]}, ${p[1]})`;
const pyAtom=x=>x===undefined?'None':Array.isArray(x)?'('+x.map(v=>typeof v==='string'?"'"+v+"'":Array.isArray(v)?repr(v):v).join(', ')+')':typeof x==='string'?"'"+x+"'":String(x);
class Heap{
  constructor(){this.items=[];}
  push(row){
    const h=this.items;let i=h.length;h.push(row);
    while(i){const p=(i-1)>>1;if(tuple(h[p],row)<=0)break;h[i]=h[p];i=p;}
    h[i]=row;
  }
  pop(){
    const h=this.items,min=h[0],v=h.pop();
    if(h.length){let i=0;while(i*2+1<h.length){let k=i*2+1;if(k+1<h.length&&tuple(h[k+1],h[k])<0)k++;if(tuple(v,h[k])<=0)break;h[i]=h[k];i=k;}h[i]=v;}
    return min;
  }
}
function route(begin,goals,blocked,limits,forbid,crossings,guard){
  const h=new Heap(), id=(p,head)=>key(p)+','+head;
  const beginId=id(begin,-1);
  h.push([0,...begin,-1]);
  const prev=new Map([[beginId,null]]), dist=new Map([[beginId,0]]);
  while(h.items.length){
    guard();
    const [cost,x,y,head]=h.pop(),p=[x,y], state=id(p,head);
    if(cost!==dist.get(state))continue;
    if(goals.has(key(p))){
      const path=[];
      for(let s=state;s!==null;s=prev.get(s))path.push(pt(s).slice(0,2));
      return path.reverse();
    }
    for(let i=0;i<4;i++){
      const d=steps[i];let q=plus(p,d),k=key(q);
      const jump=crossings.has(k)&&crossings.get(k)!==i%2;
      if(jump){q=plus(q,d);k=key(q);}
      if(blocked.has(k)||forbid.has(k)||q[0]<50||q[1]<50||q[0]>limits[0]-50||q[1]>limits[1]-50)continue;
      const next=id(q,i),n=cost+10+(head!==-1&&head!==i?6:0)+(jump?30:0);
      if(n<(dist.get(next)??1e9)){dist.set(next,n);prev.set(next,state);h.push([n,...q,i]);}
    }
  }
  return null;
}
// Switch-type parts are drawn in the position they start the run in.
function symbolState(type,value){
  if(type==='switch'&&/^(?:Closed|Opens at |Open \d)/.test(value))return 'closed';
  if((type==='pbno'||type==='pbnc')&&value==='Held')return 'held';
  if((type==='spdt'||type==='dpdt')&&value==='At B')return 'B';
  return null;
}
// With more than one ground symbol, each part's 0 V pins are wired to the ground symbol
// placed nearest to it, so each ground symbol is drawn as its own small island.
function groundGroups(graph,layout){
  const grounds=graph.components.filter(p=>p.type==='ground'), out=new Map(), chosen=layout.ground_of??{};
  if(grounds.length<2)return out;
  for(const p of graph.components){
    if(p.type==='ground'){out.set(p.ref,p.ref);continue;}
    if(!Object.values(p.pins).includes('0'))continue;
    // The ground symbol the user wired this part to, when known; otherwise the nearest one.
    if(grounds.some(g=>g.ref===chosen[p.ref])){out.set(p.ref,chosen[p.ref]);continue;}
    const [x,y]=layout.placements[p.ref];let best=null;
    for(const g of grounds){const [u,v]=layout.placements[g.ref],d=Math.abs(u-x)+Math.abs(v-y);if(!best||d<best.d)best={d,ref:g.ref};}
    out.set(p.ref,best.ref);
  }
  return out;
}
globalThis.ohmspireGroundGroups=groundGroups;
function draw(graph,layout,bank,guard,draft=false){
  const dim=layout.sheet,inst=new Map(), anchors=new Map(), occupied=new Map(), groups=new Map();
  const grounded=groundGroups(graph,layout), route_id=(ref,net)=>net==='0'&&grounded.has(ref)?'0@'+grounded.get(ref):net;
  for(const item of graph.components){
    const {ref,type}=item,sy=bank[type], [x,y,angle,flip]=layout.placements[ref];
    const m=[[1,0,0,1],[0,1,-1,0],[-1,0,0,-1],[0,-1,1,0]][angle/90].map((n,k)=>flip&&k>=2?-n:n);
    const at=p=>plus([x,y],mult(m,p)),body=box(corners(sy.body).map(at));
    require([...inst.values()].every(old=>!meet(body,old.body)),'Component-body collision');
    inst.set(ref,{body,m,x,y,sy,item,at});
    for(const p of cover(body,12)){
      const pk=key(p);require((occupied.get(pk)??ref)===ref,'Body intersects another symbol or pin lead');
      occupied.set(pk,ref);
    }
    for(const [role,[local,normal]] of Object.entries(sy.pins)){
      const net=item.pins[role],rid=route_id(ref,net),p=at(local),q=plus(p,mult(m,normal)),pk=key(p);
      require(!anchors.has(pk)&&p.every(v=>v%50===0),'Overlapping or off-grid pin');
      require(q[0]>=50&&q[0]<=dim[0]-50&&q[1]>=50&&q[1]<=dim[1]-50,'Pin outside sheet');
      anchors.set(pk,{ref,role,net,rid,p,q});
      if(!groups.has(rid))groups.set(rid,[]);
      groups.get(rid).push([p,q]);
      for(const v of cover(box([p,at(sy.leads[role])]),10)){
        const k=key(v);if(k===pk)continue;
        require(!occupied.has(k)||occupied.get(k)===ref,'Pin lead crosses another component');
        occupied.set(k,ref);
      }
    }
  }
  for(const {p,q,ref} of anchors.values()){
    const k=key(q),m=occupied.get(k),a=anchors.get(k);
    require((occupied.get(key(p))??ref)===ref&&!m&&!a,
      `Pin obstructed: ${ref} p=${repr(p)} q=${repr(q)} occupancy.get(q)=${pyAtom(m)} anchors.get(q)=${pyAtom(a&&[a.ref,a.role,a.net,a.q])}`);
  }
  const wires=new Map(),reserved=new Map(),used=new Map(), jumped=new Set();
  const put=(p,q,net,rid=net)=>{
    if(tuple(p,q)>0)[p,q]=[q,p];wires.set(key(p)+';'+key(q),[p,q,net,rid]);
  };
  // An unused contact or control pin is left bare, with no wire, as on a real board.
  const pinCount=new Map();for(const a of anchors.values())pinCount.set(a.net,(pinCount.get(a.net)??0)+1);
  const bare=a=>!draft&&a.net!=='0'&&pinCount.get(a.net)===1&&openPins[graph.components.find(c=>c.ref===a.ref)?.type]?.includes(a.role);
  for(const a of anchors.values()){
    const {p,q,net,rid}=a;
    require(!reserved.has(key(q)),'Pin escapes collide');reserved.set(key(q),rid);
    if(bare(a)){groups.delete(rid);continue;}
    put(p,q,net,rid);used.set(key(p),rid);
  }
  for(const [k,v] of reserved)used.set(k,v);
  const isReturn=id=>id==='0'||id.startsWith('0@');
  for(const [rid,pairs] of sorted(groups,(a,b)=>Number(isReturn(a[0]))-Number(isReturn(b[0]))||a[1].length-b[1].length||cmp(a[0],b[0]))){
    const net=isReturn(rid)?'0':rid;
    if(rid.startsWith('0@'))require(draft||pairs.length>1,'Ground symbol '+rid.slice(2)+' isn’t wired to anything');
    const find=(start,goals)=>{
      guard();
      const forbid=new Set([...used].filter(([,n])=>n!==rid).map(([k])=>k));
      for(const [,q] of pairs){const k=key(q);if(k!==key(start)&&!goals.has(k))forbid.add(k);}
      // Index wire endpoints once instead of scanning every wire for each blocked point.
      const incidentByPoint=new Map();
      for(const [a,b] of wires.values())for(const [p,q] of [[a,b],[b,a]]){
        const k=key(p);
        if(!forbid.has(k)||anchors.has(k)||occupied.has(k)||jumped.has(k)||reserved.has(k))continue;
        if(!incidentByPoint.has(k))incidentByPoint.set(k,[]);
        incidentByPoint.get(k).push(q);
      }
      const crossings=new Map();
      for(const [k,incident] of incidentByPoint){
        const p=pt(k);
        if(incident.length===2&&identical(plus(...incident),[2*p[0],2*p[1]])&&incident.every(q=>man(p,q)===50))crossings.set(k,incident[0][1]===p[1]?0:1);
      }
      return route(start,goals,occupied,dim,new Set([...forbid,...anchors.keys(),...jumped]),crossings,guard);
    };
    const commit=(path,goals)=>{
      for(let i=1;i<path.length;i++){
        const p=path[i-1],q=path[i];
        if(man(p,q)===100)jumped.add(key([(p[0]+q[0])/2,(p[1]+q[1])/2]));
        put(p,q,net,rid);used.set(key(p),rid);used.set(key(q),rid);
        require(wires.size<=1400,'Schematic wire budget exceeded');
      }
      path.forEach(p=>goals.add(key(p)));
    };
    // The user's own bends: a spine from the pin nearest the first bend through each bend in turn.
    // If the bends no longer fit (a part moved onto one), the wire is routed as usual.
    let rest=pairs.slice(1), goals=new Set([key(pairs[0][1])]);
    const bends=rid===net?layout.wire_hints?.[net]??[]:[];
    if(bends.length&&bends.every(v=>{const k=key(v);return !occupied.has(k)&&!anchors.has(k)&&!reserved.has(k)&&(used.get(k)??rid)===rid;})){
      const first=pairs.reduce((a,b)=>man(b[1],bends[0])<man(a[1],bends[0])?b:a), others=pairs.filter(x=>x!==first);
      const spine=[];let prev=new Set([key(first[1])]);
      for(const v of bends){const path=key(v)===[...prev][0]?[v]:find(v,prev);if(!path){spine.length=0;break;}spine.push(path);prev=new Set([key(v)]);}
      // The last corner then runs on to the nearest other pin, so no corner is left as a dead end.
      if(spine.length===bends.length&&others.length){const close=find(bends.at(-1),new Set(others.map(x=>key(x[1]))));if(close)spine.push(close);else spine.length=0;}
      if(spine.length&&spine.length>=bends.length){
        goals=new Set([key(first[1])]);
        for(const path of spine)commit(path,goals);
        rest=pairs.filter(x=>x!==first);
      }
    }
    for(const [,start] of rest){
      if(goals.has(key(start)))continue;
      const path=find(start,goals);
      if(!path)throw Error(`net='${net}' start=${repr(start)} goals={${[...goals].map(k=>repr(pt(k))).join(', ')}}: No unambiguous route; adjust placement, not electrical connectivity`.slice(0,160));
      commit(path,goals);
    }
  }
  const blocked=[...inst.values()].map(r=>r.body);
  for(const {p,ref,role} of anchors.values()){const {at,sy}=inst.get(ref);blocked.push(box([p,at(sy.leads[role])]));}
  // The drawing prefers the vertical wire as the hopper. The net membership
  // does not change when switching which conductor draws the arc.
  const shown=new Map(wires), hopSweep=new Map(), hopBoxes=[];
  const edgeKey=(p,q)=>tuple(p,q)<0?key(p)+';'+key(q):key(q)+';'+key(p);
  for(const [k,[p,q,n,nid]] of wires) {
    if(man(p,q)!==100)continue;
    const [cx,cy]=p.map((v,i)=>(v+q[i])/2);
    const mid=[cx,cy],vertical=p[0]===q[0];
    const axis=vertical?[50,0]:[0,50];
    const a=mid.map((v,i)=>v-axis[i]),b=plus(mid,axis);
    const ap=edgeKey(a,mid),bp=edgeKey(mid,b);
    const other=wires.get(ap)?.[2], otherId=wires.get(ap)?.[3];
    require(other!==undefined&&otherId!==nid&&wires.get(bp)?.[3]===otherId,'Invalid two-wire crossing');
    const shapeCandidates=[
      [true,1,[cx-4,cy-23,cx+23,cy+23]],
      [true,0,[cx-23,cy-23,cx+4,cy+23]],
      [false,1,[cx-23,cy-23,cx+23,cy+4]],
      [false,0,[cx-23,cy-4,cx+23,cy+23]]
    ];
    const safeSwap=shown.has(ap)&&shown.has(bp)&&!jumped.has(key(a))&&!jumped.has(key(b));
    const art=shapeCandidates.find(([axis,,r])=>(axis===vertical||safeSwap)&&!blocked.some(b=>meet(r,b)));
    require(art,'No room for a readable wire crossing');
    const [hopVertical,sweep,r]=art;hopBoxes.push(r);
    if(hopVertical===vertical){hopSweep.set(k,sweep);continue;}
    shown.delete(k);shown.delete(ap);shown.delete(bp);
    shown.set(edgeKey(p,mid),[p,mid,n]);shown.set(edgeKey(mid,q),[mid,q,n]);
    const hop=edgeKey(a,b);shown.set(hop,[a,b,other]);hopSweep.set(hop,sweep);
  }
  const offsets=[[0,0],[0,-50],[0,50],[50,0],[-50,0],[0,-100],[0,100],[100,0],[-100,0],[0,-150],[0,150],[150,0],[-150,0]];
  const rest=[];
  for(let x=-300;x<=300;x+=50)for(let y=-250;y<=250;y+=50)if(!offsets.some(o=>identical(o,[x,y])))rest.push([x,y]);
  offsets.push(...rest.sort((a,b)=>man(a,[0,0])-man(b,[0,0])||Math.abs(a[1])-Math.abs(b[1])||tuple(a,b)));
  function label(ref,x,y,title,value,fixed=false){
    const width=Math.trunc(Math.max(title.length*0.68,value.length*0.62)*48)+20;
    for(const [dx,dy] of fixed?[[0,0]]:offsets){
      guard();
      const xx=x+dx,yy=y+dy,r=[xx,yy-49,xx+width,yy+(value?55:10)];
      if(r[0]<10||r[1]<10||r[2]>dim[0]-10||r[3]>dim[1]-10||blocked.some(b=>meet(b,r))||hopBoxes.some(b=>meet(b,r))||
        [...wires.values()].some(([p,q])=>meet(r,box([p,q]))))continue;
      blocked.push(r);
      return render('g',{'data-label':ref},render('text',{x:xx,y:yy},escape(title))+
        (value?render('text',{x:xx,y:yy+49,class:'ss-value'},escape(value)):''));
    }
    throw Error('No readable label placement: '+ref);
  }
  const labels=[];
  for(const [ref,{item}] of inst)if(item.type!=='ground')labels.push(label(ref,...layout.label_at[ref],ref,item.value));
  for(const {p,ref,role} of anchors.values()){
    const {item,sy}=inst.get(ref);
    if(['and','or','nand','nor','xor','not','schmitt'].includes(item.type)&&['GND','VCC'].includes(role))
      labels.push(label(ref+'.'+role,p[0]+60,p[1]+18,role+' '+sy.pins[role][2],''));
  }
  for(const [net,row] of Object.entries(layout.net_labels??{})){
    const p=row.at,[dx,dy]=row.offset,pk=key(p);
    require(groups.has(net)&&[...wires.values()].some(([a,b,n])=>n===net&&(identical(a,p)||identical(b,p)))&&
      !anchors.has(pk)&&!jumped.has(pk),'Net label is not anchored on its wire');
    labels.push(render('g',{'data-net-anchor':p.join(' ')},label('@'+net,p[0]+dx,p[1]+dy,row.display??net,'',true)));
  }
  const degree=new Map();
  for(const [p,q] of wires.values())for(const k of [key(p),key(q)])degree.set(k,(degree.get(k)||0)+1);
  const lines=sorted(shown.values(),(a,b)=>tuple(a[0],b[0])||tuple(a[1],b[1])).map(([p,q,n])=>{
    if(man(p,q)===50)return line(p,q,{'data-wire':n});
    const [x,y]=p,[u,v]=q, dx=Math.floor((u-x)/100),dy=Math.floor((v-y)/100);
    return render('path',{d:`M${x} ${y}L${x+31*dx} ${y+31*dy}A19 19 0 0 ${hopSweep.get(edgeKey(p,q))} ${u-31*dx} ${v-31*dy}L${u} ${v}`,'data-wire':n,'data-crossing':'unjoined'});
  }).join('');
  const art=[...inst].map(([ref,{item,m,x,y,sy}])=>{
    let a=sy.states?.[symbolState(item.type,item.value)]??sy.art;
    if(['vdc','vac','pulse'].includes(item.type)&&m[1])a=a.replace(/<text x="(-?\d+)" y="(-?\d+)"[^<>]*>[+−]<\/text>/g,(mark,xx,yy)=>{
      const x=Number(xx),y=Number(yy),[a,b,c,d]=m;
      return mark.replace('<text',`<text transform="matrix(${[a,c,b,d,x-a*x-b*y,y-c*x-d*y].join(' ')})"`);
    });
    return render('g',{'data-ref':ref,'data-kind':item.type,transform:`matrix(${[...m,x,y].join(' ')})`},a);
  }).join('');
  const dots=sorted([...degree].filter(([,d])=>d>=3).map(([k])=>pt(k)),tuple).map(([cx,cy])=>render('circle',{cx,cy,r:15,'data-join':'true'})).join('');
  guard();
  return render('svg',{xmlns:'http://www.w3.org/2000/svg',class:'diagram shared-schematic',viewBox:`0 0 ${dim.join(' ')}`,role:'img','aria-label':graph.title},
    render('title',{},escape(graph.title))+render('desc',{},'Electrical schematic. See the circuit project for exact pin and net mappings.')+
    render('g',{class:'ss-wires',fill:'none',stroke:'currentColor','stroke-width':7,'stroke-linecap':'round'},lines)+
    render('g',{class:'ss-symbols',fill:'none',stroke:'currentColor','stroke-width':7},art)+
    render('g',{class:'ss-labels',fill:'currentColor','font-family':'system-ui,sans-serif','font-size':46},labels.join(''))+
    render('g',{class:'ss-nodes',fill:'currentColor'},dots));
}
globalThis.ohmspireValidateElectricalGraph = function(raw,bank){
  const {graph}=decode('{"graph":'+raw+',"layout":null}');
  validateElectricalGraph(graph,bank);
};
globalThis.ohmspireCompile = function(raw,bank,deadline=Infinity,draft=false){
  const started=performance.now(), {graph,layout}=decode(raw);
  const routingStarted=performance.now();
  const guard=()=>require(performance.now()<=Math.min(deadline,routingStarted+2000),'Schematic compilation exceeded its time budget');
  const checked=validateElectricalGraph(graph,bank,draft===true);
  validateLayout(layout,checked);guard();
  const {circuit}=checked;
  const svg=draw(graph,layout,bank,guard,draft===true);
  require(encoder.encode(svg).length<=180000,'Schematic exceeds serialized size budget');
  const project={format:'ohmspire-schematic-project-v1',circuit,design_inputs:graph,layout,simulation_status:'not_supported'};
  const candidate={svg,project,compile_ms:performance.now()-started};
  require(encoder.encode(JSON.stringify(candidate)).length<=320000,'Schematic response exceeds size budget');
  return candidate;
};
})();
