import { beforeAll, describe, expect, it } from 'vitest';
import { capturesOnto, guards, inDanger, threats } from '../../src/chess/exchange';
import { fileIndex, flipTurn, load, playUci, rankIndex, tryLoad } from '../../src/chess/rules';
import type { Square } from '../../src/chess/types';
import { PIECE_VALUE } from '../../src/chess/types';
import { checkFindSafe, checkSave, isLandingSafe } from '../../src/practice/check';
import { MAX_TRIES, generate, ownGamePosition, ruleCheck } from '../../src/practice/generate';
import type { GenerateResult } from '../../src/practice/generate';
import { PRACTICE_TYPES, SAVE_FAMILY, TIERS } from '../../src/practice/types';
import type { PracticePosition, PracticeType, Tier } from '../../src/practice/types';

/** Every piece on the board, as [square, colour + type]. */
function pieces(fen: string): [Square, string][] {
  const out: [Square, string][] = [];
  for (const row of load(fen).board()) for (const p of row) if (p) out.push([p.square, p.color + p.type]);
  return out;
}

const distance = (a: Square, b: Square): number =>
  Math.max(Math.abs(fileIndex(a) - fileIndex(b)), Math.abs(rankIndex(a) - rankIndex(b)));

/** The recipe of DESIGN.md 8.4, read back from the FEN. */
function followsRecipe(p: PracticePosition): string | null {
  if (p.fen.split(' ')[1] !== 'w') return 'not white to move';
  const all = pieces(p.fen);
  const rank = (s: Square): number => rankIndex(s) + 1;
  const of = (code: string) => all.filter(([, c]) => c === code).map(([s]) => s);
  const [wk] = of('wk');
  const [bk] = of('bk');
  if (rank(wk) > 2 || rank(bk) < 7) return 'king rank';
  for (const [side, low, high] of [['w', 2, 4], ['b', 5, 7]] as const) {
    const pawns = of(`${side}p`);
    if (pawns.length < 3 || pawns.length > 5) return `${side} pawn count`;
    if (pawns.some((s) => rank(s) < low || rank(s) > high)) return `${side} pawn rank`;
    if (new Set(pawns.map((s) => s[0])).size !== pawns.length) return `${side} pawns share a file`;
  }
  for (const [side, low, high] of [['w', 1, 5], ['b', 4, 8]] as const) {
    const men = all.filter(([, c]) => c[0] === side && c[1] !== 'p' && c[1] !== 'k');
    if (men.length < 2 || men.length > 3) return `${side} piece count`;
    if (men.some(([s]) => rank(s) < low || rank(s) > high)) return `${side} piece rank`;
    const queens = men.filter(([, c]) => c[1] === 'q').length;
    if (queens > (p.tier >= 3 ? 1 : 0)) return `${side} queen`;
  }
  return null;
}

/**
 * The type and tier rules checked independently of generate.ts, straight from the exchange calculation.
 * Returns the broken rule, or null.
 */
function meetsTypeRules(p: PracticePosition): string | null {
  const white = threats(p.fen);
  const black = inDanger(p.fen, 'w');
  const victims = [...new Set(black.map((t) => t.victimSquare))];
  if (SAVE_FAMILY.includes(p.type)) {
    if (white.length > 0) return 'white can win something';
    if (victims.length !== 1) return 'not exactly one piece in danger';
    if (black[0].victimPiece === 'p' || black[0].gain < 3) return 'victim is a pawn or worth < 3';
    if (!sameSet(p.inDanger, victims)) return 'inDanger';
    const saving = load(p.fen)
      .moves({ verbose: true })
      .some((m) => checkSave(p, m.from + m.to + (m.promotion ?? '')));
    if (!saving) return 'no saving move';
    return tierBreak(p.fen, victims[0], 'w', p.tier, p.type);
  }
  if (p.type === 'take') {
    if (black.length > 0) return 'a white piece is in danger';
    if (white.length !== 1 || white[0].gain < 3) return 'not exactly one capture worth 3';
    return tierBreak(p.fen, white[0].victimSquare, 'b', p.tier, p.type);
  }
  // find-safe and safe-or-not
  if (!p.piece) return 'no piece';
  if (!victims.every((v) => v === p.piece)) return 'another piece hangs';
  const moves = load(p.fen).moves({ verbose: true, square: p.piece });
  const safe = moves.filter((m) => isLandingSafe(p.fen, m.from, m.to));
  if (moves.length < 3 || safe.length === 0 || safe.length === moves.length) return 'piece squares';
  if (p.type === 'safe-or-not') {
    const s = p.shownMove;
    if (!s || s.from !== p.piece || isLandingSafe(p.fen, s.from, s.to) !== p.answerSafe) return 'shown answer';
  }
  return null;
}

