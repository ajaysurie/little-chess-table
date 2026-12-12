import { describe, expect, it } from 'vitest';
import { load } from '../../src/chess/rules';
import { checkSpot, isLandingSafe, practiceLines } from '../../src/practice/check';
import { generatePosition, ruleCheck } from '../../src/practice/generate';
import {
  READY_LOW,
  READY_TARGET,
  STARTER,
  addReady,
  addToPool,
  buildSet,
  decodePosition,
  emptyRecord,
  encodePosition,
  needsRefill,
  normalizeRecord,
  pickPosition,
  planSet,
  recordResult,
  refillTargets,
  tierOf,
} from '../../src/practice/progress';
import type { PracticeResult } from '../../src/practice/progress';
import { PRACTICE_TYPES } from '../../src/practice/types';
import type { NudgeSample, PracticePosition, PracticeRecord, PracticeType } from '../../src/practice/types';

const result = (type: PracticeType, firstTry: boolean, help = false): PracticeResult => ({
  position: { id: `${type}-x`, type },
  firstTry,
  help,
});

function play(record: PracticeRecord, results: PracticeResult[]): PracticeRecord {
  return results.reduce(recordResult, record);
}

/** A nudge that moved a piece onto a square where it can be taken (from a generated Find-the-safe-square board). */
function nudgeFromSeed(seed: number): NudgeSample {
  const p = generatePosition({ type: 'find-safe', tier: 1, seed })!;
  const bad = load(p.fen)
    .moves({ verbose: true, square: p.piece })
    .find((m) => isLandingSafe(p.fen, m.from, m.to) === false)!;
  return { fenBefore: p.fen, move: bad.from + bad.to, victim: bad.to };
}

describe('tiers (DESIGN.md 8.4 Progress)', () => {
  it('starts every type at tier 1', () => {
    for (const type of PRACTICE_TYPES) expect(tierOf(emptyRecord(), type)).toBe(1);
  });

  it('4 of the last 5 right on the first try moves up a tier and starts the count again', () => {
    const three = play(emptyRecord(), [result('take', true), result('take', false), result('take', true), result('take', true)]);
    expect(tierOf(three, 'take')).toBe(1);
    const up = recordResult(three, result('take', true));
    expect(tierOf(up, 'take')).toBe(2);
    expect(up.tiers.take.last).toEqual([]);
    expect(tierOf(up, 'save')).toBe(1);
  });

  it('4 first tries in a row are already 4 of 5', () => {
    const up = play(emptyRecord(), [1, 2, 3, 4].map(() => result('save', true)));
    expect(tierOf(up, 'save')).toBe(2);
  });

  it('help on 2 of the last 3 moves down a tier', () => {
    const start: PracticeRecord = { ...emptyRecord(), tiers: { save: { tier: 3, last: [] } } };
    const down = play(start, [result('save', false, true), result('save', true), result('save', false, true)]);
    expect(tierOf(down, 'save')).toBe(2);
    expect(down.tiers.save.last).toEqual([]);
  });

  it('help twice, but only once in the last 3, keeps the tier; a second try without help is not help', () => {
    const start: PracticeRecord = { ...emptyRecord(), tiers: { save: { tier: 3, last: [] } } };
    const kept = play(start, [result('save', false, true), result('save', true), result('save', false), result('save', false, true)]);
    expect(tierOf(kept, 'save')).toBe(3);
  });

  it('stays between tier 1 and tier 5', () => {
    const low = play(emptyRecord(), [1, 2, 3].map(() => result('spot', false, true)));
    expect(tierOf(low, 'spot')).toBe(1);
    const top: PracticeRecord = { ...emptyRecord(), tiers: { take: { tier: 5, last: [] } } };
    expect(tierOf(play(top, [1, 2, 3, 4, 5].map(() => result('take', true))), 'take')).toBe(5);
  });

  it('a record saved without help (the 9.4 shape) counts its misses as help', () => {
    const saved: PracticeRecord = { ...emptyRecord(), tiers: { 'find-safe': { tier: 2, last: [true, false] } } };
    expect(tierOf(recordResult(saved, result('find-safe', false, true)), 'find-safe')).toBe(1);
  });

  it('keeps only the last 5 results', () => {
    const r = play(emptyRecord(), [false, false, true, false, true, false, true].map((ok) => result('safe-or-not', ok)));
    expect(r.tiers['safe-or-not'].last).toEqual([true, false, true, false, true]);
  });
});

