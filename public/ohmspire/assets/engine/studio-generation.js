'use strict';
// Visitor generation is invoked only by the current proposal's approval handler.
// Keep the compiler Worker and the independent SVG/graph gate separate.
globalThis.studioChatRunSummary = function studioChatRunSummary(run, row) {
  if(!run||!row||run.row!==row||run.phase!=='completed'||run.provenance?.circuit_revision!==row.revision)return null;
  const {probe,probes,points,unit}=run.waveforms??{};
  const time=probe?.time??points?.map(p=>p[0]);
  if(!time?.length)return null;
  const numeric=x=>Number(x.toPrecision(8));
  const traces=[];
  const measure=(labels,values,sign=1)=>{
    if(!values||values.length!==time.length)return;
    let min=Infinity,max=-Infinity,minAt=0,maxAt=0;
    for(let i=0;i<values.length;i++){
      const x=values[i]*sign;if(!Number.isFinite(x))return;
      if(x<min){min=x;minAt=i;}if(x>max){max=x;maxAt=i;}
    }
    traces.push({...labels,min:numeric(min),max:numeric(max),minAtSeconds:time[minAt],maxAtSeconds:time[maxAt],final:numeric(values.at(-1)*sign),peakToPeak:numeric(max-min)});
  };
  if(probe&&probes)for(const {name,net,ref,label,unit,sign} of probes.list){
    measure({net,ref,quantity:label??'Node voltage to ground',unit},probe.columns[name],sign);
  }else measure({quantity:'Primary plotted trace',unit},points?.map(p=>p[1]));
  return {stopSeconds:time.at(-1),samples:time.length,traces};
};
globalThis.createStudioGeneration = function createStudioGeneration(app) {
  const get=id=>document.getElementById(id);
  const stage=get('panel'), name=get('circuit-name'), schematic=get('schematic');
  const menu=get('fixture-export'), reason=get('series-unavailable');
  let gate, job, admitted, run, epoch=0, stop=[], tuning=null, queued=null;
  let resetSimulation=()=>{};
  const waveButton=menu.querySelector('[data-export=waveform]');
  const waveNotice=menu.querySelector('.export-items .muted');
  function updateWaveExport(phase,note){
    if(waveButton)waveButton.disabled=phase!=='completed';
    if(waveNotice)waveNotice.textContent=note??({completed:'Waveform data is ready for this schematic.',running:'Simulation running…',failed:'No waveform was produced.',startup_failed:'No waveform was produced.'}[phase]??'Run Simulate to export waveform data.');
  }
  const checkedText='Schematic valid.';
  const sim=mountSeriesSimulation({
    visitor:true,
    current:()=>app.dataset.integrity==='valid'?admitted:null,
    changed:fn=>{resetSimulation=fn;},
    verify:row=>gate.verify({svg:row.svg,project:row.project}),
    report:(row,phase,provenance,waveforms)=>{
      if(row!==admitted)return;
      run={row,phase,provenance,waveforms};
      updateWaveExport(phase);
      const message=get('series-status').textContent;
      reason.textContent=phase==='running'?'Simulation running':'Ready to simulate';
      if(phase==='failed'||phase==='startup_failed')row.status.textContent=message;
      else row.status.textContent=checkedText+(row.analysisNote?' '+row.analysisNote:'');
      app.dispatchEvent(new CustomEvent('studio:simulation-state',{detail:{phase,message}}));
    }
  });
  const nextPaint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));

  function clear(){
    ++epoch;job?.abort();job=null;tuning?.abort();tuning=null;queued=null;admitted=null;run=null;updateWaveExport('not_run');
    app.dispatchEvent(new CustomEvent('studio:admitted',{detail:null}));
    delete app.dataset.revision;delete app.dataset.integrity;resetSimulation();
    for(const dispose of stop)dispose();
    stop=[];
    schematic.replaceChildren();schematic.setAttribute('aria-label','Circuit schematic');drawings=[];
    name.textContent='';stage.dataset.stage='empty';app.dataset.stage='empty';
    menu.open=false;menu.hidden=true;
    reason.textContent='Generate a circuit first';
  }

  // Part picking on the displayed copy only. The verified SVG text is unchanged.
  let drawings=[];
  const symbols=globalThis.reviewPolicy?.symbols??{};
  function pick(svg,x,y){
    const ctm=svg.getScreenCTM?.();
    if(!ctm)return null;
    const p=new DOMPoint(x,y).matrixTransform(ctm.inverse());
    let best=null;
    for(const g of svg.querySelectorAll('.ss-symbols > g[data-ref]')){
      const body=symbols[g.dataset.kind]?.body, m=g.getAttribute('transform')?.match(/-?\d+/g)?.map(Number);
      if(!body||m?.length!==6)continue;
      const pts=[[body[0],body[1]],[body[2],body[3]],[body[0],body[3]],[body[2],body[1]]].map(([u,v])=>[m[0]*u+m[2]*v+m[4],m[1]*u+m[3]*v+m[5]]);
      const box=[Math.min(...pts.map(q=>q[0]))-45,Math.min(...pts.map(q=>q[1]))-45,Math.max(...pts.map(q=>q[0]))+45,Math.max(...pts.map(q=>q[1]))+45];
      if(p.x>=box[0]&&p.x<=box[2]&&p.y>=box[1]&&p.y<=box[3]){
        const d=Math.hypot(p.x-(box[0]+box[2])/2,p.y-(box[1]+box[3])/2);
        if(!best||d<best.d)best={kind:'part',id:g.dataset.ref,type:g.dataset.kind,d};
      }
    }
    if(best)return best;
    let near=null;
    for(const w of svg.querySelectorAll('.ss-wires > [data-wire]')){
      const distance=(a,b,c,d)=>{
        const dx=c-a,dy=d-b,len2=dx*dx+dy*dy||1;
        const t=Math.max(0,Math.min(1,((p.x-a)*dx+(p.y-b)*dy)/len2));
        return Math.hypot(p.x-a-t*dx,p.y-b-t*dy);
      };
      let dist=Infinity;
      if(w.localName==='line'){
        dist=distance(...['x1','y1','x2','y2'].map(k=>Number(w.getAttribute(k))));
      }else{
        const len=w.getTotalLength();
        let a=w.getPointAtLength(0);
        for(let i=1;i<=14;i++){
          const b=w.getPointAtLength(len*i/14);
          dist=Math.min(dist,distance(a.x,a.y,b.x,b.y));a=b;
        }
      }
      if(dist<35&&(!near||dist<near.d))near={kind:'net',id:w.dataset.wire,d:dist};
    }
    return near;
  }
  function mark(hit){
    for(const svg of drawings){
      for(const el of svg.querySelectorAll('.is-picked'))el.classList.remove('is-picked');
      if(!hit)continue;
      const list=hit.kind==='part'?svg.querySelectorAll('.ss-symbols > g[data-ref]'):svg.querySelectorAll('.ss-wires > [data-wire]');
      for(const el of list)if((hit.kind==='part'?el.dataset.ref:el.dataset.wire)===hit.id)el.classList.add('is-picked');
    }
  }
  function choose(hit){
    mark(hit);
    app.dispatchEvent(new CustomEvent('studio:pick',{detail:{kind:hit.kind,id:hit.id,type:hit.type}}));
  }
  app.addEventListener('studio:pick-mark',({detail})=>mark(detail));

  function show(row,quiet=false){
    schematic.innerHTML='<div class="paper"><div class="paperbar"><b>Electrical schematic</b><span>VALIDATED CONNECTIVITY</span></div><div class="drawing"></div><div class="paperfoot"><span>ORTHOGONAL ROUTING</span></div></div><details class="enlarge"><summary>Enlarge schematic</summary><div class="zoom-stage" aria-label="Expanded schematic detail"></div></details>';
    const diagram=document.importNode(row.root,true), zoomed=document.importNode(row.root,true);
    stop.push(mountSchematicCanvas(schematic.querySelector('.drawing'),diagram));
    stop.push(mountSchematicCanvas(schematic.querySelector('.zoom-stage'),zoomed,true));
    for(const [host,svg] of [[schematic.querySelector('.drawing'),diagram],[schematic.querySelector('.zoom-stage'),zoomed]])
      host.addEventListener('schematic:tap',({detail})=>{const hit=pick(svg,detail.x,detail.y);if(hit)choose(hit);});
    drawings=[diagram,zoomed];
    if(!quiet&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      diagram.classList.add('drawing-reveal');
      setTimeout(()=>diagram.classList.remove('drawing-reveal'),1600);
    }
    const nets=[...new Set(row.project.design_inputs.components.flatMap(part=>Object.values(part.pins)))].filter(n=>n!=='0');
    if(nets.length){
      const bar=document.createElement('div');bar.className='studio-probes';bar.setAttribute('aria-label','Schematic nodes');
      const label=document.createElement('span');label.textContent='Highlight node:';bar.append(label);
      for(const id of nets){
        const button=document.createElement('button');button.type='button';button.textContent=id;
        button.addEventListener('click',()=>mark({kind:'net',id}));bar.append(button);
      }
      schematic.querySelector('.paper').append(bar);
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

  const drawingOnly=['Label overlaps','Wire touches a component body','Invalid crossing geometry','Duplicate/overlapping wire','Invalid text geometry','Wire is off-grid','Wire count limit exceeded'];
  const drawingLimit=()=>Object.assign(new Error('drawing limit'),{drawingLimit:true});
  const limitText='Studio accepted the circuit you approved but couldn’t find a drawing of it that passes its own check. That’s a limit of Studio’s drawing, not a problem with your circuit or your request. Simulate stays off.';
  async function generate({example,structured,autoLayout=false,status,button}){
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
      if(autoLayout)status.textContent='Laying out and drawing…';
      let compiled;
      try{compiled=await globalThis.compilePrivateSchematic(raw,controller.signal,autoLayout);}
      catch(err){if(autoLayout&&/^Could not lay out this circuit automatically/.test(String(err?.message)))throw drawingLimit();throw err;}
      if(!current())return;
      // Automatic placement offers a few layouts, best first. Each must pass the
      // same gate, with the graph exactly as the visitor approved it.
      const offers=autoLayout?compiled.map(candidate=>({candidate,submitted:{graph:JSON.parse(raw),layout:candidate?.project?.layout}})):
        [{candidate:compiled,submitted:JSON.parse(raw)}];
      phase='check';
      app.dataset.integrity='checking';
      status.textContent='Drawing complete. Checking schematic…';
      reason.textContent='Checking the schematic';
      // Give the checking state a paint before the synchronous parts of verification.
      // No candidate SVG may enter the page before verify returns.
      await nextPaint();
      if(!current())return;
      gate??=globalThis.createSchematicIntegrityGate(globalThis.reviewPolicy);
      let result,lastError;const reasons=[];
      for(const {candidate,submitted} of offers){
        try{result=await gate.verify(candidate,submitted);break;}catch(err){lastError=err;reasons.push(String(err?.message||''));}
        if(!current())return;
      }
      if(!current())return;
      // Every automatic drawing was turned down for geometry alone (a label or wire
      // in the way), never for a connection: that is a drawing limit, not a fault
      // in the approved circuit. Anything else keeps the gate's own reason.
      const geometryOnly=()=>reasons.length&&reasons.every(r=>drawingOnly.some(x=>r.startsWith(x)));
      if(!result&&autoLayout&&geometryOnly()){
        status.textContent='Trying another way to draw it…';
        let more=[];
        try{more=await globalThis.compilePrivateSchematic(raw,controller.signal,true,true);}
        catch(err){if(err?.name==='AbortError'||!current())throw err;}
        if(!current())return;
        for(const candidate of more){
          try{result=await gate.verify(candidate,{graph:JSON.parse(raw),layout:candidate?.project?.layout});break;}
          catch(err){lastError=err;reasons.push(String(err?.message||''));}
          if(!current())return;
        }
        if(!current())return;
        if(!result&&geometryOnly())throw drawingLimit();
      }
      if(!result)throw lastError;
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
      updateWaveExport('not_run',canSimulate?undefined:unavailable);
      announce();
      // Simulate becomes clickable only now, after the strict gate passed.
    }catch(err){
      if(!current())return;
      if(err?.drawingLimit){paintFailure(status,limitText,'check');return;}
      const why=err?.name==='AbortError'?'The drawing took too long':String(err?.message||'Unable to verify the circuit').slice(0,160);
      paintFailure(status,phase==='check'?'Check failed: '+why:'I couldn’t draw that circuit. '+why+'.',phase);
      if(phase==='draw'){
        const retry=document.createElement('button');
        retry.type='button';retry.className='button';retry.textContent='Try again';
        const failedEpoch=epoch;
        status.append(' ',retry);
        retry.addEventListener('click',event=>{
          if(event.isTrusted&&epoch===failedEpoch&&button.disabled)void generate({example,structured,autoLayout,status,button});
        },{once:true});
      }
    }finally{if(current())job=null;}
  }

  // Live controls: switches and potentiometers. A change makes a new graph with
  // only that part's value different, redraws it on the same placement and sends
  // it through the same gate as any other drawing. Only a passing drawing is
  // shown and simulated; otherwise the circuit on screen stays as it was.
  const liveKinds=new Set(['switch','pbno','pbnc','spdt','dpdt','pot']);
  function announce(){
    const graph=admitted?.canSimulate?admitted.project.design_inputs:null;
    const parts=graph?graph.components.filter(p=>liveKinds.has(p.type)).map(p=>({ref:p.ref,type:p.type,value:p.value})):[];
    app.dispatchEvent(new CustomEvent('studio:admitted',{detail:parts.length?{parts}:null}));
  }
  const tell=(phase,detail={})=>app.dispatchEvent(new CustomEvent('studio:retune',{detail:{phase,...detail}}));
  async function retune(ref,value){
    const row=admitted;
    if(!row||!row.canSimulate||app.dataset.integrity!=='valid')return;
    if(tuning){queued={ref,value};return;}
    const graph=structuredClone(row.project.design_inputs);
    const part=graph.components.find(p=>p.ref===ref);
    if(!part||!liveKinds.has(part.type)||part.value===value)return;
    part.value=value;
    const id=epoch, live=()=>id===epoch&&admitted===row;
    const controller=tuning=new AbortController();
    tell('drawing',{ref,value});
    try{
      gate??=globalThis.createSchematicIntegrityGate(globalThis.reviewPolicy);
      const fixed={graph,layout:row.project.layout};
      let result=null;
      try{
        const candidate=await globalThis.compilePrivateSchematic(JSON.stringify(fixed),controller.signal,false);
        if(!live())return;
        result=await gate.verify(candidate,structuredClone(fixed));
      }catch(err){if(err?.name==='AbortError'||!live())throw err;}
      if(!result){
        // The new label doesn't fit the old placement: lay the circuit out again.
        const offers=await globalThis.compilePrivateSchematic(JSON.stringify(graph),controller.signal,true);
        for(const candidate of offers){
          if(!live())return;
          try{result=await gate.verify(candidate,{graph:structuredClone(graph),layout:candidate?.project?.layout});break;}catch{}
        }
      }
      if(!live())return;
      if(!result)throw new Error('Studio couldn’t draw '+ref+' at '+value+' in a way that passes its check, so the circuit stays as it was');
      const selected=globalThis.resolveStudioSimulation(result.project.design_inputs);
      if(!selected)throw new Error(ref+' at '+value+' can’t be simulated, so the circuit stays as it was');
      for(const dispose of stop)dispose();
      stop=[];
      show(result,true);
      admitted={...result,example:row.example,status:row.status,canSimulate:true,analysisNote:selected.note??''};
      app.dataset.revision=result.revision;
      resetSimulation();
      reason.textContent='Ready to simulate';
      row.status.textContent=checkedText+(admitted.analysisNote?' '+admitted.analysisNote:'');
      updateWaveExport('not_run');
      announce();
      tell('simulating',{ref,value});
      sim.run();
    }catch(err){
      if(!live())return;
      tell('failed',{ref,message:err?.name==='AbortError'?'That change took too long, so the circuit stays as it was.':String(err?.message||'That change didn’t work').replace(/\.?$/,'.')});
      announce();
    }finally{
      if(tuning===controller)tuning=null;
      const next=queued;queued=null;
      if(next&&live())void retune(next.ref,next.value);
    }
  }
  app.addEventListener('studio:retune-request',({detail})=>{if(detail&&typeof detail.ref==='string'&&typeof detail.value==='string')void retune(detail.ref,detail.value);});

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
    const selectedRun=run;
    if(type==='waveform'&&(selectedRun?.row!==row||selectedRun.phase!=='completed'||!selectedRun.waveforms))return;
    menu.open=false;
    try{
      const verified=await gate.verify({svg:row.svg,project:row.project});
      if(!current())return;
      if(verified.revision!==row.revision)throw new Error('Outdated revision');
      const filename=row.example+'.'+type;
      if(type==='waveform'){
        if(run!==selectedRun||selectedRun.provenance.circuit_revision!==verified.revision)return;
        const {points,unit,probe,probes}=selectedRun.waveforms;
        const result={format:'ohmspire-waveforms-v1',provenance:selectedRun.provenance,assumptions:row.analysisNote,
          time_unit:'s',primary_unit:unit,points,
          traces:probe&&probes?{time:probe.time,columns:probes.list.map(({name,label,unit,ref,net,sign})=>({name,label,unit,ref,net,values:probe.columns[name].map(x=>x*(sign??1))}))}:null};
        download(new Blob([JSON.stringify(result)+'\n'],{type:'application/json'}),row.example+'-waveform.json');
      }else if(type==='svg')download(new Blob([verified.svg],{type:'image/svg+xml'}),filename);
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
  function chatContext(){
    if(!admitted||app.dataset.integrity!=='valid'||app.dataset.revision!==admitted.revision)return null;
    const graph=admitted.project.design_inputs;
    return {components:graph.components,transientStopUs:graph.transientStopUs,
      simulation:globalThis.studioChatRunSummary(run,admitted)};
  }
  return Object.freeze({clear,generate,chatContext});
};
