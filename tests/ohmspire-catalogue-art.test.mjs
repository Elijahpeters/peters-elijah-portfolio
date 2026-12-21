import test from 'node:test';
import assert from 'node:assert/strict';
import { modernDefinitions,modernArt,legacyArt,libreArt,horizonArt } from '../worker/ohmspire-symbol-art.js';
import { symbolRoute } from '../worker/ohmspire-symbol-catalogue.js';
import { ohmspireApi } from '../worker/ohmspire-api.js';
import { symbolFolders } from '../worker/ohmspire-symbol-index.js';

const modern=`(kicad_symbol_lib (version 20251024)
  (symbol "base"
    (symbol "base_0_1" (rectangle (start -2 3) (end 2 -3) (fill (type background)))
      (text "</text><script>boom</script>" (at 0 0 0) (effects (font (size 1 1)))))
    (symbol "base_1_1"
      (pin input line (at -5 0 0) (length 3) (name "IN") (number "2")))
    (symbol "base_2_1"
      (pin power_in line (at 0 5 270) (length 2) (name "VDD") (number "8")))))`;
const alias=`(kicad_symbol_lib (symbol "alias" (extends "base")))`;

test('modern symbol variants keep separate physical pins and draw inherited graphics without inserting executable markup',async()=>{
 const result=await modernArt(modernDefinitions(alias),'alias',()=>modernDefinitions(modern)[0]);
 assert.equal(result.name,'alias');
 assert.deepEqual(result.drawings.map(x=>[x.unit,x.pins.map(p=>[p.id,p.at.map(Math.round),p.end.map(Math.round)])]),[[1,[['2',[-5,0],[-2,0]]]],[2,[['8',[0,5],[-0,3]]]]]);
 assert.match(result.drawings[0].svg,/&lt;script&gt;/);
 assert.doesNotMatch(result.drawings[0].svg,/<script[\s>]/);
 await assert.rejects(modernArt(modernDefinitions(alias),'alias'),/Missing inherited symbol/);
});

test('legacy supports graphics and numbered pins without assigning pad numbers to LibrePCB terminals',()=>{
 const legacy=`EESchema-LIBRARY Version 2.4
DEF Demo U 0 30 Y Y 1 F N
DRAW
S -100 100 100 -100 0 1 10 N
X IN 17 -200 0 100 R 50 50 1 1 I
ENDDRAW
ENDDEF`;
 const [v]=legacyArt(legacy).drawings;
 assert.equal(v.pins[0].id,'17');assert.deepEqual(v.pins[0].at,[-5.08,0]);
 const [l]=libreArt(`(librepcb_symbol sym (name "Switch")
  (pin terminal-a (name "A") (position -4 0) (rotation 0) (length 2) (name_position 2.5 0))
  (polygon body (width 0.1) (fill true) (vertex (position -2 0) (angle 180)) (vertex (position 2 0) (angle 0))))`).drawings;
 assert.equal(l.pins[0].id,'terminal-a');assert.match(l.svg,/ A /);
});

test('Horizon requires its matching unit to resolve labels',()=>{
 const d={type:'symbol',unit:'uid',name:'Horizon sample',pins:{terminal:{position:[-3e6,0],orientation:'left',length:2e6}}};
 assert.throws(()=>horizonArt(d,{type:'unit',uuid:'wrong'}),/mismatched/);
 const {drawings:[h]}=horizonArt(d,{type:'unit',uuid:'uid',pins:{terminal:{primary_name:'IN'}}});
 assert.equal(h.pins[0].name,'IN');assert.deepEqual(h.pins[0].end,[-1,0]);
});

test('Studio route searches cold, reads only registered keys, and keeps drawings separate from simulation',async()=>{
 assert.equal(Object.values(symbolFolders).flat().length,13114);
 const key='symbols/kicad/4xxx/4001.kicad_sym', seen=[];
 const env={LIB:{async get(k){seen.push(k);return k===key?{size:modern.length,text:async()=>modern}:null;}}};
 const get=(params)=>ohmspireApi(new Request('https://local.test'+symbolRoute+'?'+new URLSearchParams(params)),env);
 const sr=await get({q:'4001'});assert.equal(sr.status,200);
 assert.ok((await sr.json()).symbols.find(x=>x.key===key));assert.deepEqual(seen,[]);
 assert.equal((await get({key:'parts/4001.json'})).status,404);assert.deepEqual(seen,[]);
 const result=await (await get({key})).json();
 assert.equal(result.placement,'artwork-only');assert.equal(result.drawings.length,2);assert.deepEqual(seen,[key]);
});

test('Studio page loads exact artwork on selection, changes units, and leaves Simulate untouched',async t=>{
 if(!process.env.OHMSPIRE_DOM_MODULE){t.skip('Set OHMSPIRE_DOM_MODULE to jsdom');return;}
 const {JSDOM}=await import(process.env.OHMSPIRE_DOM_MODULE);
 const {readFileSync}=await import('node:fs');
 const html=readFileSync(new URL('../public/ohmspire/circuit-studio/index.html',import.meta.url),'utf8');
 const js=readFileSync(new URL('../public/ohmspire/assets/symbol-library.js',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://local.test/ohmspire/circuit-studio/',runScripts:'outside-only'});
 try{
  const w=dom.window,queries=[],urls=[];
  const key='symbols/kicad/4xxx/4001.kicad_sym';
  w.fetch=(route,{signal})=>{queries.push(route);return ohmspireApi(new Request(new URL(route,w.location)),{LIB:{get:async k=>k===key?{size:modern.length,text:async()=>modern}:null}});};
  w.URL.createObjectURL=()=>{const url='blob:https://local.test/'+urls.length;urls.push(url);return url;};
  w.URL.revokeObjectURL=()=>{};
  const search=w.document.querySelector('#symbol-library');
  const eventually=async selector=>{
   for(let i=0;i<40;i++){const found=search.querySelector(selector);if(found)return found;await new Promise(r=>setTimeout(r,5));}
   assert.fail('Expected '+selector);
  };
  w.eval(js);assert.deepEqual(queries,[]);
  search.querySelector('input').value='4001';
  search.querySelector('[data-find-symbol]').click();
  (await eventually('li button')).click();
  await eventually('figure:not([hidden])');
  assert.match(search.querySelector('img').alt,/unit 1/);
  const select=search.querySelector('select');assert.equal(select.options.length,2);
  select.value='1';select.dispatchEvent(new w.Event('change'));
  assert.match(search.querySelector('img').alt,/unit 2/);
  assert.equal(w.document.querySelector('#series-run').disabled,true);
  assert.equal(queries.length,2);assert.equal(urls.length,2);
 }finally{dom.window.close();}
});
