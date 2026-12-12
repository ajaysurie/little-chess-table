import { describe, expect, it } from 'vitest';
import { START_FEN, isPlayableFen } from '../../src/chess/rules';

describe('isPlayableFen: positions the engine can search', () => {
  it('accepts ordinary positions, including the test positions of DESIGN.md 10', () => {
    expect(isPlayableFen(START_FEN)).toBe(true);
    expect(isPlayableFen('rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3')).toBe(true);
    expect(isPlayableFen('8/4P1k1/8/8/8/8/6K1/8 w - - 0 1')).toBe(true);
    expect(isPlayableFen('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1')).toBe(true);
    // the side to move may be in check
    expect(isPlayableFen('4k3/8/8/8/8/8/4q3/4K3 w - - 0 1')).toBe(true);
  });

  it('refuses what chess.js does not load', () => {
    expect(isPlayableFen('')).toBe(false);
    expect(isPlayableFen('not a fen')).toBe(false);
  });

  it('refuses the two kings side by side', () => {
    expect(isPlayableFen('8/8/8/3kK3/8/8/8/8 w - - 0 1')).toBe(false);
    expect(isPlayableFen('8/8/8/4K3/3k4/8/8/8 b - - 0 1')).toBe(false);
  });

  it('refuses the side not to move in check', () => {
    // White to move, but the black king on e8 is already attacked by the e1 rook
    expect(isPlayableFen('4k3/8/8/8/8/8/8/4RK2 w - - 0 1')).toBe(false);
  });

  it('refuses a missing or a second king, and a pawn on the first or last rank', () => {
    expect(isPlayableFen('8/8/8/8/8/8/8/4K3 w - - 0 1')).toBe(false);
    expect(isPlayableFen('4k3/8/8/8/8/8/8/K3K3 w - - 0 1')).toBe(false);
    expect(isPlayableFen('P3k3/8/8/8/8/8/8/4K3 w - - 0 1')).toBe(false);
  });
});
