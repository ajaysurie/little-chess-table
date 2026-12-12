import { describe, expect, it } from 'vitest';
import {
  arrowShape,
  isKnightJump,
  isLightSquare,
  outlineSegments,
  squareAt,
  squareCentre,
  squareOrigin,
} from '../../src/board/geometry';

const S = 100;

function numbers(path: string): number[] {
  return (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
}

describe('board geometry', () => {
  it('puts the player colour at the bottom and flips for black', () => {
    expect(squareOrigin('a1', S, 'w')).toEqual({ x: 0, y: 700 });
    expect(squareOrigin('h8', S, 'w')).toEqual({ x: 700, y: 0 });
    expect(squareOrigin('a1', S, 'b')).toEqual({ x: 700, y: 0 });
    expect(squareOrigin('h8', S, 'b')).toEqual({ x: 0, y: 700 });
    expect(squareCentre('e4', S, 'w')).toEqual({ x: 450, y: 450 });
  });

  it('finds the square under a point and nothing outside the field', () => {
    expect(squareAt({ x: 450, y: 450 }, S, 'w')).toBe('e4');
    expect(squareAt({ x: 0, y: 799 }, S, 'w')).toBe('a1');
    expect(squareAt({ x: 0, y: 799 }, S, 'b')).toBe('h8');
    expect(squareAt({ x: -1, y: 10 }, S, 'w')).toBeNull();
    expect(squareAt({ x: 10, y: 800 }, S, 'w')).toBeNull();
  });

  it('knows the square colours: a1 is dark, h1 is light', () => {
    expect(isLightSquare('a1')).toBe(false);
    expect(isLightSquare('h1')).toBe(true);
    expect(isLightSquare('e4')).toBe(true);
  });

  it('knows a knight jump', () => {
    expect(isKnightJump('g1', 'f3')).toBe(true);
    expect(isKnightJump('d8', 'g5')).toBe(false);
    expect(isKnightJump('b1', 'd2')).toBe(true);
  });

  it('a straight arrow starts 0.30 S from the first centre and its tip stops 0.12 S before the second', () => {
    const a = arrowShape('e1', 'g1', S, 'w');
    expect(a.knight).toBe(false);
    const [sx, sy] = numbers(a.shaft);
    // the path starts half the 0.15 S shaft width further in; its round end reaches back to 0.30 S
    expect(sx - 7.5).toBeCloseTo(450 + 30, 5);
    expect(sy).toBeCloseTo(750, 5);
    expect(a.tip.x).toBeCloseTo(650 - 12, 5);
    expect(a.tip.y).toBeCloseTo(750, 5);
    // head 0.38 S long, 0.40 S wide
    expect(a.tip.x - a.base.x).toBeCloseTo(38, 5);
    const head = numbers(a.head);
    expect(Math.abs(head[3] - head[5])).toBeCloseTo(40, 1);
  });

  it("a knight's arrow is an L, long leg first", () => {
    const a = arrowShape('g1', 'f3', S, 'w');
    expect(a.knight).toBe(true);
    // first leg goes up the g-file (vertical, 2 squares), then left one square to f3
    const pts = numbers(a.shaft);
    expect(pts[0]).toBeCloseTo(650, 5);
    expect(pts[1]).toBeCloseTo(750 - 30 - 7.5, 5);
    expect(a.shaft).toContain('Q');
    expect(a.tip.y).toBeCloseTo(550, 5);
    expect(a.tip.x).toBeCloseTo(550 + 12, 5);
    const b = arrowShape('b1', 'd2', S, 'w');
    // long leg horizontal first
    expect(numbers(b.shaft)[1]).toBeCloseTo(750, 5);
    expect(b.tip.x).toBeCloseTo(350, 5);
  });

  it('outlines a block of squares along its border only', () => {
    // a 2 x 2 box has 8 outer edges
    expect(outlineSegments(['a1', 'b1', 'a2', 'b2'], S, 'w')).toHaveLength(8);
    expect(outlineSegments(['e4'], S, 'w')).toHaveLength(4);
  });
});
