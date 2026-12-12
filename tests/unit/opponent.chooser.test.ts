import { describe, expect, it } from 'vitest';
import { inDanger } from '../../src/chess/exchange';
import { mulberry32 } from '../../src/chess/rng';
import type { Rng } from '../../src/chess/rng';
import { legalMoves, load, uciOf } from '../../src/chess/rules';
import { chooseMove, naturalFactor } from '../../src/engine/opponent/chooser';
import type { ScoredMove } from '../../src/engine/opponent/chooser';
import { LEVELS, chooserParams } from '../../src/engine/opponent/levels';
import type { Level } from '../../src/engine/opponent/levels';

const params = (level: Level) => chooserParams(level, false, 0)!;

/** One pick per seed, seeds 1..n. */
function picksOverSeeds(level: Level, fen: string, moves: ScoredMove[], n = 200): string[] {
  const out: string[] = [];
  for (let seed = 1; seed <= n; seed++) {
    const c = chooseMove({ fen, moves, params: params(level), rng: mulberry32(seed) });
    out.push(c!.uci);
  }
  return out;
}

const share = (picks: string[], uci: string): number => picks.filter((p) => p === uci).length / picks.length;

describe('U19: the level 1 chooser over one fixed list', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  // depth-6 engine scores after 1.e4, with two moves pushed past the 250 cp window
  const list: ScoredMove[] = [
    ['e7e5', -16], ['c7c5', -25], ['g8f6', -26], ['e7e6', -30], ['d7d5', -38], ['c7c6', -39],
    ['d7d6', -50], ['b8c6', -55], ['b7b6', -57], ['a7a5', -58], ['g7g6', -58], ['a7a6', -62],
    ['h7h6', -70], ['h7h5', -102], ['b8a6', -102], ['g8h6', -106], ['b7b5', -127], ['f7f6', -141],
    ['g7g5', -298], ['f7f5', -314],
  ].map(([uci, scoreCp]) => ({ uci: uci as string, scoreCp: scoreCp as number }));
  const best = Math.max(...list.map((m) => m.scoreCp));
  const cost = new Map(list.map((m) => [m.uci, best - m.scoreCp]));

  function sample(seed: number): string[] {
    const rng = mulberry32(seed);
    const out: string[] = [];
    for (let i = 0; i < 500; i++) out.push(chooseMove({ fen, moves: list, params: params(1), rng })!.uci);
    return out;
  }

  it('never picks a move costing more than 250 cp, and picks the best move less than half the time', () => {
    const picks = sample(7);
    expect(picks).toHaveLength(500);
    expect(Math.max(...picks.map((p) => cost.get(p)!))).toBeLessThanOrEqual(250);
    expect(share(picks, 'e7e5')).toBeLessThan(0.5);
    // it really varies
    expect(new Set(picks).size).toBeGreaterThan(8);
  });

  it('gives the same sequence for the same seed', () => {
    expect(sample(7)).toEqual(sample(7));
    expect(sample(7)).not.toEqual(sample(8));
  });
});

describe('mercy: mate in 1', () => {
  // Black to move: Ra1 is mate. Every other move keeps an extra rook.
  const fen = 'r5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1';
  const c = load(fen);
  const moves: ScoredMove[] = legalMoves(c).map((m, i) =>
    uciOf(m) === 'a8a1' ? { uci: 'a8a1', scoreCp: 9990, mate: 1 } : { uci: uciOf(m), scoreCp: 520 - (i % 7) * 10 },
  );

  it('level 1 plays an available mate in 1 about half the time', () => {
    const s = share(picksOverSeeds(1, fen, moves), 'a8a1');
    expect(s).toBeGreaterThanOrEqual(0.35);
    expect(s).toBeLessThanOrEqual(0.65);
  });

  it('level 2 plays it about 4 times in 5', () => {
    const s = share(picksOverSeeds(2, fen, moves), 'a8a1');
    expect(s).toBeGreaterThanOrEqual(0.68);
    expect(s).toBeLessThanOrEqual(0.92);
  });

  it('level 3 has no mercy', () => {
    expect(share(picksOverSeeds(3, fen, moves), 'a8a1')).toBe(1);
  });

  it('a longer mate is not hunted at level 1: it counts like the best ordinary move', () => {
    // pretend Ra7 is a mate in 3; at level 3 that line is the only one inside the window
    const withLongMate = moves.map((m) => (m.uci === 'a8a7' ? { uci: 'a8a7', scoreCp: 9970, mate: 3 } : m)).filter((m) => m.uci !== 'a8a1');
    expect(share(picksOverSeeds(3, fen, withLongMate), 'a8a7')).toBe(1);
    expect(share(picksOverSeeds(1, fen, withLongMate), 'a8a7')).toBeLessThan(0.3);
  });
});

