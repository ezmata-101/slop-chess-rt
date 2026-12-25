export function resolveMultiplayerServer(serverUrl, pageOrigin, staticOnly) {
  if (!serverUrl && staticOnly) return null;
  let url;
  try { url = new URL(serverUrl || pageOrigin); }
  catch { throw new Error('Invalid multiplayer server URL. Use an HTTP or HTTPS origin.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Invalid multiplayer server URL. Use an HTTP or HTTPS origin without a path.');
  }
  if (new URL(pageOrigin).protocol === 'https:' && url.protocol !== 'https:') {
    throw new Error('Multiplayer requires an HTTPS server when this page uses HTTPS.');
  }
  return url.origin;
}

export class OnlineGame {
  constructor(game, onChange, serverUrl = location.origin) {
    this.game = game;
    this.onChange = onChange;
    this.serverUrl = serverUrl;
    this.room = null;
    this.color = null;
    this.socket = null;
    this.connected = false;
    this.presence = { w: false, b: false };
    this.proposal = null;
    this.clock = null;
    this.clockReceivedAt = 0;
    this.awaiting = false;
    this.message = '';
    this.stopped = false;
  }

  async create(control) {
    const response = await fetch(new URL('/api/rooms', this.serverUrl), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(control) });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(body?.error || `Could not create a room (HTTP ${response.status}).`);
    }
    const data = await response.json();
    this.room = data.room;
    sessionStorage.setItem(`stillpoint:${this.room}`, data.token);
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.room);
    url.hash = '';
    history.replaceState(null, '', url);
    this.connect();
  }

  join(room) {
    this.room = room;
    this.connect();
  }

  connect() {
    this.connected = false;
    this.message = 'Connecting to the game…';
    this.onChange();
    const url = new URL('/ws', this.serverUrl);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ type: 'join', room: this.room, token: sessionStorage.getItem(`stillpoint:${this.room}`) }));
    });
    socket.addEventListener('message', (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'joined') {
        this.color = data.color;
        sessionStorage.setItem(`stillpoint:${this.room}`, data.token);
        this.connected = true;
        this.message = '';
      } else if (data.type === 'state') {
        this.game.chess.reset();
        if (data.pgn) this.game.chess.loadPgn(data.pgn);
        this.game.clearSelection();
        this.presence = data.presence;
        this.proposal = data.proposal;
        this.clock = data.clock;
        this.clockReceivedAt = Date.now();
        this.awaiting = false;
        this.message = '';
      } else if (data.type === 'error') {
        this.awaiting = false;
        this.message = data.message;
      } else if (data.type === 'fatal') {
        this.stopped = true;
        this.message = data.message;
      }
      this.onChange(data.type);
    });
    socket.addEventListener('close', (event) => {
      this.connected = false;
      this.awaiting = false;
      this.presence = { w: false, b: false };
      if (this.clock?.running) {
        this.clock.remaining[this.clock.running] = Math.max(0, this.clock.remaining[this.clock.running] - Math.max(0, Date.now() - this.clockReceivedAt));
        this.clock.running = null;
      }
      this.game.clearSelection();
      if (event.code === 4001) {
        this.stopped = true;
        this.message = 'This seat was opened in another tab.';
      } else if (event.code === 1008) {
        this.stopped = true;
        this.message = event.reason || 'The game server rejected the connection.';
      } else if (!this.stopped) {
        this.message = 'Connection lost. Reconnecting…';
        setTimeout(() => { if (!this.stopped) this.connect(); }, 1500);
      }
      this.onChange('close');
    });
    socket.addEventListener('error', () => {
      this.message = 'Could not connect to the game server.';
      this.onChange();
    });
  }

  send(message) {
    if (!this.connected || this.awaiting || this.socket.readyState !== WebSocket.OPEN) return false;
    this.awaiting = true;
    this.socket.send(JSON.stringify(message));
    this.onChange();
    return true;
  }

  canMove() {
    return this.connected && this.presence.w && this.presence.b && !this.awaiting && !this.proposal && !this.clock?.flagged && this.game.chess.turn() === this.color;
  }

  leave() {
    this.stopped = true;
    this.socket?.close();
    const url = new URL(location.href);
    url.searchParams.delete('room');
    location.assign(url);
  }
}
