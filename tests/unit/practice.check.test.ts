import { describe, expect, it } from 'vitest';
import { inDanger } from '../../src/chess/exchange';
import {
  attackerLine,
  checkAnswer,
  checkFindSafe,
  checkSafeOrNot,
  checkSave,
  checkSpot,
  checkTake,
  dangerSquares,
  helpAnswer,
  helpMove,
  practiceLines,
  refutation,
} from '../../src/practice/check';
import type { PracticePosition, PracticeType } from '../../src/practice/types';

function position(fen: string, type: PracticeType, extra: Partial<PracticePosition> = {}): PracticePosition {
  return { id: 'test', fen, type, tier: 1, inDanger: dangerSquares(fen), ...extra };
}

// The d4 knight is hit by the e5 pawn and the b6 bishop. Nf3 is safe; on e6 the f7 pawn takes it.
const KNIGHT_HIT = '6k1/5ppp/1b6/4p3/3N4/8/5PPP/6K1 w - - 0 1';
// The h4 bishop hangs to the g5 pawn. The d4 knight is attacked by the b5 knight but guarded twice.
const DECOY = '6k1/1p3p2/2p4p/1n4p1/3N3B/2P1P3/1P3PPP/6K1 w - - 0 1';
// The f3 knight hangs to the g4 pawn. Most knight moves let Re8-e1 mate; Nd2 and Ng1 do not.
const BACK_RANK = '4r1k1/5ppp/8/8/6p1/5N2/6PP/7K w - - 0 1';
// cxb4 wins a free knight; Nxe5 only trades (the c7 bishop guards e5).
const TAKE = '6k1/2b2ppp/8/4n3/1n6/2P2N2/5PPP/6K1 w - - 0 1';
// Knight c3: d5 is attacked by the f6 knight but guarded by the e4 pawn (safe); b5 hangs to the a6 pawn.
const SQUARES = '4k3/8/p4n2/8/4P3/2N5/PP3PPP/4K3 w - - 0 1';

describe('Spot: the tapped piece is one the other side can win', () => {
  it('accepts the piece in danger and refuses a guarded-but-attacked piece (the decoy)', () => {
    expect(dangerSquares(DECOY)).toEqual(['h4']);
    const spot = position(DECOY, 'spot');
    expect(checkSpot(spot, 'h4')).toBe(true);
    expect(checkSpot(spot, 'd4')).toBe(false);
    expect(checkSpot(spot, 'e3')).toBe(false);
    expect(checkSpot(spot, 'b5')).toBe(false);
  });
});

describe('Save: afterwards the other side can win nothing and has no mate in 1', () => {
  it('a right save and a wrong save', () => {
    const save = position(KNIGHT_HIT, 'save', { piece: 'd4' });
    expect(checkSave(save, 'd4f3')).toBe(true);
    expect(checkSave(save, 'd4e6')).toBe(false); // the f7 pawn takes it
    expect(checkSave(save, 'h2h3')).toBe(false); // the knight is still hanging
  });

  it('many moves can be right: any move that passes the rule counts', () => {
    const save = position(KNIGHT_HIT, 'save', { piece: 'd4' });
    expect(['d4f3', 'd4e2', 'd4c2', 'd4b3'].filter((m) => checkSave(save, m)).length).toBeGreaterThan(1);
  });

  it('a move that leaves a mate in 1 is not a save, even when the piece itself is safe', () => {
    const save = position(BACK_RANK, 'save', { piece: 'f3' });
    expect(checkSave(save, 'f3d2')).toBe(true); // Re1+ is met by Nf1
    expect(checkSave(save, 'f3g1')).toBe(true);
    expect(checkSave(save, 'f3d4')).toBe(false); // Re1 mate
    expect(checkSave(save, 'f3h4')).toBe(false);
    expect(refutation(save, 'f3d4')).toEqual({ from: 'e8', to: 'e1', mate: true });
  });

  it('trading the piece off is not a save: the recapture still wins material back', () => {
    const save = position(DECOY, 'save', { piece: 'h4' });
    expect(checkSave(save, 'h4g3')).toBe(true);
    expect(checkSave(save, 'h4g5')).toBe(false);
  });

  it('Spot and save uses the same rule', () => {
    const spotSave = position(KNIGHT_HIT, 'spot-save');
    expect(checkAnswer(spotSave, { kind: 'move', uci: 'd4f3' })).toBe(true);
    expect(checkAnswer(spotSave, { kind: 'move', uci: 'd4e6' })).toBe(false);
  });

  it('an illegal or malformed move is never right', () => {
    const save = position(KNIGHT_HIT, 'save', { piece: 'd4' });
    expect(checkSave(save, 'd4d8')).toBe(false);
    expect(checkSave(save, 'nonsense')).toBe(false);
  });
});

describe('Take: a capture with gain 3 or more', () => {
  const take = position(TAKE, 'take');
  it('the free piece is right; the guarded decoy and a quiet move are not', () => {
    expect(inDanger(TAKE, 'w')).toEqual([]);
    expect(checkTake(take, 'c3b4')).toBe(true);
    expect(checkTake(take, 'f3e5')).toBe(false);
    expect(checkTake(take, 'h2h3')).toBe(false);
  });
  it('the help shows the capture', () => {
    expect(helpMove(take)).toEqual({ from: 'c3', to: 'b4', uci: 'c3b4' });
    expect(attackerLine(take)).toEqual({ from: 'c3', to: 'b4' });
  });
});

