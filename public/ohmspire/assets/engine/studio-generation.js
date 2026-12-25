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
// PNG export: the sheet is larger than the drawing, so the image is cut to where the ink is,
// with the same margin on every side. inkBox reads a canvas's alpha channel; pngFrame turns
// that box (in sheet units) into the viewBox and pixel size of the final image.
globalThis.ohmspireInkBox = function ohmspireInkBox(data, width, height) {
  let x0=width,y0=height,x1=-1,y1=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(data[(y*width+x)*4+3]>16){
    if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
  }
  return x1<0?null:{x0,y0,x1:x1+1,y1:y1+1};
};
globalThis.ohmspirePngFrame = function ohmspirePngFrame(sheetW, sheetH, ink, outW=1200, maxH=2400) {
  const box=ink??{x0:0,y0:0,x1:sheetW,y1:sheetH};
  const pad=12; // sheet units: covers stroke ends the coarse scan can round off
  const x0=Math.max(0,box.x0-pad),y0=Math.max(0,box.y0-pad),x1=Math.min(sheetW,box.x1+pad),y1=Math.min(sheetH,box.y1+pad);
  const cw=x1-x0,ch=y1-y0;
  const margin=Math.round(outW*0.05);
  const k=Math.min((outW-2*margin)/cw,(maxH-2*margin)/ch);
  const dw=Math.round(cw*k),dh=Math.round(ch*k);
  const height=dh+2*margin;
  return {viewBox:[x0,y0,cw,ch],width:outW,height,dx:Math.round((outW-dw)/2),dy:margin,dw,dh};
};
globalThis.createStudioGeneration = function createStudioGeneration(app) {
  const get=id=>document.getElementById(id);
  const stage=get('panel'), name=get('circuit-name'), schematic=get('schematic');
  const menu=get('fixture-export'), reason=get('series-unavailable');
  let gate, job, admitted, run, epoch=0, stop=[], tuning=null, queued=null, history=[], future=[], flowOn=true, flowPaused=false, flowStop=[];
  let resetSimulation=()=>{};
  // Engineering-only interface for the separately designed analysis controls.
  // The app never receives raw mutable admitted state, a draft, or a generation
  // bypass. Each advanced mode has a distinct explicit approval over its deck.
  const advanced=globalThis.createStudioAnalysisBridge?.({
    gate:{verify:c=>(gate??=globalThis.createSchematicIntegrityGate(globalThis.reviewPolicy)).verify(c)},
    current:()=>!tuning&&app.dataset.integrity==='valid'&&!admitted?.draft?admitted:null,
    bank:globalThis.reviewPolicy.symbols,
    metricProvider:()=>import(new URL('../assets/engine/observed-metrics.mjs',location.href)),
    workerFactory:mode=>new Worker(new URL('../assets/engine/'+mode+'-worker.js',location.href)),
    compile:async(graph,signal,base)=>{
      const submitted={graph,layout:base.project.layout};
      const candidate=await globalThis.compilePrivateSchematic(JSON.stringify(submitted),signal,false);
      const verified=await (gate??=globalThis.createSchematicIntegrityGate(globalThis.reviewPolicy)).verify(candidate,submitted);
      return {svg:verified.svg,project:verified.project};
    },
    onState:detail=>app.dispatchEvent(new CustomEvent('studio:analysis-state',{detail}))
  });
  if(advanced)Object.defineProperty(app,'ohmspireAnalysis',{value:advanced});

  const waveButton=menu.querySelector('[data-export=waveform]');
  const csvButton=menu.querySelector('[data-export=waveform-csv]');
  const ascButton=menu.querySelector('[data-export=asc]');
  const picker=menu.querySelector('#wave-pick'), pickList=picker?.querySelector('.wave-pick-list');
  const waveNotice=menu.querySelector('.export-items .muted');
  // Remembers which traces the user unticked, by what they measure, so a rerun keeps the choice.
  const unticked=new Set();
  const traceKey=t=>t.kind==='node'?'v:'+t.net:t.kind+':'+t.ref+':'+(t.label??'');
  function traceName(t){
    if(t.kind==='node')return 'V('+t.net+')';
    const label=t.label??(t.kind==='speed'?'Shaft speed':'Current');
    return t.ref+' '+label.charAt(0).toLowerCase()+label.slice(1);
  }
  function chosenTraces(){
    const list=run?.waveforms?.probes?.list??[];
    return list.filter(t=>!unticked.has(traceKey(t)));
  }
  function refreshPickButtons(phase){
    const ready=phase==='completed'&&Boolean(run?.waveforms?.probe);
    const count=ready?chosenTraces().length:0;
    if(waveButton)waveButton.disabled=!ready||!count;
    if(csvButton)csvButton.disabled=!ready||!count;
    return {ready,count};
  }
  function buildPicker(phase){
    if(!picker||!pickList)return;
    const list=phase==='completed'?run?.waveforms?.probes?.list??[]:[];
    picker.hidden=!list.length;
    pickList.replaceChildren(...list.map(t=>{
      const row=document.createElement('label');
      const box=document.createElement('input');box.type='checkbox';box.checked=!unticked.has(traceKey(t));
      box.addEventListener('change',()=>{box.checked?unticked.delete(traceKey(t)):unticked.add(traceKey(t));updateWaveExport('completed');});
      const unit=t.kind==='speed'?'rpm':t.unit;
      row.append(box,' '+traceName(t)+(unit?' ('+unit+')':''));
      return row;
    }));
  }
  picker?.addEventListener('click',event=>{
    const pick=event.target.closest?.('[data-pick]')?.dataset.pick;if(!pick)return;
    for(const t of run?.waveforms?.probes?.list??[])pick==='all'?unticked.delete(traceKey(t)):unticked.add(traceKey(t));
    buildPicker('completed');updateWaveExport('completed');
  });
  function updateWaveExport(phase,note){
    if(ascButton)ascButton.disabled=!admitted?.canSimulate;
    if(phase!=='completed'||!pickList?.children.length||note!==undefined)buildPicker(phase);
    const {count}=refreshPickButtons(phase);
    const total=run?.waveforms?.probes?.list?.length??0;
    const done=phase==='completed'?(total?(count?count+' of '+total+' waveforms chosen.':'Tick at least one waveform to export.'):'Waveform data is ready for this schematic.'):null;
    if(waveNotice)waveNotice.textContent=note??done??({running:'Simulation running…',failed:'No waveform was produced.',startup_failed:'No waveform was produced.'}[phase]??'Run Simulate to choose and export waveforms.');
  }
  // A read-only record of the checked drawing and its latest run, for the run record panel.
  // The netlist is the one the simulator hashes, so the page can prove they match.
  function publish(){
    let detail=null;
    const row=admitted;
    if(row&&!row.draft&&app.dataset.integrity==='valid'){
      const graph=structuredClone(row.project.design_inputs);
      const profile=globalThis.resolveStudioSimulation?.(graph);
      const last=run?.row===row?run:null;
      detail={revision:row.revision,graph,svg:row.svg,title:graph.title??row.example??'circuit',
        deck:profile?.makeDeck()??null,probeDeck:profile?.makeProbeDeck?.()??null,probes:profile?.probes??null,
        note:profile?.note??'',end:profile?.end??null,engineHash:profile?.engineHash??null,engineVersion:profile?.version??null,
        phase:last?.phase??'not_run',provenance:last?.provenance??null,waveforms:last?.waveforms??null};
    }
    app.dispatchEvent(new CustomEvent('studio:record',{detail}));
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
      startFlow();
      const message=get('series-status').textContent;
      reason.textContent=phase==='running'?'Simulation running':'Ready to simulate';
      if(!row.status){}else if(phase==='failed'||phase==='startup_failed')row.status.textContent=message;
      else row.status.textContent=checkedText+(row.analysisNote?' '+row.analysisNote:'');
      app.dispatchEvent(new CustomEvent('studio:simulation-state',{detail:{phase,message}}));
      publish();
    }
  });
  // Current flow dots, worked out from the finished run (current-flow.js).
  const stopFlow=()=>{for(const f of flowStop.splice(0))f();};
  function startFlow(){
    stopFlow();
    const toggle=get('flow-schematic'), label=toggle?.querySelector('span'), pause=get('flow-pause'), clock=get('flow-time');
    const ready=run?.row===admitted&&run.phase==='completed'&&run.waveforms?.probe&&typeof mountCurrentFlow==='function';
    for(const el of [toggle,pause,clock])if(el)el.hidden=!ready;
    if(!ready){app.dispatchEvent(new CustomEvent('studio:flow-state',{detail:{live:false}}));return;}
    let count=0;
    const ms=t=>(t*1e3).toPrecision(3)+' ms';
    if(flowOn)drawings.forEach((svg,k)=>{
      const f=mountCurrentFlow(svg,{graph:admitted.project.design_inputs,symbols:globalThis.reviewPolicy?.symbols??{},probes:run.waveforms.probes,probe:run.waveforms.probe,
        startPaused:flowPaused,onTime:k===0&&clock?(t,motors=[])=>{
          app.dispatchEvent(new CustomEvent('studio:flow-time',{detail:{t}}));
          clock.textContent='t = '+ms(t)+motors.map(m=>' · '+m.ref+' '+Math.round(m.rpm).toLocaleString('en-US').replace('-','−')+' rpm').join('');
          clock.title=motors.length?'Shaft speed from the simulation. On the drawing the motor turns '+Math.round(motors[0].slower).toLocaleString('en-US')+'× slower than real, so it can be seen.':'';
        }:undefined});
      flowStop.push(f);count=Math.max(count,f.count);
    });
    if(!toggle)return;
    const live=flowOn&&count>0;
    toggle.setAttribute('aria-pressed',String(flowOn));
    toggle.disabled=flowOn&&count===0;
    toggle.classList.toggle('is-on',live);
    if(label)label.textContent=flowOn&&count===0?'No current flow to show':'Current flow';
    toggle.title=flowOn&&count===0?'This run did not record the current of every part on any wire.':'Dots follow the simulated current: they move its way, ten times the current moves twice as fast, and they stop where none flows. Relay contacts move as the simulated coil pulls in and drops out.';
    if(pause){pause.hidden=!live;const playing=flowStop[0]?.playing?.()??false;pause.setAttribute('aria-pressed',String(!playing));pause.querySelector('span').textContent=playing?'Pause':'Play';pause.title=playing?'Pause the playback of this run':'Play this run again';pause.querySelector('path')?.setAttribute('d',playing?'M9 6v12M15 6v12':'M8 5l11 7-11 7z');}
    if(clock)clock.hidden=!live;
    app.dispatchEvent(new CustomEvent('studio:flow-state',{detail:{live,playing:live&&(flowStop[0]?.playing?.()??false)}}));
  }
  get('flow-schematic')?.addEventListener('click',e=>{if(!e.isTrusted)return;flowOn=!flowOn;startFlow();});
  // The flow's Pause and the simulator's sweep Pause act on the same playhead.
  function flipFlowPause(){
    if(!flowStop.length)return;
    flowPaused=flowStop[0].playing();
    for(const f of flowStop)f.pause?.(flowPaused);
    const b=get('flow-pause');b.setAttribute('aria-pressed',String(flowPaused));b.querySelector('span').textContent=flowPaused?'Play':'Pause';b.title=flowPaused?'Play this run again':'Pause the playback of this run';b.querySelector('path')?.setAttribute('d',flowPaused?'M8 5l11 7-11 7z':'M9 6v12M15 6v12');
    app.dispatchEvent(new CustomEvent('studio:flow-state',{detail:{live:true,playing:!flowPaused}}));
  }
  get('flow-pause')?.addEventListener('click',e=>{if(e.isTrusted)flipFlowPause();});
  app.addEventListener('studio:flow-pause-request',flipFlowPause);
  const nextPaint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));

  function clear(){
    advanced?.invalidate();
    history=[];future=[];stopFlow();for(const id of ["flow-schematic","flow-pause","flow-time"]){const el=get(id);if(el)el.hidden=true;}
    app.dispatchEvent(new CustomEvent('studio:flow-state',{detail:{live:false}}));
    ++epoch;job?.abort();job=null;tuning?.abort();tuning=null;queued=null;admitted=null;run=null;updateWaveExport('not_run');
    app.dispatchEvent(new CustomEvent('studio:admitted',{detail:null}));
    app.dispatchEvent(new CustomEvent('studio:drawn',{detail:null}));
    app.dispatchEvent(new CustomEvent('studio:record',{detail:null}));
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
  // Screen pixels per drawing unit, so a finger-sized target stays finger-sized at any zoom.
  const perUnit=svg=>{const m=svg.getScreenCTM?.();return m?Math.hypot(m.a,m.b)||1:1;};
  function pick(svg,x,y){
    const ctm=svg.getScreenCTM?.();
    if(!ctm)return null;
    const k=perUnit(svg);
    const p=new DOMPoint(x,y).matrixTransform(ctm.inverse());
    let best=null;
    // Drawing a wire: the pin ends are the targets.
    if(app.dataset.wire==='on'){
      for(const pin of pinSpots(svg)){
        const d=Math.hypot(p.x-pin.x,p.y-pin.y);
        if(d<=Math.max(55,40/k)&&(!best||d<best.d))best={kind:'pin',id:pin.ref+'.'+pin.pin,ref:pin.ref,pin:pin.pin,d};
      }
      // Not on a pin: a wire can end anywhere on another wire.
      return best??nearWire(svg,p);
    }
    // While editing, an open pin ring starts a wire when tapped.
    if(app.classList.contains('editing-big')){
      const loose=new Set((admitted?.problems??[]).filter(q=>q.kind==='loose').map(q=>q.ref+'.'+q.pin));
      for(const pin of pinSpots(svg)){
        if(!loose.has(pin.ref+'.'+pin.pin))continue;
        const d=Math.hypot(p.x-pin.x,p.y-pin.y);
        if(d<=Math.max(45,34/k)&&(!best||d<best.d))best={kind:'pin',id:pin.ref+'.'+pin.pin,ref:pin.ref,pin:pin.pin,d};
      }
      if(best)return best;
    }
    for(const g of svg.querySelectorAll('.ss-symbols > g[data-ref]')){
      const body=symbols[g.dataset.kind]?.body, m=g.getAttribute('transform')?.match(/-?\d+/g)?.map(Number);
      if(!body||m?.length!==6)continue;
      const pts=[[body[0],body[1]],[body[2],body[3]],[body[0],body[3]],[body[2],body[1]]].map(([u,v])=>[m[0]*u+m[2]*v+m[4],m[1]*u+m[3]*v+m[5]]);
      const pad=Math.max(45,16/k), box=[Math.min(...pts.map(q=>q[0]))-pad,Math.min(...pts.map(q=>q[1]))-pad,Math.max(...pts.map(q=>q[0]))+pad,Math.max(...pts.map(q=>q[1]))+pad];
      if(p.x>=box[0]&&p.x<=box[2]&&p.y>=box[1]&&p.y<=box[3]){
        const d=Math.hypot(p.x-(box[0]+box[2])/2,p.y-(box[1]+box[3])/2);
        if(!best||d<best.d)best={kind:'part',id:g.dataset.ref,type:g.dataset.kind,d};
      }
    }
    if(best)return best;
    return nearWire(svg,p);
  }
  function nearWire(svg,p){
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
      }else if(typeof w.getTotalLength==='function'){
        const len=w.getTotalLength();
        let a=w.getPointAtLength(0);
        for(let i=1;i<=14;i++){
          const b=w.getPointAtLength(len*i/14);
          dist=Math.min(dist,distance(a.x,a.y,b.x,b.y));a=b;
        }
      }
      if(dist<Math.max(35,28/perUnit(svg))&&(!near||dist<near.d))near={kind:'net',id:w.dataset.wire,d:dist};
    }
    return near;
  }
  // Where each part's pins end on the drawing, from the symbol's own pin table.
  function branchOf(net){
    const parts=admitted?.project?.design_inputs?.components??[], nets=new Set([net]), refs=new Set();
    for(let grew=true;grew;){
      grew=false;
      for(const p of parts){
        if(p.type==='ground'||refs.has(p.ref)||!Object.values(p.pins).some(n=>nets.has(n)))continue;
        refs.add(p.ref);grew=true;
        for(const n of Object.values(p.pins))if(n!=='0')nets.add(n);
      }
    }
    return [...refs];
  }
  function pinSpots(svg){
    const out=[];
    for(const g of svg.querySelectorAll('.ss-symbols > g[data-ref]')){
      const pins=symbols[g.dataset.kind]?.pins, m=g.getAttribute('transform')?.match(/-?\d+(?:\.\d+)?/g)?.map(Number);
      if(!pins||m?.length!==6)continue;
      for(const [pin,{at}] of Object.entries(pins))out.push({ref:g.dataset.ref,pin,x:m[0]*at[0]+m[2]*at[1]+m[4],y:m[1]*at[0]+m[3]*at[1]+m[5]});
    }
    return out;
  }
  // Wire pieces on the drawing as grid segments, with the node each belongs to.
  function wireSegments(svg){
    const out=[];
    for(const w of svg.querySelectorAll('.ss-wires > [data-wire]')){
      let n;
      if(w.localName==='line')n=['x1','y1','x2','y2'].map(k=>Number(w.getAttribute(k)));
      else{const d=(w.getAttribute('d')??'').match(/-?\d+(?:\.\d+)?/g)?.map(Number);if(!d||d.length<4)continue;n=[d[0],d[1],d.at(-2),d.at(-1)];}
      if(n.every(Number.isFinite))out.push({net:w.dataset.wire,a:[n[0],n[1]],b:[n[2],n[3]],line:w.localName==='line',el:w});
    }
    return out;
  }
  // Scissors: the piece of wire under the tap is removed, and the pins that piece
  // held on are split off onto their own node. A piece inside a loop splits nothing.
  const cutPending=new Set();
  function cutAt(svg,x,y){
    const ctm=svg.getScreenCTM?.();if(!ctm)return null;
    const p=new DOMPoint(x,y).matrixTransform(ctm.inverse());
    const segs=wireSegments(svg);
    const far=s=>{const dx=s.b[0]-s.a[0],dy=s.b[1]-s.a[1],l=dx*dx+dy*dy||1,t=Math.max(0,Math.min(1,((p.x-s.a[0])*dx+(p.y-s.a[1])*dy)/l));return Math.hypot(p.x-s.a[0]-t*dx,p.y-s.a[1]-t*dy);};
    let best=null,bd=Infinity;
    // The reach is about a fingertip on screen, however far the drawing is zoomed out.
    const k=Math.hypot(ctm.a,ctm.b)||1;
    const segKey=s=>s.net+'|'+Math.round(s.a[0])+','+Math.round(s.a[1])+'|'+Math.round(s.b[0])+','+Math.round(s.b[1]);
    for(const s of segs){const d=far(s);if(d<bd){bd=d;best=s;}}
    if(!best||bd>Math.max(40,26/k))return {miss:true};
    // Tapping a piece already cut (dashed) puts it back.
    if(cutPending.has(segKey(best))){cutPending.delete(segKey(best));for(const d of drawings)for(const w of wireSegments(d))if(segKey(w)===segKey(best))w.el.classList.remove('is-cut');return {net:best.net,restored:true};}
    const key=q=>Math.round(q[0])+','+Math.round(q[1]), up=new Map();
    const root=k=>{while(up.has(k)&&up.get(k)!==k)k=up.get(k);return k;};
    const join=(a,b)=>{const ra=root(a),rb=root(b);if(ra!==rb)up.set(ra,rb);};
    for(const s of segs)if(s.net===best.net&&s!==best&&!cutPending.has(segKey(s))){const a=key(s.a),b=key(s.b);if(!up.has(a))up.set(a,a);if(!up.has(b))up.set(b,b);join(a,b);}
    const ka=key(best.a),kb=key(best.b);
    if(!up.has(ka))up.set(ka,ka);if(!up.has(kb))up.set(kb,kb);
    // A piece on a loop of wire: it is cut (shown dashed), but the node is still joined the
    // other way round, so nothing splits until a second piece of that loop is cut too.
    // On a route the user drew with corners, a piece that splits nothing is part of that route:
    // cutting it takes the drawn route out, and the node is redrawn on a plain route.
    const hold=()=>{if(admitted?.project?.layout?.wire_hints?.[best.net])return {net:best.net,unroute:true};cutPending.add(segKey(best));for(const d of drawings)for(const w of wireSegments(d))if(segKey(w)===segKey(best))w.el.classList.add('is-cut');return {net:best.net,loop:true};};
    if(root(ka)===root(kb))return hold();
    const parts=admitted?.project?.design_inputs?.components??[], sideA=[],sideB=[];
    for(const g of svg.querySelectorAll('.ss-symbols > g[data-ref]')){
      const part=parts.find(q=>q.ref===g.dataset.ref), pins=symbols[g.dataset.kind]?.pins, m=g.getAttribute('transform')?.match(/-?\d+(?:\.\d+)?/g)?.map(Number);
      if(!part||!pins||m?.length!==6)continue;
      for(const [pin,{at}] of Object.entries(pins)){
        if(part.pins[pin]!==best.net)continue;
        const k=key([m[0]*at[0]+m[2]*at[1]+m[4],m[1]*at[0]+m[3]*at[1]+m[5]]), r=root(k);
        if(r===root(ka))sideA.push([part.ref,pin]);else if(r===root(kb))sideB.push([part.ref,pin]);
      }
    }
    if(!sideA.length||!sideB.length)return hold();
    return {net:best.net,away:sideA.length<sideB.length?sideA:sideB};
  }
  // Node labels: dropped when their node is gone, and put back on their wire after a change moves it.
  function pruneLabels(graph,layout){
    // A wire's bends go with its node: dropped when the node is gone.
    if(layout?.wire_hints){
      const live=new Set(graph.components.flatMap(p=>Object.values(p.pins)));
      for(const n of Object.keys(layout.wire_hints))if(looseNet.test(n)||!live.has(n))delete layout.wire_hints[n];
      if(!Object.keys(layout.wire_hints).length)delete layout.wire_hints;
    }
    if(layout?.ground_of){
      const by=new Map(graph.components.map(p=>[p.ref,p]));
      for(const [r,g] of Object.entries(layout.ground_of))if(by.get(g)?.type!=='ground'||!by.has(r)||by.get(r).type==='ground'||!Object.values(by.get(r).pins).includes('0'))delete layout.ground_of[r];
      if(!Object.keys(layout.ground_of).length)delete layout.ground_of;
    }
    if(!layout?.net_labels)return;
    const nets=new Set(graph.components.flatMap(p=>Object.values(p.pins)));
    for(const n of Object.keys(layout.net_labels))if(n==='0'||looseNet.test(n)||!nets.has(n))delete layout.net_labels[n];
    if(!Object.keys(layout.net_labels).length)delete layout.net_labels;
  }
  function labelSpots(svg,net){
    const segs=wireSegments(svg).filter(s=>s.net===net&&s.line), deg=new Map(), flat=new Map();
    const key=q=>q[0]+','+q[1];
    for(const s of segs)for(const q of [s.a,s.b]){deg.set(key(q),(deg.get(key(q))??0)+1);if(s.a[1]===s.b[1])flat.set(key(q),(flat.get(key(q))??0)+1);}
    const pts=[...deg.keys()].map(k=>k.split(',').map(Number));
    if(!pts.length)return [];
    const cx=pts.reduce((t,q)=>t+q[0],0)/pts.length, cy=pts.reduce((t,q)=>t+q[1],0)/pts.length;
    const rank=q=>{const k=key(q);return (deg.get(k)===2&&flat.get(k)===2?0:deg.get(k)===2?1:2)*1e6+Math.hypot(q[0]-cx,q[1]-cy);};
    return pts.sort((a,b)=>rank(a)-rank(b)).slice(0,10);
  }
  async function placeLabels(names,fail){
    const placed=[];
    for(const name of names){
      const row=admitted, svg=drawings[0];
      if(!row||!svg)break;
      let ok=false;
      for(const at of labelSpots(svg,name)){
        for(const offset of [[12,-12],[12,52]]){
          const layout=structuredClone(row.project.layout);
          layout.net_labels={...(layout.net_labels??{}),[name]:{at,offset}};
          try{if(await applyOnce(row,{graph:structuredClone(row.project.design_inputs),layout,relayout:false,rerun:'if-ran',fail,record:false,draft:true})){ok=true;break;}}
          catch(err){if(err?.name==='AbortError')throw err;}
          if(admitted!==row)break;
        }
        if(ok||admitted!==row)break;
      }
      if(ok)placed.push(name);
    }
    return placed;
  }
  async function apply(row,args){
    pruneLabels(args.graph,args.layout);
    const want=[...new Set([...Object.keys(args.layout?.net_labels??{}),...(args.labels??[])])];
    let done;
    try{done=await applyOnce(row,args);}
    catch(err){
      if(err?.name==='AbortError'||!args.layout?.net_labels||admitted!==row)throw err;
      // A label no longer sits on its wire after this change: draw without it, then put it back.
      const bare=structuredClone(args.layout);delete bare.net_labels;
      done=await applyOnce(row,{...args,layout:bare});
    }
    if(!done)return done;
    const nets=new Set((admitted?.project?.design_inputs?.components??[]).flatMap(p=>Object.values(p.pins)));
    const missing=want.filter(n=>nets.has(n)&&!admitted?.project?.layout?.net_labels?.[n]);
    if(missing.length){const placed=await placeLabels(missing,args.fail);args.unlabelled=missing.filter(n=>!placed.includes(n));}
    return admitted&&admitted!==row?{...done,project:admitted.project}:done;
  }
  // Dots on every pin end while a wire is being drawn, on the displayed copies only.
  let wireFrom=null;
  function pinMarks(){
    const ns='http://www.w3.org/2000/svg';
    for(const svg of drawings){
      svg.querySelector('.pin-marks')?.remove();
      const wiring=app.dataset.wire==='on', editing=app.classList.contains('editing-big');
      // An open pin end shows as a ring while editing, like an unconnected pin in a SPICE editor.
      const loose=new Set((admitted?.problems??[]).filter(q=>q.kind==='loose').map(q=>q.ref+'.'+q.pin));
      if(!wiring&&!(editing&&loose.size))continue;
      const g=document.createElementNS(ns,'g');g.setAttribute('class','pin-marks');g.setAttribute('aria-hidden','true');
      for(const spot of pinSpots(svg)){
        const open=loose.has(spot.ref+'.'+spot.pin);
        if(!wiring&&!open)continue;
        const c=document.createElementNS(ns,'circle');
        c.setAttribute('cx',String(spot.x));c.setAttribute('cy',String(spot.y));c.setAttribute('r',String(Math.round(Math.max(20,7/perUnit(svg)))));
        c.setAttribute('class','pin-mark'+(open?' is-loose':'')+(wireFrom&&wireFrom.ref===spot.ref&&wireFrom.pin===spot.pin?' is-from':''));
        g.append(c);
      }
      svg.append(g);
    }
  }
  // Bends: dragging a wire from a pin to an empty spot leaves a corner there. The next drag
  // starts from that corner, and the wire that is finally joined goes through every corner.
  let bends=[], bendFrom=null;
  const orth=points=>{const out=[points[0]];for(const q of points.slice(1)){const p=out.at(-1);if(p[0]!==q[0]&&p[1]!==q[1])out.push([q[0],p[1]]);out.push(q);}return out;};
  function bendStart(svg){
    if(!bendFrom)return null;
    if(bendFrom.kind==='pin'){const q=pinSpots(svg).find(q=>q.ref===bendFrom.ref&&q.pin===bendFrom.pin);return q?[q.x,q.y]:null;}
    return bendFrom.at??null;
  }
  function drawBends(){
    for(const svg of drawings){
      svg.querySelector('.wire-pending')?.remove();
      const start=bendStart(svg);
      if(!bends.length||!start)continue;
      const line=document.createElementNS('http://www.w3.org/2000/svg','polyline');
      line.setAttribute('class','wire-rubber wire-pending');
      line.setAttribute('points',orth([start,...bends]).map(q=>q.join(',')).join(' '));
      svg.append(line);
      for(const b of bends){const c=document.createElementNS('http://www.w3.org/2000/svg','circle');c.setAttribute('class','wire-pending wire-bend');c.setAttribute('cx',String(b[0]));c.setAttribute('cy',String(b[1]));c.setAttribute('r',String(Math.round(Math.max(14,6/perUnit(svg)))));svg.append(c);}
    }
  }
  function clearBends(){bends=[];bendFrom=null;drawBends();}
  app.addEventListener('studio:wire-mode',({detail})=>{wireFrom=detail?.from??null;if(!detail?.on)clearBends();pinMarks();drawBends();});
  function mark(hit){
    for(const svg of drawings){
      for(const el of svg.querySelectorAll('.is-picked'))el.classList.remove('is-picked');
      for(const el of svg.querySelectorAll('.net-tag'))el.remove();
      if(!hit)continue;
      if(hit.kind==='pin'){for(const el of svg.querySelectorAll('.ss-symbols > g[data-ref]'))if(el.dataset.ref===hit.ref)el.classList.add('is-picked');continue;}
      const list=hit.kind==='part'?svg.querySelectorAll('.ss-symbols > g[data-ref]'):svg.querySelectorAll('.ss-wires > [data-wire]');
      for(const el of list)if((hit.kind==='part'?el.dataset.ref:el.dataset.wire)===hit.id)el.classList.add('is-picked');
      // A picked node also gets its name written on its longest wire.
      if(hit.kind==='net'){
        let best=null;
        for(const el of svg.querySelectorAll('.ss-wires > line[data-wire]')){
          if(el.dataset.wire!==hit.id)continue;
          const [x1,y1,x2,y2]=['x1','y1','x2','y2'].map(k=>Number(el.getAttribute(k)));
          const len=Math.abs(x2-x1)+Math.abs(y2-y1);if(!best||len>best.len)best={len,x:(x1+x2)/2,y:(y1+y2)/2};
        }
        if(best){
          const ns=svg.namespaceURI, g=document.createElementNS(ns,'g'), r=document.createElementNS(ns,'rect'), t=document.createElementNS(ns,'text');
          const name=hit.id==='0'?'0 V':hit.id, w=name.length*30+40;
          g.setAttribute('class','net-tag');g.setAttribute('pointer-events','none');
          for(const [k,v] of Object.entries({x:best.x-w/2,y:best.y-80,width:w,height:62,rx:14}))r.setAttribute(k,v);
          for(const [k,v] of Object.entries({x:best.x,y:best.y-34,'text-anchor':'middle'}))t.setAttribute(k,v);
          t.textContent=name;g.append(r,t);svg.append(g);
        }
      }
    }
    for(const b of schematic.querySelectorAll('.studio-probes button'))b.setAttribute('aria-pressed',String(hit?.kind==='net'&&b.textContent===hit.id));
  }
  function choose(hit){
    mark(hit);
    app.dispatchEvent(new CustomEvent('studio:pick',{detail:{kind:hit.kind,id:hit.id,type:hit.type,ref:hit.ref,pin:hit.pin}}));
  }
  app.addEventListener('studio:pick-mark',({detail})=>mark(detail));

  function show(row,quiet=false){
    stopFlow();
    cutPending.clear();
    schematic.innerHTML='<div class="paper"><div class="paperbar"><b>Electrical schematic</b><span>VALIDATED CONNECTIVITY</span></div><div class="drawing"></div><div class="paperfoot"><span>ORTHOGONAL ROUTING</span></div></div><details class="enlarge"><summary>Enlarge schematic</summary><div class="zoom-stage" aria-label="Expanded schematic detail"></div></details>';
    const diagram=document.importNode(row.root,true), zoomed=document.importNode(row.root,true);
    stop.push(mountSchematicCanvas(schematic.querySelector('.drawing'),diagram));
    stop.push(mountSchematicCanvas(schematic.querySelector('.zoom-stage'),zoomed,true));
    for(const [host,svg] of [[schematic.querySelector('.drawing'),diagram],[schematic.querySelector('.zoom-stage'),zoomed]])
      host.addEventListener('schematic:tap',({detail})=>{
        // Placing a part from the palette: report the tapped spot in drawing units.
        if(app.dataset.place==='on'){
          const ctm=svg.getScreenCTM?.();if(!ctm)return;
          const q=new DOMPoint(detail.x,detail.y).matrixTransform(ctm.inverse());
          app.dispatchEvent(new CustomEvent('studio:place-at',{detail:{x:q.x,y:q.y}}));return;
        }
        if(app.dataset.tool==='cut'){
          const cut=cutAt(svg,detail.x,detail.y);
          if(cut?.away)app.dispatchEvent(new CustomEvent('studio:edit-request',{detail:{op:'cut',net:cut.net,away:cut.away}}));
          else if(cut?.unroute)app.dispatchEvent(new CustomEvent('studio:edit-request',{detail:{op:'unroute',net:cut.net}}));
          else app.dispatchEvent(new CustomEvent('studio:cut-miss',{detail:{loop:!!cut?.loop,restored:!!cut?.restored,net:cut?.net==='0'?'0 V':cut?.net}}));
          return;
        }
        const hit=pick(svg,detail.x,detail.y);if(hit)choose(hit);
        else if(app.dataset.wire==='on')app.dispatchEvent(new CustomEvent('studio:wire-miss'));});
    // While editing, a part can be dragged to a new spot; it snaps to the 50-unit grid.
    for(const [host,svg] of [[schematic.querySelector('.drawing'),diagram],[schematic.querySelector('.zoom-stage'),zoomed]]){
      let held=null;
      host.addEventListener('schematic:press',e=>{
        if(!app.classList.contains('editing-big'))return;
        // Wiring: press on a pin and drag to another pin or a wire, as on a phone.
        if(app.dataset.wire==='on'){
          const ctm0=svg.getScreenCTM?.();
          if(bends.length&&ctm0){
            const p=new DOMPoint(e.detail.x,e.detail.y).matrixTransform(ctm0.inverse()), last=bends.at(-1), k=perUnit(svg);
            if(Math.hypot(p.x-last[0],p.y-last[1])<=Math.max(55,40/k)){
              e.preventDefault();
              const line=document.createElementNS('http://www.w3.org/2000/svg','polyline');
              line.setAttribute('class','wire-rubber');line.setAttribute('points',last.join(','));svg.append(line);
              held={wire:true,from:bendFrom,line,x:e.detail.x,y:e.detail.y,origin:last,chain:true};return;
            }
          }
          const from=pick(svg,e.detail.x,e.detail.y), ctm=svg.getScreenCTM?.();
          if(!['pin','net'].includes(from?.kind)||!ctm)return;
          // A wire can start on a pin end or anywhere on an existing wire.
          const spot=from.kind==='pin'?pinSpots(svg).find(q=>q.ref===from.ref&&q.pin===from.pin):new DOMPoint(e.detail.x,e.detail.y).matrixTransform(ctm.inverse());
          if(!spot)return;
          e.preventDefault();
          // A new wire from somewhere else drops the corners of an unfinished one.
          if(bends.length)clearBends();
          const line=document.createElementNS('http://www.w3.org/2000/svg','polyline');
          line.setAttribute('class','wire-rubber');line.setAttribute('points',spot.x+','+spot.y);svg.append(line);
          held={wire:true,from,line,x:e.detail.x,y:e.detail.y,origin:[spot.x,spot.y]};return;
        }
        // Placing a part: the press is the editor's, so a finger that drifts places the part
        // where it is let go instead of panning the drawing.
        if(app.dataset.place==='on'){e.preventDefault();held={place:true,x:e.detail.x,y:e.detail.y};return;}
        if(app.dataset.tool)return;
        const hit=pick(svg,e.detail.x,e.detail.y), ctm=svg.getScreenCTM?.();
        if(!ctm)return;
        // Pressing on a wire and dragging moves the whole branch it joins, everything
        // connected to it except through ground, as when a group is moved in a SPICE editor.
        if(hit?.kind==='net'&&hit.id!=='0'){
          const refs=branchOf(hit.id);if(!refs.length)return;
          const gs=[...svg.querySelectorAll('.ss-symbols > g[data-ref]')].filter(x=>refs.includes(x.dataset.ref));
          e.preventDefault();held={branch:refs,gs:gs.map(g=>[g,g.getAttribute('transform')??'']),scale:Math.hypot(ctm.a,ctm.b)||1,dx:0,dy:0};return;
        }
        if(hit?.kind!=='part')return;
        const g=[...svg.querySelectorAll('.ss-symbols > g[data-ref]')].find(x=>x.dataset.ref===hit.id);
        if(!g)return;
        e.preventDefault();held={hit,g,base:g.getAttribute('transform')??'',scale:Math.hypot(ctm.a,ctm.b)||1,dx:0,dy:0};
      });
      host.addEventListener('schematic:drag',e=>{
        if(!held)return;
        if(held.place)return;
        if(held.wire){
          const ctm=svg.getScreenCTM?.();if(!ctm)return;
          const q=new DOMPoint(held.x+e.detail.dx,held.y+e.detail.dy).matrixTransform(ctm.inverse());
          // The wire being drawn runs at right angles, as it will be drawn.
          held.line.setAttribute('points',orth([held.origin,[q.x,q.y]]).map(v=>v.join(',')).join(' '));return;
        }
        held.dx=Math.round(e.detail.dx/held.scale/50)*50;held.dy=Math.round(e.detail.dy/held.scale/50)*50;
        if(held.branch){for(const [g,base] of held.gs){g.setAttribute('transform',`translate(${held.dx} ${held.dy}) ${base}`);g.classList.add('is-dragging');}return;}
        held.g.setAttribute('transform',`translate(${held.dx} ${held.dy}) ${held.base}`);held.g.classList.add('is-dragging');
      });
      host.addEventListener('schematic:drop',e=>{
        if(!held)return;
        if(held.place){
          const h=held;held=null;
          if(!e.detail.moved)return; // a plain tap follows as a tap and places there
          const ctm=svg.getScreenCTM?.();if(!ctm)return;
          const q=new DOMPoint(h.x+e.detail.dx,h.y+e.detail.dy).matrixTransform(ctm.inverse());
          app.dispatchEvent(new CustomEvent('studio:place-at',{detail:{x:q.x,y:q.y}}));return;
        }
        if(held.wire){
          const h=held;held=null;h.line.remove();
          if(!e.detail.moved)return; // a plain tap on the pin follows as a tap
          const to=pick(svg,h.x+e.detail.dx,h.y+e.detail.dy);
          // Let go on an empty spot: that is a corner, and the wire carries on from it.
          if(!to||to.kind==='part'){
            const ctm=svg.getScreenCTM?.();
            if(!ctm)return app.dispatchEvent(new CustomEvent('studio:wire-miss'));
            const q=new DOMPoint(h.x+e.detail.dx,h.y+e.detail.dy).matrixTransform(ctm.inverse());
            // A corner stays on the sheet: past an edge it sits on the edge's last grid line.
            const vb=[0,0,4800,4800], fit=(v,max)=>Math.min(Math.max(50,Math.round(v/50)*50),Math.min(4750,Math.floor((max-50)/50)*50));
            const at=[fit(q.x,vb[2]||4800),fit(q.y,vb[3]||4800)];
            if(!h.chain){bends=[];bendFrom=h.from.kind==='pin'?{kind:'pin',ref:h.from.ref,pin:h.from.pin}:{kind:'net',id:h.from.id,at:h.origin.map(v=>Math.round(v/50)*50)};}
            if(bends.length<8&&!(bends.length&&bends.at(-1)[0]===at[0]&&bends.at(-1)[1]===at[1]))bends.push(at);
            drawBends();
            app.dispatchEvent(new CustomEvent('studio:wire-bend',{detail:{count:bends.length,from:bendFrom.kind==='pin'?{ref:bendFrom.ref,pin:bendFrom.pin}:null}}));
            return;
          }
          if(to.kind==='pin'&&to.ref===h.from.ref&&to.pin===h.from.pin){app.dispatchEvent(new CustomEvent('studio:wire-miss'));return;}
          app.dispatchEvent(new CustomEvent('studio:wire-reset'));
          if(h.from.kind==='pin'){choose(h.from);choose(to);return;}
          // From a wire: to a pin joins that pin to it; to another wire joins the two nodes.
          if(to.kind==='part')return app.dispatchEvent(new CustomEvent('studio:wire-miss'));
          const parts=admitted?.project?.design_inputs?.components??[];
          let ask=null;
          if(to.kind==='pin')ask={op:'join',ref:to.ref,pin:to.pin,toNet:h.from.id};
          else if(to.id!==h.from.id){const p=parts.find(q=>Object.values(q.pins).includes(to.id));const pin=p&&Object.keys(p.pins).find(k=>p.pins[k]===to.id);if(p)ask={op:'join',ref:p.ref,pin,toNet:h.from.id};}
          if(ask)app.dispatchEvent(new CustomEvent('studio:edit-request',{detail:ask}));
          else app.dispatchEvent(new CustomEvent('studio:wire-miss'));
          return;
        }
        const h=held;held=null;
        if(h.branch){
          for(const [g,base] of h.gs){g.setAttribute('transform',base);g.classList.remove('is-dragging');}
          if(!e.detail.moved||(!h.dx&&!h.dy))return;
          app.dispatchEvent(new CustomEvent('studio:edit-request',{detail:{op:'move-group',refs:h.branch,dx:h.dx/50,dy:h.dy/50}}));return;
        }
        h.g.setAttribute('transform',h.base);h.g.classList.remove('is-dragging');
        if(!e.detail.moved||(!h.dx&&!h.dy))return;
        choose(h.hit);
        app.dispatchEvent(new CustomEvent('studio:edit-request',{detail:{op:'move',ref:h.hit.id,dx:h.dx/50,dy:h.dy/50,steps:true}}));
      });
    }
    drawings=[diagram,zoomed];pinMarks();
    if(row===admitted)startFlow();
    if(!quiet&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      diagram.classList.add('drawing-reveal');
      setTimeout(()=>diagram.classList.remove('drawing-reveal'),1600);
    }
    const nets=[...new Set(row.project.design_inputs.components.flatMap(part=>Object.values(part.pins)))].filter(n=>n!=='0'&&!/^NC_\d+$/.test(n));
    if(nets.length){
      const bar=document.createElement('div');bar.className='studio-probes';bar.setAttribute('aria-label','Schematic nodes');
      const label=document.createElement('span');label.textContent='Highlight node:';bar.append(label);
      for(const id of nets){
        const button=document.createElement('button');button.type='button';button.textContent=id;
        button.setAttribute('aria-pressed','false');
        button.addEventListener('click',()=>mark(button.getAttribute('aria-pressed')==='true'?null:{kind:'net',id}));bar.append(button);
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
      const fault=globalThis.studioWiringFault?.(result.project.design_inputs.components);
      status.textContent=fault?'Warning: '+fault+'. Simulate shows what that does to the parts.':
        checkedText+' '+(canSimulate?'Ready to simulate.'+(analysisNote?' '+analysisNote:''):unavailable);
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
    pinMarks();
    const graph=admitted?.canSimulate?admitted.project.design_inputs:null;
    const parts=graph?graph.components.filter(p=>liveKinds.has(p.type)).map(p=>({ref:p.ref,type:p.type,value:p.value})):[];
    app.dispatchEvent(new CustomEvent('studio:admitted',{detail:parts.length?{parts}:null}));
    const all=admitted?admitted.project.design_inputs.components.filter(p=>p.type!=='ground').map(p=>({ref:p.ref,type:p.type,value:p.value,pins:{...p.pins}})):null;
    app.dispatchEvent(new CustomEvent('studio:drawn',{detail:all?{parts:all,draft:admitted.draft?{problems:admitted.problems}:null,ground:admitted.project.design_inputs.components.some(p=>p.type==='ground')}:null}));
    publish();
  }
  const tell=(phase,detail={})=>app.dispatchEvent(new CustomEvent('studio:retune',{detail:{phase,...detail}}));
  // Every change to a drawn circuit, from a live control or the editor, goes
  // through the same compiler and integrity gate as a new circuit. A change that
  // doesn't pass leaves the circuit exactly as it was.
  const snapshot=row=>({graph:structuredClone(row.project.design_inputs),layout:structuredClone(row.project.layout)});
  const editState=(phase,detail={})=>app.dispatchEvent(new CustomEvent('studio:edit',{detail:{phase,canUndo:history.length>0,canRedo:future.length>0,...detail}}));
  // A draft is a circuit drawn by hand that isn't finished yet: loose pins, no ground,
  // or parts not joined to the rest. It is shown and can be edited, but never simulated.
  // Loose pins sit on nodes of their own named NC_1, NC_2…
  const looseNet=/^NC_\d+$/;
  function freshLoose(graph,extra=[]){
    const used=new Set([...graph.components.flatMap(p=>Object.values(p.pins)),...extra]);
    let k=1;while(used.has('NC_'+k))k++;return 'NC_'+k;
  }
  // Which ground symbol each part's 0 V pins are drawn to: the one the user wired it to,
  // otherwise the nearest. The drawing uses the same rule.
  function groundFor(graph,layout){
    const grounds=graph.components.filter(p=>p.type==='ground'), out=new Map(), chosen=layout?.ground_of??{};
    if(grounds.length<2||!layout?.placements)return out;
    for(const p of graph.components){
      if(p.type==='ground'||!Object.values(p.pins).includes('0')||!layout.placements[p.ref])continue;
      if(grounds.some(g=>g.ref===chosen[p.ref])){out.set(p.ref,chosen[p.ref]);continue;}
      const [x,y]=layout.placements[p.ref];let best=null;
      for(const g of grounds){const at=layout.placements[g.ref];if(!at)continue;const d=Math.abs(at[0]-x)+Math.abs(at[1]-y);if(!best||d<best.d)best={d,ref:g.ref};}
      if(best)out.set(p.ref,best.ref);
    }
    return out;
  }
  function draftProblems(graph,layout){
    const parts=graph.components,out=[];
    if(!parts.some(p=>p.type!=='ground'))out.push({kind:'empty'});
    const hasGround=parts.some(p=>p.type==='ground');
    if(!hasGround)out.push({kind:'ground'});
    const count=new Map();
    for(const p of parts)for(const n of Object.values(p.pins))count.set(n,(count.get(n)??0)+1);
    // An unused relay or switch contact, or a 555 control pin, may stay open, as on a real board.
    const openPins={relay:['NO','NC'],spdt:['A','B'],dpdt:['A1','B1','A2','B2'],ne555:['CTRL']};
    for(const p of parts)for(const [pin,n] of Object.entries(p.pins))if((count.get(n)??0)<2&&!openPins[p.type]?.includes(pin))out.push({kind:'loose',ref:p.ref,type:p.type,pin});
    // Several ground symbols: each part's 0 V pins wire to the one it was wired to, or else the nearest,
    // the same rule the drawing uses, so a ground symbol no part is wired to is still loose.
    const grounds=parts.filter(p=>p.type==='ground');
    if(grounds.length>1&&layout?.placements){
      const used=new Set(groundFor(graph,layout).values());
      for(const g of grounds)if(!used.has(g.ref))out.push({kind:'loose',ref:g.ref,type:'ground',pin:'REF'});
    }
    if(hasGround){
      const reach=new Set(['0']);
      for(const _ of parts)for(const p of parts){const n=Object.values(p.pins);if(n.some(k=>reach.has(k)))n.forEach(k=>reach.add(k));}
      // Parts that reach each other but not ground are one group, named together.
      const cut=parts.filter(p=>p.type!=='ground'&&!Object.values(p.pins).some(n=>reach.has(n))), seen=new Set();
      for(const p of cut){
        if(seen.has(p.ref))continue;
        const nets=new Set(Object.values(p.pins).filter(n=>!looseNet.test(n))), refs=[p.ref];seen.add(p.ref);
        for(let grew=true;grew;){grew=false;for(const q of cut)if(!seen.has(q.ref)&&Object.values(q.pins).some(n=>nets.has(n))){seen.add(q.ref);refs.push(q.ref);Object.values(q.pins).forEach(n=>{if(!looseNet.test(n))nets.add(n);});grew=true;}}
        out.push({kind:'island',ref:p.ref,refs});
      }
    }
    return out;
  }
  const svgTags=new Set(['svg','title','desc','g','line','path','text','tspan','circle','rect','polyline','polygon','ellipse']);
  function parseDraft(text){
    const root=new DOMParser().parseFromString(text,'image/svg+xml').documentElement;
    if(root.localName!=='svg'||root.namespaceURI!=='http://www.w3.org/2000/svg')throw new Error('Studio couldn’t read that drawing');
    for(const el of [root,...root.querySelectorAll('*')]){
      if(!svgTags.has(el.localName))throw new Error('Studio couldn’t read that drawing');
      for(const a of [...el.attributes])if(/^on|href/i.test(a.name)||/javascript:/i.test(a.value))el.removeAttribute(a.name);
    }
    return root;
  }
  const placeWhy=m=>/collision|intersects|crosses|obstructed|Overlapping|escapes|outside/i.test(m)?'there’s no room there; it would touch another part or wire':
    /No readable label/.test(m)?'there’s no room for its label there':/both pins|has pins/.test(m)?m.replace(/\.$/,'').toLowerCase():'the drawing refused it ('+m.replace(/\.$/,'')+')';
  let draftSeq=0;
  // The drawing nudges a label off any wire it lands on, sometimes far from its part.
  // Try it where it is, then beside the part on each side, and keep the spot it moves least from.
  async function bestLabel(graph,layout,ref){
    const label=layout.label_at?.[ref], place=layout.placements?.[ref];
    if(!label||!place)return;
    try{
      const draft=draftProblems(graph,layout).length>0;
      const tries=[[...label]].concat([[150,-20],[-250,-20],[-50,-170],[-50,170]].map(([x,y])=>[place[0]+x,place[1]+y]));
      const signal=new AbortController().signal;let best=null;
      for(const at of tries){
        const attempt=structuredClone(layout);attempt.label_at[ref]=[...at];
        let c;try{c=await globalThis.compilePrivateSchematic(JSON.stringify({graph,layout:attempt}),signal,false,false,draft);}catch{continue;}
        const m=String(c?.svg??'').match(new RegExp('data-label="'+ref+'"><text x="(-?\\d+)" y="(-?\\d+)"'));
        if(!m)continue;
        const drawn=[Number(m[1]),Number(m[2])], d=Math.hypot(drawn[0]-at[0],drawn[1]-at[1]);
        if(!best||d<best.d)best={d,drawn};
        // A small nudge where it was is fine; only look elsewhere when it lands far away.
        if(best.d<=60)break;
      }
      if(best){label[0]=best.drawn[0];label[1]=best.drawn[1];}
    }catch{}
  }
  async function drawDraft(row,{graph,layout,record=true,fail}){
    advanced?.invalidate();
    const id=epoch, live=()=>id===epoch&&admitted===row;
    const controller=tuning=new AbortController();
    try{
      let candidate;
      try{candidate=await globalThis.compilePrivateSchematic(JSON.stringify({graph,layout}),controller.signal,false,false,true);}
      catch(err){if(err?.name==='AbortError')throw err;throw new Error(fail.replace(/\.$/,'')+': '+placeWhy(String(err?.message||'')));}
      if(!live())return null;
      const result={svg:candidate.svg,project:candidate.project,root:parseDraft(candidate.svg),revision:'draft-'+(++draftSeq)};
      if(record){history.push(snapshot(row));if(history.length>40)history.shift();future=[];}
      for(const dispose of stop)dispose();
      stop=[];
      show(result,true);
      admitted={...result,draft:true,problems:draftProblems(graph,layout),example:row.example,status:row.status,canSimulate:false,analysisNote:''};
      app.dataset.revision=result.revision;app.dataset.integrity='draft';menu.hidden=true;
      resetSimulation();
      const first=admitted.problems[0], more=admitted.problems.length-1;
      const what=!first?'':first.kind==='empty'?'place a part':first.kind==='ground'?'add a ground (0 V) symbol':first.kind==='island'?'wire '+first.ref+' to the rest':first.type==='ground'?'wire the ground symbol':'connect '+first.ref+' '+({one:'pin 1',two:'pin 2'}[first.pin]??first.pin);
      reason.textContent=what?'To simulate, '+what+(more>0?' (and '+more+' more)':''):'Finish the circuit to simulate';
      if(row.status)row.status.textContent='This drawing isn’t finished yet, so Simulate waits. The editor lists what’s left to wire.';
      updateWaveExport('not_run','Finish the circuit to simulate.');
      announce();
      return result;
    }finally{if(tuning===controller)tuning=null;}
  }
  async function applyOnce(row,{graph,layout,relayout,rerun,fail,record=true,draft=false}){
    advanced?.invalidate();
    if(draft&&draftProblems(graph,layout).length)return drawDraft(row,{graph,layout,record,fail});
    const id=epoch, live=()=>id===epoch&&admitted===row;
    const controller=tuning=new AbortController();
    try{
      gate??=globalThis.createSchematicIntegrityGate(globalThis.reviewPolicy);
      let result=null;
      if(layout)try{
        const fixed={graph,layout};
        const candidate=await globalThis.compilePrivateSchematic(JSON.stringify(fixed),controller.signal,false);
        if(!live())return null;
        result=await gate.verify(candidate,structuredClone(fixed));
      }catch(err){if(err?.name==='AbortError'||!live())throw err;}
      if(!result&&relayout){
        // The change doesn't fit the old placement: lay the circuit out again.
        const offers=await globalThis.compilePrivateSchematic(JSON.stringify(graph),controller.signal,true);
        for(const candidate of offers){
          if(!live())return null;
          try{result=await gate.verify(candidate,{graph:structuredClone(graph),layout:candidate?.project?.layout});break;}catch{}
        }
      }
      if(!live())return null;
      if(!result)throw new Error(fail);
      let blocker;
      const selected=globalThis.resolveStudioSimulation(result.project.design_inputs,text=>{blocker=text;});
      if(rerun==='always'&&!selected)throw new Error(fail);
      const ran=run?.row===row&&run.phase==='completed';
      if(record){history.push(snapshot(row));if(history.length>40)history.shift();future=[];}
      for(const dispose of stop)dispose();
      stop=[];
      show(result,true);
      admitted={...result,example:row.example,status:row.status,canSimulate:Boolean(selected),analysisNote:selected?.note??''};
      app.dataset.revision=result.revision;app.dataset.integrity='valid';menu.hidden=false;
      resetSimulation();
      const unavailable='Simulation blocked: '+(blocker??'no supported analysis for this circuit')+'.';
      reason.textContent=selected?'Ready to simulate':unavailable;
      const fault=globalThis.studioWiringFault?.(result.project.design_inputs.components);
      if(row.status)row.status.textContent=fault?'Warning: '+fault+'. Simulate shows what that does to the parts.':
        checkedText+(selected?(admitted.analysisNote?' '+admitted.analysisNote:''):' '+unavailable);
      updateWaveExport('not_run',selected?undefined:unavailable);
      announce();
      if(selected&&(rerun==='always'||rerun==='if-ran'&&ran))sim.run();
      return result;
    }finally{
      if(tuning===controller)tuning=null;
    }
  }
  async function retune(ref,value){
    const row=admitted;
    if(!row||!row.canSimulate||app.dataset.integrity!=='valid')return;
    if(tuning){queued={kind:'retune',ref,value};return;}
    const graph=structuredClone(row.project.design_inputs);
    const part=graph.components.find(p=>p.ref===ref);
    if(!part||!liveKinds.has(part.type)||part.value===value)return;
    part.value=value;
    tell('drawing',{ref,value});
    let done=null;
    try{
      done=await apply(row,{graph,layout:row.project.layout,relayout:true,rerun:'always',
        fail:'Studio couldn’t draw '+ref+' at '+value+' in a way that passes its check and simulates, so the circuit stays as it was'});
      if(!done)return;
      editState('done');
      tell('simulating',{ref,value});
    }catch(err){
      if(admitted!==row)return;
      tell('failed',{ref,message:err?.name==='AbortError'?'That change took too long, so the circuit stays as it was.':String(err?.message||'That change didn’t work').replace(/\.?$/,'.')});
      announce();
    }finally{drain();}
  }
  function drain(){
    const next=queued;queued=null;
    if(!next||!admitted)return;
    if(next.kind==='retune')void retune(next.ref,next.value);else void edit(next);
  }
  // Editor operations on the drawn circuit. Positions are on the 50-unit grid.
  const turn=a=>((a%360)+360)%360;
  async function edit(request){
    const row=admitted;
    if(!row||!['valid','draft'].includes(app.dataset.integrity))return;
    if(tuning){queued={kind:'edit',...request};return;}
    const {op,ref}=request;
    let graph=structuredClone(row.project.design_inputs), layout=structuredClone(row.project.layout);
    let relayout=false, fail, record=true, done, labels=[];
    const part=graph.components.find(p=>p.ref===ref), place=layout?.placements?.[ref];
    if(op==='undo'||op==='redo'){
      const from=op==='undo'?history:future, to=op==='undo'?future:history;
      const step=from.at(-1);
      if(!step)return;
      ({graph,layout}=step);record=false;
      fail='Studio couldn’t restore that step';
      try{
        done=await apply(row,{graph:structuredClone(graph),layout:structuredClone(layout),relayout:true,rerun:'if-ran',fail,record:false,draft:true});
        if(done){from.pop();to.push(snapshot(row));editState('done',{op});}
      }catch(err){editState('failed',{op,message:String(err?.message||fail).replace(/\.?$/,'.')});}
      finally{drain();}
      return;
    }
    if(op==='finish'){
      // Done on a closed circuit that has a source but no ground symbol: take the source's −
      // terminal as 0 V, the way a meter's black lead would, and add a ground symbol there so
      // the drawing shows it. Anything else still missing is named next to Simulate.
      if(app.dataset.integrity!=='draft')return;
      const problems=draftProblems(graph,layout);
      const sources=graph.components.filter(p=>['battery','vdc','pulse','vac'].includes(p.type)&&layout.placements?.[p.ref]);
      if(!(problems.length===1&&problems[0].kind==='ground'&&sources.length))return;
      const src=sources.find(p=>p.type==='battery')??sources.find(p=>p.type==='vdc')??sources[0], minus=src.pins.N;
      for(const p of graph.components)for(const k of Object.keys(p.pins))if(p.pins[k]===minus)p.pins[k]='0';
      graph.components.push({ref:'GND',type:'ground',value:'0 V',pins:{REF:'0'}});
      const [sx,sy,angle=0,flip=false]=layout.placements[src.ref], pin=symbols[src.type]?.pins?.N?.at??[0,200];
      const m=[[1,0,0,1],[0,1,-1,0],[-1,0,0,-1],[0,-1,1,0]][(((angle%360)+360)%360)/90|0].map((v,k)=>flip&&k>=2?-v:v);
      const px=sx+m[0]*pin[0]+m[2]*pin[1], py=sy+m[1]*pin[0]+m[3]*pin[1];
      const tries=[[0,100],[0,150],[0,200],[-100,100],[100,100],[-150,150],[150,150],[0,300]];
      fail='Studio couldn’t add a ground symbol at '+src.ref+'’s − side. Add Ground from Sources and wire it to the − side';
      editState('drawing',{op});
      try{
        for(const [dx,dy] of tries){
          const attempt=structuredClone(layout);attempt.placements.GND=[Math.max(50,px+dx),Math.max(50,py+dy),0];
          attempt.sheet=[Math.min(4800,Math.max(attempt.sheet[0],px+dx+300)),Math.min(4800,Math.max(attempt.sheet[1],py+dy+300))];
          try{done=await apply(row,{graph:structuredClone(graph),layout:attempt,relayout:false,rerun:'if-ran',fail,draft:true});}
          catch(err){if(err?.name==='AbortError')throw err;continue;}
          if(done||admitted!==row)break;
        }
        if(!done&&admitted===row)throw new Error(fail);
        editState('done',{op,grounded:src.ref,draft:!!admitted?.draft});
        if(!admitted?.draft){
          reason.textContent='Ready to simulate. '+src.ref+'’s − side is 0 V';
          if(admitted?.status)admitted.status.textContent='The circuit had no ground, so Studio took '+src.ref+'’s − side as 0 V, the way a meter’s black lead would, and added a ground symbol there. '+(admitted.status.textContent||'');
        }
      }catch(err){if(admitted===row)editState('failed',{op,message:String(err?.message||fail).replace(/\.?$/,'.')});}
      finally{drain();}
      return;
    }
    if(!part&&!['add','place','add-at','cut','label','move-group','unroute'].includes(op))return;
    if(op==='move'){
      // Arrow buttons move one grid step; a drag moves any whole number of steps.
      const step=v=>request.steps?Math.max(-40,Math.min(40,Math.round(Number(v)||0))):Math.sign(v||0);
      const dx=step(request.dx)*50, dy=step(request.dy)*50;
      if(!place||(!dx&&!dy))return;
      place[0]+=dx;place[1]+=dy;
      const label=layout.label_at?.[ref];if(label){label[0]+=dx;label[1]+=dy;}
      if(request.steps){request.nudge=[ref];request.shift=[dx,dy];}
      fail='There’s no room to move '+ref+' that way without touching another part or wire';
      if(label)await bestLabel(graph,layout,ref);
    }else if(op==='rotate'||op==='mirror'||op==='reverse'){
      if(!place||op==='mirror'&&part.type==='ground')return;
      // Reverse turns a polarised part around in its place, like pulling an LED out and putting
      // it back the other way: its two pins swap nodes and the symbol turns 180° so the wires stay put.
      const polar={led:['A','K'],diode:['A','K'],schottky:['A','K'],zener:['A','K'],ecap:['one','two'],battery:['P','N'],vdc:['P','N'],buzzer:['P','N'],motor:['P','N']}[part.type];
      if(op==='reverse'){
        if(!polar||!polar.every(k=>Object.hasOwn(part.pins,k)))return;
        [part.pins[polar[0]],part.pins[polar[1]]]=[part.pins[polar[1]],part.pins[polar[0]]];
        place[2]=turn(place[2]+180);
      }else if(op==='rotate')place[2]=turn(place[2]+90);
      else{
        // Flip mirrors left to right on the screen, whichever way the part is turned.
        place[3]=!place[3];if(place[2]%180===0)place[2]=turn(place[2]+180);
        if(!place[3])place.length=3;
      }
      relayout=false;
      fail=op==='rotate'?ref+' doesn’t fit turned that way; try moving it first':op==='mirror'?ref+' doesn’t fit flipped; try moving it first':ref+' doesn’t fit turned around; try moving it first';
      // Try the label where it was, then each side of the part; if the part itself no longer fits
      // where it is, try it a grid step or two away before giving up.
      const at0=[place[0],place[1]];
      const labelTries=p=>[layout.label_at?.[ref]].concat([[150,-20],[-250,-20],[-50,-170],[-50,170]].map(([x,y])=>[p[0]+x,p[1]+y])).filter(Boolean);
      const nudges=[[0,0],[50,0],[-50,0],[0,50],[0,-50],[100,0],[-100,0],[0,100],[0,-100],[50,50],[-50,50],[50,-50],[-50,-50]];
      editState('drawing',{op,ref});
      try{
        outer:for(const [dx,dy] of nudges){
          const spot=[at0[0]+dx,at0[1]+dy];
          if(spot[0]<50||spot[1]<50)continue;
          for(const at of dx||dy?labelTries(spot).slice(1):labelTries(spot)){
            const attempt=structuredClone(layout);
            attempt.placements[ref]=[spot[0],spot[1],...place.slice(2)];
            if(attempt.label_at?.[ref])attempt.label_at[ref]=[...at];
            try{done=await apply(row,{graph:structuredClone(graph),layout:attempt,relayout:false,rerun:'if-ran',fail,draft:true});}
            catch(err){if(err?.name==='AbortError')throw err;continue;}
            if(done||admitted!==row)break outer;
          }
        }
        if(admitted===row)throw new Error(fail);
        editState('done',{op,ref,draft:!!admitted?.draft,pins:op==='reverse'?{...part.pins}:undefined});
      }catch(err){if(admitted===row)editState('failed',{op,ref,message:String(err?.message||fail).replace(/\.?$/,'.')});}
      finally{drain();}
      return;
    }else if(op==='delete'){
      // Anything left with a loose pin stays on the drawing as part of a draft.
      graph.components=graph.components.filter(p=>p.ref!==ref);
      delete layout.placements?.[ref];delete layout.label_at?.[ref];
      fail='Studio couldn’t draw the circuit without '+ref;
    }else if(op==='connect'){
      const {pin,net}=request;
      if(!Object.hasOwn(part.pins,pin)||typeof net!=='string'||!/^(?:0|[A-Z][A-Z0-9_]{0,15})$/.test(net)||part.pins[pin]===net)return;
      const old=part.pins[pin];part.pins[pin]=net;
      if(new Set(Object.values(part.pins)).size<Object.keys(part.pins).length)return editState('failed',{op,ref,message:'That would join two pins of '+ref+' to the same node.'});
      const count=n=>graph.components.reduce((k,p)=>k+Object.values(p.pins).filter(x=>x===n).length,0);
      fail='Studio couldn’t draw '+ref+' with that connection';
    }else if(op==='join'){
      // A wire drawn from one pin to another joins their two nodes into one.
      // The wire can end on another pin or anywhere on an existing wire (toNet).
      const other=graph.components.find(p=>p.ref===request.toRef), {pin,toPin}=request;
      const onWire=typeof request.toNet==='string'&&graph.components.some(p=>Object.values(p.pins).includes(request.toNet));
      if(!Object.hasOwn(part.pins,pin)||!onWire&&(!other||!Object.hasOwn(other.pins,toPin)))return;
      const a=part.pins[pin], b=onWire?request.toNet:other.pins[toPin];
      // Already on 0 V and wired to another ground symbol: the part is redrawn to that one.
      const manyGrounds=graph.components.filter(p=>p.type==='ground').length>1;
      if(a===b&&a==='0'&&manyGrounds&&!onWire&&(other?.type==='ground')!==(part.type==='ground')){
        const g=other.type==='ground'?other:part, w=g===other?part:other;
        if(layout.ground_of?.[w.ref]===g.ref)return editState('failed',{op,ref,message:w.ref+' is already wired to '+g.ref+'.'});
        layout.ground_of={...(layout.ground_of??{}),[w.ref]:g.ref};clearBends();
        fail='Studio couldn’t draw '+w.ref+' wired to '+g.ref;
      }else if(a===b)return editState('failed',{op,ref,message:onWire?ref+' '+pin+' is already on that wire.':ref+' '+pin+' and '+other.ref+' '+toPin+' are already connected.'});
      else{
      // The joined node keeps the name of the pin the wire was drawn to, or 0 if either side is ground.
      // A loose pin's own name (NC_…) gives way to a real one; two loose pins get a fresh node name.
      let keep=a==='0'||b==='0'?'0':looseNet.test(b)&&!looseNet.test(a)?a:b, drop=keep===a?b:a;
      if(looseNet.test(keep)){const used=new Set(graph.components.flatMap(p=>Object.values(p.pins)));let k=1;while(used.has('N'+k))k++;
        const fresh='N'+k;for(const p of graph.components)for(const q of Object.keys(p.pins))if(p.pins[q]===keep)p.pins[q]=fresh;keep=fresh;}
      for(const p of graph.components)for(const k of Object.keys(p.pins))if(p.pins[k]===drop)p.pins[k]=keep;
      const short=p=>p.type!=='ground'&&new Set(Object.values(p.pins)).size<Object.keys(p.pins).length;
      // A resistor or capacitor can be shorted out, as on a real board; the note says so. Other parts can't.
      const shorted=graph.components.find(p=>short(p)&&!['resistor','capacitor','ecap'].includes(p.type));
      if(shorted)return editState('failed',{op,ref,message:'That wire would join two pins of '+shorted.ref+' together and short it out.'});
      const before=new Map((admitted?.project?.design_inputs?.components??[]).map(p=>[p.ref,p]));
      request.shorted=graph.components.filter(p=>short(p)&&!(before.has(p.ref)&&short(before.get(p.ref)))).map(p=>p.ref);
      // Wired straight to a ground symbol: the part is drawn to that one.
      const gRef=other?.type==='ground'?other.ref:part.type==='ground'?ref:null, wired=gRef===ref?other:part;
      if(gRef&&wired&&wired.type!=='ground'&&graph.components.filter(p=>p.type==='ground').length>1)layout.ground_of={...(layout.ground_of??{}),[wired.ref]:gRef};
      // The corners drawn for this wire stay with its node.
      const mine=bendFrom&&bends.length&&(bendFrom.kind==='pin'&&(bendFrom.ref===ref&&bendFrom.pin===pin||bendFrom.ref===request.toRef&&bendFrom.pin===toPin)||bendFrom.kind==='net'&&(bendFrom.id===request.toNet||bendFrom.id===a||bendFrom.id===b));
      if(mine){
        const pts=bends.map(q=>q.map(v=>Math.min(4750,Math.max(50,Math.round(v/50)*50))));
        layout.wire_hints={...(layout.wire_hints??{}),[keep]:pts};
        layout.sheet=[Math.min(4800,Math.max(layout.sheet[0],...pts.map(q=>q[0]+100))),Math.min(4800,Math.max(layout.sheet[1],...pts.map(q=>q[1]+100)))];
      }
      clearBends();
      relayout=true;
      fail='Studio couldn’t draw the circuit with that wire';
      }
    }else if(op==='place'){
      // New parts from the editor's tray, each pin already wired to a node. Nodes the
      // tray made up (N1, N2…) must reach at least two pins, or the drawing would refuse them.
      const list=Array.isArray(request.parts)?request.parts.slice(0,6):[];
      const net=/^(?:0|[A-Z][A-Z0-9_]{0,15})$/, stems={resistor:'R',capacitor:'C',ecap:'C',inductor:'L',pot:'RV',ldr:'R',ntc:'RT',diode:'D',schottky:'D',led:'D',zener:'D',
        npn:'Q',pnp:'Q',nmos:'Q',pmos:'Q',njfet:'Q',pjfet:'Q',vdc:'V',vac:'V',pulse:'V',battery:'BT',isrc:'I',switch:'S',pbno:'SW',pbnc:'SW',spdt:'S',dpdt:'S',relay:'K',
        lamp:'LP',buzzer:'BZ',motor:'M',xfmr:'T',bridge:'BR',opamp:'U',lm358:'U',tl072:'U',ne555:'U',vreg:'U',lm317:'U',and:'U',or:'U',nand:'U',nor:'U',xor:'U',not:'U',schmitt:'U'};
      if(!list.length||list.some(p=>!stems[p?.type]||!p.pins||typeof p.value!=='string'||!p.value.trim()||!Object.values(p.pins).every(n=>typeof n==='string'&&net.test(n))))
        return editState('failed',{op,message:'Every pin of the new part needs a wire before it can go in.'});
      const taken=new Set(graph.components.map(p=>p.ref.toUpperCase()));
      const xs=Object.values(layout.placements??{}).map(p=>p[0]),ys=Object.values(layout.placements??{}).map(p=>p[1]);
      let x=Math.ceil((Math.max(0,...xs)+400)/50)*50;const y=Math.round((Math.min(...ys,300))/50)*50;
      const refs=[];
      for(const p of list){
        // A part that was disconnected comes back under its own name when that is free.
        let ref=typeof p.ref==='string'&&/^[A-Z][A-Z0-9_]{0,15}$/i.test(p.ref)&&!taken.has(p.ref.toUpperCase())?p.ref:null;
        if(!ref){let k=1;while(taken.has((stems[p.type]+k).toUpperCase()))k++;ref=stems[p.type]+k;}
        taken.add(ref.toUpperCase());refs.push(ref);
        graph.components.push({ref,type:p.type,value:p.value.trim(),pins:{...p.pins}});
        if(layout.placements){layout.placements[ref]=[x,y,0];layout.label_at[ref]=[x+140,y-20];layout.sheet=[Math.max(layout.sheet[0],x+600),layout.sheet[1]];x+=300;}
      }
      const count=n=>graph.components.reduce((k,p)=>k+Object.values(p.pins).filter(v=>v===n).length,0);
      const alone=[...new Set(list.flatMap(p=>Object.values(p.pins)))].filter(n=>n!=='0'&&count(n)<2);
      if(alone.length)return editState('failed',{op,message:'Node '+alone.join(' and ')+' would reach only one pin. Wire it to something else first.'});
      relayout=true;
      fail='Studio couldn’t draw the circuit with '+refs.join(' and ')+' added. Check the values and the wiring';
      request.placed=refs;
    }else if(op==='duplicate'||op==='add'){
      let fresh;
      if(op==='duplicate'){
        if(part.type==='ground')return;
        fresh=structuredClone(part);
      }else{
        const kinds={resistor:['one','two'],capacitor:['one','two'],inductor:['one','two'],ecap:['one','two'],lamp:['one','two'],switch:['one','two'],
          diode:['A','K'],led:['A','K'],schottky:['A','K'],battery:['P','N'],vdc:['P','N']};
        const pins=kinds[request.type],nets=request.nets;
        if(!pins||!Array.isArray(nets)||nets.length!==2||nets[0]===nets[1]||!nets.every(n=>typeof n==='string'&&/^(?:0|[A-Z][A-Z0-9_]{0,15})$/.test(n)))
          return editState('failed',{op,message:'Pick two different nodes for the new part.'});
        fresh={ref:'',type:request.type,value:String(request.value??'').trim(),pins:{[pins[0]]:nets[0],[pins[1]]:nets[1]}};
        const fixed={diode:'Silicon diode',schottky:'Schottky'}[request.type];
        if(fixed)fresh.value=fixed;
        if(request.type==='led'&&!globalThis.ohmspireLedRating?.(fresh.value))fresh.value='LED';
        if(!fresh.value)return editState('failed',{op,message:'Give the new part a value, for example 1 kΩ.'});
      }
      // Next free name with the part's own letter.
      const stem=(op==='duplicate'?part.ref.match(/^[A-Za-z]+/)?.[0]:{resistor:'R',capacitor:'C',inductor:'L',ecap:'C',lamp:'LP',switch:'S',diode:'D',led:'D',schottky:'D',battery:'BT',vdc:'V'}[fresh.type])??'X';
      const taken=new Set(graph.components.map(p=>p.ref.toUpperCase()));
      let k=1;while(taken.has((stem+k).toUpperCase()))k++;
      fresh.ref=stem+k;delete fresh.modelPart;
      graph.components.push(fresh);
      // Put it to the right of the drawing; if that doesn't pass, lay it all out again.
      const xs=Object.values(layout.placements??{}).map(p=>p[0]),ys=Object.values(layout.placements??{}).map(p=>p[1]);
      const x=Math.ceil((Math.max(0,...xs)+400)/50)*50,y=Math.round((Math.min(...ys,300))/50)*50;
      if(layout.placements){layout.placements[fresh.ref]=[x,y,0];layout.label_at[fresh.ref]=[x+140,y-20];layout.sheet=[Math.max(layout.sheet[0],x+600),layout.sheet[1]];}
      relayout=true;
      fail='Studio couldn’t draw the circuit with '+fresh.ref+' added';
    }else if(op==='loose'){
      // Disconnect one pin: it keeps its place on the drawing with a loose end.
      const {pin}=request;
      if(!Object.hasOwn(part.pins,pin)||part.type==='ground'||looseNet.test(part.pins[pin]))return;
      part.pins[pin]=freshLoose(graph);
      fail='Studio couldn’t disconnect that pin';
    }else if(op==='add-at'){
      // A part from the palette, put where the user tapped. Its pins start loose.
      const type=String(request.type??''), value=String(request.value??'').trim();
      const pins=Object.keys(symbols[type]?.pins??{});
      if(!pins.length)return editState('failed',{op,message:'Studio can’t draw that kind of part yet.'});
      if(type!=='ground'&&!value)return editState('failed',{op,message:'Give the new part a value first.'});
      const x=Math.round(Number(request.x)/50)*50, y=Math.round(Number(request.y)/50)*50;
      if(!Number.isFinite(x)||!Number.isFinite(y))return;
      const stems={resistor:'R',capacitor:'C',ecap:'C',inductor:'L',pot:'RV',ldr:'R',ntc:'RT',diode:'D',schottky:'D',led:'D',zener:'D',
        npn:'Q',pnp:'Q',nmos:'Q',pmos:'Q',njfet:'Q',pjfet:'Q',vdc:'V',vac:'V',pulse:'V',battery:'BT',isrc:'I',switch:'S',pbno:'SW',pbnc:'SW',spdt:'S',dpdt:'S',relay:'K',
        lamp:'LP',buzzer:'BZ',motor:'M',xfmr:'T',bridge:'BR',opamp:'U',lm358:'U',tl072:'U',ne555:'U',vreg:'U',lm317:'U',and:'U',or:'U',nand:'U',nor:'U',xor:'U',not:'U',schmitt:'U'};
      if(type!=='ground'&&!stems[type])return editState('failed',{op,message:'Studio can’t draw that kind of part yet.'});
      if(graph.components.length>=24)return editState('failed',{op,message:'A drawing can hold up to 24 parts.'});
      const taken=new Set(graph.components.map(p=>p.ref.toUpperCase()));
      let newRef='GND';
      if(type==='ground'){let k=2;while(taken.has(newRef))newRef='GND'+k++;}
      else{let k=1;while(taken.has((stems[type]+k).toUpperCase()))k++;newRef=stems[type]+k;}
      // A new ground symbol takes no part's wire until a part is wired to it: every part keeps the ground it uses now.
      if(type==='ground'&&graph.components.some(p=>p.type==='ground')){
        const now=groundFor(graph,layout), only=graph.components.find(p=>p.type==='ground')?.ref;
        const keep={...(layout.ground_of??{})};
        for(const p of graph.components)if(p.type!=='ground'&&Object.values(p.pins).includes('0')&&!keep[p.ref])keep[p.ref]=now.get(p.ref)??only;
        if(Object.keys(keep).length)layout.ground_of=keep;
      }
      const fresh={ref:newRef,type,value:type==='ground'?'0 V':value,pins:{}};
      for(const p of pins){fresh.pins[p]=type==='ground'?'0':freshLoose(graph,Object.values(fresh.pins));}
      graph.components.push(fresh);
      // A finger rarely lands on a free grid spot, so try the tapped spot first, then the nearest
      // spots around it. Spots that would land on another part are skipped here, before any
      // redraw, and only a few are tried, so placing a part never keeps the editor waiting.
      const footprint=(t,[px,py,angle=0,flip=false])=>{
        const sy=symbols[t];if(!sy?.body)return null;
        const m=[[1,0,0,1],[0,1,-1,0],[-1,0,0,-1],[0,-1,1,0]][((angle%360)+360)%360/90|0].map((n,k)=>flip&&k>=2?-n:n);
        const [b0,b1,b2,b3]=sy.body, pts=[[b0,b1],[b2,b1],[b0,b3],[b2,b3]];
        for(const pin of Object.values(sy.pins))pts.push(pin.at,[pin.at[0]+pin.normal[0],pin.at[1]+pin.normal[1]]);
        const xy=pts.map(([u,v])=>[px+m[0]*u+m[2]*v,py+m[1]*u+m[3]*v]);
        return [Math.min(...xy.map(q=>q[0])),Math.min(...xy.map(q=>q[1])),Math.max(...xy.map(q=>q[0])),Math.max(...xy.map(q=>q[1]))];
      };
      const others=graph.components.filter(p=>p!==fresh&&layout.placements?.[p.ref]).map(p=>footprint(p.type,layout.placements[p.ref])).filter(Boolean);
      const free=(px,py)=>{const f=footprint(type,[px,py,0]);return !f||f[0]>=50&&f[1]>=50&&!others.some(o=>f[0]<o[2]+50&&o[0]<f[2]+50&&f[1]<o[3]+50&&o[1]<f[3]+50);};
      const spots=[];
      for(let r=0;r<=900;r+=50)for(let dx=-r;dx<=r;dx+=50)for(const dy of r===0?[0]:Math.abs(dx)===r?Array.from({length:2*r/50+1},(_,i)=>-r+i*50):[-r,r]){
        const px=x+dx, py=y+dy;
        if(px>=50&&py>=50)spots.push([px,py,Math.hypot(dx,dy)]);
      }
      spots.sort((a,b)=>a[2]-b[2]);
      const tries=spots.filter(([px,py])=>free(px,py)).slice(0,5);
      if(!tries.length)tries.push([Math.max(100,x),Math.max(100,y)]);
      fail='Studio couldn’t find room for '+newRef+' near there. Try an open part of the drawing';
      editState('drawing',{op});
      const started=Date.now();
      try{
        for(const [px,py] of tries){
          if(Date.now()-started>12000)break;
          const attempt=structuredClone(layout);
          attempt.placements[newRef]=[px,py,0];
          if(type!=='ground')attempt.label_at[newRef]=[px+150,py-20];
          attempt.sheet=[Math.min(4800,Math.max(attempt.sheet[0],px+500)),Math.min(4800,Math.max(attempt.sheet[1],py+400))];
          if(type!=='ground')await bestLabel(graph,attempt,newRef);
          try{done=await apply(row,{graph:structuredClone(graph),layout:attempt,relayout:false,rerun:'if-ran',fail,draft:true});}
          catch(err){if(err?.name==='AbortError')throw err;continue;}
          if(done||admitted!==row)break;
        }
        if(admitted===row)throw new Error(fail);
        editState('done',{op,placed:[newRef],draft:!!admitted?.draft});
      }catch(err){if(admitted===row)editState('failed',{op,message:err?.name==='AbortError'?'That change took too long, so the circuit stays as it was.':String(err?.message||fail).replace(/\.?$/,'.')});}
      finally{drain();}
      return;
    }else if(op==='move-group'){
      const refs=Array.isArray(request.refs)?request.refs.filter(r=>layout.placements?.[r]):[];
      const step=v=>Math.max(-40,Math.min(40,Math.round(Number(v)||0)))*50, dx=step(request.dx), dy=step(request.dy);
      if(!refs.length||(!dx&&!dy))return;
      for(const r of refs){const p=layout.placements[r];p[0]+=dx;p[1]+=dy;const l=layout.label_at?.[r];if(l){l[0]+=dx;l[1]+=dy;}}
      const xs=refs.map(r=>layout.placements[r][0]),ys=refs.map(r=>layout.placements[r][1]);
      if(Math.min(...xs)<50||Math.min(...ys)<50)return editState('failed',{op,message:'That would move the branch off the edge of the sheet.'});
      layout.sheet=[Math.min(4800,Math.max(layout.sheet[0],Math.max(...xs)+500)),Math.min(4800,Math.max(layout.sheet[1],Math.max(...ys)+400))];
      request.moved=refs;request.nudge=refs;request.shift=[dx,dy];
      fail='There’s no room to move that branch there without touching another part or wire';
    }else if(op==='cut'){
      // Split a node in two: the pins on the far side of the cut get a node of their own.
      const net=request.net, on=[];
      for(const p of graph.components)for(const [q,n] of Object.entries(p.pins))if(n===net)on.push(p.ref+'.'+q);
      let away=Array.isArray(request.away)?request.away.map(x=>Array.isArray(x)?x[0]+'.'+x[1]:'').filter(k=>on.includes(k)):[];
      if(!away.length||away.length>=on.length)return editState('failed',{op,message:'Nothing to cut there.'});
      // Ground keeps node 0, so the side without the ground symbol is the one that moves.
      const groundSide=k=>graph.components.find(p=>p.ref===k.split('.')[0])?.type==='ground';
      if(away.some(groundSide))away=on.filter(k=>!away.includes(k));
      let fresh;
      if(away.length===1)fresh=freshLoose(graph);
      else{const used=new Set(graph.components.flatMap(p=>Object.values(p.pins)));let k=1;while(used.has('N'+k))k++;fresh='N'+k;}
      for(const k of away){const [r,q]=k.split('.');graph.components.find(p=>p.ref===r).pins[q]=fresh;}
      request.cut={net,away:away.map(k=>k.split('.'))};
      fail='Studio couldn’t draw the circuit with that wire cut';
    }else if(op==='unroute'){
      const net=String(request.net??'');
      if(!layout.wire_hints?.[net])return;
      delete layout.wire_hints[net];if(!Object.keys(layout.wire_hints).length)delete layout.wire_hints;
      fail='Studio couldn’t redraw that wire';
      editState('drawing',{op});
      try{done=await apply(row,{graph,layout,relayout:false,rerun:'if-ran',fail,draft:true});if(admitted===row&&!done)throw new Error(fail);editState('done',{op,net,draft:!!admitted?.draft});}
      catch(err){if(admitted===row)editState('failed',{op,message:String(err?.message||fail).replace(/\.?$/,'.')});}
      finally{drain();}
      return;
    }else if(op==='label'){
      // Name a node. Giving it a name another node already has joins the two, as in a SPICE editor.
      const net=request.net, name=String(request.name??'').trim().toUpperCase().replace(/[\s-]+/g,'_');
      const nets=new Set(graph.components.flatMap(p=>Object.values(p.pins)));
      if(typeof net!=='string'||!nets.has(net))return;
      if(net==='0'||name==='0'||name==='GND')return editState('failed',{op,message:'Ground is always node 0, so it keeps that name. To join a node to ground, draw a wire to the ground symbol.'});
      if(!/^[A-Z][A-Z0-9_]{0,15}$/.test(name)||looseNet.test(name)||name==='SCHEMATIC_RETURN')
        return editState('failed',{op,message:'A label starts with a letter and uses only letters, numbers and _, up to 16 characters, for example VOUT.'});
      if(name!==net){
        for(const p of graph.components){
          const own=Object.values(p.pins);
          if(own.includes(net)&&own.includes(name))return editState('failed',{op,message:'That would join two pins of '+p.ref+' to the same node.'});
        }
        for(const p of graph.components)for(const q of Object.keys(p.pins))if(p.pins[q]===net)p.pins[q]=name;
      }
      if(layout.net_labels){delete layout.net_labels[net];delete layout.net_labels[name];}
      request.merged=name!==net&&nets.has(name);request.named=name;labels=[name];
      fail='Studio couldn’t draw the circuit with that label';
    }else if(op==='value'){
      const value=String(request.value??'').trim();
      if(!value||value===part.value)return;
      part.value=value;relayout=true;
      fail=ref+' can’t be '+value+'. Use the same form as now, for example '+row.project.design_inputs.components.find(p=>p.ref===ref).value;
    }else return;
    editState('drawing',{op,ref});
    try{
      const args={graph,layout,relayout,rerun:'if-ran',fail,record,draft:true,labels};
      // A part dropped by hand settles in the nearest free spot if the exact one is taken.
      const nudges=request.nudge?[[0,0],[0,50],[0,-50],[50,0],[-50,0],[50,50],[-50,50],[50,-50],[-50,-50],[0,100],[0,-100],[100,0],[-100,0]]:[[0,0]];
      const started=Date.now();
      for(const [nx,ny] of nudges){
        // Stop looking after a while, so a drop or drag never leaves the editor waiting.
        if(nx||ny)if(Date.now()-started>12000)break;
        const attempt=structuredClone(layout);
        for(const r of request.nudge??[]){const p=attempt.placements[r];if(!p)continue;p[0]+=nx;p[1]+=ny;const l=attempt.label_at?.[r];if(l){l[0]+=nx;l[1]+=ny;}}
        if((request.nudge??[]).some(r=>attempt.placements[r]&&(attempt.placements[r][0]<50||attempt.placements[r][1]<50)))continue;
        // Never settle back where it started: that would undo the drag without saying so.
        if(request.shift&&request.shift[0]+nx===0&&request.shift[1]+ny===0)continue;
        const run={...args,layout:attempt};
        try{done=await apply(row,run);args.unlabelled=run.unlabelled;}
        catch(err){if(err?.name==='AbortError'||nx===nudges.at(-1)[0]&&ny===nudges.at(-1)[1])throw err;continue;}
        if(done||admitted!==row)break;
      }
      if(!done&&admitted===row)throw new Error(fail);
      if(done)editState('done',{op,ref,placed:request.placed,draft:!!admitted?.draft,cut:request.cut,named:request.named,merged:request.merged,unlabelled:args.unlabelled??[],shorted:request.shorted??[]});
    }catch(err){
      if(admitted===row)editState('failed',{op,ref,message:err?.name==='AbortError'?'That change took too long, so the circuit stays as it was.':String(err?.message||fail).replace(/\.?$/,'.')});
    }finally{drain();}
  }
  app.addEventListener('studio:retune-request',({detail})=>{if(detail&&typeof detail.ref==='string'&&typeof detail.value==='string')void retune(detail.ref,detail.value);});
  app.addEventListener('studio:edit-request',({detail})=>{
    if(!detail||!['move','move-group','rotate','mirror','delete','value','connect','join','loose','place','duplicate','add','add-at','cut','label','undo','redo','finish','reverse','unroute'].includes(detail.op))return;
    if(!['undo','redo','add','place','add-at','cut','label','move-group','finish','unroute'].includes(detail.op)&&typeof detail.ref!=='string')return;
    void edit(detail);
  });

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
    if(type.startsWith('waveform')&&(selectedRun?.row!==row||selectedRun.phase!=='completed'||!selectedRun.waveforms))return;
    if(type==='asc'&&!row.canSimulate)return;
    menu.open=false;
    try{
      const verified=await gate.verify({svg:row.svg,project:row.project});
      if(!current())return;
      if(verified.revision!==row.revision)throw new Error('Outdated revision');
      const filename=row.example+'.'+type;
      if(type==='waveform'||type==='waveform-csv'){
        if(run!==selectedRun||selectedRun.provenance.circuit_revision!==verified.revision)return;
        const {points,unit,probe,probes}=selectedRun.waveforms;
        const chosen=probes?chosenTraces():[];
        if(probe&&probes&&!chosen.length)return;
        // Speed is solved in rad/s; files carry rpm, the unit the page shows.
        const scale=t=>(t.sign??1)*(t.kind==='speed'?60/(2*Math.PI):1);
        const unitOf=t=>t.kind==='speed'?'rpm':t.unit;
        if(type==='waveform-csv'){
          if(!probe||!probes)return;
          const cell=v=>{const text=String(v);return /[",\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;};
          const lines=[['time (s)',...chosen.map(t=>traceName(t)+' ('+unitOf(t)+')')].map(cell).join(',')];
          const cols=chosen.map(t=>({values:probe.columns[t.name],k:scale(t)}));
          for(let i=0;i<probe.time.length;i++)lines.push([probe.time[i],...cols.map(c=>c.values[i]*c.k)].join(','));
          download(new Blob([lines.join('\n')+'\n'],{type:'text/csv'}),row.example+'-waveforms.csv');
        }else{
          const result={format:'ohmspire-waveforms-v1',provenance:selectedRun.provenance,assumptions:row.analysisNote,
            time_unit:'s',primary_unit:unit,points,
            traces:probe&&probes?{time:probe.time,columns:chosen.map(t=>({name:t.name,title:traceName(t),label:t.label,unit:unitOf(t),ref:t.ref,net:t.net,values:probe.columns[t.name].map(x=>x*scale(t))}))}:null};
          download(new Blob([JSON.stringify(result)+'\n'],{type:'application/json'}),row.example+'-waveform.json');
        }
      }else if(type==='asc'){
        const profile=globalThis.resolveStudioSimulation(verified.project.design_inputs);
        if(!profile||!globalThis.ohmspireAscExport)throw new Error('No netlist');
        const netNames={};
        for(const t of profile.probes?.list??[]){const m=t.kind==='node'&&/^v\((\S+)\)$/.exec(t.expr);if(m)netNames[m[1]]=t.net;}
        const out=globalThis.ohmspireAscExport({deck:profile.makeDeck(),graph:verified.project.design_inputs,svgText:verified.svg,title:name.textContent||row.example,netNames});
        // LTspice reads its own files as plain text; Windows line endings match what it writes.
        download(new Blob([out.text.replace(/\n/g,'\r\n')],{type:'text/plain'}),row.example+'.asc');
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
        const [,,w,h]=verified.root.getAttribute('viewBox').split(' ').map(Number);
        const sized=(vb,pw,ph)=>verified.svg.replace(/<svg\b[^>]*>/,tag=>tag.replace(/\s(?:width|height)="[^"]*"/g,'').replace(/\sviewBox="[^"]*"/,' viewBox="'+vb.join(' ')+'" width="'+pw+'" height="'+ph+'"'));
        const draw=async(text,cw,ch,at,bg)=>{
          const url=URL.createObjectURL(new Blob([text],{type:'image/svg+xml'}));
          try{
            const image=new Image();image.src=url;await image.decode();
            const canvas=document.createElement('canvas');canvas.width=cw;canvas.height=ch;
            const ctx=canvas.getContext('2d');
            if(bg){ctx.fillStyle=bg;ctx.fillRect(0,0,cw,ch);}
            ctx.drawImage(image,at[0],at[1],at[2],at[3]);
            return {canvas,ctx};
          }finally{URL.revokeObjectURL(url);}
        };
        // First pass: the whole sheet at about 1000 px, transparent, to find the ink.
        const k=1000/Math.max(w,h),sw=Math.round(w*k),sh=Math.round(h*k);
        const probe=await draw(sized([0,0,w,h],sw,sh),sw,sh,[0,0,sw,sh]);
        if(!current())return;
        const found=globalThis.ohmspireInkBox(probe.ctx.getImageData(0,0,sw,sh).data,sw,sh);
        const ink=found&&{x0:found.x0/k,y0:found.y0/k,x1:found.x1/k,y1:found.y1/k};
        const frame=globalThis.ohmspirePngFrame(w,h,ink);
        const final=await draw(sized(frame.viewBox,frame.dw,frame.dh),frame.width,frame.height,[frame.dx,frame.dy,frame.dw,frame.dh],'#f6f9ff');
        if(!current())return;
        const blob=await new Promise(resolve=>final.canvas.toBlob(resolve,'image/png'));
        if(!current())return;
        if(!blob)throw new Error('PNG failed');
        download(blob,filename);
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
  // A blank drawing: nothing on it yet, opened straight into the editor.
  async function blank({status}={}){
    clear();
    const graph={schema:1,title:'My circuit',mode:'schematic-only',components:[]};
    const layout={sheet:[1800,950],placements:{},label_at:{}};
    const row={example:null,status:status??null,project:{design_inputs:graph,layout}};
    admitted=row;app.dataset.integrity='draft';
    try{await drawDraft(row,{graph,layout,record:false,fail:'Studio couldn’t open a blank drawing'});}
    catch(err){paintFailure(status??document.createElement('p'),String(err?.message||'Studio couldn’t open a blank drawing'),'draw');}
  }
  return Object.freeze({clear,generate,chatContext,blank});
};
