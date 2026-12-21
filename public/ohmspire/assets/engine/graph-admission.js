'use strict';
// Independent structural reader of the schematic-only graph contract. No
// library of circuits, topology IDs or layout-specific connectivity guesses.
globalThis.createSchematicGraphAdmission = function createSchematicGraphAdmission(bank) {
  const reference='SCHEMATIC_RETURN';
  const ident=/^[A-Z][A-Z0-9_]{0,23}$/;
  const scale={'':1,k:1e3,m:1e-3,'µ':1e-6,n:1e-9};
  const dimensions={resistor:['Ω','ohm'],capacitor:['F','farad'],inductor:['H','henry'],vdc:['V','volt']};
  const special={diode:'unmodelled_rectifier',schottky:'unmodelled_schottky',vac:'bench_sinusoidal_stimulus',pulse:'bench_pulse_stimulus'};
  const descriptions={diode:'Silicon diode',schottky:'Schottky',npn:'NPN BJT',nmos:'N-channel MOSFET',pmos:'P-channel MOSFET'};
  const stimulus={vac:/^\d{1,9}(?:\.\d{1,8})? m?V (?:peak|RMS)$/,
    pulse:/^\d{1,9}(?:\.\d{1,8})? to \d{1,9}(?:\.\d{1,8})? V$/,
    motor:/^\d{1,9}(?:\.\d{1,8})? V motor$/};
  const insist=(ok,reason)=>{if(!ok)throw new Error(reason)};
  const keys=(o,required,allowed=[])=>o&&typeof o==='object'&&!Array.isArray(o)&&
    required.every(k=>Object.hasOwn(o,k))&&Object.keys(o).every(k=>required.includes(k)||allowed.includes(k));
  const refIdentity=s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(s)&&s.toUpperCase()!==reference&&s.toLowerCase()!=='constructor'&&s===s.trim();
  const identity=s=>typeof s==='string'&&ident.test(s)&&s!==reference&&s===s.trim();
  const point=(a,lo,hi,grid=1)=>Array.isArray(a)&&a.length===2&&a.every(v=>Number.isInteger(v)&&v>=lo&&v<=hi&&v%grid===0);
  const stable=o=>o===null||typeof o!=='object'?JSON.stringify(o):Array.isArray(o)?'['+o.map(stable).join(',')+']':
    '{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+stable(o[k])).join(',')+'}';
  const sorted=(rows,key)=>rows.slice().sort((a,b)=>a[key]<b[key]?-1:a[key]>b[key]?1:0);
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
  insist(!Object.hasOwn(graph,'transientStopUs')||Number.isInteger(graph.transientStopUs)&&graph.transientStopUs>=20&&graph.transientStopUs<=1000000,'Invalid transient duration');
    const refs=new Set(), foldedRefs=new Set(), netMap=new Map(), expected=[];
    let grounds=0;
    for(const p of graph.components){
      insist(keys(p,['ref','type','value','pins'],['pulseHighUs','heldStep','sineHz','pulsePeriodUs','pulseDelayUs','pulseRiseUs','pulseFallUs','modelPart'])&&refIdentity(p.ref)&&!foldedRefs.has(p.ref.toUpperCase())&&
        typeof p.type==='string'&&Object.hasOwn(bank,p.type)&&typeof p.value==='string'&&
        /^[A-Za-z0-9][A-Za-z0-9 µΩ().+/_-]{0,23}$/.test(p.value)&&p.value===p.value.trim(),'Invalid designator, symbol or component value');
      insist(!Object.hasOwn(p,'modelPart')||(p.type==='diode'&&p.modelPart==='1N4148'||p.type==='schottky'&&(p.modelPart==='1N5819'||p.modelPart==='BAT54')||p.type==='npn'&&(p.modelPart==='2N3904'||p.modelPart==='BC547B')),'Unsupported part-specific simulation model');
      insist(!Object.hasOwn(descriptions,p.type)||p.value===descriptions[p.type],'Unverified part or mismatched symbol descriptor');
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
      const isTimer=typeof sy.catalogueTimer==='string';
      const permittedTimerTie=(a,b)=>a==='TRIG'&&b==='THRES'||a==='THRES'&&b==='TRIG'||a==='RESET'&&b==='VDD'||a==='VDD'&&b==='RESET'||a==='THRES'&&b==='DISCH'||a==='DISCH'&&b==='THRES';
    if(isTimer)insist(p.value===sy.catalogueTimer&&p.pins.GND==='0'&&p.pins.VDD!=='0'&&Object.entries(p.pins).every(([a,n],i,all)=>all.every(([b,m],j)=>i>=j||n!==m||permittedTimerTie(a,b))), 'Unsupported timer value, supply or pin tie');
    const diodeConnected=p.type==='npn'&&p.pins.B===p.pins.C&&p.pins.E!==p.pins.B;
      insist(nets.every(n=>n==='0'||identity(n))&&(diodeConnected||isTimer||new Set(nets).size===nets.length),'Invalid net name or local pin short');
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
      if(p.type==='and'||p.type==='schmitt'){
        insist(p.pins.GND==='0'&&p.value===(p.type==='and'?'SN74LVC1G08':'SN74LVC1G14'),'Unqualified logic part or return mapping');part=p.value;
      }
      if(isTimer)part=p.value;
      const pins=[];
      for(const [role,{num}] of Object.entries(sy.pins)){
        pins.push({pin_id:num,name:role,role:null,no_connect:false});
        const net=p.pins[role]==='0'?reference:p.pins[role];
        if(!netMap.has(net))netMap.set(net,[]);
        netMap.get(net).push({component_ref:p.ref,pin_id:num});
      }
      for(const num of sy.omittedNC)pins.push({pin_id:num,name:'NC',role:null,no_connect:true});
      expected.push({reference:p.ref,kind:Object.hasOwn(special,p.type)?special[p.type]:p.type,value,
        model_parameters:null,part_number:part,pins});
    }
    insist(grounds===1&&netMap.has(reference)&&[...netMap.values()].every(rows=>rows.some(r=>r.component_ref!==rows[0].component_ref)),'Missing reference or dangling net');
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
            typeof p.value.unit==='string'&&p.value.unit.length<=10)&&Array.isArray(p.pins)&&p.pins.length<=(Object.hasOwn(bank,p.kind)&&bank[p.kind].catalogueTimer?8:6),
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

    insist(keys(layout,['sheet','placements','label_at'],['net_labels'])&&point(layout.sheet,600,3200,50)&&
      keys(layout.placements,[...refs])&&keys(layout.label_at,graph.components.filter(p=>p.type!=='ground').map(p=>p.ref)),
      'Invalid layout or sheet budget');
    for(const a of Object.values(layout.placements))insist(Array.isArray(a)&&(a.length===3||a.length===4)&&point(a.slice(0,2),0,3200,50)&&
      [0,90,180,270].includes(a[2])&&(a.length===3||typeof a[3]==='boolean'),'Invalid placement or orientation');
    for(const a of Object.values(layout.label_at))insist(point(a,0,3200),'Invalid label placement');
    const labels=layout.net_labels??{};
    insist(labels&&typeof labels==='object'&&!Array.isArray(labels)&&Object.keys(labels).length<=24&&
      (!Object.hasOwn(layout,'net_labels')||layout.net_labels!==null),'Invalid port label map');
    for(const [n,l] of Object.entries(labels)){
      insist(n!==reference&&netMap.has(n)&&keys(l,['at','offset'],['display'])&&point(l.at,0,3200,50)&&
        point(l.offset,-12,52)&&l.offset[0]===12&&[-12,52].includes(l.offset[1])&&
        (!Object.hasOwn(l,'display')||[n,n==='IN'?'VIN':n==='OUT'?'VOUT':n].includes(l.display)),'Invalid port label');
    }
    return {circuit,design:graph,layout};
  }
  return {admit,stable};
};
