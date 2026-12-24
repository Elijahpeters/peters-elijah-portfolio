'use strict';
// Not loaded in production. Integration would copy beside the existing
// engine files after approval and set a scoped Worker CSP.
importScripts('./ngspice.js','./fixture-policy.js','./graph-admission.js','./dc-profile.js');
const dc=globalThis.ohmspireDC,bank=globalThis.reviewPolicy.symbols;
let binary,busy=false;
(async()=>{
 const r=await fetch('./ngspice.wasm',{redirect:'error'});
 if(!r.ok)throw Error('Engine fetch failed');
 const bytes=await r.arrayBuffer();
 if(await dc.digest(bytes)!==dc.engineHash)throw Error('Engine digest mismatch');
 binary=await WebAssembly.compile(bytes);postMessage({ready:true});
})().catch(()=>postMessage({fatal:'Could not verify or load the DC engine'}));
self.onmessage=async({data})=>{
 if(!binary||busy){postMessage({runId:data?.runId,error:'DC engine not ready or busy'});return;}
 busy=true;
 try{
  const request=structuredClone(data),p=await dc.verifyRequest(request,bank);
  const mod=await createNgspice({instantiateWasm(imports,done){return done(new WebAssembly.Instance(binary,imports));},noInitialRun:true});
  const log=[];let failed=false;
  mod.ngOut=line=>{if(log.length<150)log.push(line.slice(0,512));};
  mod.ngExit=()=>{failed=true;};
  const init=mod.cwrap('ngw_init','number',[]),cmd=mod.cwrap('ngw_cmd','number',['string']);
  if(init()!==0)throw Error('Engine initialization failed');
  cmd('version');
  if(!log.some(l=>l.includes(dc.version)))throw Error('Unexpected ngspice version');
  mod.FS.writeFile('/dc.cir',p.deck);
  const start=performance.now(),rc=cmd('source /dc.cir'),solveMs=performance.now()-start;
  if(rc!==0||failed||log.some(l=>/(error:|singular matrix|dynamic gmin stepping|true gmin stepping|source stepping|simulation interrupted|no convergence|timestep too small)/i.test(l)))throw Error('DC solver failed or attempted unsupported convergence fallback');
  if(!log.some(l=>l.includes('No. of Data Rows : '+p.approval.count)&&Number(l.match(/No\. of Data Rows : (\d+)/)?.[1])===p.approval.count))throw Error('Solver row-count evidence missing');
  if(!log.some(l=>l.includes('Doing analysis at TEMP')&&Number(l.match(/TEMP = ([+-]?[\d.]+)/)?.[1])===p.approval.analysis.temperatureC&&Number(l.match(/TNOM = ([+-]?[\d.]+)/)?.[1])===p.approval.solverPolicy.nominalTemperatureC))throw Error('Solver temperature evidence missing');
  if(mod.FS.stat('/dc.dat').size>1048576)throw Error('DC data exceeds byte budget');
  const raw=mod.FS.readFile('/dc.dat',{encoding:'utf8'}),table=dc.decodeTable(raw,p.approval);
  const result=await dc.receipt(request,table,bank);
  postMessage({result,diagnostic:{solveMs,heapBytes:mod.HEAPF64.buffer.byteLength,log,rawDat:raw}});
 }catch(e){postMessage({runId:data?.runId,error:String(e.message).slice(0,200)});}
 finally{busy=false;}
};
