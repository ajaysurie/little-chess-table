import { describe, expect, it } from 'vitest';
import { acceptReply, checkReply, countWords, splitSentences } from '../../src/coach/llm/checks';
import type { LlmRequest } from '../../src/coach/llm/types';

// The E13 position: the g5 knight can be taken by the d8 queen for free.
const kid: LlmRequest = {
  question: 'Is my knight safe?',
  facts: {
    plan: { lineId: 'safe.free', ask: false },
    facts: [{ id: 'danger-g5', piece: 'knight', attacker: 'queen' }, { id: 'attack-d8-g5' }],
  },
  draft: 'Your knight is in danger. The queen can take it for free.',
  mode: 'kid',
  history: [],
  allowed: { squares: [], pieces: ['knight', 'queen'], moves: [] },
  factIds: ['danger-g5', 'attack-d8-g5'],
};

const grownup: LlmRequest = {
  ...kid,
  mode: 'grownup',
  draft: 'The knight on g5 is loose: Qxg5 wins it and nothing recaptures.',
  allowed: { squares: ['g5', 'd8'], pieces: ['knight', 'queen'], moves: ['Qxg5', 'h6', 'Nf3'] },
};

const reply = (say: string, show: string[] = []) => ({ say, show });

describe('reply checks (U20)', () => {
  it('rejects a reply that names a square not in the facts', () => {
    const result = checkReply(reply('The knight on g5 can be taken by the queen on e7.'), grownup);
    expect(result).toMatchObject({ ok: false, check: 'allowed' });
  });

  it('rejects a reply that names a piece not in the facts', () => {
    const result = checkReply(reply('Your knight is in danger. The bishop can take it.'), kid);
    expect(result).toMatchObject({ ok: false, check: 'allowed' });
  });

  it('rejects a 3-sentence reply in Kid Mode', () => {
    const result = checkReply(reply('Look here. Your knight is in danger. The queen can take it.'), kid);
    expect(result).toMatchObject({ ok: false, check: 'length' });
  });

  it('rejects a reply with "mistake" in Kid Mode', () => {
    const result = checkReply(reply('That was a mistake. The queen can take your knight.'), kid);
    expect(result).toMatchObject({ ok: false, check: 'words' });
  });

  it('accepts a valid reply and draws only listed facts', () => {
    const result = checkReply(reply('Uh-oh, your knight is in danger. The queen can take it.', ['danger-g5']), kid);
    expect(result).toEqual({
      ok: true,
      reply: { say: 'Uh-oh, your knight is in danger. The queen can take it.', show: ['danger-g5'] },
    });
  });
});

describe('check 1: schema', () => {
  it('parses JSON text as well as objects', () => {
    expect(acceptReply('{"say":"Your knight is safe now.","show":[]}', kid)).toEqual(reply('Your knight is safe now.'));
  });

  it.each([
    ['not JSON', 'Your knight is safe.'],
    ['missing show', { say: 'Your knight is safe.' }],
    ['extra key', { say: 'Your knight is safe.', show: [], mood: 'happy' }],
    ['say not a string', { say: 7, show: [] }],
    ['empty say', { say: '   ', show: [] }],
    ['show not strings', { say: 'Your knight is safe.', show: [3] }],
    ['an array', [{ say: 'Your knight is safe.', show: [] }]],
    ['null', null],
  ])('rejects %s', (_label, raw) => {
    expect(checkReply(raw, kid)).toMatchObject({ ok: false, check: 'schema' });
  });

  it('tidies whitespace and repeated ids', () => {
    expect(acceptReply(reply('  Your knight\n is   safe. ', ['danger-g5', 'danger-g5']), kid)).toEqual(
      reply('Your knight is safe.', ['danger-g5']),
    );
  });
});

describe('check 2: only names from the facts', () => {
  it('rejects a move that is not in the facts', () => {
    expect(checkReply(reply('Qxg5 wins the knight. Bxf7+ is even better.'), grownup)).toMatchObject({
      ok: false,
      check: 'allowed',
    });
  });

  it('accepts listed moves with check marks and move numbers', () => {
    expect(checkReply(reply('After 12...h6, 13.Nf3 keeps the knight. Qxg5+ was the threat.'), grownup).ok).toBe(true);
  });

  it('treats a bare square as a pawn move when that move is listed', () => {
    expect(checkReply(reply('The quiet h6 chases the knight away.'), grownup).ok).toBe(true);
  });

  it('allows the names the DRAFT itself uses', () => {
    const narrow = { ...grownup, allowed: { squares: [], pieces: [], moves: [] } };
    expect(checkReply(reply('Qxg5 wins the loose knight on g5.'), narrow).ok).toBe(true);
    expect(checkReply(reply('Qxg5 wins the loose knight on g4.'), narrow)).toMatchObject({ check: 'allowed' });
  });

  it('accepts piece symbols and plural piece names in the allowed list', () => {
    const symbols = { ...kid, draft: 'Look.', allowed: { squares: [], pieces: ['n', 'Q'], moves: [] } };
    expect(checkReply(reply('Both knights are safe. The queens are far away.'), symbols).ok).toBe(true);
  });

  it('does not read an opening name as a piece', () => {
    const opening = { ...grownup, draft: 'This is the Italian Game.', allowed: { squares: [], pieces: [], moves: [] } };
    expect(checkReply(reply("It began as a Queen's Gambit and became a Four Knights Game."), opening).ok).toBe(true);
    expect(checkReply(reply('The Queen can take on the long diagonal.'), opening)).toMatchObject({ check: 'allowed' });
  });
});

