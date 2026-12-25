import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

test('development server starts its own online game backend', async (t) => {
  const cwd = fileURLToPath(new URL('../', import.meta.url));
  const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1'], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  t.after(async () => {
    if (vite.exitCode !== null || vite.signalCode !== null) return;
    const exited = new Promise((resolve) => vite.once('exit', resolve));
    vite.kill('SIGTERM');
    await exited;
  });

  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Vite did not start: ${output}`)), 15000);
    const onData = (chunk) => {
      output += chunk.toString();
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    };
    vite.stdout.on('data', onData);
    vite.stderr.on('data', onData);
    vite.once('error', (error) => { clearTimeout(timer); reject(error); });
    vite.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Vite exited with ${code}: ${output}`)); });
  });

  const response = await fetch(new URL('/api/rooms', base), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(response.status, 201);
  const room = await response.json();
  const url = new URL('/ws', base);
  url.protocol = 'ws:';
  const socket = new WebSocket(url, { origin: new URL(base).origin });
  t.after(() => socket.terminate());
  const joined = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WebSocket did not join the room')), 5000);
    socket.once('open', () => socket.send(JSON.stringify({ type: 'join', room: room.room, token: room.token })));
    socket.once('message', (message) => { clearTimeout(timer); resolve(JSON.parse(message.toString())); });
    socket.once('error', (error) => { clearTimeout(timer); reject(error); });
  });
  assert.equal(joined.type, 'joined');
  assert.equal(joined.color, 'w');
});