describe('free pieces', () => {
  // Black to move: exd4 wins a knight nothing can take back.
  const fen = '6k1/5ppp/8/4p3/3N4/8/5PPP/6K1 b - - 0 1';
  const moves: ScoredMove[] = legalMoves(load(fen)).map((m, i) =>
    uciOf(m) === 'e5d4' ? { uci: 'e5d4', scoreCp: 300 } : { uci: uciOf(m), scoreCp: -(i % 6) * 10 },
  );

  it('level 3 always takes a free piece', () => {
    expect(share(picksOverSeeds(3, fen, moves), 'e5d4')).toBe(1);
  });

  it('level 1 takes it about 1 time in 2, level 2 about 4 times in 5', () => {
    const one = share(picksOverSeeds(1, fen, moves), 'e5d4');
    expect(one).toBeGreaterThanOrEqual(0.35);
    expect(one).toBeLessThanOrEqual(0.65);
    const two = share(picksOverSeeds(2, fen, moves), 'e5d4');
    expect(two).toBeGreaterThanOrEqual(0.68);
    expect(two).toBeLessThanOrEqual(0.92);
  });
});

describe('rule 6: never a move that allows mate in 1', () => {
  // Black to move. Ra8 allows Rxa8 mate; give it the best score so only rule 6 can stop it.
  const fen = '1r4k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 30';
  const moves: ScoredMove[] = [
    { uci: 'b8a8', scoreCp: 50 },
    ...legalMoves(load(fen))
      .map(uciOf)
      .filter((u) => u !== 'b8a8')
      .map((uci, i) => ({ uci, scoreCp: -4 - (i % 5) * 3 })),
  ];

  for (const level of [1, 2, 3] as Level[]) {
    it(`level ${level} never picks Ra8 while another candidate exists`, () => {
      expect(picksOverSeeds(level, fen, moves)).not.toContain('b8a8');
    });
  }

  it('picks such a move when every candidate allows mate in 1', () => {
    const only = chooseMove({ fen, moves: [{ uci: 'b8a8', scoreCp: 0 }], params: params(1), rng: mulberry32(1) });
    expect(only).toEqual({ uci: 'b8a8', gift: false, reason: 'weighted' });
  });
});

