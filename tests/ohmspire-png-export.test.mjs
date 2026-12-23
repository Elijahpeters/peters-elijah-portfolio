import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../public/ohmspire/assets/engine/studio-generation.js', import.meta.url), 'utf8');
const scope = vm.createContext({});
scope.globalThis = scope;
vm.runInContext(src.slice(0, src.indexOf('globalThis.createStudioGeneration')), scope);

test('PNG export: ink box comes from the alpha channel', () => {
  const w = 10, h = 8, data = new Uint8ClampedArray(w * h * 4);
  for (const [x, y] of [[2, 3], [6, 5]]) data[(y * w + x) * 4 + 3] = 255;
  data[(1 * w + 1) * 4 + 3] = 10; // faint anti-alias dust is ignored
  assert.deepEqual({ ...scope.ohmspireInkBox(data, w, h) }, { x0: 2, y0: 3, x1: 7, y1: 6 });
  assert.equal(scope.ohmspireInkBox(new Uint8ClampedArray(w * h * 4), w, h), null);
});

test('PNG export: a drawing in one corner of the sheet comes out centred with even margins', () => {
  const f = scope.ohmspirePngFrame(1950, 2750, { x0: 40, y0: 60, x1: 1400, y1: 2300 });
  assert.equal(f.width, 1200);
  assert.deepEqual([...f.viewBox], [28, 48, 1384, 2264]);
  assert.equal(f.dx, f.width - f.dx - f.dw);
  assert.equal(f.dy, f.height - f.dy - f.dh);
  assert.equal(f.dy, 60);
});

test('PNG export: a very tall drawing keeps its height in bounds and stays centred side to side', () => {
  const f = scope.ohmspirePngFrame(1000, 6000, { x0: 100, y0: 100, x1: 900, y1: 5900 });
  assert.equal(f.height, 2400);
  assert.ok(Math.abs(f.dx - (f.width - f.dx - f.dw)) <= 1);
});

test('PNG export: with no ink found the whole sheet is used', () => {
  const f = scope.ohmspirePngFrame(800, 600, null);
  assert.deepEqual([...f.viewBox], [0, 0, 800, 600]);
});
