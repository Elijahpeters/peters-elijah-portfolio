'use strict';
// Not loaded in production. Integration would copy beside the existing
// engine files after approval and set a scoped Worker CSP.
importScripts('./ngspice.js','./fixture-policy.js','./graph-admission.js','./ac-profile.js');
const ac=globalThis.ohmspireAC,bank=globalThis.reviewPolicy.symbols;
let binary,busy=false;
(async()=>{
 const r=await fetch('./ngspice.wasm',{redirect:'error'});
 if(!r.ok)throw Error('Engine fetch failed');
 const bytes=await r.arrayBuffer();
 if(await ac.digest(bytes)!==ac.engineHash)throw Error('Engine digest mismatch');
 binary=await WebAssembly.compile(bytes);postMessage({ready:true});
})().catch(()=>postMessage({fatal:'Could not verify or load the AC engine'}));
self.onmessage=async({data})=>{
 if(!binary||busy){postMessage({runId:data?.runId,error:'AC engine not ready or busy'});return;}
 busy=true;
 try{
  const request=structuredClone(data),p=await ac.verifyRequest(request,bank);
  const mod=await createNgspice({instantiateWasm(imports,done){return done(new WebAssembly.Instance(binary,imports));},noInitialRun:true});
  const log=[];let failed=false;
  mod.ngOut=line=>{if(log.length<150)log.push(line.slice(0,512));};
  mod.ngExit=()=>{failed=true;};
  const init=mod.cwrap('ngw_init','number',[]),cmd=mod.cwrap('ngw_cmd','number',['string']);
  if(init()!==0)throw Error('Engine initialization failed');
  cmd('version');
  if(!log.some(l=>l.includes(ac.version)))throw Error('Unexpected ngspice version');
  mod.FS.writeFile('/ac.cir',p.deck);
  const start=performance.now(),rc=cmd('source /ac.cir'),solveMs=performance.now()-start;
  if(rc!==0||failed||log.some(l=>/(error:|singular matrix|dynamic gmin stepping|true gmin stepping|source stepping|simulation interrupted|no convergence|timestep too small)/i.test(l)))throw Error('AC solver failed or attempted unsupported convergence fallback');
  if(mod.FS.stat('/ac.dat').size>524288)throw Error('AC data exceeds byte budget');
  const raw=mod.FS.readFile('/ac.dat',{encoding:'utf8'}),table=ac.decodeTable(raw,p.approval);
  const result=await ac.receipt(request,table,bank);
  postMessage({result,diagnostic:{solveMs,heapBytes:mod.HEAPF64.buffer.byteLength,log,rawDat:raw}});
 }catch(e){postMessage({runId:data?.runId,error:String(e.message).slice(0,200)});}
 finally{busy=false;}
};
