/** Isolated model-admission/deck-binding experiment. No SPICE or paths from a
 * caller. The two allow-listed models are original resistor teaching fixtures,
 * not manufactured devices. Not loaded by any production route. */
import {createHash} from 'node:crypto';
const hash = v => createHash('sha256').update(v).digest('hex');
const stable = v => v === null || typeof v !== 'object' ? JSON.stringify(v) :
  Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' :
  '{' + Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',') + '}';
const digest = v => hash(stable(v));
const same = (a,b)=>stable(a)===stable(b);
const check = (ok,msg)=>{if(!ok)throw new Error(msg)};
const fields = (x,ks)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const id = s=>typeof s==='string'&&/^[A-Z][A-Z0-9_]{0,15}$/.test(s)&&s!=='CONSTRUCTOR';
const node = n=>n==='0'||id(n);
const int = (n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const sorted=(arr,key)=>[...arr].sort((a,b)=>a[key]<b[key]?-1:a[key]>b[key]?1:0);
export const ENGINE_SHA='82a58eb5fc62c021bb5195ccde95ef0bdd4adc25923dc99e7aafbc67e909e018';
export const VERSION='ngspice-47';
const POLICY='ohmspire-curated-resistor-subcircuits-v1';
const COMPILER='ohmspire-curated-x-compiler-v1';
const SOURCE='Original ideal resistor-only test fixtures authored for this Ohmspire isolated experiment; no third-party model bytes.';
const MODELS=[
  {id:'DIVIDER_H2_V1',name:'OHM_DIV_H2',ports:['IN','OUT','REF'],upperOhm:1000,lowerOhm:2000},
  // Deliberately different port order: a map by semantic role, not raw index.
  {id:'DIVIDER_L3_V1',name:'OHM_DIV_L3',ports:['REF','OUT','IN'],upperOhm:3000,lowerOhm:1000},
];
function modelRecord(m){
  const definition=['.subckt '+m.name+' '+m.ports.join(' '),'Rtop IN OUT '+m.upperOhm,'Rbottom OUT REF '+m.lowerOhm,'.ends '+m.name,''].join('\n');
  const record={...m,source:SOURCE,rightsDisposition:'ORIGINAL_EXPERIMENT_ONLY',manufacturerPart:null,domain:'ideal linear DC, 0.1–12 V supply; no ratings, tolerances or temperature claim',definition,definitionHash:hash(definition)};
  return {...record,recordDigest:digest(record)};
}
const records=MODELS.map(modelRecord);
const registryHash=digest(records);
export const catalogue=()=>structuredClone(records);
function getModel(modelId,recordDigest){
  const m=records.find(x=>x.id===modelId);
  check(m&&recordDigest===m.recordDigest,'Unknown, unpinned or obsolete model identity');
  return m;
}
function canonicalGraph(raw){
  check(fields(raw,['format','analysis','source','instances','loads'])&&raw.format==='ohmspire-experimental-model-graph-v1'&&raw.analysis==='op','Unsupported analysis or graph shape');
  const s=raw.source;
  check(fields(s,['ref','positiveNet','negativeNet','millivolts'])&&id(s.ref)&&s.ref.startsWith('V')&&id(s.positiveNet)&&s.negativeNet==='0'&&int(s.millivolts,100,12000),'Invalid grounded source');
  check(Array.isArray(raw.instances)&&raw.instances.length>=1&&raw.instances.length<=4&&Array.isArray(raw.loads)&&raw.loads.length<=4,'Model or load count outside pilot domain');
  const refs=new Set([s.ref]);
  const instances=raw.instances.map(x=>{
    check(fields(x,['ref','modelId','modelDigest','pins'])&&id(x.ref)&&x.ref.startsWith('X')&&!refs.has(x.ref),'Invalid or duplicate subcircuit instance');
    refs.add(x.ref);getModel(x.modelId,x.modelDigest);
    const p=x.pins;
    check(fields(p,['IN','OUT','REF'])&&id(p.IN)&&id(p.OUT)&&p.IN!==p.OUT&&p.REF==='0','Invalid subcircuit terminal map');
    return {ref:x.ref,modelId:x.modelId,modelDigest:x.modelDigest,pins:{IN:p.IN,OUT:p.OUT,REF:'0'}};
  });
  const loads=raw.loads.map(r=>{
    check(fields(r,['ref','a','b','ohms'])&&id(r.ref)&&r.ref.startsWith('R')&&!refs.has(r.ref)&&node(r.a)&&node(r.b)&&r.a!==r.b&&int(r.ohms,100,20000),'Invalid or duplicate bounded resistor');
    refs.add(r.ref);return {ref:r.ref,a:r.a,b:r.b,ohms:r.ohms};
  });
  const result={format:raw.format,analysis:'op',source:{...s},instances:sorted(instances,'ref'),loads:sorted(loads,'ref')};
  const edges=resistors(result);
  const nets=[...new Set([s.positiveNet,'0',...edges.flatMap(r=>[r.a,r.b])])].sort();
  check(nets.length>=3&&nets.length<=10,'Unsupported node count');
  // All nodes must connect to source through actual resistor edges without
  // traversing ground. This intentionally refuses disconnected grounded islands.
  const reached=new Set([s.positiveNet]);
  for(let i=0;i<nets.length;i++) for(const r of edges){
    if(r.a==='0'||r.b==='0')continue;
    if(reached.has(r.a)||reached.has(r.b)){reached.add(r.a);reached.add(r.b)}
  }
  check(nets.every(n=>n==='0'||reached.has(n))&&edges.some(r=>r.a==='0'||r.b==='0'),'Disconnected or ungrounded resistor network');
  return result;
}
function resistors(graph){
  return [...graph.instances.flatMap(x=>{
    const m=getModel(x.modelId,x.modelDigest);
    return [{instance:x.ref,element:'Rtop',a:x.pins.IN,b:x.pins.OUT,ohms:m.upperOhm},{instance:x.ref,element:'Rbottom',a:x.pins.OUT,b:x.pins.REF,ohms:m.lowerOhm}];
  }),...graph.loads.map(r=>({instance:null,element:r.ref,a:r.a,b:r.b,ohms:r.ohms}))];
}
export function makePlan(raw){
  const graph=canonicalGraph(raw),edges=resistors(graph);
  const nets=[...new Set([graph.source.positiveNet,'0',...edges.flatMap(x=>[x.a,x.b])])].filter(x=>x!=='0').sort();
  const aliases={'0':'0',...Object.fromEntries(nets.map((n,i)=>[n,'n'+(i+1)]))};
  const net=n=>aliases[n];
  const used=[...new Set(graph.instances.map(x=>x.modelId))].sort().map(id=>records.find(x=>x.id===id));
  const sourceHash=digest(graph.source);
  const instanceMap=graph.instances.map((x,i)=>{
    const m=getModel(x.modelId,x.modelDigest);
    return {ref:x.ref,deckRef:'X'+(i+1),modelId:x.modelId,modelDigest:m.recordDigest,definitionHash:m.definitionHash,terminals:m.ports.map(role=>({role,net:x.pins[role],alias:net(x.pins[role])}))};
  });
  const loadMap=graph.loads.map((r,i)=>({ref:r.ref,deckRef:'R'+(i+1),a:r.a,b:r.b,ohms:r.ohms}));
  const lines=['Ohmspire original resistor subcircuit pilot','VEX '+net(graph.source.positiveNet)+' 0 DC '+(graph.source.millivolts/1000).toString(),
    ...instanceMap.map(x=>x.deckRef+' '+x.terminals.map(p=>p.alias).join(' ')+' '+records.find(m=>m.id===x.modelId).name),
    ...loadMap.map(x=>x.deckRef+' '+net(x.a)+' '+net(x.b)+' '+x.ohms),
    ...used.map(m=>m.definition.trimEnd()),'.control','set wr_singlescale','set wr_vecnames','option numdgt=16','op'];
  // ngspice OP has one row; wrdata's scale is explicitly bound to a
  // dimensionless constant. Actual voltages and signed branch current follow.
  lines.push('let caseid = 1','setscale caseid','wrdata /model.dat '+nets.map(n=>'v('+net(n)+')').join(' ')+' i(vex)','.endc','.end','');
  const deck=lines.join('\n');
  const manifest={policy:POLICY,compiler:COMPILER,engineVersion:VERSION,engineHash:ENGINE_SHA,analysis:'op',
    graphHash:digest(graph),sourceHash,registryHash,models:used.map(m=>({id:m.id,digest:m.recordDigest,definitionHash:m.definitionHash})),
    orderedInstances:instanceMap,loads:loadMap,aliases,columns:['caseid',...nets.map(n=>'v('+net(n)+')'),'i(vex)'],
    expandedResistors:edges,deckHash:hash(deck)};
  return {graph,manifest:{...manifest,approvalDigest:digest(manifest)},deck};
}
export function verifyPlan(plan,approvedDigest){
  check(fields(plan,['graph','manifest','deck']),'Invalid approval envelope');
  check(typeof approvedDigest==='string'&&/^[a-f0-9]{64}$/.test(approvedDigest),'Missing externally held approval digest');
  const p=makePlan(plan.graph);
  check(same(p,plan)&&p.manifest.approvalDigest===approvedDigest,'Graph, approval, registry, model mapping or deck altered');
  return p;
}
/** Independent resistor-network nodal solver; not ngspice and not derived from
 * emitted netlist. Numerical reference crosscheck, not a universal uncertainty bound. */
function nodal(graph){
  const edges=resistors(graph),src=graph.source.positiveNet,V=graph.source.millivolts/1000;
  const nodes=[...new Set(edges.flatMap(r=>[r.a,r.b]))].filter(n=>n!=='0'&&n!==src);
  const A=nodes.map(n=>[...nodes.map(()=>0),0]);
  for(let i=0;i<nodes.length;i++)for(const r of edges)if(r.a===nodes[i]||r.b===nodes[i]){
    const g=1/r.ohms,other=r.a===nodes[i]?r.b:r.a;
    A[i][i]+=g;if(other===src)A[i][nodes.length]+=g*V;
    else if(other!=='0')A[i][nodes.indexOf(other)]-=g;
  }
  for(let i=0;i<nodes.length;i++){
    let p=i;for(let j=i+1;j<nodes.length;j++)if(Math.abs(A[j][i])>Math.abs(A[p][i]))p=j;
    check(Math.abs(A[p][i])>=1e-12,'Ill-conditioned resistor reference');
    [A[i],A[p]]=[A[p],A[i]];
    const scale=A[i][i];A[i]=A[i].map(x=>x/scale);
    for(let j=0;j<nodes.length;j++)if(i!==j){const g=A[j][i];A[j]=A[j].map((x,k)=>x-g*A[i][k])}
  }
  const volts={'0':0,[src]:V,...Object.fromEntries(nodes.map((n,i)=>[n,A[i].at(-1)]))};
  const supplyCurrent=-edges.filter(r=>r.a===src||r.b===src).reduce((s,r)=>s+(V-volts[r.a===src?r.b:r.a])/r.ohms,0);
  return {volts,supplyCurrent};
}
export function decodeResult(plan,approvedDigest,raw){
  const p=verifyPlan(plan,approvedDigest);
  check(typeof raw==='string'&&raw.length>0&&raw.length<=4096&&/^[\x09\x0a\x0d\x20-\x7e]*$/.test(raw),'Malformed or oversized simulator output');
  const lines=raw.trim().split(/\r?\n/);
  check(lines.length===2&&same(lines[0].trim().toLowerCase().split(/\s+/),p.manifest.columns),'Wrong OP result shape or columns');
  const fields=lines[1].trim().split(/\s+/);
  check(fields.length===p.manifest.columns.length&&fields.every(s=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)),'Malformed OP value');
  const row=fields.map(Number); check(row[0]===1&&row.every(Number.isFinite),'Invalid OP result scale/value');
  const names=p.manifest.columns.slice(1,-1),aliases=p.manifest.aliases;
  const voltages=Object.fromEntries(names.map((v,i)=>[Object.keys(aliases).find(n=>'v('+aliases[n]+')'===v),row[i+1]]));
  const sourceBranchA=row.at(-1); const expected=nodal(p.graph);
  check(Object.entries(voltages).every(([n,v])=>Math.abs(v-expected.volts[n])<=1e-9),'Nodal reference mismatch');
  check(Math.abs(sourceBranchA-expected.supplyCurrent)<=1e-10,'Signed branch reference mismatch');
  const result={format:'ohmspire-subcircuit-op-result-v1',approvalDigest:approvedDigest,deckHash:p.manifest.deckHash,engineHash:ENGINE_SHA,engineVersion:VERSION,rawHash:hash(raw),
    state:'DESCRIPTIVE_ONLY',performanceVerdict:'NOT_TESTED',voltages,sourceBranchA,sourceCurrentDirection:'positive current into the positive voltage-source terminal'};
  return {...result,resultDigest:digest(result)};
}
export function verifyResult(plan,approvedDigest,raw,receipt){
  const exact=decodeResult(plan,approvedDigest,raw);
  check(same(exact,receipt),'Corrupted or stale result receipt');
  return exact;
}
export const hashes={hash,digest};
