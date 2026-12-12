import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineWorker } from '../../src/engine/EngineWorker';
import type { EngineLine } from '../../src/chess/types';
import { availableMotifs, inTopLines, playedMotifs } from '../../src/chess/motifs';
import { load, playUci } from '../../src/chess/rules';
import { nodeEngine } from './helpers/nodeEngine';

const U5 = 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
const U6 = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
const U7 = '8/4P1k1/8/8/8/8/6K1/8 w - - 0 1';
const U8 = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
const U9 = '4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1';
const U10 = '4k3/8/8/8/4N3/8/8/4RK2 w - - 0 1';
/** White can fork queen and rooks with Nc7, but Black then mates on the back rank. */
const BACK_RANK = 'r3r1k1/5ppp/4q3/1N6/8/8/5PPP/6K1 w - - 0 1';

function after(fen: string, uci: string): string {
  const c = load(fen);
  if (!playUci(c, uci)) throw new Error(`illegal ${uci}`);
  return c.fen();
}

function kinds(fen: string, uci: string): string[] {
  return playedMotifs(fen, uci).map((m) => m.kind);
}

describe('tactic geometry (DESIGN.md 6.6)', () => {
  it('U8: Nc7+ forks the king and the rook', () => {
    const fork = playedMotifs(U8, 'b5c7').find((m) => m.kind === 'fork');
    expect(fork).toMatchObject({ status: 'played', by: 'w', square: 'c7', confirmed: false });
    expect([...(fork?.targets ?? [])].sort()).toEqual(['a8', 'e8']);
    expect(fork?.move).toMatchObject({ uci: 'b5c7', san: 'Nc7+' });
  });

  it('no fork when the forking piece can be taken', () => {
    // the b8 bishop takes the knight on c7
    expect(kinds('rb2k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7')).not.toContain('fork');
  });

  it('U9: Bb5 pins the c6 knight, which has no legal move', () => {
    const p1 = load(after(U9, 'f1b5'));
    expect(p1.moves({ square: 'c6' })).toHaveLength(0);
    const pin = playedMotifs(U9, 'f1b5').find((m) => m.kind === 'pin');
    expect(pin).toMatchObject({ square: 'b5', pinned: 'c6', behind: 'e8' });
  });

  it('a pin that was already there is not found again', () => {
    // Ba4 already pins the knight; sliding to b5 keeps the same pin
    expect(kinds('4k3/8/2n5/8/B7/8/8/4K3 w - - 0 1', 'a4b5')).not.toContain('pin');
  });

  it('pin to a piece and skewer (Grown-Up names)', () => {
    // Bb5 pins the c6 knight to the e8 rook (not the king)
    expect(kinds('3kr3/8/2n5/8/8/8/8/5BK1 w - - 0 1', 'f1b5')).toContain('pinToPiece');
    // Rd1+ is a line attack on the king with the d8 rook behind it
    expect(kinds('3r4/8/8/3k4/8/8/8/R3K3 w - - 0 1', 'a1d1')).toContain('skewer');
  });

  it('U10: Nc5 is a discovered check from e1; Nd6 is a double check from d6 and e1', () => {
    const disc = playedMotifs(U10, 'e4c5').find((m) => m.kind === 'discoveredCheck');
    expect(disc).toMatchObject({ square: 'e1', checkers: ['e1'], targets: ['e8'] });
    const dbl = playedMotifs(U10, 'e4d6').find((m) => m.kind === 'doubleCheck');
    expect(dbl).toMatchObject({ square: 'd6', checkers: ['d6', 'e1'] });
    expect(kinds(U10, 'e4d6')).not.toContain('discoveredCheck');
  });

  it('discovered attack: the knight steps away and the bishop now hits the rook', () => {
    const m = playedMotifs('4k3/6r1/8/8/8/2N5/1B6/4K3 w - - 0 1', 'c3b5').find((x) => x.kind === 'discoveredAttack');
    expect(m).toMatchObject({ square: 'b2', targets: ['g7'] });
  });

  it('U5: en passant is available and always confirmed', () => {
    const ep = load(U5).moves({ verbose: true }).find((m) => m.from === 'e5' && m.to === 'd6');
    expect(ep?.isEnPassant()).toBe(true);
    const motif = availableMotifs(U5).find((m) => m.kind === 'enPassant');
    expect(motif).toMatchObject({ status: 'available', confirmed: true, square: 'd6', targets: ['d5'] });
  });

  it('U6: castling e1g1 is legal and available', () => {
    expect(load(U6).moves({ verbose: true }).some((m) => m.from === 'e1' && m.to === 'g1' && m.isKingsideCastle())).toBe(true);
    expect(availableMotifs(U6).find((m) => m.kind === 'castling')).toMatchObject({ move: { uci: 'e1g1' }, confirmed: true });
  });

  it('U7: four promotion moves on e8, each a confirmed promotion', () => {
    const promos = load(U7).moves({ verbose: true }).filter((m) => m.to === 'e8' && m.isPromotion());
    expect(promos.map((m) => m.promotion).sort()).toEqual(['b', 'n', 'q', 'r']);
    const motifs = availableMotifs(U7).filter((m) => m.kind === 'promotion');
    expect(motifs.map((m) => m.move.uci).sort()).toEqual(['e7e8b', 'e7e8n', 'e7e8q', 'e7e8r']);
    expect(motifs.every((m) => m.confirmed)).toBe(true);
  });

  it('confirmedOnly drops unconfirmed tactics and keeps the rule facts', () => {
    const all = availableMotifs(U5);
    expect(all.some((m) => !m.confirmed)).toBe(true);
    expect(availableMotifs(U5, undefined, { confirmedOnly: true }).map((m) => m.kind)).toEqual(['enPassant']);
  });
});

