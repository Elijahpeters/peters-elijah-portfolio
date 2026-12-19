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

'use strict';
{
  const picker=document.getElementById('fixture');
  const notice=document.getElementById('fixture-notice');
  const panel=document.getElementById('fixture-export');
  const restore=document.getElementById('fixture-restore');
  const workbar=document.getElementById('workbar');
  const workspace=document.querySelector('.workspace');
  const schematic=document.getElementById('schematic');
  const candidates=structuredClone(globalThis.reviewCircuits);
  const input=document.getElementById('graph-request');
  const generate=document.getElementById('graph-generate');
  let updateSimulation=()=>{};
  // Run state is bound to one admitted revision object: a new, edited or
  // restored revision always starts as not run, so no older result attaches.
  let run={row:null,phase:null};
  const badgeText={schematic_only:'SCHEMATIC ONLY',not_run:'NOT RUN',running:'RUNNING',completed:'RUN COMPLETE',failed:'RUN FAILED'};
  const exportStatus={schematic_only:'not_supported',not_run:'not_run',running:'running',completed:'completed',failed:'failed'};
  const simulationNote={schematic_only:'No simulation results for this example.',not_run:'No result yet. Run the series RL simulation first.',running:'Simulation running.',completed:'This revision was simulated. Waveform files can’t be exported yet.',failed:'The last run failed. No result is attached.'};
  function runStatus(row){
    if(!row)return null;
    if(!globalThis.createSeriesRLProfile().admits(row.project.design_inputs))return 'schematic_only';
    return run.row===row&&run.phase?run.phase:'not_run';
  }
  function badge(){
    const pill=workbar.querySelector('.pill'), status=runStatus(active);
    if(!status)return;
    pill.textContent=badgeText[status];pill.dataset.run=status;
    pill.title=status==='completed'?'The simulation finished. This is not an engineering pass/fail check.':'';
    const note=panel.querySelector('.export-items .muted');if(note)note.textContent=simulationNote[status];
  }
  const gate=globalThis.createSchematicIntegrityGate(globalThis.reviewPolicy);
  delete globalThis.reviewCircuits;delete globalThis.reviewPolicy;
  let generation=0, active=null, last=null, pending=null, disposeCanvas=[];
  const noSimulation='Schematic only. Simulation, optimization and waveform exports aren’t available for this circuit.';
  for(const [key,row] of Object.entries(candidates)) picker.add(new Option(row.project.circuit.name,key));
  const evidence=(phase,row)=>workspace.dispatchEvent(new CustomEvent('schematic:integrity',{
    bubbles:true,detail:{phase,key:row.key,revision:row.revision,...row.evidence}
  }));
  function state(id,msg){
    workspace.dataset.integrity=id;
    updateSimulation();
    generate.disabled=id==='checking';
    generate.textContent=id==='checking'?'Checking schematic…':'Generate schematic';
    notice.textContent=msg;
    panel.hidden=id!=='valid';panel.open=false;
    restore.hidden=!(id==='invalid'&&last);
    if(id==='valid'&&globalThis.createSeriesRLProfile().admits(active.project.design_inputs))notice.textContent='Series RL transient available. Ideal components, zero initial inductor current.';
    if(id==='valid'){
      const format=panel.querySelector('[data-export="asc"]');
      if(format)format.hidden=!createSeriesRLProfile().admits(active.project.design_inputs);
      badge();
    }
    else{const pill=workbar.querySelector('.pill');pill.textContent=id==='invalid'?'NOT VALIDATED':'CHECKING';delete pill.dataset.run;pill.title='';}
  }
  function dispose(){ for(const stop of disposeCanvas)stop();disposeCanvas=[]; }
  function draw(row,replace){
    dispose();
    workbar.querySelector('b').textContent=row.project.circuit.name;
    schematic.setAttribute('aria-label',row.project.circuit.name+' schematic');
    workspace.dataset.example=row.key;
    const available=createSeriesRLProfile().admits(row.project.design_inputs);
    workbar.querySelector('div > span').textContent=available?'TRANSIENT AVAILABLE':'SCHEMATIC ONLY';
    schematic.innerHTML='<div class="paper"><div class="paperbar"><b>Electrical schematic</b><span>VALIDATED CONNECTIVITY</span></div><div class="drawing"></div><div class="paperfoot"><span>ORTHOGONAL ROUTING</span><span>'+ (available?'RL TRANSIENT':'NO SIMULATION') +'</span></div></div><details class="enlarge"><summary>Enlarge schematic</summary><div class="zoom-stage" aria-label="Expanded schematic detail"></div></details>';
    const diagram=document.importNode(row.root,true);
    disposeCanvas.push(
      mountSchematicCanvas(schematic.querySelector('.drawing'),diagram),
      mountSchematicCanvas(schematic.querySelector('.zoom-stage'),document.importNode(row.root,true),true)
    );
    const parts=document.createElement('details'), summary=document.createElement('summary'), list=document.createElement('ul');
    parts.className='example-parts';summary.textContent='Component values';
    for(const component of row.project.design_inputs.components){
      if(component.type==='ground')continue;
      const li=document.createElement('li');li.textContent=component.ref+': '+component.value;list.append(li);
    }
    parts.append(summary,list);schematic.append(parts);
    if(replace&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      diagram.classList.add('drawing-reveal');
      setTimeout(()=>diagram.classList.remove('drawing-reveal'),1600);
    }
  }
  function retainPrevious(prefix='Previous validated revision: '){
    if(!last){schematic.replaceChildren();return;}
    const banner=document.createElement('p');
    banner.className='caption prior-revision';
    banner.textContent=prefix+last.project.circuit.name+'.';
    schematic.prepend(banner);
  }
  function invalidate(){
    pending?.abort();pending=null;
    ++generation;active=null;delete workspace.dataset.revision;
    return generation;
  }
  async function select(key,{recover=false,request=null}={}){
    const epoch=invalidate();
    const previous=last;
    state('checking','Checking schematic connectivity…');
    if(!key){
      last=null;delete workspace.dataset.example;
      dispose();schematic.replaceChildren();
      state('idle','Choose or generate a circuit to inspect.');workbar.querySelector('.pill').textContent='NOT RUN';
      return;
    }
    if(previous)schematic.querySelector('.prior-revision')?.remove();
    if(previous)retainPrevious('Previous validated revision (checking a new candidate): ');
    try{
      let proposed,submitted;
      if(recover){
        if(!previous)throw new Error('No prior validated revision');
        proposed={svg:previous.svg,project:previous.project};
      }else if(request!==null){
        if(new TextEncoder().encode(request).length>32768)throw new Error('Schematic request exceeds 32 KiB');
        const controller=new AbortController();
        pending=controller;
        proposed=await globalThis.compilePrivateSchematic(request,controller.signal);
        submitted=JSON.parse(request);
      }else proposed=candidates[key];
      if(epoch!==generation)return;
      const verified=await gate.verify(proposed,submitted);
      if(epoch!==generation)return;
      const row=Object.freeze({...verified,key,evidence:{...verified.evidence,
        ...(request!==null?{compileMs:proposed.compile_ms}:{})}});
      active=last=row;
      workspace.dataset.revision=row.revision;
      draw(row, !previous||previous.revision!==row.revision);
      state('valid',noSimulation);
      evidence(recover?'restore':'admit',row);
    }catch(err){
      if(epoch!==generation)return;
      const reason=err.name==='AbortError'?'Schematic generation timed out':String(err.message).slice(0,160);
      state('invalid','Schematic not validated: '+reason+'. The failed revision was not displayed or exported.');
      if(previous)draw(previous,false);
      retainPrevious();
      workspace.dispatchEvent(new CustomEvent('schematic:rejected',{bubbles:true,detail:{key,reason,maxAttempts:1}}));
    }finally{
      if(epoch===generation)pending=null;
    }
  }
  picker.addEventListener('change',()=>{void select(picker.value);});
  generate.addEventListener('click',()=>{picker.value='';void select('generated',{request:input.value});});
  input.addEventListener('input',()=>{
    invalidate();
    picker.value='';
    state('invalid','Graph input changed. Generate to validate it, or restore the previous circuit.');
    if(last)draw(last,false);
    retainPrevious();
  });
  restore.addEventListener('click',()=>{if(last){
    picker.value=last.key==='generated'?'':last.key;
    if(last.key==='generated')input.value=JSON.stringify({graph:last.project.design_inputs,layout:last.project.layout},null,2);
    void select(last.key,{recover:true});
  }});
  panel.addEventListener('keydown',e=>{if(e.key==='Escape'){panel.open=false;panel.querySelector('summary').focus();}});
  function save(blob,name){
    const url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url;a.download=name;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  for(const button of panel.querySelectorAll('[data-export]')) button.addEventListener('click',async()=>{
    const item=active, epoch=generation, type=button.dataset.export;
    if(!item||workspace.dataset.integrity!=='valid')return;
    if(type==='asc'&&!createSeriesRLProfile().admits(item.project.design_inputs))return;
    const persists=()=>epoch===generation&&item===active;
    panel.open=false;
    try {
      const row=await gate.verify({svg:item.svg,project:item.project});
      if(!persists())return;
      if(row.revision!==item.revision)throw new Error('Outdated revision');
      const filename=(item.key==='generated'?row.project.circuit.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-$/,''):item.key)+'.'+type;
      if(type==='json'){
        // Same keys and order as the canonical project; only the status reflects
        // the run state of this exact revision.
        const status=runStatus(item);
        const project=status?{...row.project,simulation_status:exportStatus[status]}:row.project;
        save(new Blob([JSON.stringify(project,null,2)+'\n'],{type:'application/json'}),filename);
      }else if(type==='svg'){
        save(new Blob([row.svg],{type:'image/svg+xml'}),filename);
      }else if(type==='asc'){
        // The approved menu is unchanged. This adapter is ready for an
        // explicitly approved control using the existing export contract.
        const {exportSeriesRLAsc}=await import('./ltspice-asc.js');
        if(!persists())return;
        save(new Blob([exportSeriesRLAsc(row.project.design_inputs)],{type:'text/plain'}),filename);
      }else if(type==='png'){
        const url=URL.createObjectURL(new Blob([row.svg],{type:'image/svg+xml'}));
        try {
          const image=new Image();image.src=url;await image.decode();
          if(!persists())return;
          const [, , width,height]=row.root.getAttribute('viewBox').split(' ').map(Number);
          const canvas=document.createElement('canvas');
          canvas.width=1200;canvas.height=Math.round(canvas.width*height/width);
          const ctx=canvas.getContext('2d');ctx.fillStyle='#f6f9ff';ctx.fillRect(0,0,canvas.width,canvas.height);
          ctx.drawImage(image,0,0,canvas.width,canvas.height);
          const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
          if(!persists())return;
          if(!png)throw new Error('PNG failed');
          save(png,filename);
        }finally{URL.revokeObjectURL(url)}
      }else throw new Error('Unsupported export');
      if(persists())evidence('export:'+type,{...row,key:item.key});
    }catch{
      if(persists()){
        ++generation;active=null;delete workspace.dataset.revision;
        state('invalid','Export verification failed. Restore the previous validated circuit to try again.');
        retainPrevious();
      }
    }
  });
  mountSeriesSimulation({
    load:raw=>{input.value=raw;picker.value='';void select('generated',{request:raw});},
    current:()=>active,
    changed:fn=>{updateSimulation=fn;},
    verify:row=>gate.verify({svg:row.svg,project:row.project}),
    report:(row,phase)=>{if(row!==active)return;run={row,phase};if(workspace.dataset.integrity==='valid')badge();}
  });
  picker.value='buck';
  void select(picker.value);
}
