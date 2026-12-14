import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

// Source and integrity checks only; NOT evidence of a vinext build or Cloudflare route.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const preview = join(root, 'public', 'ohmspire');
const read = path => readFileSync(join(preview, path), 'utf8');
const html = read('index.html');
const expectedSha256 = {
  'index.html': '72a080d6ab412ca59051c5cd4098925085e8032cfd7e477ef934c55a0fc9009a',
  'assets/mark.svg': '68a5322c4471f7e8c2af6b7009432024602c4ec1f270cae15851572be6165789',
  'assets/preview.css': '7db410e05216a929f16e0153e339b37c24d84a21e552226fddce857c59dec017',
  'assets/theme.js': 'a0f790416ad963da3ea0099c211cd84c0336991560a735179dbacb2607ecbb0c',
  'assets/studio-desktop.webp': 'b1d3c2fc1b4543d7349f734ed7b515e0c51b2427d3e4efaa181c5b8a79f2cf71',
  'assets/studio-mobile.webp': 'c4dcd70e14e0397e792d8a633617f3410b87a45a7f8125dad2901f6d1e261db1',
  'assets/studio-mobile-schematic.webp': '53d22fd36d710d09383c672063a535a7bb278e3d9b21320be99c3c18484b2db5',
  'assets/studio-schematic.webp': '743ce03c5b6dfd97a42336f2a87cd87173b303b65e02d747fe96cc9657c57f4f',
  'assets/studio-inspector.webp': 'b73f67cf284844d3e8654b7100fb170f67b881b6183d5f779ed2be883be6ba67',
  'assets/reference-overview.webp': '1d4188ee90dba2a8be206556ee3a0ad036f3f3cf2e79c73fa5e7c1a373137d79',
  'assets/reference-waveforms.webp': '3fb1988e3f5194569512aff17c35e2889cf082ab56555f3c712bfae35b95b388',
  'assets/reference-waveforms-dark.webp': 'f14d84488b9286ffaa0c275497c58f463dd0558f705364feed9f061fb98743c3',
};

test('A03 approved static page and assets match the source exactly', () => {
  for (const [rel, hash] of Object.entries(expectedSha256)) {
    assert.equal(createHash('sha256').update(readFileSync(join(preview, rel))).digest('hex'), hash, rel);
  }
});

test('local CSS, scripts and image references exist', () => {
  const refs = [...html.matchAll(/(?:src|srcset|href)="(\.\/assets\/[^" ]+)"/g)].map(m => m[1]);
  assert.ok(refs.length >= 8);
  for (const rel of refs) {
    const filepath = resolve(preview, rel);
    assert.ok(filepath.startsWith(preview + '/'), rel);
    assert.ok(existsSync(filepath), rel);
  }
});

test('the preview has noindex, no form, no embedded service and no tracking script', () => {
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.doesNotMatch(html, /<form\b|<iframe\b/i);
  assert.doesNotMatch(html, /<script[^>]+src="https?:/i);
  assert.doesNotMatch(html, /umami|google-analytics|gtag|plausible/i);
  assert.match(html, /Feedback is not open yet\./);
});

test('student-first free copy and simulation caveat are exact', () => {
  assert.match(html, /final-year Electrical and Electronics Engineering students/);
  assert.match(html, /The initial pilot and beta will both be free\./);
  assert.match(html, /Ohmspire already has a working ngspice simulation foundation\./);
  assert.match(html, /Interactive simulations aren't available in this preview yet\./);
});

test('only-partial schematic and historical result labels remain', () => {
  assert.match(html, /CALCULATED · NOT RUN/);
  assert.match(html, /shows only part of the circuit/);
  assert.match(html, /not the full circuit/);
  assert.match(html, /CS-001 \/ HISTORICAL/);
  assert.match(html, /18\.17 mV/);
});

test('theme control supports System, Light and Dark without external script loads', () => {
  const js = read('assets/theme.js');
  for (const v of ['system', 'light', 'dark']) assert.ok(html.includes('value="' + v + '"'));
  assert.match(js, /localStorage/);
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|https?:\/\//i);
});
