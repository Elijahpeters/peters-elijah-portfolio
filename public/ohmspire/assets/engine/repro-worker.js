'use strict';
// Trusted same-origin worker. The pinned assets in sourceHashes are existing
// product engine files; no external SPICE text, URI or model is executed.
importScripts('./repro-profile.js');
const repro=globalThis.ohmspireRepro;
let binary,busy=false;
(async()=>{
 for(const [name,expected] of Object.entries(repro.sourceHashes)){
  const r=await fetch('./'+name,{redirect:'error'});
  if(!r.ok)throw Error('Pinned asset fetch failed: '+name);
  const bytes=await r.arrayBuffer();
  if(await repro.digest(bytes)!==expected)throw Error('Pinned asset digest mismatch: '+name);
  if(name==='ngspice.wasm')binary=await WebAssembly.compile(bytes);
 }
 // Standard same-origin static asset loading. The deployment must serve
 // immutable assets; this is not a signature/authentication boundary.
 importScripts('./ngspice.js','./fixture-policy.js','./graph-admission.js','./series-rl.js','./simulation-profile.js');
 postMessage({ready:true});
})().catch(e=>postMessage({fatal:String(e.message).slice(0,180)}));
async function solve(deck,description){
 const mod=await createNgspice({instantiateWasm(imports,done){return done(new WebAssembly.Instance(binary,imports));},noInitialRun:true});
 const solverLog=[];let failed=false,overflow=false;
 mod.ngOut=line=>{const s=String(line);if(s.length>1024||solverLog.length>=160){overflow=true;return;}solverLog.push(s);};
 mod.ngExit=()=>{failed=true;};
 const init=mod.cwrap('ngw_init','number',[]),cmd=mod.cwrap('ngw_cmd','number',['string']);
 if(init()!==0)throw Error('Solver initialization failed');
 cmd('version');
 if(!solverLog.some(x=>x.includes(repro.engineVersion)))throw Error('Unexpected solver version');
 mod.FS.writeFile('/repro.cir',deck);
 const t=performance.now(),rc=cmd('source /repro.cir'),elapsedMs=performance.now()-t;
 if(rc!==0||failed||overflow||solverLog.some(x=>repro.warning.test(x)))throw Error('Solver failure, convergence fallback or incomplete solver log');
 const n=mod.FS.stat(description.file).size;
 if(n<1||n>4194304)throw Error('Raw solver output outside byte budget');
 const raw=mod.FS.readFile(description.file,{encoding:'utf8'});
 repro.decode(raw,description);
 return {output:{raw,solverLog},diagnostic:{elapsedMs,heapBytes:mod.HEAPF64.buffer.byteLength}};
}
self.onmessage=async({data})=>{
 if(!binary||busy){postMessage({runId:data?.runId,error:'Solver not ready or busy'});return;}
 busy=true;
 try {
  const request=structuredClone(data),bank=globalThis.reviewPolicy.symbols,p=await repro.verifyRequest(request,bank);
  const main=await solve(p.decks.main,p.approval.main);
  // A planned secondary run is mandatory: failure prevents completed
  // evidence, never a silent null probe or unverified secondary deck.
  const probe=p.approval.probe?await solve(p.decks.probe,p.approval.probe):null;
  const bundle=await repro.makeBundle(request,{main:main.output,probe:probe?.output??null},new Date().toISOString(),bank);
  postMessage({runId:request.runId,bundle,diagnostic:{main:main.diagnostic,probe:probe?.diagnostic??null}});
 }catch(e){postMessage({runId:data?.runId,error:String(e.message).slice(0,200)});}
 finally{busy=false;}
};
