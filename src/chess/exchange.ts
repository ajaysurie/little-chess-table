// The exchange calculation (DESIGN.md 6.4). Built on legal moves only, so pins, a king that
// cannot take a guarded piece, and batteries need no special cases.
import type { Chess, Move } from 'chess.js';
import type { Color, PieceSymbol, Square, Threat, ThreatKind } from './types';
import { PIECE_VALUE } from './types';
import { flipTurn, tryLoad } from './rules';

/** Value won by a capture, counting a promotion as the new piece minus the pawn. */
function captureValue(m: Move): number {
  let won = m.captured ? PIECE_VALUE[m.captured] : 0;
  if (m.promotion) won += PIECE_VALUE[m.promotion] - 1;
  return won;
}

/** Legal captures onto `square` by the side to move, cheapest capturing piece first. No en passant. */
export function capturesOnto(chess: Chess, square: Square): Move[] {
  const side = chess.turn();
  const target = chess.get(square);
  if (!target || target.color === side) return [];
  const out: Move[] = [];
  for (const from of chess.attackers(square, side)) {
    for (const m of chess.moves({ verbose: true, square: from })) {
      if (m.to !== square || !m.isCapture() || m.isEnPassant()) continue;
      // keep only the queen promotion: it is always the best recapture
      if (m.promotion && m.promotion !== 'q') continue;
      out.push(m);
    }
  }
  out.sort((a, b) => PIECE_VALUE[a.piece] - PIECE_VALUE[b.piece]);
  return out;
}

/** What the side to move wins by capturing on `square` with best play from both sides (>= 0). */
export function exchange(chess: Chess, square: Square): number {
  const caps = capturesOnto(chess, square);
  if (caps.length === 0) return 0;
  const m = caps[0];
  const won = captureValue(m);
  chess.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
  const reply = exchange(chess, square);
  chess.undo();
  return Math.max(0, won - reply);
}

/** gain(position, capture m) = value captured (+ promotion) - what the other side wins back. */
export function captureGain(chess: Chess, m: Move): number {
  const won = captureValue(m);
  chess.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
  const back = exchange(chess, m.to);
  chess.undo();
  return won - back;
}

function classify(gain: number, full: number, attacker: PieceSymbol, victim: PieceSymbol): ThreatKind {
  if (gain >= full) return 'free';
  if (PIECE_VALUE[attacker] < PIECE_VALUE[victim]) return 'bullied';
  return 'outnumbered';
}

function compareThreats(a: Threat, b: Threat): number {
  return (
    b.gain - a.gain ||
    PIECE_VALUE[b.victimPiece] - PIECE_VALUE[a.victimPiece] ||
    PIECE_VALUE[a.attackerPiece] - PIECE_VALUE[b.attackerPiece]
  );
}

/** Every capture by the side to move with gain >= 1, highest gain first. */
export function threatsIn(chess: Chess): Threat[] {
  const side = chess.turn();
  const out: Threat[] = [];
  const seen = new Set<string>();
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color === side || p.type === 'k') continue;
      if (!chess.isAttacked(p.square, side)) continue;
      for (const from of chess.attackers(p.square, side)) {
        for (const m of chess.moves({ verbose: true, square: from })) {
          if (m.to !== p.square || !m.isCapture() || m.isEnPassant()) continue;
          if (m.promotion && m.promotion !== 'q') continue;
          const key = m.from + m.to;
          if (seen.has(key)) continue;
          seen.add(key);
          const gain = captureGain(chess, m);
          if (gain < 1) continue;
          const victim = m.captured as PieceSymbol;
          const full = PIECE_VALUE[victim] + (m.promotion ? PIECE_VALUE[m.promotion] - 1 : 0);
          out.push({
            from: m.from,
            to: m.to,
            victimSquare: m.to,
            victimPiece: victim,
            attackerPiece: m.piece,
            gain,
            kind: classify(gain, full, m.piece, victim),
            enPassant: false,
          });
        }
      }
    }
  }
  // en passant: the victim square is the passed pawn's square
  for (const m of chess.moves({ verbose: true })) {
    if (!m.isEnPassant()) continue;
    const victimSquare = `${m.to[0]}${m.from[1]}` as Square;
    const gain = captureGain(chess, m);
    if (gain < 1) continue;
    out.push({
      from: m.from,
      to: m.to,
      victimSquare,
      victimPiece: 'p',
      attackerPiece: 'p',
      gain,
      kind: classify(gain, 1, 'p', 'p'),
      enPassant: true,
    });
  }
  out.sort(compareThreats);
  return out;
}

export function threats(fen: string): Threat[] {
  const c = tryLoad(fen);
  return c ? threatsIn(c) : [];
}

/**
 * Pieces of `side` that the other side could win now. When it is `side`'s own turn, the side to
 * move is swapped and en passant cleared. Empty (not defined) while `side` is to move and in check.
 */
export function inDanger(fen: string, side: Color): Threat[] {
  const c = tryLoad(fen);
  if (!c) return [];
  if (c.turn() !== side) return threatsIn(c);
  const flipped = flipTurn(fen);
  return flipped ? threats(flipped) : [];
}

/**
 * Pieces of the owner of `square` that could legally recapture if the cheapest enemy capture were
 * played there. Used to draw guard lines. Empty when nothing attacks the square.
 */
export function guards(fen: string, square: Square): Square[] {
  const c0 = tryLoad(fen);
  if (!c0) return [];
  const piece = c0.get(square);
  if (!piece) return [];
  const enemy: Color = piece.color === 'w' ? 'b' : 'w';
  let c = c0;
  if (c.turn() !== enemy) {
    const flipped = flipTurn(fen);
    const f = flipped ? tryLoad(flipped) : null;
    if (!f) return [];
    c = f;
  }
  const caps = capturesOnto(c, square);
  if (caps.length === 0) return [];
  const m = caps[0];
  c.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
  const back = capturesOnto(c, square);
  const froms = [...new Set(back.map((b) => b.from))];
  c.undo();
  return froms;
}

/**
 * Pieces of `side` that defend `square` (a square holding one of side's pieces) whether or not it is
 * attacked: we ask which of side's pieces could recapture if an enemy pawn stood there. Used for
 * "this protects that" lines on safe squares.
 */
export function defenders(fen: string, square: Square): Square[] {
  const c = tryLoad(fen);
  if (!c) return [];
  const piece = c.get(square);
  if (!piece) return [];
  const side = piece.color;
  const out: Square[] = [];
  for (const from of c.attackers(square, side)) {
    if (from !== square) out.push(from);
  }
  return out;
}
