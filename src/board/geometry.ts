// Board geometry: squares to pixels and back, drop targets, and the shapes of coach marks
// (DESIGN.md 3.6, 4.2). All positions are field pixels: (0, 0) is the top-left of the 8 x 8 area.
import type { Color, Square } from '../chess/types';
import type { Point } from './types';

const FILES = 'abcdefgh';

export function fileOf(sq: Square): number {
  return sq.charCodeAt(0) - 97;
}

/** 0 for rank 1 ... 7 for rank 8 */
export function rankOf(sq: Square): number {
  return sq.charCodeAt(1) - 49;
}

export function squareName(file: number, rank: number): Square | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return `${FILES[file]}${rank + 1}` as Square;
}

export const ALL_SQUARES: readonly Square[] = (() => {
  const out: Square[] = [];
  for (let rank = 7; rank >= 0; rank--) for (let file = 0; file < 8; file++) out.push(squareName(file, rank)!);
  return out;
})();

export function isLightSquare(sq: Square): boolean {
  return (fileOf(sq) + rankOf(sq)) % 2 === 1;
}

/** screen column and row (0..7, row 0 at the top) of a square for the given player colour at the bottom */
export function cellOf(sq: Square, orientation: Color): { col: number; row: number } {
  const f = fileOf(sq);
  const r = rankOf(sq);
  return orientation === 'w' ? { col: f, row: 7 - r } : { col: 7 - f, row: r };
}

/** top-left corner of a square */
export function squareOrigin(sq: Square, S: number, orientation: Color): Point {
  const { col, row } = cellOf(sq, orientation);
  return { x: col * S, y: row * S };
}

export function squareCentre(sq: Square, S: number, orientation: Color): Point {
  const o = squareOrigin(sq, S, orientation);
  return { x: o.x + S / 2, y: o.y + S / 2 };
}

/** the square under a field point, or null outside the field */
export function squareAt(p: Point, S: number, orientation: Color): Square | null {
  if (p.x < 0 || p.y < 0 || p.x >= 8 * S || p.y >= 8 * S) return null;
  const col = Math.floor(p.x / S);
  const row = Math.floor(p.y / S);
  return orientation === 'w' ? squareName(col, 7 - row) : squareName(7 - col, row);
}

/**
 * Where a dragged piece lands (DESIGN.md 4.2): the square under the finger when it is legal, else the
 * nearest legal square whose centre is within `reach` x S of the finger. A finger still over the
 * piece's own square never targets a neighbour: that release means "put it back".
 */
export function dropTarget(
  p: Point,
  legal: readonly Square[],
  S: number,
  orientation: Color,
  from: Square | null = null,
  reach = 0.62,
): Square | null {
  const under = squareAt(p, S, orientation);
  if (under && from && under === from) return null;
  if (under && legal.includes(under)) return under;
  let best: Square | null = null;
  let bestD = reach * S;
  for (const sq of legal) {
    const c = squareCentre(sq, S, orientation);
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d <= bestD) {
      bestD = d;
      best = sq;
    }
  }
  return best;
}

export function isKnightJump(from: Square, to: Square): boolean {
  const df = Math.abs(fileOf(from) - fileOf(to));
  const dr = Math.abs(rankOf(from) - rankOf(to));
  return (df === 1 && dr === 2) || (df === 2 && dr === 1);
}

/** squared distance between two squares, in squares */
export function squareDistance2(a: Square, b: Square): number {
  const df = fileOf(a) - fileOf(b);
  const dr = rankOf(a) - rankOf(b);
  return df * df + dr * dr;
}