describe('a set is 5 positions: 3 at the current tier, 1 easier, 1 from his own games', () => {
  it('without a pool: Spot one tier easier first, then 4 different types at their current tier, easiest first', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const slots = planSet(emptyRecord(), seed);
      expect(slots).toHaveLength(5);
      expect(slots[0]).toMatchObject({ type: 'spot', tier: 1, role: 'easier' });
      const rest = slots.slice(1);
      expect(rest.every((s) => s.role === 'current' && s.type !== 'spot')).toBe(true);
      expect(new Set(rest.map((s) => s.type)).size).toBe(4);
      const order = rest.map((s) => PRACTICE_TYPES.indexOf(s.type));
      expect(order).toEqual([...order].sort((a, b) => a - b));
    }
  });

  it('uses each type’s own tier, and the easier slot is one below Spot’s', () => {
    const record: PracticeRecord = {
      ...emptyRecord(),
      tiers: { spot: { tier: 3, last: [] }, take: { tier: 4, last: [] }, save: { tier: 2, last: [] } },
    };
    const slots = planSet(record, 5);
    expect(slots[0]).toMatchObject({ type: 'spot', tier: 2 });
    for (const s of slots.slice(1)) expect(s.tier).toBe(tierOf(record, s.type));
  });

  it('with a pool: 3 current types and his own position last, as Save or Find the safe square', () => {
    const record = addToPool(emptyRecord(), nudgeFromSeed(1));
    expect(record.pool).toHaveLength(1);
    const slots = planSet(record, 9);
    expect(slots.map((s) => s.role)).toEqual(['easier', 'current', 'current', 'current', 'own']);
    const own = slots[4].position!;
    expect(own.fromOwnGame).toBe(true);
    expect(['save', 'find-safe']).toContain(own.type);
    expect(ruleCheck(own)).toBe(true);
    expect(practiceLines(own)[0].lineId).toBe('practice.own');
  });

  it('is the same for the same seed', () => {
    const record = addToPool(addToPool(emptyRecord(), nudgeFromSeed(2)), nudgeFromSeed(3));
    expect(planSet(record, 42)).toEqual(planSet(record, 42));
  });
});

describe('building a set from the ready list and the starter set', () => {
  it('a fresh player gets 5 different boards; the first is a Spot with exactly one piece in danger (E19)', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { positions } = buildSet(emptyRecord(), seed);
      expect(positions).toHaveLength(5);
      expect(new Set(positions.map((p) => p.fen)).size).toBe(5);
      expect(positions[0].type).toBe('spot');
      expect(positions[0].inDanger).toHaveLength(1);
      expect(checkSpot(positions[0], positions[0].inDanger[0])).toBe(true);
      expect(positions.map((p) => p.type)).toEqual(planSet(emptyRecord(), seed).map((s) => s.type));
      for (const p of positions) expect(ruleCheck(p), `${p.type} ${p.fen}`).toBe(true);
    }
  });

  it('takes ready positions first and removes the ones it used', () => {
    const readySpot = generatePosition({ type: 'spot', tier: 1, seed: 777 })!;
    const readyOther = generatePosition({ type: 'take', tier: 5, seed: 3 })!;
    const record = addReady(addReady(emptyRecord(), readySpot), readyOther);
    const built = buildSet(record, 1);
    expect(built.positions[0].fen).toBe(readySpot.fen);
    expect(built.record.ready.map((s) => decodePosition(s)!.fen)).toEqual([readyOther.fen]);
  });

  it('a position from his own game comes back as the fifth', () => {
    const record = addToPool(emptyRecord(), nudgeFromSeed(4));
    const { positions } = buildSet(record, 3);
    expect(positions).toHaveLength(5);
    expect(positions[4].fromOwnGame).toBe(true);
  });
});

describe('pickPosition', () => {
  const at = (type: PracticeType, tier: 1 | 2 | 3 | 4 | 5) => STARTER.find((p) => p.type === type && p.tier === tier)!;

  it('prefers the slot’s type and tier, then the nearest lower tier', () => {
    expect(pickPosition({ type: 'take', tier: 3 }, STARTER)).toEqual(at('take', 3));
    const withoutThree = STARTER.filter((p) => !(p.type === 'take' && p.tier === 3));
    expect(pickPosition({ type: 'take', tier: 3 }, withoutThree)).toEqual(at('take', 2));
  });

  it('Spot, Save and Spot and save stand in for each other', () => {
    const spot = at('spot', 2);
    const asSave = pickPosition({ type: 'save', tier: 2 }, [spot]);
    expect(asSave).toMatchObject({ type: 'save', fen: spot.fen, piece: spot.inDanger[0] });
    expect(ruleCheck(asSave!)).toBe(true);
    expect(pickPosition({ type: 'take', tier: 2 }, [spot])).toBeNull();
  });

  it('avoids a board he saw recently when another one fits as well', () => {
    const a = generatePosition({ type: 'take', tier: 1, seed: 11 })!;
    const b = generatePosition({ type: 'take', tier: 1, seed: 12 })!;
    expect(pickPosition({ type: 'take', tier: 1 }, [a, b], [a.fen])).toEqual(b);
  });
});

