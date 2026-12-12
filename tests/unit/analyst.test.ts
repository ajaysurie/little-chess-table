import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EngineWorker } from '../../src/engine/EngineWorker';
import {
  ANALYST_PROFILES,
  bestScore,
  createAnalyst,
  playerScore,
  scoreOfMove,
  toPlayerView,
  turnOf,
} from '../../src/engine/analyst';
import type { Analyst } from '../../src/engine/analyst';
import { disposeEngines, getEngines, setEngineFactoryForTests } from '../../src/engine/engines';
import type { EngineTransport, TransportFactory } from '../../src/engine/types';
import { nodeTransport } from './helpers/nodeEngine';

interface Go {
  go: string;
  fen: string;
  options: Record<string, string>;
}

/** The real Node engine, with every command each transport sends written down. */
function recordingFactory(): { factory: TransportFactory; logs: string[][]; gos: Go[] } {
  const logs: string[][] = [];
  const gos: Go[] = [];
  const factory = (): EngineTransport => {
    const inner = nodeTransport();
    const log: string[] = [];
    logs.push(log);
    const options: Record<string, string> = {};
    let fen = '';
    return {
      post: (cmd) => {
        log.push(cmd);
        const opt = /^setoption name (.+) value (.+)$/.exec(cmd);
        if (opt) options[opt[1]] = opt[2];
        if (cmd.startsWith('position fen ')) fen = cmd.slice('position fen '.length);
        if (cmd.startsWith('go ')) gos.push({ go: cmd, fen, options: { ...options } });
        inner.post(cmd);
      },
      listen: (onLine, onError) => inner.listen(onLine, onError),
      terminate: () => inner.terminate(),
    };
  };
  return { factory, logs, gos };
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const U1 = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const U1_NG5 = 'r1bqkbnr/pppp1ppp/2n5/4p1N1/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 3 3';
const U4 = 'rnbqkb1r/pppp1ppp/8/4p3/4n3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 4';
const U6 = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
const MATE_IN_1 = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';

describe('analyst profiles (DESIGN.md 6.3)', () => {
  it('match the table', () => {
    expect(ANALYST_PROFILES).toEqual({
      quick: { multipv: 1, depth: 10, movetime: 400, wdl: false, cached: false },
      facts: { multipv: 3, depth: 12, movetime: 700, wdl: false, cached: true },
      deep: { multipv: 3, depth: 16, movetime: 1500, wdl: true, cached: true },
      puzzle: { multipv: 1, depth: 10, movetime: 400, wdl: false, cached: false },
    });
  });
});

describe('the analyst on the real engine', () => {
  const rec = recordingFactory();
  let worker: EngineWorker;
  let analyst: Analyst;
  beforeAll(async () => {
    worker = new EngineWorker('analyst', rec.factory, { hash: 32 });
    await worker.start();
    analyst = createAnalyst(worker);
  });
  afterAll(() => worker.dispose());

  const lastGo = (): Go => rec.gos[rec.gos.length - 1];
  const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

  it('sends each profile to the engine with its lines, limits and WDL, always at full strength', async () => {
    const quick = await analyst.analyse(U1_NG5, 'quick');
    expect(lastGo()).toMatchObject({ go: 'go depth 10 movetime 400', fen: U1_NG5, options: { MultiPV: '1', UCI_ShowWDL: 'false' } });
    expect(quick!.lines).toHaveLength(1);

    const facts = await analyst.analyse(U4, 'facts');
    expect(lastGo()).toMatchObject({ go: 'go depth 12 movetime 700', options: { MultiPV: '3', UCI_ShowWDL: 'false' } });
    expect(facts!.lines).toHaveLength(3);

    const deep = await analyst.analyse(U6, 'deep');
    expect(lastGo()).toMatchObject({ go: 'go depth 16 movetime 1500', options: { MultiPV: '3', UCI_ShowWDL: 'true' } });
    expect(deep!.lines[0].wdl).toHaveLength(3);

    const puzzle = await analyst.analyse(AFTER_E4, 'puzzle');
    expect(lastGo()).toMatchObject({ go: 'go depth 10 movetime 400', options: { MultiPV: '1', UCI_ShowWDL: 'false' } });
    expect(puzzle!.lines).toHaveLength(1);

    const log = rec.logs.flat();
    expect(log).toContain('setoption name Hash value 32');
    expect(log).toContain('setoption name UCI_LimitStrength value false');
    expect(log.some((c) => c.includes('UCI_LimitStrength value true') || c.includes('UCI_Elo'))).toBe(false);
  });

  it('answers facts and deep from the cache by position, but not quick', async () => {
    const first = await analyst.analyse(START, 'facts');
    const gos = rec.gos.length;
    expect(await analyst.analyse(START, 'facts')).toBe(first);
    // the same position reached with other move counters
    expect(await analyst.analyse(START.replace(/ 0 1$/, ' 4 9'), 'facts')).toBe(first);
    expect(analyst.cached(START, 'facts')).toBe(first);
    expect(rec.gos.length).toBe(gos);

    await analyst.analyse(START, 'quick');
    await analyst.analyse(START, 'quick');
    expect(rec.gos.length).toBe(gos + 2);
    expect(analyst.cached(START, 'quick')).toBeNull();
  });

  it('pending() hands back the facts search in flight, then the cached result', async () => {
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
    expect(analyst.pending(fen, 'facts')).toBeNull();
    const running = analyst.analyse(fen, 'facts');
    const pending = analyst.pending(fen, 'facts');
    expect(pending).not.toBeNull();
    const [a, b] = await Promise.all([running, pending]);
    expect(b).toBe(a);
    expect(await analyst.pending(fen, 'facts')).toBe(a);
    expect(analyst.pending(fen, 'quick')).toBeNull();
  });

  it('a quick search of P1 never cancels the facts search of P0, even while it runs', async () => {
    expect(analyst.cached(U1, 'facts')).toBeNull();
    const facts = analyst.analyse(U1, 'facts');
    await tick();
    const quick = analyst.analyse(U1_NG5, 'quick');
    const [f, q] = await Promise.all([facts, quick]);
    expect(f!.lines).toHaveLength(3);
    expect(q).not.toBeNull();
    expect(rec.gos.slice(-2).map((g) => [g.go, g.fen])).toEqual([
      ['go depth 12 movetime 700', U1],
      ['go depth 10 movetime 400', U1_NG5],
    ]);
  });

  it('a deep search waits for the nudge and facts searches, and is dropped once the player moves on', async () => {
    const p0 = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 4 4';
    const p1 = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 5 4';
    const before = rec.gos.length;
    const deep0 = analyst.analyse(p0, 'deep');
    const facts0 = analyst.analyse(p0, 'facts');
    await tick();
    const quick1 = analyst.analyse(p1, 'quick');
    expect(await deep0).toBeNull();
    expect((await facts0)!.lines).toHaveLength(3);
    expect(await quick1).not.toBeNull();
    expect(rec.gos.slice(before).map((g) => [g.go, g.fen])).toEqual([
      ['go depth 12 movetime 700', p0],
      ['go depth 10 movetime 400', p1],
    ]);
  });

  it('runs searches asked for together in the order quick, facts, puzzle, deep', async () => {
    const endgame = '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1';
    const before = rec.gos.length;
    await Promise.all([
      analyst.analyse(endgame, 'deep'),
      analyst.analyse('8/4P1k1/8/8/8/8/6K1/8 w - - 0 1', 'puzzle'),
      analyst.analyse(endgame, 'facts'),
      analyst.analyse(endgame, 'quick'),
    ]);
    expect(rec.gos.slice(before).map((g) => g.go)).toEqual([
      'go depth 10 movetime 400',
      'go depth 12 movetime 700',
      'go depth 10 movetime 400',
      'go depth 16 movetime 1500',
    ]);
    expect(rec.gos.slice(before).map((g) => g.options.MultiPV)).toEqual(['1', '3', '1', '3']);
  });

  it('a facts search for a new position supersedes stale searches, queued or running', async () => {
    const stale = analyst.analyse('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'facts');
    const fresh = analyst.analyse('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2', 'facts');
    expect(await stale).toBeNull();
    expect((await fresh)!.lines).toHaveLength(3);

    const deep = analyst.analyse('r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 1 7', 'deep');
    await tick();
    const started = performance.now();
    const next = analyst.analyse('r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 b - - 0 7', 'facts');
    expect(await deep).toBeNull();
    expect((await next)!.lines).toHaveLength(3);
    expect(performance.now() - started).toBeLessThan(1400);
  });

  it('puzzle checks queue and never cancel each other', async () => {
    const [a, b] = await Promise.all([
      analyst.analyse('8/4P1k1/8/8/8/8/6K1/8 w - - 0 1', 'puzzle'),
      analyst.analyse('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'puzzle'),
    ]);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
  });

  it('cancel() drops queued searches, stops the running one, and keeps the cache', async () => {
    const running = analyst.analyse('r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 b - - 0 8', 'deep');
    await tick();
    const queued = analyst.analyse('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'puzzle');
    analyst.cancel();
    expect(await queued).toBeNull();
    expect(await running).toBeNull();
    expect(analyst.cached(START, 'facts')).not.toBeNull();
    // the analyst carries on afterwards
    expect(await analyst.analyse(MATE_IN_1, 'quick')).not.toBeNull();
  });

  it('keeps at most the cache size, dropping the oldest position first', async () => {
    const small = createAnalyst(worker, { cacheSize: 2 });
    const fens = [
      '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1',
      '4k3/8/8/8/8/8/3P4/4K3 w - - 0 1',
      '4k3/8/8/8/8/8/2P5/4K3 w - - 0 1',
    ];
    for (const fen of fens) await small.analyse(fen, 'facts');
    expect(small.cached(fens[0], 'facts')).toBeNull();
    expect(small.cached(fens[1], 'facts')).not.toBeNull();
    expect(small.cached(fens[2], 'facts')).not.toBeNull();
    const gos = rec.gos.length;
    await small.analyse(fens[0], 'facts');
    expect(rec.gos.length).toBe(gos + 1);
  });

  it('reads scores from the side to move and turns them to the player', async () => {
    const r = await analyst.analyse(MATE_IN_1, 'facts');
    expect(bestScore(r)).toBe(9990);
    expect(scoreOfMove(r, 'a1a8')).toBe(9990);
    expect(scoreOfMove(r, 'h7h8')).toBeNull();
    expect(playerScore(r, 'w')).toBe(9990);
    expect(playerScore(r, 'b')).toBe(-9990);
    expect(bestScore(null)).toBeNull();
    expect(playerScore(null, 'w')).toBeNull();
    expect(toPlayerView(120, 'b', 'w')).toBe(-120);
    expect(toPlayerView(120, 'w', 'w')).toBe(120);
    expect(turnOf(AFTER_E4)).toBe('b');
    expect(turnOf(START)).toBe('w');
  });
});

describe('the two app engines', () => {
  afterAll(() => setEngineFactoryForTests(null));

  it('are created once, with hash 32 for the analyst and 16 for the opponent', async () => {
    const rec = recordingFactory();
    setEngineFactoryForTests(rec.factory);
    const engines = getEngines();
    expect(getEngines()).toBe(engines);
    await engines.ready;
    expect(engines.analyst.isReady).toBe(true);
    expect(engines.opponent.isReady).toBe(true);
    expect(rec.logs).toHaveLength(2);
    expect(rec.logs[0]).toContain('setoption name Hash value 32');
    expect(rec.logs[1]).toContain('setoption name Hash value 16');
    const r = await engines.analystApi.analyse(MATE_IN_1, 'quick');
    expect(r!.bestmove).toBe('a1a8');
    disposeEngines();
    expect(engines.analyst.isReady).toBe(false);
    expect(getEngines()).not.toBe(engines);
  });

  it('are ready even when the engine cannot start, and then search nothing', async () => {
    setEngineFactoryForTests(() => {
      throw new Error('no worker here');
    });
    const engines = getEngines();
    await engines.ready;
    expect(engines.analyst.isDown).toBe(true);
    expect(engines.opponent.isDown).toBe(true);
    expect(await engines.analystApi.analyse(START, 'facts')).toBeNull();
  });
});
