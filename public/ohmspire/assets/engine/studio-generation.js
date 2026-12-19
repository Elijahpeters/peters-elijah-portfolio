'use strict';
// Visitor generation is invoked only by the current proposal's approval handler.
// Keep the compiler Worker and the independent SVG/graph gate separate.
globalThis.createStudioGeneration = function createStudioGeneration(app) {
  const get=id=>document.getElementById(id);
  const stage=get('panel'), name=get('circuit-name'), schematic=get('schematic');
  const menu=get('fixture-export'), reason=get('series-unavailable');
  let gate, job, admitted, run, epoch=0, stop=[];
  let resetSimulation=()=>{};
  const checkedText='Schematic valid.';
  mountSeriesSimulation({
    visitor:true,
    current:()=>app.dataset.integrity==='valid'?admitted:null,
    changed:fn=>{resetSimulation=fn;},
    verify:row=>gate.verify({svg:row.svg,project:row.project}),
    report:(row,phase,provenance)=>{
      if(row!==admitted)return;
      run={row,phase,provenance};
      const message=get('series-status').textContent;
      reason.textContent=phase==='running'?'Simulation running':'Ready to simulate';
      if(phase==='failed'||phase==='startup_failed')row.status.textContent=message;
      else row.status.textContent=checkedText+(row.analysisNote?' '+row.analysisNote:'');
      app.dispatchEvent(new CustomEvent('studio:simulation-state',{detail:{phase,message}}));
    }
  });
  const nextPaint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));

  function clear(){
    ++epoch;job?.abort();job=null;admitted=null;run=null;
    delete app.dataset.revision;delete app.dataset.integrity;resetSimulation();
    for(const dispose of stop)dispose();
    stop=[];
    schematic.replaceChildren();schematic.setAttribute('aria-label','Circuit schematic');
    name.textContent='';stage.dataset.stage='empty';app.dataset.stage='empty';
    menu.open=false;menu.hidden=true;
    reason.textContent='Generate a circuit first';
  }

  function show(row){
    schematic.innerHTML='<div class="paper"><div class="paperbar"><b>Electrical schematic</b><span>VALIDATED CONNECTIVITY</span></div><div class="drawing"></div><div class="paperfoot"><span>ORTHOGONAL ROUTING</span></div></div><details class="enlarge"><summary>Enlarge schematic</summary><div class="zoom-stage" aria-label="Expanded schematic detail"></div></details>';
    const diagram=document.importNode(row.root,true);
    stop.push(mountSchematicCanvas(schematic.querySelector('.drawing'),diagram));
    stop.push(mountSchematicCanvas(schematic.querySelector('.zoom-stage'),document.importNode(row.root,true),true));
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      diagram.classList.add('drawing-reveal');
      setTimeout(()=>diagram.classList.remove('drawing-reveal'),1600);
    }
    name.textContent=row.project.circuit.name;
    schematic.setAttribute('aria-label',row.project.circuit.name+' schematic');
    stage.dataset.stage='shown';app.dataset.stage='shown';
  }

  function paintFailure(status,message,phase){
    clear();
    app.dataset.integrity='invalid';
    reason.textContent=phase==='check'?'The schematic didn’t pass its check':'Generate a circuit first';
    status.textContent=message;
  }

  async function generate({example,structured,status,button}){
    clear();
    const id=epoch, current=()=>id===epoch;
    const controller=job=new AbortController();
    let phase='draw';
    button.disabled=true;
    status.textContent='Drawing…';
    app.dataset.integrity='drawing';
    try{
      const row=globalThis.reviewCircuits?.[example]?.project;
      const source=example==='series-rl'?globalThis.studioSeriesRL:row&&{graph:row.design_inputs,layout:row.layout};
      if(!source&&!structured)throw new Error('This circuit is no longer available');
      const raw=structured??JSON.stringify(source);
      if(new TextEncoder().encode(raw).length>32768)throw new Error('Schematic request exceeds 32 KiB');
      const candidate=await globalThis.compilePrivateSchematic(raw,controller.signal);
      if(!current())return;
      phase='check';
      app.dataset.integrity='checking';
      status.textContent='Drawing complete. Checking schematic…';
      reason.textContent='Checking the schematic';
      // Give the checking state a paint before the synchronous parts of verification.
      // No candidate SVG may enter the page before verify returns.
      await nextPaint();
      if(!current())return;
      gate??=globalThis.createSchematicIntegrityGate(globalThis.reviewPolicy);
      const result=await gate.verify(candidate,JSON.parse(raw));
      if(!current())return;
      let blocker;
      const selected=globalThis.resolveStudioSimulation(result.project.design_inputs,text=>{blocker=text;});
      const canSimulate=Boolean(selected);
      const analysisNote=selected?.note??'';
      show(result);
      admitted={...result,example,status,canSimulate,analysisNote};app.dataset.revision=result.revision;
      app.dataset.integrity='valid';menu.hidden=false;
      const unavailable='Simulation blocked: '+(blocker??'no supported analysis for this circuit')+'.';
      resetSimulation();
      reason.textContent=canSimulate?'Ready to simulate':unavailable;
      status.textContent=checkedText+' '+(canSimulate?'Ready to simulate.'+(analysisNote?' '+analysisNote:''):unavailable);
      menu.querySelector('.export-items .muted').textContent=canSimulate?'No simulation results yet.':unavailable;
    }catch(err){
      if(!current())return;
      const why=err?.name==='AbortError'?'The drawing took too long':String(err?.message||'Unable to verify the circuit').slice(0,160);
      paintFailure(status,phase==='check'?'Check failed: '+why:'I couldn’t draw that circuit. '+why+'.',phase);
      if(phase==='draw'){
        const retry=document.createElement('button');
        retry.type='button';retry.className='button';retry.textContent='Try again';
        const failedEpoch=epoch;
        status.append(' ',retry);
        retry.addEventListener('click',event=>{
          if(event.isTrusted&&epoch===failedEpoch&&button.disabled)void generate({example,structured,status,button});
        },{once:true});
      }
    }finally{if(current())job=null;}
  }

  function download(blob,filename){
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');link.href=url;link.download=filename;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  menu.addEventListener('keydown',event=>{
    if(event.key==='Escape'){menu.open=false;menu.querySelector('summary').focus();}
  });
  for(const button of menu.querySelectorAll('[data-export]'))button.addEventListener('click',async()=>{
    const row=admitted,id=epoch, type=button.dataset.export;
    const current=()=>id===epoch&&row===admitted;
    if(!row||app.dataset.integrity!=='valid')return;
    menu.open=false;
    try{
      const verified=await gate.verify({svg:row.svg,project:row.project});
      if(!current())return;
      if(verified.revision!==row.revision)throw new Error('Outdated revision');
      const filename=row.example+'.'+type;
      if(type==='svg')download(new Blob([verified.svg],{type:'image/svg+xml'}),filename);
      else if(type==='json'){
        const phase=run?.row===row?run.phase:'not_run';
        const status=phase==='startup_failed'?'not_run':phase;
        const project={...verified.project,simulation_status:row.canSimulate?status:'not_supported'};
        if(row.canSimulate&&phase==='startup_failed')project.simulation_startup_error='solver_unavailable';
        if(row.canSimulate&&phase==='completed'){
          project.simulation_provenance=run.provenance;
          if(row.analysisNote)project.simulation_assumptions=row.analysisNote;
        }
        download(new Blob([JSON.stringify(project,null,2)+'\n'],{type:'application/json'}),filename);
      }else if(type==='png'){
        const url=URL.createObjectURL(new Blob([verified.svg],{type:'image/svg+xml'}));
        try{
          const image=new Image();image.src=url;await image.decode();
          if(!current())return;
          const [,,w,h]=verified.root.getAttribute('viewBox').split(' ').map(Number);
          const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=Math.round(1200*h/w);
          const ctx=canvas.getContext('2d');ctx.fillStyle='#f6f9ff';ctx.fillRect(0,0,canvas.width,canvas.height);
          ctx.drawImage(image,0,0,canvas.width,canvas.height);
          const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
          if(!current())return;
          if(!blob)throw new Error('PNG failed');
          download(blob,filename);
        }finally{URL.revokeObjectURL(url);}
      }
    }catch{
      if(current())paintFailure(row.status,'Check failed: the export could not be verified. Send your request again to start over.','check');
    }
  });
  return Object.freeze({clear,generate});
};
