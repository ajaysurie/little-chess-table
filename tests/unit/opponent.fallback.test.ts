import { describe, expect, it } from 'vitest';
import { inDanger } from '../../src/chess/exchange';
import { mulberry32 } from '../../src/chess/rng';
import { START_FEN, legalMoves, load, uciOf } from '../../src/chess/rules';
import { fallbackMove } from '../../src/engine/opponent/fallback';

const seeds = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);

describe('the rules-only fallback (engine down)', () => {
  it('always returns a legal move while one exists', () => {
    for (const seed of seeds(5)) {
      const rng = mulberry32(seed);
      const c = load(START_FEN);
      for (let ply = 0; ply < 40 && !c.isGameOver(); ply++) {
        const uci = fallbackMove(c.fen(), rng);
        const m = legalMoves(c).find((x) => uciOf(x) === uci);
        expect(m, `${uci} in ${c.fen()}`).toBeDefined();
        c.move({ from: m!.from, to: m!.to, ...(m!.promotion ? { promotion: m!.promotion } : {}) });
      }
    }
  });

  it('returns null when there is no legal move', () => {
    expect(fallbackMove('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', mulberry32(1))).toBeNull();
    expect(fallbackMove('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', mulberry32(1))).toBeNull();
  });

  it('takes a free queen', () => {
    const fen = 'rnb1kbnr/pppp1ppp/8/4p3/3Q4/8/PPP1PPPP/RNB1KBNR b KQkq - 0 3';
    for (const seed of seeds(30)) expect(fallbackMove(fen, mulberry32(seed))).toBe('e5d4');
  });

  it('takes the free rook rather than the free knight', () => {
    // Black to move: the e5 pawn can take a knight on d4 or a rook on f4, nothing takes back
    const fen = '6k1/5ppp/8/4p3/3N1R2/8/6PP/6K1 b - - 0 1';
    for (const seed of seeds(20)) expect(fallbackMove(fen, mulberry32(seed))).toBe('e5f4');
  });

  it('moves a piece out of danger instead of leaving it', () => {
    // the c6 knight is attacked by the d5 pawn
    const fen = 'r1bqkbnr/pppp1ppp/2n5/3Pp3/8/8/PPP1PPPP/RNBQKBNR b KQkq - 0 3';
    expect(inDanger(fen, 'b').length).toBeGreaterThan(0);
    for (const seed of seeds(20)) {
      const c = load(fen);
      const uci = fallbackMove(fen, mulberry32(seed))!;
      const m = legalMoves(c).find((x) => uciOf(x) === uci)!;
      c.move({ from: m.from, to: m.to });
      expect(inDanger(c.fen(), 'b'), uci).toEqual([]);
    }
  });

  it('avoids a move that allows mate in 1, and plays mate in 1 when it can', () => {
    const backRank = '1r4k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 30';
    for (const seed of seeds(30)) expect(fallbackMove(backRank, mulberry32(seed))).not.toBe('b8a8');
    const mate = 'r5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1';
    for (const seed of seeds(10)) expect(fallbackMove(mate, mulberry32(seed))).toBe('a8a1');
  });

  it('follows the seed', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const run = (seed: number): string[] => {
      const rng = mulberry32(seed);
      return seeds(20).map(() => fallbackMove(fen, rng)!);
    };
    expect(run(5)).toEqual(run(5));
    expect(new Set(run(5)).size).toBeGreaterThan(3);
  });
});
