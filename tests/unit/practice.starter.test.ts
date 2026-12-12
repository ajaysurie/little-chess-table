import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inDanger } from '../../src/chess/exchange';
import { tryLoad } from '../../src/chess/rules';
import type { EngineWorker } from '../../src/engine/EngineWorker';
import { engineCheck } from '../../src/practice/engineCheck';
import { ruleCheck } from '../../src/practice/generate';
import { STARTER } from '../../src/practice/progress';
import { PRACTICE_TYPES, SAVE_FAMILY, TIERS } from '../../src/practice/types';
import type { PracticePosition } from '../../src/practice/types';
import { nodeEngine } from './helpers/nodeEngine';

// Read the file itself, so the test sees exactly what the app's static import gets.
const raw = JSON.parse(readFileSync(new URL('../../src/data/practice-starter.json', import.meta.url), 'utf8')) as PracticePosition[];

describe('src/data/practice-starter.json', () => {
  it('has 30 positions, 6 per tier, one of each type per tier', () => {
    expect(raw).toHaveLength(30);
    for (const tier of TIERS) {
      const atTier = raw.filter((p) => p.tier === tier);
      expect(atTier).toHaveLength(6);
      expect(atTier.map((p) => p.type).sort()).toEqual([...PRACTICE_TYPES].sort());
    }
  });

  it('every board is different and every id is unique', () => {
    expect(new Set(raw.map((p) => p.fen)).size).toBe(30);
    expect(new Set(raw.map((p) => p.id)).size).toBe(30);
  });

  it('every FEN loads, white to move, and passes ruleCheck', () => {
    for (const p of raw) {
      const chess = tryLoad(p.fen);
      expect(chess, p.fen).not.toBeNull();
      expect(chess!.turn()).toBe('w');
      expect(ruleCheck(p), `${p.type} t${p.tier} ${p.fen}`).toBe(true);
    }
  });

  it('save-family positions: exactly one white non-pawn piece in danger, with gain 3 or more', () => {
    for (const p of raw.filter((x) => SAVE_FAMILY.includes(x.type))) {
      const danger = inDanger(p.fen, 'w');
      const victims = [...new Set(danger.map((t) => t.victimSquare))];
      expect(victims, p.fen).toHaveLength(1);
      expect(danger[0].victimPiece).not.toBe('p');
      expect(Math.max(...danger.map((t) => t.gain))).toBeGreaterThanOrEqual(3);
      expect(p.inDanger).toEqual(victims);
    }
  });

  it('the app’s parsed copy is the file, entry for entry', () => {
    expect(STARTER).toEqual(raw);
  });

  describe('engine-checked', () => {
    let engine: EngineWorker;
    beforeAll(async () => {
      engine = await nodeEngine('starter', 32);
    });
    afterAll(() => engine.dispose());

    it('every position still passes the engine checks', async () => {
      for (const p of raw) {
        await engine.newGame();
        expect(await engineCheck(p, engine), `${p.type} t${p.tier} ${p.fen}`).toBe(true);
      }
    });
  });
});
