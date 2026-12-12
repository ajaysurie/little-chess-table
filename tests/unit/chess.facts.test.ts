import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineWorker } from '../../src/engine/EngineWorker';
import type { EngineLine } from '../../src/chess/types';
import { attackersOf, buildPositionFacts } from '../../src/chess/facts';
import { START_FEN, load, playUci } from '../../src/chess/rules';
import { nodeEngine } from './helpers/nodeEngine';

const U1 = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const U3 = '3r2k1/5ppp/8/8/8/3B4/5PPP/3Q2K1 w - - 0 1';
const U8 = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
const U13 = 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4';

function after(fen: string, uci: string): string {
  const c = load(fen);
  if (!playUci(c, uci)) throw new Error(`illegal ${uci}`);
  return c.fen();
}

describe('position facts without the engine (DESIGN.md 6.5)', () => {
  it('U3: nothing in danger yet, the queen guards the attacked bishop', () => {
    const f = buildPositionFacts({ fen: U3, player: 'w' });
    expect(f).toMatchObject({ fen: U3, player: 'w', turn: 'w', moveNumber: 1, inCheck: false, myDanger: [], alternatives: [] });
    expect(f.guards).toEqual({ d3: ['d1'] });
    expect(f.material).toEqual({ mine: 15, theirs: 8 });
    expect(f.best).toBeUndefined();
    expect(attackersOf(U3, 'd3')).toEqual(['d8']);
  });

  it('U3 after Qh5: the bishop is free, and nothing guards it now', () => {
    const f = buildPositionFacts({ fen: after(U3, 'd1h5'), player: 'w' });
    expect(f.turn).toBe('b');
    expect(f.myDanger).toHaveLength(1);
    expect(f.myDanger[0]).toMatchObject({ from: 'd8', victimSquare: 'd3', victimPiece: 'b', gain: 3, kind: 'free' });
    expect(f.guards).toEqual({ d3: [] });
    expect(f.motifs).toEqual([]);
  });

  it('my chances are the captures I could win, computed with the turn swapped when needed', () => {
    // U1 after Ng5 with Black as the player: Black can win the knight
    const f = buildPositionFacts({ fen: after(U1, 'f3g5'), player: 'b' });
    expect(f.myChances.map((t) => `${t.from}${t.to}`)).toEqual(['d8g5']);
    // same position, White as the player: White is not to move, so the turn is swapped
    const w = buildPositionFacts({ fen: after(U1, 'f3g5'), player: 'w' });
    expect(w.myDanger.map((t) => t.victimSquare)).toEqual(['g5']);
  });

  it('in check: inCheck is set', () => {
    const f = buildPositionFacts({ fen: '4k3/8/8/1B6/8/8/8/4K3 b - - 0 1', player: 'b' });
    expect(f.inCheck).toBe(true);
    expect(f.myDanger).toEqual([]);
  });

  it('phase: opening, middle, endgame', () => {
    expect(buildPositionFacts({ fen: START_FEN, player: 'w' }).phase).toBe('opening');
    expect(buildPositionFacts({ fen: U13, player: 'w' }).phase).toBe('opening');
    expect(buildPositionFacts({ fen: 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N2N2/PP2BPPP/R1BQK2R w KQ - 0 12', player: 'w' }).phase).toBe('middle');
    expect(buildPositionFacts({ fen: U3, player: 'w' }).phase).toBe('endgame');
    expect(buildPositionFacts({ fen: 'r3k2r/ppp2ppp/2n5/8/8/2N5/PPP2PPP/R3K2R w KQkq - 0 15', player: 'w' }).phase).toBe('endgame');
  });

  it("the opponent's last move comes with its purposes", () => {
    const f = buildPositionFacts({ fen: after(U13, 'b5c6'), player: 'b', lastOpponentMove: { fenBefore: U13, uci: 'b5c6', gift: false } });
    expect(f.lastOpponentMove?.purposes[0]).toBe('traded');
    expect(f.lastOpponentMove?.san).toBe('Bxc6');
    // an illegal last move is left out rather than thrown
    const g = buildPositionFacts({ fen: U13, player: 'w', lastOpponentMove: { fenBefore: U13, uci: 'a1a8' } });
    expect(g.lastOpponentMove).toBeUndefined();
  });

  it('passes the opening through', () => {
    expect(buildPositionFacts({ fen: U13, player: 'w', opening: { eco: 'C70', name: 'Ruy Lopez' } }).opening).toEqual({ eco: 'C70', name: 'Ruy Lopez' });
  });
});

describe('position facts with real engine lines', () => {
  let engine: EngineWorker;
  beforeAll(async () => {
    engine = await nodeEngine('analyst', 32);
  });
  afterAll(() => engine.dispose());

  async function lines(fen: string): Promise<EngineLine[]> {
    await engine.newGame();
    const r = await engine.search({ fen, multipv: 3, depth: 12, movetime: 700 });
    if (!r) throw new Error('engine gave no answer');
    return r.lines;
  }

  it('scores are turned to the player: after Ng5, Black wins the knight', async () => {
    const p1 = after(U1, 'f3g5');
    const l = await lines(p1);
    const white = buildPositionFacts({ fen: p1, player: 'w', lines: l });
    expect(white.best?.san).toBe('Qxg5');
    expect(white.best?.scoreCp).toBeLessThan(-200);
    expect(white.alternatives).toHaveLength(2);
    const black = buildPositionFacts({ fen: p1, player: 'b', lines: l });
    expect(black.best?.scoreCp).toBe(-(white.best?.scoreCp ?? 0));
    expect(black.best?.pv[0]).toBe('d8g5');
  });

  it('confirmed tactics only: the U8 fork', async () => {
    const f = buildPositionFacts({ fen: U8, player: 'w', lines: await lines(U8) });
    expect(f.motifs.every((m) => m.confirmed)).toBe(true);
    expect(f.motifs.find((m) => m.kind === 'fork')?.move.san).toBe('Nc7+');
    // on the opponent's turn there is nothing for the player to play
    expect(buildPositionFacts({ fen: U8, player: 'b', lines: await lines(U8) }).motifs).toEqual([]);
  });
});
