import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { threats } from '../../src/chess/exchange';
import type { Rng } from '../../src/chess/rng';
import { legalMoves, load, uciOf } from '../../src/chess/rules';
import type { EngineLine } from '../../src/chess/types';
import type { EngineWorker } from '../../src/engine/EngineWorker';
import {
  giftCandidates,
  giftHolds,
  isGiftDue,
  newGiftState,
  recordOpponentMove,
  verifyGifts,
} from '../../src/engine/opponent/gifts';
import type { GiftCandidate, GiftDueInput } from '../../src/engine/opponent/gifts';
import { chooseOpponentMove } from '../../src/engine/opponent/opponent';
import type { SearchResult } from '../../src/engine/types';
import { nodeEngine } from './helpers/nodeEngine';

const constant = (v: number): Rng => () => v;

function after(fen: string, uci: string): string {
  const c = load(fen);
  const m = legalMoves(c).find((x) => uciOf(x) === uci);
  if (!m) throw new Error(`${uci} is not legal in ${fen}`);
  c.move({ from: m.from, to: m.to });
  return c.fen();
}

/** The gift rule, read from the position after the move: one free knight, bishop or rook, never the queen. */
function leavesOneFreePiece(fen: string): boolean {
  const t = threats(fen);
  const big = t.filter((x) => x.gain >= 3);
  return (
    big.length === 1 &&
    big[0].gain <= 5 &&
    ['n', 'b', 'r'].includes(big[0].victimPiece) &&
    big[0].kind === 'free' &&
    !t.some((x) => x.victimPiece === 'q')
  );
}

// Black (the opponent) to move at move 7. Material is level.
const LEVEL_FEN = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 b - - 0 7';
// The same with White's f3 knight gone: Black is a piece up.
const AHEAD_FEN = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP4/PPP2PPP/R1BQ1RK1 b - - 0 7';

describe('gift bookkeeping', () => {
  it('counts opponent moves since the last gift', () => {
    let s = newGiftState();
    expect(s.movesSinceGift).toBe(0);
    s = recordOpponentMove(s, false);
    s = recordOpponentMove(s, false);
    expect(s.movesSinceGift).toBe(2);
    expect(recordOpponentMove(s, true).movesSinceGift).toBe(0);
  });
});

describe('a gift is due', () => {
  const base: GiftDueInput = {
    level: 1,
    fen: LEVEL_FEN,
    playerColour: 'w',
    giftState: { movesSinceGift: 4 },
    keepItClose: false,
    opponentBestCp: 0,
    rng: constant(0.1),
  };
  const due = (over: Partial<GiftDueInput>): boolean => isGiftDue({ ...base, ...over });

  it('when every rule holds and the coin flip passes', () => {
    expect(due({})).toBe(true);
    expect(due({ rng: constant(0.9) })).toBe(false);
  });

  it('from move 5 on', () => {
    expect(due({ fen: LEVEL_FEN.replace(/ 7$/, ' 4') })).toBe(false);
    expect(due({ fen: LEVEL_FEN.replace(/ 7$/, ' 5') })).toBe(true);
  });

  it('after 4 opponent moves at level 1 and 8 at level 2, never at levels 3 to 5', () => {
    expect(due({ giftState: { movesSinceGift: 3 } })).toBe(false);
    expect(due({ level: 2, giftState: { movesSinceGift: 7 } })).toBe(false);
    expect(due({ level: 2, giftState: { movesSinceGift: 8 } })).toBe(true);
    for (const level of [3, 4, 5] as const) expect(due({ level, giftState: { movesSinceGift: 50 } })).toBe(false);
  });

  it('not when the opponent is behind by 6 points or the player is ahead by 10', () => {
    expect(due({ opponentBestCp: -600 })).toBe(false);
    expect(due({ opponentBestCp: -599 })).toBe(true);
    // White is a queen and a pawn up
    expect(due({ fen: 'r1b2rk1/ppp2pp1/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 b - - 0 7' })).toBe(false);
    // without an engine score, material decides: White is a rook and a pawn up
    const sixUp = '2bq1rk1/ppp2pp1/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 b - - 0 7';
    expect(due({ fen: sixUp, opponentBestCp: undefined })).toBe(false);
    expect(due({ fen: sixUp })).toBe(true);
  });

  it('keep it close: 2 moves sooner when the player is behind by 5, none when ahead by 9', () => {
    const rookDown = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/2BQ1RK1 b - - 0 7';
    expect(due({ fen: rookDown, giftState: { movesSinceGift: 2 } })).toBe(false);
    expect(due({ fen: rookDown, giftState: { movesSinceGift: 2 }, keepItClose: true })).toBe(true);
    expect(due({ fen: rookDown, level: 2, giftState: { movesSinceGift: 6 }, keepItClose: true })).toBe(true);
    const queenUp = 'r1b2rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 b - - 0 7';
    expect(due({ fen: queenUp })).toBe(true);
    expect(due({ fen: queenUp, keepItClose: true })).toBe(false);
  });

  it('flips the coin only when everything else holds', () => {
    let draws = 0;
    const counting: Rng = () => {
      draws++;
      return 0.1;
    };
    due({ giftState: { movesSinceGift: 0 }, rng: counting });
    due({ level: 3, rng: counting });
    expect(draws).toBe(0);
    due({ rng: counting });
    expect(draws).toBe(1);
  });
});

