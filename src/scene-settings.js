import { MAX_LIGHTS } from './lights.js';

const KEY = 'stillpoint:scene:v1';
const inRange = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

export function saveScene(storage, lights, camera) {
  storage.setItem(KEY, JSON.stringify({
    version: 1,
    lights,
    camera: { azimuth: camera.azimuth, elevation: camera.elevation, distance: camera.distance },
  }));
}

export function readScene(storage) {
  const raw = storage.getItem(KEY);
  if (raw === null) return null;
  const scene = JSON.parse(raw);
  const camera = scene?.camera;
  const validLight = (light) => light && inRange(light.x, -12, 12) && inRange(light.y, 2, 16)
    && inRange(light.z, -12, 12) && inRange(light.intensity, 0, 150)
    && typeof light.color === 'string' && /^#[0-9a-f]{6}$/i.test(light.color)
    && typeof light.enabled === 'boolean' && typeof light.shadows === 'boolean';
  if (scene?.version !== 1 || !Array.isArray(scene.lights) || scene.lights.length > MAX_LIGHTS
      || !scene.lights.every(validLight) || !camera
      || !inRange(camera.azimuth, -1e6, 1e6) || !inRange(camera.elevation, .22, 1.38)
      || !inRange(camera.distance, 9, 23)) {
    throw new Error('The saved scene is invalid or unsupported.');
  }
  return scene;
}
