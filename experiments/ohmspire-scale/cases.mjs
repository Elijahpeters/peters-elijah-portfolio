import { createHash } from 'node:crypto';
export const ENGINE_HASH='82a58eb5fc62c021bb5195ccde95ef0bdd4adc25923dc99e7aafbc67e909e018';
export const POLICY='scale01-passive-solver-only-v1';
export const sha=x=>createHash('sha256').update(x).digest('hex');
export const canonical=x=>x&&typeof x==='object'?(Array.isArray(x)?'['+x.map(canonical).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}'):JSON.stringify(x);
export const sizes=Object.freeze([25,50,100,200,500]);
export const durations=Object.freeze([5,10,20]);
export const suite=Object.freeze([...sizes.map(parts=>({kind:'series-r',parts,seconds:0})),...sizes.map(parts=>({kind:'parallel-rc',parts,seconds:5})),{kind:'parallel-rc',parts:500,seconds:10},{kind:'parallel-rc',parts:500,seconds:20}].map(Object.freeze));
export function plan(spec){
 if(!spec||Object.keys(spec).sort().join(',')!=='kind,parts,seconds'||!sizes.includes(spec.parts)||
 !(spec.kind==='series-r'&&spec.seconds===0||spec.kind==='parallel-rc'&&durations.includes(spec.seconds))) throw Error('Unsupported scale fixture');
 const n=spec.parts, lines=['Ohmspire scale qualification passive fixture'], names=[];
 let meta;
 if(spec.kind==='series-r'){
   const resistors=n-1;
   lines.push('VIN vin 0 5');
   for(let i=0;i<resistors;i++) lines.push('R'+(i+1)+' '+(i===0?'vin':'n'+i)+' '+(i===resistors-1?'0':'n'+(i+1))+' '+(1000+i%7*100));
   names.push('v(vin)',...Array.from({length:resistors-1},(_,i)=>'v(n'+(i+1)+')'),'i(vin)');
   meta={resistors,steps:1,names};
   lines.push('.control','set wr_singlescale','set wr_vecnames','option numdgt=16','op','wrdata /result.dat '+names.join(' '),'.endc','.end');
 }else{
   const branches=Math.floor((n-1)/2),extra=n-1-branches*2,seconds=spec.seconds,step=(seconds/1000*(1-4e-13)).toExponential(16);
   lines.push('VIN vin 0 PWL(0 0 0.2 5 '+(seconds+1)+' 5)');
   for(let i=0;i<branches;i++){
     lines.push('R'+(i+1)+' vin n'+(i+1)+' '+(1000+i%7*100),'C'+(i+1)+' n'+(i+1)+' 0 '+(250+i%4*100)+'u');
   }
   if(extra) lines.push('Rextra vin 0 2000');
   names.push('v(vin)',...Array.from(new Set([1,Math.round(branches/2),branches]),i=>'v(n'+i+')'),'i(vin)');
   meta={branches,extra,steps:1001,step:Number(step),names};
   lines.push('.control','set wr_singlescale','set wr_vecnames','option numdgt=16','tran '+step+' '+seconds+' 0 0.0025','linearize '+names.join(' '),'wrdata /result.dat '+names.join(' '),'.endc','.end');
 }
 const deck=lines.join('\n')+'\n', receipt={policy:POLICY,engineHash:ENGINE_HASH,spec:{...spec},deckHash:sha(deck),meta};
 return {deck,receipt,revision:sha(canonical(receipt))};
}
