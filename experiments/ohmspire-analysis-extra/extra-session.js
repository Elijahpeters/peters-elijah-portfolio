'use strict';
// Browser-side adapter. Claude can wire it into the existing approved layout.
// The actual independent schematic gate is invoked before approval, run and
// acceptance; current() must return the currently admitted schematic row.
globalThis.createOhmspireExtraSession=function({gate,current,bank}){
 const engine=globalThis.ohmspireExtra;let generation=0,sequence=0,approved=null,pending=null,result=null,active=null;
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const invalidate=()=>{generation++;approved=null;pending=null;result=null;active?.cancel();};
 async function checked(){
  const row=current();check(row&&row.revision,'No admitted schematic');
  const candidate={svg:row.svg,project:structuredClone(row.project)};
  const v=await gate.verify(candidate);
  check(current()===row&&v.revision===row.revision,'Stale schematic revision');
  return {row,candidate};
 }
 async function propose(analysis){
  analysis=structuredClone(analysis);invalidate();const g=generation,{row,candidate}=await checked();
  const p=await engine.plan(candidate,analysis,bank);
  check(g===generation&&current()===row&&p.approval.revision===row.revision,'Schematic changed during extra-analysis proposal');
  return {approval:structuredClone(p.approval),deck:p.deck};
 }
 // Caller invokes from a genuine user approval action after displaying this plan.
 async function approve(shown){
  shown=structuredClone(shown);invalidate();const g=generation,{row,candidate}=await checked();
  const p=await engine.plan(candidate,shown.analysis,bank);
  check(g===generation&&current()===row&&p.approval.revision===row.revision&&engine.stable(shown)===engine.stable(p.approval),'Stale or altered extra-analysis approval');
  approved={row,request:{candidate,analysis:p.approval.analysis,approval:p.approval,runId:0}};
  return structuredClone(p.approval);
 }
 async function begin(){
  const a=approved,g=generation;check(a&&!pending,'No current approved extra-analysis plan or a run is active');
  const {row}=await checked();
  check(g===generation&&approved===a&&row===a.row,'extra-analysis approval is stale');
  const request=structuredClone({...a.request,runId:++sequence});
  await engine.verifyRequest(request,bank);
  check(g===generation&&approved===a&&current()===row&&!pending,'extra-analysis run became stale');
  result=null;pending=request;return structuredClone(request);
 }
 async function accept(reply){
  reply=structuredClone(reply);const a=approved,r=pending,g=generation;
  check(a&&r&&reply?.runId===r.runId,'Wrong or stale extra-analysis run');
  const {row}=await checked();
  check(row===a.row&&pending===r&&g===generation,'Stale extra-analysis result');
  const verified=await engine.accept(r,reply,bank);
  check(row===current()&&pending===r&&g===generation,'Stale extra-analysis result');
  pending=null;result={request:r,verified};return structuredClone(verified);
 }
 async function exportResult(kind){
  const saved=result,a=approved,g=generation;check(saved&&a,'No current extra-analysis result');
  const {row}=await checked();
  check(row===a.row&&result===saved&&g===generation,'Stale extra-analysis export');
  const verified=await engine.accept(saved.request,saved.verified,bank);
  check(current()===row&&result===saved&&g===generation,'Stale extra-analysis export');
  check(kind==='json'||kind==='cir','Unknown extra-analysis export type');
  const plan=await engine.verifyRequest(saved.request,bank);
  check(current()===row&&result===saved&&g===generation,'Stale extra-analysis export');
  return kind==='cir'?plan.deck:JSON.stringify({request:saved.request,deck:plan.deck,result:verified},null,2);
 }
 // Bounded worker lifecycle; the caller supplies a same-origin dedicated worker
 // factory. Cancellation/timeout terminates it rather than accepting late data.
 async function run(workerFactory,timeoutMs=10000){
  check(typeof workerFactory==='function'&&Number.isSafeInteger(timeoutMs)&&timeoutMs>=1&&timeoutMs<=10000,'Invalid extra-analysis worker or timeout');
  const request=await begin(),g=generation;
  check(pending?.runId===request.runId&&!active,'extra-analysis run invalidated');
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
    job={cancel:()=>end(Error('extra-analysis run cancelled'))};active=job;
    timer=setTimeout(()=>end(Error('extra-analysis simulation timed out')),timeoutMs);
    worker.onmessage=event=>{
     const data=event.data;
     if(data?.ready===true&&!started){started=true;try{worker.postMessage(request);}catch(e){end(e);}return;}
     if(data?.error||data?.fatal){end(Error(String(data.error??data.fatal).slice(0,200)));return;}
     if(!started||!data?.result||data.result.runId!==request.runId){end(Error('Unexpected extra-analysis worker response'));return;}
     end(null,data.result);
    };
    worker.onerror=()=>end(Error('extra-analysis worker execution failed'));
    worker.onmessageerror=()=>end(Error('Unreadable extra-analysis worker response'));
   });
   check(g===generation&&pending?.runId===request.runId,'Stale extra-analysis worker result');
   return await accept(reply);
  }finally{
   if(active===job){active=null;worker?.terminate();}
   if(pending?.runId===request.runId){pending=null;result=null;}
  }
 }
 return Object.freeze({propose,approve,begin,accept,run,exportResult,invalidate});
};
