// Shared chess types (DESIGN.md 6.4 to 6.6). Pure data: no React, no DOM, no engine.
import type { Color, PieceSymbol, Square } from 'chess.js';

export type { Color, PieceSymbol, Square };

/** Piece values used by the exchange calculation. The king never gets traded. */
export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export type ThreatKind = 'free' | 'bullied' | 'outnumbered';

/** One capture by the side to move that wins material (gain >= 1). */
export interface Threat {
  from: Square;
  to: Square;
  /** For en passant this is the passed pawn's square, not `to`. */
  victimSquare: Square;
  victimPiece: PieceSymbol;
  attackerPiece: PieceSymbol;
  gain: number;
  kind: ThreatKind;
  enPassant: boolean;
}

export type Purpose =
  | 'gift'
  | 'gave-check'
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'discovered-attack'
  | 'threatens-mate'
  | 'took-free-piece'
  | 'traded'
  | 'took-piece'
  | 'moved-out-of-danger'
  | 'attacks-free-piece'
  | 'attacks-piece'
  | 'guards-piece'
  | 'blocks-your-threat'
  | 'castled'
  | 'promoted'
  | 'early-queen'
  | 'pawn-chases-piece'
  | 'opened-line'
  | 'developed'
  | 'took-centre'
  | 'controls-centre'
  | 'prepares-castling'
  | 'connects-rooks'
  | 'rook-to-open-file'
  | 'improved-piece';

/** Squares that go with a purpose, so the coach can draw it. */
export interface PurposeDetail {
  purpose: Purpose;
  /** the piece that moved */
  piece: PieceSymbol;
  /** attack arrow / guard line endpoints, target ring square, line-opening piece */
  from?: Square;
  to?: Square;
  victimSquare?: Square;
  victimPiece?: PieceSymbol;
  guardSquare?: Square;
  guardPiece?: PieceSymbol;
  behindSquare?: Square;
  behindPiece?: PieceSymbol;
  targets?: Square[];
  pinnedSquare?: Square;
  threatSan?: string;
}

export type ConceptId =
  | 'checkmate'
  | 'escape-check'
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'discovered-attack'
  | 'win-piece'
  | 'save-piece'
  | 'defend'
  | 'castle'
  | 'promote'
  | 'chase-queen'
  | 'develop'
  | 'center'
  | 'open-diagonal'
  | 'open-file'
  | 'connect-rooks'
  | 'trade'
  | 'check'
  | 'activate';

/** Real chess concepts that earn a stamp in the player's notebook when played unprompted. */
export type StampKind =
  | 'develop'
  | 'center'
  | 'castle'
  | 'defend'
  | 'chase-queen'
  | 'fork'
  | 'pin'
  | 'discovered-attack'
  | 'win-piece'
  | 'open-diagonal'
  | 'connect-rooks'
  | 'promote';

export interface MoveFacts {
  san: string;
  uci: string;
  from: Square;
  to: Square;
  color: Color;
  piece: PieceSymbol;
  captured?: PieceSymbol;
  gaveCheck: boolean;
  castled: boolean;
  enPassant: boolean;
  promotion?: PieceSymbol;
  /** ordered; the first one is the one to say */
  purposes: Purpose[];
  /** one entry per purpose, same order */
  details: PurposeDetail[];
  /** set by the opponent when it left a piece open on purpose */
  gift: boolean;
  /** named chess opening entered by this move, if any */
  opening?: { eco: string; name: string; family: string; kidLine: string; grownupIdea?: string };
}

export type MotifKind =
  | 'fork'
  | 'pin'
  | 'pinToPiece'
  | 'skewer'
  | 'discoveredCheck'
  | 'doubleCheck'
  | 'discoveredAttack'
  | 'castling'
  | 'enPassant'
  | 'promotion';

/** The six secrets Kid can collect (DESIGN.md 8.3). */
export type SecretKind = 'castling' | 'enPassant' | 'promotion' | 'fork' | 'pin' | 'discoveredCheck';

export interface MotifMove {
  from: Square;
  to: Square;
  san: string;
  uci: string;
  promotion?: PieceSymbol;
}

export interface Motif {
  kind: MotifKind;
  /** available: the side to move could play it now. played: it just happened. */
  status: 'available' | 'played';
  by: Color;
  move: MotifMove;
  /** the piece doing the tactic (after the move) */
  square: Square;
  /** fork targets, pin/skewer front piece and the piece behind, checkers */
  targets?: Square[];
  pinned?: Square;
  behind?: Square;
  checkers?: Square[];
  /** true once the engine rule in 6.6 has confirmed it (always true for castling, en passant, promotion) */
  confirmed: boolean;
}

/** One engine line, converted so scoreCp is from the side to move of the searched position. */
export interface EngineLine {
  uci: string;
  san: string;
  scoreCp: number;
  /** mate in N from the side to move (negative: getting mated) */
  mate?: number;
  pv: string[];
  depth: number;
  /** win, draw, loss in parts per thousand, side to move */
  wdl?: [number, number, number];
}

export type GamePhase = 'opening' | 'middle' | 'endgame';

export interface PositionFacts {
  fen: string;
  player: Color;
  turn: Color;
  moveNumber: number;
  inCheck: boolean;
  /** my pieces the other side could win now */
  myDanger: Threat[];
  /** their pieces I could win now */
  myChances: Threat[];
  /** for each of my attacked pieces, who protects it */
  guards: Partial<Record<Square, Square[]>>;
  best?: { uci: string; san: string; scoreCp: number; pv: string[]; depth: number };
  alternatives: { uci: string; san: string; scoreCp: number }[];
  lastOpponentMove?: MoveFacts;
  motifs: Motif[];
  material: { mine: number; theirs: number };
  phase: GamePhase;
  opening?: { eco: string; name: string };
}
