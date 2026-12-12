import { describe, expect, it } from 'vitest';
import { intentForTile, parseAlternatives, parseIntent, questionFor, tileLabel } from '../../src/coach/intents';

describe('U18: intent parser', () => {
  it('reads the six spec phrases', () => {
    expect(parseIntent('is my night safe', 'kid')).toMatchObject({ intent: 'SAFE', piece: 'n' });
    expect(parseIntent('can they take my horsey', 'kid')).toMatchObject({ intent: 'SAFE', piece: 'n' });
    expect(parseIntent('what should i do', 'kid').intent).toBe('HINT');
    expect(parseIntent('why did he do that', 'kid').intent).toBe('WHY');
    expect(parseIntent('what can i capture', 'kid').intent).toBe('TAKE');
    expect(parseIntent('take it back', 'kid').intent).toBe('UNDO');
  });

  it('lowercases and strips punctuation first', () => {
    expect(parseIntent('Is my NIGHT safe?!', 'kid')).toMatchObject({ intent: 'SAFE', piece: 'n', text: 'is my knight safe' });
    expect(parseIntent("I don't know!", 'kid').intent).toBe('HINT');
    expect(parseIntent("Who's better?", 'kid').intent).toBe('WINNING');
  });

  it('applies every word fix', () => {
    expect(parseIntent('is my nite safe', 'kid').piece).toBe('n');
    expect(parseIntent('is my horse safe', 'kid').piece).toBe('n');
    expect(parseIntent('is my pony in danger', 'kid').piece).toBe('n');
    for (const word of ['tower', 'rock', 'brook', 'rookie']) expect(parseIntent(`is my ${word} safe`, 'kid').piece).toBe('r');
    expect(parseIntent('can they take my castle', 'kid')).toMatchObject({ intent: 'SAFE', piece: 'r' });
    expect(parseIntent('is the castle safe', 'kid').piece).toBe('r');
    for (const word of ['pond', 'pon', 'paw', 'porn']) expect(parseIntent(`is my ${word} safe`, 'kid').piece).toBe('p');
    expect(parseIntent('is my kween safe', 'kid').piece).toBe('q');
    for (const phrase of ['on passant', 'in passing', 'on pass on']) {
      expect(parseIntent(`what does ${phrase} mean`, 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'enPassant' });
    }
    expect(parseIntent('what is check mate', 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'checkmate' });
  });

  it('keeps castle as a move when it is not a thing', () => {
    expect(parseIntent('what is castling', 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'castling' });
    expect(parseIntent('what does castle mean', 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'castling' });
  });

  it('tests the patterns in the spec order', () => {
    expect(parseIntent('shh', 'kid').intent).toBe('STOP');
    expect(parseIntent('be quiet', 'kid').intent).toBe('STOP');
    expect(parseIntent('undo', 'kid').intent).toBe('UNDO');
    expect(parseIntent('go back', 'kid').intent).toBe('UNDO');
    expect(parseIntent('start over', 'kid').intent).toBe('NEW_GAME');
    expect(parseIntent('play again', 'kid').intent).toBe('NEW_GAME');
    expect(parseIntent('say that again', 'kid').intent).toBe('REPEAT');
    expect(parseIntent('can you protect my queen', 'kid')).toMatchObject({ intent: 'SAFE', piece: 'q' });
    expect(parseIntent('is anything under attack', 'kid').intent).toBe('SAFE');
    expect(parseIntent('can i take the bishop', 'kid').intent).toBe('TAKE');
    expect(parseIntent('is anything free', 'kid').intent).toBe('TAKE');
    expect(parseIntent('what is the knight doing', 'kid').intent).toBe('WHY');
    expect(parseIntent('i am stuck', 'kid').intent).toBe('HINT');
    expect(parseIntent('help', 'kid').intent).toBe('HINT');
    expect(parseIntent('what now', 'kid').intent).toBe('HINT');
    expect(parseIntent('am i winning', 'kid').intent).toBe('WINNING');
    expect(parseIntent('who is ahead', 'kid').intent).toBe('WINNING');
  });

  it('reads the EXPLAIN topic', () => {
    expect(parseIntent('how does the horsey move', 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'n' });
    expect(parseIntent('how do bishops move', 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'b' });
    expect(parseIntent("what's a fork?", 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'fork' });
    expect(parseIntent('what is a pin', 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'pin' });
    expect(parseIntent('what is promotion', 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'promotion' });
    expect(parseIntent('what is stalemate', 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'stalemate' });
    expect(parseIntent('what does check mean', 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'check' });
    expect(parseIntent('what is checkmate', 'kid')).toMatchObject({ intent: 'EXPLAIN', topic: 'checkmate' });
  });

  it('reads a square for SAFE', () => {
    expect(parseIntent('is the knight on f3 safe', 'kid')).toMatchObject({ intent: 'SAFE', piece: 'n', square: 'f3' });
    expect(parseIntent('is my bishop on c four safe', 'kid')).toMatchObject({ intent: 'SAFE', piece: 'b', square: 'c4' });
    expect(parseIntent('is my piece safe', 'kid')).toEqual({ intent: 'SAFE', text: 'is my piece safe' });
  });

  it('prefers the piece after "my" when two are named', () => {
    expect(parseIntent('can the bishop take my knight', 'kid').piece).toBe('n');
  });

  it('knows BEST and THREAT only in Grown-Up Mode', () => {
    expect(parseIntent('what is the best move', 'grownup').intent).toBe('BEST');
    expect(parseIntent('top move?', 'grownup').intent).toBe('BEST');
    expect(parseIntent('what is the best move for my knight', 'grownup').intent).toBe('BEST');
    expect(parseIntent('what is the threat', 'grownup').intent).toBe('THREAT');
    expect(parseIntent('what are they threatening', 'grownup').intent).toBe('THREAT');
    expect(parseIntent('explain the position', 'grownup').intent).toBe('POSITION');
    expect(parseIntent('what is the best move', 'kid')).toEqual({ intent: 'OTHER', text: 'what is the best move' });
    expect(parseIntent('what is the threat', 'kid').intent).toBe('OTHER');
  });

  it('gives OTHER with the text for anything else', () => {
    expect(parseIntent('do owls like pizza', 'kid')).toEqual({ intent: 'OTHER', text: 'do owls like pizza' });
  });
});