describe('check 3: every id in show exists', () => {
  it('rejects an id that is not among the fact ids', () => {
    expect(checkReply(reply('Your knight is in danger.', ['danger-h5']), kid)).toMatchObject({
      ok: false,
      check: 'show',
    });
  });
});

describe('check 4: length limits', () => {
  it('allows 28 words in Kid Mode and rejects 29', () => {
    const say28 =
      'Your brave little knight is standing in real danger on this side right now. ' +
      'The big queen can jump right over and take your knight for free today.';
    expect(countWords(say28)).toBe(28);
    expect(checkReply(reply(say28), kid).ok).toBe(true);
    const say29 = say28.replace('for free today', 'for free right today');
    expect(countWords(say29)).toBe(29);
    expect(checkReply(reply(say29), kid)).toMatchObject({ ok: false, check: 'length' });
  });

  it('rejects a Kid sentence over 16 words', () => {
    const say = 'Your knight is standing in real danger right now because the big enemy queen can take it for free.';
    expect(checkReply(reply(say), kid)).toMatchObject({ ok: false, check: 'length' });
  });

  it('rejects an unverified phantom tactic word not present in the draft', () => {
    expect(checkReply(reply('Play a fork with your knight right now.'), { ...kid, conceptTerm: 'develop' })).toMatchObject({
      ok: false,
      check: 'words',
    });
  });

  it('allows 4 sentences in Grown-Up Mode but not 5', () => {
    const four = 'The knight on g5 is loose. Qxg5 wins it. Nothing recaptures. Move it with Nf3.';
    expect(checkReply(reply(four), grownup).ok).toBe(true);
    expect(checkReply(reply(`${four} Or play h6.`), grownup)).toMatchObject({ ok: false, check: 'length' });
  });
});

describe('check 5: Kid Mode words', () => {
  it.each([
    ['a never-list word', 'Oops, the queen can take your knight.'],
    ['an inflected never-list word', 'Do not lose your knight to the queen.'],
    ['"should have"', 'You should have kept your knight safe.'],
    ['a score', 'The queen is ahead by +3 now.'],
    ['a decimal score', 'You are 1.5 ahead.'],
    ['a named square even when listed', 'Your knight on g5 is in danger.'],
    ['notation', 'The queen can play Qxg5.'],
    ['the player name', 'Look, {name}. Your knight is in danger.'],
  ])('rejects %s', (_label, say) => {
    const listed = { ...kid, allowed: { squares: ['g5'], pieces: ['knight', 'queen'], moves: ['Qxg5'] } };
    expect(checkReply(reply(say), listed)).toMatchObject({ ok: false, check: 'words' });
  });

  it('allows the same notation and scores in Grown-Up Mode', () => {
    expect(checkReply(reply('Qxg5 wins the knight on g5: about +3.0 for Black.'), grownup).ok).toBe(true);
  });

  it.each([
    'Your knight is in danger. The queen can take it for free.',
    'The queen can take your knight. Your knight is worth more.',
    'More pieces attack your knight than protect it.',
    'Nothing can take your knight. It is safe.',
    'You can take the queen, but Curious Fox takes back. A fair trade.',
    'I think Sleepy Cub was not looking. Did Sleepy Cub leave something open?',
    'The knight now looks at your queen.',
    'Take the piece that attacks it.',
  ])('passes the Appendix B wording "%s"', (say) => {
    expect(checkReply(reply(say), kid).ok).toBe(true);
  });
});

describe('sentence splitting', () => {
  it('splits on sentence ends only', () => {
    expect(splitSentences('Your knight is in danger! Can you see it? Look here.')).toEqual([
      'Your knight is in danger!',
      'Can you see it?',
      'Look here.',
    ]);
  });

  it('keeps scores, move numbers and abbreviations inside one sentence', () => {
    expect(splitSentences('Best is Nf3 (+0.3). Line: 1. e4 e5 2. Nf3 Nc6, e.g. the Italian.')).toEqual([
      'Best is Nf3 (+0.3).',
      'Line: 1. e4 e5 2. Nf3 Nc6, e.g. the Italian.',
    ]);
  });

  it('keeps a closing quote with its sentence and drops empty text', () => {
    expect(splitSentences('He said "check." Then he moved.')).toEqual(['He said "check."', 'Then he moved.']);
    expect(splitSentences('   ')).toEqual([]);
  });
});
