import './style.css';
import './layout.css';
import { capturedPieces, checkedKing, Game, moveSound } from './game.js';
import { createLight, defaultLights, MAX_LIGHTS } from './lights.js';
import { OnlineGame, resolveMultiplayerServer } from './online.js';
import { Renderer } from './renderer.js';
import { readScene, saveScene } from './scene-settings.js';
import { SoundEffects } from './sound.js';

const game = new Game();
const lights = defaultLights();
const sound = new SoundEffects(window.AudioContext || window.webkitAudioContext);
const $ = (selector) => document.querySelector(selector);
const symbols = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};
let renderer;
let promotionTo = null;
let online = null;
let previousMoves = [];
let awaitingOnlineSnapshot = false;
let proposalWasPresent = false;
const room = new URL(location.href).searchParams.get('room');
let multiplayerServer = null;
let multiplayerUnavailable = '';
try {
  multiplayerServer = resolveMultiplayerServer(
    (import.meta.env.VITE_MULTIPLAYER_URL || '').trim(),
    location.origin,
    import.meta.env.VITE_STATIC_ONLY === 'true',
  );
  if (!multiplayerServer) multiplayerUnavailable = room
    ? 'Online invitations require a configured multiplayer server.'
    : 'This deployment supports on-device play only.';
} catch (error) {
  console.error('Multiplayer configuration error:', error);
  multiplayerUnavailable = error.message;
}

function setPanelOpen(open) {
  const panel = $('#game-panel');
  const toggle = $('#panel-toggle');
  panel.hidden = !open;
  $('.layout').classList.toggle('panel-hidden', !open);
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Hide controls' : 'Show controls');
  toggle.title = open ? 'Hide controls' : 'Show controls';
}

$('#panel-toggle').addEventListener('click', () => setPanelOpen($('#game-panel').hidden));

function choose(square) {
  if (game.chess.isGameOver() || promotionTo || (online?.room && !online.canMove())) return;
  const action = game.choose(square);
  if (action === 'move') makeMove(square);
  if (action === 'promotion') {
    promotionTo = square;
    $('#promotion-dialog').showModal();
  }
  update();
}

function makeMove(square, promotion) {
  if (online?.room) {
    if (online.canMove()) online.send({ type: 'move', from: game.selected, to: square, promotion });
  } else game.move(square, promotion);
}

function onlineChange(event) {
  if ((event === 'state' || event === 'close') && promotionTo) {
    promotionTo = null;
    $('#promotion-dialog').close();
  }
  if (event === 'joined') awaitingOnlineSnapshot = true;
  const silent = event === 'state' && awaitingOnlineSnapshot;
  if (silent) awaitingOnlineSnapshot = false;
  update({ silent });
}

function status() {
  const chess = game.chess;
  const side = chess.turn() === 'w' ? 'White' : 'Black';
  if (chess.isCheckmate()) return `Checkmate — ${side === 'White' ? 'Black' : 'White'} wins.`;
  if (chess.isStalemate()) return 'Draw by stalemate.';
  if (chess.isThreefoldRepetition()) return 'Draw by threefold repetition.';
  if (chess.isInsufficientMaterial()) return 'Draw by insufficient material.';
  if (chess.isDraw()) return 'Draw by the fifty-move rule.';
  if (chess.isCheck()) return `${side} is in check.`;
  return `${side} to move${game.selected ? ' — choose a destination.' : ''}`;
}

