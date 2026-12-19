// The plain words the table shows about a game: whose move it is, the last move and the result. Facts
// anyone at the board can see, so they are there with Ollie switched off too. Never advice.
import { opposite, tryLoad } from '../chess/rules';
import { PIECE_NAME } from '../chess/types';
import type { Color, PieceSymbol } from '../chess/types';
import { currentFen, positionStatus, turnOf } from './history';
import type { GameRecord, GameResult, Opponent, PieceCode } from './history';

export interface TableWords {
  title: string;
  detail: string | null;
  /** the piece that moved, or the king that won */
  piece?: PieceCode;
}

export const SIDE_NAME: Readonly<Record<Color, string>> = { w: 'White', b: 'Black' };

export function setupWords(opponent: Opponent): TableWords {
  return opponent === 'friend'
    ? { title: 'Which pieces are yours?', detail: 'Your friend plays the other side.' }
    : { title: 'Which pieces do you want?', detail: null };
}

export function resultWords(rec: GameRecord, result: GameResult): TableWords {
  if (result.kind === 'stalemate') return { title: 'Draw', detail: 'Stalemate. No legal move, and no check.' };
  if (result.kind === 'draw') return { title: 'Draw', detail: 'Nobody wins this time.' };
  const winner = opposite(turnOf(currentFen(rec)));
  return { title: `${SIDE_NAME[winner]} wins`, detail: 'Checkmate.', piece: `${winner}k` };
}

export function lastMoveWords(rec: GameRecord): TableWords {
  const fen = currentFen(rec);
  const turn = SIDE_NAME[turnOf(fen)];
  const check = positionStatus(fen).check ? `Check! ${turn} must save the king.` : null;
  const ply = rec.plies.at(-1);
  if (!ply) return { title: `${turn} goes first`, detail: check };

  const side = turnOf(ply.fenBefore);
  const mover = SIDE_NAME[side];
  const landed = tryLoad(ply.fenAfter)?.get(ply.to)?.type ?? 'p';
  const piece: PieceCode = `${side}${landed}`;
  const detail = check ?? `${ply.from} to ${ply.to}`;
  if (ply.castled) return { title: `${mover} castled`, detail, piece };
  if (ply.uci.length === 5) return { title: `${mover}'s pawn became a ${PIECE_NAME[landed]}`, detail, piece };
  const name = PIECE_NAME[landed];
  if (ply.captured) return { title: `${mover}'s ${name} took a ${PIECE_NAME[ply.captured[1] as PieceSymbol]}`, detail, piece };
  return { title: `${mover}'s ${name} moved`, detail, piece };
}
