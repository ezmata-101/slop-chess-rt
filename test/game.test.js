import test from 'node:test';
import assert from 'node:assert/strict';
import { capturedPieces, capturedWorldPosition, checkedKing, Game, materialScore, moveSound, squareToWorld, worldToSquare } from '../src/game.js';

test('selection only permits legal moves for the side to move', () => {
  const game = new Game();
  assert.equal(game.choose('e7'), 'ignored');
  assert.equal(game.choose('e2'), 'selected');
  assert.equal(game.choose('e5'), 'ignored');
  assert.equal(game.choose('e4'), 'move');
  game.move('e4');
  assert.equal(game.chess.turn(), 'b');
  assert.equal(game.choose('e2'), 'ignored');
  assert.equal(game.choose('e7'), 'selected');
  assert.equal(game.choose('e5'), 'move');
  game.move('e5');
  assert.deepEqual(game.chess.history(), ['e4', 'e5']);
  game.undo();
  assert.equal(game.chess.turn(), 'b');
  game.reset();
  assert.equal(game.chess.history().length, 0);
});

test('promotion offers a choice and applies the chosen piece', () => {
  const game = new Game();
  game.chess.load('7k/P7/8/8/8/8/8/7K w - - 0 1');
  game.choose('a7');
  assert.equal(game.choose('a8'), 'promotion');
  game.move('a8', 'n');
  assert.equal(game.chess.get('a8').type, 'n');
});

test('square and world coordinates round-trip at board centers and reject the outside', () => {
  for (const square of ['a1', 'h1', 'a8', 'h8', 'e4']) {
    assert.equal(worldToSquare(...squareToWorld(square)), square);
  }
  assert.equal(worldToSquare(4, 0), null);
  assert.equal(worldToSquare(0, -4.01), null);
});

test('checkmate is recognized after legal play', () => {
  const game = new Game();
  for (const [from, to] of [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']]) {
    game.choose(from);
    assert.equal(game.choose(to), 'move');
    game.move(to);
  }
  assert.equal(game.chess.isCheckmate(), true);
  assert.equal(checkedKing(game.chess), 'e1');
  assert.equal(moveSound(game.chess, ['f3', 'e5', 'g4']), 'checkmate');
});

test('captured pieces follow the capturing side and undo and reset', () => {
  const game = new Game();
  for (const move of ['e4', 'd5', 'exd5', 'Qxd5']) game.chess.move(move);
  assert.deepEqual(capturedPieces(game.chess), {
    w: [{ color: 'b', type: 'p' }],
    b: [{ color: 'w', type: 'p' }],
  });
  const reconnected = new Game();
  reconnected.chess.loadPgn(game.chess.pgn());
  assert.deepEqual(capturedPieces(reconnected.chess), capturedPieces(game.chess));
  game.undo();
  assert.deepEqual(capturedPieces(game.chess).b, []);
  game.reset();
  assert.deepEqual(capturedPieces(game.chess), { w: [], b: [] });
  assert.ok(capturedWorldPosition('b', 0)[0] > 4.53);
  assert.ok(capturedWorldPosition('w', 0)[0] < -4.53);
  assert.ok(capturedWorldPosition('b', 0)[1] > 3);
  assert.ok(capturedWorldPosition('w', 0)[1] < -3);
  assert.ok(capturedWorldPosition('b', 1)[1] < capturedWorldPosition('b', 0)[1]);
  assert.ok(capturedWorldPosition('w', 1)[1] > capturedWorldPosition('w', 0)[1]);
  assert.ok(capturedWorldPosition('b', 8)[0] > capturedWorldPosition('b', 0)[0]);
  assert.ok(capturedWorldPosition('w', 8)[0] < capturedWorldPosition('w', 0)[0]);
  assert.equal(capturedWorldPosition('b', 8)[1], capturedWorldPosition('b', 0)[1]);
  assert.equal(capturedWorldPosition('w', 8)[1], capturedWorldPosition('w', 0)[1]);
  for (const color of ['w', 'b']) {
    const positions = Array.from({ length: 15 }, (_, index) => capturedWorldPosition(color, index));
    for (let i = 0; i < positions.length; i++) {
      assert.ok(Math.abs(positions[i][0]) > 4.53 + .34);
      assert.ok(Math.abs(positions[i][1]) < 4);
      for (let j = 0; j < i; j++) assert.ok(Math.hypot(positions[i][0] - positions[j][0], positions[i][1] - positions[j][1]) > .68);
    }
  }
});

test('captures include en passant and captured promoted pieces', () => {
  const game = new Game();
  for (const move of ['e4', 'a6', 'e5', 'd5', 'exd6']) game.chess.move(move);
  assert.deepEqual(capturedPieces(game.chess).w, [{ color: 'b', type: 'p' }]);
  assert.deepEqual(materialScore(game.chess), { totals: { w: 1, b: 0 }, advantage: 1 });
  game.chess.load('1r6/P1k5/8/8/8/8/8/7K w - - 0 1');
  game.chess.move({ from: 'a7', to: 'b8', promotion: 'n' });
  game.chess.move({ from: 'c7', to: 'b8' });
  assert.deepEqual(capturedPieces(game.chess), {
    w: [{ color: 'b', type: 'r' }],
    b: [{ color: 'w', type: 'n' }],
  });
  assert.deepEqual(materialScore(game.chess), { totals: { w: 5, b: 3 }, advantage: 0 });
});

test('check and move sounds only describe a single new move', () => {
  const game = new Game();
  game.chess.load('4k3/8/8/8/8/8/R7/4K3 w - - 0 1');
  game.chess.move('Ra8+');
  assert.equal(checkedKing(game.chess), 'e8');
  assert.equal(moveSound(game.chess, []), 'check');
  assert.equal(moveSound(game.chess, ['Ra8+']), null);
  assert.equal(moveSound(game.chess, ['different']), null);
  game.undo();
  assert.equal(checkedKing(game.chess), null);
  game.reset();
  game.chess.move('e4');
  assert.equal(moveSound(game.chess, []), 'move');
  game.chess.move('d5');
  game.chess.move('exd5');
  assert.equal(moveSound(game.chess, ['e4', 'd5']), 'capture');
  assert.equal(moveSound(game.chess, []), null);
});
