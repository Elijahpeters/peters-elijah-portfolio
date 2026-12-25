'use strict';
// SAMPLE DATA for the analysis preview. Everything here comes from textbook
// formulas for fixed example circuits. No solver runs and nothing the visitor
// built is used. Every result is tagged SAMPLE / NOT_TESTED. When the real
// solver is connected it should hand the page results of the same shapes as the
// pilot interfaces in experiments/ (complex samples, signed sweep axes, scalar
// operating point, per-run batch values).
{
const tag=(kind,settings,data)=>Object.freeze({evidence:'SAMPLE',verdict:'NOT_TESTED',source:'textbook formula, not a solver',kind,settings:Object.freeze({...settings}),data});
const inRange=(x,lo,hi,name)=>{if(!(Number.isFinite(x)&&x>=lo&&x<=hi))throw Error(name+' must be from '+lo+' to '+hi);return x;};
// 9 V into 2 kΩ, then 1 kΩ to ground with a 1 kΩ load across it.
function op(){
 const vs=9,r1=2000,r2=1000,rl=1000,par=r2*rl/(r2+rl),out=vs*par/(r1+par);
 const row=(ref,group,v,i)=>({ref,group,v,i,p:v*i});
 return tag('op',{temperatureC:27},{nodes:{IN:vs,OUT:out},rows:[row('V1','Source',vs,-(vs-out)/r1),row('R1','Resistor',vs-out,(vs-out)/r1),row('R2','Resistor',out,out/r2),row('RL','Resistor',out,out/rl)]});
}
// RC low-pass: R = 1 kΩ, C chosen, output across C.
function ac({mode,start,stop,points,magnitude,capacitance}){
 if(!['dec','oct','lin'].includes(mode))throw Error('Choose dec, oct or lin');
 inRange(start,1,1e6,'Start frequency');inRange(stop,1,1e6,'Stop frequency');
 if(!(stop>start))throw Error('Stop frequency must be above start frequency');
 inRange(magnitude,0.01,10,'Excitation');
 if(!Number.isInteger(points))throw Error('Points must be a whole number');
 const R=1000,C=capacitance,f=[];
 if(mode==='lin'){inRange(points,2,301,'Points');for(let i=0;i<points;i++)f.push(start+(stop-start)*i/(points-1));}
 else{
  inRange(points,5,50,'Points per '+(mode==='dec'?'decade':'octave'));
  const base=mode==='dec'?10:2,spans=Math.log(stop/start)/Math.log(base),n=Math.round(spans*points);
  if(n>300)throw Error('That sweep has more than 301 points. Lower the points or narrow the range');
  if(n<1)throw Error('That range is too narrow');
  for(let i=0;i<=n;i++)f.push(start*Math.pow(stop/start,i/n));
 }
 const samples=f.map(hz=>{const x=2*Math.PI*hz*R*C,den=1+x*x,re=1/den,im=-x/den;
  return {f:hz,re:re*magnitude,im:im*magnitude,db:20*Math.log10(Math.hypot(re,im)),deg:Math.atan2(im,re)*180/Math.PI};});
 return tag('ac',{mode,start,stop,points,magnitude,capacitance,sourceDc:0},{resistance:R,samples});
}
// Where the sampled gain first crosses its starting value minus 3.0103 dB.
// Null unless two neighbouring samples actually bracket it.
function crossing(samples,reference=0){
 const target=reference-10*Math.log10(2);
 for(let i=1;i<samples.length;i++){
  const a=samples[i-1],b=samples[i];
  if(a.db>target&&b.db<=target){const k=(a.db-target)/(a.db-b.db);return {f:Math.exp(Math.log(a.f)+k*(Math.log(b.f)-Math.log(a.f))),db:target,deg:a.deg+k*(b.deg-a.deg),low:a.f,high:b.f};}
 }
 return null;
}
// Current through a resistor: inner axis source voltage, outer axis resistance.
function dc({start,stop,step,resistances,temperatureC}){
 inRange(start,-24,24,'Start voltage');inRange(stop,-24,24,'Stop voltage');inRange(step,0.001,48,'Step');
 inRange(temperatureC,-40,85,'Temperature');
 if(!(stop>start))throw Error('Stop must be above start');
 const n=(stop-start)/step;
 if(Math.abs(n-Math.round(n))>1e-6)throw Error('The step must divide the range exactly');
 if(Math.round(n)>100)throw Error('Use 101 points or fewer');
 for(const r of resistances)inRange(r,100,1e5,'Resistance');
 const v=Array.from({length:Math.round(n)+1},(_,i)=>start+i*step);
 return tag('dc',{start,stop,step,temperatureC},{v,curves:resistances.map(r=>({r,i:v.map(x=>x/r),slope:1/r}))});
}
function monteCarlo({runs,seed,rTolerance,cTolerance,capacitance}){
 if(!Number.isInteger(runs))throw Error('Runs must be a whole number');
 inRange(runs,2,24,'Runs');
 if(!Number.isInteger(seed)||seed<1||seed>4294967295)throw Error('Seed must be a whole number from 1 to 4294967295');
 inRange(rTolerance,0,20,'Resistor tolerance');inRange(cTolerance,0,20,'Capacitor tolerance');
 let s=seed>>>0;
 const next=()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};
 const values=Array.from({length:runs},(_,k)=>{const r=1000*(1+(next()*2-1)*rTolerance/100),c=capacitance*(1+(next()*2-1)*cTolerance/100);return {run:k+1,r,c,cutoff:1/(2*Math.PI*r*c)};});
 return tag('mc',{runs,seed,rTolerance,cTolerance,capacitance},{values});
}
globalThis.ohmspireFixtures=Object.freeze({op,ac,dc,monteCarlo,crossing});
}