/** Attackers of `victim` (owned by `owner`) must fit the tier (DESIGN.md 8.4 tiers). */
function tierBreak(fen: string, victim: Square, owner: 'w' | 'b', tier: Tier, type: PracticeType): string | null {
  const attackerToMove = owner === 'w' ? load(flipTurn(fen)!) : load(fen);
  const caps = capturesOnto(attackerToMove, victim);
  const victimValue = PIECE_VALUE[attackerToMove.get(victim)!.type];
  const guarded = guards(fen, victim).length;
  const attackers = [...new Set(caps.map((m) => m.from))];
  const kinds = caps.map((m) => m.piece);
  const decoy = hasDecoy(fen, owner, victim);
  switch (tier) {
    case 1:
      if (!attackers.every((a) => distance(a, victim) === 1)) return 'tier 1 attacker not next to it';
      break;
    case 2:
      if (!kinds.every((k) => k === 'n')) return 'tier 2 attacker not a knight';
      break;
    case 3:
      if (!caps.every((m) => 'brq'.includes(m.piece) && distance(m.from, victim) >= 3)) return 'tier 3 attacker not a far line piece';
      break;
    case 4:
      if (guarded === 0) return 'tier 4 piece not guarded';
      if (!((guarded === 1 && attackers.length === 2) || kinds.some((k) => PIECE_VALUE[k] < victimValue))) return 'tier 4 shape';
      break;
    case 5:
      break;
  }
  const wantsDecoy = type === 'take' ? tier >= 2 : tier === 5;
  if (decoy !== wantsDecoy) return `decoy ${decoy} at tier ${tier}`;
  return null;
}

