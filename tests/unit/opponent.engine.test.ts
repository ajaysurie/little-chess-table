import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/chess/rng';
import { legalMoves, load, uciOf } from '../../src/chess/rules';
import { EngineWorker } from '../../src/engine/EngineWorker';
import { chooseOpponentMove, newGiftState } from '../../src/engine/opponent/opponent';
import type { OpponentRequest } from '../../src/engine/opponent/opponent';
import type { Level } from '../../src/engine/opponent/levels';
import { nodeEngine } from './helpers/nodeEngine';

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

const isLegal = (fen: string, uci: string): boolean => legalMoves(load(fen)).some((m) => uciOf(m) === uci);

describe('the opponent on the real engine (E27)', () => {
  let opponent: EngineWorker;
  let analyst: EngineWorker;
  beforeAll(async () => {
    [opponent, analyst] = await Promise.all([nodeEngine('opponent', 16), nodeEngine('analyst', 32)]);
  });
  afterAll(() => {
    opponent.dispose();
    analyst.dispose();
  });

  const request = (over: Partial<OpponentRequest>): OpponentRequest => ({
    fen: AFTER_E4,
    level: 1,
    rng: mulberry32(7),
    giftState: newGiftState(),
    keepItClose: true,
    playerColour: 'w',
    opponentWorker: opponent,
    ...over,
  });

  for (const level of [1, 2, 3, 4, 5, 6] as Level[]) {
    it(`level ${level} answers 1.e4 with a legal move in under 4 s`, async () => {
      const started = performance.now();
      const r = await chooseOpponentMove(request({ level }));
      const took = performance.now() - started;
      expect(r).not.toBeNull();
      expect(isLegal(AFTER_E4, r!.uci)).toBe(true);
      expect(r!.san).toMatch(/^[NBRQK]?[a-h]?[1-8]?x?[a-h][1-8]/);
      expect(r!.source).toBe(level <= 3 ? 'chooser' : level <= 5 ? 'limited' : 'full');
      expect(r!.gift).toBe(false);
      expect(r!.fen).toBe(AFTER_E4);
      expect(took).toBeLessThan(4000);
      expect(r!.ms).toBeLessThan(4000);
    });
  }

  it('levels 1 to 3 never walk into a mate in 1', async () => {
    const backRank = '1r4k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 30';
    for (const level of [1, 2, 3] as Level[]) {
      for (let seed = 1; seed <= 8; seed++) {
        const r = await chooseOpponentMove(request({ fen: backRank, level, rng: mulberry32(seed), playerColour: 'w' }));
        expect(r!.uci).not.toBe('b8a8');
      }
    }
  });

  it('runs the gift checks on the analyst worker when one is given', async () => {
    // a quiet, level middlegame where a gift holds (see opponent.gifts.test.ts)
    const levelFen = 'r1bqkb1r/3p1p1p/p3pn2/1p4p1/1P3B2/P1Q1PB2/2P2PPP/R3K1NR b KQkq - 1 13';
    const r = await chooseOpponentMove(
      request({ fen: levelFen, rng: () => 0.25, giftState: { movesSinceGift: 6 }, analystWorker: analyst }),
    );
    expect(r!.gift).toBe(true);
    expect(isLegal(levelFen, r!.uci)).toBe(true);
  });

  it('plays the scripted move when it is legal, and ignores one that is not', async () => {
    const scripted = await chooseOpponentMove(request({ scripted: ['e7e5', 'b8c6'] }));
    expect(scripted).toMatchObject({ uci: 'e7e5', san: 'e5', source: 'scripted', gift: false });
    const ignored = await chooseOpponentMove(request({ scripted: ['e2e4'] }));
    expect(ignored!.source).toBe('chooser');
    expect(isLegal(AFTER_E4, ignored!.uci)).toBe(true);
  });
});

describe('the opponent without an engine', () => {
  it('falls back to the rules-only chooser when the engine is down or missing', async () => {
    const down = new EngineWorker('down', () => {
      throw new Error('no worker here');
    }, { hash: 16 });
    await down.start();
    expect(down.isDown).toBe(true);
    for (const level of [1, 4] as Level[]) {
      const r = await chooseOpponentMove({
        fen: AFTER_E4,
        level,
        rng: mulberry32(1),
        giftState: newGiftState(),
        keepItClose: false,
        playerColour: 'w',
        opponentWorker: down,
      });
      expect(r!.source).toBe('fallback');
      expect(isLegal(AFTER_E4, r!.uci)).toBe(true);
    }
    const none = await chooseOpponentMove({
      fen: AFTER_E4,
      level: 2,
      rng: mulberry32(1),
      giftState: newGiftState(),
      keepItClose: false,
      playerColour: 'w',
      opponentWorker: null,
    });
    expect(none!.source).toBe('fallback');
  });

  it('resolves null only when there is no legal move', async () => {
    const base = { level: 1 as Level, rng: mulberry32(1), giftState: newGiftState(), keepItClose: false, playerColour: 'b' as const, opponentWorker: null };
    expect(await chooseOpponentMove({ ...base, fen: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3' })).toBeNull();
    expect(await chooseOpponentMove({ ...base, fen: 'not a fen' })).toBeNull();
  });
});
