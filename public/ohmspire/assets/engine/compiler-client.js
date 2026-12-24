'use strict';
// Dedicated per-job worker. Cancellation terminates it rather than waiting
// for cooperative routing or publishing a result from an earlier revision.
{
const workerURL=new URL('./compiler-worker.js',document.currentScript.src);
globalThis.compilePrivateSchematic = (raw, signal, autoLayout=false, more=false, draft=false) => new Promise((resolve,reject)=>{
  const worker=new Worker(workerURL);
  let done=false;
  const finish=(fn,value)=>{
    if(done)return;
    done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);worker.terminate();fn(value);
  };
  const abort=()=>finish(reject,new DOMException('Cancelled','AbortError'));
  const timer=setTimeout(abort,autoLayout?7000:2500);
  worker.onmessage=({data})=>{
    try{
      if(typeof data!=='string'||data.length===0||new TextEncoder().encode(data).length>(autoLayout?1300000:320000))throw new Error('Invalid compile response size');
      const response=JSON.parse(data);
      if(response.error)throw new Error(response.error);
      if(autoLayout&&(!Array.isArray(response.candidates)||!response.candidates.length||response.candidates.length>(more?8:4)))throw new Error('Invalid layout response');
      finish(resolve,autoLayout?response.candidates:response);
    }catch(err){finish(reject,err);}
  };
  worker.onerror=()=>finish(reject,new Error('Browser schematic compiler unavailable'));
  signal.addEventListener('abort',abort,{once:true});
  if(signal.aborted)abort(); else worker.postMessage(autoLayout?{autoLayout:true,graph:raw,more}:draft?{draft:true,graph:raw}:raw);
});
}