function update({ silent = false } = {}) {
  const chess = game.chess;
  const soundKind = moveSound(chess, previousMoves);
  previousMoves = chess.history();
  if (!silent && soundKind) void sound.play(soundKind);
  const isOnline = Boolean(online?.room);
  const bothPresent = isOnline && online.connected && online.presence.w && online.presence.b;
  const canRequest = bothPresent && !online.awaiting && !online.proposal;
  $('#game-mode').textContent = isOnline ? 'ONLINE GAME' : 'LOCAL GAME';
  $('#create-room').hidden = isOnline;
  $('#room-controls').hidden = !isOnline;
  if (isOnline) {
    $('#invite-link').value = location.href;
    $('#online-status').textContent = online.message || (!online.connected ? 'Connecting…' : !bothPresent
      ? `You are ${online.color === 'w' ? 'White' : 'Black'}. Waiting for the other player.`
      : `You are ${online.color === 'w' ? 'White' : 'Black'}. Both players connected.`);
  } else $('#online-status').textContent = multiplayerUnavailable || 'Play on this device.';
  if (!isOnline && multiplayerUnavailable) $('#create-room').disabled = true;
  const proposal = isOnline ? online.proposal : null;
  const incomingProposal = proposal && proposal.by !== online.color;
  const newIncomingProposal = incomingProposal && !proposalWasPresent;
  if (newIncomingProposal) setPanelOpen(true);
  proposalWasPresent = Boolean(proposal);
  $('#proposal').hidden = !proposal;
  if (proposal) {
    const mine = proposal.by === online.color;
    $('#proposal-message').textContent = `${mine ? 'You requested' : 'Your opponent requests'} ${proposal.action === 'undo' ? 'an undo' : 'a new game'}.`;
    $('#proposal-accept').hidden = mine;
    $('#proposal-decline').hidden = mine;
    $('#proposal-cancel').hidden = !mine;
    for (const id of ['proposal-accept', 'proposal-decline', 'proposal-cancel']) $(`#${id}`).disabled = online.awaiting || !online.connected;
    if (newIncomingProposal) $('#proposal').scrollIntoView({ block: 'nearest' });
  }
  const gameStatus = status();
  $('#game-status').textContent = gameStatus;
  const connectionStatus = isOnline && !online.connected ? (online.stopped ? ' · Connection closed' : ' · Reconnecting') : isOnline && !bothPresent ? ' · Waiting for opponent' : '';
  const proposalStatus = incomingProposal ? ` · ${proposal.action === 'undo' ? 'Undo' : 'New game'} requested` : '';
  $('#board-status').textContent = gameStatus + connectionStatus + proposalStatus;
  const checkedSquare = checkedKing(chess);
  const banner = $('#check-banner');
  banner.hidden = !checkedSquare;
  if (checkedSquare) {
    const side = chess.turn() === 'w' ? 'White' : 'Black';
    banner.textContent = chess.isCheckmate() ? `CHECKMATE · ${side === 'White' ? 'BLACK' : 'WHITE'} WINS` : `CHECK · ${side.toUpperCase()} KING`;
  }
  $('#white-player').classList.toggle('active', chess.turn() === 'w' && !chess.isGameOver());
  $('#black-player').classList.toggle('active', chess.turn() === 'b' && !chess.isGameOver());
  $('#white-player .turn-indicator').textContent = isOnline && online.color !== 'w' ? 'TO MOVE' : 'YOUR TURN';
  $('#black-player .turn-indicator').textContent = isOnline && online.color !== 'b' ? 'TO MOVE' : 'YOUR TURN';
  const captured = capturedPieces(chess);
  for (const [color, name] of [['w', 'white'], ['b', 'black']]) {
    const display = $(`#captured-by-${name}`);
    display.textContent = captured[color].map((piece) => symbols[piece.color][piece.type]).join(' ') || '—';
    const descriptions = captured[color].map((piece) => `${piece.color === 'w' ? 'white' : 'black'} ${{ p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen' }[piece.type]}`);
    display.setAttribute('aria-label', descriptions.length ? `${name} captured ${descriptions.join(', ')}` : `${name} has captured no pieces`);
  }
  const history = chess.history();
  $('#undo').disabled = history.length === 0 || (isOnline && !canRequest);
  $('#reset').disabled = isOnline && !canRequest;
  $('#move-count').textContent = String(Math.ceil(history.length / 2)).padStart(2, '0');
  const moves = $('#moves');
  moves.replaceChildren();
  if (!history.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-moves';
    empty.textContent = 'No moves yet.';
    moves.append(empty);
  } else {
    for (let i = 0; i < history.length; i += 2) {
      const row = document.createElement('div');
      row.className = 'move-row';
      for (const text of [`${Math.floor(i / 2) + 1}.`, history[i], history[i + 1] || '']) {
        const item = document.createElement('span');
        item.textContent = text;
        if (row.children.length === 0) item.className = 'move-number';
        row.append(item);
      }
      moves.append(row);
    }
    moves.scrollTop = moves.scrollHeight;
  }
  const grid = $('#board-grid');
  grid.replaceChildren();
  for (let rank = 8; rank >= 1; rank--) {
    for (let file = 0; file < 8; file++) {
      const square = String.fromCharCode(97 + file) + rank;
      const piece = chess.get(square);
      const button = document.createElement('button');
      button.type = 'button';
      button.classList.toggle('dark', (file + rank) % 2 === 0);
      button.classList.toggle('selected', game.selected === square);
      button.classList.toggle('legal', game.legal.some((move) => move.to === square));
      button.classList.toggle('in-check', checkedSquare === square);
      button.textContent = piece ? symbols[piece.color][piece.type] : '';
      const pieceName = piece ? `${piece.color === 'w' ? 'white' : 'black'} ${{ p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king' }[piece.type]}` : 'empty';
      button.setAttribute('aria-label', `${square}, ${pieceName}${checkedSquare === square ? ', in check' : ''}${game.legal.some((move) => move.to === square) ? ', legal destination' : ''}`);
      button.dataset.square = square;
      button.addEventListener('click', () => {
        choose(square);
        grid.querySelector(`[data-square="${square}"]`)?.focus();
      });
      grid.append(button);
    }
  }
  renderer?.draw();
}

