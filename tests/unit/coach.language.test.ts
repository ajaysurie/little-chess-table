import { describe, expect, it } from 'vitest';
import type { SecretKind } from '../../src/chess/types';
import { checkLine, splitSentences } from '../../src/coach/language';
import { fillTemplate, lineIds, lineTemplates, secretPhrase } from '../../src/coach/lines';

const PIECES = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
const OPPONENTS = ['White', 'Black'];
const SECRETS: SecretKind[] = ['castling', 'enPassant', 'promotion', 'fork', 'pin', 'discoveredCheck'];
const PIECE_SLOTS = ['piece', 'attacker', 'guard', 'victim', 'behind', 'captured', 'promotion'];

function kidSlots(piece: string, opp: string, secret: string): Record<string, string> {
  const slots: Record<string, string> = { opp, side: opp, name: 'Alex', count: 'three', secret, chip: 'Fork', line: 'Attack two pieces.' };
  for (const s of PIECE_SLOTS) slots[s] = piece;
  return slots;
}

const GROWNUP_SLOTS: Record<string, string> = {
  ...kidSlots('bishop', 'Steady Badger', 'a discovered check'),
  san: 'Nxe4',
  reply: 'Qxg5',
  line: '4.Nxe4 d5 5.Ng3',
  score: '+3.7 (clearly better)',
  sq: 'e4',
  file: 'e',
  side: 'White',
  tactic: 'a skewer (a line attack through one piece onto another)',
  opening: 'Italian Game: Giuoco Piano',
  words: 'slightly better',
  points: '2 points',
  summary: 'This is the Italian Game. You are slightly better (+0.6). Best is O-O.',
};

describe('U16: every Kid line passes language.ts with the longest names', () => {
  const ids = lineIds('kid');

  it('covers Appendix B, the 8.3 demo lines and the level-5 lines', () => {
    for (const id of ['game.greet', 'safe.free', 'why.gift', 'hint.best.3.other', 'nudge.moved', 'ladder.down']) {
      expect(ids).toContain(id);
    }
    for (const id of ['demo.castling', 'demo.enPassant', 'demo.promotion', 'demo.fork', 'demo.pin', 'demo.discoveredCheck']) {
      expect(ids).toContain(id);
    }
    expect(ids).toContain('why.guards-piece.me');
    expect(ids.length).toBeGreaterThan(110);
  });

  it('every wording, every piece name, every opponent: <= 2 sentences, <= 24 words, <= 12 a sentence, no never-list word, no square, no score', () => {
    const failures: string[] = [];
    let checked = 0;
    for (const id of ids) {
      for (const template of lineTemplates(id, 'kid')) {
        for (const piece of PIECES) {
          for (const opp of OPPONENTS) {
            for (const secret of SECRETS) {
              const text = fillTemplate(template, kidSlots(piece, opp, secretPhrase(secret)));
              const result = checkLine(text, 'kid');
              checked++;
              if (!result.ok) failures.push(`${id}: "${text}" -> ${result.problems.join('; ')}`);
            }
          }
        }
      }
    }
    expect(failures).toEqual([]);
    expect(checked).toBeGreaterThan(4_000);
  });

  it('every Grown-Up line stays within 4 sentences with notation filled in', () => {
    const failures: string[] = [];
    for (const id of lineIds('grownup')) {
      for (const template of lineTemplates(id, 'grownup')) {
        const text = fillTemplate(template, GROWNUP_SLOTS);
        const result = checkLine(text, 'grownup');
        if (!result.ok) failures.push(`${id}: "${text}" -> ${result.problems.join('; ')}`);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe('checkLine (DESIGN.md 7.7)', () => {
  it('accepts a plain Kid line', () => {
    expect(checkLine('Your knight is in danger. The queen can take it for free.', 'kid')).toEqual({ ok: true, problems: [] });
  });

  it('rejects a third sentence, too many words, and a long sentence', () => {
    expect(checkLine('One. Two. Three.', 'kid').problems).toEqual(['sentences: 3 (at most 2)']);
    const long = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen.';
    expect(checkLine(long, 'kid').problems).toEqual(['sentence 1 words: 17 (at most 16)']);
    const many = 'a b c d e f g h i j k l m n o. p q r s t u v w x y z aa bb cc.';
    expect(checkLine(many, 'kid').problems).toContain('words: 29 (at most 28)');
  });

  it('rejects never-list words in their usual forms', () => {
    const cases: [string, string][] = [
      ['That was a mistake.', 'mistake'],
      ['Two blunders there.', 'blunder'],
      ['You lost the knight.', 'lost'],
      ['You are losing.', 'losing'],
      ['It is hanging.', 'hanging'],
      ['Be careful now.', 'careful'],
      ['You should have looked.', 'should have'],
      ['You forgot your king.', 'you forgot'],
      ['Oops, the queen.', 'oops'],
      ['The engine says so.', 'engine'],
      ['You are ahead in material.', 'material'],
      ['That move is bad.', 'bad'],
    ];
    for (const [text, word] of cases) expect(checkLine(text, 'kid').problems).toContain(`never-list word: ${word}`);
  });

  it('does not flag words that only contain a never-list word', () => {
    expect(checkLine('Steady Badger took your bishop.', 'kid').ok).toBe(true);
    expect(checkLine('Nobody wins this time.', 'kid').ok).toBe(true);
  });

  it('rejects square names and scores in Kid Mode only', () => {
    expect(checkLine('Move your knight to f3.', 'kid').problems).toEqual(['square name: f3']);
    expect(checkLine('You are ahead by +1.5.', 'kid').problems).toEqual(['score: +1.5']);
    expect(checkLine('You have 3 more pieces.', 'kid').problems).toEqual(['score: 3']);
    expect(checkLine('Nf3 is best (+0.4). Line: 4.Nf3 d6 5.d4.', 'grownup').ok).toBe(true);
  });

  it('allows four Grown-Up sentences and not five', () => {
    expect(checkLine('A. B. C. D.', 'grownup').ok).toBe(true);
    expect(checkLine('A. B. C. D. E.', 'grownup').problems).toEqual(['sentences: 5 (at most 4)']);
  });

  it('rejects an empty line', () => {
    expect(checkLine('   ', 'kid').ok).toBe(false);
  });
});

describe('splitSentences', () => {
  it('keeps decimals and compact move numbers inside a sentence', () => {
    expect(splitSentences('Best is O-O (+0.4). Line: 4.O-O Nf6 5.d3.')).toEqual(['Best is O-O (+0.4).', 'Line: 4.O-O Nf6 5.d3.']);
    expect(splitSentences('12...Bg4 let White win a piece with 13.Bxf7+. Better was 12...h6.')).toHaveLength(2);
  });

  it('splits on question and exclamation marks', () => {
    expect(splitSentences('Hmm, look closely. Is your king safe? Yes!')).toEqual(['Hmm, look closely.', 'Is your king safe?', 'Yes!']);
  });
});
