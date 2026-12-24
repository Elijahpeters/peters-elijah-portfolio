'use strict';
// Adapter only. No frontend changes. Integration must supply the actual
// independent schematic integrity gate and the authoritative current row.
globalThis.createOhmspireReproSession=function({gate,current,bank}){
 const repro=globalThis.ohmspireRepro;
 let generation=0,sequence=0,approval=null,pending=null,saved=null,active=null;
 const ok=(x,s)=>{if(!x)throw Error(s);};
 const equal=(a,b)=>repro.stable(a)===repro.stable(b);
 function invalidate(){generation++;approval=null;pending=null;saved=null;active?.cancel();}
 async function checked(){
  const row=current();ok(row&&row.revision,'No current verified schematic');
  const candidate={svg:row.svg,project:structuredClone(row.project)};
  const checked=await gate.verify(candidate);
  ok(current()===row&&checked.revision===row.revision,'Stale schematic revision');
  const p=await repro.plan(candidate,bank);
  ok(current()===row&&p.approval.revision===row.revision,'Schematic revision changed');
  return {row,p};
 }
 async function propose(){
  invalidate();const g=generation,{row,p}=await checked();
  ok(g===generation&&row===current(),'Stale proposal');
  return structuredClone({approval:p.approval,decks:p.decks});
 }
 async function approve(shown){
  shown=structuredClone(shown);invalidate();
  const g=generation,{row,p}=await checked();
  ok(g===generation&&row===current()&&equal(shown,p.approval),'Approval is stale or altered');
  approval={row,p};return structuredClone(p.approval);
 }
 async function begin(){
  const a=approval,g=generation;ok(a&&!pending,'No current approval or active run');
  const {row,p}=await checked();
  ok(a===approval&&g===generation&&row===a.row&&equal(p.approval,a.p.approval),'Stale approved circuit');
  ok(!pending,'Run already active');
  saved=null;
  pending={candidate:p.candidate,approval:p.approval,runId:++sequence,startedAt:new Date().toISOString()};
  return structuredClone(pending);
 }
 async function accept(bundle){
  const a=approval,r=pending,g=generation;
  ok(a&&r,'No current approved run');
  bundle=structuredClone(bundle);
  ok(equal(bundle.request,r),'Wrong or stale run request');
  const {row,p}=await checked();
  ok(a===approval&&g===generation&&r===pending&&row===a.row&&equal(p.approval,r.approval),'Stale simulation result');
  // Integrity verification, not a digital signature: the same-origin worker
  // is trusted at this boundary. Pin the receipt and bundle digests only after
  // exact current-request, deck, shape, log and raw hash checks.
  const binding=repro.binding(bundle);
  const verified=await repro.verifyBundle(bundle,binding,bank);
  ok(a===approval&&g===generation&&r===pending&&row===current(),'Stale simulation result');
  saved={verified,binding};pending=null;
  return structuredClone(verified);
 }
 async function exportFile(kind){
  const a=approval,g=generation,s=saved;
  ok(a,'No current approved circuit');
  const {row,p}=await checked();
  ok(a===approval&&g===generation&&row===a.row&&equal(p.approval,a.p.approval),'Stale export');
  if(kind==='cir-main'||kind==='cir-probe'){
   const side=kind.slice(4),deck=p.decks[side];
   ok(typeof deck==='string','No approved deck for that execution path');
   return {filename:side+'.cir',mime:'text/plain',text:deck,digest:p.approval[side].deckSha256};
  }
  ok(kind==='evidence'||kind==='raw-main'||kind==='raw-probe','Unsupported export type');
  ok(s&&s===saved,'No completed current evidence');
  const v=await repro.verifyBundle(s.verified,s.binding,bank);
  ok(a===approval&&g===generation&&s===saved&&row===current(),'Stale export');
  if(kind==='evidence')return {filename:'simulation-evidence.json',mime:'application/json',text:JSON.stringify(v),binding:structuredClone(s.binding)};
  const side=kind.slice(4),raw=v.outputs[side]?.raw;
  ok(typeof raw==='string','No raw output for that execution path');
  return {filename:side+'.dat',mime:'text/plain',text:raw,digest:v.receipt.outputs[side].rawSha256};
 }
 async function run(factory,timeoutMs=10000){
  ok(typeof factory==='function'&&Number.isSafeInteger(timeoutMs)&&timeoutMs>=1&&timeoutMs<=10000,'Invalid worker or timeout');
  const request=await begin(),g=generation;
  ok(pending?.runId===request.runId&&!active,'Simulation invalidated');
  let worker,job;
  try{
   worker=factory();
   const bundle=await new Promise((resolve,reject)=>{
    let started=false,done=false,timer;
    const end=(err,out)=>{if(done)return;done=true;clearTimeout(timer);worker.terminate();if(active===job)active=null;err?reject(err):resolve(out);};
    job={cancel:()=>end(Error('Simulation cancelled'))};active=job;
    timer=setTimeout(()=>end(Error('Simulation timed out')),timeoutMs);
    worker.onmessage=e=>{
     const d=e.data;
     if(d?.ready===true&&!started){started=true;try{worker.postMessage(request);}catch(err){end(err);}return;}
     if(d?.error||d?.fatal){end(Error(String(d.error??d.fatal).slice(0,200)));return;}
     if(!started||d?.runId!==request.runId||!d.bundle){end(Error('Unexpected simulation reply'));return;}
     end(null,d.bundle);
    };
    worker.onerror=()=>end(Error('Worker execution failed'));
    worker.onmessageerror=()=>end(Error('Unreadable worker result'));
   });
   ok(g===generation&&pending?.runId===request.runId,'Stale result');
   return await accept(bundle);
  }finally{
   if(active===job){active=null;worker?.terminate();}
   if(pending?.runId===request.runId){pending=null;saved=null;}
  }
 }
 return Object.freeze({propose,approve,begin,accept,exportFile,run,invalidate});
};