try {
  renderer = new Renderer($('#scene'), game, choose, lights);
  renderer.debugOverlay = $('#render-stats');
} catch (error) {
  console.error(error);
  $('#render-error').textContent = `Unable to start the renderer: ${error.message} You can still play using the keyboard board in Controls.`;
  $('#render-error').hidden = false;
  $('.accessible-board').open = true;
}

const soundToggle = $('#sound-toggle');
if (!sound.AudioContextClass) {
  soundToggle.disabled = true;
  soundToggle.textContent = 'Sound unavailable';
  soundToggle.setAttribute('aria-pressed', 'false');
}
soundToggle.addEventListener('click', () => {
  sound.enabled = !sound.enabled;
  soundToggle.textContent = sound.enabled ? '♪ Sound on' : '♪ Sound off';
  soundToggle.setAttribute('aria-pressed', String(sound.enabled));
  if (sound.enabled) void sound.unlock();
});
document.addEventListener('pointerdown', () => { void sound.unlock(); }, { once: true });
document.addEventListener('keydown', () => { void sound.unlock(); }, { once: true });

$('#undo').addEventListener('click', () => {
  if (online?.room) online.send({ type: 'propose', action: 'undo' });
  else { game.undo(); update(); }
});
$('#reset').addEventListener('click', () => {
  if (online?.room) online.send({ type: 'propose', action: 'reset' });
  else { game.reset(); update(); }
});
$('#promotion-dialog').addEventListener('close', (event) => {
  const choice = event.currentTarget.returnValue;
  if (promotionTo && ['q', 'r', 'b', 'n'].includes(choice)) makeMove(promotionTo, choice);
  promotionTo = null;
  event.currentTarget.returnValue = '';
  update();
});
$('#create-room').addEventListener('click', async () => {
  $('#create-room').disabled = true;
  online = new OnlineGame(game, onlineChange, multiplayerServer);
  try { await online.create(); }
  catch (error) {
    console.error('Unable to create online game:', error);
    $('#online-status').textContent = `Unable to create online game: ${error.message}`;
    online = null;
  } finally { $('#create-room').disabled = false; }
});
$('#copy-invite').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#invite-link').value);
    online.message = 'Invite link copied. Share it with your opponent.';
  } catch {
    $('#invite-link').select();
    online.message = 'Copy unavailable. Select and copy the invite link above.';
  }
  update();
});
$('#leave-room').addEventListener('click', () => online?.leave());
$('#proposal-accept').addEventListener('click', () => online?.send({ type: 'respond', accept: true }));
$('#proposal-decline').addEventListener('click', () => online?.send({ type: 'respond', accept: false }));
$('#proposal-cancel').addEventListener('click', () => online?.send({ type: 'cancel' }));
function renderLights(openIndex = 0) {
  const container = $('#lights');
  container.replaceChildren();
  lights.forEach((light, index) => {
    const card = document.createElement('details');
    card.className = 'light-card';
    card.open = index === openIndex;
    card.dataset.index = index;
    card.innerHTML = `
      <summary><span><span class="light-swatch"></span> Light ${index + 1}</span><span class="light-state"></span></summary>
      <div class="light-controls">
        <label class="light-color" for="light-${index}-color">Color <input id="light-${index}-color" data-property="color" type="color" value="${light.color}" /></label>
        <label for="light-${index}-x">Left / right (X) <output>${light.x}</output></label>
        <input id="light-${index}-x" data-property="x" type="range" min="-12" max="12" step=".5" value="${light.x}" />
        <label for="light-${index}-y">Height (Y) <output>${light.y}</output></label>
        <input id="light-${index}-y" data-property="y" type="range" min="2" max="16" step=".5" value="${light.y}" />
        <label for="light-${index}-z">Front / back (Z) <output>${light.z}</output></label>
        <input id="light-${index}-z" data-property="z" type="range" min="-12" max="12" step=".5" value="${light.z}" />
        <label for="light-${index}-intensity">Intensity <output>${light.intensity}%</output></label>
        <input id="light-${index}-intensity" data-property="intensity" type="range" min="0" max="150" value="${light.intensity}" />
        <label class="check-label"><input data-property="enabled" type="checkbox" ${light.enabled ? 'checked' : ''} /> Enabled</label>
        <label class="check-label"><input data-property="shadows" type="checkbox" ${light.shadows ? 'checked' : ''} /> Ray-traced shadows</label>
        <button class="remove-light text-button" type="button" aria-label="Remove light ${index + 1}">Remove light ×</button>
      </div>`;
    card.querySelector('.light-swatch').style.backgroundColor = light.color;
    card.querySelector('.light-state').textContent = light.enabled ? 'ON' : 'OFF';
    container.append(card);
  });
  $('#light-count').textContent = `${lights.length} / ${MAX_LIGHTS}`;
  $('#add-light').disabled = lights.length >= MAX_LIGHTS;
}