describe('Safe or not: matches the exchange calculation after the shown move', () => {
  it('a square that is attacked but guarded is safe', () => {
    const p = position(SQUARES, 'safe-or-not', { piece: 'c3', shownMove: { from: 'c3', to: 'd5' }, answerSafe: true });
    expect(checkSafeOrNot(p, true)).toBe(true);
    expect(checkSafeOrNot(p, false)).toBe(false);
    expect(helpAnswer(p)).toEqual({ kind: 'safe', safe: true });
  });
  it('a square a pawn can take on is not safe', () => {
    const p = position(SQUARES, 'safe-or-not', { piece: 'c3', shownMove: { from: 'c3', to: 'b5' }, answerSafe: false });
    expect(checkAnswer(p, { kind: 'safe', safe: false })).toBe(true);
    expect(checkAnswer(p, { kind: 'safe', safe: true })).toBe(false);
    expect(attackerLine(p)).toEqual({ from: 'a6', to: 'b5' });
  });
  it('the check never trusts the stored answer', () => {
    const lying = position(SQUARES, 'safe-or-not', { piece: 'c3', shownMove: { from: 'c3', to: 'b5' }, answerSafe: true });
    expect(checkSafeOrNot(lying, true)).toBe(false);
  });
});

describe('Find the safe square: the named piece lands where it is not in danger', () => {
  const p = position(SQUARES, 'find-safe', { piece: 'c3' });
  it('safe squares are right, unsafe ones and other pieces are not', () => {
    expect(checkFindSafe(p, 'c3d5')).toBe(true);
    expect(checkFindSafe(p, 'c3a4')).toBe(true);
    expect(checkFindSafe(p, 'c3b5')).toBe(false);
    expect(checkFindSafe(p, 'e4e5')).toBe(false); // a different piece
  });
  it('the help shows a safe landing and the attacker of the square he tried', () => {
    const help = helpMove(p);
    expect(help).not.toBeNull();
    expect(checkFindSafe(p, help!.uci)).toBe(true);
    expect(attackerLine(p, 'c3b5')).toEqual({ from: 'a6', to: 'b5' });
  });
});

describe('help ladder', () => {
  it('after 2 tries: the attacker of the piece in danger', () => {
    expect(attackerLine(position(DECOY, 'save', { piece: 'h4' }))).toEqual({ from: 'g5', to: 'h4' });
    expect(attackerLine(position(DECOY, 'spot'))).toEqual({ from: 'g5', to: 'h4' });
  });

  it('after 4 tries: a move that passes the check, for every move type', () => {
    const cases: PracticePosition[] = [
      position(KNIGHT_HIT, 'save', { piece: 'd4' }),
      position(BACK_RANK, 'spot-save'),
      position(DECOY, 'save', { piece: 'h4' }),
      position(TAKE, 'take'),
      position(SQUARES, 'find-safe', { piece: 'c3' }),
    ];
    for (const p of cases) {
      const answer = helpAnswer(p);
      expect(answer?.kind).toBe('move');
      expect(checkAnswer(p, answer!)).toBe(true);
    }
  });

  it('Spot is helped with the piece to tap', () => {
    const spot = position(DECOY, 'spot');
    expect(helpAnswer(spot)).toEqual({ kind: 'tap', square: 'h4' });
    expect(helpMove(spot)).toBeNull();
  });

  it('a wrong try is answered by the capture that punishes it', () => {
    const save = position(DECOY, 'save', { piece: 'h4' });
    expect(refutation(save, 'h2h3')).toEqual({ from: 'g5', to: 'h4', victim: 'h4', mate: false });
    expect(refutation(position(SQUARES, 'find-safe', { piece: 'c3' }), 'c3b5')).toMatchObject({ from: 'a6', to: 'b5', victim: 'b5' });
  });
});

describe('answers of the wrong kind', () => {
  it('a tap only answers Spot, Safe / Not safe only answers Safe or not', () => {
    expect(checkAnswer(position(DECOY, 'save', { piece: 'h4' }), { kind: 'tap', square: 'h4' })).toBe(false);
    expect(checkAnswer(position(DECOY, 'spot'), { kind: 'safe', safe: false })).toBe(false);
    expect(checkAnswer(position(DECOY, 'spot'), { kind: 'move', uci: 'h4g3' })).toBe(false);
  });
});

describe('practice lines (Appendix B)', () => {
  it('names the piece only for the lines that have a {piece} slot', () => {
    expect(practiceLines(position(DECOY, 'save', { piece: 'h4' }))).toEqual([{ lineId: 'practice.save', slots: { piece: 'bishop' } }]);
    expect(practiceLines(position(DECOY, 'spot'))).toEqual([{ lineId: 'practice.spot', slots: {} }]);
    expect(practiceLines(position(SQUARES, 'find-safe', { piece: 'c3' }))).toEqual([
      { lineId: 'practice.find-safe', slots: { piece: 'knight' } },
    ]);
  });
  it('a position from his own game starts with practice.own', () => {
    const own = position(KNIGHT_HIT, 'save', { piece: 'd4', fromOwnGame: true });
    expect(practiceLines(own).map((l) => l.lineId)).toEqual(['practice.own', 'practice.save']);
  });
});
