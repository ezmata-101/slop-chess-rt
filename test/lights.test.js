import test from 'node:test';
import assert from 'node:assert/strict';
import { createLight, defaultLights, packLights } from '../src/lights.js';

test('packs enabled lights with independent position, intensity, color, and shadows', () => {
  const lights = [
    createLight({ x: -3, y: 5, z: 7, intensity: 50, color: '#ff8000', shadows: true }),
    createLight({ enabled: false }),
    createLight({ x: 2, color: '#0040ff', intensity: 150 }),
  ];
  const result = packLights(lights);
  assert.equal(result.count, 2);
  assert.deepEqual(result.positions, [-3, 5, 7, .5, 2, 8, 4, 1.5]);
  assert.deepEqual(result.colors, [1, 128 / 255, 0, 1, 0, 64 / 255, 1, 0]);
});

test('empty light rigs pack without stale lights and defaults are independent', () => {
  assert.deepEqual(packLights([]), { positions: [], colors: [], count: 0 });
  assert.equal(packLights([createLight({ enabled: false })]).count, 0);
  const first = defaultLights();
  first[0].x = 12;
  assert.notEqual(defaultLights()[0].x, 12);
});
