'use strict';
// Review-only backend integration: one approval/session over the current Studio
// schematic, never fixture data. No API calls, arbitrary decks or qualified
// mandatory engineering performance claims.
(() => {
 const clone=structuredClone, check=(ok,message)=>{if(!ok)throw Error(message)};
 globalThis.createStudioAnalysisBridge=function({gate,current,bank,compile,workerFactory,metricProvider,onState=()=>{},timeoutMs=10000,totalMs=90000}){
  check(typeof gate?.verify==='function'&&typeof current==='function'&&bank&&typeof workerFactory==='function','Missing Studio integrity dependencies');
  check(Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=10000&&Number.isSafeInteger(totalMs)&&totalMs>=timeoutMs&&totalMs<=90000,'Invalid analysis budget');
  const ac=globalThis.ohmspireAC,dc=globalThis.ohmspireDC,extra=globalThis.ohmspireExtra,batch=globalThis.ohmspireBatch,repro=globalThis.ohmspireRepro;
  const stable=ac.stable,digest=ac.digest;
  const eq=(a,b)=>stable(a)===stable(b),candidate=row=>({svg:row.svg,project:clone(row.project)});
  const modes=Object.freeze(['tran','op','ac','dc','monte-carlo','sweep','corners','tf','four','noise','pz','sens','temperature']);
  const batchModes=new Set(['monte-carlo','sweep','corners']);
  const profile=mode=>mode==='ac'?ac:mode==='op'||mode==='dc'?dc:extra;
  const workerMode=mode=>mode==='tran'?'repro':mode==='ac'?'ac':mode==='op'||mode==='dc'?'dc':'extra';
  let serial=0,revisionEpoch=0,job=null,prepared=null,approved=null,saved=null,phase='empty';
  function emit(next,message='',progress=null){
   phase=next;onState(clone({phase,message,progress,revision:current()?.revision??null,
    planDigest:prepared?.digest??null,reviewId:prepared?.reviewId??null,runId:saved?.runId??null}));
  }
  function invalidate(reason='Circuit or analysis changed'){
   revisionEpoch++;job?.abort();job=null;prepared=approved=saved=null;emit('stale',reason);
  }
  function live(row,c,g,signal){
   check(g===revisionEpoch&&!signal?.aborted&&current()===row&&row?.revision&&eq(candidate(row),c),'Analysis is stale or cancelled');
  }
  async function gateCheck(row,c,g,signal){
   live(row,c,g,signal);const checked=await gate.verify(clone(c));live(row,c,g,signal);
   check(checked?.revision===row.revision,'Current schematic failed independent integrity gate');
  }
  async function checkChild(c,approval,row,base,g,signal){
   live(row,base,g,signal);const checked=await gate.verify(clone(c));live(row,base,g,signal);
   check(checked?.revision===approval.revision,'Variation failed independent schematic integrity gate');
  }
  const start=()=>{
   check(!job,'Another analysis operation is active');
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),totalMs);
   job=controller;
   return {controller,signal:controller.signal,finish(){clearTimeout(timer);if(job===controller)job=null;}};
  };
  // Hash raw bytes and check their decoded values against the independently
  // recomputed receipt. No raw diagnostic is used to replace a missing result.
  async function artifact(engine,req,reply){
   const receipt=await engine.accept(req,clone(reply.result),bank);
   const plan=await engine.verifyRequest(req,bank);
   const raw=engine===extra?receipt.raw:reply.diagnostic?.rawDat;
   const log=engine===extra?receipt.log:reply.diagnostic?.log;
   check(typeof raw==='string'&&raw.length>0&&raw.length<=1048576&&Array.isArray(log)&&log.length>0&&log.length<=200&&log.every(x=>typeof x==='string'&&x.length<=1024),'Missing or invalid raw solver evidence');
   if(engine!==extra){
    check(eq(engine.decodeTable(raw,plan.approval),receipt.table),'Raw solver table does not match accepted receipt');
    check(log.some(x=>x.includes(engine.version))&&!log.some(x=>/(error:|singular matrix|dynamic gmin stepping|true gmin stepping|source stepping|simulation interrupted|no convergence|timestep too small|no such vector|can't evaluate)/i.test(x)),'Solver log reports failure');
    check(!log.some(x=>/warning/i.test(x)&&x!=="stderr Warning: can't find the initialization file spinit."),'Unexpected solver warning');
   }
   const timing={solveMs:reply.diagnostic?.solveMs,heapBytes:reply.diagnostic?.heapBytes};
   check(Number.isFinite(timing.solveMs)&&timing.solveMs>=0&&Number.isSafeInteger(timing.heapBytes)&&timing.heapBytes>0,'Missing solver resource evidence');
   return {request:clone(req),deck:plan.deck,deckHash:plan.approval.deckHash,raw,rawHash:await digest(raw),log,logHash:await digest(stable(log)),receipt,timing};
  }
  function callWorker(mode,request,signal){
   check(!signal.aborted,'Analysis cancelled');
   return new Promise((resolve,reject)=>{
    let worker,timer,done=false,started=false;
    const finish=(err,value)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);worker?.terminate();err?reject(err):resolve(value);};
    const abort=()=>finish(Error('Analysis cancelled or deadline exceeded'));
    try{
     worker=workerFactory(workerMode(mode));
     signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return;}
     timer=setTimeout(()=>finish(Error('Solver timed out')),timeoutMs);
     worker.onerror=()=>finish(Error('Solver worker failed'));
     worker.onmessageerror=()=>finish(Error('Unreadable solver response'));
     worker.onmessage=({data})=>{
      if(done)return;
      if(data?.error||data?.fatal){finish(Error(String(data.error??data.fatal).slice(0,200)));return;}
      if(!started&&data?.ready===true){started=true;try{worker.postMessage(clone(request));}catch(e){finish(e);}return;}
      if(!started||(mode==='tran'?(!data?.bundle||data.runId!==request.runId):(!data?.result||data.result.runId!==request.runId))){finish(Error('Wrong solver run identity'));return;}
      finish(null,clone(data));
     };
    }catch(e){finish(e);}
   });
  }
  async function verifyPlan(p,row,g,signal){
   await gateCheck(row,p.base,g,signal);
   if(batchModes.has(p.mode)){
    const b=await batch.verifyPlan(p.batch,bank);
    check(b.manifest.digest===p.digest,'Altered batch plan');
    for(const c of b.children)await checkChild(c.candidate,c.approval,row,p.base,g,signal);
   }else if(p.mode==='tran'){
    const v=await repro.plan(p.base,bank);
    check(eq(v.approval,p.approval)&&eq(v.decks,p.decks)&&v.approval.digest===p.digest,'Altered transient plan');
   }else{
    const v=await profile(p.mode).plan(p.base,p.settings,bank);
    check(eq(v.approval,p.approval)&&v.deck===p.deck&&v.approval.digest===p.digest,'Altered analysis plan');
   }
   live(row,p.base,g,signal);
  }
  const publicPlan=p=>batchModes.has(p.mode)?
   {mode:p.mode,revision:p.row.revision,digest:p.digest,reviewId:p.reviewId,settings:clone(p.settings),manifest:clone(p.batch.manifest),
    decks:p.batch.children.map(c=>({id:c.id,values:clone(c.values),revision:c.approval.revision,deck:c.deck,deckHash:c.approval.deckHash}))}:
   {mode:p.mode,revision:p.row.revision,digest:p.digest,reviewId:p.reviewId,settings:clone(p.settings),manifest:clone(p.approval),decks:p.mode==='tran'?
    ['main','probe'].filter(side=>p.decks[side]!==null).map(side=>({id:side,revision:p.row.revision,deck:p.decks[side],deckHash:p.approval[side].deckSha256})):
    [{id:1,revision:p.row.revision,deck:p.deck,deckHash:p.approval.deckHash}]};
  async function propose(settings){
   settings=clone(settings);invalidate('New analysis requested');
   const row=current();check(row?.revision,'Approve a checked Studio circuit first');
   check(settings&&modes.includes(settings.mode),'Unsupported analysis mode');
   const base=candidate(row),g=revisionEpoch,op=start();
   emit('planning','Checking the approved schematic and analysis settings');
   try{
    await gateCheck(row,base,g,op.signal);
    let p;
    if(batchModes.has(settings.mode)){
     check(typeof compile==='function'&&Object.keys(settings).length===3&&settings.analysis?.mode==='ac'&&settings.spec?.kind===settings.mode,'Invalid batch AC settings');
     const b=await batch.plan(base,settings.analysis,settings.spec,bank,async graph=>{
      live(row,base,g,op.signal);const c=await compile(clone(graph),op.signal,clone(base));
      live(row,base,g,op.signal);return clone(c);
     });
     p={mode:settings.mode,reviewId:g,settings,row,base,batch:b,digest:b.manifest.digest};
    }else if(settings.mode==='tran'){
     check(Object.keys(settings).length===1,'Transient timing and parts must be approved in the Studio circuit itself');
     const v=await repro.plan(base,bank);
     p={mode:'tran',reviewId:g,settings,row,base,approval:v.approval,decks:v.decks,digest:v.approval.digest};
    }else{
     const v=await profile(settings.mode).plan(base,settings,bank);
     p={mode:settings.mode,reviewId:g,settings,row,base,approval:v.approval,deck:v.deck,digest:v.approval.digest};
    }
    await verifyPlan(p,row,g,op.signal);prepared=p;emit('review','Review the exact analysis settings and deck before approval');
    return publicPlan(p);
   }catch(e){if(g===revisionEpoch){prepared=approved=saved=null;emit('failed',String(e.message));}throw e;}
   finally{op.finish();}
  }
  async function approve(shown){
   shown=clone(shown);const p=prepared;
   check(p&&phase==='review'&&shown&&Object.keys(shown).length===2&&shown.digest===p.digest&&shown.reviewId===p.reviewId,'No matching reviewed analysis');
   const g=revisionEpoch,op=start();
   try{await verifyPlan(p,p.row,g,op.signal);approved=p;emit('approved','Analysis approved');return publicPlan(p);}
   catch(e){if(g===revisionEpoch){prepared=approved=saved=null;emit('failed',String(e.message));}throw e;}finally{op.finish();}
  }
  function tranArtifacts(bundle,diagnostic){
   return ['main','probe'].filter(side=>bundle.decks[side]!==null).map(side=>{
    const t=diagnostic[side],out=bundle.outputs[side],r=bundle.receipt.outputs[side];
    check(t&&Number.isFinite(t.elapsedMs)&&t.elapsedMs>=0&&Number.isSafeInteger(t.heapBytes)&&t.heapBytes>0,'Missing transient solver resource evidence');
    return {id:side,request:clone(bundle.request),deck:bundle.decks[side],deckHash:bundle.request.approval[side].deckSha256,
     raw:out.raw,rawHash:r.rawSha256,log:out.solverLog,logHash:r.logSha256,timing:clone(t)};
   });
  }
  async function simulate(){
   const p=approved;check(p&&prepared===p&&(phase==='approved'||phase==='completed'||phase==='failed'),'Approve the analysis before simulation');
   const g=revisionEpoch,op=start(),runId=++serial;check(Number.isSafeInteger(runId),'Run identity exhausted');
   saved=null;emit('running','Verifying analysis before running',null);
   const artifacts=[],startedAt=new Date().toISOString();
   try{
    await verifyPlan(p,p.row,g,op.signal);
    let result;
    if(batchModes.has(p.mode)){
     const receipts=[];
     for(const c of p.batch.children){
      await checkChild(c.candidate,c.approval,p.row,p.base,g,op.signal);
      const req=batch.request(c,runId);
      const a=await artifact(ac,req,await callWorker('ac',req,op.signal));
      await checkChild(c.candidate,c.approval,p.row,p.base,g,op.signal);
      artifacts.push(a);receipts.push(a.receipt);
      emit('running','Completed verified child simulations',{completed:receipts.length,total:p.batch.children.length});
     }
     result=await batch.result(p.batch,receipts,bank,runId);
    }else if(p.mode==='tran'){
     const req={candidate:clone(p.base),approval:clone(p.approval),runId,startedAt};
     const reply=await callWorker('tran',req,op.signal);
     check(eq(req,reply.bundle.request),'Wrong or stale transient run request');
     result=await repro.verifyBundle(reply.bundle,repro.binding(reply.bundle),bank);
     artifacts.push(...tranArtifacts(result,reply.diagnostic));
    }else{
     const engine=profile(p.mode),req={candidate:clone(p.base),analysis:clone(p.settings),approval:clone(p.approval),runId};
     const a=await artifact(engine,req,await callWorker(p.mode,req,op.signal));
     artifacts.push(a);result=a.receipt;
    }
    await verifyPlan(p,p.row,g,op.signal);
    const body={format:'ohmspire-studio-analysis-v1',mode:p.mode,revision:p.row.revision,runId,plan:publicPlan(p),
     startedAt,finishedAt:new Date().toISOString(),artifacts,result,status:'DESCRIPTIVE_ONLY',performanceVerdict:'NOT_TESTED'};
    const serialized=stable(body);check(new TextEncoder().encode(serialized).length<=16*1024*1024,'Analysis evidence exceeds aggregate byte budget');
    const envelope={...body,digest:await digest(serialized)};
    live(p.row,p.base,g,op.signal);saved=envelope;emit('completed','Verified solver result; engineering performance NOT TESTED');
    return clone(envelope);
   }catch(e){if(g===revisionEpoch){saved=null;emit('failed',String(e.message));}throw e;}finally{op.finish();}
  }
  async function exportResult(format='json'){
   const p=approved,x=saved;check(p&&x&&phase==='completed'&&!job,'No current completed analysis');
   const g=revisionEpoch,op=start();
   try{
    await verifyPlan(p,p.row,g,op.signal);
    const {digest:hash,...body}=x;check(hash===await digest(stable(body))&&eq(x.plan,publicPlan(p)),'Altered run envelope');
    if(p.mode==='tran'){
     const verified=await repro.verifyBundle(x.result,repro.binding(x.result),bank);
     const timing=Object.fromEntries(x.artifacts.map(a=>[a.id,a.timing]));
     check(eq(x.artifacts,tranArtifacts(verified,timing)),'Altered transient evidence');
    }else for(const a of x.artifacts){
     const engine=profile(a.request.analysis.mode),reply={result:a.receipt,diagnostic:{...a.timing,rawDat:a.raw,log:a.log}};
     check(eq(a,await artifact(engine,a.request,reply)),'Altered saved artifact');
    }
    if(batchModes.has(p.mode))check(eq(await batch.accept(p.batch,x.result,bank,x.runId),x.result),'Altered batch output');
    else if(p.mode!=='tran')check(x.artifacts.length===1&&eq(x.artifacts[0].receipt,x.result),'Altered scalar or sweep result');
    live(p.row,p.base,g,op.signal);check(saved===x&&approved===p,'Stale analysis export');
    if(format==='json')return JSON.stringify(x,null,2);
    if(p.mode==='tran'){
     const m=/^(cir|dat)-(main|probe)$/.exec(format);check(m,'Use cir-main, cir-probe, dat-main or dat-probe');
     const a=x.artifacts.find(a=>a.id===m[2]);check(a,'No such approved transient execution path');
     return m[1]==='cir'?a.deck:a.raw;
    }
    check(x.artifacts.length===1,'Batch exports include every child in JSON');
    if(format==='cir')return x.artifacts[0].deck;
    if(format==='dat')return x.artifacts[0].raw;
    const engine=profile(p.mode);check(format==='csv'&&typeof engine.csv==='function','This result is available as JSON, .cir and .dat only');
    return engine.csv(x.result);
   }finally{op.finish();}
  }
  async function measureObservation(selection,spec){
   selection=clone(selection);spec=clone(spec);
   const p=approved,x=saved;check(p?.mode==='tran'&&x&&phase==='completed'&&!job,'No current verified transient observation');
   check(typeof metricProvider==='function'&&selection&&Object.keys(selection).length===2&&typeof selection.vector==='string'&&['main','probe'].includes(selection.path),'Select an approved observation and its execution path');
   const g=revisionEpoch,op=start();
   try{
    await verifyPlan(p,p.row,g,op.signal);
    const b=await repro.verifyBundle(x.result,repro.binding(x.result),bank),manifest=p.approval;
    const path=manifest.probe?'probe':'main';
    check(selection.path===path,'Observation belongs to a different sampling grid');
    const mapping=manifest.signalMapping?.list?.filter(t=>t.name===selection.vector);
    check(mapping?.length===1&&['node','current'].includes(mapping[0].kind)&&['A','V'].includes(mapping[0].unit),'Unknown or unsupported signed observation');
    const t=mapping[0],column=manifest[path].columns.indexOf(t.name.toLowerCase());
    check(column>0,'Observation missing from approved solver output');
    const sign=t.sign??1;check(sign===1||sign===-1,'Unsupported signal direction');
    const points=repro.decode(b.outputs[path].raw,manifest[path]).map(r=>[r[0],r[column]*sign]);
    const metrics=await metricProvider();
    const provenance={revision:p.row.revision,runId:x.runId,deckHash:manifest[path].deckSha256,engineHash:repro.sourceHashes['ngspice.wasm'],vector:t.name,path,version:repro.engineVersion};
    const trace=await metrics.trace(points,t.unit,provenance),measurement=await metrics.measure(trace,provenance,spec);
    live(p.row,p.base,g,op.signal);check(saved===x,'Stale measurement');
    const body={format:'ohmspire-observed-measurement-v1',runDigest:x.digest,planDigest:p.digest,rawHash:b.receipt.outputs[path].rawSha256,signal:clone(t),spec,measurement,status:'DESCRIPTIVE_ONLY',performanceVerdict:'NOT_TESTED'};
    const digestValue=await digest(stable(body));live(p.row,p.base,g,op.signal);return {...body,digest:digestValue};
   }finally{op.finish();}
  }
  async function describeAC(options){
   options=clone(options);const p=approved,x=saved;
   check(p?.mode==='ac'&&x&&phase==='completed'&&!job,'No current verified AC result');
   const g=revisionEpoch,op=start();
   try{
    await verifyPlan(p,p.row,g,op.signal);
    check(x.artifacts.length===1,'Missing single AC artifact');
    const a=x.artifacts[0],derived=await globalThis.ohmspireAcDerived.derive(a.request,a.receipt,bank,options);
    live(p.row,p.base,g,op.signal);check(saved===x,'Stale AC measurement');
    return {runDigest:x.digest,derived};
   }finally{op.finish();}
  }
  return Object.freeze({modes,propose,approve,simulate,exportResult,measureObservation,describeAC,invalidate,state:()=>clone({phase,revision:current()?.revision??null,planDigest:prepared?.digest??null,reviewId:prepared?.reviewId??null,runId:saved?.runId??null})});
 };
})();
