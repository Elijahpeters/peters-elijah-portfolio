'use strict';
// Shared formatting for the run record and the sample preview. Full precision is
// kept in the data; these only shorten what is shown.
{
const prefixes=[[1e9,'G'],[1e6,'M'],[1e3,'k'],[1,''],[1e-3,'m'],[1e-6,'µ'],[1e-9,'n'],[1e-12,'p']];
// Four significant figures with an SI prefix. A value that was never recorded is
// said so, never written as zero.
function eng(value,unit=''){
 if(typeof value!=='number'||!Number.isFinite(value))return 'not recorded';
 const a=Math.abs(value);
 if(a===0||a<1e-15)return '0'+(unit?' '+unit:'');
 let [f,p]=prefixes.find(([f])=>a>=f*0.99995)??prefixes[prefixes.length-1];
 return String(Number((value/f).toPrecision(4))).replace('-','−')+(unit||p?' '+p+unit:'');
}
// Linear interpolation on the run's own time grid; null outside it.
function sampleAt(time,values,t){
 if(!time?.length||values?.length!==time.length||t<time[0]||t>time[time.length-1]*(1+1e-9))return null;
 let lo=0,hi=time.length-1;
 while(hi-lo>1){const m=(lo+hi)>>1;if(time[m]<=t)lo=m;else hi=m;}
 const span=time[hi]-time[lo];
 return span>0?values[lo]+(values[hi]-values[lo])*Math.min(1,(t-time[lo])/span):values[hi];
}
function extrema(time,values){
 if(!values?.length||values.length!==time?.length)return null;
 let min=0,max=0;
 for(let i=1;i<values.length;i++){if(values[i]<values[min])min=i;if(values[i]>values[max])max=i;}
 return {min:values[min],minAt:time[min],max:values[max],maxAt:time[max],final:values[values.length-1]};
}
const escapeText=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function el(tag,props={},...kids){
 const node=document.createElement(tag);
 for(const [k,v] of Object.entries(props)){if(k==='class')node.className=v;else if(k.startsWith('data-')||k.startsWith('aria-')||k==='for'||k==='role')node.setAttribute(k,v);else node[k]=v;}
 node.append(...kids.filter(k=>k!=null));
 return node;
}
function download(name,type,text){
 const url=URL.createObjectURL(new Blob([text],{type}));
 const a=el('a',{href:url,download:name});a.click();
 setTimeout(()=>URL.revokeObjectURL(url),2000);
}
// ---- charts, shared by Circuit Studio's analyses and the sample preview ----
// A watermark is only for the sample page; real results are drawn without one.
const NS='http://www.w3.org/2000/svg';
// Colour-blind-safe set; each series also has its own dash pattern and a name.
const colours=['#0052b4','#b35900','#00795c','#8a2d6b'],dashes=['','8 4','2 4','12 4 2 4'];
const sv=(tag,attrs={},text)=>{const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!=null)n.textContent=text;return n;};
// Round tick steps (1, 2, 2.5 or 5 times a power of ten; 15° families for angles).
function niceStep(span,degrees){
 const raw=span/4,mag=10**Math.floor(Math.log10(raw));
 if(degrees&&raw>=10&&raw<=180)return [15,30,45,90,180].find(s=>s>=raw*0.999);
 return [1,2,2.5,5,10].map(m=>m*mag).find(s=>s>=raw*0.999);
}
const multiples=(lo,hi,step)=>{const out=[];for(let i=Math.ceil(lo/step-1e-6);i<=Math.floor(hi/step+1e-6);i++)out.push(Number((i*step).toPrecision(12)));return out;};
// Log axes are labelled at decades, adding 2 and 5 when the range is short.
function logTicks(lo,hi){
 const out=m=>{const t=[];for(let e=Math.floor(Math.log10(lo));e<=Math.ceil(Math.log10(hi));e++)for(const k of m){const v=Number((k*10**e).toPrecision(12));if(v>=lo*0.999999&&v<=hi*1.000001)t.push(v);}return t;};
 let t=out([1]);if(t.length<3)t=out([1,2,5]);if(t.length<2)t=multiples(lo,hi,niceStep(hi-lo));
 return t.length>8?t.filter((_,i)=>i%2===0):t;
}
function chart({title,xLabel,yLabel,xLog,series,marker,cursor,bars,watermark,legend=true}){
 // A narrower drawing on phones keeps the labels readable.
 const narrow=matchMedia('(max-width:560px)').matches;
 const W=narrow?380:720,H=narrow?290:320,pad={l:narrow?54:70,r:narrow?26:20,t:62,b:46};
 const xs=series.flatMap(s=>s.x),ys=series.flatMap(s=>s.y).filter(Number.isFinite);
 let x0=Math.min(...xs),x1=Math.max(...xs),y0=ys.length?Math.min(...ys):0,y1=ys.length?Math.max(...ys):1;
 if(bars)y0=0;
 // A flat line gets room around it, so rounding noise isn't drawn as a shape.
 if(y1-y0<=Math.max(Math.abs(y0),Math.abs(y1))*1e-9){const m=Math.abs(y1)*0.1||1;y1+=m;y0-=bars?0:m;}
 if(x1===x0){x1+=1;x0-=1;}
 const yStep=niceStep(y1-y0,yLabel==='degrees');
 y0=Math.floor(y0/yStep+1e-6)*yStep;y1=Math.ceil(y1/yStep-1e-6)*yStep;
 const tx=v=>xLog?Math.log10(v):v;
 // Decibels and degrees are plain numbers; other units take an SI prefix.
 const tick=v=>/^(dB|degrees|Runs)$/.test(yLabel)?String(Number(v.toPrecision(10))).replace('-','−'):eng(v);
 const X=v=>pad.l+(tx(v)-tx(x0))/(tx(x1)-tx(x0))*(W-pad.l-pad.r),Y=v=>H-pad.b-(v-y0)/(y1-y0)*(H-pad.t-pad.b);
 const svg=sv('svg',{viewBox:'0 0 '+W+' '+H,role:'img','aria-label':title+'. '+(watermark?'Sample data. ':'')+yLabel+' against '+xLabel+'.',xmlns:NS,'font-family':'sans-serif','font-size':13});
 svg.append(sv('rect',{class:'c-bg',width:W,height:H,fill:'#ffffff'}),sv('text',{class:'c-ink',x:pad.l,y:18,fill:'#10203d','font-weight':700},title));
 if(watermark)svg.append(sv('text',{x:W/2,y:H/2,'text-anchor':'middle','font-size':narrow?19:34,'font-weight':700,fill:'#000000','fill-opacity':.08},watermark),sv('text',{x:W-pad.r,y:narrow?34:18,'text-anchor':'end',fill:'#9f3038','font-weight':700,'font-size':narrow?11:13},watermark));
 for(const yv of multiples(y0,y1,yStep))svg.append(sv('line',{class:'c-grid',x1:pad.l,x2:W-pad.r,y1:Y(yv),y2:Y(yv),stroke:'#dbe3ee'}),sv('text',{class:'c-sub',x:pad.l-8,y:Y(yv)+4,'text-anchor':'end',fill:'#405471'},tick(yv)));
 // Bars sit by position, so their labels stay evenly spaced.
 const xTicks=bars?[0,1,2,3,4].map(i=>x0+(x1-x0)*i/4):xLog?logTicks(x0,x1):multiples(x0,x1,niceStep(x1-x0));
 for(const xv of xTicks)svg.append(sv('line',{class:'c-grid',x1:X(xv),x2:X(xv),y1:pad.t,y2:H-pad.b,stroke:'#eef2f8'}),sv('text',{class:'c-sub',x:X(xv),y:H-pad.b+18,'text-anchor':'middle',fill:'#405471'},eng(xv)));
 svg.append(sv('text',{class:'c-ink',x:(pad.l+W-pad.r)/2,y:H-8,'text-anchor':'middle',fill:'#10203d'},xLabel+(xLog?' (log scale)':'')),sv('text',{class:'c-ink',x:8,y:pad.t-8,fill:'#10203d'},yLabel==='degrees'?'deg':yLabel));
 for(const s of series){
  const k=(s.style??0)%colours.length;
  if(bars){const bw=(W-pad.l-pad.r)/s.x.length;s.y.forEach((v,i)=>svg.append(sv('rect',{class:'c-s'+k,x:pad.l+i*bw+2,y:Y(v),width:bw-4,height:H-pad.b-Y(v),fill:colours[k]})));continue;}
  // A sample with no defined value breaks the line instead of being drawn as zero.
  let run=[];
  const flush=()=>{if(run.length)svg.append(sv('polyline',{class:'c-s'+k,points:run.join(' '),fill:'none',stroke:colours[k],'stroke-width':s.thin?1.2:2.2,'stroke-dasharray':dashes[k]}));run=[];};
  s.x.forEach((v,i)=>{if(Number.isFinite(s.y[i]))run.push(X(v).toFixed(1)+','+Y(s.y[i]).toFixed(1));else flush();});
  flush();
 }
 // The key sits above the plot so it never covers a curve.
 if(legend&&series.length>1&&series.length<=4)series.forEach((s,i)=>{const step=(W-pad.l-pad.r)/series.length,x=pad.l+i*step,k=(s.style??0)%colours.length;svg.append(sv('line',{class:'c-s'+k,x1:x,x2:x+22,y1:46,y2:46,stroke:colours[k],'stroke-width':2.2,'stroke-dasharray':dashes[k]}),sv('text',{class:'c-ink',x:x+27,y:50,fill:'#10203d','font-size':narrow?11:12},narrow?s.short??s.name:s.name));});
 if(marker&&marker.x>=x0&&marker.x<=x1)svg.append(sv('circle',{class:'c-dot',cx:X(marker.x),cy:Y(marker.y),r:5,fill:'#ffffff',stroke:'#9f3038','stroke-width':2.5}),sv('text',{class:'c-mark',x:X(marker.x)-9,y:Y(marker.y)+18,'text-anchor':'end',fill:'#9f3038'},marker.label));
 if(cursor!=null&&cursor>=x0&&cursor<=x1)svg.append(sv('line',{class:'c-cursor',x1:X(cursor),x2:X(cursor),y1:pad.t,y2:H-pad.b,stroke:'#10203d','stroke-dasharray':'3 3'}));
 return svg;
}
// SVG and PNG buttons for one or more charts, with their source written under them.
function chartExports({svgs,name,caption,className,onError}){
 const build=()=>{
  const [,,W,H]=svgs[0]().getAttribute('viewBox').split(' ').map(Number),words=caption().match(/.{1,105}(\s|$)/g)??[],foot=16*Math.min(words.length,4)+12;
  const out=sv('svg',{xmlns:NS,viewBox:'0 0 '+W+' '+(svgs.length*H+foot),width:W,height:svgs.length*H+foot,'font-family':'sans-serif','font-size':W<500?9:12});
  out.append(sv('rect',{width:W,height:svgs.length*H+foot,fill:'#ffffff'}));
  svgs.forEach((s,i)=>{const c=s().cloneNode(true);c.setAttribute('y',i*H);c.setAttribute('height',H);c.setAttribute('width',W);out.append(c);});
  words.slice(0,4).forEach((line,i)=>out.append(sv('text',{x:12,y:svgs.length*H+16+i*16,fill:'#10203d'},line.trim())));
  return {text:new XMLSerializer().serializeToString(out),W,H:svgs.length*H+foot};
 };
 const a=el('button',{type:'button',class:className},'Export SVG'),b=el('button',{type:'button',class:className},'Export PNG');
 a.addEventListener('click',()=>{if(a.isConnected)download(name+'.svg','image/svg+xml',build().text);});
 b.addEventListener('click',async()=>{
  if(!b.isConnected)return;
  const made=build(),url=URL.createObjectURL(new Blob([made.text],{type:'image/svg+xml'}));
  try{
   const img=new Image();img.src=url;await img.decode();
   const c=el('canvas',{width:made.W*2,height:made.H*2});c.getContext('2d').drawImage(img,0,0,c.width,c.height);
   c.toBlob(blob=>{if(blob)download(name+'.png',blob.type,blob);else onError?.();},'image/png');
  }catch{onError?.();}finally{URL.revokeObjectURL(url);}
 });
 return el('div',{class:'lab-actions'},a,b);
}
globalThis.ohmspireLab=Object.freeze({chart,chartExports,eng,sampleAt,extrema,escapeText,el,download});
}