$('#lights').addEventListener('input', (event) => {
  const input = event.target;
  const card = input.closest('.light-card');
  const property = input.dataset.property;
  if (!card || !property) return;
  const light = lights[Number(card.dataset.index)];
  light[property] = input.type === 'checkbox' ? input.checked : input.type === 'color' ? input.value : Number(input.value);
  if (input.type === 'range') {
    card.querySelector(`label[for="${input.id}"] output`).textContent = `${input.value}${property === 'intensity' ? '%' : ''}`;
  }
  card.querySelector('.light-swatch').style.backgroundColor = light.color;
  card.querySelector('.light-state').textContent = light.enabled ? 'ON' : 'OFF';
  renderer?.draw();
});
$('#lights').addEventListener('click', (event) => {
  const button = event.target.closest('.remove-light');
  if (!button) return;
  lights.splice(Number(button.closest('.light-card').dataset.index), 1);
  renderLights(-1);
  renderer?.draw();
});
$('#add-light').addEventListener('click', () => {
  if (lights.length >= MAX_LIGHTS) return;
  lights.push(createLight());
  renderLights(lights.length - 1);
  renderer?.draw();
});
$('#reset-lights').addEventListener('click', () => {
  lights.splice(0, lights.length, ...defaultLights());
  renderLights();
  renderer?.draw();
});
$('#quality').addEventListener('change', (event) => {
  if (renderer) { renderer.quality = Number(event.target.value); renderer.draw(); }
});
$('#camera-mode').addEventListener('change', (event) => renderer?.setCameraMode(event.target.value));
$('#debug-mode').addEventListener('change', (event) => {
  if (renderer) { renderer.debugMode = Number(event.target.value); renderer.draw(); }
});
$('#show-render-stats').addEventListener('change', (event) => {
  $('#render-stats').hidden = !event.target.checked;
  renderer?.draw();
});
$('#camera-reset').addEventListener('click', () => renderer?.resetCamera());
$('#zoom-in').addEventListener('click', () => renderer?.zoom(.85));
$('#zoom-out').addEventListener('click', () => renderer?.zoom(1 / .85));

