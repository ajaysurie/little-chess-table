import { describe, expect, it } from 'vitest';
import { inDanger, threats, guards } from '../../src/chess/exchange';
import { load, playUci } from '../../src/chess/rules';

function after(fen: string, uci: string): string {
  const c = load(fen);
  const m = playUci(c, uci);
  if (!m) throw new Error(`illegal ${uci} in ${fen}`);
  return c.fen();
}

describe('exchange calculation (DESIGN.md 6.4)', () => {
  it('U1: after Ng5 the only black threat is Qxg5 winning the knight', () => {
    const p1 = after('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f3g5');
    const t = threats(p1);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ from: 'd8', to: 'g5', victimSquare: 'g5', victimPiece: 'n', gain: 3, kind: 'free' });
  });

  it('U2: after Bc4 black has no threats', () => {
    const p1 = after('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f1c4');
    expect(threats(p1)).toEqual([]);
  });

  it('U3: the d3 bishop is safe while the queen guards it, and free after Qh5', () => {
    const p0 = '3r2k1/5ppp/8/8/8/3B4/5PPP/3Q2K1 w - - 0 1';
    expect(inDanger(p0, 'w')).toEqual([]);
    const p1 = after(p0, 'd1h5');
    const t = inDanger(p1, 'w');
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ from: 'd8', to: 'd3', victimPiece: 'b', gain: 3 });
  });

  it('U4: white threats are Nxe4 (gain 3) then Nxe5 (gain 1)', () => {
    const t = threats('rnbqkb1r/pppp1ppp/8/4p3/4n3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 4');
    expect(t.map((x) => [x.from + x.to, x.gain])).toEqual([
      ['c3e4', 3],
      ['f3e5', 1],
    ]);
  });

  it('U13: Bxc6 lets black recapture with gain 3 (a fair trade shows up in threats)', () => {
    const p1 = after('r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'b5c6');
    const t = threats(p1);
    expect(t.length).toBeGreaterThan(0);
    expect(t.every((x) => x.victimSquare === 'c6' && x.gain === 3)).toBe(true);
  });

  it('guards: the queen guards the d3 bishop', () => {
    expect(guards('3r2k1/5ppp/8/8/8/3B4/5PPP/3Q2K1 w - - 0 1', 'd3')).toEqual(['d1']);
  });

  it('en passant threats use the passed pawn square as the victim', () => {
    // a guarded en passant (U5 position) is an even trade, so it is not a threat
    expect(threats('rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3').some((x) => x.enPassant)).toBe(false);
    const ep = threats('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2').find((x) => x.enPassant);
    expect(ep).toMatchObject({ from: 'e5', to: 'd6', victimSquare: 'd5', victimPiece: 'p', gain: 1, kind: 'free' });
  });
});
