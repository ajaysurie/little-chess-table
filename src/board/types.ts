// Types shared by the board components. Presentational: the board never calls chess.js.
import type { Color, PieceSymbol, Square } from '../chess/types';
import type { Mark } from '../coach/types';

/** colour + piece letter, the same names as the piece files: 'wp', 'bk', ... */
export type PieceCode = `${Color}${PieceSymbol}`;

export type PromotionPiece = 'q' | 'n' | 'r' | 'b';

/** a square a selected piece may move to */
export interface LegalTarget {
  to: Square;
  capture: boolean;
}

export interface Point {
  x: number;
  y: number;
}

/** A demo acted out by ghosts over the real board (DESIGN.md 8.3). Times are from the start. */
export interface DemoStep {
  atMs: number;
  /** marks shown from this step on; ghost marks with the same piece glide from step to step */
  marks: Mark[];
  /** real pieces dim to 55% */
  dim: boolean;
  /** real pieces on these squares fade out for this step */
  hide?: Square[];
}

export interface DemoScript {
  durationMs: number;
  steps: DemoStep[];
}

/** names used in onSound; a subset of audio/types SoundName */
export type BoardSound = 'pickup' | 'clack' | 'thud' | 'tok';
