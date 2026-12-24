'use strict';
// Isolated experiment; not loaded by any public product route.
// Genuine ngspice operating point / nested DC sweep, ideal grounded resistive circuits.
(()=>{
 const policy='grounded-ideal-resistive-dc-v1',compilerVersion='ohmspire-dc-compiler-v1',
  numericPolicy='dc-resistive-nodal-crosscheck-v1',format='ohmspire-dc-result-v1',
  engineHash='82a58eb5fc62c021bb5195ccde95ef0bdd4adc25923dc99e7aafbc67e909e018',version='ngspice-47';
 const enc=new TextEncoder(),assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 const dense=x=>Array.isArray(x)&&Object.keys(x).length===x.length&&Array.from({length:x.length},(_,i)=>Object.hasOwn(x,i)).every(Boolean);
 const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const keys=(x,required)=>plain(x)&&Object.keys(x).length===required.length&&required.every(k=>Object.hasOwn(x,k));
 const stable=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
 const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof x==='string'?enc.encode(x):x)),b=>b.toString(16).padStart(2,'0')).join('');
 const eq=(a,b)=>stable(a)===stable(b);
 const identifier=x=>typeof x==='string'&&/^[A-Z][A-Z0-9_]{0,23}$/.test(x)&&x!=='SCHEMATIC_RETURN';
 const bounded=(x,a,b)=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
 // Sweep settings are exact integer ticks, not decimal floats rounded on ingress.
 // We expose units explicitly; V=mV ticks, R=ohm ticks, T=degC ticks.
 const axisSpec={voltage:{unit:'mV',min:-24000,max:24000,scale:1e-3,name:'v-sweep',type:'vdc'},
  resistance:{unit:'ohm',min:100,max:100000,scale:1,name:'res-sweep',type:'resistor'},
  temperature:{unit:'degC',min:-40,max:85,scale:1,name:'temp-sweep',type:null}};
 const solverPolicy={nominalTemperatureC:27,reltol:1e-6,abstol:1e-12,vntol:1e-9,model:'ideal-resistors-zero-temperature-coefficients; ideal-independent-DC-voltage-sources'};
 const scales={'':1,k:1e3,m:1e-3,'µ':1e-6,n:1e-9};
 function parseValue(p){
  const m=p.value.match(p.type==='resistor'?/^(\d+(?:\.\d+)?) ([kmµn]?)Ω$/:/^(\d+(?:\.\d+)?) ([kmµn]?)V$/);
  assert(m&&p.ref.toUpperCase().startsWith(p.type==='resistor'?'R':'V'),'Invalid value or designator');
  const n=Number(m[1])*scales[m[2]];
  assert(p.type==='resistor'?bounded(n,100,100000):bounded(n,0,24),'Component outside DC experiment limits');
  return n;
 }
 function checkDomain(graph,a){
  assert(graph.schema===1&&graph.mode==='schematic-only'&&!Object.hasOwn(graph,'transientStopUs'),'Conflicting graph analysis mode');
  assert(Array.isArray(graph.components)&&graph.components.length>=3&&graph.components.length<=15,'DC component budget exceeded');
  const nodes=new Set(['0']),sourceNodes=new Set(),parts=[];let grounds=0;
  for(const p of graph.components){
   assert(keys(p,['ref','type','value','pins']),'Unexpected model or parameter');
   if(p.type==='ground'){assert(eq(p.pins,{REF:'0'})&&p.value==='0 V','Invalid ground');grounds++;continue;}
   assert(p.type==='resistor'||p.type==='vdc','Only ideal resistors and DC voltage sources are supported');
   assert(keys(p.pins,p.type==='vdc'?['P','N']:['one','two']),'Invalid terminal identities');
   const [pos,neg]=p.type==='vdc'?[p.pins.P,p.pins.N]:[p.pins.one,p.pins.two];
   assert(pos!==neg&&[pos,neg].every(n=>n==='0'||identifier(n)),'Invalid or shorted DC terminal');
   nodes.add(pos);nodes.add(neg);
   if(p.type==='vdc'){
    assert(pos==='0'||neg==='0','Floating source is outside domain');
    const n=pos==='0'?neg:pos;assert(!sourceNodes.has(n),'Conflicting ideal voltage sources');sourceNodes.add(n);
   }
   parts.push({ref:p.ref,type:p.type,pos,neg,value:parseValue(p)});
  }
  assert(grounds===1&&sourceNodes.size>=1&&sourceNodes.size<=4&&nodes.size<=9&&parts.filter(p=>p.type==='resistor').length>=1&&parts.filter(p=>p.type==='resistor').length<=10,'Invalid source, node or resistor budget');
  const reachable=new Set(['0',...sourceNodes]);
  for(let z=0;z<nodes.size;z++)for(const p of parts.filter(p=>p.type==='resistor')){
   if(reachable.has(p.pos)||reachable.has(p.neg)){reachable.add(p.pos);reachable.add(p.neg);}
  }
  assert(reachable.size===nodes.size,'Floating DC island');
  const ordered=parts.sort((x,y)=>x.ref<y.ref?-1:1),defined=normalize(a,ordered);
  return {analysis:defined.analysis,axes:defined.axes,count:defined.count,parts:ordered,nodes:[...nodes].filter(x=>x!=='0').sort()};
 }
 function normalize(a,parts){
  assert(plain(a)&&['op','dc'].includes(a.mode),'DC mode must be op or dc');
  assert(keys(a,a.mode==='op'?['mode','temperatureC']:['mode','temperatureC','axes']),'Invalid DC analysis fields');
  assert(Number.isSafeInteger(a.temperatureC)&&bounded(a.temperatureC,-40,85),'Invalid integer base temperature');
  if(a.mode==='op')return {analysis:structuredClone(a),axes:[],count:1};
  assert(Array.isArray(a.axes)&&a.axes.length>=1&&a.axes.length<=2&&dense(a.axes),'Specify one or two sweep axes');
  const named=new Set(),axes=a.axes.map((x,i)=>{
   assert(keys(x,['kind','ref','unit','start','stop','step'])&&Object.hasOwn(axisSpec,x.kind),'Unknown or malformed sweep axis');
   const s=axisSpec[x.kind];
   assert(x.unit===s.unit&&[x.start,x.stop,x.step].every(Number.isSafeInteger),'Axis units or integer ticks invalid');
   assert(bounded(x.start,s.min,s.max)&&bounded(x.stop,s.min,s.max)&&x.stop>x.start&&x.step>0&&(x.stop-x.start)%x.step===0,'Sweep grid must be exact, increasing and in domain');
   const count=(x.stop-x.start)/x.step+1;assert(count<=101,'Sweep axis exceeds 101 points');
   if(x.kind==='temperature'){
    // Native wrdata only supplies the inner scale. Since ideal zero-TC circuits
    // cannot independently observe outer temperature, reject it in that position.
    assert(x.ref===null&&i===0,'Temperature sweep permitted on inner axis only');
   }else{
    assert(typeof x.ref==='string'&&parts.some(p=>p.ref===x.ref&&p.type===s.type),'Sweep references unknown or wrong component kind');
    assert(!named.has(x.ref),'Same component cannot be swept twice');named.add(x.ref);
   }
   return {...x,count,scale:s.scale,nativeScale:s.name};
  });
  const count=axes.reduce((n,x)=>n*x.count,1);assert(count<=401,'Nested sweep exceeds 401 points');
  return {analysis:structuredClone(a),axes,count};
 }
 function aliases(d){
  let r=0,v=0;
  return {netMap:Object.fromEntries(d.nodes.map((n,i)=>[n,'n'+(i+1)])),
   elementMap:Object.fromEntries(d.parts.map(p=>[p.ref,p.type==='resistor'?'R'+(++r):'V'+(++v)]))};
 }
 async function plan(candidate,analysis,bank){
  assert(keys(candidate,['svg','project'])&&typeof candidate.svg==='string'&&enc.encode(candidate.svg).length<=180000,'Missing schematic candidate');
  const c=structuredClone(candidate);
  const {design}=globalThis.createSchematicGraphAdmission(bank).admit(c.project);
  const domain=checkDomain(design,structuredClone(analysis));
  const {parts,nodes,axes,count}=domain,{netMap,elementMap}=aliases(domain),net=n=>n==='0'?'0':netMap[n];
  const lines=['Ohmspire ideal resistive DC v1',...parts.map(p=>elementMap[p.ref]+' '+net(p.pos)+' '+net(p.neg)+' '+(p.type==='vdc'?'DC ':'')+p.value.toString()+(p.type==='resistor'?' tc1=0 tc2=0':'')),
   '.temp '+domain.analysis.temperatureC,
   '.options tnom='+solverPolicy.nominalTemperatureC+' reltol='+solverPolicy.reltol+' abstol='+solverPolicy.abstol+' vntol='+solverPolicy.vntol,
   '.control','set wr_singlescale','set wr_vecnames','option numdgt=16'];
  const rSave=parts.filter(p=>p.type==='resistor').flatMap(p=>['@'+elementMap[p.ref].toLowerCase()+'[i]','@'+elementMap[p.ref].toLowerCase()+'[resistance]']);
  lines.push('save all '+rSave.join(' '));
  if(domain.analysis.mode==='op')lines.push('op','let op_point = 0','setscale op_point');
  else lines.push('dc '+axes.map(x=>[x.kind==='temperature'?'temp':elementMap[x.ref],x.start*x.scale,x.stop*x.scale,x.step*x.scale].join(' ')).join(' '));
  const observations=[];
  nodes.forEach((n,i)=>{const name='vo'+(i+1);lines.push('let '+name+' = v('+net(n)+')');observations.push({name,kind:'node-voltage',net:n,unit:'V',reference:'0'});});
  parts.forEach((p,i)=>{
   const id=elementMap[p.ref].toLowerCase(),name='cur'+(i+1),expr=p.type==='vdc'?'i('+id+')':'@'+id+'[i]';
   lines.push('let '+name+' = '+expr);observations.push({name,kind:'branch-current',ref:p.ref,from:p.pos,to:p.neg,unit:'A'});
   if(p.type==='resistor'){const rn='res'+(i+1);lines.push('let '+rn+' = @'+id+'[resistance]');observations.push({name:rn,kind:'effective-resistance',ref:p.ref,unit:'ohm'});}
  });
  lines.push('wrdata /dc.dat '+observations.map(x=>x.name).join(' '),'.endc','.end','');
  const deck=lines.join('\n');
  const manifest={policy,compilerVersion,numericPolicy,engineHash,version,solverPolicy:structuredClone(solverPolicy),
   revision:await digest(stable({project:c.project,svg:c.svg,model:null,deck:null})),
   graphHash:await digest(stable(design)),symbolPolicyHash:await digest(stable(bank)),analysis:domain.analysis,
   deckHash:await digest(deck),netMap,elementMap,observations,columns:[axes.length?axes[0].nativeScale:'op_point',...observations.map(x=>x.name)],count};
  return {candidate:c,domain,deck,approval:{...manifest,digest:await digest(stable(manifest))}};
 }
 function decodeTable(raw,approval){
  assert(typeof raw==='string'&&enc.encode(raw).length>0&&enc.encode(raw).length<=1048576,'DC table exceeds byte budget');
  const [header,...rows]=raw.trim().split(/\r?\n/);
  assert(eq(header.trim().toLowerCase().split(/\s+/),approval.columns)&&rows.length===approval.count,'Incorrect DC columns or row count');
  return rows.map(row=>{const fields=row.trim().split(/\s+/);assert(fields.length===approval.columns.length,'Malformed DC row width');
   return fields.map(x=>{assert(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(x),'Malformed DC number');const n=Number(x);assert(Number.isFinite(n),'Nonfinite DC number');return n;});});
 }
 function expectedAxes(axes,i){
  return axes.map((a,j)=>{const index=j===0?i%a.count:Math.floor(i/axes[0].count);
   return {kind:a.kind,ref:a.ref,unit:a.unit,ticks:a.start+index*a.step,si:(a.start+index*a.step)*a.scale};});
 }
 // Independent nodal reference in the original graph domain. Fixed source nodes,
 // positive conductances, row scaling, bounded pivot. Not a global error certificate.
 function nodal(d,values){
  const fixed=new Map([['0',0]]);
  for(const p of d.parts.filter(p=>p.type==='vdc'))fixed.set(p.pos==='0'?p.neg:p.pos,(p.pos==='0'?-1:1)*values.get(p.ref));
  const unknown=d.nodes.filter(n=>!fixed.has(n)),n=unknown.length,m=unknown.map(()=>Array(n+1).fill(0));
  for(const p of d.parts.filter(p=>p.type==='resistor')){
   const g=1/values.get(p.ref);
   for(const [v,w] of [[p.pos,p.neg],[p.neg,p.pos]]){const i=unknown.indexOf(v);if(i<0)continue;const j=unknown.indexOf(w);
    m[i][i]+=g;if(j>=0)m[i][j]-=g;else m[i][n]+=g*fixed.get(w);}
  }
  for(const row of m){const scale=Math.max(...row.slice(0,n).map(Math.abs));
   assert(scale>0&&Number.isFinite(scale),'Singular nodal reference');for(let k=0;k<=n;k++)row[k]/=scale;}
  for(let k=0;k<n;k++){
   let pivot=k;for(let i=k+1;i<n;i++)if(Math.abs(m[i][k])>Math.abs(m[pivot][k]))pivot=i;
   assert(Math.abs(m[pivot][k])>1e-8,'Ill-conditioned nodal reference');[m[k],m[pivot]]=[m[pivot],m[k]];
   for(let i=k+1;i<n;i++){const f=m[i][k]/m[k][k];for(let j=k;j<=n;j++)m[i][j]-=f*m[k][j];}
  }
  const result=Array(n);
  for(let i=n-1;i>=0;i--){let rhs=m[i][n];for(let j=i+1;j<n;j++)rhs-=m[i][j]*result[j];result[i]=rhs/m[i][i];assert(Number.isFinite(result[i]),'Nonfinite nodal reference');}
  return new Map([...fixed,...unknown.map((k,i)=>[k,result[i]])]);
 }
 const close=(actual,expected,abs,rel)=>Number.isFinite(actual)&&Number.isFinite(expected)&&Math.abs(actual-expected)<=abs+rel*Math.abs(expected);
 function validateTable(table,p){
  const {approval:a,domain:d}=p;
  assert(Array.isArray(table)&&table.length===a.count&&dense(table),'Incomplete DC result');
  let maxVoltageError=0,maxCurrentError=0,maxKclResidual=0,maxPowerResidualW=0;
  const data=table.map((row,i)=>{
   assert(Array.isArray(row)&&row.length===a.columns.length&&dense(row)&&row.every(Number.isFinite),'Invalid DC row');
   const axes=expectedAxes(d.axes,i);
   assert(close(row[0],axes[0]?.si??0,1e-9,1e-10),'Wrong, repeated or missing native sweep coordinate');
   const values=new Map(d.parts.map(x=>[x.ref,x.value]));for(const axis of axes)if(axis.ref!==null)values.set(axis.ref,axis.si);
   const volts=new Map([['0',0]]),currents=new Map(),resistances=new Map();
   a.observations.forEach((o,k)=>{const value=row[k+1];if(o.kind==='node-voltage')volts.set(o.net,value);else if(o.kind==='branch-current')currents.set(o.ref,value);else resistances.set(o.ref,value);});
   assert([...volts.values()].every(v=>Math.abs(v)<=24.000001),'Voltage outside bounded domain');
   const reference=nodal(d,values);
   for(const [n,v] of reference){maxVoltageError=Math.max(maxVoltageError,Math.abs(v-volts.get(n)));assert(close(volts.get(n),v,1e-8,1e-8),'Independent DC nodal voltage mismatch');}
   const sums=new Map([...volts.keys()].map(n=>[n,0])),magnitudes=new Map(sums);
   const refSums=new Map(sums),power=[];
   for(const part of d.parts.filter(x=>x.type==='resistor')){
    const effective=resistances.get(part.ref);assert(close(effective,values.get(part.ref),1e-8,1e-9),'Effective resistance / outer axis mismatch');
    const expected=(reference.get(part.pos)-reference.get(part.neg))/values.get(part.ref);
    const actual=currents.get(part.ref);maxCurrentError=Math.max(maxCurrentError,Math.abs(actual-expected));
    assert(close(actual,expected,1e-10,1e-8),'Independent resistor current mismatch');
    refSums.set(part.pos,refSums.get(part.pos)+expected);refSums.set(part.neg,refSums.get(part.neg)-expected);
   }
   for(const part of d.parts){
    const dv=volts.get(part.pos)-volts.get(part.neg),current=currents.get(part.ref);
    assert(Math.abs(current)<=5,'Current outside bounded domain');
    if(part.type==='vdc'){
     assert(close(dv,values.get(part.ref),1e-8,1e-8),'Source value or polarity mismatch');
     const expected=(part.pos==='0'?1:-1)*refSums.get(part.pos==='0'?part.neg:part.pos);
     maxCurrentError=Math.max(maxCurrentError,Math.abs(current-expected));
     assert(close(current,expected,1e-10,1e-8),'Independent signed source current mismatch');
    }
    sums.set(part.pos,sums.get(part.pos)+current);sums.set(part.neg,sums.get(part.neg)-current);
    magnitudes.set(part.pos,magnitudes.get(part.pos)+Math.abs(current));magnitudes.set(part.neg,magnitudes.get(part.neg)+Math.abs(current));
    power.push({ref:part.ref,type:part.type,from:part.pos,to:part.neg,voltageV:dv,currentA:current,powerAbsorbedW:dv*current,...(part.type==='resistor'?{effectiveResistanceOhm:resistances.get(part.ref)}:{})});
   }
   for(const [n,residual] of sums){maxKclResidual=Math.max(maxKclResidual,Math.abs(residual));assert(Math.abs(residual)<=1e-10+1e-8*magnitudes.get(n),'DC KCL check failed');}
   const powerResidual=power.reduce((s,x)=>s+x.powerAbsorbedW,0);maxPowerResidualW=Math.max(maxPowerResidualW,Math.abs(powerResidual));
   assert(Math.abs(powerResidual)<=1e-9+1e-8*power.reduce((s,x)=>s+Math.abs(x.powerAbsorbedW),0),'DC power balance failed');
   return {coordinates:axes.map(({kind,ref,unit,ticks})=>({kind,ref,unit,value:ticks})),temperatureC:axes.find(x=>x.kind==='temperature')?.ticks??d.analysis.temperatureC,
    nodeVoltagesV:Object.fromEntries(volts),devices:power};
  });
  return {data,maxVoltageError,maxCurrentError,maxKclResidual,maxPowerResidualW};
 }
 async function verifyRequest(request,bank){
  assert(keys(request,['candidate','analysis','approval','runId'])&&Number.isSafeInteger(request.runId)&&request.runId>0,'Invalid DC run identity');
  const p=await plan(request.candidate,request.analysis,bank);
  assert(eq(p.approval,request.approval),'DC approval or deck binding changed');return p;
 }
 async function receipt(request,table,bank){
  request=structuredClone(request);table=structuredClone(table);
  const p=await verifyRequest(request,bank),verified=validateTable(table,p);
  return {format,runId:request.runId,approval:p.approval,table,tableHash:await digest(stable(table)),...verified,status:'DESCRIPTIVE_ONLY',performanceVerdict:'NOT_TESTED'};
 }
 async function accept(request,result,bank){
  request=structuredClone(request);result=structuredClone(result);
  assert(result&&result.format===format&&result.runId===request.runId,'Wrong or stale DC result identity');
  const recomputed=await receipt(request,result.table,bank);
  assert(eq(result,recomputed),'Altered DC receipt or derived results');return structuredClone(recomputed);
 }
 function csv(result){
  const axes=result.approval.analysis.axes??[],obs=result.approval.observations;
  const cols=[...axes.map(x=>'sweep:'+x.kind+':'+(x.ref??'temperature')+':'+x.unit),'temperatureC',
   ...obs.filter(o=>o.kind==='node-voltage').map(o=>'nodeVoltage:'+o.net+':V'),
   ...result.data[0].devices.flatMap(x=>['deviceVoltage:'+x.ref+':V','deviceCurrent:'+x.ref+':A','devicePowerAbsorbed:'+x.ref+':W',...(x.type==='resistor'?['deviceResistance:'+x.ref+':ohm']:[])])];
  const rows=result.data.map(x=>[...x.coordinates.map(a=>a.value),x.temperatureC,
   ...obs.filter(o=>o.kind==='node-voltage').map(o=>x.nodeVoltagesV[o.net]),
   ...x.devices.flatMap(d=>[d.voltageV,d.currentA,d.powerAbsorbedW,...(d.type==='resistor'?[d.effectiveResistanceOhm]:[])])]);
  return [cols.join(','),...rows.map(r=>r.join(',')),''].join('\n');
 }
 globalThis.ohmspireDC=Object.freeze({plan,verifyRequest,decodeTable,receipt,accept,csv,digest,stable,policy,engineHash,version});
})();
