// The move chooser for levels 1 to 3 (DESIGN.md 8.2, steps 1 to 6). Pure: it reads the scores of the
// `choose` search and draws from the seeded generator. It never calls an engine.
import { captureGain } from '../../chess/exchange';
import { chance, pickWeighted } from '../../chess/rng';
import type { Rng } from '../../chess/rng';
import { legalMoves, rankIndex, tryLoad, uciOf } from '../../chess/rules';
import type { Chess, Move } from '../../chess/rules';
import { isMateScore } from '../uci';
import type { ChooserParams } from './levels';

/** One scored move of the `choose` search, from the side to move (the opponent). EngineLine fits. */
export interface ScoredMove {
  uci: string;
  scoreCp: number;
  /** mate in N for the side to move (negative: getting mated), as the engine reported it */
  mate?: number;
}

export interface ChooseInput {
  /** the position, opponent to move */
  fen: string;
  /** the `choose` search lines. Moves that are missing or not legal here are never played */
  moves: readonly ScoredMove[];
  /** the level's settings for this turn, keep it close already applied (levels.chooserParams) */
  params: ChooserParams;
  rng: Rng;
  /** gift moves that passed every check in gifts.ts. Pass them only when a gift is due */
  giftMoves?: readonly string[];
}

/** mate: mercy played a mate in 1. plain: the opponent is lost and plays plain moves. */
export type ChoiceReason = 'mate' | 'gift' | 'weighted' | 'plain';

export interface Choice {
  uci: string;
  gift: boolean;
  reason: ChoiceReason;
}

/** At or below this best score, a level with mercy is lost: it plays plain moves and does not stall. */
export const LOST_CP = -900;

interface Entry {
  uci: string;
  move: Move;
  score: number;
  mate?: number;
}

const CENTRE = new Set(['d4', 'e4', 'd5', 'e5']);
const HOME_FILES: Record<string, string> = { n: 'bg', b: 'cf', r: 'ah', q: 'd', k: 'e' };

function play(chess: Chess, m: Move): void {
  chess.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
}

function isCastle(m: Move): boolean {
  return m.isKingsideCastle() || m.isQueensideCastle();
}

function givesCheck(m: Move): boolean {
  return m.san.endsWith('+') || m.san.endsWith('#');
}

/** A piece still on a square it starts the game on (pawns excluded). */
function onHomeSquare(m: Move): boolean {
  const rank = m.color === 'w' ? '1' : '8';
  return m.from[1] === rank && (HOME_FILES[m.piece] ?? '').includes(m.from[0]);
}

/**
 * natural(m) (DESIGN.md 8.2): the product of every factor that applies. `moveNumber` is the full
 * move number of the position before the move; "first 10 moves" means 10 or lower.
 */
export function naturalFactor(m: Move, moveNumber: number, earlyQueen: number): number {
  const early = moveNumber <= 10;
  const home = m.color === 'w' ? 0 : 7;
  const fromRank = rankIndex(m.from);
  const toRank = rankIndex(m.to);
  const castle = isCastle(m);
  let f = 1;
  if (castle) f *= 2.0;
  if (early && (m.piece === 'n' || m.piece === 'b') && fromRank === home && toRank !== home) f *= 1.6;
  if (early && m.piece === 'p' && CENTRE.has(m.to)) f *= 1.5;
  if (m.isCapture()) f *= 1.3;
  if (givesCheck(m)) f *= 1.2;
  if (early && m.piece === 'q') f *= earlyQueen;
  if (m.piece !== 'p' && toRank === home && fromRank !== home) f *= 0.7;
  if (early && (m.piece === 'p' ? m.from[0] === 'a' || m.from[0] === 'h' : !onHomeSquare(m))) f *= 0.6;
  if (early && m.piece === 'k' && !castle) f *= 0.3;
  return f;
}

/** After `m`, the other side has a move that gives checkmate. `chess` is left as it was. */
export function allowsMateInOne(chess: Chess, m: Move): boolean {
  play(chess, m);
  try {
    return chess.moves().some((san) => san.endsWith('#'));
  } finally {
    chess.undo();
  }
}

/**
 * A plain move gives no check and does not give material away: a capture that loses the exchange is a
 * sacrifice, and a quiet move that leaves the moved piece to be won hangs it. captureGain of a quiet
 * move is minus what the other side wins on the moved piece's new square.
 */
function isPlain(chess: Chess, m: Move): boolean {
  return !givesCheck(m) && captureGain(chess, m) >= 0;
}

function matesFor(e: Entry): boolean {
  return e.mate !== undefined ? e.mate > 0 : isMateScore(e.score) && e.score > 0;
}

function pickIndex(weights: readonly number[], rng: Rng): number {
  const i = pickWeighted(weights, rng);
  return i >= 0 ? i : Math.min(weights.length - 1, Math.floor(rng() * weights.length));
}

/** exp(-cost / spread) * natural, with the cost measured from the best entry of the same list. */
function costWeights(entries: readonly Entry[], spread: number, natural: (e: Entry) => number): number[] {
  const top = Math.max(...entries.map((e) => e.score));
  return entries.map((e) => Math.exp(-(top - e.score) / spread) * natural(e));
}

