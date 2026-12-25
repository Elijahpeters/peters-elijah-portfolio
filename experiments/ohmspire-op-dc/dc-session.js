'use strict';
// Browser-side adapter. Claude can wire it into the existing approved layout.
// The actual independent schematic gate is invoked before approval, run and
// acceptance; current() must return the currently admitted schematic row.
globalThis.createOhmspireDcSession=function({gate,current,bank}){
 const dc=globalThis.ohmspireDC;let generation=0,sequence=0,approved=null,pending=null,result=null,active=null;
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const sameRow=(row,candidate,revision)=>current()===row&&row.revision===revision&&dc.stable({svg:row.svg,project:row.project})===dc.stable(candidate);
 const invalidate=()=>{generation++;approved=null;pending=null;result=null;active?.cancel();};
 async function checked(){
  const row=current();check(row&&row.revision,'No admitted schematic');
  const revision=row.revision,candidate={svg:row.svg,project:structuredClone(row.project)};
  const v=await gate.verify(candidate);
  check(v.revision===revision&&sameRow(row,candidate,revision),'Stale schematic revision');
  return {row,candidate,revision};
 }
 async function propose(analysis){
  analysis=structuredClone(analysis);invalidate();const g=generation,{row,candidate}=await checked();
  const p=await dc.plan(candidate,analysis,bank);
  check(g===generation&&sameRow(row,candidate,p.approval.revision),'Schematic changed during DC proposal');
  return {approval:structuredClone(p.approval),deck:p.deck};
 }
 // Caller invokes from a genuine user approval action after displaying this plan.
 async function approve(shown){
  shown=structuredClone(shown);invalidate();const g=generation,{row,candidate}=await checked();
  const p=await dc.plan(candidate,shown.analysis,bank);
  check(g===generation&&sameRow(row,candidate,p.approval.revision)&&dc.stable(shown)===dc.stable(p.approval),'Stale or altered DC approval');
  approved={row,request:{candidate,analysis:p.approval.analysis,approval:p.approval,runId:0}};
  return structuredClone(p.approval);
 }
 async function begin(){
  const a=approved,g=generation;check(a&&!pending,'No current approved DC plan or a run is active');
  const {row}=await checked();
  check(g===generation&&approved===a&&row===a.row&&sameRow(row,a.request.candidate,a.request.approval.revision),'DC approval is stale');
  const request=structuredClone({...a.request,runId:++sequence});
  await dc.verifyRequest(request,bank);
  check(g===generation&&approved===a&&sameRow(row,a.request.candidate,a.request.approval.revision)&&!pending,'DC run became stale');
  result=null;pending=request;return structuredClone(request);
 }
 async function accept(reply){
  reply=structuredClone(reply);const a=approved,r=pending,g=generation;
  check(a&&r&&reply?.runId===r.runId,'Wrong or stale DC run');
  const {row}=await checked();
  check(row===a.row&&sameRow(row,a.request.candidate,a.request.approval.revision)&&pending===r&&g===generation,'Stale DC result');
  const verified=await dc.accept(r,reply,bank);
  check(sameRow(row,a.request.candidate,a.request.approval.revision)&&pending===r&&g===generation,'Stale DC result');
  pending=null;result={request:r,verified};return structuredClone(verified);
 }
 async function exportResult(kind){
  const saved=result,a=approved,g=generation;check(saved&&a,'No current DC result');
  const {row}=await checked();
  check(row===a.row&&sameRow(row,a.request.candidate,a.request.approval.revision)&&result===saved&&g===generation,'Stale DC export');
  const verified=await dc.accept(saved.request,saved.verified,bank);
  check(sameRow(row,a.request.candidate,a.request.approval.revision)&&result===saved&&g===generation,'Stale DC export');
  check(kind==='json'||kind==='csv'||kind==='cir','Unknown DC export type');
  if(kind==='cir'){const p=await dc.verifyRequest(saved.request,bank);check(sameRow(row,a.request.candidate,a.request.approval.revision)&&result===saved&&g===generation,'Stale DC export');return p.deck;}
  return kind==='csv'?dc.csv(verified):JSON.stringify(verified,null,2);
 }
 // Bounded worker lifecycle; the caller supplies a same-origin dedicated worker
 // factory. Cancellation/timeout terminates it rather than accepting late data.
 async function run(workerFactory,timeoutMs=10000){
  check(typeof workerFactory==='function'&&Number.isSafeInteger(timeoutMs)&&timeoutMs>=1&&timeoutMs<=10000,'Invalid DC worker or timeout');
  const request=await begin(),g=generation;
  check(pending?.runId===request.runId&&!active,'DC run invalidated');
  let worker,job;
  try{
   worker=workerFactory();
   const reply=await new Promise((resolve,reject)=>{
    let started=false,done=false,timer;
    const end=(error,value)=>{
     if(done)return;done=true;clearTimeout(timer);
     worker.terminate();if(active===job)active=null;
     error?reject(error):resolve(value);
    };
    job={cancel:()=>end(Error('DC run cancelled'))};active=job;
    timer=setTimeout(()=>end(Error('DC simulation timed out')),timeoutMs);
    worker.onmessage=event=>{
     const data=event.data;
     if(data?.ready===true&&!started){started=true;try{worker.postMessage(request);}catch(e){end(e);}return;}
     if(data?.error||data?.fatal){end(Error(String(data.error??data.fatal).slice(0,200)));return;}
     if(!started||!data?.result||data.result.runId!==request.runId){end(Error('Unexpected DC worker response'));return;}
     end(null,data.result);
    };
    worker.onerror=()=>end(Error('DC worker execution failed'));
    worker.onmessageerror=()=>end(Error('Unreadable DC worker response'));
   });
   check(g===generation&&pending?.runId===request.runId,'Stale DC worker result');
   return await accept(reply);
  }finally{
   if(active===job){active=null;worker?.terminate();}
   if(pending?.runId===request.runId){pending=null;result=null;}
  }
 }
 return Object.freeze({propose,approve,begin,accept,run,exportResult,invalidate});
};
