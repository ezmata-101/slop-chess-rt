import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createApp } from '../server/index.js';
import { OnlineGame, resolveMultiplayerServer } from '../src/online.js';

test('multiplayer server configuration supports static and hosted deployments', () => {
  assert.equal(resolveMultiplayerServer('', 'https://example.github.io', true), null);
  assert.equal(resolveMultiplayerServer('', 'http://localhost:3000', false), 'http://localhost:3000');
  assert.equal(resolveMultiplayerServer('https://chess.example/', 'https://example.github.io', true), 'https://chess.example');
  assert.throws(() => resolveMultiplayerServer('http://chess.example', 'https://example.github.io', true), /HTTPS server/);
  for (const invalid of ['not-a-url', 'https://chess.example/path', 'https://user:pass@chess.example', 'wss://chess.example']) {
    assert.throws(() => resolveMultiplayerServer(invalid, 'https://example.github.io', true), /Invalid multiplayer server URL/);
  }
});

test('a policy-rejected connection stops retrying and reports the reason', (t) => {
  const previous = globalThis.WebSocket;
  class FakeWebSocket {
    constructor(url) { this.url = url; this.listeners = {}; }
    addEventListener(type, listener) { this.listeners[type] = listener; }
  }
  globalThis.WebSocket = FakeWebSocket;
  t.after(() => { globalThis.WebSocket = previous; });
  const game = { clearSelection() {} };
  const online = new OnlineGame(game, () => {}, 'https://chess.example');
  online.connect();
  assert.equal(online.socket.url.href, 'wss://chess.example/ws');
  online.socket.listeners.close({ code: 1008, reason: 'Origin not allowed' });
  assert.equal(online.stopped, true);
  assert.equal(online.message, 'Origin not allowed');
});

test('cross-origin multiplayer permits only explicitly allowed origins', async (t) => {
  const allowedOrigin = 'https://example.github.io';
  assert.throws(() => createApp({ allowedOrigins: ['https://example.github.io/path'] }), /Invalid allowed origin/);
  const { server, wss } = createApp({ allowedOrigins: [allowedOrigin] });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    await new Promise((resolve) => wss.close(resolve));
    await new Promise((resolve) => server.close(resolve));
  });

  const preflight = await fetch(`${base}/api/rooms`, {
    method: 'OPTIONS',
    headers: { Origin: allowedOrigin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), allowedOrigin);
  const created = await fetch(`${base}/api/rooms`, {
    method: 'POST', headers: { Origin: allowedOrigin, 'Content-Type': 'application/json' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.headers.get('access-control-allow-origin'), allowedOrigin);
  const room = await created.json();
  for (const method of ['OPTIONS', 'POST']) {
    const denied = await fetch(`${base}/api/rooms`, {
      method, headers: { Origin: 'https://untrusted.example', 'Content-Type': 'application/json' },
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  }
  const trusted = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: allowedOrigin });
  sockets.push(trusted);
  const joined = await new Promise((resolve, reject) => {
    trusted.once('open', () => trusted.send(JSON.stringify({ type: 'join', room: room.room, token: room.token })));
    trusted.once('message', (message) => resolve(JSON.parse(message.toString())));
    trusted.once('error', reject);
  });
  assert.equal(joined.type, 'joined');
  assert.equal(joined.color, 'w');
  const untrusted = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'https://untrusted.example' });
  sockets.push(untrusted);
  const code = await new Promise((resolve, reject) => {
    untrusted.once('close', resolve);
    untrusted.once('error', reject);
  });
  assert.equal(code, 1008);
});

class Client {
  constructor(url) {
    this.socket = new WebSocket(url);
    this.messages = [];
    this.waiters = [];
    this.socket.on('message', (raw) => {
      const message = JSON.parse(raw.toString());
      const waiter = this.waiters.find((item) => item.predicate(message));
      if (waiter) {
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      } else this.messages.push(message);
    });
  }

  async open() {
    await new Promise((resolve, reject) => {
      this.socket.once('open', resolve);
      this.socket.once('error', reject);
    });
  }

  send(message) {
    this.socket.send(JSON.stringify(message));
  }