/** Mercy: a mate in 2 or more counts as the best ordinary score, so the level neither hunts nor avoids it. */
function ignoreLongerMates(pool: Entry[]): Entry[] {
  const ordinary = pool.filter((e) => !matesFor(e));
  if (ordinary.length === 0 || ordinary.length === pool.length) return pool;
  const top = Math.max(...ordinary.map((e) => e.score));
  return pool.map((e) => (matesFor(e) ? { ...e, score: top } : e));
}

/** Weighted pick that rejects moves allowing mate in 1, re-drawing among the rest. Null if all allow it. */
function pickAvoidingMate(chess: Chess, entries: readonly Entry[], weights: readonly number[], rng: Rng): Entry | null {
  const es = [...entries];
  const ws = [...weights];
  while (es.length > 0) {
    const i = pickIndex(ws, rng);
    if (!allowsMateInOne(chess, es[i].move)) return es[i];
    es.splice(i, 1);
    ws.splice(i, 1);
  }
  return null;
}

/**
 * Picks the opponent's move from the scored lines (DESIGN.md 8.2):
 * 1. cost(m) = best score - score(m).
 * 2. Mercy (params.mercy set): a mate in 1 is played with probability `mercy`, else every mate in 1
 *    is set aside this turn; longer mates count as ordinary moves; when lost (best <= -900) the level
 *    plays plain moves, ignoring the engine's ranking so it does not stall.
 * 3. Each capture with gain >= 2 is dropped from this turn's moves with probability 1 - takeRate.
 * 4. When gift moves are given, one is played, picked by weight, with gift = true.
 * 5. Candidates: cost from the best remaining move <= worst; weight exp(-cost / spread) * natural(m).
 * 6. Never a move that allows mate in 1 unless every candidate does.
 * Returns null only when no scored move is legal in `fen`, so the caller falls back.
 */
export function chooseMove(input: ChooseInput): Choice | null {
  const { params: p, rng } = input;
  const chess = tryLoad(input.fen);
  if (!chess) return null;
  const legal = new Map<string, Move>();
  for (const m of legalMoves(chess)) legal.set(uciOf(m), m);

  // 1. scored legal moves; the first line for a move wins
  const scored: Entry[] = [];
  for (const s of input.moves) {
    const move = legal.get(s.uci);
    if (!move || scored.some((e) => e.uci === s.uci)) continue;
    const entry: Entry = { uci: s.uci, move, score: s.scoreCp };
    if (s.mate !== undefined) entry.mate = s.mate;
    scored.push(entry);
  }
  if (scored.length === 0) return null;
  const best = Math.max(...scored.map((e) => e.score));
  const moveNumber = chess.moveNumber();
  const natural = (e: Entry): number => naturalFactor(e.move, moveNumber, p.earlyQueen);
  let pool = scored;

  // 2. mercy
  const lost = p.mercy !== null && best <= LOST_CP;
  if (p.mercy !== null) {
    const mates = pool.filter((e) => e.move.san.endsWith('#'));
    if (mates.length > 0) {
      if (mates.length === pool.length || chance(p.mercy, rng)) {
        const m = mates[pickIndex(mates.map(natural), rng)];
        return { uci: m.uci, gift: false, reason: 'mate' };
      }
      pool = pool.filter((e) => !mates.includes(e));
    }
    pool = ignoreLongerMates(pool);
  }

  // 3. free pieces the level did not see
  if (p.takeRate < 1) {
    const seen = pool.filter(
      (e) => !(e.move.isCapture() && captureGain(chess, e.move) >= 2 && chance(1 - p.takeRate, rng)),
    );
    if (seen.length > 0) pool = seen;
  }

  // 4. a gift, when one is due and passed its checks
  const gifts = input.giftMoves ? scored.filter((e) => input.giftMoves?.includes(e.uci) && !e.move.isCapture()) : [];
  if (gifts.length > 0) {
    const g = gifts[pickIndex(costWeights(gifts, p.spread, natural), rng)];
    return { uci: g.uci, gift: true, reason: 'gift' };
  }

  // 5. candidates and weights
  let candidates: Entry[];
  let weights: number[];
  let rest: Entry[];
  let reason: ChoiceReason;
  if (lost) {
    const plain = pool.filter((e) => isPlain(chess, e.move));
    candidates = plain.length > 0 ? plain : pool;
    weights = candidates.map(natural);
    rest = pool.filter((e) => !candidates.includes(e));
    reason = 'plain';
  } else {
    const top = Math.max(...pool.map((e) => e.score));
    candidates = pool.filter((e) => top - e.score <= p.worst);
    weights = costWeights(candidates, p.spread, natural);
    rest = pool.filter((e) => !candidates.includes(e));
    reason = 'weighted';
  }

  // 6. never a move that allows mate in 1, unless every candidate does
  const safe =
    pickAvoidingMate(chess, candidates, weights, rng) ??
    (rest.length > 0 ? pickAvoidingMate(chess, rest, lost ? rest.map(natural) : costWeights(rest, p.spread, natural), rng) : null);
  if (safe) return { uci: safe.uci, gift: false, reason };
  const any = candidates[pickIndex(weights, rng)];
  return { uci: any.uci, gift: false, reason };
}
