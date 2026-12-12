// Gift moves (DESIGN.md 8.2): the opponent leaves one piece open so the player can practise taking.
// Candidates come from the exchange calculation (pure). The engine then checks that nothing worse
// hides behind each one, on a worker searching at full strength (no Elo limit).
import { threatsIn } from '../../chess/exchange';
import { chance } from '../../chess/rng';
import type { Rng } from '../../chess/rng';
import { legalMoves, materialPoints, opposite, tryLoad, uciOf } from '../../chess/rules';
import type { Chess, Move } from '../../chess/rules';
import type { Color, PieceSymbol, Square } from '../../chess/types';
import type { EngineWorker } from '../EngineWorker';
import type { SearchResult } from '../types';
import { chooserParams } from './levels';
import type { Level } from './levels';

export interface GiftState {
  /** opponent moves played since the last gift, or since the game began */
  movesSinceGift: number;
}

export function newGiftState(): GiftState {
  return { movesSinceGift: 0 };
}

/** Gift bookkeeping: call after every opponent move with that move's gift flag. */
export function recordOpponentMove(state: GiftState, gift: boolean): GiftState {
  return { movesSinceGift: gift ? 0 : state.movesSinceGift + 1 };
}

/** A gift is due from this full move on. */
export const GIFT_FIRST_MOVE = 5;
/** No gift when the opponent's best score is this many cp behind (6 points) or worse. */
export const GIFT_OPPONENT_BEHIND_CP = 600;
/** No gift when the player is this many material points ahead. */
export const GIFT_PLAYER_AHEAD = 10;

export interface GiftDueInput {
  level: Level;
  /** the position, opponent to move */
  fen: string;
  playerColour: Color;
  giftState: GiftState;
  /** the keep it close setting; it only counts at levels 1 and 2 */
  keepItClose: boolean;
  /** best score of the `choose` search, from the opponent's side. Without it, material decides */
  opponentBestCp?: number | null;
  rng: Rng;
}

/**
 * A gift is due when: the level gives gifts, it is move 5 or later, enough opponent moves have passed
 * since the last gift (4 at level 1, 8 at level 2; keep it close: 2 sooner when the player is behind by
 * 5, none when ahead by 9), the opponent is not behind by 6 points, the player is not ahead by 10
 * points, and a coin flip passes. The coin is flipped only when everything else holds.
 */
export function isGiftDue(input: GiftDueInput): boolean {
  const chess = tryLoad(input.fen);
  if (!chess) return false;
  const player = input.playerColour;
  const lead = materialPoints(chess, player) - materialPoints(chess, opposite(player));
  const params = chooserParams(input.level, input.keepItClose, lead);
  if (!params || params.giftGap === null) return false;
  if (chess.moveNumber() < GIFT_FIRST_MOVE) return false;
  if (input.giftState.movesSinceGift < params.giftGap) return false;
  if (lead >= GIFT_PLAYER_AHEAD) return false;
  const best = input.opponentBestCp;
  const opponentBehind = best !== undefined && best !== null ? best <= -GIFT_OPPONENT_BEHIND_CP : lead >= 6;
  if (opponentBehind) return false;
  return chance(0.5, input.rng);
}

export interface GiftCandidate {
  /** the opponent's quiet move */
  uci: string;
  /** the player's one capture afterwards */
  capture: string;
  victimSquare: Square;
  victimPiece: PieceSymbol;
  /** 3 to 5: the full value of the open knight, bishop or rook */
  gain: number;
}

const GIFT_PIECES: ReadonlySet<PieceSymbol> = new Set<PieceSymbol>(['n', 'b', 'r']);

function play(chess: Chess, m: Move): void {
  chess.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
}

/**
 * With the player to move: the single gift capture, or null. The player must have exactly one capture
 * with gain 3 to 5, of a free knight, bishop or rook, by an ordinary capture (not en passant); no
 * capture of the queen and none worth more than 5; and the capturing piece is not in danger after it.
 */
function openPiece(chess: Chess): Omit<GiftCandidate, 'uci'> | null {
  // a capture with gain 3 or more needs an attacked knight, bishop, rook or queen: skip the
  // exchange calculation for the many moves that leave none
  const player = chess.turn();
  const anyAttacked = chess
    .board()
    .some((row) => row.some((p) => p !== null && p.color !== player && p.type !== 'p' && p.type !== 'k' && chess.isAttacked(p.square, player)));
  if (!anyAttacked) return null;
  const t = threatsIn(chess);
  if (t.some((x) => x.gain > 5 || x.victimPiece === 'q')) return null;
  const big = t.filter((x) => x.gain >= 3);
  if (big.length !== 1) return null;
  const g = big[0];
  if (!GIFT_PIECES.has(g.victimPiece) || g.kind !== 'free' || g.enPassant) return null;
  const take = legalMoves(chess, g.from).find((m) => m.to === g.to && (!m.promotion || m.promotion === 'q'));
  if (!take) return null;
  play(chess, take);
  const capturerInDanger = threatsIn(chess).some((x) => x.victimSquare === take.to);
  chess.undo();
  if (capturerInDanger) return null;
  return { capture: uciOf(take), victimSquare: g.victimSquare, victimPiece: g.victimPiece, gain: g.gain };
}

