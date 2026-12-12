// Practice data shapes (DESIGN.md 8.4, 9.4). Plain data, so a position travels unchanged through the
// generator worker, localStorage and the static starter JSON.
import type { Square } from '../chess/types';

export type PracticeType = 'spot' | 'save' | 'spot-save' | 'take' | 'safe-or-not' | 'find-safe';

/** Easiest first. A set shows its positions in this order. */
export const PRACTICE_TYPES: readonly PracticeType[] = ['spot', 'take', 'save', 'find-safe', 'safe-or-not', 'spot-save'];

/** Spot, Save and Spot and save share one recipe, so a position made for one serves the other two. */
export const SAVE_FAMILY: readonly PracticeType[] = ['spot', 'save', 'spot-save'];

export type Tier = 1 | 2 | 3 | 4 | 5;
export const TIERS: readonly Tier[] = [1, 2, 3, 4, 5];

export interface ShownMove {
  from: Square;
  to: Square;
}

export interface PracticePosition {
  /** the same position and question always get the same id */
  id: string;
  /** The player is the side to move. Generated positions are always white to move. */
  fen: string;
  type: PracticeType;
  tier: Tier;
  /** the player's pieces the other side could win now (victim squares) */
  inDanger: Square[];
  /** the piece the line names: Save's victim, the Find-the-safe-square piece, the Safe-or-not piece */
  piece?: Square;
  /** Safe or not: the move the idea arrow shows */
  shownMove?: ShownMove;
  /** Safe or not: what the exchange calculation says about the shown square */
  answerSafe?: boolean;
  /** made from a nudge in his own game; it keeps his colours, so it can be black to move */
  fromOwnGame?: boolean;
}

/** Progress for one type (saved under `practice.tiers[type]`, DESIGN.md 9.4). */
export interface TypeProgress {
  tier: number;
  /** right on the first try, oldest first, at most 5 */
  last: boolean[];
  /**
   * Same order as `last`: needed help (the attack line showed after 2 tries that did not work).
   * Optional so a record shaped exactly like 9.4 still loads; it is rebuilt from `last` when missing.
   */
  help?: boolean[];
}

/** One position from his own games (saved under `practice.pool`). */
export interface PoolEntry {
  fenBefore: string;
  /** the move the nudge was about, UCI */
  move: string;
  /** square of the piece the nudge warned about, in the position after the move */
  victim: string;
  solvedFirstTry: number;
}

/** The saved practice record (DESIGN.md 9.4). */
export interface PracticeRecord {
  tiers: Record<string, TypeProgress>;
  pool: PoolEntry[];
  /** engine-checked positions waiting for a set, each one `encodePosition` output */
  ready: string[];
}

/** What a nudge hands to the pool. */
export interface NudgeSample {
  fenBefore: string;
  move: string;
  victim: string;
}

/** Main thread to generator worker. */
export interface GeneratorRequest {
  /** echoed back so the caller can match answers to requests */
  id: number;
  seed: number;
  type: PracticeType;
  tier: Tier;
}

/** Generator worker to main thread: a rule-checked candidate, or null after 600 tries. */
export interface GeneratorResponse {
  id: number;
  seed: number;
  type: PracticeType;
  tier: Tier;
  position: PracticePosition | null;
  tries: number;
}
