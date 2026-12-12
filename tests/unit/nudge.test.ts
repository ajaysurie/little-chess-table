import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineWorker } from '../../src/engine/EngineWorker';
import type { NudgeInput, NudgeLimits, NudgeSettings } from '../../src/game/nudge';
import { NUDGE_LIMITS_START, checkNudge, nudgeAllowed, nudgeLimitsAfter } from '../../src/game/nudge';
import { inDanger, threats } from '../../src/chess/exchange';
import { load, playUci } from '../../src/chess/rules';
import { nodeEngine } from './helpers/nodeEngine';

const U1 = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const U3 = '3r2k1/5ppp/8/8/8/3B4/5PPP/3Q2K1 w - - 0 1';
const U11 = '7k/8/6K1/8/8/8/5Q2/8 w - - 0 1';
const U12 = 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2';
const U13 = 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4';
const U14 = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3';
/** Sicilian, Anti-Sozin: Ncb5 leaves only the e4 pawn to Nxe4, and that costs far more than a pawn. */
const PAWN = 'r1b1kb1r/pp2pppp/1qnp1n2/8/2BNP3/2N5/PPP2PPP/R1BQK2R w KQkq - 0 8';

const KID: NudgeSettings = { pawnsToo: false, deeperTactics: false };

function after(fen: string, uci: string): string {
  const c = load(fen);
  if (!playUci(c, uci)) throw new Error(`illegal ${uci}`);
  return c.fen();
}