/** A knight, bishop, rook or queen of `owner` (not `except`) that is attacked but not in danger. */
function hasDecoy(fen: string, owner: 'w' | 'b', except: Square): boolean {
  const attackerToMove = owner === 'w' ? load(flipTurn(fen)!) : load(fen);
  const danger = new Set((owner === 'w' ? inDanger(fen, 'w') : threats(fen)).map((t) => t.victimSquare));
  return pieces(fen).some(
    ([s, c]) => c[0] === owner && 'nbrq'.includes(c[1]) && s !== except && !danger.has(s) && capturesOnto(attackerToMove, s).length > 0,
  );
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

describe('U17: generator, seeds 1 to 200, rule checks only', () => {
  const runs: { seed: number; type: PracticeType; tier: Tier; result: GenerateResult }[] = [];
  beforeAll(() => {
    for (let seed = 1; seed <= 200; seed++) {
      const type = PRACTICE_TYPES[seed % PRACTICE_TYPES.length];
      const tier = TIERS[seed % TIERS.length];
      runs.push({ seed, type, tier, result: generate({ type, tier, seed }) });
    }
  });

  it('nearly every seed finds a position within 600 tries', () => {
    const found = runs.filter((r) => r.result.position);
    expect(found.length).toBeGreaterThanOrEqual(190);
    expect(Math.max(...runs.map((r) => r.result.tries))).toBeLessThanOrEqual(MAX_TRIES);
  });

  it('every result passes all rule checks again from its FEN', () => {
    for (const { result } of runs) if (result.position) expect(ruleCheck(result.position), result.position.fen).toBe(true);
  });

  it('every result follows the recipe and its type and tier rules, checked independently', () => {
    for (const { result } of runs) {
      const p = result.position;
      if (!p) continue;
      expect(followsRecipe(p), p.fen).toBeNull();
      expect(meetsTypeRules(p), `${p.type} t${p.tier} ${p.fen}`).toBeNull();
    }
  });

  it('the same seed gives the same position', () => {
    for (const { seed, type, tier, result } of runs.filter((_, i) => i % 2 === 0)) {
      expect(generate({ type, tier, seed })).toEqual(result);
    }
  });
});

describe('every type at every tier', () => {
  const combos = PRACTICE_TYPES.flatMap((type) => TIERS.map((tier) => [type, tier] as const));
  it.each(combos)('%s generates at tier %i within 600 tries', (type, tier) => {
    let position: PracticePosition | null = null;
    for (let seed = 1; seed <= 10 && !position; seed++) position = generate({ type, tier, seed }).position;
    expect(position).not.toBeNull();
    expect(position!.type).toBe(type);
    expect(position!.tier).toBe(tier);
    expect(meetsTypeRules(position!)).toBeNull();
  });
});

describe('ruleCheck re-validates from the FEN', () => {
  const find = (type: PracticeType, tier: Tier): PracticePosition => {
    for (let seed = 1; ; seed++) {
      const p = generate({ type, tier, seed }).position;
      if (p) return p;
    }
  };

  it('rejects a save that names the wrong piece, the wrong tier, or a changed inDanger', () => {
    const save = find('save', 1);
    expect(ruleCheck(save)).toBe(true);
    expect(ruleCheck({ ...save, piece: save.inDanger[0] === 'a1' ? 'h1' : 'a1' })).toBe(false);
    expect(ruleCheck({ ...save, tier: 2 })).toBe(false);
    expect(ruleCheck({ ...save, inDanger: [] })).toBe(false);
  });

  it('rejects a flipped Safe-or-not answer and a Take with a piece in danger', () => {
    const son = find('safe-or-not', 2);
    expect(ruleCheck({ ...son, answerSafe: !son.answerSafe })).toBe(false);
    const take = find('take', 2);
    expect(ruleCheck({ ...take, inDanger: ['a1'] })).toBe(false);
  });

  it('rejects black to move, a broken FEN and an unknown tier for generated positions', () => {
    const spot = find('spot', 3);
    expect(ruleCheck({ ...spot, fen: spot.fen.replace(' w ', ' b ') })).toBe(false);
    expect(ruleCheck({ ...spot, fen: 'not a fen' })).toBe(false);
    expect(ruleCheck({ ...spot, tier: 9 as Tier })).toBe(false);
  });
});

describe('positions from his own games', () => {
  it('the moved piece was left in danger: Find the safe square, before the move', () => {
    const fenBefore = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'; // U1
    const p = ownGamePosition({ fenBefore, move: 'f3g5', victim: 'g5' });
    expect(p).toMatchObject({ type: 'find-safe', fen: fenBefore, piece: 'f3', fromOwnGame: true });
    expect(ruleCheck(p!)).toBe(true);
    expect(checkFindSafe(p!, 'f3g1')).toBe(true);
    expect(checkFindSafe(p!, 'f3g5')).toBe(false);
  });

  it('another piece was left in danger: Save, after the move with his turn given back', () => {
    const p = ownGamePosition({ fenBefore: '3r2k1/5ppp/8/8/8/3B4/5PPP/3Q2K1 w - - 0 1', move: 'd1h5', victim: 'd3' }); // U3
    expect(p).toMatchObject({ type: 'save', piece: 'd3', inDanger: ['d3'], fromOwnGame: true });
    expect(tryLoad(p!.fen)!.turn()).toBe('w');
    expect(ruleCheck(p!)).toBe(true);
  });

  it('keeps his colours when he played black', () => {
    const p = ownGamePosition({ fenBefore: '3q2k1/5ppp/3b4/8/8/8/5PPP/3R2K1 b - - 0 1', move: 'd8h4', victim: 'd6' });
    expect(p).toMatchObject({ type: 'save', piece: 'd6', fromOwnGame: true });
    expect(tryLoad(p!.fen)!.turn()).toBe('b');
    expect(ruleCheck(p!)).toBe(true);
    const away = load(p!.fen)
      .moves({ verbose: true, square: 'd6' })
      .find((m) => checkSave(p!, m.from + m.to));
    expect(away).toBeDefined();
  });

  it('a nudge about the king cannot become a piece puzzle', () => {
    expect(ownGamePosition({ fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2', move: 'g2g4', victim: 'e1' })).toBeNull();
  });

  it('a nudge whose move is not legal there is ignored', () => {
    expect(ownGamePosition({ fenBefore: '3r2k1/5ppp/8/8/8/3B4/5PPP/3Q2K1 w - - 0 1', move: 'd1d8', victim: 'd3' })).toBeNull();
    expect(playUci(load('3r2k1/5ppp/8/8/8/3B4/5PPP/3Q2K1 w - - 0 1'), 'd1d8')).toBeNull(); // the d3 bishop blocks
  });
});