describe('the pool of his own games', () => {
  it('adds a nudge once, and only when it makes a fair position', () => {
    const sample = nudgeFromSeed(5);
    const once = addToPool(emptyRecord(), sample);
    expect(once.pool).toEqual([{ ...sample, solvedFirstTry: 0 }]);
    expect(addToPool(once, sample)).toBe(once);
    const kingNudge = { fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2', move: 'g2g4', victim: 'e1' };
    expect(addToPool(emptyRecord(), kingNudge).pool).toEqual([]);
  });

  it('keeps the newest 20', () => {
    let record = emptyRecord();
    const samples = Array.from({ length: 24 }, (_, i) => nudgeFromSeed(i + 1));
    for (const s of samples) record = addToPool(record, s);
    expect(record.pool).toHaveLength(20);
    expect(record.pool[19].fenBefore).toBe(samples[23].fenBefore);
    expect(record.pool.some((e) => e.fenBefore === samples[0].fenBefore && e.move === samples[0].move)).toBe(false);
  });

  it('leaves the pool after 2 first-try solves; a solve with tries does not count; tiers are untouched', () => {
    const record = addToPool(emptyRecord(), nudgeFromSeed(6));
    const own = planSet(record, 1).find((s) => s.role === 'own')!.position!;
    const ownResult = (firstTry: boolean): PracticeResult => ({ position: own, firstTry, help: !firstTry });
    const afterMiss = recordResult(record, ownResult(false));
    expect(afterMiss.pool[0].solvedFirstTry).toBe(0);
    const once = recordResult(afterMiss, ownResult(true));
    expect(once.pool[0].solvedFirstTry).toBe(1);
    const twice = recordResult(once, ownResult(true));
    expect(twice.pool).toEqual([]);
    expect(twice.tiers).toEqual({});
  });
});

describe('the ready list', () => {
  it('round-trips a position and rejects anything malformed', () => {
    const p = generatePosition({ type: 'safe-or-not', tier: 4, seed: 8 })!;
    expect(decodePosition(encodePosition(p))).toEqual(p);
    expect(decodePosition('{')).toBeNull();
    expect(decodePosition(JSON.stringify({ ...p, tier: 7 }))).toBeNull();
    expect(decodePosition(JSON.stringify({ ...p, fen: 'nope' }))).toBeNull();
    expect(decodePosition(JSON.stringify({ ...p, inDanger: ['z9'] }))).toBeNull();
  });

  it('asks for 10 positions when empty, each wanted type and tier first, and nothing while 5 or more wait', () => {
    const record: PracticeRecord = { ...emptyRecord(), tiers: { spot: { tier: 3, last: [] }, take: { tier: 2, last: [] } } };
    expect(needsRefill(record)).toBe(true);
    const targets = refillTargets(record);
    expect(targets).toHaveLength(READY_TARGET);
    expect(targets.slice(0, 6)).toEqual(
      expect.arrayContaining([
        { type: 'spot', tier: 2 },
        { type: 'take', tier: 2 },
        { type: 'save', tier: 1 },
        { type: 'spot-save', tier: 1 },
        { type: 'safe-or-not', tier: 1 },
        { type: 'find-safe', tier: 1 },
      ]),
    );
    let full = record;
    for (let seed = 1; seed <= READY_LOW; seed++) full = addReady(full, generatePosition({ type: 'find-safe', tier: 1, seed })!);
    expect(needsRefill(full)).toBe(false);
    expect(refillTargets(full)).toEqual([]);
  });

  it('holds at most 10, newest last, without repeats', () => {
    let record = emptyRecord();
    const made = Array.from({ length: 12 }, (_, i) => generatePosition({ type: 'find-safe', tier: 2, seed: i + 1 })!);
    for (const p of made) record = addReady(record, p);
    record = addReady(record, made[11]);
    expect(record.ready).toHaveLength(READY_TARGET);
    expect(decodePosition(record.ready[9])!.fen).toBe(made[11].fen);
  });
});

describe('normalizeRecord (saved data is a boundary)', () => {
  it('turns anything into a valid record', () => {
    expect(normalizeRecord(undefined)).toEqual(emptyRecord());
    expect(normalizeRecord('garbage')).toEqual(emptyRecord());
  });

  it('keeps good parts, clamps tiers, drops bad entries', () => {
    const good = generatePosition({ type: 'spot', tier: 1, seed: 1 })!;
    const sample = nudgeFromSeed(7);
    const record = normalizeRecord({
      tiers: { take: { tier: 9, last: [true, 'x', false] }, bogus: { tier: 2, last: [] }, save: { tier: 2, last: [true], help: [false] } },
      pool: [{ ...sample, solvedFirstTry: 1 }, { fenBefore: 3 }],
      ready: [encodePosition(good), 'not json', 5],
    });
    expect(record.tiers).toEqual({ take: { tier: 5, last: [true, false] }, save: { tier: 2, last: [true], help: [false] } });
    expect(record.pool).toEqual([{ ...sample, solvedFirstTry: 1 }]);
    expect(record.ready.map((s) => decodePosition(s))).toEqual([good]);
  });
});

describe('the starter set as loaded by the app', () => {
  it('parses all 30 positions', () => {
    expect(STARTER).toHaveLength(30);
    const sample: PracticePosition = STARTER[0];
    expect(typeof sample.fen).toBe('string');
  });
});
