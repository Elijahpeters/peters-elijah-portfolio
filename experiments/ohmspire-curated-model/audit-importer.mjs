/** Read-only audit of title ambiguity in existing Studio paste importer.
 * Do not mistake the observed silent omissions for passing product controls. */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const c=vm.createContext({console});
vm.runInContext(fs.readFileSync(new URL('../../public/ohmspire/assets/engine/netlist-input.js',import.meta.url),'utf8'),c);
const rows=[];
for(const device of ['X1 IN OUT UNKNOWN','B1 OUT 0 V={v(IN)}','E1 OUT 0 IN 0 1','F1 OUT 0 V1 2','G1 OUT 0 IN 0 1m','H1 OUT 0 V1 1k','S1 OUT 0 IN 0 SM']){
 const input=device+'\nV1 IN 0 DC 1\nR1 IN OUT 1k\nR2 OUT 0 1k\n.end';
 const parsed=c.ohmspireCircuitInput.parseNetlist(input);
 assert.equal(parsed.graph.components.length,4);assert.equal(parsed.notes.length,0);
 assert.equal(parsed.graph.components.some(x=>x.ref===device.split(' ')[0]),false);
 let titledError;try{c.ohmspireCircuitInput.parseNetlist('Explicit title\n'+input)}catch(e){titledError=e.message}
 assert.ok(titledError);
 rows.push({finding:'UNSUPPORTED_FIRST_DEVICE_SILENTLY_DROPPED',device,input,parsed,titledError});
}
console.log(JSON.stringify({count:rows.length,disposition:'PRODUCT DEFECT REPRODUCED; no product edit',rows},null,2));
