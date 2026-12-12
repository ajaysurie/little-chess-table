import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineWorker } from '../../src/engine/EngineWorker';
import { dangerSquares } from '../../src/practice/check';
import { engineCheck, engineVerdict } from '../../src/practice/engineCheck';
import { generatePosition, ruleCheck } from '../../src/practice/generate';
import { STARTER } from '../../src/practice/progress';
import type { PracticePosition, PracticeType } from '../../src/practice/types';
import { nodeEngine } from './helpers/nodeEngine';

function position(fen: string, type: PracticeType, extra: Partial<PracticePosition> = {}): PracticePosition {
  return { id: 'test', fen, type, tier: 1, inDanger: dangerSquares(fen), ...extra };
}

describe('engine checks with the puzzle profile, on the real engine', () => {
  let engine: EngineWorker;
  beforeAll(async () => {
    engine = await nodeEngine('analyst', 32);
  });
  afterAll(() => engine.dispose());

  async function verdict(p: PracticePosition) {
    await engine.newGame();
    return engineVerdict(p, engine);
  }

  it('accepts a checked position of every type from the starter set', async () => {
    for (const type of ['spot', 'save', 'spot-save', 'take', 'safe-or-not', 'find-safe'] as const) {
      const p = STARTER.find((s) => s.type === type && s.tier === 2)!;
      expect(await verdict(p), `${type} ${p.fen}`).toMatchObject({ ok: true });
    }
  });

  it('rejects a save position where the best move is not a save', async () => {
    // rule-valid (the d5 knight hangs to the c6 pawn), but the engine prefers another move
    const p = generatePosition({ type: 'save', tier: 1, seed: 29 })!;
    expect(p.fen).toBe('1bk5/1p6/2p4p/1n1N4/8/2PP1N2/P6P/3K4 w - - 0 1');
    expect(ruleCheck(p)).toBe(true);
    expect(await verdict(p)).toMatchObject({ ok: false, reason: 'best-is-not-a-save' });
  });

  it('rejects a free capture that loses to a back-rank mate', async () => {
    // Rxd5 wins the knight on the exchange count, but Re1 is mate
    const p = position('4r1k1/5ppp/8/3n4/8/B7/5PPP/3R2K1 w - - 0 1', 'take');
    expect(await verdict(p)).toMatchObject({ ok: false, reason: 'capture-is-not-best' });
  });

  it('rejects a Take where letting black move first costs too little', async () => {
    const p = generatePosition({ type: 'take', tier: 1, seed: 49 })!;
    expect(p.fen).toBe('8/k7/1p2nr2/1Bp2pp1/n1P5/8/2R2P1P/5K2 w - - 0 1');
    expect(await verdict(p)).toMatchObject({ ok: false, reason: 'not-urgent' });
  });

  it('rejects a position that is not even, or has a mate', async () => {
    const mate = position('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'find-safe', { piece: 'a1' });
    expect(await verdict(mate)).toMatchObject({ ok: false, reason: 'unbalanced' });
    const queenUp = position('6k1/5ppp/8/8/6p1/5N2/Q5PP/7K w - - 0 1', 'save', { piece: 'f3' });
    expect(await verdict(queenUp)).toMatchObject({ ok: false, reason: 'unbalanced' });
  });

  it('engineCheck is the verdict as a yes or no', async () => {
    const good = STARTER.find((s) => s.type === 'save' && s.tier === 1)!;
    await engine.newGame();
    expect(await engineCheck(good, engine)).toBe(true);
    await engine.newGame();
    expect(await engineCheck(position('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'find-safe', { piece: 'a1' }), engine)).toBe(false);
  });

  it('never cancels a search that is already running (it waits in line)', async () => {
    await engine.newGame();
    const game = engine.search({ fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', depth: 12, movetime: 700 });
    const check = engineCheck(STARTER[0], engine);
    expect(await game).not.toBeNull();
    expect(typeof (await check)).toBe('boolean');
  });

  it('an engine that answers nothing never accepts a position', async () => {
    const down = { search: async () => null };
    expect(await engineCheck(STARTER[0], down)).toBe(false);
    expect(await engineVerdict(STARTER[0], down)).toEqual({ ok: false, reason: 'no-search' });
  });
});
