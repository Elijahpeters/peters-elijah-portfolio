// Review-only candidate on a temporary copy. Does not rewrite production code.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
function load(file){
 const c=vm.createContext({console});
 vm.runInContext(fs.readFileSync(file,'utf8'),c);
 return c.ohmspireCircuitInput.parseNetlist;
}
const before=load(process.argv[2]),after=load(process.argv[3]);
let count=0;
const tail='V1 IN 0 DC 1\nR1 IN OUT 1k\nR2 OUT 0 1k\n.end';
for(const first of [
 'X1 IN OUT UNKNOWN','B1 OUT 0 V={v(IN)}','E1 OUT 0 IN 0 1','F1 OUT 0 V1 2','G1 OUT 0 IN 0 1m','H1 OUT 0 V1 1k','S1 OUT 0 IN 0 SM','W1 OUT 0 V1 SM',
 'X1 OUT','B2','E2 OUT 0 IN','XBUF IN OUT foo','BCLAMP OUT 0 V={v(IN)}','EFOLLOW OUT 0 IN 0 1',
 'Xylophone experiment circuit test'
]){
 const input=first+'\n'+tail;
 const old=before(input);
 assert.equal(old.graph.components.length,4);assert.deepEqual(JSON.parse(JSON.stringify(old.notes)),[]);
 assert.throws(()=>after(input),/explicit \.title/);
 assert.throws(()=>after('Ordinary title\n'+input),/can’t draw the part/);
 count++;console.log(JSON.stringify({first,oldResult:'silently dropped as title',newResult:'explicit refusal',titleEscapedUnsupported:'refusal after ordinary title'}));
}
for(const title of ['Explicit ordinary title','X1 IN OUT UNKNOWN','Xylophone experiment circuit test']){
 const input='.title '+title+'\n'+tail,b=before(input),a=after(input);
 assert.equal(a.graph.components.length,4);assert.deepEqual(JSON.parse(JSON.stringify(a)),JSON.parse(JSON.stringify(b)));
 count++;console.log(JSON.stringify({title,result:'explicit title preserved'}));
}
for(const input of [tail,'Passive divider example\n'+tail,'RC stage\n'+tail,'Filter low pass example\n'+tail,'Great RC circuit example\n'+tail,'Basic RC network demo\n'+tail,'R1 IN OUT 1k\nV1 IN 0 DC 1\nR2 OUT 0 1k\n.end']){
 const b=before(input),a=after(input);assert.deepEqual(JSON.parse(JSON.stringify(a)),JSON.parse(JSON.stringify(b)));
 count++;console.log(JSON.stringify({positive:input.split('\n')[0],result:'unchanged supported graph'}));
}
console.log(JSON.stringify({beforeAfterControls:count,disposition:'review-only proposal: not integrated, not deployed'}));