describe('gift candidates (exchange calculation only)', () => {
  it('each leaves exactly one free knight, bishop or rook, and none is a capture', () => {
    const cands = giftCandidates(AHEAD_FEN);
    expect(cands.map((c) => c.uci).sort()).toEqual(['c5a3', 'c8f5', 'c8h3', 'f6h5']);
    const c = load(AHEAD_FEN);
    for (const cand of cands) {
      const m = legalMoves(c).find((x) => uciOf(x) === cand.uci)!;
      expect(m.isCapture()).toBe(false);
      expect(leavesOneFreePiece(after(AHEAD_FEN, cand.uci))).toBe(true);
      expect(cand.gain).toBeGreaterThanOrEqual(3);
      expect(cand.gain).toBeLessThanOrEqual(5);
    }
  });

  it('counts leaving an attacked piece where it is, but not saving it', () => {
    // the h3 bishop can already be taken for free
    const fen = 'r2q1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N1b/PPP2PPP/R1BQ1RK1 b - - 0 7';
    const cands = giftCandidates(fen);
    expect(cands.find((c) => c.uci === 'a7a6')).toMatchObject({ victimSquare: 'h3', victimPiece: 'b', capture: 'g2h3' });
    expect(cands.find((c) => c.uci === 'h3f5')).toMatchObject({ victimSquare: 'f5', capture: 'e4f5' });
    expect(cands.some((c) => c.uci === 'h3e6')).toBe(false);
    for (const cand of cands) expect(leavesOneFreePiece(after(fen, cand.uci))).toBe(true);
  });
});

describe('nothing worse hides behind a gift (the engine rule)', () => {
  const cand: GiftCandidate = { uci: 'c8f5', capture: 'e4f5', victimSquare: 'f5', victimPiece: 'b', gain: 3 };
  const line = (uci: string, scoreCp: number, mate?: number): EngineLine => ({
    uci,
    san: uci,
    scoreCp,
    pv: [uci],
    depth: 10,
    ...(mate !== undefined ? { mate } : {}),
  });
  const result = (...lines: EngineLine[]): SearchResult => ({ fen: '', lines, bestmove: lines[0]?.uci ?? null, depth: 10, timeMs: 1 });

  it('holds when the opponent loses no more than 100 x gain + 200 from its best score before the gift', () => {
    // level before the gift: the score may fall to -(100 x 3 + 200) = -500 for the opponent
    expect(giftHolds(result(line('e4f5', 500), line('c1g5', 100)), cand, 0)).toBe(true);
    expect(giftHolds(result(line('e4f5', 501), line('c1g5', 100)), cand, 0)).toBe(false);
  });

  it('measures the fall from the score before the gift, not from zero', () => {
    // the opponent was 3 pawns behind: a fall to -800 is still only the piece itself
    expect(giftHolds(result(line('e4f5', 800), line('c1g5', 100)), cand, -300)).toBe(true);
    expect(giftHolds(result(line('e4f5', 801), line('c1g5', 100)), cand, -300)).toBe(false);
    // the opponent was 2 pawns ahead: the same gift may only fall to -300
    expect(giftHolds(result(line('e4f5', 300), line('c1g5', 100)), cand, 200)).toBe(true);
    expect(giftHolds(result(line('e4f5', 301), line('c1g5', 100)), cand, 200)).toBe(false);
  });

  it('fails when the player has a mate in 3 or less', () => {
    expect(giftHolds(result(line('d1h5', 9970, 3), line('e4f5', 400)), cand, 0)).toBe(false);
  });

  it('fails when taking the piece would be a trap', () => {
    expect(giftHolds(result(line('c1g5', 300), line('e4f5', 199)), cand, 0)).toBe(false);
    expect(giftHolds(result(line('c1g5', 300), line('e4f5', 200)), cand, 0)).toBe(true);
    expect(giftHolds(result(line('c1g5', 300), line('a2a3', 250)), cand, 0)).toBe(false);
  });
});

