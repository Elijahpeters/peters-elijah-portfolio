'use strict';
// Isolated worker entry point. Never registered in production.
importScripts('./ngspice.js','./fixture-policy.js','./graph-admission.js','./extra-profile.js');
const engine=globalThis.ohmspireExtra,bank=globalThis.reviewPolicy.symbols;
let binary,busy=false;
(async()=>{
 const r=await fetch('./ngspice.wasm',{redirect:'error'});if(!r.ok)throw Error('Solver fetch failed');
 const b=await r.arrayBuffer();if(await engine.digest(b)!==engine.engineHash)throw Error('Solver digest mismatch');
 binary=await WebAssembly.compile(b);postMessage({ready:true});
})().catch(()=>postMessage({fatal:'Could not verify solver'}));
self.onmessage=async({data})=>{
 if(!binary||busy){postMessage({runId:data?.runId,error:'Worker not ready or busy'});return;}busy=true;
 try{
  const request=structuredClone(data),p=await engine.verifyRequest(request,bank);
  const mod=await createNgspice({instantiateWasm(imports,done){return done(new WebAssembly.Instance(binary,imports));},noInitialRun:true});
  const log=[];let failed=false,overflow=false;mod.ngOut=line=>{if(log.length>=200||line.length>1024){overflow=true;return}log.push(line)};mod.ngExit=()=>{failed=true};
  const init=mod.cwrap('ngw_init','number',[]),cmd=mod.cwrap('ngw_cmd','number',['string']);
  if(init()!==0)throw Error('Solver initialization failed');cmd('version');
  mod.FS.writeFile('/extra.cir',p.deck);const start=performance.now(),rc=cmd('source /extra.cir'),solveMs=performance.now()-start;
  if(rc!==0||failed||overflow)throw Error('Solver failed or exceeded log limits');
  if(mod.FS.stat('/extra.dat').size>700000)throw Error('Result exceeds byte limit');
  const raw=mod.FS.readFile('/extra.dat',{encoding:'utf8'});
  const result=await engine.receipt(request,raw,log,bank);postMessage({result,diagnostic:{solveMs,heapBytes:mod.HEAPF64.buffer.byteLength}});
 }catch(e){postMessage({runId:data?.runId,error:String(e.message).slice(0,200)});}
 finally{busy=false;}
};
