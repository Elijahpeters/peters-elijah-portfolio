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
globalThis.ohmspireLab=Object.freeze({eng,sampleAt,extrema,escapeText,el,download});
}
