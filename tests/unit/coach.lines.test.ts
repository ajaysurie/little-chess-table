import { beforeEach, describe, expect, it } from 'vitest';
import {
  countWord,
  formatScore,
  hasLine,
  opponentLineId,
  renderLine,
  resetLineState,
  scoreWords,
  secretPhrase,
  tacticPhrase,
} from '../../src/coach/lines';

beforeEach(() => resetLineState());

describe('renderLine (Appendix B)', () => {
  it('fills slots, including {name} from the app', () => {
    expect(renderLine('game.greet', 'kid', { name: 'Alex' })).toBe('Hello, Alex. Which pieces do you want?');
    expect(renderLine('game.greet', 'kid', { name: '' })).toBe('Hello. Which pieces do you want?');
    expect(renderLine('safe.free', 'kid', { piece: 'knight', attacker: 'queen' })).toBe(
      'Your knight is in danger. The queen can take it for free.',
    );
  });

  it('alternates two wordings so the same sentence is not heard twice running', () => {
    const said = [1, 2, 3, 4].map(() => renderLine('safe.clear', 'kid', { piece: 'rook' }));
    expect(said).toEqual([
      'Nothing can take your rook. It is safe.',
      'Your rook is safe. Nothing can take it.',
      'Nothing can take your rook. It is safe.',
      'Your rook is safe. Nothing can take it.',
    ]);
    resetLineState();
    expect(renderLine('safe.clear', 'kid', { piece: 'rook' })).toBe('Nothing can take your rook. It is safe.');
  });

  it('keeps the alternation per line', () => {
    expect(renderLine('safe.all.none', 'kid')).toBe('All your pieces are safe right now.');
    renderLine('safe.clear', 'kid', { piece: 'pawn' });
    expect(renderLine('safe.all.none', 'kid')).toBe('I checked. Every piece is safe.');
  });

  it('uses the Kid line for a blank Grown-Up cell, and the Grown-Up line when there is one', () => {
    expect(renderLine('moment.took', 'grownup')).toBe('You took a free piece. Well spotted.');
    expect(renderLine('take.none', 'grownup')).toBe('No capture wins material here.');
  });

  it('never leaves a {slot} behind: a missing or empty slot throws', () => {
    expect(() => renderLine('safe.free', 'kid', { piece: 'knight' })).toThrow(/attacker/);
    expect(() => renderLine('ladder.up', 'kid', { opp: '' })).toThrow(/opp/);
    expect(() => renderLine('no.such.line', 'kid')).toThrow(/Unknown/);
  });

  it('capitalises a word slot that starts a sentence, and leaves notation alone', () => {
    expect(renderLine('safe.all.many', 'kid', { count: countWord(2) })).toBe('Two of your pieces are in danger. Can you see them?');
    expect(renderLine('take.show', 'grownup', { san: 'exd5', victim: 'knight', piece: 'pawn' })).toBe('exd5 wins the knight.');
  });

  it('has the six demo lines of 8.3', () => {
    expect(renderLine('demo.castling', 'kid')).toBe('The king goes two steps. The rook jumps over him.');
    expect(renderLine('demo.enPassant', 'kid')).toBe('The pawn ran past. You can catch it, but only right now.');
    expect(renderLine('demo.promotion', 'kid')).toBe('A pawn that reaches the end becomes a new piece.');
    expect(renderLine('demo.fork', 'kid')).toBe('One piece attacks two things. They cannot both get away.');
    expect(renderLine('demo.pin', 'kid', { behind: 'king' })).toBe('This piece cannot move. It is shielding the king.');
    expect(renderLine('demo.discoveredCheck', 'kid')).toBe('This piece moved away. The one behind it gives check.');
  });

  it('has the endgame lines of 8.6 in Grown-Up Mode only', () => {
    expect(renderLine('endgame.box', 'grownup')).toBe('Shrink the box, bring your king up, then mate on the edge.');
    // the first use of a term in a session carries its gloss (DESIGN.md 7.7)
    expect(renderLine('endgame.passed', 'grownup', { file: 'e' })).toBe(
      'Passed pawn (no enemy pawn can block or take it) on the e-file. Push it with support.',
    );
    expect(renderLine('endgame.passed.theirs', 'grownup', { file: 'c' })).toBe(
      'Passed pawn on the c-file. Blockade it (put a piece right in front of it).',
    );
    expect(renderLine('endgame.race.inside', 'grownup')).toBe('The king is inside the square, so he catches the pawn.');
    expect(renderLine('endgame.race.outside', 'grownup')).toBe('The king is outside the square, so the pawn queens.');
    expect(renderLine('endgame.opposition', 'grownup', { side: 'black' })).toBe(
      'Black has the opposition (the kings face each other with one square between).',
    );
    expect(renderLine('endgame.king', 'grownup')).toBe('In the endgame the king fights. Bring it to the centre.');
    expect(renderLine('endgame.rook-behind', 'grownup')).toBe('Rooks belong behind passed pawns.');
    expect(renderLine('endgame.insufficient', 'grownup')).toBe('Neither side can mate. Draw.');
    expect(hasLine('endgame.box', 'kid')).toBe(false);
    expect(() => renderLine('endgame.box', 'kid')).toThrow(/no kid wording/);
  });

  it('says "I" about the opponent\'s moves only at level 5, when the owl plays', () => {
    expect(opponentLineId('why.castled', 3)).toBe('why.castled');
    expect(opponentLineId('why.castled', 5)).toBe('why.castled.me');
    expect(renderLine('why.castled.me', 'kid', { opp: 'Wise Owl' })).toBe('I castled. My king is hiding behind the pawns.');
    expect(renderLine('why.guards-piece.me', 'kid', { guard: 'pawn' })).toBe('I am protecting the pawn.');
    expect(renderLine('take.ask.me', 'kid')).toBe('I left a piece open. Can you find it?');
    // Grown-Up wording names no opponent, so it stays the same
    expect(renderLine('why.castled.me', 'grownup')).toBe('Castling: the king is safer and the rook joins the game.');
    // lines that do not name the opponent have no first-person twin
    expect(opponentLineId('why.attacks-piece', 5)).toBe('why.attacks-piece');
  });

  it('words the secrets the way section 8.3 does', () => {
    expect(renderLine('secret.found', 'kid', { secret: secretPhrase('fork') })).toBe('You found a fork.');
    expect(renderLine('secret.seen', 'kid', { secret: secretPhrase('enPassant') })).toBe(
      'That was en passant. Want to see how it works?',
    );
    expect(renderLine('secret.found', 'kid', { secret: secretPhrase('discoveredCheck') })).toBe('You found a discovered check.');
  });
});

