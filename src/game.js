import { Chess } from 'chess.js';

export class Game {
  constructor() {
    this.chess = new Chess();
    this.selected = null;
    this.legal = [];
  }

  select(square) {
    const piece = this.chess.get(square);
    if (piece?.color === this.chess.turn()) {
      this.selected = square;
      this.legal = this.chess.moves({ square, verbose: true });
      return 'selected';
    }
    return 'ignored';
  }

  choose(square) {
    if (this.selected === square) {
      this.clearSelection();
      return 'cleared';
    }
    const move = this.legal.find((candidate) => candidate.to === square);
    if (move) return move.flags.includes('p') ? 'promotion' : 'move';
    return this.select(square);
  }

  move(to, promotion = 'q') {
    const move = this.chess.move({ from: this.selected, to, promotion });
    this.clearSelection();
    return move;
  }

  clearSelection() {
    this.selected = null;
    this.legal = [];
  }

  undo() {
    this.clearSelection();
    return this.chess.undo();
  }

  reset() {
    this.chess.reset();
    this.clearSelection();
  }
}

export function squareToWorld(square) {
  return [square.charCodeAt(0) - 97 - 3.5, 3.5 - (Number(square[1]) - 1)];
}

export function worldToSquare(x, z) {
  const file = Math.floor(x + 4);
  const rank = 7 - Math.floor(z + 4);
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return String.fromCharCode(97 + file) + (rank + 1);
}

export function capturedPieces(chess) {
  const captured = { w: [], b: [] };
  for (const move of chess.history({ verbose: true })) {
    if (move.captured) captured[move.color].push({ type: move.captured, color: move.color === 'w' ? 'b' : 'w' });
  }
  return captured;
}

export function materialScore(chess) {
  const values = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  const captured = capturedPieces(chess);
  const totals = Object.fromEntries(['w', 'b'].map((color) => [
    color, captured[color].reduce((sum, piece) => sum + values[piece.type], 0),
  ]));
  const material = { w: 0, b: 0 };
  for (const piece of chess.board().flat()) {
    if (piece && piece.type !== 'k') material[piece.color] += values[piece.type];
  }
  return { totals, advantage: material.w - material.b };
}

export function capturedWorldPosition(color, index) {
  const side = color === 'b' ? 1 : -1;
  return [side * (5.02 + Math.floor(index / 8) * .8), side * (3.15 - (index % 8) * .9)];
}

export function checkedKing(chess) {
  if (!chess.isCheck()) return null;
  return chess.board().flat().find((piece) => piece?.type === 'k' && piece.color === chess.turn())?.square ?? null;
}

export function moveSound(chess, previousMoves) {
  const moves = chess.history();
  if (moves.length !== previousMoves.length + 1 || !previousMoves.every((move, index) => move === moves[index])) return null;
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isCheck()) return 'check';
  return chess.history({ verbose: true }).at(-1).captured ? 'capture' : 'move';
}
