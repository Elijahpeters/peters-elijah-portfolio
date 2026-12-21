// Generates the two trusted engine-bank entries without changing other symbols.
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {readLegacyRectangle} from './legacy-kicad.mjs';
export const pins = Object.freeze({'1':'GND','2':'~TRIG','3':'OUT','4':'~RESET','5':'CONT','6':'THRES','7':'DISCH','8':'VDD'});
export const source = new URL('./ICM7555IPAZ.lib', import.meta.url);
export const entry = readLegacyRectangle(readFileSync(source,'utf8'), 'ICM7555IPAZ', pins);
if (process.argv.includes('--write')) {
  const home = new URL('../../public/ohmspire/assets/engine/', import.meta.url);
  const digest = createHash('sha256').update(entry.art).digest('hex');
  const policy = {...entry,sha256:digest};
  const compiler = {art:entry.art,body:entry.body,
    pins:Object.fromEntries(Object.entries(entry.pins).map(([k,p])=>[k,[p.at,p.normal,p.num]])),
    leads:Object.fromEntries(Object.entries(entry.pins).map(([k,p])=>[k,p.lead])),sha256:digest};
  for (const [file,key,row,group] of [
    ['compiler-symbols.js','ohmspireCompilerSymbols',compiler,null],
    ['fixture-policy.js','reviewPolicy',policy,'symbols']
  ]) {
    const path = new URL(file,home), ctx = {};
    vm.runInNewContext(readFileSync(path,'utf8'),ctx);
    (group ? ctx[key][group] : ctx[key]).icm7555 = row;
    writeFileSync(path,'globalThis.'+key+'='+JSON.stringify(ctx[key]).replaceAll('<','\\u003c')+';\n');
  }
}
