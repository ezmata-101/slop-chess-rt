export const MAX_LIGHTS = 4;

export function createLight(overrides = {}) {
  return {
    x: 4, y: 8, z: 4,
    color: '#ffffff',
    intensity: 75,
    enabled: true,
    shadows: false,
    ...overrides,
  };
}

export function defaultLights() {
  return [
    createLight({ x: -4, y: 9, z: 5.5, intensity: 100, shadows: true }),
    createLight({ x: -5, y: 7, z: 3, intensity: 35 }),
  ];
}

export function packLights(lights) {
  const positions = [];
  const colors = [];
  for (const light of lights) {
    if (!light.enabled) continue;
    positions.push(light.x, light.y, light.z, light.intensity / 100);
    colors.push(
      parseInt(light.color.slice(1, 3), 16) / 255,
      parseInt(light.color.slice(3, 5), 16) / 255,
      parseInt(light.color.slice(5, 7), 16) / 255,
      Number(light.shadows),
    );
  }
  return { positions, colors, count: positions.length / 4 };
}