describe('wording helpers', () => {
  it('glosses a Grown-Up term the first time in a session only, and never in Kid Mode', () => {
    const slots = { piece: 'knight', sq: 'g5', reply: 'Qxg5' };
    expect(renderLine('safe.free', 'grownup', slots)).toBe('The knight on g5 is loose (undefended): Qxg5 wins it and nothing recaptures.');
    expect(renderLine('safe.free', 'grownup', slots)).toBe('The knight on g5 is loose: Qxg5 wins it and nothing recaptures.');
    expect(renderLine('safe.all.one', 'grownup', slots)).toBe('One loose piece: the knight on g5.');
    resetLineState();
    expect(renderLine('safe.all.one', 'grownup', slots)).toBe('One loose piece (undefended): the knight on g5.');
    expect(renderLine('ladder.up', 'kid', { opp: 'Curious Fox' })).toBe('Curious Fox would like to play you.');
  });

  it('glosses a tactic the first time in a session only', () => {
    expect(tacticPhrase('skewer')).toBe('a skewer (a line attack through one piece onto another)');
    expect(tacticPhrase('skewer')).toBe('a skewer');
    resetLineState();
    expect(tacticPhrase('skewer')).toMatch(/\(/);
  });

  it('formats scores in pawns to one decimal, and mates in moves', () => {
    expect(formatScore(37)).toBe('+0.4');
    expect(formatScore(-120)).toBe('-1.2');
    expect(formatScore(4)).toBe('0.0');
    expect(formatScore(9970)).toBe('mate in 3');
    expect(formatScore(-9990)).toBe('mated in 1');
  });

  it('puts scores into words: under 0.5 equal, to 1.5 slightly, to 4 clearly, then winning', () => {
    expect(scoreWords(40)).toEqual({ side: 'even', words: 'about equal' });
    expect(scoreWords(-40)).toEqual({ side: 'even', words: 'about equal' });
    expect(scoreWords(150)).toEqual({ side: 'ahead', words: 'slightly better' });
    expect(scoreWords(-151)).toEqual({ side: 'behind', words: 'clearly worse' });
    expect(scoreWords(400)).toEqual({ side: 'ahead', words: 'clearly better' });
    expect(scoreWords(401)).toEqual({ side: 'ahead', words: 'winning' });
    expect(scoreWords(-9980)).toEqual({ side: 'behind', words: 'losing' });
  });

  it('spells counts as words', () => {
    expect([1, 2, 3].map(countWord)).toEqual(['one', 'two', 'three']);
  });
});
