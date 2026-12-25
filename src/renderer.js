import fragmentSource from './scene.frag?raw';
import { capturedPieces, capturedWorldPosition, checkedKing, squareToWorld, worldToSquare } from './game.js';
import { packLights } from './lights.js';

const vertexSource = `#version 300 es
in vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }`;

const displaySource = `#version 300 es
precision highp float;
uniform sampler2D uImage;
out vec4 outColor;
void main() {
  vec3 linear = texelFetch(uImage, ivec2(gl_FragCoord.xy), 0).rgb * 4.0;
  vec3 mapped = linear / (1.0 + linear);
  vec3 srgb = mix(12.92 * mapped, 1.055 * pow(mapped, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), mapped));
  outColor = vec4(srgb, 1.0);
}`;

const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, n) => a.map((v) => v * n);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const normalize = (v) => mul(v, 1 / Math.sqrt(dot(v, v)));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export class Renderer {
  constructor(canvas, game, onSquare, lights) {
    this.canvas = canvas;
    this.game = game;
    this.onSquare = onSquare;
    this.azimuth = .48;
    this.elevation = .73;
    this.distance = 15.8;
    this.cameraLocked = false;
    this.lights = lights;
    this.quality = .75;
    this.sample = 0;
    this.previousFrameTime = null;
    this.frameRequest = null;
    this.debugMode = 0;
    this.debugOverlay = null;
    this.gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
    if (!this.gl) throw new Error('WebGL 2 is not available. Please try a browser or device with WebGL 2 support.');
    const gl = this.gl;
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader compilation failed: ${gl.getShaderInfoLog(shader)}`);
      return shader;
    };
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
    gl.bindAttribLocation(program, 0, 'aPosition');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Renderer initialization failed: ${gl.getProgramInfoLog(program)}`);
    gl.useProgram(program);
    this.program = program;
    const display = gl.createProgram();
    gl.attachShader(display, compile(gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(display, compile(gl.FRAGMENT_SHADER, displaySource));
    gl.bindAttribLocation(display, 0, 'aPosition');
    gl.linkProgram(display);
    if (!gl.getProgramParameter(display, gl.LINK_STATUS)) throw new Error(`Display initialization failed: ${gl.getProgramInfoLog(display)}`);
    this.displayProgram = display;
    this.floatTargets = Boolean(gl.getExtension('EXT_color_buffer_float'));
    this.targets = [];
    const vertices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    this.uniforms = {};
    for (const name of ['uResolution', 'uCamera', 'uTarget', 'uPieces[0]', 'uCount', 'uSelected', 'uChecked', 'uLastFrom', 'uLastTo', 'uLegal[0]', 'uLegalCount', 'uLightPositions[0]', 'uLightColors[0]', 'uLightCount', 'uPrevious', 'uSample', 'uDebug']) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
    this.bindInput();
    this.resizeObserver = new ResizeObserver(() => this.draw());
    this.resizeObserver.observe(canvas);
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      const error = document.querySelector('#render-error');
      error.textContent = 'The graphics context was lost. Reload the page to restore the board.';
      error.hidden = false;
    });
  }

  camera() {
    const aspect = this.canvas.clientWidth / Math.max(this.canvas.clientHeight, 1);
    const captured = capturedPieces(this.game.chess);
    const mostCaptured = Math.max(captured.w.length, captured.b.length);
    const captureFraming = 1 + Math.min(.2, Math.max(0, mostCaptured - 4) * .05);
    const framingAspect = 1.5 - .35 * Math.min(1, Math.max(0, (1 - aspect) * 4));
    const distance = this.distance * Math.max(1, framingAspect / aspect) * captureFraming;
    const horizontal = distance * Math.cos(this.elevation);
    return [horizontal * Math.sin(this.azimuth), distance * Math.sin(this.elevation), horizontal * Math.cos(this.azimuth)];
  }

  resetCamera() {
    if (this.cameraLocked) return;
    this.azimuth = .48;
    this.elevation = .73;
    this.distance = 15.8;
    this.draw();
  }

  zoom(factor) {
    if (this.cameraLocked) return;
    this.distance = Math.max(9, Math.min(23, this.distance * factor));
    this.draw();
  }

  setCameraMode(mode) {
    if (this.cameraLocked) return;
    if (mode === 'cinematic') { this.azimuth = .48; this.elevation = .48; this.distance = 16.8; }
    else if (mode === 'top') { this.azimuth = 0; this.elevation = 1.38; this.distance = 15.8; }
    else { this.azimuth = .48; this.elevation = .73; this.distance = 15.8; }
    this.draw();
  }

  createTargets(width, height) {
    const gl = this.gl;
    for (const target of this.targets) {
      gl.deleteTexture(target.texture);
      gl.deleteFramebuffer(target.framebuffer);
    }
    this.targets = [];
    for (let i = 0; i < 2; i++) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, this.floatTargets ? gl.RGBA16F : gl.RGBA8, width, height, 0, gl.RGBA, this.floatTargets ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
      const framebuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Unable to allocate rendering targets.');
      this.targets.push({ texture, framebuffer });
    }
  }

  draw() {
    const gl = this.gl;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || gl.isContextLost()) return;
    if (this.frameRequest !== null) cancelAnimationFrame(this.frameRequest);
    this.frameRequest = null;
    this.sample = 0;
    this.previousFrameTime = null;
    const scale = Math.min(window.devicePixelRatio || 1, 1.5) * this.quality;
    const width = Math.max(1, Math.round(rect.width * scale));
    const height = Math.max(1, Math.round(rect.height * scale));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.createTargets(width, height);
    }
    if (!this.targets.length) this.createTargets(width, height);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);
    const u = this.uniforms;
    gl.uniform2f(u.uResolution, width, height);
    gl.uniform3fv(u.uCamera, this.camera());
    gl.uniform3f(u.uTarget, 0, 0, 0);
    const types = { p: 1, r: 2, n: 3, b: 4, q: 5, k: 6 };
    const pieces = [];
    for (const row of this.game.chess.board()) {
      for (const piece of row) {
        if (!piece) continue;
        const [x, z] = squareToWorld(piece.square);
        pieces.push(x, z, types[piece.type] * (piece.color === 'w' ? 1 : -1), 0);
      }
    }
    const captured = capturedPieces(this.game.chess);
    for (const captor of ['w', 'b']) {
      captured[captor].forEach((piece, index) => {
        const [x, z] = capturedWorldPosition(piece.color, index);
        pieces.push(x, z, types[piece.type] * (piece.color === 'w' ? 1 : -1), -.79);
      });
    }
    gl.uniform4fv(u['uPieces[0]'], new Float32Array(pieces));
    gl.uniform1i(u.uCount, pieces.length / 4);
    const coord = (square) => square ? squareToWorld(square) : [99, 99];
    gl.uniform2fv(u.uSelected, coord(this.game.selected));
    gl.uniform2fv(u.uChecked, coord(checkedKing(this.game.chess)));
    const history = this.game.chess.history({ verbose: true });
    const last = history.at(-1);
    gl.uniform2fv(u.uLastFrom, coord(last?.from));
    gl.uniform2fv(u.uLastTo, coord(last?.to));
    const legal = [...new Set(this.game.legal.map((move) => move.to))].flatMap(squareToWorld);
    if (legal.length) gl.uniform2fv(u['uLegal[0]'], new Float32Array(legal));
    gl.uniform1i(u.uLegalCount, legal.length / 2);
    const lights = packLights(this.lights);
    if (lights.count) {
      gl.uniform4fv(u['uLightPositions[0]'], new Float32Array(lights.positions));
      gl.uniform4fv(u['uLightColors[0]'], new Float32Array(lights.colors));
    }
    gl.uniform1i(u.uLightCount, lights.count);
    gl.uniform1i(u.uDebug, this.debugMode);
    this.renderSample();
  }

  renderSample() {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const start = performance.now();
    const write = this.targets[this.sample % 2];
    const previous = this.targets[1 - this.sample % 2];
    gl.useProgram(this.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, write.framebuffer);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, previous.texture);
    gl.uniform1i(this.uniforms.uPrevious, 0);
    gl.uniform1i(this.uniforms.uSample, this.sample);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.displayProgram);
    gl.bindTexture(gl.TEXTURE_2D, write.texture);
    gl.uniform1i(gl.getUniformLocation(this.displayProgram, 'uImage'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.sample++;
    const maxSamples = this.quality <= .5 ? 8 : this.quality < 1 ? 16 : 32;
    if (this.debugOverlay && !this.debugOverlay.hidden) {
      const elapsed = performance.now() - start;
      const interval = this.previousFrameTime === null ? 0 : start - this.previousFrameTime;
      const rate = interval > 0 ? `${(1000 / interval).toFixed(1)} FPS · ${interval.toFixed(1)} ms/frame` : 'FPS warming up';
      this.debugOverlay.textContent = `${this.canvas.width} × ${this.canvas.height} · ${this.sample}/${maxSamples} spp\n${rate} · CPU submission ${elapsed.toFixed(1)} ms\nGPU time / ray count unavailable · 1 reflection bounce\n${this.floatTargets ? '16-bit float' : '8-bit'} accumulation`;
    }
    this.previousFrameTime = start;
    this.frameRequest = this.sample < maxSamples ? requestAnimationFrame(() => this.renderSample()) : null;
  }

  pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left - rect.width / 2) / rect.height;
    const y = (rect.height / 2 - (clientY - rect.top)) / rect.height;
    const camera = this.camera();
    const forward = normalize(mul(camera, -1));
    const right = normalize(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    const ray = normalize(add(mul(forward, 1.5), add(mul(right, x), mul(up, y))));
    let nearest = Infinity;
    let square = null;
    for (const row of this.game.chess.board()) {
      for (const piece of row) {
        if (!piece) continue;
        const [px, pz] = squareToWorld(piece.square);
        const bounds = [[px, .42, pz, .38]];
        if (piece.type === 'n') bounds.push([px + .04, .88, pz, .32]);
        for (const [cx, cy, cz, radius] of bounds) {
          const oc = sub(camera, [cx, cy, cz]);
          const b = dot(oc, ray);
          const discriminant = b * b - dot(oc, oc) + radius * radius;
          if (discriminant >= 0) {
            const t = -b - Math.sqrt(discriminant);
            if (t > 0 && t < nearest) { nearest = t; square = piece.square; }
          }
        }
      }
    }
    const t = -camera[1] / ray[1];
    if (t > 0 && t < nearest) {
      const point = add(camera, mul(ray, t));
      square = worldToSquare(point[0], point[2]);
    }
    return square;
  }

  bindInput() {
    let pointer = null;
    this.canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      pointer = { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false };
      this.canvas.setPointerCapture(event.pointerId);
    });
    this.canvas.addEventListener('pointermove', (event) => {
      if (!pointer) return;
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > 4) pointer.moved = true;
      if (pointer.moved && !this.cameraLocked) {
        this.azimuth -= dx * .006;
        this.elevation = Math.max(.22, Math.min(1.38, this.elevation + dy * .006));
        this.draw();
      }
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    });
    this.canvas.addEventListener('pointerup', (event) => {
      if (pointer && !pointer.moved) {
        const square = this.pick(event.clientX, event.clientY);
        if (square) this.onSquare(square);
      }
      pointer = null;
    });
    this.canvas.addEventListener('pointercancel', () => { pointer = null; });
    this.canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.zoom(Math.exp(event.deltaY * .001));
    }, { passive: false });
  }
}
