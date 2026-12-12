// Shared coach types: marks the board draws (DESIGN.md 3.6), intents (7.3), plans (7.5).
import type { DemoScript as BoardDemoScript } from '../board/types';
import type { PieceSymbol, Square } from '../chess/types';

export type Mode = 'kid' | 'grownup';

export type MarkType =
  /** idea arrow: try this (brass) */
  | 'arrow-idea'
  /** attack arrow: this can take that (terracotta) */
  | 'arrow-attack'
  /** danger ring: this piece can be taken (terracotta ring with halo, breathes) */
  | 'danger'
  /** target ring: you can take this (brass ring) */
  | 'target'
  /** safe dot (sage) */
  | 'safe'
  /** unsafe ring: this square is attacked (small terracotta ring) */
  | 'unsafe'
  /** guard line: this protects that (sage line with round knots, no head) */
  | 'guard'
  /** check glow under a king */
  | 'check'
  /** a sage shimmer passes over the piece(s) once */
  | 'shimmer'
  /** a ghost piece for demos, the piece image at 55% */
  | 'ghost'
  /** brass disc with a numeral, demo order */
  | 'step'
  /** endgame "box": a sage outline around a set of squares */
  | 'box'
  /** en passant demo: dotted trail of a pawn's two-step */
  | 'trail'
  /** selection-style ring a hint uses to point at the piece to move (brass) */
  | 'focus';

export interface Mark {
  type: MarkType;
  /** arrows, guard lines, trails */
  from?: Square;
  to?: Square;
  /** rings, dots, glow, ghost, step, shimmer, focus */
  square?: Square;
  /** box outline, shimmer over many pieces */
  squares?: Square[];
  /** ghost piece code like 'wq' */
  piece?: string;
  /** step number */
  n?: number;
  /** softer secondary suggestion arrow */
  faint?: boolean;
}

export type Intent =
  | 'STOP'
  | 'UNDO'
  | 'NEW_GAME'
  | 'REPEAT'
  | 'EXPLAIN'
  | 'SAFE'
  | 'TAKE'
  | 'WHY'
  | 'HINT'
  | 'WINNING'
  | 'BEST'
  | 'THREAT'
  | 'POSITION'
  | 'OTHER';

export type ExplainTopic =
  | PieceSymbol
  | 'castling'
  | 'enPassant'
  | 'promotion'
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'discoveredAttack'
  | 'develop'
  | 'center'
  | 'trade'
  | 'check'
  | 'checkmate'
  | 'stalemate';

export interface ParsedIntent {
  intent: Intent;
  piece?: PieceSymbol;
  square?: Square;
  topic?: ExplainTopic;
  /** the cleaned text that was parsed */
  text: string;
}

/** A line id from Appendix B, such as 'safe.free' or 'hint.take.3'. */
export type LineId = string;

export interface ConceptChip {
  /** Short title shown on Ollie's card: "Develop", "Fork", "Castle", "Chase the queen"... */
  chip: string;
  /** Real chess keyword this move teaches */
  term: string;
  /** Optional grown-up detail revealed when tapping/long-pressing the chip */
  detail?: string;
}

export interface CoachPlan {
  /** drawn the moment the plan exists */
  marks: Mark[];
  lineId: LineId;
  slots: Record<string, string>;
  /** Direct pre-composed text (used by concept-driven suggestions so the line always matches the concept). */
  directText?: string;
  /** Concept badge displayed on Ollie's card */
  concept?: ConceptChip;
  /** the coach asks before it shows (take.ask, first hint step) */
  ask?: boolean;
  /** at most one small follow-up button */
  followUp?: 'show-me' | 'tell-more' | 'another-idea';
  /** optional 1-3 move animated board preview ("Watch why") */
  demo?: BoardDemoScript;
  /** ids of facts a language model may name in `show` */
  factIds?: string[];
}
