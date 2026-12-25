'use strict';
{
const workerUrl=new URL('./series-worker.js',document.currentScript.src);
globalThis.mountSeriesSimulation=({load,current,changed,verify,report=()=>{},visitor=false})=>{
  const profile=createSeriesRLProfile();
  const run=document.getElementById('series-run'), cancel=document.getElementById('series-cancel');
  const status=document.getElementById('series-status'), results=document.getElementById('series-results');
  let worker=null,ready=false,phase=null,timer=null,loadTimer=null;
  let startupError=null, startupAttempt=null, sequence=0;
  const select=graph=>visitor?resolveStudioSimulation(graph):profile.admits(graph)?resolveStudioSimulation(graph):null;
  const eligible=row=>row&&(!visitor||select(row.project.design_inputs));
  const tell=(type)=>results.dispatchEvent(new CustomEvent(type,{bubbles:true}));
  const update=()=>{run.hidden=false;run.disabled=!eligible(current())||!!phase;cancel.hidden=!phase;};
  function clear(){phase=null;clearTimeout(timer);update();}
  function stop(restart=true){
    clearTimeout(loadTimer);
    worker?.terminate();worker=null;ready=false;clear();
    if(restart&&!visitor)start();
  }
  function render(out,selected){
    const final=out.points.at(-1);
    const legacy=studioSimulationDisplay(out.profileId);
    const view=selected.view?{...selected.view,note:selected.note,
      min:Math.min(0,...out.points.map(p=>p[1])),max:Math.max(0,...out.points.map(p=>p[1]))}:legacy;
    results.textContent=view.quantity+' at '+(view.timeScale*final[0]).toFixed(1)+' '+view.timeUnit+': '+(t=>/^-0(\.0+)?$/.test(t)?t.slice(1):t)((view.valueScale*final[1]).toFixed(3))+' '+view.unit+' · '+out.points.length+' samples';
    results.dataset.revision=out.revision;
    results.dataset.runId=String(out.runId);
    const plot=document.getElementById('series-waveform');
    plot.hidden=false;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 400 120');svg.setAttribute('role','img');
    svg.setAttribute('aria-label',view.quantity+' over time ('+view.unit+')');
    const line=document.createElementNS(svg.namespaceURI,'polyline');
    const low=view.min??0;
    const high=view.max;
    const range=high-low||1;
    line.setAttribute('points',out.points.map(([t,i])=>(4+390*t/view.end).toFixed(3)+','+(116-112*(i-low)/range).toFixed(3)).join(' '));
    line.setAttribute('stroke','currentColor');line.setAttribute('stroke-width','2');line.setAttribute('fill','none');svg.append(line);plot.replaceChildren(svg);
    status.textContent=out.version+' · simulated in this browser. A finished run is not a pass/fail check.'+(selected.note?' '+selected.note:'');
    status.dataset.deckSha256=out.deckHash;
    status.dataset.engineSha256=out.engineHash;
    status.dataset.engineVersion=out.version;
    status.dataset.profileId=out.profileId;
    status.dataset.solveMs=out.solveMs;
    status.dataset.heapBytes=out.heapBytes;
    results.dispatchEvent(new CustomEvent('simulation:completed',{bubbles:true,detail:{...out,view,probes:selected.probes??null}}));
  }
  function start(){
    startupError=null;
    const unavailable=()=>{
      startupError=visitor?'The simulator couldn’t start in this browser. Press Simulate to retry.':'Browser solver could not start. Reload to retry.';
      status.textContent=startupError;
    };
    try{worker=new Worker(workerUrl);}catch{
      const item=phase;
      clear();unavailable();
      if(visitor&&item){report(item.row,'startup_failed');tell('simulation:unavailable');}
      return;
    }
    const owner=worker;
    const fail=()=>{
      if(owner!==worker)return;
      const item=phase;
      const attempted=startupAttempt;
      startupAttempt=null;
      stop(false);unavailable();
      if(item){
        if(visitor&&item.started)status.textContent='The simulation stopped: the browser solver stopped responding.';
        report(item.row,visitor&&!item.started?'startup_failed':'failed');
        if(visitor&&!item.started)tell('simulation:unavailable');
      }
      else if(attempted&&current()===attempted){report(attempted,'startup_failed');tell('simulation:unavailable');}
    };
    loadTimer=setTimeout(fail,20000);
    worker.onerror=fail;
    worker.onmessage=({data})=>{
      if(owner!==worker)return;
      if(data.fatal){fail();return;}
      if(data.ready){
        clearTimeout(loadTimer);startupAttempt=null;ready=true;update();
        if(visitor&&phase)void execute(phase);
        return;
      }
      const job=phase;
      if(!job||current()!==job.row||data.revision!==job.row.revision||data.runId!==job.id)return;
      clear();
      if(data.error){status.textContent=(visitor?'The simulation stopped: ':'Simulation failed: ')+data.error;report(job.row,'failed');return;}
      if(!job.deckHash||data.deckHash!==job.deckHash||data.profileId!==job.profile?.id||
         data.engineHash!==profile.engineHash||data.version!==profile.version){
        status.textContent=(visitor?'The simulation stopped: the result could not be verified for this circuit revision.':'Simulation result could not be verified for this circuit revision.');
        report(job.row,'failed');
        return;
      }
      const provenance=Object.freeze({
        circuit_revision:job.row.revision, run_id:job.id,
        deck_sha256:job.deckHash, profile_id:data.profileId,
        engine_sha256:data.engineHash, engine_version:data.version,
        sample_count:data.points.length
      });
      report(job.row,'completed',provenance,{points:data.points,unit:(job.profile.view??studioSimulationDisplay(data.profileId)).unit.endsWith('V')?'V':'A',probe:data.probe??null,probes:job.profile.probes??null});
      render(data,job.profile);
    };
  }
  if(load)document.getElementById('series-load').addEventListener('click',()=>load(profile.input));
  run.addEventListener('click',event=>{
    if(visitor&&!event.isTrusted)return;
    begin();
  });
  // Also called straight after a checked schematic passes, when the visitor's
  // own approval started the generation.
  function begin(){
    const row=current();
    if(!row||phase)return;
    if(!select(row.project.design_inputs)){if(!visitor)tell('simulation:unsupported');return;}
    if(!visitor&&startupError){status.textContent=startupError;report(row,'startup_failed');tell('simulation:unavailable');return;}
    if(!visitor&&!ready){startupAttempt=row;tell('simulation:loading');status.textContent='The browser simulator is still loading. Try again in a moment.';return;}
    const job={row,id:++sequence,deckHash:null,started:false};
    phase=job;update();clearResult();tell('simulation:started');report(row,'running');
    status.textContent='Checking the schematic revision and running ngspice…';
    if(ready)void execute(job);else start();
  }
  async function execute(job){
    const {row}=job;
    if(phase!==job||row!==current()||!ready)return;
    timer=setTimeout(()=>{
      stop();status.textContent=visitor?'The simulation stopped: it took too long.':'Simulation timed out.';
      report(row,'failed');
    },10000);
    try{
      const checked=await verify(row);
      if(phase!==job||row!==current())return;
      if(checked.revision!==row.revision)throw Error('Schematic revision changed');
      const graph=checked.project.design_inputs;
      const selected=select(graph);
      if(!selected)throw Error('No qualified analysis for this circuit graph');
      const deckHash=await profile.hash(new TextEncoder().encode(selected.makeDeck()));
      if(phase!==job||row!==current())return;
      job.deckHash=deckHash;job.profile=selected;
      worker.postMessage({graph,revision:checked.revision,runId:job.id,profileId:selected.id,deckHash});
      job.started=true;
      status.textContent='Schematic checked. ngspice 47 is solving in this browser…';
    }catch(e){if(phase===job){
      clear();status.textContent=(visitor?'The simulation stopped: ':'Simulation blocked: ')+e.message;report(row,'failed');
    }}
  }
  cancel.addEventListener('click',event=>{
    if(visitor&&!event.isTrusted)return;
    if(phase){const item=phase;stop();status.textContent='Simulation cancelled. No result is shown.';report(item.row,'not_run');}
  });
  function clearResult(){
    results.textContent='';
    delete results.dataset.revision;delete results.dataset.runId;
    for(const key of ['deckSha256','engineSha256','engineVersion','profileId','solveMs','heapBytes'])delete status.dataset[key];
    const plot=document.getElementById('series-waveform');
    plot.hidden=true;plot.replaceChildren();
  }
  changed(()=>{
    startupAttempt=null;
    if(phase)stop();
    clearResult();status.textContent=startupError??'';
    update();
    tell('simulation:reset');
  });
  update();if(!visitor)start();
  return Object.freeze({run:begin});
};
}
