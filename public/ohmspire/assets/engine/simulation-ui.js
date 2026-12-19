'use strict';
{
const workerUrl=new URL('./series-worker.js',document.currentScript.src);
globalThis.mountSeriesSimulation=({load,current,changed,verify,report=()=>{}})=>{
  const profile=createSeriesRLProfile();
  const run=document.getElementById('series-run'), cancel=document.getElementById('series-cancel');
  const status=document.getElementById('series-status'), results=document.getElementById('series-results');
  let worker=null,ready=false,phase=null,timer=null,loadTimer=null;
  const why=document.getElementById('series-run-why');
  const seriesShape=g=>{const t=(g?.components||[]).map(c=>c.type).filter(x=>x!=='ground').sort().join();return t==='inductor,resistor,vdc'};
  // The button stays in place; it is only enabled when the current circuit can really be simulated.
  function reason(){
    const row=current();
    if(!row)return 'Choose a circuit to simulate.';
    const g=row.project.design_inputs;
    if(!profile.admits(g))return seriesShape(g)?'These values can’t be simulated yet. Restore the series RL example to run it.':'This circuit is schematic only for now. Simulation works on the series RL example.';
    if(phase)return 'Simulation running…';
    if(!ready)return 'The browser simulator is still loading.';
    return '';
  }
  const update=()=>{const r=reason();run.hidden=false;run.disabled=!!r;run.title=r||'Run this circuit in your browser';if(why){why.textContent=r;why.hidden=!r;}cancel.hidden=!phase;};
  function clear(){phase=null;clearTimeout(timer);update();}
  function stop(restart=true){
    clearTimeout(loadTimer);
    worker?.terminate();worker=null;ready=false;clear();
    if(restart)start();
  }
  function render(out){
    const final=out.points.at(-1);
    results.textContent='Inductor current at '+(1e6*final[0]).toFixed(1)+' µs: '+(1e3*final[1]).toFixed(3)+' mA · '+out.points.length+' samples';
    results.dataset.revision=out.revision;
    const plot=document.getElementById('series-waveform');
    plot.hidden=false;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 400 120');svg.setAttribute('role','img');
    svg.setAttribute('aria-label','Inductor current from 0 to 100 microseconds, 0 to 160 milliamps');
    const line=document.createElementNS(svg.namespaceURI,'polyline');
    line.setAttribute('points',out.points.map(([t,i])=>(4+390*t/1e-4).toFixed(3)+','+(116-112*i/0.16).toFixed(3)).join(' '));
    line.setAttribute('stroke','currentColor');line.setAttribute('stroke-width','2');line.setAttribute('fill','none');svg.append(line);plot.replaceChildren(svg);
    status.textContent=out.version+' · simulated in this browser. A finished run is not a pass/fail check.';
    status.dataset.deckSha256=out.deckHash;
    status.dataset.solveMs=out.solveMs;
    status.dataset.heapBytes=out.heapBytes;
    results.dispatchEvent(new CustomEvent('simulation:completed',{bubbles:true,detail:out}));
  }
  function start(){
    try{worker=new Worker(workerUrl);}catch{status.textContent='Browser solver unavailable.';return;}
    const owner=worker;
    const fail=()=>{if(owner===worker){const item=phase;stop(false);if(item)report(item,'failed');status.textContent='Browser solver could not start. Reload to retry.';}};
    loadTimer=setTimeout(fail,20000);
    worker.onerror=fail;
    worker.onmessage=({data})=>{
      if(owner!==worker)return;
      if(data.fatal){fail();return;}
      if(data.ready){clearTimeout(loadTimer);ready=true;update();return;}
      const item=phase;
      if(!item||current()!==item||data.revision!==item.revision)return;
      clear();
      if(data.error){report(item,'failed');status.textContent='Simulation failed: '+data.error;return;}
      render(data);
      report(item,'completed');
    };
  }
  document.getElementById('series-load').addEventListener('click',()=>load(profile.input));
  run.addEventListener('click',async()=>{
    const row=current();
    if(!row||phase||!ready||!profile.admits(row.project.design_inputs))return;
    phase=row;update();report(row,'running');status.textContent='Checking the schematic revision and running ngspice…';
    results.textContent='';delete results.dataset.revision;document.getElementById('series-waveform').hidden=true;
    timer=setTimeout(()=>{stop();report(row,'failed');status.textContent='Simulation timed out.';},10000);
    try{
      const checked=await verify(row);
      if(phase!==row||row!==current())return;
      if(checked.revision!==row.revision)throw Error('Schematic revision changed');
      worker.postMessage({graph:checked.project.design_inputs,revision:checked.revision});
    }catch(e){if(phase===row){clear();report(row,'failed');status.textContent='Simulation blocked: '+e.message;}}
  });
  cancel.addEventListener('click',()=>{if(phase){const item=phase;stop();report(item,'not_run');status.textContent='Simulation cancelled.';}});
  changed(()=>{
    if(phase)stop();
    results.textContent='';delete results.dataset.revision;delete status.dataset.deckSha256;
    const plot=document.getElementById('series-waveform');plot.hidden=true;plot.replaceChildren();status.textContent='';
    update();
  });
  update();start();
};
}