describe('the nudge trigger with the real engine (DESIGN.md 8.1)', () => {
  let engine: EngineWorker;
  beforeAll(async () => {
    engine = await nodeEngine('analyst', 32);
  });
  afterAll(() => engine.dispose());

  /**
   * The numbers the game feeds the trigger: the facts search of P0 (3 lines, depth 12, 700 ms, the
   * player's view) and the quick search of P1 (1 line, depth 10, 400 ms, the opponent's view).
   */
  async function engineInput(fenBefore: string, uci: string, settings = KID): Promise<NudgeInput> {
    await engine.newGame();
    const facts = await engine.search({ fen: fenBefore, multipv: 3, depth: 12, movetime: 700 });
    if (!facts) throw new Error('no facts search');
    const input: NudgeInput = { fenBefore, uci, player: load(fenBefore).turn(), bestScoreP0: facts.lines[0].scoreCp, settings };
    const p1 = after(fenBefore, uci);
    if (!load(p1).isGameOver()) {
      const quick = await engine.search({ fen: p1, depth: 10, movetime: 400 });
      if (!quick) throw new Error('no quick search');
      input.quickScoreP1 = quick.lines[0].scoreCp;
      input.quickBestP1 = quick.lines[0].uci;
    }
    return input;
  }

  it('U1: Ng5 can be taken by the queen: a piece nudge on the knight that moved', async () => {
    expect(threats(after(U1, 'f3g5')).map((t) => `${t.from}${t.to}:${t.gain}`)).toEqual(['d8g5:3']);
    const n = checkNudge(await engineInput(U1, 'f3g5'));
    expect(n).toMatchObject({
      type: 'piece',
      victim: { square: 'g5', piece: 'n' },
      attacker: { square: 'd8', piece: 'q' },
      moved: true,
      lineId: 'nudge.moved',
      showLineId: 'nudge.show.piece',
      slots: { piece: 'knight', attacker: 'queen', san: 'Ng5', reply: 'Qxg5', sq: 'g5' },
    });
    expect(n?.drop).toBeGreaterThanOrEqual(150);
    expect(n?.showMarks).toEqual([
      { type: 'arrow-attack', from: 'd8', to: 'g5' },
      { type: 'danger', square: 'g5' },
    ]);
  });

  it('U2: Bc4 is safe: no nudge', async () => {
    expect(checkNudge(await engineInput(U1, 'f1c4'))).toBeNull();
  });

  it('U3: after Qh5 the bishop left behind is the victim, not the queen', async () => {
    expect(inDanger(U3, 'w')).toEqual([]);
    const n = checkNudge(await engineInput(U3, 'd1h5'));
    expect(n).toMatchObject({ type: 'piece', victim: { square: 'd3', piece: 'b' }, attacker: { square: 'd8', piece: 'r' }, moved: false, lineId: 'nudge.other' });
  });

  it('U11: Qf7 is stalemate when White is winning; Qf8 is mate and needs no nudge', async () => {
    const n = checkNudge(await engineInput(U11, 'f2f7'));
    expect(n).toMatchObject({ type: 'stalemate', victim: { square: 'h8', piece: 'k' }, lineId: 'nudge.stalemate', showLineId: 'nudge.show.stalemate' });
    expect(n?.showMarks.map((m) => `${m.type}:${m.square}`).sort()).toEqual(['unsafe:g7', 'unsafe:g8', 'unsafe:h7']);
    expect(load(after(U11, 'f2f8')).isCheckmate()).toBe(true);
    expect(checkNudge(await engineInput(U11, 'f2f8'))).toBeNull();
  });

  it('U12: g4 allows Qh4 mate: a king nudge with the mating arrow', async () => {
    const n = checkNudge(await engineInput(U12, 'g2g4'));
    expect(n).toMatchObject({ type: 'king', mateMove: 'd8h4', victim: { square: 'e1', piece: 'k' }, lineId: 'nudge.king', showLineId: 'nudge.show.king' });
    expect(n?.showMarks).toEqual([{ type: 'arrow-attack', from: 'd8', to: 'h4' }]);
    expect(n?.slots.reply).toBe('Qh4#');
  });

  it('U13: Bxc6 is a fair trade: the recaptures are threats, but the score hardly moves', async () => {
    const p1 = after(U13, 'b5c6');
    expect(threats(p1).every((t) => t.victimSquare === 'c6' && t.gain === 3)).toBe(true);
    const input = await engineInput(U13, 'b5c6');
    expect((input.bestScoreP0 ?? 0) + (input.quickScoreP1 ?? 0)).toBeLessThan(150);
    expect(checkNudge(input)).toBeNull();
  });

  it('U14: Qg4 hangs nothing at once, so Kid Mode stays quiet; Deeper tactics fires on the big drop', async () => {
    expect(threats(after(U14, 'd1g4')).filter((t) => t.gain >= 2)).toEqual([]);
    expect(checkNudge(await engineInput(U14, 'd1g4'))).toBeNull();
    const n = checkNudge(await engineInput(U14, 'd1g4', { pawnsToo: false, deeperTactics: true }));
    expect(n).toMatchObject({ type: 'deeper', moved: false, lineId: 'nudge.deeper' });
    expect(n?.drop).toBeGreaterThanOrEqual(250);
    expect(n?.slots.reply).toBe('d5');
    expect(n?.showMarks).toEqual([{ type: 'arrow-attack', from: 'd7', to: 'd5' }]);
  });

  it('"Pawns too": a pawn left to a costly capture nudges only with the setting on', async () => {
    expect(checkNudge(await engineInput(PAWN, 'c3b5'))).toBeNull();
    const n = checkNudge(await engineInput(PAWN, 'c3b5', { pawnsToo: true, deeperTactics: false }));
    expect(n).toMatchObject({ type: 'piece', victim: { square: 'e4', piece: 'p' }, attacker: { square: 'f6', piece: 'n' }, lineId: 'nudge.other' });
    expect(n?.drop).toBeGreaterThanOrEqual(150);
  });
});

