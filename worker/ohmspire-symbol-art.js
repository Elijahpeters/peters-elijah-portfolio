// Catalogue artwork reader. Output is generated SVG, never markup copied from a library file.
// Coordinates are in millimetres with the source's Y-up convention.
const MAX = 1048576;
const A = (n,k) => n.find(v=>Array.isArray(v)&&v[0]===k);
const AA = (n,k) => n.filter(v=>Array.isArray(v)&&v[0]===k);
const V = (n,k,d) => A(n,k)?.[1]??d;
const value = x => {
  if ((typeof x!=='number'&&typeof x!=='string')||x===''||!Number.isFinite(Number(x))||Math.abs(Number(x))>1e10) throw Error('Invalid coordinate');
  return Number(x);
};
const pair=([x,y],f=1)=>[value(x)*f,value(y)*f];
const esc=s=>String(s??'').slice(0,160).replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const N=x=>String(Number(value(x).toFixed(5)));
const pxy=p=>N(p[0])+' '+N(-p[1]);
const rad=a=>a*Math.PI/180;
const pointOn=(c,r,a)=>[c[0]+r*Math.cos(rad(a)),c[1]+r*Math.sin(rad(a))];

export function parseSymbolTree(source, max=MAX){
 if(typeof source!=='string'||source.length>max)throw Error('Invalid symbol size');
 const token=/\s+|"(?:[^"\\]|\\[\s\S])*"|[()]|[^\s"()]+/gy;
 let idx=0; const root=[],stack=[root];
 while(idx<source.length){
  token.lastIndex=idx;const m=token.exec(source);
  if(!m)throw Error('Malformed symbol');
  idx=token.lastIndex;const t=m[0];const current=stack.at(-1);
  if(t==='('){if(stack.length>=48)throw Error('Symbol nesting limit');const child=[];current.push(child);stack.push(child);}
  else if(t===')'){if(stack.length===1)throw Error('Malformed symbol');stack.pop();}
  else if(!/^\s/.test(t))current.push(t[0]==='"'?t.slice(1,-1).replace(/\\(["\\nrt])/g,(_,x)=>({n:'\n',r:'\r',t:'\t'}[x]??x)):t);
 }
 if(stack.length!==1||root.length!==1||!Array.isArray(root[0]))throw Error('Malformed symbol');
 return root[0];
}

function arcFromThree(p,m,q){
 const [x,y]=p,[u,v]=m,[s,t]=q;
 const d=2*(x*(v-t)+u*(t-y)+s*(y-v));
 if(Math.abs(d)<1e-10)return {points:[p,m,q]};
 const a=x*x+y*y,b=u*u+v*v,c=s*s+t*t;
 const ctr=[(a*(v-t)+b*(t-y)+c*(y-v))/d,(a*(s-u)+b*(x-s)+c*(u-x))/d];
 const angle=w=>Math.atan2(w[1]-ctr[1],w[0]-ctr[0])*180/Math.PI;
 const start=angle(p), mid=angle(m), end=angle(q),mod=x=>(x%360+360)%360;
 const ccw=mod(end-start),sweep=mod(mid-start)<=ccw+1e-7?ccw:ccw-360;
 return {ctr,r:Math.hypot(x-ctr[0],y-ctr[1]),start,sweep};
}
function plot(){
 const chunks=[], pins=[]; let l=Infinity,b=Infinity,r=-Infinity,t=-Infinity;
 function extent([x,y],w=0){
  value(x); value(y); w=value(w);
  l=Math.min(l,x-w);r=Math.max(r,x+w);b=Math.min(b,y-w);t=Math.max(t,y+w);
 }
 const width=w=>Math.max(.06,value(w??.16)||.16);
 const fill=f=>f==='background'?'#edf4ff':f?'#15336d':'none';
 const stroke=(w,f)=>' stroke-width="'+N(width(w))+'" fill="'+fill(f)+'"';
 function push(x){if(chunks.length>=16000)throw Error('Too many drawing elements');chunks.push(x);}
 function poly(points,w,f=false){if(points.length<2)return;points.forEach(p=>extent(p,width(w)/2));push('<path d="M '+points.map(pxy).join(' L ')+(f?' Z':'')+'"'+stroke(w,f) +'/>');}
 function circle(c,r,w,f=false){if(r<=0)throw Error('Invalid circle');extent(c,r+width(w)/2);push('<circle cx="'+N(c[0])+'" cy="'+N(-c[1])+'" r="'+N(r)+'"'+stroke(w,f) +'/>');}
 function arcCommand({ctr,r,start,sweep},w){
  if(!(r>0)||!sweep)throw Error('Invalid arc');
  const mod=x=>(x%360+360)%360;
  for(const angle of [0,90,180,270])if(mod((angle-start)*Math.sign(sweep))<=Math.abs(sweep))extent(pointOn(ctr,r,angle),width(w)/2);
  const cmd=(s,v)=>' A '+N(r)+' '+N(r)+' 0 '+Number(Math.abs(s)>180)+' '+Number(s<0)+' '+pxy(pointOn(ctr,r,v));
  return Math.abs(sweep)>=359.999?cmd(sweep/2,start+sweep/2)+cmd(sweep/2,start+sweep):cmd(sweep,start+sweep);
 }
 function arc(spec,w,f=false){
  if(spec.points)return poly(spec.points,w,f);
  const {ctr,r,start,sweep}=spec;
  if(!(r>0)||!sweep)return;
  if(Math.abs(sweep)>=359.999)return circle(ctr,r,w,f);
  const a=pointOn(ctr,r,start),b=pointOn(ctr,r,start+sweep);
  extent(a,width(w)/2);extent(b,width(w)/2);
  push('<path d="M '+pxy(a)+arcCommand(spec,w)+(f?' Z':'')+'"'+stroke(w,f)+'/>');
 }
 function outline(points,arcs,w,f=false,closed=false){
  if(points.length<2)return;
  points.forEach(p=>extent(p,width(w)/2));
  let path='M '+pxy(points[0]);
  for(let i=1;i<points.length+Number(closed);i++){
   const end=points[i%points.length],arcSpec=arcs[i-1];
   path+=arcSpec&&!arcSpec.points?arcCommand(arcSpec,w):' L '+pxy(end);
  }
  push('<path d="'+path+(f||closed?' Z':'')+'"'+stroke(w,f)+'/>');
 }
 function bezier(ps,w,f=false){if(ps.length!==4)throw Error('Unsupported Bézier');ps.forEach(p=>extent(p,width(w)/2));push('<path d="M '+pxy(ps[0])+' C '+ps.slice(1).map(pxy).join(' ')+'"'+stroke(w,f)+'/>');}
 function txt(text,p,size=1,angle=0,anchor='middle'){
  if(!text||text==='~')return;const lines=String(text).slice(0,160).split('\n').slice(0,8);
  size=Math.max(.25,value(size));const half=Math.max(...lines.map(s=>Array.from(s).length))*size*.34;
  const shift=anchor==='start'?half:anchor==='end'?-half:0;
  const c=pointOn(p,shift,angle), x=Math.abs(Math.cos(rad(angle)))*half+Math.abs(Math.sin(rad(angle)))*size*lines.length*.6,y=Math.abs(Math.sin(rad(angle)))*half+Math.abs(Math.cos(rad(angle)))*size*lines.length*.6;
  extent([c[0]-x,c[1]-y]);extent([c[0]+x,c[1]+y]);
  lines.forEach((s,i)=>push('<text x="'+N(p[0])+'" y="'+N(-p[1]+i*size*1.15)+'" transform="rotate('+N(-angle)+' '+pxy(p)+')" dominant-baseline="central" text-anchor="'+anchor+'" font-size="'+N(size)+'" stroke="none" fill="#15336d">'+esc(s)+'</text>'));
 }
 function pin({id,name,at,len,angle,type='',style='',hidden=false,number=true,label=true,offset=.7,nameHeight=.8,numHeight=.75,namePos=null,nameAngle=null}){
  if(pins.length>=1200)throw Error('Too many pins');
  id=String(id??'');name=String(name??'');
  if(id.length>1000||name.length>160||len<0)throw Error('Invalid pin');
  const end=pointOn(at,len,angle);
  pins.push({id,name,at,end,type,hidden});
  if(hidden)return;
  if(len)poly([at,end],.16);
  const decoration=style.toLowerCase();
  if(decoration.includes('inverted')||decoration.includes('i')&&/^[cinlvfx]+$/i.test(decoration)){const rr=Math.min(.37,len/3);if(rr>0)circle(pointOn(end,rr,angle+180),rr,.14,'background');}
  if(decoration.includes('clock')||/^[cinlvfx]*c[cinlvfx]*$/i.test(decoration)){const s=.36,p1=pointOn(end,s,angle+90),p2=pointOn(end,s,angle-90);poly([p1,pointOn(end,s*1.6,angle),p2],.14);}
  if(type==='no_connect'||type==='N'){const [x,y]=at,d=.22;poly([[x-d,y-d],[x+d,y+d]],.13);poly([[x-d,y+d],[x+d,y-d]],.13);}
  const flip=Math.cos(rad(angle))<-.5||Math.sin(rad(angle))<-.5;
  if(label&&name!=='~')txt(name,namePos??pointOn(end,offset,angle),nameHeight,nameAngle??(angle+(flip?180:0)),flip?'end':'start');
  if(number&&id)txt(id.length>24?id.slice(0,21)+"…":id,pointOn(pointOn(at,len*.48,angle),.57,angle+(flip?-90:90)),numHeight,angle+(flip?180:0));
 }
 function finish(){
  if(!Number.isFinite(l)||!chunks.length||r-l>5000||t-b>5000)throw Error('No drawable symbol artwork or unsupported size');
  const pad=.85;
  return {pins, svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+[l-pad,-t-pad,Math.max(1,r-l)+2*pad,Math.max(1,t-b)+2*pad].map(N).join(' ')+'"><g font-family="sans-serif" stroke="#15336d" stroke-linejoin="round" stroke-linecap="round" fill="none">'+chunks.join('')+'</g></svg>'};
 }
 return {poly,circle,arc,outline,bezier,txt,pin,finish};
}
const p=(n,k)=>pair(A(n,k)?.slice(1)??[]);
const effect=(n,k)=>A(A(n,'effects')??[],k);
function kicadShapes(nodes,settings,g){
 for(const n of nodes){
  if(!Array.isArray(n))continue;
  const w=V(A(n,'stroke')??[],'width',0), ft=V(A(n,'fill')??[],'type','none'),fill=ft==='background'?'background':ft!=='none';
  switch(n[0]){
   case 'rectangle':{const [x,y]=p(n,'start'),[s,t]=p(n,'end');g.poly([[x,y],[s,y],[s,t],[x,t],[x,y]],w,fill);break;}
   case 'polyline':case 'polygon':g.poly(AA(A(n,'pts')??[],'xy').map(a=>pair(a.slice(1))),w,fill);break;
   case 'bezier':g.bezier(AA(A(n,'pts')??[],'xy').map(a=>pair(a.slice(1))),w,fill);break;
   case 'circle':g.circle(p(n,'center'),value(V(n,'radius')),w,fill);break;
   case 'arc':g.arc(arcFromThree(p(n,'start'),p(n,'mid'),p(n,'end')),w,fill);break;
   case 'text':{const f=effect(n,'font')??[],j=effect(n,'justify')??[];g.txt(n[1],p(n,'at'),V(f,'size',1),value(A(n,'at')[3]??0),j.includes('left')?'start':j.includes('right')?'end':'middle');break;}
   case 'text_box':{
    const f=effect(n,'font')??[],j=effect(n,'justify')??[];
    const a=A(n,'at')??[],start=A(n,'start'),end=A(n,'end');
    const base=a.length>=3?pair(a.slice(1)):start?pair(start.slice(1)):null;
    if(!base)throw Error('Unsupported KiCad text box position');
    const [x,y]=base, angle=value(a[3]??0), size=A(n,'size')??[],alt=end?pair(end.slice(1)):null;
    const [dx,dy]=size.length>=3?pair(size.slice(1)):alt?[alt[0]-x,alt[1]-y]:[0,0];
    if(!dx||!dy)throw Error('Invalid KiCad text box size');
    const transform=([i,j])=>[x+i*Math.cos(rad(angle))-j*Math.sin(rad(angle)),y+i*Math.sin(rad(angle))+j*Math.cos(rad(angle))];
    g.poly([[0,0],[dx,0],[dx,dy],[0,dy],[0,0]].map(transform),w,fill);
    const anchor=j.includes('left')?'start':j.includes('right')?'end':'middle';
    const inset=Math.min(Math.abs(dx)/3,value(A(n,'margins')?.[1]??.35));
    g.txt(n[1],transform([anchor==='start'?Math.min(0,dx)+inset:anchor==='end'?Math.max(0,dx)-inset:dx/2,dy/2]),V(f,'size',1),angle,anchor);
    break;}
   case 'unit_name': case 'unit_display_name': break;
   case 'pin': {
    const a=A(n,'at'),names=A(settings,'pin_names')??[],nums=A(settings,'pin_numbers')??[],pn=A(n,'name')??[],nn=A(n,'number')??[];
    const hide=z=>z.includes('hide')||V(z,'hide','no')==='yes';
    g.pin({at:p(n,'at'),len:value(V(n,'length')),angle:value(a[3]),name:pn[1],id:nn[1],type:n[1],style:n[2],hidden:hide(n),number:!hide(nums),label:!hide(names),offset:value(V(names,'offset',.7)),nameHeight:value(V(effect(pn,'font')??[],'size',.8)),numHeight:value(V(effect(nn,'font')??[],'size',.75))});break;
   }
   default: throw Error('Unsupported KiCad drawing primitive: '+String(n[0]).slice(0,35));
  }
 }
}

export function modernDefinitions(source,max=MAX){
 const root=parseSymbolTree(source,max);
 if(root[0]!=='kicad_symbol_lib')throw Error('Not a KiCad symbol library');
 return AA(root,'symbol');
}

export async function modernArt(definitions,name,loadParent){
 const map=new Map(definitions.map(n=>[n[1],n]));let def=name?map.get(name):definitions[0];
 if(!def)throw Error('Symbol not found in its library');
 const title=def[1],seen=new Set();
 while(A(def,'extends')){
  if(seen.size>=15||seen.has(def[1]))throw Error('Invalid symbol inheritance');
  seen.add(def[1]);const parent=V(def,'extends');
  def=map.get(parent)??await loadParent?.(parent);
  if(!def||def[1]!==parent)throw Error('Missing inherited symbol '+String(parent).slice(0,80));
 }
 const layers=AA(def,'symbol').map(n=>{const m=String(n[1]).match(/_(\d+)_(\d+)$/);if(!m)throw Error('Unrecognised KiCad unit');return {n,u:Number(m[1]),s:Number(m[2])};});
 const rest=def.slice(2).filter(n=>['rectangle','polyline','polygon','bezier','circle','arc','text','text_box','pin'].includes(n?.[0]));
 const us=[...new Set(layers.map(o=>o.u).filter(Boolean))].sort((a,b)=>a-b);if(!us.length)us.push(1);
 const ss=[...new Set(layers.map(o=>o.s).filter(Boolean))].sort((a,b)=>a-b);if(!ss.length)ss.push(1);
 if(us.length*ss.length>100)throw Error('Too many symbol variants');
 const drawings=[];
 for(const u of us)for(const s of ss){
  if(s!==ss[0]&&!layers.some(o=>(o.u===0||o.u===u)&&o.s===s))continue;
  const g=plot();kicadShapes([...rest,...layers.filter(o=>(o.u===0||o.u===u)&&(o.s===0||o.s===s)).flatMap(o=>o.n.slice(2))],def,g);
  drawings.push({unit:u,style:s,...g.finish()});
 }
 return {name:title,drawings};
}

export function legacyArt(source){
 if(typeof source!=='string'||source.length>MAX||!/^EESchema-LIBRARY /.test(source))throw Error('Not a legacy KiCad library');
 const lines=source.split(/\r?\n/),head=lines.find(l=>l.startsWith('DEF '))?.split(/\s+/);
 if(!head||lines.filter(l=>l.startsWith('DEF ')).length!==1)throw Error('Expected one legacy definition');
 const start=lines.indexOf('DRAW'),end=lines.indexOf('ENDDRAW');
 if(start<0||end<=start)throw Error('No legacy artwork');
 const qty=value(head[7]);if(!Number.isInteger(qty)||qty<1||qty>100)throw Error('Invalid legacy unit count');
 const f=.0254, w=v=>value(v)*f, fill=f=>f==='f'?'background':f==='F',points=(a,i,n)=>{if(!Number.isInteger(n)||n>3000||n<2)throw Error('Invalid point count');return Array.from({length:n},(_,j)=>pair(a.slice(i+2*j,i+2*j+2),f));};
 const shapes=lines.slice(start+1,end).filter(l=>l.trim()).map(l=>{
  const a=l.match(/"[^"]*"|\S+/g),op=a[0];
  const idx={S:5,C:4,A:6,P:2,B:2,T:6,X:9}[op];
  if(!idx)throw Error('Unsupported legacy artwork: '+op.slice(0,20));
  return {a,op,u:value(a[idx]),s:value(a[idx+1])};
 });
 const styles=shapes.some(o=>o.s===2)?[1,2]:[1],drawings=[];
 for(let unit=1;unit<=qty;unit++)for(const style of styles){
  if(style===2&&!shapes.some(o=>(o.u===0||o.u===unit)&&o.s===2))continue;
  const g=plot();
  for(const {a,op,u,s} of shapes){
   if(u!==0&&u!==unit||s!==0&&s!==style)continue;
   switch(op){
    case 'S':{const [x,y]=pair(a.slice(1,3),f),[s,t]=pair(a.slice(3,5),f);g.poly([[x,y],[s,y],[s,t],[x,t],[x,y]],w(a[7]),fill(a[8]));break;}
    case 'C':g.circle(pair(a.slice(1,3),f),w(a[3]),w(a[6]),fill(a[7]));break;
    case 'A':{const start=value(a[4])/10,end=value(a[5])/10;g.arc({ctr:pair(a.slice(1,3),f),r:w(a[3]),start,sweep:end-start},w(a[8]),fill(a[9]));break;}
    case 'P':case 'B':{const n=value(a[1]),ps=points(a,5,n),fi=fill(a[5+2*n]);if(op==='P')g.poly(ps,w(a[4]),fi);else g.bezier(ps,w(a[4]),fi);break;}
    case 'T':g.txt(a[8]?.replace(/^"|"$/g,'').replace(/~/g,' '),pair(a.slice(2,4),f),w(a[4]),value(a[1])/10,a[11]==='L'?'start':a[11]==='R'?'end':'middle');break;
    case 'X':{const angle={R:0,U:90,L:180,D:270}[a[6]],shape=a[12]??'';g.pin({at:pair(a.slice(3,5),f),len:w(a[5]),angle:value(angle),id:a[2],name:a[1],type:a[11],style:shape.replace(/^N/,''),hidden:shape.startsWith('N'),number:head[5]==='Y',label:head[6]==='Y',offset:w(head[4]),nameHeight:w(a[8]),numHeight:w(a[7])});break;}
   }
  }
  drawings.push({unit,style,...g.finish()});
 }
 return {name:head[1].replace(/^~/,''),drawings};
}

function arcFromChord(a,b,angle){
 const d=Math.hypot(b[0]-a[0],b[1]-a[1]);
 if(!angle||!d)return {points:[a,b]};
 if(Math.abs(angle)>=360)throw Error('Invalid arc angle');
 const off=d/2/Math.tan(rad(angle)/2),ctr=[(a[0]+b[0])/2-(b[1]-a[1])*off/d,(a[1]+b[1])/2+(b[0]-a[0])*off/d];
 return {ctr,r:Math.hypot(a[0]-ctr[0],a[1]-ctr[1]),start:Math.atan2(a[1]-ctr[1],a[0]-ctr[0])*180/Math.PI,sweep:angle};
}
export function libreArt(source){
 const d=parseSymbolTree(source);
 if(d[0]!=='librepcb_symbol')throw Error('Not a LibrePCB symbol');
 const name=V(d,'name'),g=plot();
 for(const n of d.slice(2)){
  if(!Array.isArray(n))continue;
  const w=V(n,'width',0),f=V(n,'fill')==='true';
  switch(n[0]){
   case 'polygon':{const vs=AA(n,'vertex'),pts=vs.map(v=>p(v,'position'));
    if(vs.some(v=>value(V(v,'angle',0))!==0)){
     g.outline(pts,vs.slice(0,-1).map((v,i)=>arcFromChord(pts[i],pts[i+1],value(V(v,'angle',0)))),w,f);
    }else g.poly(pts,w,f);break;}
   case 'circle':g.circle(p(n,'position'),value(V(n,'diameter'))/2,w,f);break;
   case 'text':{const al=A(n,'align')??[];g.txt(String(V(n,'value','')).replace(/\{\{NAME\}\}/g,'U?').replace(/\{\{VALUE\}\}/g,name),p(n,'position'),V(n,'height',1),value(V(n,'rotation',0)),al.includes('left')?'start':al.includes('right')?'end':'middle');break;}
   case 'pin':{const at=p(n,'position'),angle=value(V(n,'rotation')),pos=p(n,'name_position'),along=pointOn(at,pos[0],angle),namePos=pointOn(along,pos[1],angle+90);g.pin({id:n[1],name:V(n,'name'),at,len:value(V(n,'length')),angle,number:false,namePos,nameAngle:value(V(n,'name_rotation',0)),nameHeight:value(V(n,'name_height',1))});break;}
   case 'name': case 'description': case 'keywords': case 'author': case 'version': case 'created': case 'deprecated': case 'generated_by': case 'category': case 'grid_interval': case 'approval': case 'approved':break;
   default:throw Error('Unsupported LibrePCB artwork: '+String(n[0]).slice(0,30));
  }
 }
 return {name,drawings:[{unit:1,style:1,...g.finish()}]};
}
export function horizonArt(d,unit){
 if(d?.type!=='symbol'||!unit||unit.type!=='unit'||unit.uuid!==d.unit)throw Error('Missing or mismatched Horizon pin map');
 const g=plot(),f=1e-6,w=x=>value(x??0)*f,pt=x=>pair(x,f),vec=k=>pt(d.junctions?.[k]?.position??[]);
 const angle=(a,b)=>Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;
 for(const v of Object.values(d.lines??{}))g.poly([vec(v.from),vec(v.to)],w(v.width));
 for(const v of Object.values(d.arcs??{})){const c=vec(v.center),a=vec(v.from),b=vec(v.to),s=angle(c,a),e=angle(c,b);g.arc({ctr:c,r:Math.hypot(a[0]-c[0],a[1]-c[1]),start:s,sweep:(e-s+360)%360||360},w(v.width));}
 for(const v of Object.values(d.polygons??{})){
  const vs=v.vertices??[],points=vs.map(o=>pt(o.position));
  g.outline(points,vs.map((o,i)=>{
   if(o.type==='line'||o.type===undefined)return null;
   if(o.type!=='arc')throw Error('Unsupported Horizon polygon segment');
   const ctr=pt(o.arc_center),a=points[i],b=points[(i+1)%points.length],start=angle(ctr,a),end=angle(ctr,b);
   const sweep=o.arc_reverse?-((start-end+360)%360||360):((end-start+360)%360||360);
   return {ctr,r:Math.hypot(a[0]-ctr[0],a[1]-ctr[1]),start,sweep};
  }),.16,true,true);
 }
 for(const v of Object.values(d.texts??{})){const tx=String(v.text).replaceAll('$REFDES','U?').replaceAll('$VALUE',d.name);g.txt(tx,pt(v.placement.shift),w(v.size),value(v.placement.angle??0)/65536*360);}
 for(const [id,v] of Object.entries(d.pins??{})){
  const pin=unit.pins?.[id];if(!pin)throw Error('Horizon symbol pin is missing in its unit');
  const a={left:0,down:90,right:180,up:270}[v.orientation];g.pin({id,name:pin.primary_name,at:pt(v.position),len:w(v.length),angle:value(a),number:false,label:v.name_visible!==false,style:(v.decoration?.dot?'inverted':'')+(v.decoration?.clock?' clock':'')});
 }
 return {name:d.name,drawings:[{unit:1,style:1,...g.finish()}]};
}
