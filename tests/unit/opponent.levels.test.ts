import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/chess/rng';
import { LEVELS, LEVELS_IN_ORDER, chooserParams, levelSpec, pace } from '../../src/engine/opponent/levels';

describe('the six opponents', () => {
  it('have their names and tokens', () => {
    expect(LEVELS_IN_ORDER.map((l) => LEVELS[l].name)).toEqual(['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5', 'Level 6']);
    expect(LEVELS_IN_ORDER.map((l) => LEVELS[l].shortName)).toEqual(['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5', 'Level 6']);
    expect(LEVELS_IN_ORDER.map((l) => LEVELS[l].token)).toEqual(['pips', 'pips', 'pips', 'pips', 'pips', 'pips']);
    expect(LEVELS_IN_ORDER.map((l) => LEVELS[l].pips)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(LEVELS_IN_ORDER.filter((l) => LEVELS[l].coachPlays)).toEqual([]);
  });

  it('levels 1 to 3 use the move chooser with the table settings', () => {
    expect(LEVELS[1].chooser).toEqual({ depth: 6, spread: 90, worst: 250, takeRate: 0.5, giftGap: 4, mercy: 0.5, earlyQueen: 1.2 });
    expect(LEVELS[2].chooser).toEqual({ depth: 7, spread: 60, worst: 160, takeRate: 0.8, giftGap: 8, mercy: 0.8, earlyQueen: 0.8 });
    expect(LEVELS[3].chooser).toEqual({ depth: 8, spread: 30, worst: 90, takeRate: 1, giftGap: null, mercy: null, earlyQueen: 0.8 });
    expect([LEVELS[1].elo, LEVELS[2].elo, LEVELS[3].elo]).toEqual([null, null, null]);
  });

  it('levels 4 and 5 are limited to Elo 1500 and 1900, and level 6 is full strength', () => {
    expect([LEVELS[4].elo, LEVELS[5].elo, LEVELS[6].elo]).toEqual([1500, 1900, null]);
    expect([LEVELS[4].chooser, LEVELS[5].chooser, LEVELS[6].chooser]).toEqual([null, null, null]);
    expect(LEVELS[6].fullStrength).toBe(true);
  });

  it('levelSpec clamps any number to a level', () => {
    expect(levelSpec(0).level).toBe(1);
    expect(levelSpec(9).level).toBe(6);
    expect(levelSpec(2.4).level).toBe(2);
    expect(levelSpec(Number.NaN).level).toBe(1);
  });
});

describe('keep it close', () => {
  it('player behind by 5 or more: spread x 1.5, take rate - 0.2, gifts 2 moves sooner', () => {
    expect(chooserParams(1, true, -5)).toMatchObject({ spread: 135, takeRate: 0.3, giftGap: 2 });
    const two = chooserParams(2, true, -7)!;
    expect(two.spread).toBeCloseTo(90);
    expect(two.takeRate).toBeCloseTo(0.6);
    expect(two.giftGap).toBe(6);
  });

  it('player ahead by 9 or more: no gifts, spread x 0.8', () => {
    expect(chooserParams(1, true, 9)).toMatchObject({ spread: 72, giftGap: null, takeRate: 0.5 });
    expect(chooserParams(2, true, 12)).toMatchObject({ spread: 48, giftGap: null });
  });

  it('changes nothing in between, when switched off, or at level 3', () => {
    expect(chooserParams(1, true, -4)).toEqual(LEVELS[1].chooser);
    expect(chooserParams(1, true, 8)).toEqual(LEVELS[1].chooser);
    expect(chooserParams(1, false, -8)).toEqual(LEVELS[1].chooser);
    expect(chooserParams(3, true, -8)).toEqual(LEVELS[3].chooser);
    expect(chooserParams(4, true, -8)).toBeNull();
  });
});

describe('pace', () => {
  it('is 700 to 1500 ms at levels 1 to 3 and 500 to 1000 ms at levels 4 and 5', () => {
    const rng = mulberry32(7);
    for (const level of [1, 2, 3]) {
      const ms = Array.from({ length: 300 }, () => pace(level, rng));
      expect(Math.min(...ms)).toBeGreaterThanOrEqual(700);
      expect(Math.max(...ms)).toBeLessThanOrEqual(1500);
      expect(Math.max(...ms) - Math.min(...ms)).toBeGreaterThan(500);
    }
    for (const level of [4, 5, 6]) {
      const ms = Array.from({ length: 300 }, () => pace(level, rng));
      expect(Math.min(...ms)).toBeGreaterThanOrEqual(500);
      expect(Math.max(...ms)).toBeLessThanOrEqual(1000);
    }
  });

  it('follows the seed', () => {
    const a = mulberry32(3);
    const b = mulberry32(3);
    expect(Array.from({ length: 10 }, () => pace(1, a))).toEqual(Array.from({ length: 10 }, () => pace(1, b)));
  });
});
