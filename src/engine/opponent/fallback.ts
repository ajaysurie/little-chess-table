// The rules-only chooser for when the engine is down (DESIGN.md 6.2): prefer winning captures by
// exchange gain, avoid moves that leave pieces in danger, and pick among equals with the seeded
// generator. It always returns a legal move while one exists.
import { exchange } from '../../chess/exchange';
import { pickWeighted } from '../../chess/rng';
import type { Rng } from '../../chess/rng';
import { legalMoves, tryLoad, uciOf } from '../../chess/rules';
import type { Chess, Move } from '../../chess/rules';
import { PIECE_VALUE } from '../../chess/types';
import { allowsMateInOne, naturalFactor } from './chooser';

const MATE_VALUE = 1000;
const EARLY_QUEEN = 0.8;

function play(chess: Chess, m: Move): void {
  chess.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
}

/** The most the side to move could win at once: the best exchange on any square holding an enemy piece. */
function bestExchange(chess: Chess): number {
  const side = chess.turn();
  let best = 0;
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color === side || p.type === 'k' || !chess.isAttacked(p.square, side)) continue;
      best = Math.max(best, exchange(chess, p.square));
    }
  }
  return best;
}

/**
 * Points a move nets against one reply: material won now (the captured piece plus any promotion)
 * minus the most the other side could win at once afterwards. Checkmate counts as 1000.
 */
export function fallbackValue(chess: Chess, m: Move): number {
  const won = (m.captured ? PIECE_VALUE[m.captured] : 0) + (m.promotion ? PIECE_VALUE[m.promotion] - 1 : 0);
  play(chess, m);
  try {
    if (chess.isCheckmate()) return MATE_VALUE;
    return won - bestExchange(chess);
  } finally {
    chess.undo();
  }
}

/**
 * The fallback move for the side to move, as UCI, or null when there is no legal move. Moves are
 * ranked by fallbackValue; the best-valued moves that do not allow mate in 1 are picked from by
 * natural(m) weight with `rng` (a lower value is used only when every better move allows mate).
 */
export function fallbackMove(fen: string, rng: Rng): string | null {
  const chess = tryLoad(fen);
  if (!chess) return null;
  const moves = legalMoves(chess);
  if (moves.length === 0) return null;
  const moveNumber = chess.moveNumber();
  const valued = moves.map((m) => ({ m, v: fallbackValue(chess, m) }));
  const values = [...new Set(valued.map((x) => x.v))].sort((a, b) => b - a);
  const pick = (band: { m: Move }[]): string => {
    const i = pickWeighted(band.map((x) => naturalFactor(x.m, moveNumber, EARLY_QUEEN)), rng);
    return uciOf(band[Math.max(0, i)].m);
  };
  for (const v of values) {
    const band = valued.filter((x) => x.v === v && !allowsMateInOne(chess, x.m));
    if (band.length > 0) return pick(band);
  }
  return pick(valued.filter((x) => x.v === values[0]));
}
