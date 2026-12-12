// The look-closer nudge (DESIGN.md 8.1): the trigger rule as a pure function, and the limits on how
// often it may show. P0 is the position before the player's move and P1 the position after it.
import type { Chess, Move } from 'chess.js';
import type { Color, PieceSymbol, Square, Threat } from '../chess/types';
import { PIECE_NAME, PIECE_VALUE } from '../chess/types';
import { threats, threatsIn } from '../chess/exchange';
import { fileIndex, kingSquare, materialPoints, opposite, playUci, rankIndex, sanOf, squareAt, tryLoad, uciOf } from '../chess/rules';
import type { Mark } from '../coach/types';

/** Rule C: the score must fall by at least this much (cp) for a piece nudge. */
export const PIECE_DROP_CP = 150;
/** "Deeper tactics" (Grown-Up option): any fall of this much or more. */
export const DEEPER_DROP_CP = 250;
/** Rule B: the player's best score in P0 must be at least this for a stalemate nudge. */
export const STALEMATE_BEST_CP = 300;
/** Rule B without engine numbers: the player must lead by this many piece points. */
const STALEMATE_LEAD_POINTS = 3;

export interface NudgeSettings {
  /** "Pawns too": a pawn that can be won counts (gain 1 instead of 2) */
  pawnsToo: boolean;
  /** "Deeper tactics": fire on a drop of 250 cp or more, whatever the cause */
  deeperTactics: boolean;
}

export interface NudgeInput {
  /** P0, the player to move */
  fenBefore: string;
  /** the player's move in P0 */
  uci: string;
  player: Color;
  /** best score of P0 from the `facts` search, cp, player's point of view */
  bestScoreP0?: number;
  /** score of P1 from the `quick` search, cp, from the side to move in P1 (the opponent) */
  quickScoreP1?: number;
  /** the `quick` search's best move in P1 (UCI): fills {reply} and the arrow of a deeper-tactics nudge */
  quickBestP1?: string;
  settings: NudgeSettings;
  /** the engine did not answer in time (900 ms) or is down: decide on pieces alone */
  engineMissing?: boolean;
}

export type NudgeType = 'piece' | 'king' | 'stalemate' | 'deeper';
export type NudgeLineId = 'nudge.moved' | 'nudge.other' | 'nudge.king' | 'nudge.stalemate' | 'nudge.deeper';
export type NudgeShowLineId = 'nudge.show.piece' | 'nudge.show.king' | 'nudge.show.stalemate' | 'nudge.show.deeper';

export interface NudgePiece {
  square: Square;
  piece: PieceSymbol;
}

export interface Nudge {
  type: NudgeType;
  /** the piece to wobble: the piece in danger, the player's king (king), the stalemated king (stalemate) */
  victim?: NudgePiece;
  /** the opponent's piece that takes (piece) or mates (king) */
  attacker?: NudgePiece;
  /** the opponent's mating reply in P1, UCI (king) */
  mateMove?: string;
  /** the victim is the piece that just moved */
  moved: boolean;
  /** bestScoreP0 - scoreForPlayer(P1), cp, when the engine numbers were there */
  drop?: number;
  /** the question, asked with no marks */
  lineId: NudgeLineId;
  /** the line said when the marks show (after 6 s or a tap on the owl) */
  showLineId: NudgeShowLineId;
  showMarks: Mark[];
  /** slot values: piece, attacker, san (the player's move), reply (the opponent's answer), sq (victim square) */
  slots: Record<string, string>;
}

/** Captures in P1 worth a nudge, ordered for picking the victim: highest gain, then the moved piece, then the most valuable. */
function nudgeThreats(all: readonly Threat[], minGain: number, movedTo: Square): Threat[] {
  return all
    .filter((t) => t.gain >= minGain)
    .sort(
      (a, b) =>
        b.gain - a.gain ||
        Number(b.victimSquare === movedTo) - Number(a.victimSquare === movedTo) ||
        PIECE_VALUE[b.victimPiece] - PIECE_VALUE[a.victimPiece] ||
        PIECE_VALUE[a.attackerPiece] - PIECE_VALUE[b.attackerPiece],
    );
}

function mateReplies(p1: Chess): Move[] {
  return p1.moves({ verbose: true }).filter((m) => m.san.endsWith('#'));
}

/** P0 had a legal move, other than the one played, after which the opponent has no mate in one. */
function hadMateFreeMove(fenBefore: string, played: string): boolean {
  const chess = tryLoad(fenBefore);
  if (!chess) return false;
  for (const m of chess.moves({ verbose: true })) {
    if (uciOf(m) === played) continue;
    chess.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
    const safe = chess.isCheckmate() || mateReplies(chess).length === 0;
    chess.undo();
    if (safe) return true;
  }
  return false;
}

