'use strict';
// Isolated engineering experiment; deliberately not loaded by the product.
(() => {
 const policy='grounded-linear-divider-extra-v1',version='ngspice-47',
 engineHash='82a58eb5fc62c021bb5195ccde95ef0bdd4adc25923dc99e7aafbc67e909e018',
 compilerVersion='extra-compiler-v1',numericPolicy='extra-closed-form-v1',format='ohmspire-extra-result-v1';
 const enc=new TextEncoder(),assert=(x,m)=>{if(!x)throw Error(m)},clone=structuredClone;
 const keys=(o,k)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
 const stable=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
 const eq=(a,b)=>stable(a)===stable(b);
 const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof x==='string'?enc.encode(x):x)),b=>b.toString(16).padStart(2,'0')).join('');
 const real=(x,lo,hi)=>typeof x==='number'&&Number.isFinite(x)&&x>=lo&&x<=hi;
 const ident=x=>typeof x==='string'&&/^[A-Z][A-Z0-9_]{0,23}$/.test(x)&&x!=='SCHEMATIC_RETURN';
 const modes=['tf','four','noise','pz','sens','temperature'];
 const suffix={'':1,k:1e3,m:1e-3,'µ':1e-6,n:1e-9};
 function value(s,unit,lo,hi,withPeak=false){
  const m=s.match(new RegExp('^(\\d+(?:\\.\\d+)?) ([kmµn]?)'+unit+(withPeak?' peak':'')+'$'));
  assert(m,'Unsupported explicitly specified units or source magnitude');
  const n=Number(m[1])*suffix[m[2]];
  assert(real(n,lo,hi),'Component lies outside experimental domain');return n;
 }
 const pair=(p,a,b)=>new Set(Object.values(p.pins)).size===2&&Object.values(p.pins).includes(a)&&Object.values(p.pins).includes(b);
 function domain(graph,a){
  assert(a&&modes.includes(a.mode),'Unsupported analysis');
  const base=['mode','sourceRef','inputNet','outputNet','temperatureC'];
  assert(keys(a,a.mode==='noise'?[...base,'startHz','stopHz','pointsPerDecade']:base),'Malformed or unsupported analysis fields');
  assert(ident(a.inputNet)&&ident(a.outputNet)&&a.inputNet!==a.outputNet,'Invalid observations');
  assert(real(a.temperatureC,-40,125),'Unsupported temperature');
  assert(graph.schema===1&&graph.mode==='schematic-only'&&!Object.hasOwn(graph,'transientStopUs'),'Conflicting graph analysis mode');
  assert(graph.components.length>=4&&graph.components.length<=5,'Exactly one source, two resistors, optional shunt capacitor, and ground required');
  const p=graph.components,gs=p.filter(x=>x.type==='ground'),ss=p.filter(x=>x.type===(a.mode==='four'?'vac':'vdc')),rs=p.filter(x=>x.type==='resistor'),cs=p.filter(x=>x.type==='capacitor');
  assert(gs.length===1&&ss.length===1&&rs.length===2&&cs.length<=1&&gs.length+ss.length+rs.length+cs.length===p.length,'Unsupported part family or count');
  for(const x of p)assert(keys(x,x.type==='vac'?['ref','type','value','pins','sineHz']:['ref','type','value','pins']),'Unapproved component parameters');
  const s=ss[0],g=gs[0];
  assert(eq(g.pins,{REF:'0'})&&g.value==='0 V','Invalid reference ground');
  assert(s.ref===a.sourceRef&&eq(s.pins,{P:a.inputNet,N:'0'}),'Approved voltage source polarity mismatch');
  const top=rs.find(x=>pair(x,a.inputNet,a.outputNet)),bottom=rs.find(x=>pair(x,a.outputNet,'0'));
  assert(top&&bottom&&top!==bottom,'Only connected divider topology is admitted');
  const C=cs[0];
  assert(!C||pair(C,a.outputNet,'0'),'Only shunt output capacitor is admitted');
  assert(a.mode!=='pz'||C,'Pole analysis requires genuine first-order RC circuit');
  assert(a.mode!=='four'||!C,'Fourier pilot qualifies only purely resistive dividers');
  const upper=value(top.value,'Ω',1000,20000),lower=value(bottom.value,'Ω',1000,20000);
  const cap=C?value(C.value,'F',1e-9,1e-6):0;
  const amplitude=value(s.value,'V',a.mode==='four'?0.1:1,12,a.mode==='four');
  if(a.mode==='four')assert(Number.isInteger(s.sineHz)&&real(s.sineHz,100,10000),'Explicit bounded sine frequency required');
  let count=1;
  if(a.mode==='noise'){
   assert(Number.isInteger(a.startHz)&&Number.isInteger(a.stopHz)&&real(a.startHz,10,1e6)&&real(a.stopHz,10,1e6)&&a.stopHz>a.startHz&&Number.isInteger(a.pointsPerDecade)&&real(a.pointsPerDecade,5,20),'Invalid noise sweep');
   let decade=0,f=a.startHz;while(f<a.stopHz&&decade<5){f*=10;decade++}
   assert(f===a.stopHz,'Whole decades required');count=decade*a.pointsPerDecade+1;
  }
  const rth=upper*lower/(upper+lower),gain=lower/(upper+lower);
  return {sourceRef:s.ref,topRef:top.ref,bottomRef:bottom.ref,capRef:C?.ref??null,upper,lower,cap,amplitude,sineHz:s.sineHz??null,rth,gain,count};
 }
 async function plan(candidate,a,bank){
  assert(keys(candidate,['svg','project'])&&typeof candidate.svg==='string'&&enc.encode(candidate.svg).length<=180000,'Invalid schematic candidate');
  candidate=clone(candidate);a=clone(a);const {design}=globalThis.createSchematicGraphAdmission(bank).admit(candidate.project),d=domain(design,a);
  const sourceline=a.mode==='four'?'Vsrc nin 0 SIN(0 '+d.amplitude+' '+d.sineHz+')':'Vsrc nin 0 DC '+d.amplitude+' AC 1';
  const lines=['Ohmspire isolated extra analysis v1',sourceline,'R1 nin nout '+d.upper,'R2 nout 0 '+d.lower,...(d.cap?['C1 nout 0 '+d.cap]:[]),'.temp '+a.temperatureC,'.control','set wr_singlescale','set wr_vecnames','option numdgt=16'];
  let columns;
  if(a.mode==='tf'){
   lines.push('tf v(nout) vsrc','let gain = transfer_function','let zout = output_impedance_at_v(nout)','let zin = vsrc#input_impedance','setscale gain','wrdata /extra.dat zin zout');columns=['gain','zin','zout'];
  }else if(a.mode==='sens'){
   lines.push('sens v(nout)','let s_top = r1','let s_bottom = r2','let s_input = vsrc','setscale s_top','wrdata /extra.dat s_bottom s_input');columns=['s_top','s_bottom','s_input'];
  }else if(a.mode==='noise'){
   lines.push('noise v(nout) vsrc dec '+a.pointsPerDecade+' '+a.startHz+' '+a.stopHz,'setplot noise1','wrdata /extra.dat onoise_spectrum inoise_spectrum');columns=['frequency','onoise_spectrum','inoise_spectrum'];
  }else if(a.mode==='pz'){
   lines.push('pz nin 0 nout 0 vol pz','display','let pre = real(pole(1))','let pim = imag(pole(1))','setscale pre','wrdata /extra.dat pim');columns=['pre','pim'];
  }else if(a.mode==='four'){
   lines.push('tran '+1/(d.sineHz*1000)+' '+4/d.sineHz+' 0 '+1/(d.sineHz*1000),'fourier '+d.sineHz+' v(nout)','wrdata /extra.dat v(nin) v(nout)');columns=['time','v(nin)','v(nout)'];
  }else{
   lines.push('op','wrdata /extra.dat v(nout) i(vsrc)');columns=['nin','v(nout)','i(vsrc)'];
  }
  const deck=lines.concat('.endc','.end','').join('\n');
  const revision=await digest(stable({project:candidate.project,svg:candidate.svg,model:null,deck:null}));
  const m={policy,compilerVersion,numericPolicy,engineHash,version,revision,graphHash:await digest(stable(design)),symbolPolicyHash:await digest(stable(bank)),analysis:a,deckHash:await digest(deck),columns,netMap:{[a.inputNet]:'nin',[a.outputNet]:'nout'},elementMap:{[d.sourceRef]:'Vsrc',[d.topRef]:'R1',[d.bottomRef]:'R2',...(d.capRef?{[d.capRef]:'C1'}:{})}};
  return {candidate,domain:d,deck,approval:{...m,digest:await digest(stable(m))}};
 }
 function number(s){assert(typeof s==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s),'Invalid solver number');const x=Number(s);assert(Number.isFinite(x),'Nonfinite solver value');return x}
 function table(raw,p){
  assert(typeof raw==='string'&&enc.encode(raw).length<=700000,'Missing or oversized result');
  const [header,...lines]=raw.trim().split(/\r?\n/);assert(eq(header.trim().toLowerCase().split(/\s+/),p.approval.columns),'Incorrect solver columns');
  assert(lines.length>=1&&lines.length<=4500&&(p.approval.analysis.mode==='four'||lines.length===p.domain.count),'Incomplete result or row budget exceeded');
  return lines.map(line=>{const a=line.trim().split(/\s+/).map(number);assert(a.length===p.approval.columns.length,'Malformed solver row');return a});
 }
 const near=(x,y,rel,abs=0)=>assert(Math.abs(x-y)<=abs+rel*Math.abs(y),'Independent numerical reference mismatch');
 function validateLog(log,p){
  assert(Array.isArray(log)&&log.length<=200&&log.every(x=>typeof x==='string'&&x.length<=1024),'Invalid solver log');
  assert(log.some(x=>x.includes(version))&&!log.some(x=>/(error:|singular matrix|dynamic gmin stepping|true gmin stepping|source stepping|simulation interrupted|no convergence|timestep too small|no such vector|can't evaluate)/i.test(x)||(/warning/i.test(x)&&x!=="stderr Warning: can't find the initialization file spinit.")),'Solver failed, unsupported fallback or unknown warning');
  const temp=log.filter(x=>/Doing analysis at TEMP =/.test(x));assert(temp.length===1,'Missing or ambiguous solver temperature');
  const m=temp[0].match(/TEMP = ([+-]?\d+(?:\.\d+)?)/);assert(m,'Missing actual analysis temperature');near(number(m[1]),p.approval.analysis.temperatureC,0,0.000001);
 }
 function validate(raw,log,p){
  validateLog(log,p);const rows=table(raw,p),d=p.domain,a=p.approval.analysis;
  if(a.mode==='tf'){
   const [gain,inputOhms,outputOhms]=rows[0];near(gain,d.gain,1e-10);near(inputOhms,d.upper+d.lower,1e-10);near(outputOhms,d.rth,1e-10);
   return {gain,inputOhms,outputOhms};
  }else if(a.mode==='sens'){
   const [upperVPerOhm,lowerVPerOhm,sourceVPerV]=rows[0];
   near(upperVPerOhm,-d.amplitude*d.lower/(d.upper+d.lower)**2,3e-6,1e-12);
   near(lowerVPerOhm,d.amplitude*d.upper/(d.upper+d.lower)**2,3e-6,1e-12);
   near(sourceVPerV,d.gain,3e-6,1e-12);
   return {resistors:[{ref:d.topRef,VPerOhm:upperVPerOhm},{ref:d.bottomRef,VPerOhm:lowerVPerOhm}],sourceVPerV};
  }else if(a.mode==='noise'){
   return rows.map(([frequencyHz,outputVPerSqrtHz,inputVPerSqrtHz],i)=>{
    near(frequencyHz,a.startHz*10**(i/a.pointsPerDecade),1e-10);
    const out=Math.sqrt(4*1.380649e-23*(a.temperatureC+273.15)*d.rth/(1+(2*Math.PI*frequencyHz*d.rth*d.cap)**2));
    const gain=d.gain/Math.sqrt(1+(2*Math.PI*frequencyHz*d.rth*d.cap)**2);
    near(outputVPerSqrtHz,out,1e-6);near(inputVPerSqrtHz,out/gain,1e-6);
    return {frequencyHz,outputVPerSqrtHz,inputVPerSqrtHz};
   });
  }else if(a.mode==='pz'){
   const [realRadPerS,imagRadPerS]=rows[0];near(realRadPerS,-1/(d.rth*d.cap),1e-9);near(imagRadPerS,0,0,1e-10);
   // Inspect the actual solver's vector inventory, not merely an assumed zero count.
   const poles=log.filter(x=>/^stdout pole\(\d+\)\s+:/.test(x)),zeros=log.filter(x=>/^stdout zero\(\d+\)\s+:/.test(x));
   assert(poles.length===1&&zeros.length===0,'Unexpected pole or zero inventory');
   return {poles:[{realRadPerS,imagRadPerS}],zeros:[]};
  }else if(a.mode==='temperature'){
   const [inputV,outputV,sourceEnteringPositiveA]=rows[0];near(inputV,d.amplitude,1e-10);near(outputV,d.amplitude*d.gain,1e-10);near(sourceEnteringPositiveA,-d.amplitude/(d.upper+d.lower),1e-10);
   return {temperatureC:a.temperatureC,inputV,outputV,sourceEnteringPositiveA,limitation:'Ideal temperature-invariant resistor values; no model temperature coefficient is assumed'};
  }
  // Genuine solver Fourier output plus full transient evidence and analytic control.
  const period=1/d.sineHz,step=period/1000;near(rows[0][0],0,0,1e-15);near(rows.at(-1)[0],4*period,1e-10);
  let previous=-1;
  for(const [t,input,output] of rows){
   assert(t>previous&&(previous<0||t-previous<=step*1.000001),'Incomplete or nonmonotonic transient');previous=t;
   const expected=d.amplitude*Math.sin(2*Math.PI*d.sineHz*t);near(input,expected,1e-9,1e-9);near(output,expected*d.gain,1e-9,1e-9);
  }
  const header=log.filter(s=>s.startsWith('stdout No. Harmonics:'));
  assert(header.length===1,'Missing/duplicate native Fourier header');
  const hm=header[0].match(/^stdout No\. Harmonics: 10, THD: ([^ ]+) %, Gridsize: 200, Interpolation Degree: 1, No\. Periods: 1$/);
  assert(hm,'Unexpected Fourier solver settings');
  const thdPercent=number(hm[1]);assert(thdPercent>=0&&thdPercent<0.003,'Unexpected distortion for ideal linear sine circuit');
  const harmonicLines=log.filter(s=>/^stdout \d+\s+/.test(s));assert(harmonicLines.length===10,'Incomplete/duplicate Fourier rows');
  const harmonics=harmonicLines.map((x,i)=>{
   const [index,frequencyHz,peakV,phaseDeg,normMagnitude,normPhase,...extra]=x.slice(7).trim().split(/\s+/).map(number);
   assert(!extra.length&&index===i,'Wrong harmonic ordering');near(frequencyHz,i*d.sineHz,1e-10);
   const fundamental=d.amplitude*d.gain;
   if(i===1){near(peakV,fundamental,1e-5);near(phaseDeg,0,0,0.001);near(normMagnitude,1,1e-9);near(normPhase,0,0,1e-9)}
   else{near(peakV,0,0,1e-5*fundamental);if(i>1)assert(peakV>=0,'Negative AC harmonic amplitude');}
   return {harmonic:i,frequencyHz,peakV,phaseDeg:i===1?phaseDeg:null,normMagnitude:i>0?normMagnitude:null};
  });
  const ratio=100*Math.hypot(...harmonics.slice(2).map(h=>h.peakV))/harmonics[1].peakV;
  near(thdPercent,ratio,1e-4,1e-8);
  for(const h of harmonics.slice(1))near(h.normMagnitude,h.peakV/harmonics[1].peakV,1e-8,1e-12);
  return {thdPercent,harmonics,windowStartS:3*period,windowStopS:4*period,transientSampleCount:rows.length};
 }
 async function verifyRequest(request,bank){
  assert(keys(request,['candidate','analysis','approval','runId'])&&Number.isSafeInteger(request.runId)&&request.runId>0,'Invalid run identity');
  const p=await plan(request.candidate,request.analysis,bank);assert(eq(p.approval,request.approval),'Altered approval, graph or deck');return p;
 }
 async function receipt(request,raw,log,bank){
  request=clone(request);log=clone(log);const p=await verifyRequest(request,bank);
  const data=validate(raw,log,p);return {format,runId:request.runId,approval:p.approval,raw,log,rawHash:await digest(raw),logHash:await digest(stable(log)),data,status:'DESCRIPTIVE_ONLY',performanceVerdict:'NOT_TESTED'};
 }
 async function accept(request,result,bank){
  request=clone(request);result=clone(result);
  assert(keys(result,['format','runId','approval','raw','log','rawHash','logHash','data','status','performanceVerdict'])&&result.runId===request.runId&&result.format===format,'Wrong result binding or mode');
  const v=await receipt(request,result.raw,result.log,bank);assert(eq(v,result),'Altered solver receipt');return clone(v);
 }
 globalThis.ohmspireExtra=Object.freeze({plan,verifyRequest,receipt,accept,digest,stable,policy,engineHash,version});
})();
