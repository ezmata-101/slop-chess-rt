import test from 'node:test';
import assert from 'node:assert/strict';
import { createLight } from '../src/lights.js';
import { readScene, saveScene } from '../src/scene-settings.js';

function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test('saved scene round-trips lights and camera without unrelated properties', () => {
  const store = storage();
  assert.equal(readScene(store), null);
  const lights = [createLight({ color: '#ff00aa', x: -7, shadows: true }), createLight({ enabled: false })];
  const camera = { azimuth: -1.2, elevation: .8, distance: 19, quality: 1 };
  saveScene(store, lights, camera);
  assert.deepEqual(readScene(store), { version: 1, lights, camera: { azimuth: -1.2, elevation: .8, distance: 19 } });
});

test('invalid saved scenes and storage failures are reported', () => {
  const store = storage();
  saveScene(store, [createLight({ y: 200 })], { azimuth: 0, elevation: .8, distance: 15 });
  assert.throws(() => readScene(store), /invalid or unsupported/);
  store.setItem('stillpoint:scene:v1', '{');
  assert.throws(() => readScene(store), SyntaxError);
  assert.throws(() => saveScene({ setItem() { throw new Error('Storage unavailable'); } }, [], {}), /Storage unavailable/);
});
