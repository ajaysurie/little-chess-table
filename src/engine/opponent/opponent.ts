// The opponent's move (DESIGN.md 8.2 and 6.3): the move chooser over the `choose` search at levels 1
// to 3, the strength-limited engine at levels 4 and 5, the rules-only fallback when the engine is
// down, and scripted moves for tests. Every path ends in a legal move.
import type { Rng } from '../../chess/rng';
import { legalMoves, materialPoints, opposite, tryLoad, uciOf } from '../../chess/rules';
import type { Chess } from '../../chess/rules';
import type { Color } from '../../chess/types';
import type { EngineWorker } from '../EngineWorker';
import { chooseMove } from './chooser';
import type { Choice } from './chooser';
import { fallbackMove } from './fallback';
import { giftCandidates, isGiftDue, verifyGifts } from './gifts';
import type { GiftState } from './gifts';
import {
  CHOOSE_MAX_LINES,
  CHOOSE_MOVETIME_MS,
  FULL_MOVETIME_MS,
  LEVELS,
  LIMITED_DEPTH,
  LIMITED_MOVETIME_MS,
  chooserParams,
} from './levels';
import type { Level } from './levels';

export { pace } from './levels';
export { newGiftState, recordOpponentMove } from './gifts';
export type { GiftState } from './gifts';

export type OpponentSource = 'chooser' | 'limited' | 'full' | 'fallback' | 'scripted';

export interface OpponentRequest {
  /** the position, opponent to move */
  fen: string;
  level: Level;
  /** the app's one seeded generator */
  rng: Rng;
  giftState: GiftState;
  /** the keep it close setting; it only counts at levels 1 and 2 */
  keepItClose: boolean;
  playerColour: Color;
  /** the opponent worker; null or down means the fallback chooses */
  opponentWorker: EngineWorker | null;
  /**
   * Optional full-strength worker for the gift checks, queued behind its running search, never
   * cancelling it. Without it the checks run on the opponent worker, which searches at full strength
   * at levels 1 to 3 (it only limits strength when an Elo is sent).
   */
  analystWorker?: EngineWorker | null;
  /**
   * Test script (__sct.scriptOpponent). When non-empty, its first entry is played if it is legal.
   * This function never changes the array: the caller drops the first entry after each opponent move.
   */
  scripted?: readonly string[];
}

export interface OpponentMove {
  uci: string;
  san: string;
  /** the move left a piece open on purpose (MoveFacts.gift) */
  gift: boolean;
  source: OpponentSource;
  /** time this call took */
  ms: number;
  /** the position the move was chosen for, so the caller can drop an answer that came too late */
  fen: string;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Levels 1 to 3: the `choose` search, the gift checks when a gift is due, then the pure chooser. */
async function chooseWithEngine(req: OpponentRequest, chess: Chess, legalCount: number, worker: EngineWorker): Promise<Choice | null> {
  const base = LEVELS[req.level].chooser;
  if (!base) return null;
  const r = await worker.search({
    fen: req.fen,
    multipv: Math.min(legalCount, CHOOSE_MAX_LINES),
    depth: base.depth,
    movetime: CHOOSE_MOVETIME_MS,
  });
  if (!r || r.lines.length === 0) return null;
  const player = req.playerColour;
  const lead = materialPoints(chess, player) - materialPoints(chess, opposite(player));
  const params = chooserParams(req.level, req.keepItClose, lead);
  if (!params) return null;

  let giftMoves: string[] | undefined;
  const due = isGiftDue({
    level: req.level,
    fen: req.fen,
    playerColour: player,
    giftState: req.giftState,
    keepItClose: req.keepItClose,
    opponentBestCp: r.lines[0].scoreCp,
    rng: req.rng,
  });
  if (due) {
    const scoreOf = new Map(r.lines.map((l) => [l.uci, l.scoreCp]));
    const score = (uci: string): number => scoreOf.get(uci) ?? Number.NEGATIVE_INFINITY;
    // the cheapest gifts first: they are the likeliest to pass the score check
    const candidates = giftCandidates(req.fen, [...scoreOf.keys()]).sort((a, b) => score(b.uci) - score(a.uci));
    if (candidates.length > 0) {
      const checker = req.analystWorker && !req.analystWorker.isDown ? req.analystWorker : worker;
      giftMoves = (await verifyGifts(checker, req.fen, candidates, { bestBeforeCp: r.lines[0].scoreCp })).map((c) => c.uci);
    }
  }
  return chooseMove({ fen: req.fen, moves: r.lines, params, rng: req.rng, giftMoves });
}

/**
 * Chooses the opponent's move for `fen` (opponent to move). Levels 1 to 3 run the `choose` search
 * (MultiPV = min(legal moves, 40), depth by level, movetime 900) and the move chooser; levels 4 and 5
 * run the `limited` search (UCI_Elo 1500 or 1900, 1 line, movetime 800). A missing or down engine, or
 * a search that returns nothing, falls back to the rules-only chooser. Resolves null only when the
 * position has no legal move (or the FEN does not load).
 */
export async function chooseOpponentMove(req: OpponentRequest): Promise<OpponentMove | null> {
  const started = now();
  const chess = tryLoad(req.fen);
  if (!chess) return null;
  const legal = legalMoves(chess);
  if (legal.length === 0) return null;
  const answer = (uci: string, source: OpponentSource, gift = false): OpponentMove | null => {
    const m = legal.find((x) => uciOf(x) === uci);
    if (!m) return null;
    return { uci, san: m.san, gift, source, ms: now() - started, fen: req.fen };
  };

  const scripted = req.scripted?.[0];
  if (scripted !== undefined) {
    const played = answer(scripted, 'scripted');
    if (played) return played;
  }

  const spec = LEVELS[req.level];
  const worker = req.opponentWorker;
  if (worker && !worker.isDown) {
    if (spec.chooser) {
      const choice = await chooseWithEngine(req, chess, legal.length, worker);
      const played = choice ? answer(choice.uci, 'chooser', choice.gift) : null;
      if (played) return played;
    } else if (spec.elo !== null) {
      const r = await worker.search({
        fen: req.fen,
        multipv: 1,
        depth: LIMITED_DEPTH,
        movetime: LIMITED_MOVETIME_MS,
        elo: spec.elo,
      });
      // with a strength limit the engine's chosen move is `bestmove`, not always the first pv move
      const played = r?.bestmove ? answer(r.bestmove, 'limited') : null;
      if (played) return played;
    } else if (spec.fullStrength) {
      const r = await worker.search({
        fen: req.fen,
        multipv: 1,
        depth: LIMITED_DEPTH,
        movetime: FULL_MOVETIME_MS,
      });
      const played = r?.bestmove ? answer(r.bestmove, 'full') : null;
      if (played) return played;
    }
  }

  const fb = fallbackMove(req.fen, req.rng);
  return fb ? answer(fb, 'fallback') : null;
}
