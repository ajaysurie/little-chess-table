import { describe, expect, it } from 'vitest';
import { computeLayout } from '../../src/layout/computeLayout';
import type { Layout, Rect } from '../../src/layout/computeLayout';

function inside(inner: Rect, outer: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function viewport(l: Layout): Rect {
  return { x: 0, y: 0, width: l.viewport.width, height: l.viewport.height };
}

describe('U21: layout math (DESIGN.md 2.2)', () => {
  const landscape: [number, number, number, number, number][] = [
    // vw, vh, S, B, rail width
    [1180, 820, 91, 772, 268],
    [1180, 746, 82, 700, 340],
    [1080, 810, 78, 668, 272],
    [1366, 1024, 114, 956, 270],
    [1440, 900, 102, 860, 340],
  ];
  for (const [vw, vh, S, B, railW] of landscape) {
    it(`${vw} x ${vh} landscape: S ${S}, B ${B}, rail ${railW}`, () => {
      const l = computeLayout(vw, vh);
      expect(l.mode).toBe('landscape');
      expect(l.S).toBe(S);
      expect(l.B).toBe(B);
      expect(l.rail.width).toBe(railW);
      expect(l.board.width).toBe(B);
      expect(l.board.height).toBe(B);
      expect(l.field.width).toBe(8 * S);
      expect(l.rail.height).toBe(B);
      expect(l.rail.y).toBe(l.board.y);
    });
  }

  const portrait: [number, number, number, number, number][] = [
    // vw, vh, S, B, card height
    [820, 1180, 93, 784, 268],
    [820, 1106, 90, 760, 218],
  ];
  for (const [vw, vh, S, B, cardH] of portrait) {
    it(`${vw} x ${vh} portrait: S ${S}, B ${B}, card ${cardH} tall`, () => {
      const l = computeLayout(vw, vh);
      expect(l.mode).toBe('portrait');
      expect(l.S).toBe(S);
      expect(l.B).toBe(B);
      expect(l.regions.card.height).toBe(cardH);
      expect(l.regions.card.width).toBe(B);
      expect(l.board.y).toBe(92);
      expect(l.regions.card.y).toBe(92 + B + 16);
    });
  }
});

describe('layout placement', () => {
  it('landscape uses the spec positions: board at x 96, rail 24 right of it, centred vertically', () => {
    const l = computeLayout(1180, 820);
    expect(l.board.x).toBe(96);
    expect(l.board.y).toBe(24);
    expect(l.rail.x).toBe(96 + 772 + 24);
    expect(l.frame).toBe(22);
    expect(l.field).toEqual({ x: 118, y: 46, width: 728, height: 728 });
  });

  it('1440 x 900 shifts the whole group right by half the spare width', () => {
    const l = computeLayout(1440, 900);
    // railX 980 + 340 + 20 = 1340, spare 100, shift 50
    expect(l.board.x).toBe(146);
    expect(l.rail.x).toBe(1030);
    const leftGap = l.regions.capturedOpponent.x;
    const rightGap = 1440 - (l.rail.x + l.rail.width);
    expect(leftGap).toBe(rightGap);
  });

  it('rail rows stack from the bottom: shelf 62 + labels 20, gap 20, Ask 76, gap 16, card 196, opponent row 56', () => {
    const l = computeLayout(1180, 820);
    const r = l.regions;
    const bottom = l.board.y + l.B;
    expect(r.shelfLabels).not.toBeNull();
    expect(r.shelfLabels!.y + r.shelfLabels!.height).toBe(bottom);
    expect(r.shelfLabels!.height).toBe(20);
    expect(r.shelf.height).toBe(62);
    expect(r.shelf.y + 62).toBe(r.shelfLabels!.y);
    expect(r.ask.height).toBe(76);
    expect(r.ask.y + 76 + 20).toBe(r.shelf.y);
    expect(r.card.height).toBe(196);
    expect(r.card.y + 196 + 16).toBe(r.ask.y);
    expect(r.opponentRow).toEqual({ x: l.rail.x, y: l.board.y, width: 268, height: 56 });
    expect(r.quietZone.y).toBe(l.board.y + 56);
    expect(r.quietZone.y + r.quietZone.height).toBe(r.card.y);
    expect(l.cardGrowth.bottom).toBe(r.card.y + r.card.height);
    // the card may grow upward through the quiet zone, never above the opponent row
    expect(l.cardGrowth.minTop).toBe(r.opponentRow.y + 56);
  });

  it('the owl area shrinks to 140 when the rail is short', () => {
    const l = computeLayout(1180, 470);
    expect(l.regions.card.height).toBe(140);
    expect(l.regions.quietZone.height).toBeGreaterThanOrEqual(0);
  });

  it('captured column: 64 wide, left of the board with a 12 gap, opponent half on top', () => {
    const l = computeLayout(1180, 820);
    const { capturedOpponent: top, capturedPlayer: bottom } = l.regions;
    expect(top).toEqual({ x: 20, y: 24, width: 64, height: 386 });
    expect(bottom).toEqual({ x: 20, y: 24 + 386, width: 64, height: 386 });
    expect(top.x + top.width + 12).toBe(l.board.x);
  });

  it('whisper bar: 7 wide, 13 left of the frame, as tall as the squares', () => {
    const l = computeLayout(1180, 820);
    expect(l.regions.whisperBar).toEqual({ x: 96 - 13, y: l.field.y, width: 7, height: 8 * 91 });
  });

  it('knob: 34 disc 16 from the right and 14 from the top, 48 hit area', () => {
    const l = computeLayout(1180, 820);
    expect(l.regions.knob).toEqual({ x: 1180 - 16 - 34, y: 14, width: 34, height: 34 });
    expect(l.regions.knobHit).toEqual({ x: 1180 - 16 - 34 - 7, y: 7, width: 48, height: 48 });
  });

  it('portrait: the shelf moves into the top strip as four 62px buttons right of the opponent row', () => {
    const l = computeLayout(820, 1180);
    const r = l.regions;
    expect(r.shelfLabels).toBeNull();
    expect(r.shelfButtons).toHaveLength(4);
    for (const b of r.shelfButtons) {
      expect(b.width).toBe(62);
      expect(b.height).toBe(62);
      expect(b.y + b.height).toBeLessThanOrEqual(l.board.y);
    }
    expect(r.opponentRow.x + r.opponentRow.width).toBeLessThan(r.shelf.x);
    expect(r.shelf.x + r.shelf.width).toBeLessThan(r.knobHit.x);
    expect(r.cardOwl.width).toBe(220);
    expect(r.ask.height).toBe(68);
    expect(r.capturedOpponent.height).toBe(24);
    expect(r.capturedPlayer.height).toBe(24);
    expect(inside(r.capturedPlayer, r.card)).toBe(true);
    expect(inside(r.ask, r.card)).toBe(true);
    expect(r.capturedOpponent.y + 24).toBeLessThanOrEqual(l.board.y);
    expect(overlaps(r.capturedOpponent, r.opponentRow)).toBe(false);
  });

  it.each([[360, 740], [375, 667], [390, 664], [390, 844]])('phone %i x %i keeps two distinct rows above the board', (width, height) => {
    const l = computeLayout(width, height, { top: 0, right: 0, bottom: 34, left: 0 });
    const r = l.regions;
    expect(l.compact).toBe(true);
    expect(l.frame).toBe(10);
    expect(r.shelfLabels).toBeNull();
    expect(r.opponentRow.width).toBeGreaterThanOrEqual(200);
    expect(r.card.width).toBe(width - 32);
    expect(r.card.height).toBeGreaterThanOrEqual(220);
    expect(r.card.y + r.card.height).toBeLessThanOrEqual(height - 34);
    const controls = [r.opponentRow, r.modeButton!, ...r.shelfButtons, r.knobHit];
    for (const control of controls) {
      expect(Math.min(control.width, control.height)).toBeGreaterThanOrEqual(44);
      expect(inside(control, l.rail)).toBe(true);
      for (const other of [...controls, r.capturedOpponent, l.board]) {
        if (control !== other) expect(overlaps(control, other)).toBe(false);
      }
    }
    expect(inside(l.board, viewport(l))).toBe(true);
    expect(overlaps(l.board, r.card)).toBe(false);
  });

  it('safe-area insets widen the outer margins without changing the iPad numbers', () => {
    // installed app with a translucent status bar and the home indicator
    const l = computeLayout(1180, 820, { top: 24, right: 0, bottom: 20, left: 0 });
    expect(l.S).toBe(91);
    expect(l.board.y).toBeGreaterThanOrEqual(24);
    expect(l.regions.knob.y).toBe(24 + 14);
    const p = computeLayout(820, 1180, { top: 24, right: 0, bottom: 20, left: 0 });
    expect(p.S).toBe(93);
    expect(p.board.y).toBe(24 + 92);
  });

  const all: [number, number][] = [
    [1180, 820],
    [1180, 746],
    [1080, 810],
    [1366, 1024],
    [1440, 900],
    [820, 1180],
    [820, 1106],
  ];
  for (const [vw, vh] of all) {
    it(`${vw} x ${vh}: everything fits, nothing overlaps the board, nothing in the gesture strips`, () => {
      const l = computeLayout(vw, vh);
      const vp = viewport(l);
      const r = l.regions;
      const childRegions: Rect[] = [r.opponentRow, r.card, r.ask, r.shelf, ...r.shelfButtons];
      if (r.shelfLabels) childRegions.push(r.shelfLabels);
      expect(inside(l.board, vp)).toBe(true);
      for (const region of [...childRegions, r.capturedOpponent, r.capturedPlayer, r.knob]) {
        expect(inside(region, vp)).toBe(true);
        expect(overlaps(region, l.board)).toBe(false);
      }
      // squares are 78 or larger on every iPad
      expect(l.S).toBeGreaterThanOrEqual(78);
      // nothing a child needs within 24 of the bottom or 16 of a side
      for (const region of [l.board, r.ask, r.shelf, ...r.shelfButtons]) {
        expect(region.y + region.height).toBeLessThanOrEqual(vh - 20);
        expect(region.x).toBeGreaterThanOrEqual(16);
        expect(region.x + region.width).toBeLessThanOrEqual(vw - 16);
      }
      // every shelf button is at least 60 x 60
      for (const b of r.shelfButtons) expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(60);
    });
  }
});
