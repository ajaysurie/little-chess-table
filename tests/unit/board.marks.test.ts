import { describe, expect, it } from 'vitest';
import { limitMarks, markKey } from '../../src/board/Marks';
import type { Mark } from '../../src/coach/types';
import type { Square } from '../../src/chess/types';

const squares: Square[] = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8', 'a8', 'h1'];

describe('mark limits (DESIGN.md 3.6)', () => {
  it('keeps at most 3 danger rings, 2 arrows, 4 guard lines and 8 dots, in the order given', () => {
    const marks: Mark[] = [
      ...squares.map((square): Mark => ({ type: 'danger', square })),
      { type: 'arrow-idea', from: 'e1', to: 'g1' },
      { type: 'arrow-attack', from: 'd8', to: 'g5' },
      { type: 'arrow-idea', from: 'g1', to: 'f3' },
      ...squares.map((square, i): Mark => ({ type: 'guard', from: square, to: squares[(i + 1) % squares.length] })),
      ...squares.map((square): Mark => ({ type: 'safe', square })),
      { type: 'unsafe', square: 'e4' },
      { type: 'target', square: 'e4' },
      { type: 'check', square: 'e8' },
    ];
    const kept = limitMarks(marks);
    const count = (t: Mark['type']) => kept.filter((m) => m.type === t).length;
    expect(count('danger')).toBe(3);
    expect(kept.filter((m) => m.type === 'danger').map((m) => m.square)).toEqual(['a1', 'b2', 'c3']);
    expect(count('arrow-idea') + count('arrow-attack')).toBe(2);
    expect(kept.find((m) => m.type === 'arrow-idea' && m.from === 'g1')).toBeUndefined();
    expect(count('guard')).toBe(4);
    // safe dots and unsafe rings share the limit of 8
    expect(count('safe') + count('unsafe')).toBe(8);
    expect(count('target')).toBe(1);
    expect(count('check')).toBe(1);
  });

  it('gives each distinct mark its own key, so a mark that stays keeps its element', () => {
    const a: Mark = { type: 'arrow-attack', from: 'd8', to: 'g5' };
    const b: Mark = { type: 'arrow-idea', from: 'd8', to: 'g5' };
    const c: Mark = { type: 'danger', square: 'g5' };
    expect(new Set([a, b, c].map(markKey)).size).toBe(3);
    expect(markKey({ ...a })).toBe(markKey(a));
  });
});
