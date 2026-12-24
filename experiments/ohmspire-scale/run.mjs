import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {suite} from './cases.mjs';
import {execute,verify} from './runner.mjs';
const dir=process.argv[2];
if(!dir)throw Error('Usage: node experiments/ohmspire-scale/run.mjs EVIDENCE_DIR');
mkdirSync(dir,{recursive:true});
const rows=[];
for(const [i,spec] of suite.entries()){
 const name=spec.kind+'-'+spec.parts+'-'+spec.seconds;
 const result=await execute(spec,{runId:i+1,onStage:s=>console.log(name,s)});
 const checked=verify(spec,result);
 writeFileSync(join(dir,name+'.cir'),result.deck);
 writeFileSync(join(dir,name+'.dat'),result.raw);
 const {deck,raw,...receipt}=result;
 writeFileSync(join(dir,name+'.json'),JSON.stringify({spec,...receipt,checked},null,2)+'\n');
 rows.push({name,...spec,...checked,solveMs:result.diagnostic.solveMs,heapBytes:result.diagnostic.heapBytes,fileBytes:result.diagnostic.fileBytes,wallMs:result.wallMs});
 console.log(JSON.stringify(rows.at(-1)));
}
writeFileSync(join(dir,'results.json'),JSON.stringify(rows,null,2)+'\n');