/** Value won by a move's own capture, counting a promotion as the new piece minus the pawn. */
function ownCaptureValue(m: Move): number {
  return (m.captured ? PIECE_VALUE[m.captured] : 0) + (m.promotion ? PIECE_VALUE[m.promotion] - 1 : 0);
}

/**
 * The pieces-only rule (8.1 flow, step 2): the move's own capture value minus the best gain it hands
 * the opponent is -2 or worse, and another legal move does at least 2 points better on that sum.
 */
function piecesOnlyFires(fenBefore: string, played: Move, playedSum: number, minGain: number): boolean {
  if (playedSum > -2) return false;
  const chess = tryLoad(fenBefore);
  if (!chess) return false;
  for (const m of chess.moves({ verbose: true })) {
    if (m.from === played.from && m.to === played.to && m.promotion === played.promotion) continue;
    chess.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
    const top = threatsIn(chess).find((t) => t.gain >= minGain);
    chess.undo();
    if (ownCaptureValue(m) - (top?.gain ?? 0) >= playedSum + 2) return true;
  }
  return false;
}

/** The capture behind a threat, as UCI (a pawn taking onto the last rank promotes to a queen, as in exchange.ts). */
function captureUci(t: Threat): string {
  const promotes = t.attackerPiece === 'p' && (t.to[1] === '1' || t.to[1] === '8');
  return `${t.from}${t.to}${promotes ? 'q' : ''}`;
}

function kingNeighbours(sq: Square): Square[] {
  const out: Square[] = [];
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (df === 0 && dr === 0) continue;
      const n = squareAt(fileIndex(sq) + df, rankIndex(sq) + dr);
      if (n) out.push(n);
    }
  }
  return out;
}

/**
 * The trigger rule of 8.1, checked after every player move before the opponent answers:
 * A king (pure rules), B stalemate, C piece, then "Deeper tactics" when that setting is on.
 * Returns null when nothing should be said. It does not apply the limits: see nudgeAllowed.
 */
export function checkNudge(input: NudgeInput): Nudge | null {
  const { fenBefore, uci, player, settings } = input;
  // loaded as P0; it is P1 once the player's move is played on it
  const p1 = tryLoad(fenBefore);
  if (!p1 || p1.turn() !== player) return null;
  const move = playUci(p1, uci);
  if (!move || p1.isCheckmate()) return null;
  const fenAfter = p1.fen();
  const opponent = opposite(player);
  const best = input.engineMissing ? undefined : input.bestScoreP0;
  const quick = input.engineMissing ? undefined : input.quickScoreP1;
  const drop = best !== undefined && quick !== undefined ? best + quick : undefined;
  const base = { san: move.san };

  // A. king: an opponent reply is checkmate, and P0 had a move that does not allow that
  const mates = mateReplies(p1);
  if (mates.length > 0 && hadMateFreeMove(fenBefore, uciOf(move))) {
    const mate = mates[0];
    const king = kingSquare(p1, player);
    const nudge: Nudge = {
      type: 'king',
      attacker: { square: mate.from, piece: mate.piece },
      mateMove: uciOf(mate),
      moved: king === move.to,
      lineId: 'nudge.king',
      showLineId: 'nudge.show.king',
      showMarks: [{ type: 'arrow-attack', from: mate.from, to: mate.to }],
      slots: { ...base, piece: PIECE_NAME.k, attacker: PIECE_NAME[mate.piece], reply: mate.san },
    };
    if (king) nudge.victim = { square: king, piece: 'k' };
    if (drop !== undefined) nudge.drop = drop;
    return nudge;
  }

  // B. stalemate, when the player was clearly better
  if (p1.isStalemate()) {
    const ahead =
      best !== undefined
        ? best >= STALEMATE_BEST_CP
        : materialPoints(p1, player) - materialPoints(p1, opponent) >= STALEMATE_LEAD_POINTS;
    const king = kingSquare(p1, opponent);
    if (!ahead || !king) return null;
    const unsafe = kingNeighbours(king).filter((sq) => p1.get(sq)?.color !== opponent);
    return {
      type: 'stalemate',
      victim: { square: king, piece: 'k' },
      moved: false,
      lineId: 'nudge.stalemate',
      showLineId: 'nudge.show.stalemate',
      showMarks: unsafe.map((square) => ({ type: 'unsafe', square })),
      slots: base,
    };
  }
  if (p1.isGameOver()) return null;

  // C. piece: a capture with gain 2 or more (1 with "Pawns too"), and the score falls by 150 cp or more
  const minGain = settings.pawnsToo ? 1 : 2;
  const t = nudgeThreats(threats(fenAfter), minGain, move.to);
  const fires =
    t.length > 0 &&
    (drop !== undefined ? drop >= PIECE_DROP_CP : piecesOnlyFires(fenBefore, move, ownCaptureValue(move) - t[0].gain, minGain));
  if (fires) {
    const v = t[0];
    const moved = v.victimSquare === move.to;
    const nudge: Nudge = {
      type: 'piece',
      victim: { square: v.victimSquare, piece: v.victimPiece },
      attacker: { square: v.from, piece: v.attackerPiece },
      moved,
      lineId: moved ? 'nudge.moved' : 'nudge.other',
      showLineId: 'nudge.show.piece',
      showMarks: [
        { type: 'arrow-attack', from: v.from, to: v.victimSquare },
        { type: 'danger', square: v.victimSquare },
      ],
      slots: {
        ...base,
        piece: PIECE_NAME[v.victimPiece],
        attacker: PIECE_NAME[v.attackerPiece],
        reply: sanOf(fenAfter, captureUci(v)),
        sq: v.victimSquare,
      },
    };
    if (drop !== undefined) nudge.drop = drop;
    return nudge;
  }

  // Deeper tactics (Grown-Up option): a big fall in the score, whatever the cause
  if (settings.deeperTactics && drop !== undefined && drop >= DEEPER_DROP_CP) {
    const nudge: Nudge = {
      type: 'deeper',
      moved: false,
      drop,
      lineId: 'nudge.deeper',
      showLineId: 'nudge.show.deeper',
      showMarks: [],
      slots: base,
    };
    const reply = input.quickBestP1;
    const replySan = reply ? sanOf(fenAfter, reply) : undefined;
    // sanOf hands back the UCI string itself when the move is not legal in P1
    if (reply && replySan && replySan !== reply) {
      nudge.showMarks = [{ type: 'arrow-attack', from: reply.slice(0, 2) as Square, to: reply.slice(2, 4) as Square }];
      nudge.slots = { ...base, reply: replySan };
    }
    return nudge;
  }
  return null;
}