describe('the engine confirms tactics (6.6)', () => {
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

  /** bestBefore and after, both from the mover's point of view, as the app computes them. */
  async function scores(fen: string, uci: string): Promise<{ bestBefore: number; after: number }> {
    const before = await lines(fen);
    const next = await lines(after(fen, uci));
    return { bestBefore: before[0].scoreCp, after: -next[0].scoreCp };
  }

  it('an available fork the engine likes is confirmed (U8)', async () => {
    const l = await lines(U8);
    expect(inTopLines('b5c7', l)).toBe(true);
    const fork = availableMotifs(U8, l).find((m) => m.kind === 'fork');
    expect(fork).toMatchObject({ move: { uci: 'b5c7' }, confirmed: true });
  });

  it('an available fork that loses is not confirmed', async () => {
    const l = await lines(BACK_RANK);
    const fork = availableMotifs(BACK_RANK, l).find((m) => m.kind === 'fork' && m.move.uci === 'b5c7');
    expect(fork).toBeDefined();
    expect(fork?.confirmed).toBe(false);
    expect(availableMotifs(BACK_RANK, l, { confirmedOnly: true }).some((m) => m.kind === 'fork')).toBe(false);
  });

  it('played tactics are confirmed when the score holds (U8 fork, U9 pin, U10 checks)', async () => {
    expect(playedMotifs(U8, 'b5c7', await scores(U8, 'b5c7')).find((m) => m.kind === 'fork')?.confirmed).toBe(true);
    expect(playedMotifs(U9, 'f1b5', await scores(U9, 'f1b5')).find((m) => m.kind === 'pin')?.confirmed).toBe(true);
    expect(playedMotifs(U10, 'e4c5', await scores(U10, 'e4c5')).find((m) => m.kind === 'discoveredCheck')?.confirmed).toBe(true);
    expect(playedMotifs(U10, 'e4d6', await scores(U10, 'e4d6')).find((m) => m.kind === 'doubleCheck')?.confirmed).toBe(true);
  });

  it('a played fork that walks into mate is not confirmed', async () => {
    const s = await scores(BACK_RANK, 'b5c7');
    expect(s.after).toBeLessThan(s.bestBefore - 80);
    expect(playedMotifs(BACK_RANK, 'b5c7', s).find((m) => m.kind === 'fork')?.confirmed).toBe(false);
  });
});
