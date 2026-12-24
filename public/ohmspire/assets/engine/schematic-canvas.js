'use strict';
/* Presentation only: the exact admitted SVG remains untouched. */
const views=globalThis.__schematicViews??=[null,null];
globalThis.mountSchematicCanvas = function(host, diagram, expanded=false) {
  const toolbar=document.createElement('div');
  toolbar.className='schematic-toolbar';
  toolbar.setAttribute('role','group');
  toolbar.setAttribute('aria-label','Schematic navigation');
  const controls=[
    ['zoom-out','−','Zoom out'],['zoom-in','+','Zoom in'],
    ['fit','Fit','Fit entire schematic'],['reset','Reset','Reset zoom']
  ];
  const percent=document.createElement('output');
  percent.className='canvas-percent';
  percent.setAttribute('aria-label','Zoom level');
  const viewport=document.createElement('div');
  viewport.className='schematic-viewport';
  viewport.tabIndex=0;
  viewport.setAttribute('aria-label','Schematic canvas. Use arrow keys to pan, plus or minus to zoom, or zero to fit.');
  const layer=document.createElement('div');
  layer.className='schematic-layer';
  const [sheetX,sheetY,sheetW,sheetH]=diagram.getAttribute('viewBox').split(/\s+/).map(Number);
  layer.style.width=sheetW+'px'; layer.style.height=sheetH+'px';
  layer.append(diagram);
  viewport.append(layer);
  const project=Object.create(null);
  const pointers=new Map();
  let extent=null, fit=null, w=0,h=0, scale=1,x=0,y=0, frame=0, atFit=true;
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
  function paint(){
    if(frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      layer.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')';
      const value=Math.round(100*scale/fit)+'%';
      if(percent.value!==value) percent.value=value;
      // While editing, remember the view so the redraw after each edit keeps the same zoom and spot.
      if(fit&&extent?.editing)views[expanded?1:0]={ratio:scale/fit,cx:(w/2-x)/scale,cy:(h/2-y)/scale,atFit};
    });
  }
  function constrain(){
    const axis=(shift,min,max,span)=>{
      const a=min*scale,b=max*scale;
      // Keep part of the drawing recoverably in view, but allow empty margin.
      const leash=Math.min(60,span/4);
      return clamp(shift,leash-b,span-leash-a);
    };
    // While editing, the whole 4800 × 4800 sheet can be reached, not only the part drawn so far,
    // so a part or a wire corner can go anywhere the grid shows.
    const far=extent.editing?4800:0;
    x=axis(x,extent.left,Math.max(extent.right,far),w); y=axis(y,extent.top,Math.max(extent.bottom,far),h);
  }
  function center(){
    if(!fit)return;
    scale=fit; x=w/2-extent.cx*scale; y=h/2-extent.cy*scale;
    atFit=true; paint();
  }
  function reset(){center();}
  function measure(){
    if(!host.isConnected || !host.clientWidth)return;
    const editingNow=!!host.closest('.editing-big');
    if(!editingNow)views[expanded?1:0]=null;
    if(extent&&extent.editing!==editingNow){extent=null;w=0;atFit=true;}
    if(!extent){
      const b=diagram.getBBox();
      // While the drawing is being edited, or is still empty, the whole sheet is in view,
      // so there is room to tap where a new part goes.
      if(!b.width||!b.height||host.closest('.editing-big')){
        if(!sheetW||!sheetH)return;
        extent={left:0,top:0,right:sheetW,bottom:sheetH,cx:sheetW/2,cy:sheetH/2,editing:editingNow};
      }else{
        const pad=18; // SVG logical units: allow for strokes and junction emphasis.
        const left=b.x-sheetX-pad,top=b.y-sheetY-pad,right=left+b.width+2*pad,bottom=top+b.height+2*pad;
        extent={left,top,right,bottom,cx:(left+right)/2,cy:(top+bottom)/2,editing:editingNow};
      }
    }
    const viewW=viewport.clientWidth;
    // Phones get most of the screen height; full screen gets all of it below the toolbar.
    const phone=!expanded&&matchMedia('(max-width:719px)').matches;
    const maxH=expanded?Math.max(200,Math.min(650,innerHeight*.62)):phone?Math.max(260,Math.min(900,innerHeight*.74)):Math.max(200,Math.min(760,innerHeight*.66));
    const minH=expanded?Math.min(300,maxH):phone?Math.min(240,maxH):Math.min(180,maxH);
    const ideal=(viewW-28)*(extent.bottom-extent.top)/(extent.right-extent.left)+28;
    viewport.style.height=(full?Math.max(200,innerHeight-toolbar.offsetHeight):clamp(ideal,minH,maxH))+'px';
    const viewH=viewport.clientHeight;
    if(!viewW||!viewH||(w===viewW&&h===viewH))return;
    const old=fit, priorCenter=old?[(w/2-x)/scale,(h/2-y)/scale]:null;
    w=viewW;h=viewH;
    fit=Math.min((w-28)/(extent.right-extent.left),(h-28)/(extent.bottom-extent.top));
    const kept=!old&&extent.editing?views[expanded?1:0]:null;
    if(kept&&!kept.atFit){
      scale=clamp(kept.ratio,.25,6)*fit;atFit=false;
      x=w/2-kept.cx*scale;y=h/2-kept.cy*scale;
      constrain();paint();
    }else if(atFit||!old) center();
    else{
      scale=clamp(scale/old,.5,6)*fit;
      x=w/2-priorCenter[0]*scale;y=h/2-priorCenter[1]*scale;
      constrain();paint();
    }
  }
  function zoom(factor,fromX=w/2,fromY=h/2,toX=fromX,toY=fromY){
    if(!fit||!Number.isFinite(factor)||factor<=0)return;
    const newScale=clamp(scale*factor,fit*(extent?.editing?.25:.5),fit*6);
    x=toX-(fromX-x)*newScale/scale;
    y=toY-(fromY-y)*newScale/scale;
    scale=newScale;atFit=false;constrain();paint();
  }
  function pan(dx,dy){
    if(!fit)return;
    x+=dx;y+=dy;atFit=false;constrain();paint();
  }
  // Full screen: the browser's own full screen where it allows it (Android, desktop),
  // otherwise the drawing covers the page (iPhone has no element full screen).
  let full=false;
  const root=document.documentElement;
  function setFull(on){
    if(full===on)return;
    full=on;host.classList.toggle('is-full',on);root.classList.toggle('schem-full',on&&!document.fullscreenElement);
    const button=toolbar.querySelector('[data-canvas=full]');
    if(button){button.textContent=on?'Close':'Full';button.setAttribute('aria-label',on?'Close full screen':'Full screen');}
    w=0;h=0;atFit=true;measure();
  }
  function toggleFull(){
    if(full){
      if(document.fullscreenElement===host)document.exitFullscreen().catch(()=>setFull(false));else setFull(false);
      return;
    }
    if(host.requestFullscreen&&document.fullscreenEnabled)host.requestFullscreen().then(()=>setFull(true),()=>setFull(true));
    else setFull(true);
  }
  const onFullChange=()=>{if(document.fullscreenElement===host)setFull(true);else if(full&&!root.classList.contains('schem-full'))setFull(false);};
  const onKey=event=>{if(event.key==='Escape'&&full&&!document.fullscreenElement)setFull(false);};
  document.addEventListener('fullscreenchange',onFullChange);document.addEventListener('keydown',onKey);
  if(!expanded)controls.push(['full','Full','Full screen']);
  Object.assign(project,{'zoom-in':()=>zoom(1.25),'zoom-out':()=>zoom(.8),fit:center,reset,full:toggleFull});
  for(const [id,label,name] of controls){
    const button=document.createElement('button');
    button.type='button';button.dataset.canvas=id;button.textContent=label;
    button.setAttribute('aria-label',name);
    button.addEventListener('click',project[id]);
    toolbar.append(button);
  }
  toolbar.insertBefore(percent,toolbar.children[2]);
  host.append(toolbar,viewport);
  viewport.addEventListener('wheel',event=>{
    if(event.ctrlKey||event.metaKey)return; // leave browser zoom shortcuts intact
    event.preventDefault();
    const r=viewport.getBoundingClientRect(), unit=event.deltaMode===1?16:event.deltaMode===2?h:1;
    zoom(Math.exp(-clamp(event.deltaY*unit,-320,320)*.0017),event.clientX-r.left,event.clientY-r.top);
  },{passive:false});
  viewport.addEventListener('keydown',event=>{
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    const key={
      ArrowLeft:()=>pan(32,0),ArrowRight:()=>pan(-32,0),ArrowUp:()=>pan(0,32),ArrowDown:()=>pan(0,-32),
      '+':project['zoom-in'],'=':project['zoom-in'],'-':project['zoom-out'],'0':center,Home:reset
    }[event.key];
    if(typeof key==='function'){event.preventDefault();key();}
  });
  function location(event){
    const r=viewport.getBoundingClientRect();return [event.clientX-r.left,event.clientY-r.top];
  }
  const span=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const midpoint=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
  // A press that barely moves is a tap on the drawing (to pick a part), not a pan.
  let tap=null, drag=null;
  viewport.addEventListener('pointerdown',event=>{
    if(!fit||pointers.size>=2||(event.pointerType==='mouse'&&event.button!==0))return;
    // The page may claim a press (to drag a part while editing) instead of panning.
    if(!pointers.size){
      const press=new CustomEvent('schematic:press',{cancelable:true,detail:{x:event.clientX,y:event.clientY}});
      host.dispatchEvent(press);
      if(press.defaultPrevented){drag={id:event.pointerId,x:event.clientX,y:event.clientY};viewport.setPointerCapture(event.pointerId);return;}
    }
    tap=pointers.size?null:{id:event.pointerId,x:event.clientX,y:event.clientY};
    pointers.set(event.pointerId,location(event));viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('panning');
  });
  viewport.addEventListener('pointermove',event=>{
    if(drag?.id===event.pointerId){host.dispatchEvent(new CustomEvent('schematic:drag',{detail:{dx:event.clientX-drag.x,dy:event.clientY-drag.y}}));return;}
    if(!pointers.has(event.pointerId))return;
    const before=pointers.get(event.pointerId), after=location(event);
    if(pointers.size===1)pan(after[0]-before[0],after[1]-before[1]);
    else{
      const other=[...pointers.entries()].find(([id])=>id!==event.pointerId)[1];
      const old=span(before,other), next=span(after,other);
      if(old>5&&next>5)zoom(next/old,...midpoint(before,other),...midpoint(after,other));
    }
    pointers.set(event.pointerId,after);
  });
  const release=event=>{
    if(drag?.id===event.pointerId){
      const dx=event.clientX-drag.x,dy=event.clientY-drag.y,moved=Math.hypot(dx,dy)>=(event.pointerType==='mouse'?6:12);drag=null;
      host.dispatchEvent(new CustomEvent('schematic:drop',{detail:{dx,dy,moved:moved&&event.type==='pointerup'}}));
      if(!moved&&event.type==='pointerup')host.dispatchEvent(new CustomEvent('schematic:tap',{detail:{x:event.clientX,y:event.clientY}}));
      return;
    }
    // A finger drifts a little during a tap, so touch gets a wider allowance than a mouse.
    if(event.type==='pointerup'&&tap?.id===event.pointerId&&Math.hypot(event.clientX-tap.x,event.clientY-tap.y)<(event.pointerType==='mouse'?6:12))
      host.dispatchEvent(new CustomEvent('schematic:tap',{detail:{x:event.clientX,y:event.clientY}}));
    if(tap?.id===event.pointerId||pointers.size>1)tap=null;
    pointers.delete(event.pointerId);if(!pointers.size)viewport.classList.remove('panning');
  };
  for(const type of ['pointerup','pointercancel','lostpointercapture'])viewport.addEventListener(type,release);
  const observer=new ResizeObserver(measure);observer.observe(host);
  window.addEventListener('resize',measure);
  measure();
  return ()=>{
    observer.disconnect();window.removeEventListener('resize',measure);
    document.removeEventListener('fullscreenchange',onFullChange);document.removeEventListener('keydown',onKey);
    if(full){if(document.fullscreenElement===host)document.exitFullscreen().catch(()=>{});root.classList.remove('schem-full');}
    if(frame)cancelAnimationFrame(frame);
  };
};