describe('mercy: a lost opponent plays plain moves', () => {
  // Black to move, scored as lost. Rb1+ is a check (stalling); Re8, Rb3, g5, h5, Ne7, Ne5, Nd4 hang material.
  const fen = '1r4k1/5ppp/2n5/8/7Q/4R3/6PP/7K b - - 0 30';
  const scores: Record<string, number> = { b8b1: -950, c6e5: -960, c6d4: -970 };
  const moves: ScoredMove[] = legalMoves(load(fen)).map((m, i) => ({ uci: uciOf(m), scoreCp: scores[uciOf(m)] ?? -1000 - (i % 4) * 30 }));

  it('gives no spite checks, hangs nothing, and does not follow the engine ranking', () => {
    for (const level of [1, 2] as Level[]) {
      const picks = picksOverSeeds(level, fen, moves);
      for (const uci of picks) {
        const c = load(fen);
        const m = legalMoves(c).find((x) => uciOf(x) === uci)!;
        expect(m.san).not.toMatch(/[+#]/);
        c.move({ from: m.from, to: m.to });
        expect(inDanger(c.fen(), 'b').some((t) => t.victimSquare === m.to)).toBe(false);
      }
      expect(new Set(picks).size).toBeGreaterThan(5);
    }
  });

  it('level 3 has no mercy and fights on with the engine', () => {
    const picks = picksOverSeeds(3, fen, moves);
    const score = new Map(moves.map((m) => [m.uci, m.scoreCp]));
    expect(picks.every((p) => -950 - score.get(p)! <= 90)).toBe(true);
    const counts = new Map<string, number>();
    for (const p of picks) counts.set(p, (counts.get(p) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    expect(top).toBe('b8b1');
  });
});

describe('gift moves in the chooser', () => {
  const fen = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP4/PPP2PPP/R1BQ1RK1 b - - 0 7';
  const moves: ScoredMove[] = legalMoves(load(fen)).map((m, i) => ({ uci: uciOf(m), scoreCp: 600 - (i % 9) * 25 }));

  it('plays one of the gift moves it is given, with gift = true', () => {
    const gifts = ['c8f5', 'c5a3'];
    for (let seed = 1; seed <= 50; seed++) {
      const c = chooseMove({ fen, moves, params: params(1), rng: mulberry32(seed), giftMoves: gifts })!;
      expect(c.gift).toBe(true);
      expect(gifts).toContain(c.uci);
    }
  });

  it('plays an ordinary move when no gift move is given', () => {
    const c = chooseMove({ fen, moves, params: params(1), rng: mulberry32(1), giftMoves: [] })!;
    expect(c.gift).toBe(false);
  });

  it('ignores moves that are not legal in the position, and returns null when none is', () => {
    const c = chooseMove({ fen, moves: [{ uci: 'e2e4', scoreCp: 900 }, ...moves], params: params(1), rng: mulberry32(1) })!;
    expect(c.uci).not.toBe('e2e4');
    expect(chooseMove({ fen, moves: [{ uci: 'e2e4', scoreCp: 0 }], params: params(1), rng: mulberry32(1) })).toBeNull();
  });
});

describe('natural(m)', () => {
  function factor(fen: string, uci: string, earlyQueen = LEVELS[2].chooser!.earlyQueen): number {
    const c = load(fen);
    const m = legalMoves(c).find((x) => uciOf(x) === uci);
    if (!m) throw new Error(`${uci} is not legal in ${fen}`);
    return naturalFactor(m, c.moveNumber(), earlyQueen);
  }
  const afterE4E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  const italian = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

  it('rewards development, the centre and castling early on', () => {
    expect(factor(afterE4E5, 'g1f3')).toBeCloseTo(1.6);
    expect(factor(afterE4E5, 'd2d4')).toBeCloseTo(1.5);
    expect(factor(italian, 'e1g1')).toBeCloseTo(2.0);
  });

  it('holds back early queen and king moves, rim pawns and moving a piece twice', () => {
    expect(factor(afterE4E5, 'd1h5')).toBeCloseTo(0.8);
    expect(factor(afterE4E5, 'd1h5', LEVELS[1].chooser!.earlyQueen)).toBeCloseTo(1.2);
    expect(factor(afterE4E5, 'e1e2')).toBeCloseTo(0.3);
    expect(factor(afterE4E5, 'a2a4')).toBeCloseTo(0.6);
    // the f3 knight goes home: back to the first rank (0.7) and moved before (0.6)
    expect(factor(italian, 'f3g1')).toBeCloseTo(0.42);
  });

  it('multiplies capture and check, and drops the opening factors after move 10', () => {
    expect(factor(italian, 'c4f7')).toBeCloseTo(1.3 * 1.2 * 0.6);
    const late = italian.replace(/ 4 4$/, ' 4 11');
    expect(factor(late, 'c4f7')).toBeCloseTo(1.3 * 1.2);
    expect(factor(late, 'f3g1')).toBeCloseTo(0.7);
    expect(factor(late, 'e1g1')).toBeCloseTo(2.0);
  });
});

describe('the chooser is deterministic', () => {
  it('draws only from the generator it is given', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const moves = legalMoves(load(fen)).map((m, i) => ({ uci: uciOf(m), scoreCp: -i * 7 }));
    let draws = 0;
    const counted = (seed: number): Rng => {
      const r = mulberry32(seed);
      return () => {
        draws++;
        return r();
      };
    };
    const a = chooseMove({ fen, moves, params: params(2), rng: counted(3) });
    const used = draws;
    const b = chooseMove({ fen, moves, params: params(2), rng: mulberry32(3) });
    expect(a).toEqual(b);
    expect(used).toBeGreaterThan(0);
  });
});
