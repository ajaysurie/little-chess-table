// Sample positions, mark sets and demo scripts for the board harness (?harness=marks).
import type { DemoScript } from '../board/types';
import type { Mark } from '../coach/types';

export interface MarkSample {
  name: string;
  fen: string;
  marks: Mark[];
}

/** the Italian position of U6, white to move */
export const ITALIAN = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
/** en passant is legal: e5xd6 (U5) */
export const EN_PASSANT = 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';

export const MARK_SAMPLES: MarkSample[] = [
  {
    name: 'coach marks',
    fen: ITALIAN,
    marks: [
      { type: 'arrow-idea', from: 'f3', to: 'g5' },
      { type: 'arrow-attack', from: 'c5', to: 'f2' },
      { type: 'guard', from: 'e1', to: 'f2' },
      { type: 'danger', square: 'c4' },
      { type: 'target', square: 'f7' },
      { type: 'safe', square: 'd3' },
      { type: 'unsafe', square: 'b5' },
      { type: 'unsafe', square: 'd5' },
      { type: 'focus', square: 'f3' },
      { type: 'check', square: 'e8' },
      { type: 'shimmer', squares: ['a2', 'b2', 'c2'] },
    ],
  },
  {
    name: 'arrows the other way',
    fen: ITALIAN,
    marks: [
      { type: 'arrow-idea', from: 'e1', to: 'g1' },
      { type: 'arrow-attack', from: 'c6', to: 'd4' },
      { type: 'guard', from: 'd2', to: 'e3' },
      { type: 'guard', from: 'f2', to: 'e3' },
      { type: 'danger', square: 'e4' },
      { type: 'safe', square: 'e3' },
    ],
  },
  {
    name: 'demo marks',
    fen: EN_PASSANT,
    marks: [
      { type: 'trail', from: 'd7', to: 'd5' },
      { type: 'focus', square: 'd6' },
      { type: 'ghost', square: 'd6', piece: 'wp' },
      { type: 'step', square: 'd5', n: 1 },
      { type: 'step', square: 'd6', n: 2 },
      { type: 'box', squares: ['f5', 'g5', 'h5', 'f4', 'g4', 'h4'] },
      { type: 'safe', square: 'b3' },
    ],
  },
];

/** castling (8.3): the ghost king slides two squares, then the ghost rook jumps over him */
export const CASTLING_DEMO: DemoScript = {
  durationMs: 3800,
  steps: [
    { atMs: 0, dim: true, hide: ['e1', 'h1'], marks: [{ type: 'ghost', square: 'e1', piece: 'wk' }, { type: 'ghost', square: 'h1', piece: 'wr' }] },
    {
      atMs: 700,
      dim: true,
      hide: ['e1', 'h1'],
      marks: [
        { type: 'ghost', square: 'g1', piece: 'wk' },
        { type: 'ghost', square: 'h1', piece: 'wr' },
        { type: 'step', square: 'g1', n: 1 },
      ],
    },
    {
      atMs: 1800,
      dim: true,
      hide: ['e1', 'h1'],
      marks: [
        { type: 'ghost', square: 'g1', piece: 'wk' },
        { type: 'ghost', square: 'f1', piece: 'wr' },
        { type: 'step', square: 'g1', n: 1 },
        { type: 'step', square: 'f1', n: 2 },
      ],
    },
  ],
};

/** en passant (8.3): the enemy pawn's two-step as a dotted trail, the skipped square glows brass,
 *  then the ghost pawn takes onto that square and the passed pawn fades */
export const EN_PASSANT_DEMO: DemoScript = {
  durationMs: 4200,
  steps: [
    {
      atMs: 0,
      dim: true,
      hide: ['d5', 'e5'],
      marks: [
        { type: 'ghost', square: 'd7', piece: 'bp' },
        { type: 'ghost', square: 'e5', piece: 'wp' },
      ],
    },
    {
      atMs: 500,
      dim: true,
      hide: ['d5', 'e5'],
      marks: [
        { type: 'ghost', square: 'd5', piece: 'bp' },
        { type: 'ghost', square: 'e5', piece: 'wp' },
        { type: 'trail', from: 'd7', to: 'd5' },
        { type: 'focus', square: 'd6' },
        { type: 'step', square: 'd5', n: 1 },
      ],
    },
    {
      atMs: 2000,
      dim: true,
      hide: ['d5', 'e5'],
      marks: [
        { type: 'ghost', square: 'd6', piece: 'wp' },
        { type: 'focus', square: 'd6' },
        { type: 'step', square: 'd6', n: 2 },
      ],
    },
  ],
};
