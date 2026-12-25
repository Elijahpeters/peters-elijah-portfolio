// Standalone local test server; never publishes or opens a public tunnel.
import http from 'node:http';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url)),root=mkdtempSync(join(tmpdir(),'ohmspire-ac-smoke-')),engine=join(root,'engine');
mkdirSync(engine);
const base=join(here,'../../public/ohmspire/assets/engine');
for(const f of ['compiler-symbols.js','browser-compiler.js','auto-layout.js','fixture-policy.js','graph-admission.js','integrity-gate.js','ngspice.js','ngspice.wasm'])cpSync(join(base,f),join(engine,f));
for(const f of ['ac-profile.js','ac-session.js','ac-worker.js'])cpSync(join(here,f),join(engine,f));
for(const f of ['browser-smoke.html','browser-smoke.js'])cpSync(join(here,f),join(root,f));
const server=http.createServer((req,res)=>{
 const url=req.url==='/'?'/browser-smoke.html':req.url;
 if(!/^\/(?:browser-smoke\.(?:html|js)|engine\/[a-z-]+\.(?:js|wasm))$/.test(url)){res.writeHead(404);res.end();return;}
 try{const bytes=readFileSync(join(root,url));
  const type=url.endsWith('.wasm')?'application/wasm':url.endsWith('.js')?'text/javascript':'text/html';
  res.writeHead(200,{'Content-Type':type,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
   'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow',
   'Content-Security-Policy':url.endsWith('ac-worker.js')?"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; base-uri 'none'":"default-src 'none'; script-src 'self'; worker-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'"});
  res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
const port=Number(process.env.PORT||8781);server.listen(port,'127.0.0.1',()=>console.log('Local engineering smoke: http://127.0.0.1:'+port+'/'));
const close=()=>server.close(()=>{rmSync(root,{recursive:true,force:true});process.exit(0);});process.once('SIGTERM',close);process.once('SIGINT',close);