/**
 * Quiet moves of the side to move (the opponent) that leave exactly one piece open, in legal-move
 * order. A gift is not itself a capture (and not a promotion). Leaving a piece that is already
 * attacked where it is counts too: the opponent could have saved it. `only` limits the search to
 * these UCI moves (the scored lines).
 */
export function giftCandidates(fen: string, only?: readonly string[]): GiftCandidate[] {
  const chess = tryLoad(fen);
  if (!chess) return [];
  const out: GiftCandidate[] = [];
  for (const m of legalMoves(chess)) {
    const uci = uciOf(m);
    if (only && !only.includes(uci)) continue;
    if (m.isCapture() || m.promotion) continue;
    play(chess, m);
    const open = openPiece(chess);
    chess.undo();
    if (open) out.push({ uci, ...open });
  }
  return out;
}

/**
 * The engine check of one gift: depth 10, movetime 400, 2 lines, on the position after the gift.
 * At most 6 candidates are checked per turn, and checking stops once 3 have passed. The score
 * rule allows the opponent's score to fall by at most pointCp * gain + slackCp from its best score
 * before the gift (DESIGN.md 8.2: 100 and 200, read relative to the score before; Ajay, 2026-12-11).
 */
export const GIFT_CHECK = {
  depth: 10,
  movetime: 400,
  lines: 2,
  max: 6,
  enough: 3,
  mateWithin: 3,
  pointCp: 100,
  slackCp: 200,
  trapMarginCp: 100,
} as const;

/**
 * Nothing worse than the piece itself hides behind the gift. `r` searched the position after the gift
 * (player to move, so scores are the player's). `bestBeforeCp` is the opponent's best score before the
 * gift, from the opponent's side (the `choose` search). The opponent's score after the gift must be
 * >= bestBeforeCp - (100 * gain + 200); the player has no mate in 3; and taking the piece is the
 * player's best move or within 100 cp of it, so the open piece is never bait for a trap.
 */
export function giftHolds(r: SearchResult, c: GiftCandidate, bestBeforeCp: number): boolean {
  const top = r.lines[0];
  if (!top) return false;
  if (top.mate !== undefined && top.mate > 0 && top.mate <= GIFT_CHECK.mateWithin) return false;
  const after = -top.scoreCp;
  if (after < bestBeforeCp - (GIFT_CHECK.pointCp * c.gain + GIFT_CHECK.slackCp)) return false;
  const take = r.lines.find((l) => l.uci === c.capture);
  return take !== undefined && top.scoreCp - take.scoreCp <= GIFT_CHECK.trapMarginCp;
}

export interface GiftCheckOptions {
  /**
   * The opponent's best score before the gift, cp from the opponent's side (the `choose` search's first
   * line). Default 0: a level position.
   */
  bestBeforeCp?: number;
  /** most candidates to check, in the order given (default 6) */
  max?: number;
  /** stop once this many have passed (default 3) */
  enough?: number;
  /** default false: queue behind the worker's running search instead of cancelling it */
  supersede?: boolean;
}

/**
 * Checks candidates in order with the engine and returns those that hold. Stops early when enough
 * have passed, or when the worker gives no answer (down, or the search was superseded). The worker
 * must search at full strength: no Elo is sent, so EngineWorker switches any strength limit off.
 */
export async function verifyGifts(
  worker: Pick<EngineWorker, 'search'>,
  fen: string,
  candidates: readonly GiftCandidate[],
  opts: GiftCheckOptions = {},
): Promise<GiftCandidate[]> {
  const out: GiftCandidate[] = [];
  const enough = opts.enough ?? GIFT_CHECK.enough;
  for (const c of candidates.slice(0, opts.max ?? GIFT_CHECK.max)) {
    if (out.length >= enough) break;
    const chess = tryLoad(fen);
    const m = chess ? legalMoves(chess).find((x) => uciOf(x) === c.uci) : undefined;
    if (!chess || !m) continue;
    play(chess, m);
    const r = await worker.search(
      { fen: chess.fen(), multipv: GIFT_CHECK.lines, depth: GIFT_CHECK.depth, movetime: GIFT_CHECK.movetime },
      { supersede: opts.supersede ?? false },
    );
    if (!r) break;
    if (giftHolds(r, c, opts.bestBeforeCp ?? 0)) out.push(c);
  }
  return out;
}
