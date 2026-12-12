// Engine checks for practice positions (DESIGN.md 8.4), run on the main thread with the analyst's
// `puzzle` profile (6.3). A position that passes is a real lesson: the danger matters, the best move
// answers it, and the game is still even.
import type { EngineLine } from '../chess/types';
import { flipTurn, tryLoad } from '../chess/rules';
import type { EngineWorker } from '../engine/EngineWorker';
import { isMateScore } from '../engine/uci';
import { checkTake, helpMove, isSavingMove, legalMove, playMove } from './check';
import type { PracticePosition } from './types';

/** DESIGN.md 6.3 `puzzle`: 1 line, depth 10, movetime 400. */
export const PUZZLE_PROFILE = { multipv: 1, depth: 10, movetime: 400 } as const;
/** Letting the other side move first must cost at least this much. */
export const MIN_TEMPO_CP = 150;
/** The best score stays within plus or minus this. */
export const SCORE_WINDOW_CP = 300;
/** Take: when the engine prefers another move, the capture is still within this of it. */
export const TAKE_SLACK_CP = 80;

/** Anything that searches like the analyst worker. An EngineWorker fits. */
export type PuzzleSearcher = Pick<EngineWorker, 'search'>;

export type EngineRejection =
  | 'no-search'
  | 'unbalanced'
  | 'best-is-not-a-save'
  | 'capture-is-not-best'
  | 'not-urgent';

export interface EngineVerdict {
  ok: boolean;
  reason?: EngineRejection;
  /** the best line's score, from the player's side */
  bestCp?: number;
}

/**
 * True when the position passes every engine check of its type. False on any failure, and also when
 * a search was superseded or the engine is down: an unchecked position is never accepted. Searches
 * wait in line (supersede: false), so this never cancels the game's own analysis.
 */
export async function engineCheck(position: PracticePosition, worker: PuzzleSearcher): Promise<boolean> {
  return (await engineVerdict(position, worker)).ok;
}

/**
 * The engine checks with the reason for a rejection.
 * - Every type: the best score is within -300..+300 cp and is not a mate score.
 * - Spot, Save, Spot and save: the engine's best move is a saving move, and letting the other side
 *   move first (flipTurn) would cost at least 150 cp.
 * - Take: the best move is the free capture or within 80 cp of it, and letting the other side move
 *   first would cost at least 150 cp (the piece would get away).
 * - Safe or not, Find the safe square: the score window only; their answers are pure exchange facts.
 */
export async function engineVerdict(position: PracticePosition, worker: PuzzleSearcher): Promise<EngineVerdict> {
  const best = await bestLine(worker, position.fen);
  if (!best) return { ok: false, reason: 'no-search' };
  const bestCp = best.scoreCp;
  if (best.mate !== undefined || isMateScore(bestCp) || Math.abs(bestCp) > SCORE_WINDOW_CP) {
    return { ok: false, reason: 'unbalanced', bestCp };
  }
  switch (position.type) {
    case 'spot':
    case 'save':
    case 'spot-save':
      if (!isSavingMove(position.fen, best.uci)) return { ok: false, reason: 'best-is-not-a-save', bestCp };
      break;
    case 'take': {
      const capture = await captureScore(worker, position, best);
      if (capture === null) return { ok: false, reason: 'no-search', bestCp };
      if (bestCp - capture > TAKE_SLACK_CP) return { ok: false, reason: 'capture-is-not-best', bestCp };
      break;
    }
    case 'find-safe':
    case 'safe-or-not':
      return { ok: true, bestCp };
  }
  const cost = await tempoCost(worker, position.fen, best);
  if (cost === null) return { ok: false, reason: 'no-search', bestCp };
  return cost >= MIN_TEMPO_CP ? { ok: true, bestCp } : { ok: false, reason: 'not-urgent', bestCp };
}

async function bestLine(worker: PuzzleSearcher, fen: string): Promise<EngineLine | null> {
  const r = await worker.search({ fen, ...PUZZLE_PROFILE }, { supersede: false });
  return r?.lines[0] ?? null;
}

/** What the player loses if the other side moved first: best now minus the player's score after their move. */
async function tempoCost(worker: PuzzleSearcher, fen: string, best: EngineLine): Promise<number | null> {
  const swapped = flipTurn(fen);
  if (!swapped) return null;
  const theirs = await bestLine(worker, swapped);
  // their score is from their side; the player's score is its negative (DESIGN.md 9.7 trap 11)
  return theirs ? best.scoreCp + theirs.scoreCp : null;
}

/** The player's score after the free capture: the best line's score when it is the capture, else a search. */
async function captureScore(worker: PuzzleSearcher, position: PracticePosition, best: EngineLine): Promise<number | null> {
  if (checkTake(position, best.uci)) return best.scoreCp;
  const capture = helpMove(position);
  const chess = tryLoad(position.fen);
  const move = chess && capture ? legalMove(chess, capture.uci) : null;
  if (!chess || !move) return null;
  playMove(chess, move);
  const reply = await bestLine(worker, chess.fen());
  return reply ? -reply.scoreCp : null;
}
