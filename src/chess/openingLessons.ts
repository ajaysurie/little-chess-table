// Guided opening trainer catalog: 6 classic starter openings (4 as White, 2 as Black).
// Each opening walks the player through 4-5 foundational moves with kid and grown-up explanations
// while the opponent plays classic mainline replies, then hands off seamlessly into a live game.
import type { Color, Square } from './types';
import { parseUci } from './rules';

export type OpeningLessonId = 'italian' | 'london' | 'queens-gambit' | 'ruy-lopez' | 'sicilian' | 'french';

export interface OpeningStep {
  /** Move in UCI notation (e.g. 'e2e4') */
  uci: string;
  /** Standard algebraic notation (e.g. 'e4', 'Nf3', 'O-O') */
  san: string;
  /** Kid-friendly explanation (only needed on the player's turns) */
  kidLine?: string;
  /** Grown-up explanation with notation and strategic idea */
  grownupLine?: string;
}

export interface OpeningLesson {
  id: OpeningLessonId;
  name: string;
  eco: string;
  side: Color;
  tagline: string;
  moves: readonly OpeningStep[];
  /** Shown once the guided opening moves are complete and normal play begins */
  kidSummary: string;
  grownupSummary: string;
}

export const OPENING_LESSONS: readonly OpeningLesson[] = [
  {
    id: 'italian',
    name: 'Italian Game',
    eco: 'C50',
    side: 'w',
    tagline: 'Fast development & center attack',
    moves: [
      {
        uci: 'e2e4',
        san: 'e4',
        kidLine: 'Start by putting a pawn in the center so your bishop and queen can get out.',
        grownupLine: '1.e4 claims central space and opens lines for your queen and light-squared bishop.',
      },
      { uci: 'e7e5', san: 'e5' },
      {
        uci: 'g1f3',
        san: 'Nf3',
        kidLine: 'Develop your knight toward the middle and attack their center pawn.',
        grownupLine: '2.Nf3 develops a knight with tempo, attacking e5 and preparing to castle.',
      },
      { uci: 'b8c6', san: 'Nc6' },
      {
        uci: 'f1c4',
        san: 'Bc4',
        kidLine: 'Italian Game! Aim your bishop at the weak pawn right beside their king.',
        grownupLine: '3.Bc4 enters the Italian Game, eyeing the weak f7 square and clearing the kingside.',
      },
      { uci: 'f8c5', san: 'Bc5' },
      {
        uci: 'c2c3',
        san: 'c3',
        kidLine: 'Set up your next pawn to march into the center.',
        grownupLine: '4.c3 prepares d4 to build a strong central pawn duo.',
      },
      { uci: 'g8f6', san: 'Nf6' },
      {
        uci: 'd2d4',
        san: 'd4',
        kidLine: 'Strike in the center! Next, castle to keep your king safe.',
        grownupLine: '5.d4 challenges the center immediately, opening lines while Black is still uncastled.',
      },
    ],
    kidSummary: 'You played the Italian Game! Now play on from here — castle and bring out the rest of your pieces.',
    grownupSummary: 'Italian Game setup complete (5.d4). Play on from here: castle kingside and connect your rooks.',
  },
  {
    id: 'london',
    name: 'London System',
    eco: 'D02',
    side: 'w',
    tagline: 'Solid pyramid setup for any game',
    moves: [
      {
        uci: 'd2d4',
        san: 'd4',
        kidLine: 'Claim the center with your queen pawn.',
        grownupLine: '1.d4 stakes out central space with immediate protection from your queen.',
      },
      { uci: 'd7d5', san: 'd5' },
      {
        uci: 'c1f4',
        san: 'Bf4',
        kidLine: 'London System! Bring your bishop outside the pawn chain before closing it.',
        grownupLine: '2.Bf4 defines the London System, developing the bishop outside the pawn chain before playing e3.',
      },
      { uci: 'g8f6', san: 'Nf6' },
      {
        uci: 'e2e3',
        san: 'e3',
        kidLine: 'Build a sturdy pawn triangle to guard the center.',
        grownupLine: '3.e3 locks in the solid pawn structure and opens the diagonal for your other bishop.',
      },
      { uci: 'e7e6', san: 'e6' },
      {
        uci: 'g1f3',
        san: 'Nf3',
        kidLine: 'Develop your knight so it controls the middle and gets ready to castle.',
        grownupLine: '4.Nf3 reinforces d4 and eyes the key e5 outpost.',
      },
      { uci: 'c7c5', san: 'c5' },
      {
        uci: 'c2c3',
        san: 'c3',
        kidLine: 'Finish the London pyramid so your center pawn is rock-solid.',
        grownupLine: '5.c3 completes the classic London pyramid (c3-d4-e3), keeping the center unshakeable.',
      },
    ],
    kidSummary: 'You built the London System pyramid! Next, bring out your other bishop and knight, then castle.',
    grownupSummary: 'London System pyramid complete. Continue with Bd3, Nbd2, and O-O.',
  },
  {
    id: 'queens-gambit',
    name: "Queen's Gambit",
    eco: 'D06',
    side: 'w',
    tagline: 'Offer a wing pawn to rule the center',
    moves: [
      {
        uci: 'd2d4',
        san: 'd4',
        kidLine: 'Start by placing your queen pawn firmly in the center.',
        grownupLine: '1.d4 grabs central space.',
      },
      { uci: 'd7d5', san: 'd5' },
      {
        uci: 'c2c4',
        san: 'c4',
        kidLine: "Queen's Gambit! Challenge their center pawn from the side.",
        grownupLine: "2.c4 is the Queen's Gambit — offering a wing pawn to deflect Black's center pawn.",
      },
      { uci: 'e7e6', san: 'e6' },
      {
        uci: 'b1c3',
        san: 'Nc3',
        kidLine: 'Develop your knight to add more pressure on the center.',
        grownupLine: '3.Nc3 develops naturally and increases pressure on d5.',
      },
      { uci: 'g8f6', san: 'Nf6' },
      {
        uci: 'c1g5',
        san: 'Bg5',
        kidLine: 'Pin their knight to the piece behind it so it cannot move freely.',
        grownupLine: '4.Bg5 pins the f6 knight, indirectly undermining control of d5.',
      },
      { uci: 'f8e7', san: 'Be7' },
      {
        uci: 'e2e3',
        san: 'e3',
        kidLine: 'Open the path for your other bishop and guard your side pawn.',
        grownupLine: '5.e3 defends c4 and prepares Nf3, Bd3, and O-O.',
      },
    ],
    kidSummary: "Great Queen's Gambit! Keep developing your kingside pieces and castle next.",
    grownupSummary: "Queen's Gambit Declined setup complete. Play on with Nf3, Bd3, and O-O.",
  },
  {
    id: 'ruy-lopez',
    name: 'Ruy Lopez',
    eco: 'C60',
    side: 'w',
    tagline: 'Classic pressure on the center knight',
    moves: [
      {
        uci: 'e2e4',
        san: 'e4',
        kidLine: 'Start in the center with your king pawn.',
        grownupLine: '1.e4 opens lines and claims the center.',
      },
      { uci: 'e7e5', san: 'e5' },
      {
        uci: 'g1f3',
        san: 'Nf3',
        kidLine: 'Bring out your knight and attack their center pawn.',
        grownupLine: '2.Nf3 develops and immediately challenges e5.',
      },
      { uci: 'b8c6', san: 'Nc6' },
      {
        uci: 'f1b5',
        san: 'Bb5',
        kidLine: 'Ruy Lopez! Attack the knight that guards their center pawn.',
        grownupLine: '3.Bb5 enters the Ruy Lopez, pressuring the c6 knight defending e5.',
      },
      { uci: 'a7a6', san: 'a6' },
      {
        uci: 'b5a4',
        san: 'Ba4',
        kidLine: 'Step your bishop back to safety while keeping pressure on that diagonal.',
        grownupLine: '4.Ba4 keeps the bishop on the a4-e8 diagonal without giving up the bishop pair.',
      },
      { uci: 'g8f6', san: 'Nf6' },
      {
        uci: 'e1g1',
        san: 'O-O',
        kidLine: 'Castle! Tuck your king safely away and get your rook ready for the center.',
        grownupLine: '5.O-O secures your king and prepares Re1 to protect e4 and push c3-d4.',
      },
    ],
    kidSummary: 'You played the Ruy Lopez and castled! Play on from here — bring out your rook and other pieces.',
    grownupSummary: 'Classic Ruy Lopez (5.O-O) complete. Continue with Re1, c3, and d4.',
  },
  {
    id: 'sicilian',
    name: 'Sicilian Defense',
    eco: 'B20',
    side: 'b',
    tagline: 'Sharp counterattack as Black',
    moves: [
      { uci: 'e2e4', san: 'e4' },
      {
        uci: 'c7c5',
        san: 'c5',
        kidLine: 'Sicilian Defense! Fight for the center from the side instead of copying White.',
        grownupLine: '1...c5 enters the Sicilian Defense, fighting for d4 asymmetrically.',
      },
      { uci: 'g1f3', san: 'Nf3' },
      {
        uci: 'd7d6',
        san: 'd6',
        kidLine: 'Guard the middle squares and open a path for your light-square bishop.',
        grownupLine: '2...d6 controls e5 and prepares to develop your pieces smoothly.',
      },
      { uci: 'd2d4', san: 'd4' },
      {
        uci: 'c5d4',
        san: 'cxd4',
        kidLine: 'Trade your side pawn for their center pawn — now you have more center pawns!',
        grownupLine: '3...cxd4 trades a flank pawn for a central pawn and opens the half-open c-file.',
      },
      { uci: 'f3d4', san: 'Nxd4' },
      {
        uci: 'g8f6',
        san: 'Nf6',
        kidLine: 'Develop your knight and attack their center pawn right away.',
        grownupLine: '4...Nf6 develops with tempo by attacking the e4 pawn.',
      },
      { uci: 'b1c3', san: 'Nc3' },
      {
        uci: 'a7a6',
        san: 'a6',
        kidLine: 'Keep White pieces off this side square so you can build your counterattack.',
        grownupLine: '5...a6 is the Najdorf setup, stopping Bb5/Nb5 and preparing ...e5 or ...b5.',
      },
    ],
    kidSummary: 'You played the Sicilian Defense! Now develop your bishop and castle to stay safe.',
    grownupSummary: 'Sicilian Najdorf setup complete. Continue with ...e5 or ...e6, ...Be7, and ...O-O.',
  },
  {
    id: 'french',
    name: 'French Defense',
    eco: 'C00',
    side: 'b',
    tagline: 'Sturdy pawn chain & center strike',
    moves: [
      { uci: 'e2e4', san: 'e4' },
      {
        uci: 'e7e6',
        san: 'e6',
        kidLine: 'French Defense! Support your next pawn so it can march straight into the center.',
        grownupLine: '1...e6 enters the French Defense, preparing a well-supported ...d5 strike.',
      },
      { uci: 'd2d4', san: 'd4' },
      {
        uci: 'd7d5',
        san: 'd5',
        kidLine: 'Challenge their center pawn right away, backed up by your pawn behind it.',
        grownupLine: '2...d5 immediately contests the center with e6 backing it up.',
      },
      { uci: 'b1c3', san: 'Nc3' },
      {
        uci: 'g8f6',
        san: 'Nf6',
        kidLine: 'Develop your knight and put pressure on their center pawn.',
        grownupLine: '3...Nf6 develops and adds a second attacker to e4.',
      },
      { uci: 'e4e5', san: 'e5' },
      {
        uci: 'f6d7',
        san: 'Nfd7',
        kidLine: 'Tuck your knight back safely — next, strike at their pawn chain from the side!',
        grownupLine: '4...Nfd7 steps away cleanly and clears the path for the thematic ...c5 break.',
      },
    ],
    kidSummary: 'You built the French Defense! Next, push your side pawn to attack their pawn chain and castle.',
    grownupSummary: 'French Defense setup complete. Next, strike White’s center with ...c5 and finish developing.',
  },
];

