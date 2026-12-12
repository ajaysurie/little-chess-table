import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { START_FEN, playUci } from '../../src/chess/rules';
import {
  OPENING_LESSONS,
  getOpeningLesson,
  lessonStepSquares,
  playerStepCount,
  playerStepNumber,
  remainingLessonMoves,
} from '../../src/chess/openingLessons';
import { isIndependentWin } from '../../src/game/gameStore';

describe('opening lessons catalog', () => {
  it('every move in all 6 openings is legal from START_FEN and matches its SAN', () => {
    expect(OPENING_LESSONS).toHaveLength(6);
    for (const lesson of OPENING_LESSONS) {
      expect(getOpeningLesson(lesson.id)).toBe(lesson);
      const c = new Chess(START_FEN);
      for (let i = 0; i < lesson.moves.length; i++) {
        const step = lesson.moves[i];
        const side = i % 2 === 0 ? 'w' : 'b';
        const played = playUci(c, step.uci);
        expect(played, `${lesson.id} ply ${i} (${step.uci})`).not.toBeNull();
        expect(played!.san, `${lesson.id} ply ${i} SAN`).toBe(step.san);
        if (side === lesson.side) {
          expect(step.kidLine && step.kidLine.length > 10, `${lesson.id} ply ${i} kidLine`).toBe(true);
          expect(step.grownupLine && step.grownupLine.length > 10, `${lesson.id} ply ${i} grownupLine`).toBe(true);
        }
      }
      expect(playerStepCount(lesson)).toBeGreaterThanOrEqual(4);
      expect(lessonStepSquares(lesson, 0)).not.toBeNull();
      expect(remainingLessonMoves(lesson, 0, 3)).toHaveLength(3);
    }
  });

  it('numbers player steps 1..N correctly for both White and Black openings', () => {
    const italian = getOpeningLesson('italian')!;
    expect(playerStepCount(italian)).toBe(5);
    expect(playerStepNumber(italian, 0)).toBe(1);
    expect(playerStepNumber(italian, 4)).toBe(3);

    const sicilian = getOpeningLesson('sicilian')!;
    expect(playerStepCount(sicilian)).toBe(5);
    expect(playerStepNumber(sicilian, 1)).toBe(1);
    expect(playerStepNumber(sicilian, 5)).toBe(3);
  });
});

describe('adaptive win tracking (isIndependentWin)', () => {
  it('counts clean and lightly assisted wins as independent, and heavily hinted wins as assisted', () => {
    expect(isIndependentWin(0, 12)).toBe(true);
    expect(isIndependentWin(2, 6)).toBe(true);
    expect(isIndependentWin(3, 12)).toBe(true);
    expect(isIndependentWin(4, 12)).toBe(false);
    expect(isIndependentWin(8, 10)).toBe(false);
  });
});