describe('gifts on the real engine', () => {
  let engine: EngineWorker;
  beforeAll(async () => {
    engine = await nodeEngine('opponent', 16);
  });
  afterAll(() => engine.dispose());

  it('accepts gifts that cost only the piece', async () => {
    const ok = await verifyGifts(engine, AHEAD_FEN, giftCandidates(AHEAD_FEN));
    expect(ok.length).toBeGreaterThan(0);
  });

  it('rejects a gift that lets the player mate', async () => {
    // White is the giver here: Nc1 leaves that knight free, but Qxc1 is mate
    const mateIn1 = 'r3kb1r/p1p2ppp/bnp5/6q1/4P3/8/PPP1NPPP/RN2K2R w KQkq - 0 11';
    const c1 = giftCandidates(mateIn1).filter((c) => c.uci === 'e2c1');
    expect(c1).toHaveLength(1);
    expect(await verifyGifts(engine, mateIn1, c1)).toEqual([]);
    // Bf4 leaves the bishop to the knight, and Black has mate in 3
    const mateIn3 = 'r1b1k2r/ppp2ppp/2p5/7n/q3P3/2b1B3/PPP1KPPP/R4B1R w kq - 2 11';
    const f4 = giftCandidates(mateIn3).filter((c) => c.uci === 'e3f4');
    expect(f4).toHaveLength(1);
    expect(await verifyGifts(engine, mateIn3, f4)).toEqual([]);
  });

  it('a piece up, Sleepy Cub keeps its lead: handing the piece back costs more than the piece itself', async () => {
    // Black is a piece up (about +7 for Black). Every gift here also gives the extra piece back, which
    // falls 640 to 750 cp from the score before; the allowance for a minor piece is 500.
    await engine.newGame();
    const r = await chooseOpponentMove({
      fen: AHEAD_FEN,
      level: 1,
      rng: constant(0.25),
      giftState: { movesSinceGift: 4 },
      keepItClose: true,
      playerColour: 'w',
      opponentWorker: engine,
    });
    expect(r).not.toBeNull();
    expect(r!.gift).toBe(false);
    expect(leavesOneFreePiece(after(AHEAD_FEN, r!.uci))).toBe(false);
  });

  it('Sleepy Cub finds a gift in a quiet, level middlegame when one is due', async () => {
    // Black to move at move 13, material level, engine score within a quarter pawn. Several quiet
    // moves leave one piece open, and the cheapest of them cost the opponent less than the piece.
    const level = 'r1bqkb1r/3p1p1p/p3pn2/1p4p1/1P3B2/P1Q1PB2/2P2PPP/R3K1NR b KQkq - 1 13';
    await engine.newGame();
    const r = await chooseOpponentMove({
      fen: level,
      level: 1,
      rng: constant(0.25),
      giftState: { movesSinceGift: 4 },
      keepItClose: true,
      playerColour: 'w',
      opponentWorker: engine,
    });
    expect(r).not.toBeNull();
    expect(r!.gift).toBe(true);
    expect(r!.source).toBe('chooser');
    expect(leavesOneFreePiece(after(level, r!.uci))).toBe(true);
  });

  it('gives no gift when none is due, and Steady Badger never does', async () => {
    const notDue = await chooseOpponentMove({
      fen: AHEAD_FEN,
      level: 1,
      rng: constant(0.25),
      giftState: { movesSinceGift: 1 },
      keepItClose: true,
      playerColour: 'w',
      opponentWorker: engine,
    });
    expect(notDue!.gift).toBe(false);
    const badger = await chooseOpponentMove({
      fen: AHEAD_FEN,
      level: 3,
      rng: constant(0.25),
      giftState: { movesSinceGift: 40 },
      keepItClose: true,
      playerColour: 'w',
      opponentWorker: engine,
    });
    expect(badger!.gift).toBe(false);
    expect(leavesOneFreePiece(after(AHEAD_FEN, badger!.uci))).toBe(false);
  });
});
