import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineWorker } from '../../src/engine/EngineWorker';
import { mateToCp, parseBestmove, parseInfo } from '../../src/engine/uci';
import { nodeEngine } from './helpers/nodeEngine';

describe('UCI parser (U15)', () => {
  it('parses an info line with wdl', () => {
    const info = parseInfo(
      'info depth 12 seldepth 17 multipv 1 score cp 22 wdl 42 950 8 nodes 2640 nps 1320000 hashfull 6 time 2 pv d2d4 e5d4',
    );
    expect(info).toEqual({ depth: 12, multipv: 1, scoreCp: 22, wdl: [42, 950, 8], pv: ['d2d4', 'e5d4'] });
  });
  it('converts mate scores and skips bound lines', () => {
    expect(mateToCp(1)).toBe(9990);
    expect(mateToCp(-3)).toBe(-9970);
    expect(parseInfo('info depth 9 multipv 1 score mate 1 pv h5f7')?.scoreCp).toBe(9990);
    expect(parseInfo('info depth 9 multipv 1 score cp 30 lowerbound pv e2e4')).toBeNull();
  });
  it('handles bestmove (none)', () => {
    expect(parseBestmove('bestmove (none)')).toBeNull();
    expect(parseBestmove('bestmove e2e4 ponder e7e5')).toBe('e2e4');
    expect(parseBestmove('info depth 1')).toBeUndefined();
  });
});

describe('EngineWorker on the real engine', () => {
  let engine: EngineWorker;
  beforeAll(async () => {
    engine = await nodeEngine('analyst', 32);
  });
  afterAll(() => engine.dispose());

  it('handshakes and reads the printed option ranges', () => {
    expect(engine.isReady).toBe(true);
    expect(engine.option('UCI_Elo')).toMatchObject({ min: 1320, max: 3190 });
    expect(engine.option('MultiPV')).toMatchObject({ min: 1, max: 256 });
  });

  it('returns three scored lines with SAN, best first', async () => {
    const r = await engine.search({ fen: 'rnbqkb1r/pppp1ppp/8/4p3/4n3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 4', multipv: 3, depth: 12, movetime: 700 });
    expect(r).not.toBeNull();
    expect(r!.lines).toHaveLength(3);
    expect(r!.lines[0].scoreCp).toBeGreaterThanOrEqual(r!.lines[1].scoreCp);
    expect(r!.lines[0].san).toMatch(/^[NBRQK]?[a-h]?[1-8]?x?[a-h][1-8]/);
    expect(r!.bestmove).toBe(r!.lines[0].uci);
  });

  it('finds mate in 1 as a mate score', async () => {
    const r = await engine.search({ fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', depth: 10, movetime: 400 });
    expect(r!.bestmove).toBe('a1a8');
    expect(r!.lines[0].scoreCp).toBe(9990);
  });

  it('reports bestmove (none) as null when there is no legal move', async () => {
    const r = await engine.search({ fen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', depth: 5, movetime: 200 });
    expect(r!.bestmove).toBeNull();
  });

  it('a new request supersedes the running one', async () => {
    const first = engine.search({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 40, movetime: 5000 });
    await new Promise((r) => setTimeout(r, 30));
    const second = engine.search({ fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', depth: 8, movetime: 300 });
    expect(await first).toBeNull();
    expect((await second)!.bestmove).toBe('a1a8');
  });

  it('limits strength when an Elo is given', async () => {
    const r = await engine.search({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 20, movetime: 300, elo: 1500 });
    expect(r!.bestmove).toMatch(/^[a-h][1-8][a-h][1-8]$/);
  });
});
