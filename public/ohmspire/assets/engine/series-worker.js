'use strict';
importScripts('./ngspice.js','./series-rl.js','./simulation-profile.js');
const engine=createSeriesRLProfile();
const encoder=new TextEncoder();
let binary, busy=false;
(async()=>{
  const r=await fetch('./ngspice.wasm',{redirect:'error'});
  if(!r.ok)throw Error('Engine fetch failed');
  const bytes=await r.arrayBuffer();
  if(await engine.hash(bytes)!==engine.engineHash)throw Error('Engine digest mismatch');
  binary=await WebAssembly.compile(bytes);
  postMessage({ready:true});
})().catch(()=>postMessage({fatal:'Could not verify or load the browser engine'}));
self.onmessage=async ({data})=>{
  if(!binary||busy)return;
  const started=performance.now();
  let mod;
  busy=true;
  try{
    if(!/^[a-f0-9]{64}$/.test(data?.revision??''))throw Error('Missing schematic revision');
    if(!Number.isSafeInteger(data.runId)||data.runId<1)throw Error('Missing simulation run identity');
    const profile=resolveStudioSimulation(data.graph);
    if(!profile)throw Error('No qualified analysis for this circuit graph');
    if(data.profileId!==profile.id)throw Error('Unexpected simulation profile');
    const deck=profile.makeDeck();
    const deckHash=await profile.hash(encoder.encode(deck));
    if(data.deckHash!==deckHash)throw Error('Simulation deck digest mismatch');
    // One fresh engine per deck. Reads the expected columns and nothing else.
    const solve=async(text,file,names)=>{
      mod=await createNgspice({instantiateWasm(imports,done){
        return done(new WebAssembly.Instance(binary,imports));
      },noInitialRun:true});
      const log=[]; let failed=false;
      mod.ngOut=line=>{if(log.length<120)log.push(line.slice(0,512));};
      mod.ngExit=()=>{failed=true;};
      const init=mod.cwrap('ngw_init','number',[]);
      const cmd=mod.cwrap('ngw_cmd','number',['string']);
      if(init()!==0)throw Error('Engine initialization failed');
      cmd('version');
      if(!log.some(l=>l.includes(profile.version)))throw Error('Unexpected ngspice version');
      mod.FS.writeFile('/series.cir',text);
      const solving=performance.now();
      const rc=cmd('source /series.cir');
      const ms=performance.now()-solving;
      if(rc!==0||failed||log.some(l=>/(^|\s)(error:|simulation interrupted|timestep too small)/i.test(l)))throw Error('ngspice did not complete the transient analysis');
      const size=mod.FS.stat(file).size;
      if(size<1||size>4194304)throw Error('Waveform size outside supported range');
      const [heading,...rows]=mod.FS.readFile(file,{encoding:'utf8'}).trim().split(/\r?\n/);
      const columns=heading.trim().toLowerCase().split(/\s+/);
      if(columns.length!==names.length+1||columns[0]!=='time'||names.some((n,i)=>columns[i+1]!==n.toLowerCase())||rows.length<2||rows.length>6000)throw Error('Unexpected waveform shape');
      let prev=-Infinity;
      const table=rows.map(line=>{
        const cells=line.trim().split(/\s+/).map(Number);
        if(cells.length!==names.length+1||!cells.every(Number.isFinite)||cells[0]<0||cells[0]<=prev)throw Error('Invalid waveform sample');
        prev=cells[0]; return cells;
      });
      if(Math.abs(prev-profile.end)>1e-12*Math.max(1,profile.end*4))throw Error('Transient simulation ended early');
      return {table,ms,heap:mod.HEAPF64.buffer.byteLength};
    };
    const main=await solve(deck,'/waveforms.dat',profile.vectors);
    const points=main.table.map(row=>[row[0],row[1]]);
    const solveMs=main.ms;
    // Every node voltage and part current, for the waveform of each part.
    let probe=null;
    try{
      let table=main.table,names=profile.vectors.slice(1);
      if(profile.makeProbeDeck){
        mod=null;
        table=(await solve(profile.makeProbeDeck(),'/probe.dat',profile.probeVectors)).table;
        names=profile.probeVectors;
      }else if(profile.probeVectors)table=main.table.map(row=>[row[0],...row.slice(2)]);
      if(profile.probeVectors&&names.length)probe={time:table.map(r=>r[0]),columns:Object.fromEntries(names.map((n,i)=>[n,table.map(r=>r[i+1])]))};
    }catch{probe=null;}
    postMessage({revision:data.revision,runId:data.runId,profileId:profile.id,deckHash,engineHash:profile.engineHash,version:profile.version,points,probe,solveMs,workerMs:performance.now()-started,heapBytes:main.heap});
  }catch(e){
    postMessage({revision:data?.revision,runId:data?.runId,error:String(e.message).slice(0,180)});
  }finally{mod=null;busy=false;}
};