function restoreScene() {
  try {
    const scene = readScene(localStorage);
    if (!scene) {
      $('#load-scene').disabled = true;
      return;
    }
    lights.splice(0, lights.length, ...scene.lights);
    if (renderer) {
      renderer.azimuth = scene.camera.azimuth;
      renderer.elevation = scene.camera.elevation;
      renderer.distance = scene.camera.distance;
      renderer.draw();
    }
    renderLights();
    $('#load-scene').disabled = false;
    $('#scene-save-status').textContent = 'Saved scene restored from this browser.';
  } catch (error) {
    console.error('Unable to load saved scene:', error);
    $('#scene-save-status').textContent = `Unable to load saved scene: ${error.message}`;
  }
}

$('#save-scene').disabled = !renderer;
$('#save-scene').addEventListener('click', () => {
  try {
    saveScene(localStorage, lights, renderer);
    $('#load-scene').disabled = false;
    $('#scene-save-status').textContent = 'Scene saved on this browser.';
  } catch (error) {
    console.error('Unable to save scene:', error);
    $('#scene-save-status').textContent = `Unable to save scene: ${error.message}`;
  }
});
$('#load-scene').addEventListener('click', restoreScene);

const fullscreenButton = $('#fullscreen-toggle');
const fullscreenStatus = $('#fullscreen-status');
const canvasWrap = $('#canvas-wrap');
let viewportFullscreen = false;
let previousOverflow = '';
function updateFullscreenButton() {
  const active = viewportFullscreen || document.fullscreenElement === canvasWrap;
  const label = active ? 'Exit fullscreen' : 'Enter fullscreen';
  fullscreenButton.setAttribute('aria-label', label);
  fullscreenButton.setAttribute('aria-pressed', String(active));
  fullscreenButton.title = label;
}
function setViewportFullscreen(active) {
  viewportFullscreen = active;
  canvasWrap.classList.toggle('viewport-fullscreen', active);
  if (active) {
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  } else {
    document.body.style.overflow = previousOverflow;
    fullscreenStatus.hidden = true;
  }
  updateFullscreenButton();
}
fullscreenButton.addEventListener('click', async () => {
  fullscreenStatus.hidden = true;
  if (viewportFullscreen) {
    setViewportFullscreen(false);
    return;
  }
  if (!document.fullscreenEnabled || !canvasWrap.requestFullscreen) {
    setViewportFullscreen(true);
    fullscreenStatus.textContent = 'Native fullscreen is unavailable; the board fills the browser window instead.';
    fullscreenStatus.hidden = false;
    return;
  }
  try {
    if (document.fullscreenElement === canvasWrap) await document.exitFullscreen();
    else await canvasWrap.requestFullscreen();
  } catch (error) {
    console.error('Unable to change fullscreen mode:', error);
    if (!document.fullscreenElement) {
      setViewportFullscreen(true);
      fullscreenStatus.textContent = 'Native fullscreen was denied; the board fills the browser window instead.';
    } else fullscreenStatus.textContent = `Unable to exit fullscreen: ${error.message}`;
    fullscreenStatus.hidden = false;
  }
});
document.addEventListener('fullscreenchange', updateFullscreenButton);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && viewportFullscreen) setViewportFullscreen(false);
});

renderLights();
restoreScene();
update();
if (room && multiplayerServer) {
  online = new OnlineGame(game, onlineChange, multiplayerServer);
  online.join(room);
}
