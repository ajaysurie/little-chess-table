// Thin wrapper over chess.js (DESIGN.md 9.2). Never passes raw input to move(): every move is
// chosen from the legal list, so nothing here throws on an illegal try.
import { Chess, SQUARES } from 'chess.js';
import type { Move } from 'chess.js';
import type { Color, PieceSymbol, Square } from './types';
import { PIECE_VALUE } from './types';

export { Chess, SQUARES };
export type { Move };

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

export interface UciParts {
  from: Square;
  to: Square;
  promotion?: PieceSymbol;
}

export function opposite(c: Color): Color {
  return c === 'w' ? 'b' : 'w';
}

/** Returns a chess.js instance, or null when the FEN does not load. */
export function tryLoad(fen: string): Chess | null {
  try {
    return new Chess(fen);
  } catch {
    return null;
  }
}

export function load(fen: string): Chess {
  return new Chess(fen);
}

export function isSquare(s: string): s is Square {
  return /^[a-h][1-8]$/.test(s);
}

export function fileIndex(sq: Square): number {
  return sq.charCodeAt(0) - 97;
}

/** 0 for rank 1 ... 7 for rank 8 */
export function rankIndex(sq: Square): number {
  return sq.charCodeAt(1) - 49;
}

export function squareAt(file: number, rank: number): Square | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return `${FILES[file]}${rank + 1}` as Square;
}

export function uciOf(m: { from: string; to: string; promotion?: string | undefined }): string {
  return `${m.from}${m.to}${m.promotion ?? ''}`;
}

export function parseUci(uci: string): UciParts | null {
  const m = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci);
  if (!m) return null;
  const parts: UciParts = { from: m[1] as Square, to: m[2] as Square };
  if (m[3]) parts.promotion = m[3] as PieceSymbol;
  return parts;
}

export function legalMoves(chess: Chess, square?: Square): Move[] {
  return square ? chess.moves({ verbose: true, square }) : chess.moves({ verbose: true });
}

/** The legal move matching from/to (and promotion when given). */
export function findMove(chess: Chess, from: Square, to: Square, promotion?: PieceSymbol): Move | undefined {
  const moves = chess.moves({ verbose: true, square: from });
  return moves.find((m) => m.to === to && (promotion ? m.promotion === promotion : !m.promotion || m.promotion === 'q'));
}

/** Plays a UCI move if it is legal. Returns the move, or null. Never throws. */
export function playUci(chess: Chess, uci: string): Move | null {
  const p = parseUci(uci);
  if (!p) return null;
  const legal = chess.moves({ verbose: true, square: p.from }).find(
    (m) => m.to === p.to && (p.promotion ? m.promotion === p.promotion : !m.promotion),
  );
  if (!legal) return null;
  return chess.move({ from: legal.from, to: legal.to, ...(legal.promotion ? { promotion: legal.promotion } : {}) });
}

/** SAN for a UCI move in a position, or the UCI string when it is not legal there. */
export function sanOf(fen: string, uci: string): string {
  const c = tryLoad(fen);
  if (!c) return uci;
  const m = playUci(c, uci);
  return m ? m.san : uci;
}

/** A pawn move from `from` to `to` would promote. */
export function isPromotion(chess: Chess, from: Square, to: Square): boolean {
  return chess.moves({ verbose: true, square: from }).some((m) => m.to === to && m.isPromotion());
}

/**
 * Swap the side to move and clear the en passant field (DESIGN.md 6.4, 9.7 trap 10).
 * Returns null while the side to move is in check: the swapped position would be illegal.
 */
export function flipTurn(fen: string): string | null {
  const c = tryLoad(fen);
  if (!c || c.inCheck()) return null;
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  const flipped = parts.join(' ');
  return tryLoad(flipped) ? flipped : null;
}

export function kingSquare(chess: Chess, color: Color): Square | null {
  const [sq] = chess.findPiece({ type: 'k', color });
  return sq ?? null;
}

/** Piece points for one side (pawn 1, knight 3, bishop 3, rook 5, queen 9). */
export function materialPoints(chess: Chess, color: Color): number {
  let total = 0;
  for (const row of chess.board()) {
    for (const p of row) {
      if (p && p.color === color && p.type !== 'k') total += PIECE_VALUE[p.type];
    }
  }
  return total;
}

/** First four FEN fields: placement, side, castling, en passant. Used as a cache and opening key. */
export function fenKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

/**
 * A position the app can play and the engine can search. chess.js accepts some positions that crash
 * Stockfish (the two kings side by side, or the side not to move in check), so every FEN that comes
 * from outside the game (a test hook, a saved game) passes this first: it loads in chess.js, each side
 * has exactly one king, the kings are not next to each other, no pawn stands on the first or last rank,
 * and the side not to move is not in check.
 */
export function isPlayableFen(fen: string): boolean {
  const chess = tryLoad(fen);
  if (!chess) return false;
  const white = chess.findPiece({ type: 'k', color: 'w' });
  const black = chess.findPiece({ type: 'k', color: 'b' });
  if (white.length !== 1 || black.length !== 1) return false;
  const [wk, bk] = [white[0], black[0]];
  if (Math.abs(fileIndex(wk) - fileIndex(bk)) <= 1 && Math.abs(rankIndex(wk) - rankIndex(bk)) <= 1) return false;
  for (const row of chess.board()) {
    for (const p of row) if (p && p.type === 'p' && (p.square[1] === '1' || p.square[1] === '8')) return false;
  }
  const mover = chess.turn();
  const idle = mover === 'w' ? bk : wk;
  return !chess.isAttacked(idle, mover);
}

/** The game is over in this position: checkmate, stalemate, or a rule draw. */
export function gameResult(chess: Chess): 'checkmate' | 'stalemate' | 'draw' | null {
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  if (chess.isDraw()) return 'draw';
  return null;
}
