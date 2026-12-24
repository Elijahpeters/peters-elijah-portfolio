'use strict';
// Experimental coordinator, not a public route. Every variation is a distinct
// admitted schematic and exact AC deck, not a mutable solver state or raw code.
(() => {
 const ac=globalThis.ohmspireAC, clone=structuredClone, stable=ac.stable, digest=ac.digest;
 const check=(p,m)=>{if(!p)throw Error(m);};
 const eq=(a,b)=>stable(a)===stable(b);
 const keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
 const exactInt=(n,lo,hi)=>Number.isSafeInteger(n)&&n>=lo&&n<=hi;
 const version='ohmspire-batch-ac-v1', maxRuns=24, maxRows=3000;
 // Integer nSI values (1e-9 SI units) give canonical decimal quantities without
 // silently rounding graph values. Values below 1 nSI are excluded here.
 const units={resistor:'Ω',capacitor:'F',inductor:'H'};
 function toNano(part){
  const m=part.value.match(/^(\d+)(?:\.(\d+))? ([kmµn]?)(Ω|F|H)$/);
  check(m&&m[4]===units[part.type],'Unsupported sweep quantity');
  const frac=m[2]??'', power=9+({'':0,k:3,m:-3,'µ':-6,n:-9}[m[3]])-frac.length;
  check(power>=-24&&power<=24,'Quantity precision outside batch domain');
  const numerator=BigInt(m[1]+frac);
  const d=10n**BigInt(Math.abs(power));
  check(power>=0||numerator%d===0n,'Fractional nano-SI value outside batch domain');
  const n=power>=0?numerator*d:numerator/d;
  check(n>=1n&&n<=1000000000000000n,'Sweep quantity outside batch domain');
  return Number(n);
 }
 function format(part,n){
  check(exactInt(n,1,1e15),'Invalid sweep value');
  const i=BigInt(n)/1000000000n, f=(BigInt(n)%1000000000n).toString().padStart(9,'0').replace(/0+$/,'');
  const result=i.toString()+(f?'.'+f:'')+' '+units[part.type];
  check(result.length<=24,'Sweep value too precise for graph');
  return result;
 }
 function valueAxes(graph,spec){
  check(keys(spec,['kind','axes','runs','seed','sampleIndex']),'Invalid batch settings');
  check(['sweep','corners','monte-carlo'].includes(spec.kind)&&Array.isArray(spec.axes)&&spec.axes.length>=1&&spec.axes.length<=2,'Unknown batch mode or axes');
  const axes=spec.axes.map(a=>{
   check(keys(a,spec.kind==='sweep'?['ref','values']:['ref','tolerancePpm']),'Invalid axis fields');
   const part=graph.components.find(p=>p.ref===a.ref);
   check(part&&Object.hasOwn(units,part.type),'Only approved passive values can be varied');
   const nominal=toNano(part);
   if(spec.kind==='sweep'){
    check(Array.isArray(a.values)&&a.values.length>=2&&a.values.length<=maxRuns&&a.values.every(v=>exactInt(v,1,1e15)),'Invalid sweep grid');
    check(a.values.every((v,i)=>i===0||v>a.values[i-1]),'Sweep values must be strictly increasing');
   }else{
    check(exactInt(a.tolerancePpm,1,200000),'Tolerance must be 1–200000 ppm');
    // Require a representable endpoint, rather than silently altering tolerance.
    check(BigInt(nominal)*BigInt(a.tolerancePpm)%1000000n===0n,'Tolerance endpoints must be exactly representable');
   }
   return {...clone(a),nominal,part};
  });
  check(new Set(axes.map(a=>a.ref)).size===axes.length,'Duplicate sweep axis');
  check(exactInt(spec.sampleIndex,0,300),'Invalid observation index');
  const endpoint=a=>Number(BigInt(a.nominal)*BigInt(a.tolerancePpm)/1000000n);
  const offsets=axes.map(a=>spec.kind==='sweep'?a.values:[a.nominal-endpoint(a),a.nominal+endpoint(a)]);
  let rows;
  if(spec.kind==='monte-carlo'){
   // Uniform discrete tolerance lattice (up to 1001 integer nano-SI points), experimental seeded xorshift32.
   // Rejection sampling on 32-bit output avoids modulo bias; limit ranges
   // to 1001 evenly indexed bins and report distribution as chosen, not physical statistics.
   check(exactInt(spec.seed,1,0xffffffff)&&exactInt(spec.runs,2,maxRuns),'Invalid Monte Carlo seed or run count');
   let state=spec.seed>>>0;
   function next(){state^=state<<13;state^=state>>>17;state^=state<<5;return state>>>0;}
   function uniform(lo,hi){
    const width=hi-lo, steps=Math.min(width,1000), size=steps+1;check(size>=2,'Empty Monte Carlo interval');
    // xorshift excludes zero; use 1..2^32-1 inclusive with unbiased rejection
    // over that domain. Budget the rejection loop.
    const limit=Math.floor(0xffffffff/size)*size;
    check(limit>0,'Monte Carlo interval too wide');
    for(let i=0;i<64;i++){const n=next()-1;if(n<limit)return lo+Number(BigInt(width)*BigInt(n%size)/BigInt(steps));}
    throw Error('Monte Carlo sampling budget exhausted');
   }
   rows=Array.from({length:spec.runs},()=>offsets.map(([lo,hi])=>uniform(lo,hi)));
  }else{
   check(spec.seed===null&&spec.runs===null,'Seed and run count apply only to Monte Carlo');
   check(offsets.reduce((n,a)=>n*a.length,1)<=maxRuns,'Batch run budget exceeded');
   rows=offsets.reduce((acc,a)=>acc.flatMap(x=>a.map(v=>[...x,v])),[[]]);
  }
  return rows.map((row,i)=>({
   id:i+1,
   values:axes.map((a,j)=>({ref:a.ref,nanoSI:row[j],label:format(a.part,row[j])})),
   graph:{...clone(graph),components:graph.components.map(p=>{const j=axes.findIndex(a=>a.ref===p.ref);return j<0?clone(p):{...clone(p),value:format(p,row[j])};})}
  }));
 }
 function sameGraph(a,b){
  const normalize=g=>({...g,components:g.components.slice().sort((x,y)=>x.ref.localeCompare(y.ref))});
  return eq(normalize(a),normalize(b));
 }
 async function plan(base,analysis,spec,bank,compile){
  check(typeof compile==='function','Missing existing schematic compiler');
  base=clone(base);analysis=clone(analysis);spec=clone(spec);
  const p=await ac.plan(base,analysis,bank);
  const graph=globalThis.createSchematicGraphAdmission(bank).admit(base.project).design;
  const rows=valueAxes(graph,spec);
  check(spec.sampleIndex<p.approval.count&&rows.length*p.approval.count<=maxRows,'Batch total sample budget exceeded');
  const children=[];
  for(const row of rows){
   const candidate=clone(await compile(clone(row.graph)));
   const admitted=globalThis.createSchematicGraphAdmission(bank).admit(candidate.project).design;
   check(sameGraph(admitted,row.graph),'Variation changed an unapproved graph field');
   const child=await ac.plan(candidate,analysis,bank);
   children.push({id:row.id,values:row.values,candidate,analysis:child.approval.analysis,approval:child.approval,deck:child.deck});
  }
  const manifest={version,base:p.approval,analysis:clone(analysis),spec:clone(spec),runCount:children.length,totalRows:children.length*p.approval.count,
   children:children.map(c=>({id:c.id,values:c.values,approval:c.approval}))};
  return {manifest:{...manifest,digest:await digest(stable(manifest))},base,children};
 }
 async function verifyPlan(batch,bank){
  check(keys(batch,['manifest','base','children'])&&Array.isArray(batch.children),'Invalid batch envelope');
  const {manifest:m}=batch;
  check(keys(m,['version','base','analysis','spec','runCount','totalRows','children','digest'])&&m.version===version,'Invalid batch manifest');
  // Re-derive all variations from the original graph and spec once again.
  const p=await ac.plan(batch.base,m.analysis,bank);
  check(eq(p.approval,m.base),'Altered base graph or AC analysis');
  const graph=globalThis.createSchematicGraphAdmission(bank).admit(batch.base.project).design;
  const rows=valueAxes(graph,m.spec);
  check(m.spec.sampleIndex<p.approval.count&&rows.length*p.approval.count<=maxRows&&m.runCount===rows.length&&m.totalRows===rows.length*p.approval.count&&batch.children.length===rows.length,'Batch budget or completeness mismatch');
  const children=[];
  for(const [i,row] of rows.entries()){
   const c=batch.children[i];
   check(keys(c,['id','values','candidate','analysis','approval','deck'])&&c.id===row.id&&eq(c.values,row.values)&&eq(c.analysis,m.analysis),'Altered child identity or parameter');
   const admitted=globalThis.createSchematicGraphAdmission(bank).admit(c.candidate.project).design;
   check(sameGraph(admitted,row.graph),'Altered child graph');
   const q=await ac.plan(c.candidate,c.analysis,bank);
   check(eq(c.approval,q.approval)&&q.deck===c.deck,'Altered child deck or approval');
   children.push({id:c.id,values:c.values,approval:c.approval});
  }
  const {digest:d,...rest}=m;
  check(eq(children,m.children)&&d===await digest(stable(rest)),'Altered batch manifest');
  return clone(batch);
 }
 function request(child,executionId){
  check(exactInt(executionId,1,Math.floor((Number.MAX_SAFE_INTEGER-maxRuns)/maxRuns)),'Missing or invalid batch execution identity');
  return {candidate:child.candidate,analysis:child.analysis,approval:child.approval,runId:executionId*maxRuns+child.id};
 }
 async function result(batch,receipts,bank,executionId){
  batch=await verifyPlan(clone(batch),bank);receipts=clone(receipts);
  check(Array.isArray(receipts)&&receipts.length===batch.children.length,'Missing child plot');
  const plots=[];
  for(const [i,child] of batch.children.entries()){
   const receipt=await ac.accept(request(child,executionId),receipts[i],bank);
   plots.push({id:child.id,values:child.values,receipt});
  }
  const points=plots.map(p=>({id:p.id,values:p.values,...p.receipt.data[batch.manifest.spec.sampleIndex]}));
  const magnitudes=points.map(p=>p.magnitude);
  const min=Math.min(...magnitudes),max=Math.max(...magnitudes);
  // Histogram is descriptive of sampled points only. Not a probability or a
  // proof of global extrema; no pass/fail yield is claimed.
  const buckets=Array(5).fill(0);
  for(const n of magnitudes)buckets[max===min?0:Math.min(4,Math.floor(5*(n-min)/(max-min)))]++;
  const body={format:'ohmspire-batch-plots-v1',batchDigest:batch.manifest.digest,executionId,plots,
   summary:{sampleIndex:batch.manifest.spec.sampleIndex,frequencyHz:points[0].frequencyHz,points,min,max,mean:magnitudes.reduce((a,b)=>a+b,0)/magnitudes.length,
   histogram:{min,max,buckets},meaning:'SAMPLED_DESCRIPTIVE_ONLY'},
   performanceVerdict:'NOT_TESTED'};
  return {...body,digest:await digest(stable(body))};
 }
 async function accept(batch,saved,bank,executionId){
  check(saved&&Array.isArray(saved.plots),'Invalid batch result');
  const computed=await result(batch,saved.plots.map(p=>p.receipt),bank,executionId);
  check(eq(computed,saved),'Altered batch result');
  return computed;
 }
 // Lifecycle adapter: actual gate and worker must be supplied by trusted Studio.
 // Gate is called on EVERY child at approval/run/accept; caller must guard base
 // revision during edits. The runner must terminate its worker on abort.
 async function execute(batch,{bank,gate,approvedDigest,currentRevision,run,executionId,signal,onProgress=()=>{}}){
  batch=await verifyPlan(clone(batch),bank);
  check(typeof gate==='function'&&typeof run==='function'&&typeof currentRevision==='function','Missing trusted run callbacks');
  check(approvedDigest===batch.manifest.digest,'Batch approval missing or stale');
  request(batch.children[0],executionId);
  const current=()=>check(!signal?.aborted&&currentRevision()===batch.manifest.base.revision,'Batch cancelled or stale');
  const gateCheck=async(candidate,approval)=>{current();const v=await gate(candidate);current();check(v?.revision===approval.revision,'Schematic integrity failed');};
  await gateCheck(batch.base,batch.manifest.base);
  // Verify all admitted child schematics before starting any run.
  for(const c of batch.children)await gateCheck(c.candidate,c.approval);
  const receipts=[];
  for(const c of batch.children){
   current();await gateCheck(c.candidate,c.approval);
   const r=await run(request(c,executionId),signal);current();
   const verified=await ac.accept(request(c,executionId),r,bank);
   await gateCheck(c.candidate,c.approval);
   receipts.push(verified);onProgress(receipts.length,batch.children.length);
  }
  current();const complete=await result(batch,receipts,bank,executionId);current();return complete;
 }
 // Stateful trusted-browser entry point. The low-level execute/accept primitives
 // do not issue actual approvals and must not be exposed as Studio actions.
 let sequence=0;
 function createSession({bank,gate,currentRevision,run}){
  check(typeof gate==='function'&&typeof currentRevision==='function'&&typeof run==='function','Missing batch session callbacks');
  let generation=0,approved=null,active=null,saved=null;
  function invalidate(){generation++;approved=null;saved=null;active?.abort();}
  async function approve(shown,expectedDigest){
   const copy=clone(shown);invalidate();const g=generation;
   const p=await verifyPlan(copy,bank);
   check(p.manifest.digest===expectedDigest&&currentRevision()===p.manifest.base.revision&&g===generation,'Stale or altered displayed batch');
   const candidates=[{candidate:p.base,approval:p.manifest.base},...p.children];
   for(const c of candidates){const v=await gate(c.candidate);check(v?.revision===c.approval.revision&&currentRevision()===p.manifest.base.revision&&g===generation,'Batch approval invalidated');}
   approved=p;return clone(p.manifest);
  }
  async function simulate(onProgress=()=>{}){
   check(approved&&!active,'No approved batch or run already active');
   const p=approved,g=generation,controller=new AbortController();
   active=controller;saved=null;
   try{
    const executionId=++sequence;request(p.children[0],executionId);
    const output=await execute(p,{bank,gate,approvedDigest:p.manifest.digest,currentRevision,run,executionId,signal:controller.signal,onProgress});
    check(g===generation&&approved===p&&active===controller&&!controller.signal.aborted,'Stale batch simulation');
    saved={p,output,executionId};return clone(output);
   }finally{if(active===controller)active=null;}
  }
  async function exportResult(){
   const x=saved,g=generation;
   check(x&&approved===x.p&&currentRevision()===x.p.manifest.base.revision,'No current batch result');
   for(const c of [{candidate:x.p.base,approval:x.p.manifest.base},...x.p.children]){
    const v=await gate(c.candidate);
    check(v?.revision===c.approval.revision&&g===generation&&saved===x&&currentRevision()===x.p.manifest.base.revision,'Stale batch export');
   }
   const verified=await accept(x.p,x.output,bank,x.executionId);
   check(g===generation&&saved===x&&currentRevision()===x.p.manifest.base.revision,'Stale batch export');
   return clone({plan:x.p,result:verified});
  }
  return Object.freeze({approve,simulate,invalidate,exportResult});
 }
 globalThis.ohmspireBatch=Object.freeze({version,plan,verifyPlan,request,result,accept,execute,createSession});
})();