export interface ArrowShape {
  /** shaft centreline as a path, stroke it with the shaft width */
  shaft: string;
  /** closed head triangle */
  head: string;
  /** head tip, base centre and direction, for transforms */
  tip: Point;
  base: Point;
  /** true when drawn as a knight's L */
  knight: boolean;
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();

/**
 * Coach arrow geometry (DESIGN.md 3.6): shaft 0.15 S, head 0.40 S wide and 0.38 S long, starting 0.30 S
 * from the first centre (the rounded end of the shaft) and ending 0.12 S before the second. A knight jump is an L: the long leg
 * first, with a 0.12 S corner radius.
 */
export function arrowShape(from: Square, to: Square, S: number, orientation: Color): ArrowShape {
  const a = squareCentre(from, S, orientation);
  const b = squareCentre(to, S, orientation);
  const headLen = 0.38 * S;
  const headHalf = 0.2 * S;
  // the shaft has round ends: its path starts half a shaft width later so the drawn end is at 0.30 S
  const startGap = 0.3 * S + 0.075 * S;
  const endGap = 0.12 * S;
  // the shaft runs a little into the head so the two join without a seam
  const overlap = 0.04 * S;

  if (isKnightJump(from, to)) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const horizontalFirst = Math.abs(dx) > Math.abs(dy);
    const corner: Point = horizontalFirst ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
    const u1 = unit(a, corner);
    const u2 = unit(corner, b);
    const r = 0.12 * S;
    const start = add(a, u1, startGap);
    const tip = add(b, u2, -endGap);
    const base = add(tip, u2, -headLen);
    const shaftEnd = add(base, u2, overlap);
    const c1 = add(corner, u1, -r);
    const c2 = add(corner, u2, r);
    const shaft = `M${fmt(start.x)},${fmt(start.y)} L${fmt(c1.x)},${fmt(c1.y)} Q${fmt(corner.x)},${fmt(corner.y)} ${fmt(c2.x)},${fmt(c2.y)} L${fmt(shaftEnd.x)},${fmt(shaftEnd.y)}`;
    return { shaft, head: headPath(tip, base, u2, headHalf), tip, base, knight: true };
  }

  const u = unit(a, b);
  const start = add(a, u, startGap);
  const tip = add(b, u, -endGap);
  const base = add(tip, u, -headLen);
  const shaftEnd = add(base, u, overlap);
  const shaft = `M${fmt(start.x)},${fmt(start.y)} L${fmt(shaftEnd.x)},${fmt(shaftEnd.y)}`;
  return { shaft, head: headPath(tip, base, u, headHalf), tip, base, knight: false };
}

function headPath(tip: Point, base: Point, u: Point, half: number): string {
  const n = { x: -u.y, y: u.x };
  const l = { x: base.x + n.x * half, y: base.y + n.y * half };
  const r = { x: base.x - n.x * half, y: base.y - n.y * half };
  return `M${fmt(tip.x)},${fmt(tip.y)} L${fmt(l.x)},${fmt(l.y)} L${fmt(r.x)},${fmt(r.y)} Z`;
}

function unit(a: Point, b: Point): Point {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
}

function add(p: Point, u: Point, k: number): Point {
  return { x: p.x + u.x * k, y: p.y + u.y * k };
}

/**
 * The outline of a set of squares (the endgame "box"): every square edge that does not border
 * another square of the set, as separate segments [x1, y1, x2, y2].
 */
export function outlineSegments(squares: readonly Square[], S: number, orientation: Color): [number, number, number, number][] {
  const cells = new Set(squares.map((sq) => {
    const c = cellOf(sq, orientation);
    return c.row * 8 + c.col;
  }));
  const has = (col: number, row: number) => col >= 0 && col < 8 && row >= 0 && row < 8 && cells.has(row * 8 + col);
  const out: [number, number, number, number][] = [];
  for (const key of cells) {
    const col = key % 8;
    const row = Math.floor(key / 8);
    const x = col * S;
    const y = row * S;
    if (!has(col, row - 1)) out.push([x, y, x + S, y]);
    if (!has(col, row + 1)) out.push([x, y + S, x + S, y + S]);
    if (!has(col - 1, row)) out.push([x, y, x, y + S]);
    if (!has(col + 1, row)) out.push([x + S, y, x + S, y + S]);
  }
  return out;
}
