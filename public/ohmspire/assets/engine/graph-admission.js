'use strict';
// Independent structural reader of the schematic-only graph contract. No
// library of circuits, topology IDs or layout-specific connectivity guesses.
globalThis.createSchematicGraphAdmission = function createSchematicGraphAdmission(bank) {
  const reference='SCHEMATIC_RETURN';
  const ident=/^[A-Z][A-Z0-9_]{0,23}$/;
  const scale={'':1,k:1e3,m:1e-3,'µ':1e-6,n:1e-9};
  const dimensions={resistor:['Ω','ohm'],capacitor:['F','farad'],inductor:['H','henry'],vdc:['V','volt'],isrc:['A','ampere'],battery:['V','volt'],ecap:['F','farad']};
  const special={diode:'unmodelled_rectifier',schottky:'unmodelled_schottky',vac:'bench_sinusoidal_stimulus',pulse:'bench_pulse_stimulus'};
  // An LED may carry its rating: colour, forward voltage and current, for example Red LED 2 V 20 mA.
  const ratedLed=(v=>{const m=/^(?:(Red|Yellow|Green|Blue|White) )?(?:(\d{1,2}(?:\.\d{1,2})?) V )?LED(?: (\d{1,2}(?:\.\d{1,2})?) V)?(?: (\d{1,4}) mA)?$/.exec(v);if(!m||(m[2]&&m[3]))return false;const V=m[2]??m[3],I=m[4];return(V===undefined||(+V>=1.5&&+V<=24))&&(I===undefined||(+I>=1&&+I<=1000));});
  const descriptions={diode:'Silicon diode',schottky:'Schottky',npn:'NPN BJT',nmos:'N-channel MOSFET',pmos:'P-channel MOSFET',led:'LED',pnp:'PNP BJT',njfet:'N-channel JFET',pjfet:'P-channel JFET',opamp:'Ideal op-amp',bridge:'Bridge rectifier',lm317:'LM317',ne555:'NE555',lm358:'LM358',tl072:'TL072'};
  const stimulus={vac:/^\d{1,9}(?:\.\d{1,8})? m?V (?:peak|RMS)$/,
    pulse:/^\d{1,9}(?:\.\d{1,8})? to \d{1,9}(?:\.\d{1,8})? V$/,
    motor:/^\d{1,9}(?:\.\d{1,8})? V motor$/,
    zener:/^\d{1,9}(?:\.\d{1,8})? V Zener$/,
    switch:/^(?:Closed|Open|(?:Closes|Opens) at \d{1,9}(?:\.\d{1,8})? ms|(?:Closed|Open) \d{1,9}(?:\.\d{1,8})?-\d{1,9}(?:\.\d{1,8})? ms)$/,
    pbno:/^(?:Released|Held|Held \d{1,9}(?:\.\d{1,8})?-\d{1,9}(?:\.\d{1,8})? ms)$/,
    pbnc:/^(?:Released|Held|Held \d{1,9}(?:\.\d{1,8})?-\d{1,9}(?:\.\d{1,8})? ms)$/,
    spdt:/^At (?:A|B|B from \d{1,9}(?:\.\d{1,8})? ms|B \d{1,9}(?:\.\d{1,8})?-\d{1,9}(?:\.\d{1,8})? ms)$/,
    dpdt:/^At (?:A|B|B from \d{1,9}(?:\.\d{1,8})? ms|B \d{1,9}(?:\.\d{1,8})?-\d{1,9}(?:\.\d{1,8})? ms)$/,
    pot:/^\d{1,9}(?:\.\d{1,8})? [kM]?Ω at \d{1,3}%$/,
    xfmr:/^\d{1,9}(?:\.\d{1,8})?:\d{1,9}(?:\.\d{1,8})?$/,
    lamp:/^\d{1,9}(?:\.\d{1,8})? V \d{1,9}(?:\.\d{1,8})? W$/,
    relay:/^\d{1,9}(?:\.\d{1,8})? V relay$/,
    vreg:/^78(?:05|09|12|15)$/,
    ldr:/^LDR at \d{1,9}(?:\.\d{1,8})? lux$/,
    ntc:/^\d{1,9}(?:\.\d{1,8})? [kM]?Ω NTC at -?\d{1,9}(?:\.\d{1,8})? degC$/,
    buzzer:/^\d{1,9}(?:\.\d{1,8})? V \d{1,9}(?:\.\d{1,8})? mA buzzer$/};
  const insist=(ok,reason)=>{if(!ok)throw new Error(reason)};
  const keys=(o,required,allowed=[])=>o&&typeof o==='object'&&!Array.isArray(o)&&
    required.every(k=>Object.hasOwn(o,k))&&Object.keys(o).every(k=>required.includes(k)||allowed.includes(k));
  const refIdentity=s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(s)&&s.toUpperCase()!==reference&&s.toLowerCase()!=='constructor'&&s===s.trim();
  const identity=s=>typeof s==='string'&&ident.test(s)&&s!==reference&&s===s.trim();
  const point=(a,lo,hi,grid=1)=>Array.isArray(a)&&a.length===2&&a.every(v=>Number.isInteger(v)&&v>=lo&&v<=hi&&v%grid===0);
  const stable=o=>o===null||typeof o!=='object'?JSON.stringify(o):Array.isArray(o)?'['+o.map(stable).join(',')+']':
    '{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+stable(o[k])).join(',')+'}';
  const sorted=(rows,key)=>rows.slice().sort((a,b)=>a[key]<b[key]?-1:a[key]>b[key]?1:0);
  // Pins that may be left unconnected on a real board: an unused relay or switch contact, a 555 control pin.
  const openPins={relay:['NO','NC'],spdt:['A','B'],dpdt:['A1','B1','A2','B2'],ne555:['CTRL']};
  function admit(project) {
    insist(keys(project,['format','circuit','design_inputs','layout','simulation_status'])&&
      project.format==='ohmspire-schematic-project-v1'&&project.simulation_status==='not_supported','Not a schematic-only revision');
    const {layout,design_inputs:graph,circuit}=project;
    insist(keys(graph,['schema','title','mode','components'],['id','transientStopUs'])&&graph.schema===1&&graph.mode==='schematic-only'&&
      typeof graph.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ()/.,+'_-]{0,79}$/.test(graph.title)&&
      graph.title===graph.title.trim()&&(!Object.hasOwn(graph,'id')||typeof graph.id==='string'&&
        /^[A-Za-z][A-Za-z0-9_-]{0,23}$/.test(graph.id)&&graph.id===graph.id.trim())&&
      Array.isArray(graph.components)&&graph.components.length>=2&&graph.components.length<=24,
      'Invalid schematic-only graph or component budget');
  insist(!Object.hasOwn(graph,'transientStopUs')||Number.isInteger(graph.transientStopUs)&&graph.transientStopUs>=20&&graph.transientStopUs<=5000000,'Invalid transient duration');
    const refs=new Set(), foldedRefs=new Set(), netMap=new Map(), expected=[], open=new Set();
    let grounds=0;
    for(const p of graph.components){
      insist(keys(p,['ref','type','value','pins'],['pulseHighUs','heldStep','sineHz','pulsePeriodUs','pulseDelayUs','pulseRiseUs','pulseFallUs','modelPart'])&&refIdentity(p.ref)&&!foldedRefs.has(p.ref.toUpperCase())&&
        typeof p.type==='string'&&Object.hasOwn(bank,p.type)&&typeof p.value==='string'&&
        /^[A-Za-z0-9][A-Za-z0-9 µΩ().+/_%:-]{0,23}$/.test(p.value)&&p.value===p.value.trim(),'Invalid designator, symbol or component value');
      insist(!Object.hasOwn(p,'modelPart')||({'1N4148':'diode','1N5819':'schottky','BAT54':'schottky','2N3904':'npn','BC547B':'npn','2N3906':'pnp','BC557B':'pnp','2N5457':'njfet','J113':'njfet','1N4733A':'zener','1N4742A':'zener','BZX79C3V3':'zener','BZX79C4V7':'zener','BZX79C5V1':'zener','BZX79C5V6':'zener','BZX79C6V2':'zener','BZX79C9V1':'zener','BZX79C12':'zener','BZX79C15':'zener'}[p.modelPart]===p.type),'Unsupported part-specific simulation model');
      insist(!Object.hasOwn(descriptions,p.type)||p.value===descriptions[p.type]||p.type==='led'&&ratedLed(p.value),'Unverified part or mismatched symbol descriptor');
      insist(!Object.hasOwn(stimulus,p.type)||stimulus[p.type].test(p.value),'Unsupported stimulus or motor label');
      insist(!(Object.hasOwn(p,'pulsePeriodUs')&&(p.type!=='pulse'||p.heldStep===true||!Number.isInteger(p.pulsePeriodUs)||p.pulsePeriodUs<101||p.pulsePeriodUs>100000||(p.pulseHighUs??Math.floor(p.pulsePeriodUs/2))>= p.pulsePeriodUs)),'Invalid pulse period');
      insist(!Object.hasOwn(p,'pulseHighUs')||p.type==='pulse'&&Number.isInteger(p.pulseHighUs)&&p.pulseHighUs>=100&&p.pulseHighUs<=50000,'Invalid custom pulse high time');
      insist(!Object.hasOwn(p,'heldStep')||p.type==='pulse'&&p.heldStep===true&&!Object.hasOwn(p,'pulseHighUs'),'Invalid held-step settings');
    for(const k of ['pulseRiseUs','pulseFallUs'])insist(!Object.hasOwn(p,k)||(p.type==='pulse'&&(!p.heldStep||k!=='pulseFallUs')&&Number.isInteger(p[k])&&p[k]>=1&&p[k]<=100000),'Invalid pulse edge time');
    insist(!(p.pulsePeriodUs!==undefined&&(p.pulseRiseUs!==undefined||p.pulseFallUs!==undefined)&&( p.pulseHighUs??Math.floor(p.pulsePeriodUs/2))+(p.pulseRiseUs??.1)+(p.pulseFallUs??.1)>=p.pulsePeriodUs),'Pulse high time plus both edges must fit the period');
    insist(!Object.hasOwn(p,'pulseDelayUs')||!(p.type!=='pulse'||!Number.isInteger(p.pulseDelayUs)||p.pulseDelayUs<0||p.pulseDelayUs>100000||(!p.heldStep&&!Object.hasOwn(p,'pulseHighUs')&&!Object.hasOwn(p,'pulsePeriodUs'))),'Invalid pulse delay');
      insist(!Object.hasOwn(p,'sineHz')||p.type==='vac'&&Number.isInteger(p.sineHz)&&p.sineHz>=10&&p.sineHz<=10000,'Invalid sine frequency');
      refs.add(p.ref);foldedRefs.add(p.ref.toUpperCase());
      const sy=bank[p.type];
      insist(keys(p.pins,Object.keys(sy.pins)),'Graph pin roles do not match the verified symbol');
      const nets=Object.values(p.pins);
      const diodeConnected=p.type==='npn'&&p.pins.B===p.pins.C&&p.pins.E!==p.pins.B||
        p.type==='pot'&&p.pins.one!==p.pins.two&&(p.pins.W===p.pins.one||p.pins.W===p.pins.two)||
        p.type==='opamp'&&p.pins.INP!==p.pins.INN&&(p.pins.OUT===p.pins.INN||p.pins.OUT===p.pins.INP)||
        p.type==='xfmr'&&p.pins.P1!==p.pins.P2&&p.pins.S1!==p.pins.S2||
      p.type==='dpdt'&&![p.pins.A1,p.pins.B1].includes(p.pins.COM1)&&![p.pins.A2,p.pins.B2].includes(p.pins.COM2)&&p.pins.COM1!==p.pins.COM2||
      p.type==='relay'&&p.pins.COIL1!==p.pins.COIL2&&new Set([p.pins.COM,p.pins.NO,p.pins.NC]).size===3&&[p.pins.NO,p.pins.NC].every(n=>n!==p.pins.COIL1&&n!==p.pins.COIL2)||
      p.type==='ne555'&&(k=>k.every((a,i)=>k.every((b,j)=>j<=i||p.pins[a]!==p.pins[b]||new Set(['TRIG|THR','RESET|VCC','THR|DIS','TRIG|DIS']).has([a,b].sort((x,y)=>['GND','TRIG','OUT','RESET','CTRL','THR','DIS','VCC'].indexOf(x)-['GND','TRIG','OUT','RESET','CTRL','THR','DIS','VCC'].indexOf(y)).join('|')))))(Object.keys(p.pins))||
      ['lm358','tl072'].includes(p.type)&&p.pins.INP!==p.pins.INN&&(p.pins.OUT===p.pins.INN||p.pins.OUT===p.pins.INP)&&new Set([p.pins.INP,p.pins.INN,p.pins.VCC,p.pins.VEE]).size===4;
      insist(nets.every(n=>n==='0'||identity(n))&&(diodeConnected||['resistor','capacitor','ecap'].includes(p.type)||new Set(nets).size===nets.length),'Invalid net name or local pin short');
      if(p.type==='ground'){
        grounds++;insist(p.pins.REF==='0'&&p.value==='0 V','Invalid reference symbol');
      }
      let value=null,part=null;
      if(Object.hasOwn(dimensions,p.type)){
        const [suffix,unit]=dimensions[p.type];
        const m=p.value.match(new RegExp('^(\\d+(?:\\.\\d+)?) ([kmµn]?)'+suffix+'$'));
        insist(m,'Invalid SI value or unit');
        const magnitude=Number(m[1])*scale[m[2]];
        insist(Number.isFinite(magnitude)&&(magnitude===0&&p.type==='vdc'||magnitude>=1e-12&&magnitude<=1e9),
          'Value outside the bounded schematic range');
        value={magnitude,unit};
      }
      if(['and','or','nand','nor','xor','not','schmitt'].includes(p.type)){
        insist(p.pins.GND==='0'&&p.value==={and:'SN74LVC1G08',or:'SN74LVC1G32',nand:'SN74LVC1G00',nor:'SN74LVC1G02',xor:'SN74LVC1G86',not:'SN74LVC1G04',schmitt:'SN74LVC1G14'}[p.type],'Unqualified logic part or return mapping');part=p.value;
      }
      const pins=[];
      for(const [role,{num}] of Object.entries(sy.pins)){
        pins.push({pin_id:num,name:role,role:null,no_connect:false});
        const net=p.pins[role]==='0'?reference:p.pins[role];
        if(!netMap.has(net))netMap.set(net,[]);
        netMap.get(net).push({component_ref:p.ref,pin_id:num});
        if(openPins[p.type]?.includes(role))open.add(p.ref+'.'+num);
      }
      for(const num of sy.omittedNC)pins.push({pin_id:num,name:'NC',role:null,no_connect:true});
      expected.push({reference:p.ref,kind:Object.hasOwn(special,p.type)?special[p.type]:p.type,value,
        model_parameters:null,part_number:part,pins});
    }
    insist(grounds>=1&&netMap.has(reference)&&[...netMap.values()].every(rows=>rows.some(r=>r.component_ref!==rows[0].component_ref)||rows.length===1&&open.has(rows[0].component_ref+'.'+rows[0].pin_id)),'Missing reference or dangling net');
    const reachable=new Set(['0']);
    for(const _ of expected)for(const part of graph.components){
      const nets=Object.values(part.pins);
      if(nets.some(n=>reachable.has(n)))nets.forEach(n=>reachable.add(n));
    }
    insist(reachable.size===netMap.size,'Disconnected circuit island');
    const expectedCircuit={name:graph.title,ground_net:reference,components:expected,nets:[...netMap].map(([name,connections])=>({name,connections}))};
    // Exact fields, names, values, pin identity, polarity and membership;
    // serialization order is immaterial. Bound arrays before normalization.
    function normal(c){
      insist(keys(c,['name','ground_net','components','nets'])&&Array.isArray(c.components)&&
        c.components.length===expected.length&&Array.isArray(c.nets)&&c.nets.length===netMap.size,
        'Graph differs from the canonical structural mapping');
      const cs=c.components.map(p=>{
        insist(keys(p,['reference','kind','value','model_parameters','part_number','pins'])&&refIdentity(p.reference)&&
          typeof p.kind==='string'&&p.kind.length<=32&&p.model_parameters===null&&
          (p.part_number===null||typeof p.part_number==='string'&&p.part_number.length<=24)&&
          (p.value===null||keys(p.value,['magnitude','unit'])&&Number.isFinite(p.value.magnitude)&&
            typeof p.value.unit==='string'&&p.value.unit.length<=10)&&Array.isArray(p.pins)&&p.pins.length<=8,
            'Graph differs from the canonical structural mapping');
        insist(p.pins.every(k=>keys(k,['pin_id','name','role','no_connect'])&&typeof k.pin_id==='string'&&k.pin_id.length<=4&&
          typeof k.name==='string'&&k.name.length<=8&&k.role===null&&typeof k.no_connect==='boolean'),'Invalid canonical pin');
        return {...p,pins:sorted(p.pins,'pin_id')};
      });
      const ns=c.nets.map(n=>{
        insist(keys(n,['name','connections'])&&(n.name===reference||identity(n.name))&&Array.isArray(n.connections)&&n.connections.length<=24&&
          n.connections.every(k=>keys(k,['component_ref','pin_id'])&&refIdentity(k.component_ref)&&typeof k.pin_id==='string'&&k.pin_id.length<=4),
          'Invalid canonical net');
        return {...n,connections:sorted(n.connections.map(k=>({...k,sort:k.component_ref+'.'+k.pin_id})),'sort').map(({sort,...k})=>k)};
      });
      return {...c,components:sorted(cs,'reference'),nets:sorted(ns,'name')};
    }
    insist(typeof circuit?.name==='string'&&circuit.name===graph.title&&circuit.ground_net===reference&&
      stable(normal(circuit))===stable(normal(expectedCircuit)),'Graph differs from the canonical structural mapping');

    insist(keys(layout,['sheet','placements','label_at'],['net_labels','wire_hints','ground_of'])&&point(layout.sheet,600,4800,50)&&
      keys(layout.placements,[...refs])&&keys(layout.label_at,graph.components.filter(p=>p.type!=='ground').map(p=>p.ref)),
      'Invalid layout or sheet budget');
    for(const a of Object.values(layout.placements))insist(Array.isArray(a)&&(a.length===3||a.length===4)&&point(a.slice(0,2),0,4800,50)&&
      [0,90,180,270].includes(a[2])&&(a.length===3||typeof a[3]==='boolean'),'Invalid placement or orientation');
    for(const a of Object.values(layout.label_at))insist(point(a,0,4800),'Invalid label placement');
    const labels=layout.net_labels??{};
    insist(labels&&typeof labels==='object'&&!Array.isArray(labels)&&Object.keys(labels).length<=24&&
      (!Object.hasOwn(layout,'net_labels')||layout.net_labels!==null),'Invalid port label map');
    for(const [n,l] of Object.entries(labels)){
      insist(n!==reference&&netMap.has(n)&&keys(l,['at','offset'],['display'])&&point(l.at,0,4800,50)&&
        point(l.offset,-12,52)&&l.offset[0]===12&&[-12,52].includes(l.offset[1])&&
        (!Object.hasOwn(l,'display')||[n,n==='IN'?'VIN':n==='OUT'?'VOUT':n].includes(l.display)),'Invalid port label');
    }
    // Wire bends the user drew: grid points on the sheet, for nodes that exist.
    const hints=layout.wire_hints??{};
    insist(hints&&typeof hints==='object'&&!Array.isArray(hints)&&Object.keys(hints).length<=24&&
      Object.entries(hints).every(([n,ps])=>(n==='0'||netMap.has(n))&&Array.isArray(ps)&&ps.length>=1&&ps.length<=8&&ps.every(q=>point(q,50,4750,50))),'Invalid wire bends');
    const groundRefs=new Set(graph.components.filter(p=>p.type==='ground').map(p=>p.ref)), chosen=layout.ground_of??{};
    insist(chosen&&typeof chosen==='object'&&!Array.isArray(chosen)&&Object.entries(chosen).every(([r,g])=>refs.has(r)&&!groundRefs.has(r)&&groundRefs.has(g)),'Invalid ground choice');
    return {circuit,design:graph,layout};
  }
  return {admit,stable};
};
