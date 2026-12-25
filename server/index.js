import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { WebSocket, WebSocketServer } from 'ws';
import { ChessClock, DEFAULT_TIME_CONTROL, validateTimeControl } from '../src/clock.js';

const root = resolve(fileURLToPath(new URL('../dist/', import.meta.url)));
const MAX_ROOMS = 1000;
const ROOM_TTL = 5 * 60 * 1000;
const token = () => randomBytes(24).toString('base64url');
const other = (color) => color === 'w' ? 'b' : 'w';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

export function createApp({ allowedOrigins = [] } = {}) {
  const allowed = new Set(allowedOrigins.map((value) => {
    let url;
    try { url = new URL(value); }
    catch { throw new Error(`Invalid allowed origin: ${value}`); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error(`Invalid allowed origin: ${value}`);
    }
    return url.origin;
  }));
  const originAllowed = (origin, host) => {
    try {
      const url = new URL(origin);
      return url.origin === origin && (url.host === host || allowed.has(origin));
    } catch { return false; }
  };
  const rooms = new Map();
  const send = (socket, data) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
  };
  const state = (room) => ({
    type: 'state',
    pgn: room.chess.pgn(),
    presence: { w: room.sockets.w?.readyState === WebSocket.OPEN, b: room.sockets.b?.readyState === WebSocket.OPEN },
    proposal: room.proposal,
    clock: room.clock.snapshot(),
  });
  const broadcast = (room) => {
    const snapshot = state(room);
    if (snapshot.clock.flagged && room.proposal?.action === 'undo') room.proposal = snapshot.proposal = null;
    clearTimeout(room.clockTimer);
    if (snapshot.clock.running) {
      room.clockTimer = setTimeout(() => broadcast(room), Math.min(snapshot.clock.remaining[snapshot.clock.running], 2147483647));
      room.clockTimer.unref();
    }
    send(room.sockets.w, snapshot);
    send(room.sockets.b, snapshot);
  };
  const scheduleExpiry = (id, room) => {
    clearTimeout(room.expiryTimer);
    room.expiryTimer = setTimeout(() => {
      if (!room.sockets.w && !room.sockets.b && rooms.get(id) === room) {
        clearTimeout(room.clockTimer);
        rooms.delete(id);
      }
    }, ROOM_TTL);
    room.expiryTimer.unref();
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/rooms' && req.headers.origin) {
      if (!originAllowed(req.headers.origin, req.headers.host)) {
        res.writeHead(403).end('Origin not allowed');
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Vary', 'Origin');
    }
    if (url.pathname === '/api/rooms' && req.method === 'OPTIONS') {
      if (!req.headers.origin) { res.writeHead(403).end('Origin required'); return; }
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      }).end();
      return;
    }
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      if (!req.headers['content-type']?.startsWith('application/json')) {
        res.writeHead(415).end();
        return;
      }
      if (rooms.size >= MAX_ROOMS) {
        res.writeHead(503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'The server is full. Please try again later.' }));
        return;
      }
      let control;
      try {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 1024) throw new Error('Request too large.');
        }
        control = validateTimeControl(body ? JSON.parse(body) : DEFAULT_TIME_CONTROL);
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: `Invalid time control: ${error.message}` }));
        return;
      }
      const id = token();
      const whiteToken = token();
      const room = { chess: new Chess(), clock: new ChessClock(control), clockTimer: null, expiryTimer: null, tokens: { w: whiteToken, b: null }, sockets: { w: null, b: null }, proposal: null };
      rooms.set(id, room);
      scheduleExpiry(id, room);
      res.writeHead(201, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ room: id, token: whiteToken }));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    if (url.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ ok: true }));
      return;
    }
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); }
    catch { res.writeHead(400).end('Invalid path'); return; }
    const path = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    try {
      if (!(await stat(path)).isFile()) { res.writeHead(404).end('Not found'); return; }
      res.writeHead(200, { 'Content-Type': mime[extname(path)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
      if (req.method === 'HEAD') res.end();
      else {
        const stream = createReadStream(path);
        stream.on('error', () => res.destroy());
        stream.pipe(res);
      }
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') res.writeHead(404).end('Not found');
      else { console.error('Static file error:', error); res.writeHead(500).end('Server error'); }
    }
  });
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.isAlive === false) { socket.terminate(); continue; }
      socket.isAlive = false;
      socket.ping();
    }
  }, 25000);
  heartbeat.unref();
  wss.on('connection', (socket, req) => {
    socket.isAlive = true;
    socket.on('pong', () => { socket.isAlive = true; });
    socket.on('error', (error) => console.error('WebSocket error:', error.message));
    if (req.headers.origin && !originAllowed(req.headers.origin, req.headers.host)) {
      socket.close(1008, 'Origin not allowed');
      return;
    }
    let room;
    let roomId;
    let color;
    const joinTimeout = setTimeout(() => socket.close(1008, 'Join timeout'), 10000);
    socket.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); }
      catch { send(socket, { type: 'error', message: 'Invalid message.' }); return; }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
        send(socket, { type: 'error', message: 'Invalid message.' });
        return;
      }
      if (!room) {
        if (msg.type !== 'join' || typeof msg.room !== 'string') { socket.close(1008, 'Join required'); return; }
        room = rooms.get(msg.room);
        if (!room) { send(socket, { type: 'fatal', message: 'This room does not exist or has expired.' }); socket.close(); return; }
        if (msg.token && msg.token === room.tokens.w) color = 'w';
        else if (msg.token && msg.token === room.tokens.b) color = 'b';
        else if (!room.tokens.b) { color = 'b'; room.tokens.b = token(); }
        else { send(socket, { type: 'fatal', message: 'This room already has two players.' }); socket.close(); return; }
        clearTimeout(joinTimeout);
        clearTimeout(room.expiryTimer);
        room.expiryTimer = null;
        roomId = msg.room;
        if (room.sockets[color]) {
          room.clock.pause();
          room.sockets[color].close(4001, 'Connected elsewhere');
        }
        room.sockets[color] = socket;
        if (room.sockets.w?.readyState === WebSocket.OPEN && room.sockets.b?.readyState === WebSocket.OPEN && !room.chess.isGameOver()) room.clock.resume(room.chess.turn());
        send(socket, { type: 'joined', color, token: room.tokens[color] });
        broadcast(room);
        return;
      }
      if (room.sockets[color] !== socket) return;
      const error = (message) => send(socket, { type: 'error', message });
      const now = Date.now();
      if (room.clock.settle(now)) {
        broadcast(room);
        if (msg.type !== 'propose' && msg.type !== 'respond' && msg.type !== 'cancel') {
          error('The game ended on time. Request a new game to play again.');
          return;
        }
      }
      if (msg.type === 'move') {
        if (!room.sockets[other(color)] || room.sockets[other(color)].readyState !== WebSocket.OPEN) { error('Wait for the other player to connect.'); return; }
        if (room.proposal) { error('Resolve the pending request before moving.'); return; }
        if (room.chess.isGameOver()) { error('The game is over. Request a new game to play again.'); return; }
        if (room.chess.turn() !== color) { error('It is not your turn.'); return; }
        if (!/^[a-h][1-8]$/.test(msg.from) || !/^[a-h][1-8]$/.test(msg.to) || (msg.promotion !== undefined && !['q', 'r', 'b', 'n'].includes(msg.promotion))) { error('Invalid move.'); return; }
        try { room.chess.move({ from: msg.from, to: msg.to, promotion: msg.promotion }); }
        catch { error('That move is not legal.'); return; }
        room.clock.move(color, room.chess.turn(), room.chess.isGameOver(), now);
        broadcast(room);
      } else if (msg.type === 'propose') {
        if (!['undo', 'reset'].includes(msg.action)) { error('Invalid request.'); return; }
        if (!room.sockets[other(color)] || room.sockets[other(color)].readyState !== WebSocket.OPEN) { error('Wait for the other player to connect.'); return; }
        if (room.proposal) { error('A request is already pending.'); return; }
        if (msg.action === 'undo' && room.clock.flagged) { error('The game ended on time. Request a new game.'); return; }
        if (msg.action === 'undo' && !room.chess.history().length) { error('There is no move to undo.'); return; }
        room.proposal = { by: color, action: msg.action };
        broadcast(room);
      } else if (msg.type === 'respond') {
        if (!room.sockets[other(color)] || room.sockets[other(color)].readyState !== WebSocket.OPEN) { error('Wait for the other player to connect.'); return; }
        if (!room.proposal || room.proposal.by === color || typeof msg.accept !== 'boolean') { error('There is no request to respond to.'); return; }
        if (msg.accept) {
          if (room.proposal.action === 'undo') {
            room.chess.undo();
            room.clock.pause(now);
            if (!room.chess.isGameOver()) room.clock.resume(room.chess.turn(), now);
          } else {
            room.chess.reset();
            room.clock.reset();
          }
        }
        room.proposal = null;
        broadcast(room);
      } else if (msg.type === 'cancel') {
        if (!room.proposal || room.proposal.by !== color) { error('There is no request to cancel.'); return; }
        room.proposal = null;
        broadcast(room);
      } else error('Unknown action.');
    });
    socket.on('close', () => {
      clearTimeout(joinTimeout);
      if (room && color && room.sockets[color] === socket) {
        room.clock.pause();
        room.sockets[color] = null;
        room.proposal = null;
        if (!room.sockets.w && !room.sockets.b) scheduleExpiry(roomId, room);
        broadcast(room);
      }
    });
  });
  server.on('close', () => {
    clearInterval(heartbeat);
    for (const room of rooms.values()) {
      clearTimeout(room.clockTimer);
      clearTimeout(room.expiryTimer);
    }
  });
  return { server, wss };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const allowedOrigins = (process.env.CHESS_ALLOWED_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean);
  const { server } = createApp({ allowedOrigins });
  server.listen(port, '0.0.0.0', () => console.log(`slop-chess listening on port ${port}`));
}