describe('the nudge trigger when the engine is missing (8.1 flow, step 2)', () => {
  const missing = (fenBefore: string, uci: string, settings = KID): NudgeInput => ({
    fenBefore,
    uci,
    player: load(fenBefore).turn(),
    settings,
    engineMissing: true,
  });

  it('decides on pieces alone', () => {
    expect(checkNudge(missing(U1, 'f3g5'))).toMatchObject({ type: 'piece', victim: { square: 'g5' }, moved: true });
    expect(checkNudge(missing(U3, 'd1h5'))).toMatchObject({ type: 'piece', victim: { square: 'd3' }, moved: false });
    expect(checkNudge(missing(U1, 'f1c4'))).toBeNull();
    // a fair trade: the capture's own value balances the recapture
    expect(checkNudge(missing(U13, 'b5c6'))).toBeNull();
    expect(checkNudge(missing(U14, 'd1g4'))).toBeNull();
  });

  it('ignores engine numbers it was given once the engine counts as missing', () => {
    expect(checkNudge({ ...missing(U13, 'b5c6'), bestScoreP0: 50, quickScoreP1: 900 })).toBeNull();
  });

  it('king nudges need no engine; stalemate falls back to the piece count', () => {
    expect(checkNudge(missing(U12, 'g2g4'))?.type).toBe('king');
    expect(checkNudge(missing(U11, 'f2f7'))?.type).toBe('stalemate');
  });

  it('stalemate needs the player to be clearly ahead', () => {
    const input = (best: number): NudgeInput => ({ fenBefore: U11, uci: 'f2f7', player: 'w', settings: KID, bestScoreP0: best });
    expect(checkNudge(input(300))?.type).toBe('stalemate');
    expect(checkNudge(input(299))).toBeNull();
  });

  it('an illegal move or the wrong side gives no nudge', () => {
    expect(checkNudge(missing(U1, 'e1e3'))).toBeNull();
    expect(checkNudge({ ...missing(U1, 'f3g5'), player: 'b' })).toBeNull();
  });
});

describe('nudge limits (8.1, 7.1)', () => {
  const gate = (limits: NudgeLimits = NUDGE_LIMITS_START) => ({ enabled: true, limits });
  const run = (...events: Parameters<typeof nudgeLimitsAfter>[1][]): NudgeLimits =>
    events.reduce((l, e) => nudgeLimitsAfter(l, e), NUDGE_LIMITS_START);

  it('never when off, in practice, in a demo, or after the game', () => {
    expect(nudgeAllowed(gate(), 'piece')).toBe(true);
    expect(nudgeAllowed({ ...gate(), enabled: false }, 'king')).toBe(false);
    expect(nudgeAllowed({ ...gate(), practice: true }, 'king')).toBe(false);
    expect(nudgeAllowed({ ...gate(), demo: true }, 'king')).toBe(false);
    expect(nudgeAllowed({ ...gate(), gameOver: true }, 'king')).toBe(false);
  });

  it('at most twice in one turn; a move that stands starts a new turn', () => {
    expect(nudgeAllowed(gate(run('shown', 'retry')), 'piece')).toBe(true);
    expect(nudgeAllowed(gate(run('shown', 'retry', 'shown', 'retry')), 'piece')).toBe(false);
    expect(nudgeAllowed(gate(run('shown', 'retry', 'shown', 'retry')), 'king')).toBe(false);
    expect(nudgeAllowed(gate(run('shown', 'retry', 'shown', 'retry', 'committed')), 'piece')).toBe(true);
  });

  it('quiet for 3 moves after two "Play it anyway" in a row, except for king and stalemate', () => {
    const quiet = run('shown', 'anyway', 'shown', 'anyway');
    expect(quiet.quietMoves).toBe(3);
    expect(nudgeAllowed(gate(quiet), 'piece')).toBe(false);
    expect(nudgeAllowed(gate(quiet), 'deeper')).toBe(false);
    expect(nudgeAllowed(gate(quiet), 'king')).toBe(true);
    expect(nudgeAllowed(gate(quiet), 'stalemate')).toBe(true);
    const later = [1, 2, 3].reduce((l) => nudgeLimitsAfter(l, 'committed'), quiet);
    expect(nudgeAllowed(gate(nudgeLimitsAfter(quiet, 'committed')), 'piece')).toBe(false);
    expect(nudgeAllowed(gate(later), 'piece')).toBe(true);
  });

  it('"Try another square" breaks the row', () => {
    expect(run('shown', 'anyway', 'shown', 'retry', 'shown', 'anyway').quietMoves).toBe(0);
    expect(run('shown', 'anyway', 'committed', 'shown', 'anyway').quietMoves).toBe(3);
  });

  it('a new game clears everything', () => {
    expect(run('shown', 'anyway', 'shown', 'anyway', 'new-game')).toEqual(NUDGE_LIMITS_START);
  });
});