  next(predicate) {
    const index = this.messages.findIndex(predicate);
    if (index >= 0) return Promise.resolve(this.messages.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, timer: null };
      waiter.timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        reject(new Error(`Timed out waiting for server message. Received: ${JSON.stringify(this.messages)}`));
      }, 3000);
      this.waiters.push(waiter);
    });
  }
}

test('online rooms validate moves, require agreement, and restore seats', async (t) => {
  const { server, wss } = createApp();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.socket.terminate();
    await new Promise((resolve) => wss.close(resolve));
    await new Promise((resolve) => server.close(resolve));
  });
  const response = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
  assert.equal(response.status, 201);
  const { room, token } = await response.json();
  const connect = async (seatToken) => {
    const client = new Client(`ws://127.0.0.1:${port}/ws`);
    clients.push(client);
    await client.open();
    client.send({ type: 'join', room, token: seatToken });
    return client;
  };
  const white = await connect(token);
  assert.equal((await white.next((m) => m.type === 'joined')).color, 'w');
  await white.next((m) => m.type === 'state' && !m.presence.b);
  const black = await connect();
  const blackJoin = await black.next((m) => m.type === 'joined');
  assert.equal(blackJoin.color, 'b');
  await white.next((m) => m.type === 'state' && m.presence.b);
  await black.next((m) => m.type === 'state' && m.presence.w);

  black.send({ type: 'move', from: 'e7', to: 'e5' });
  assert.match((await black.next((m) => m.type === 'error')).message, /not your turn/i);
  white.send({ type: 'move', from: 'e2', to: 'e5' });
  assert.match((await white.next((m) => m.type === 'error')).message, /not legal/i);
  white.send({ type: 'move', from: 'e2', to: 'e4' });
  await black.next((m) => m.type === 'state' && m.pgn.includes('e4'));
  await white.next((m) => m.type === 'state' && m.pgn.includes('e4'));
  black.send({ type: 'move', from: 'e7', to: 'e5' });
  await white.next((m) => m.type === 'state' && m.pgn.includes('e5'));
  await black.next((m) => m.type === 'state' && m.pgn.includes('e5'));

  const third = await connect();
  assert.match((await third.next((m) => m.type === 'fatal')).message, /two players/i);
  white.send({ type: 'propose', action: 'undo' });
  await black.next((m) => m.type === 'state' && m.proposal?.action === 'undo');
  black.send({ type: 'respond', accept: false });
  assert.match((await white.next((m) => m.type === 'state' && !m.proposal && m.pgn.includes('e5'))).pgn, /e5/);
  white.send({ type: 'propose', action: 'undo' });
  await black.next((m) => m.type === 'state' && m.proposal?.action === 'undo');
  black.send({ type: 'respond', accept: true });
  const undone = await white.next((m) => m.type === 'state' && !m.proposal && m.pgn.includes('e4') && !m.pgn.includes('e5'));
  assert.match(undone.pgn, /e4/);

  black.socket.close();
  await white.next((m) => m.type === 'state' && !m.presence.b);
  const reconnected = await connect(blackJoin.token);
  assert.equal((await reconnected.next((m) => m.type === 'joined')).color, 'b');
  assert.match((await reconnected.next((m) => m.type === 'state')).pgn, /e4/);
  white.send({ type: 'propose', action: 'reset' });
  await reconnected.next((m) => m.type === 'state' && m.proposal?.action === 'reset');
  reconnected.send({ type: 'respond', accept: true });
  await white.next((m) => m.type === 'state' && !m.proposal && !m.pgn.includes('e4'));
  await reconnected.next((m) => m.type === 'state' && !m.proposal && !m.pgn.includes('e4'));
  for (const [client, from, to, notation] of [
    [white, 'f2', 'f3', 'f3'], [reconnected, 'e7', 'e5', 'e5'],
    [white, 'g2', 'g4', 'g4'], [reconnected, 'd8', 'h4', 'Qh4#'],
  ]) {
    client.send({ type: 'move', from, to });
    await white.next((m) => m.type === 'state' && m.pgn.includes(notation));
    await reconnected.next((m) => m.type === 'state' && m.pgn.includes(notation));
  }
  white.send({ type: 'move', from: 'f3', to: 'f4' });
  assert.match((await white.next((m) => m.type === 'error')).message, /game is over/i);
});