// ------------------------------------------------------------------------------------------ limits

/** At most this many nudges in one turn; a further unsafe move is played with no comment. */
export const NUDGE_MAX_PER_TURN = 2;
/** Player moves of quiet after two "Play it anyway" answers in a row. */
export const NUDGE_QUIET_MOVES = 3;

export interface NudgeLimits {
  /** nudges shown in the current turn */
  shownThisTurn: number;
  /** "Play it anyway" answers in a row */
  anywayInRow: number;
  /** player moves left in the quiet spell */
  quietMoves: number;
}

export const NUDGE_LIMITS_START: NudgeLimits = { shownThisTurn: 0, anywayInRow: 0, quietMoves: 0 };

export interface NudgeGate {
  /** the look-closer setting is on for this mode */
  enabled: boolean;
  /** practice is open */
  practice?: boolean;
  /** a demo is running */
  demo?: boolean;
  gameOver?: boolean;
  limits: NudgeLimits;
}

/**
 * Whether a nudge of this type may show now: never in practice, a demo or after the game, at most twice
 * in one turn, and no piece (or deeper) nudge during the quiet spell. King and stalemate nudges ignore
 * the quiet spell.
 */
export function nudgeAllowed(gate: NudgeGate, type: NudgeType): boolean {
  if (!gate.enabled || gate.practice || gate.demo || gate.gameOver) return false;
  if (gate.limits.shownThisTurn >= NUDGE_MAX_PER_TURN) return false;
  if (gate.limits.quietMoves > 0 && type !== 'king' && type !== 'stalemate') return false;
  return true;
}

/**
 * - `shown`: a nudge opened.
 * - `retry`: "Try another square", Take back, or a piece picked up while it was open: the move goes back.
 * - `anyway`: "Play it anyway": the move stands.
 * - `committed`: a move stands with no nudge open (a safe move, or one played with no comment).
 * - `new-game`: start over.
 */
export type NudgeEvent = 'shown' | 'retry' | 'anyway' | 'committed' | 'new-game';

export function nudgeLimitsAfter(limits: NudgeLimits, event: NudgeEvent): NudgeLimits {
  switch (event) {
    case 'shown':
      return { ...limits, shownThisTurn: limits.shownThisTurn + 1 };
    case 'retry':
      return { ...limits, anywayInRow: 0 };
    case 'anyway': {
      const inRow = limits.anywayInRow + 1;
      if (inRow >= 2) return { shownThisTurn: 0, anywayInRow: 0, quietMoves: NUDGE_QUIET_MOVES };
      return { shownThisTurn: 0, anywayInRow: inRow, quietMoves: Math.max(0, limits.quietMoves - 1) };
    }
    case 'committed':
      return { ...limits, shownThisTurn: 0, quietMoves: Math.max(0, limits.quietMoves - 1) };
    case 'new-game':
      return NUDGE_LIMITS_START;
  }
}
