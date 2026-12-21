// Install the reviewed generic LED glyph in both independent symbol banks.
// The source is the existing diode geometry; only the two outward light arrows differ.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';

const root=new URL('../../public/ohmspire/assets/engine/',import.meta.url);
const file=(name,key)=>{
 const path=new URL(name,root),context={};
 vm.runInNewContext(readFileSync(path,'utf8'),context);
 return {path,object:context[key],key};
};
const compiler=file('compiler-symbols.js','ohmspireCompilerSymbols');
const policy=file('fixture-policy.js','reviewPolicy');
const arrows='<path d="M-25 -75 L10 -110 M10 -110 L-10 -105 M10 -110 L5 -90 M15 -60 L50 -95 M50 -95 L30 -90 M50 -95 L45 -75" fill="none" stroke-width="7"/>';
const base=compiler.object.diode;
const art=base.art+arrows;
const sha256=createHash('sha256').update(art).digest('hex');
compiler.object.led={...base,art,sha256};
policy.object.symbols.led={...policy.object.symbols.diode,art,sha256};
for(const {path,object,key} of [compiler,policy])
 writeFileSync(path,'globalThis.'+key+'='+JSON.stringify(object).replaceAll('<','\\u003c')+';\n');
