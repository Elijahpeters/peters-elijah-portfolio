'use strict';
// Dedicated per-job worker. Cancellation terminates it rather than waiting
// for cooperative routing or publishing a result from an earlier revision.
{
const workerURL=new URL('./compiler-worker.js',document.currentScript.src);
globalThis.compilePrivateSchematic = (raw, signal) => new Promise((resolve,reject)=>{
  const worker=new Worker(workerURL);
  let done=false;
  const finish=(fn,value)=>{
    if(done)return;
    done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);worker.terminate();fn(value);
  };
  const abort=()=>finish(reject,new DOMException('Cancelled','AbortError'));
  const timer=setTimeout(abort,2500);
  worker.onmessage=({data})=>{
    try{
      if(typeof data!=='string'||data.length===0||new TextEncoder().encode(data).length>320000)throw new Error('Invalid compile response size');
      const response=JSON.parse(data);
      if(response.error)throw new Error(response.error);
      finish(resolve,response);
    }catch(err){finish(reject,err);}
  };
  worker.onerror=()=>finish(reject,new Error('Browser schematic compiler unavailable'));
  signal.addEventListener('abort',abort,{once:true});
  if(signal.aborted)abort(); else worker.postMessage(raw);
});
}

