import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const preview = join(root, 'public', 'ohmspire');
const specs = join(root, 'tests', 'fixtures');
const routes = ['', 'circuit-studio/', 'circuit-studio/editor/', 'engineering-validation/', 'about/', 'help/', 'privacy/', 'limitations/', 'changelog/', 'examples/', 'analysis-preview/'];
const documents = routes.map(route => route + 'index.html');
const read = file => readFileSync(join(preview, file), 'utf8');
const digest = path => createHash('sha256').update(readFileSync(join(preview, path))).digest('hex');
const csp = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; script-src 'self'; style-src 'self'; img-src 'self'";
function manifest(name) {
  const entries = readFileSync(join(specs, name), 'utf8').trim().split('\n').map(line => {
    const m = line.match(/^([a-f0-9]{64})  ([\w/.-]+)$/);
    assert.ok(m, line);
    return [m[2], m[1]];
  });
  assert.equal(new Set(entries.map(([path]) => path)).size, entries.length);
  return new Map(entries);
}

test('Preview manifest exactly covers all published Ohmspire bytes', () => {
  const expected = manifest('ohmspire-assets.sha256');
  const files = readdirSync(preview, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
    .map(f => join(f.parentPath, f.name).slice(preview.length + 1).split(sep).join('/')).sort();
  assert.equal(expected.size, 89);
  assert.deepEqual(files, [...expected.keys()].sort());
  for (const [path, hash] of expected) assert.equal(digest(path), hash, path);
});
test('only cleared archived waveform captures remain, unchanged', () => {
  const reviewed = {
    'assets/reference-waveforms.webp': '3fb1988e3f5194569512aff17c35e2889cf082ab56555f3c712bfae35b95b388',
    'assets/reference-waveforms-dark.webp': 'f14d84488b9286ffaa0c275497c58f463dd0558f705364feed9f061fb98743c3',
    'assets/mark.svg': '68a5322c4471f7e8c2af6b7009432024602c4ec1f270cae15851572be6165789',
  };
  for (const [path, hash] of Object.entries(reviewed)) assert.equal(digest(path), hash, path);
  assert.doesNotMatch(read('engineering-validation/index.html'), /studio-evidence|studio-desktop/);
});
test('all four documents use only sibling Ohmspire routes and local assets', () => {
  for (const path of documents) {
    const html = read(path);
    const url = new URL('/ohmspire/' + path, 'http://127.0.0.1');
    for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      const u = new URL(ref, url);
      assert.equal(u.origin, url.origin, ref);
      assert.ok(u.pathname.startsWith('/ohmspire/'), ref);
      const local = resolve(preview, u.pathname.slice('/ohmspire/'.length) + (u.pathname.endsWith('/') ? 'index.html' : ''));
      assert.ok(local.startsWith(preview + sep) && existsSync(local), ref);
      if (u.hash) assert.ok(readFileSync(local,'utf8').includes('id="' + u.hash.slice(1) + '"'), ref);
    }
    assert.match(html, /<h1\b/);
    assert.equal([...html.matchAll(/<h1\b/g)].length, 1);
  }
});
test('Ohmspire HTML and worker headers are scoped; only solver Worker can compile WASM', () => {
  const lines = readFileSync(join(root, 'public', '_headers'), 'utf8').trimEnd().split('\n').filter(line => !line.startsWith('#'));
  assert.deepEqual(lines, routes.flatMap(route => ['/ohmspire/' + route,
    '  Content-Security-Policy: ' + csp + (route === 'circuit-studio/' ? " blob:; font-src 'self'; connect-src 'self' https://formsubmit.co; worker-src 'self'" : route === 'analysis-preview/' ? " blob:; font-src 'self'; connect-src 'self' https://formsubmit.co" : "; font-src 'self'; connect-src 'self' https://formsubmit.co"),
    '  Referrer-Policy: no-referrer']).concat([
    '/ohmspire/assets/engine/series-worker.js',
    "  Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; base-uri 'none'",
    '  X-Content-Type-Options: nosniff','  Referrer-Policy: no-referrer',
    '/ohmspire/assets/engine/ac-worker.js',
    "  Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; base-uri 'none'",
    '  X-Content-Type-Options: nosniff','  Referrer-Policy: no-referrer',
    '/ohmspire/assets/engine/dc-worker.js',
    "  Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; base-uri 'none'",
    '  X-Content-Type-Options: nosniff','  Referrer-Policy: no-referrer',
    '/ohmspire/assets/engine/extra-worker.js',
    "  Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; base-uri 'none'",
    '  X-Content-Type-Options: nosniff','  Referrer-Policy: no-referrer',
    '/ohmspire/assets/engine/repro-worker.js',
    "  Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; base-uri 'none'",
    '  X-Content-Type-Options: nosniff','  Referrer-Policy: no-referrer',
    '/ohmspire/assets/engine/compiler-worker.js',
    "  Content-Security-Policy: default-src 'none'; script-src 'self'; connect-src 'none'; base-uri 'none'",
    '  X-Content-Type-Options: nosniff','  Referrer-Policy: no-referrer',
    '/ohmspire/assets/engine/ngspice.wasm',
    '  Content-Type: application/wasm','  X-Content-Type-Options: nosniff',
  ]));
});
test('no indexing, tracking, inline script, embedded service or feedback collection', () => {
  for (const path of documents) {
    const html = read(path);
    assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
    assert.match(html, /<meta name="referrer" content="no-referrer">/);
    assert.doesNotMatch(html, /<form\b|<iframe\b|<embed\b|<style\b|\son\w+=|\sstyle=|static\.cloudflareinsights|data-cf-beacon|google-analytics|gtag\b|plausible|umami/i);
    const scripts = [...html.matchAll(/<script\b([^>]+)>(.*?)<\/script>/gs)];
    assert.equal(scripts.length, path === 'circuit-studio/index.html' ? 29 : path === 'index.html' ? 4 : path === 'examples/index.html' || path === 'analysis-preview/index.html' ? 4 : 1);
    for (const [, attrs, body] of scripts) {
      assert.match(attrs, /src="(?:\.\/|(?:\.\.\/)+)assets\/(?:engine\/)?[a-z.-]+\.js"/);
      assert.equal(body, '');
    }
    assert.match(scripts[0][1], path === 'index.html' ? /src="\.\/assets\/engine\/assistant-client\.js"/ : path === 'circuit-studio/index.html' ? /src="\.\.\/assets\/engine\/chat-scroll\.js"/ : /src="(?:\.\/|(?:\.\.\/)+)assets\/ui\.js"/);
    assert.equal(scripts[0][2], '');
    // Only PCB Studio is still coming later; Studio and Help show no chips.
    assert.equal((html.match(/data-upcoming>/g) ?? []).length, ['', 'engineering-validation/', 'about/', 'circuit-studio/editor/'].some(r => path === r + 'index.html') ? 1 : 0);
    assert.doesNotMatch(html, /data-upcoming>\s*<(?:a|button)\b/i);
    // The one way to send anything is the feedback box, which posts only to this site.
    assert.match(html, /id="openF"/);
    assert.doesNotMatch(html, /@gmail\.|mailto:/i);
  }
  const blocks = [];
  for (const file of ['assets/ui.js', 'assets/landing.js']) {
    const js = read(file);
    // FormSubmit's private alias, so no email address shows in the page.
    const url = js.match(/const feedbackUrl='(https:\/\/formsubmit\.co\/ajax\/[0-9a-f]{32})';/);
    assert.doesNotMatch(js, /@[a-z0-9-]+\.[a-z]{2,}/i, file);
    assert.ok(url, file);
    // The only network call is the feedback box, sent to FormSubmit.
    assert.doesNotMatch(js.replace(url[0], ''), /XMLHttpRequest|WebSocket|sendBeacon|https?:\/\//i, file);
    assert.deepEqual([...js.matchAll(/\bfetch\s*\(([^,)]*)/g)].map(m => m[1].trim()), ['feedbackUrl'], file);
    blocks.push(js.slice(js.indexOf('/* feedback:start */'), js.indexOf('/* feedback:end */')));
  }
  assert.ok(blocks[0].length > 200);
  assert.equal(blocks[0], blocks[1]);
});
test('approved landing and validation remain; the Studio advertises only the supported simulation', () => {
  const home = read('index.html');
  assert.match(home, /Imagine\.<br>Design\.<br><em>Simulate\.<\/em>/);
  assert.match(home, /Ohmspire Beta · Free during beta/);
  assert.match(home, /A circuit design workspace for engineering students and professionals\./);
  for (const path of documents) assert.doesNotMatch(read(path), /Simulated evidence, not hardware qualification|final-year/i, path);
  const css = read('assets/design.css');
  assert.match(css, /font-size:clamp\(52\.8px,6\.16vw,95\.92px\);\s*font-weight:700;\s*line-height:1\.12;\s*letter-spacing:-\.04em/);
  const studio = read('circuit-studio/index.html');
  assert.doesNotMatch(studio, /What you can try today/);
  assert.match(studio, /What do you want to build\?/);
  assert.match(studio, /<button type="button" class="ghost" id="edit-schematic"/);
  assert.match(studio, /simulation-ui\.js/);
  assert.doesNotMatch(studio, /series-worker\.js/);
  assert.doesNotMatch(studio, /Generate from circuit graph|Circuit example|Component values/);
  assert.match(studio, /href="\.\.\/assets\/engine\/NOTICES\.txt">Engine and symbol licences/);
  assert.match(studio, /id="series-run"[^>]*>(?:<svg[^]*?<\/svg>)?\s*Simulate</);
  assert.equal(digest('assets/engine/ngspice.wasm'),'82a58eb5fc62c021bb5195ccde95ef0bdd4adc25923dc99e7aafbc67e909e018');
  const archiveDigest = createHash('sha256');
  for (const suffix of ['01', '02']) archiveDigest.update(readFileSync(join(preview, 'assets/engine/build-source/ngspice-47.tar.gz.part' + suffix)));
  assert.equal(archiveDigest.digest('hex'),'894e649651f1838a14095e5a5439e7d3aa63e87ede14d283173fda4fcdef675f');
  assert.match(read('engineering-validation/index.html'), /NOT RUN/);
  assert.equal((read('engineering-validation/index.html').match(/class="case-card"/g) ?? []).length, 6);
  for (const path of documents) for (const value of ['system','light','dark']) assert.ok(read(path).includes('value="' + value + '"'));
});

test('Ohmspire visitor text does not expose internal design identifiers', () => {
  for (const path of documents) {
    assert.doesNotMatch(read(path), /\bPV[-_ ]?00[1-6]\b|\bA0[1-9]\.\d+\b|\bM[1-8]\.\d+\b(?=\s*(?:<|$))/i, path);
  }
  const validation = read('engineering-validation/index.html');
  for (let i = 1; i <= 6; i++) assert.match(validation, new RegExp('Design ' + i + '\\b'));
});


test('validation points at the corrected run and availability is clear before clicking',()=>{
  const home=read('index.html'), validation=read('engineering-validation/index.html'), about=read('about/index.html'), studio=read('circuit-studio/index.html');
  assert.match(home,/id="featured-startup-waveform"/);
  assert.match(validation,/href="\.\.\/#featured-startup-waveform">View the corrected startup waveform/);
  assert.match(about,/Interactive Circuit Studio and recorded benchmarks/);
  assert.doesNotMatch(home,/PCB Studio · Coming Later/);
  assert.match(studio,/id="edit-schematic"[^>]*>[\s\S]*?Edit drawing<\/button>/);
  assert.match(studio,/data-graph-example>JSON divider graph/);
});

test('phone visitors get the same studio, with workspace tabs instead of a desktop-only gate', () => {
  const page = read('circuit-studio/index.html');
  const css = read('assets/studio.css');
  assert.doesNotMatch(page, /phone-note|Open Circuit Studio on a PC or tablet/);
  assert.doesNotMatch(css, /phone-note|\.studio-app\s*\{\s*display:none/);
  for (const view of ['chat', 'schematic', 'simulator']) {
    assert.match(page, new RegExp('role="tab" data-view="' + view + '"'));
    assert.ok(css.includes('data-view=' + view));
  }
});
