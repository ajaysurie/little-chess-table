// Stable piece identities across any position change (DESIGN.md 3.7). One diff explains a move, a
// capture, castling, en passant, a promotion, a take back, loading a position and a new game, so the
// same animation code serves all of them. Pure: no DOM, no chess.js.
import type { Square } from '../chess/types';
import { fileOf, rankOf, squareDistance2, squareName } from './geometry';
import type { PieceCode } from './types';

export interface TrackedPiece {
  id: string;
  code: PieceCode;
  square: Square;
}

/** square -> piece */
export type Placement = ReadonlyMap<Square, PieceCode>;

export interface TrackedState {
  pieces: readonly TrackedPiece[];
  /** the placement these pieces show, as a FEN board field */
  key: string;
  nextId: number;
}

export interface Movement {
  id: string;
  from: Square;
  to: Square;
  /** the piece before the change; differs from `code` on a promotion (or a take back of one) */
  fromCode: PieceCode;
  code: PieceCode;
}

export interface TrackResult {
  state: TrackedState;
  /** pieces that changed square or kind, keeping their ids */
  moved: Movement[];
  /** old pieces with no place in the new position: captured or cleared. `square` is where they were */
  removed: TrackedPiece[];
  /** new pieces with no match in the old position: new ids */
  added: TrackedPiece[];
}

const PIECE_LETTERS = 'pnbrqkPNBRQK';

/** The placement of a FEN (only its first field is read). Unknown characters are skipped. */
export function placementFromFen(fen: string): Map<Square, PieceCode> {
  const board = fen.trim().split(/\s+/)[0] ?? '';
  const out = new Map<Square, PieceCode>();
  const ranks = board.split('/');
  for (let i = 0; i < ranks.length && i < 8; i++) {
    const rank = 7 - i;
    let file = 0;
    for (const ch of ranks[i]) {
      if (ch >= '1' && ch <= '8') {
        file += Number(ch);
      } else if (PIECE_LETTERS.includes(ch)) {
        const sq = squareName(file, rank);
        if (sq) out.set(sq, `${ch === ch.toUpperCase() ? 'w' : 'b'}${ch.toLowerCase()}` as PieceCode);
        file += 1;
      }
    }
  }
  return out;
}

/** The FEN board field for a placement. */
export function placementKey(placement: Placement): string {
  const rows: string[] = [];
  for (let rank = 7; rank >= 0; rank--) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      const code = placement.get(squareName(file, rank)!);
      if (!code) {
        empty++;
        continue;
      }
      if (empty) row += String(empty);
      empty = 0;
      row += code[0] === 'w' ? code[1].toUpperCase() : code[1];
    }
    if (empty) row += String(empty);
    rows.push(row);
  }
  return rows.join('/');
}

function squareIndex(sq: Square): number {
  return rankOf(sq) * 8 + fileOf(sq);
}

/** Fresh identities for a placement, in board order (a1, b1, ... h8). */
export function initialTrack(placement: Placement, firstId = 1): TrackedState {
  const squares = [...placement.keys()].sort((a, b) => squareIndex(a) - squareIndex(b));
  let nextId = firstId;
  const pieces = squares.map((square) => ({ id: `p${nextId++}`, code: placement.get(square)!, square }));
  return { pieces, key: placementKey(placement), nextId };
}

/** a pawn and the piece it became (or the reverse, on a take back) */
function promotionPair(pawnSquare: Square, pieceSquare: Square, color: string): boolean {
  if (Math.abs(fileOf(pawnSquare) - fileOf(pieceSquare)) > 1) return false;
  const lastRank = color === 'w' ? 7 : 0;
  const sevenths = color === 'w' ? [6, 7] : [1, 0];
  return rankOf(pieceSquare) === lastRank && sevenths.includes(rankOf(pawnSquare));
}

/**
 * Diff the tracked pieces against a new placement.
 * 1. A square that holds the same piece keeps its id.
 * 2. The rest pair up by colour and kind, shortest distance first.
 * 3. A pawn that left the seventh rank pairs with a new piece on the last rank (promotion), and the
 *    reverse for a take back.
 * 4. Old pieces left over were removed (captured); new pieces left over were added.
 */
export function trackPieces(prev: TrackedState, next: Placement): TrackResult {
  const key = placementKey(next);
  let nextId = prev.nextId;
  const result: TrackedPiece[] = [];
  const moved: Movement[] = [];
  const oldRest: TrackedPiece[] = [];
  const claimed = new Set<Square>();

  for (const p of prev.pieces) {
    if (next.get(p.square) === p.code) {
      result.push(p);
      claimed.add(p.square);
    } else {
      oldRest.push(p);
    }
  }
  let newRest: { square: Square; code: PieceCode }[] = [];
  for (const [square, code] of next) if (!claimed.has(square)) newRest.push({ square, code });

  // pair same pieces by shortest distance; ties resolve in board order so the result is stable
  const pairs: { o: TrackedPiece; n: { square: Square; code: PieceCode }; d: number }[] = [];
  for (const o of oldRest) {
    for (const n of newRest) {
      if (n.code === o.code) pairs.push({ o, n, d: squareDistance2(o.square, n.square) });
    }
  }
  pairs.sort((a, b) => a.d - b.d || squareIndex(a.o.square) - squareIndex(b.o.square) || squareIndex(a.n.square) - squareIndex(b.n.square));
  const usedOld = new Set<string>();
  const usedNew = new Set<Square>();
  const match = (o: TrackedPiece, n: { square: Square; code: PieceCode }) => {
    usedOld.add(o.id);
    usedNew.add(n.square);
    result.push({ id: o.id, code: n.code, square: n.square });
    moved.push({ id: o.id, from: o.square, to: n.square, fromCode: o.code, code: n.code });
  };
  for (const { o, n } of pairs) {
    if (!usedOld.has(o.id) && !usedNew.has(n.square)) match(o, n);
  }

  // promotions and their take backs
  for (const o of oldRest) {
    if (usedOld.has(o.id)) continue;
    const color = o.code[0];
    const candidates = newRest
      .filter((n) => !usedNew.has(n.square) && n.code[0] === color && n.code !== o.code)
      .filter((n) =>
        o.code[1] === 'p'
          ? n.code[1] !== 'p' && n.code[1] !== 'k' && promotionPair(o.square, n.square, color)
          : n.code[1] === 'p' && o.code[1] !== 'k' && promotionPair(n.square, o.square, color),
      )
      .sort((a, b) => squareDistance2(o.square, a.square) - squareDistance2(o.square, b.square));
    if (candidates.length) match(o, candidates[0]);
  }

  const removed = oldRest.filter((o) => !usedOld.has(o.id));
  newRest = newRest.filter((n) => !usedNew.has(n.square)).sort((a, b) => squareIndex(a.square) - squareIndex(b.square));
  const added: TrackedPiece[] = newRest.map((n) => ({ id: `p${nextId++}`, code: n.code, square: n.square }));
  result.push(...added);

  // keep a stable order (by id number) so keyed lists do not shuffle
  result.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return { state: { pieces: result, key, nextId }, moved, removed, added };
}