describe('parseAlternatives', () => {
  it('takes the first alternative that matches an intent', () => {
    expect(parseAlternatives(['is my night say', 'is my knight safe', 'why'], 'kid')).toMatchObject({ intent: 'SAFE', piece: 'n' });
  });

  it('falls back to OTHER with the first alternative', () => {
    expect(parseAlternatives(['banana', 'bandana'], 'kid')).toEqual({ intent: 'OTHER', text: 'banana' });
    expect(parseAlternatives([], 'kid')).toEqual({ intent: 'OTHER', text: '' });
  });
});

describe('tiles and the question shown while the answer is prepared', () => {
  it('maps the tiles to intents', () => {
    expect(intentForTile('safe', 'kid').intent).toBe('SAFE');
    expect(intentForTile('hint', 'kid').intent).toBe('HINT');
    expect(intentForTile('why', 'kid').intent).toBe('WHY');
    expect(intentForTile('take', 'kid').intent).toBe('TAKE');
    expect(intentForTile('best', 'grownup').intent).toBe('BEST');
    expect(intentForTile('threat', 'grownup').intent).toBe('THREAT');
    expect(intentForTile('position', 'grownup').intent).toBe('POSITION');
    expect(intentForTile('best', 'kid').intent).toBe('HINT');
  });

  it('labels the tiles as section 7.2 does', () => {
    expect(tileLabel('safe', 'kid')).toBe('Is my piece safe?');
    expect(tileLabel('safe', 'kid', { piece: 'n' })).toBe('Is my knight safe?');
    expect(tileLabel('hint', 'kid')).toBe('Give me a hint');
    expect(tileLabel('why', 'kid', { oppName: 'Sleepy Cub' })).toBe('Why did Sleepy Cub go there?');
    expect(tileLabel('why', 'kid', { oppName: 'Wise Owl', level: 5 })).toBe('Why did you go there?');
    expect(tileLabel('take', 'kid')).toBe('What can I take?');
    expect(tileLabel('best', 'grownup')).toBe('Best move?');
    expect(tileLabel('threat', 'grownup')).toBe('What is the threat?');
    expect(tileLabel('why', 'grownup')).toBe('Why that move?');
    expect(tileLabel('position', 'grownup')).toBe('Explain the position');
  });

  it('shows the matched question, never the raw transcript', () => {
    expect(questionFor(parseIntent('is my nite safe', 'kid'), 'kid')).toBe('Is my knight safe?');
    expect(questionFor(parseIntent('how does the pony move', 'kid'), 'kid')).toBe('How does the knight move?');
    expect(questionFor(parseIntent('what does on passant mean', 'kid'), 'kid')).toBe('What is en passant?');
    expect(questionFor(parseIntent('stop', 'kid'), 'kid')).toBeNull();
    expect(questionFor(parseIntent('do owls like pizza', 'kid'), 'kid')).toBeNull();
  });
});
