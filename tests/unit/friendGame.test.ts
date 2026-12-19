import { describe, expect, it } from 'vitest';
import { fromSaved, newRecord, playOn, takeBackCount, toSaved } from '../../src/game/history';
import type { GameRecord, Opponent } from '../../src/game/history';
import { lastMoveWords, resultWords } from '../../src/game/tableTalk';
import { START_FEN } from '../../src/chess/rules';

function game(opponent: Opponent, ...moves: string[]): GameRecord {
  return moves.reduce((rec, uci) => playOn(rec, uci)!.record, newRecord(START_FEN, 'w', 1, opponent));
}

describe('a game between two people', () => {
  it('takes back one move, whoever made it', () => {
    expect(takeBackCount(game('friend'))).toBe(0);
    expect(takeBackCount(game('friend', 'e2e4'))).toBe(1);
    expect(takeBackCount(game('friend', 'e2e4', 'e7e5'))).toBe(1);
    expect(takeBackCount(game('computer', 'e2e4', 'e7e5'))).toBe(2);
  });

  it('is still a friend game after it is saved and restored', () => {
    const rec = game('friend', 'e2e4', 'e7e5');
    expect(fromSaved(toSaved(rec))).toEqual(rec);
  });

  it('reads games saved before friend games existed as games against the computer', () => {
    const { opponent: _, ...old } = toSaved(game('computer', 'e2e4'));
    expect(fromSaved(old)?.opponent).toBe('computer');
  });
});

describe('the words on the table', () => {
  it('names the last move by side and piece', () => {
    expect(lastMoveWords(game('friend')).title).toBe('White goes first');
    expect(lastMoveWords(game('friend', 'e2e4', 'g8f6'))).toEqual({ title: "Black's knight moved", detail: 'g8 to f6', piece: 'bn' });
    expect(lastMoveWords(game('friend', 'e2e4', 'd7d5', 'e4d5')).title).toBe("White's pawn took a pawn");
    expect(lastMoveWords(game('friend', 'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1')).title).toBe('White castled');
  });

  it('says check, then who won', () => {
    expect(lastMoveWords(game('friend', 'e2e4', 'f7f6', 'd1h5')).detail).toBe('Check! Black must save the king.');
    const mate = game('friend', 'f2f3', 'e7e5', 'g2g4', 'd8h4');
    expect(resultWords(mate, { kind: 'checkmate', winner: 'opponent' }).title).toBe('Black wins');
  });
});
