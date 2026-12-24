import {Worker} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {plan,canonical,sha} from './cases.mjs';
const check=(c,m)=>{if(!c)throw Error(m)};
export function execute(spec,{runId=1,timeoutMs=20000,signal,onStage=()=>{}}={}){
 const expected=plan(spec);
 check(Number.isSafeInteger(runId)&&runId>0,'Invalid run identity');
 check(Number.isInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=30000,'Invalid timeout');
 if(signal?.aborted)return Promise.reject(Error('Cancelled before launch'));
 return new Promise((resolve,reject)=>{
   const start=performance.now(),worker=new Worker(new URL('./worker.mjs',import.meta.url),{workerData:{spec,runId,revision:expected.revision}}),stages=[];
   let done=false,timer;
   const finish=async (error,value)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);
     await worker.terminate();
     error?reject(error):resolve({...value,stages,wallMs:performance.now()-start});};
   const cancel=()=>finish(Error('Cancelled; worker terminated'));
   signal?.addEventListener('abort',cancel,{once:true});
   timer=setTimeout(()=>finish(Error('Timeout; worker terminated')),timeoutMs);
   worker.on('message',msg=>{
     if(done)return;
     if(msg.runId!==runId)return finish(Error('Stale worker run'));
     if(msg.stage){stages.push(msg.stage);try{onStage(msg.stage)}catch(err){finish(err)};return}
     if(msg.error)return finish(Error(msg.error));
     if(!msg.result)return finish(Error('Unexpected worker output'));
     try{verify(spec,msg.result);finish(null,msg.result)}catch(e){finish(e)}
   });
   worker.on('error',e=>finish(e));worker.on('exit',code=>{if(!done)finish(Error('Worker exited '+code))});
   if(signal?.aborted)cancel();
 });
}
export function verify(spec,result){
 const expected=plan(spec);
 check(result.revision===expected.revision&&canonical(result.receipt)===canonical(expected.receipt)&&result.deck===expected.deck,'Plan binding mismatch');
 check(typeof result.raw==="string"&&result.rawHash===sha(result.raw)&&result.raw.length<=1048576,'Result digest or size mismatch');
 check(result.status==='DESCRIPTIVE_ONLY'&&result.performanceVerdict==='NOT_TESTED','Unqualified verdict');
 const [head,...lines]=result.raw.trim().split(/\r?\n/), cols=head.trim().toLowerCase().split(/\s+/), meta=expected.receipt.meta;
 check(cols.length===meta.names.length+1&&cols.slice(1).join(' ')===meta.names.join(' '),'Unexpected result vectors: '+cols);
 check(lines.length===meta.steps,'Unexpected result rows: '+lines.length);
 let maxV=0,maxI=0,maxTimeError=0;
 const sumR=Array.from({length:meta.resistors??0},(_,i)=>1000+i%7*100).reduce((a,b)=>a+b,0);
 for(const [j,line] of lines.entries()){
   const r=line.trim().split(/\s+/).map(Number);
   check(r.length===cols.length&&r.every(Number.isFinite),'Invalid numeric row');
   if(spec.kind==='series-r'){
     check(cols[0]==='vin','Unexpected DC scale: '+cols[0]);
     let prior=0;
     for(let i=0;i<meta.resistors;i++){
       if(i)prior+=1000+(i-1)%7*100;
       const v=5*(sumR-prior)/sumR;
       maxV=Math.max(maxV,Math.abs(r[i+1]-v));
     }
     maxI=Math.abs(r.at(-1)+5/sumR);
   }else{
     check(cols[0]==='time','Unexpected transient axis');
     const t=j*meta.step;
     const timeError=Math.abs(r[0]-t);
     maxTimeError=Math.max(maxTimeError,timeError);
     check(timeError<=1e-9,'Invalid or incomplete time grid');
     const actualTime=r[0], input=5*Math.min(actualTime/0.2,1);
     const voltage=(i)=>{
       const tau=(1000+i%7*100)*(250+i%4*100)*1e-6;
       // Stable exact ramp response followed by a constant hold.
       const ramp=25*(Math.min(actualTime,0.2)+tau*Math.expm1(-Math.min(actualTime,0.2)/tau));
       return actualTime<=0.2?ramp:5+(ramp-5)*Math.exp(-(actualTime-0.2)/tau);
     };
     maxV=Math.max(maxV,Math.abs(r[1]-input));
     for(let i=1;i<meta.names.length-1;i++){
       const ix=Number(meta.names[i].match(/n(\d+)/)[1])-1;
       maxV=Math.max(maxV,Math.abs(r[i+1]-voltage(ix)));
     }
     let iSource=-meta.extra*input/2000;
     for(let i=0;i<meta.branches;i++)iSource-=(input-voltage(i))/(1000+i%7*100);
     maxI=Math.max(maxI,Math.abs(r.at(-1)-iSource));
   }
 }
 check(maxV<(spec.kind==='series-r'?1e-8:0.002),'Independent voltage reference mismatch: '+maxV);
 check(maxI<(spec.kind==='series-r'?1e-10:0.0002),'Independent current reference mismatch: '+maxI);
 return {rows:lines.length,columns:cols.length,maxVoltageErrorV:maxV,maxCurrentErrorA:maxI,maxTimeErrorSeconds:maxTimeError};
}