export function getOpeningLesson(id: OpeningLessonId): OpeningLesson | undefined {
  return OPENING_LESSONS.find((l) => l.id === id);
}

/** How many moves belong to the player in this opening lesson. */
export function playerStepCount(lesson: OpeningLesson): number {
  return lesson.moves.filter((_, i) => (i % 2 === 0 ? 'w' : 'b') === lesson.side).length;
}

/** 1-based player step number for `plyIndex` in `lesson`. */
export function playerStepNumber(lesson: OpeningLesson, plyIndex: number): number {
  let n = 0;
  for (let i = 0; i <= plyIndex && i < lesson.moves.length; i++) {
    if ((i % 2 === 0 ? 'w' : 'b') === lesson.side) n++;
  }
  return n;
}

/** Extracts from/to squares for the step at `plyIndex`, or null if out of range. */
export function lessonStepSquares(lesson: OpeningLesson, plyIndex: number): { from: Square; to: Square } | null {
  const step = lesson.moves[plyIndex];
  if (!step) return null;
  const parsed = parseUci(step.uci);
  return parsed ? { from: parsed.from, to: parsed.to } : null;
}

/** Remaining UCI moves starting at `plyIndex` (for ▶ Watch playback). */
export function remainingLessonMoves(lesson: OpeningLesson, plyIndex: number, max = 3): string[] {
  return lesson.moves.slice(plyIndex, plyIndex + max).map((m) => m.uci);
}
