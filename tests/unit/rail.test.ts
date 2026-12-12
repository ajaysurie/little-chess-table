// The rules behind the rail (src/rail/railLogic.ts): shelf spacing for a child's fingers, how Ollie's
// card grows, the question tiles' words, the captured piles, the move list, opening names, the
// whisper bar's score and the Ask button's tap or hold.
import { describe, expect, it } from 'vitest';
import { computeLayout } from '../../src/layout/computeLayout';
import {
  KID_GAP,
  KID_MIN,
  OPPONENTS,
  TAP_HOLD,
  cardSize,
  capturedDifference,
  capturedPile,
  movePairs,
  pipOffsets,
  portraitBodyPlan,
  scoreText,
  sentencesOf,
  shareFromWdl,
  shelfSlots,
  splitOpening,
  tapHold,
  tileGrid,
  tilesFor,
} from '../../src/rail/railLogic';
import type { TapHoldEvent, TapHoldOutput, TapHoldPhase } from '../../src/rail/railLogic';

/** gaps between neighbouring slots, left to right */
function gaps(slots: { x: number; width: number }[]): number[] {
  return slots.slice(1).map((s, i) => s.x - (slots[i].x + slots[i].width));
}

/** the shelf as the rail places it in landscape */
function landscapeShelf(vw: number, vh: number) {
  const L = computeLayout(vw, vh);
  return { L, shelf: shelfSlots(L.regions.shelf, L.board.x + L.board.width + 12, vw - 16) };
}

describe('shelf spacing (DESIGN.md 2.3)', () => {
  it('keeps four 62px buttons inside a wide rail, at least 12 apart', () => {
    const { L, shelf } = landscapeShelf(1440, 900);
    expect(L.rail.width).toBe(340);
    expect(shelf.size).toBe(62);
    for (const g of gaps(shelf.slots)) expect(g).toBeGreaterThanOrEqual(KID_GAP);
    expect(shelf.slots[0].x).toBe(L.rail.x);
    expect(shelf.slots[3].x + 62).toBeCloseTo(L.rail.x + L.rail.width, 0);
  });

  it.each([
    [1180, 820],
    [1080, 810],
    [1366, 1024],
  ])('on the narrow %ix%i rail steps down toward 60px, 12 apart, clear of the board and the screen edge', (vw, vh) => {
    const { L, shelf } = landscapeShelf(vw, vh);
    expect(L.rail.width).toBeLessThan(4 * 62 + 3 * 12);
    expect(shelf.size).toBeGreaterThanOrEqual(KID_MIN);
    expect(shelf.size).toBeLessThan(62);
    for (const g of gaps(shelf.slots)) expect(g).toBeGreaterThanOrEqual(KID_GAP - 0.5);
    expect(shelf.slots[0].x).toBeGreaterThanOrEqual(L.board.x + L.board.width + 12);
    expect(shelf.slots[3].x + shelf.size).toBeLessThanOrEqual(vw - 16);
    // the row stays centred on the rail
    const mid = (shelf.slots[0].x + shelf.slots[3].x + shelf.size) / 2;
    expect(Math.abs(mid - (L.rail.x + L.rail.width / 2))).toBeLessThanOrEqual(1);
  });

  it('keeps every button the same height, centred on the shelf row', () => {
    const { L, shelf } = landscapeShelf(1180, 820);
    for (const s of shelf.slots) {
      expect(s.width).toBe(s.height);
      expect(s.y + s.height / 2).toBeCloseTo(L.regions.shelf.y + L.regions.shelf.height / 2, 0);
    }
  });
});

describe("Ollie's card (DESIGN.md 2.2, 3.7)", () => {
  it('is only the owl at rest', () => {
    expect(cardSize({ restOwl: 196, owlShrunk: 140, body: 0, maxHeight: 300, hardMax: 500 })).toEqual({ owl: 196, height: 196 });
  });

  it('grows by the line under the owl', () => {
    expect(cardSize({ restOwl: 196, owlShrunk: 140, body: 111, maxHeight: 400, hardMax: 500 })).toEqual({ owl: 196, height: 307 });
  });

  it('shrinks the owl area to 140 when the line needs more room than the quiet zone leaves', () => {
    expect(cardSize({ restOwl: 196, owlShrunk: 140, body: 111, maxHeight: 300, hardMax: 500 })).toEqual({ owl: 140, height: 251 });
  });

  it('never grows past maxHeight into the quiet zone', () => {
    expect(cardSize({ restOwl: 196, owlShrunk: 140, body: 400, maxHeight: 300, hardMax: 420 })).toEqual({ owl: 140, height: 300 });
  });

  it('keeps a short rail clamped to its resting owl when maxHeight is tight', () => {
    expect(cardSize({ restOwl: 140, owlShrunk: 140, body: 60, maxHeight: 120, hardMax: 300 })).toEqual({ owl: 140, height: 140 });
  });
});

describe('question tiles (DESIGN.md 7.2)', () => {
  const ctx = { opponentShortName: 'Black', opponentHasMoved: true };

  it('asks the three Kid questions, naming White or Black', () => {
    const tiles = tilesFor('kid', ctx);
    expect(tiles.map((t) => t.id)).toEqual(['hint', 'why', 'safe']);
    expect(tiles.map((t) => t.label)).toEqual(['What do I do now?', "Explain Black's move", 'Is my piece safe?']);
    expect(tiles.every((t) => !t.disabled)).toBe(true);
  });

  it('names the selected or just-moved piece', () => {
    expect(tilesFor('kid', { ...ctx, piece: 'n' })[2].label).toBe('Is my knight safe?');
  });

  it('keeps "why" off until the opponent has moved', () => {
    const why = tilesFor('kid', { ...ctx, opponentHasMoved: false }).find((t) => t.id === 'why');
    expect(why?.disabled).toBe(true);
  });

  it('uses White when the opponent plays White', () => {
    expect(tilesFor('kid', { ...ctx, opponentShortName: 'White' })[1].label).toBe("Explain White's move");
  });

  it('asks the Grown-Up questions', () => {
    expect(tilesFor('grownup', ctx).map((t) => t.label)).toEqual(['Best move?', 'Explain move', 'Any threats?', 'Explain position']);
  });

  it('lays tiles out as a 2-column grid in the rail, 82 tall and 12 apart', () => {
    const g = tileGrid('grid', 268, 82, 3);
    expect(g).toMatchObject({ columns: 2, rows: 2, tileHeight: 82, gap: 12, height: 176 });
    expect(2 * g.tileWidth + g.gap).toBeLessThanOrEqual(268);
    expect(g.tileWidth).toBeGreaterThanOrEqual(KID_MIN);
  });

  it('lays tiles out in one row in the portrait card, between 60 and 82 tall', () => {
    expect(tileGrid('row', 518, 80, 3)).toMatchObject({ columns: 3, rows: 1, tileHeight: 80 });
    expect(tileGrid('row', 518, 40, 3).tileHeight).toBe(KID_MIN);
    expect(tileGrid('row', 518, 140, 3).tileHeight).toBe(82);
  });
});

describe('opponent tokens', () => {
  it('lays pips out like a domino (1 to 5)', () => {
    expect(pipOffsets(1)).toEqual([[0, 0]]);
    expect(pipOffsets(2)).toEqual([
      [-1, -1],
      [1, 1],
    ]);
    expect(pipOffsets(3)).toContainEqual([0, 0]);
    expect(pipOffsets(4)).toHaveLength(4);
    expect(pipOffsets(5)).toHaveLength(5);
    expect(pipOffsets(6)).toHaveLength(6);
  });

  it('names the six strength levels plainly', () => {
    expect(Object.values(OPPONENTS).map((o) => o.name)).toEqual(['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5', 'Level 6']);
  });
});

describe('captured piles (DESIGN.md 2.1)', () => {
  it('shows a pile pawns first, then knights, bishops, rooks and queens', () => {
    expect(capturedPile(['bq', 'bp', 'bn', 'bp', 'br', 'bb']).map((i) => i.code)).toEqual(['bp', 'bp', 'bn', 'bb', 'br', 'bq']);
  });

  it('keeps each piece key when another is taken, so only the new one slides in', () => {
    const before = capturedPile(['wp', 'wn']).map((i) => i.key);
    const after = capturedPile(['wp', 'wn', 'wp']).map((i) => i.key);
    for (const key of before) expect(after).toContain(key);
    expect(after.filter((k) => !before.includes(k))).toEqual(['wp1']);
  });

  it('gives the point difference for the Grown-Up "+N"', () => {
    expect(capturedDifference(['bn', 'bp'], ['wp'])).toBe(3);
    expect(capturedDifference(['bp', 'bp'], ['wp', 'wn'])).toBe(-2);
    expect(capturedDifference([], [])).toBe(0);
  });
});

describe('move list and opening (DESIGN.md 8.6)', () => {
  it('pairs moves by number', () => {
    const pairs = movePairs(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'].map((san) => ({ san })));
    expect(pairs.map((p) => [p.number, p.white?.san, p.black?.san])).toEqual([
      [1, 'e4', 'e5'],
      [2, 'Nf3', 'Nc6'],
      [3, 'Bc4', undefined],
    ]);
    expect(pairs[2].white?.ply).toBe(4);
  });

  it('starts "1... e5" when Black moves first', () => {
    const pairs = movePairs([{ san: 'e5' }, { san: 'Nf3' }], 1, true);
    expect(pairs[0]).toMatchObject({ number: 1, white: null, black: { ply: 0, san: 'e5' } });
    expect(pairs[1]).toMatchObject({ number: 2, white: { ply: 1, san: 'Nf3' } });
  });

  it('carries confirmed tactic tags', () => {
    expect(movePairs([{ san: 'Nc7+', tags: ['fork'] }])[0].white?.tags).toEqual(['fork']);
  });

  it('splits the opening family from its variation', () => {
    expect(splitOpening('Italian Game: Giuoco Pianissimo')).toEqual({ family: 'Italian Game', variation: 'Giuoco Pianissimo' });
    expect(splitOpening('Italian Game')).toEqual({ family: 'Italian Game', variation: null });
    expect(splitOpening('Sicilian Defense: Najdorf Variation, English Attack').variation).toBe('Najdorf Variation, English Attack');
  });
});

describe('whisper bar (DESIGN.md 8.6)', () => {
  it('shows the score in pawns to one decimal', () => {
    expect(scoreText(32)).toBe('+0.3');
    expect(scoreText(-150)).toBe('−1.5');
    expect(scoreText(4)).toBe('0.0');
    expect(scoreText(9990, 1)).toBe('+M1');
    expect(scoreText(-9980, -2)).toBe('−M2');
  });

  it("turns win, draw and loss into the player's share", () => {
    expect(shareFromWdl([42, 950, 8])).toBeCloseTo(0.517, 3);
    expect(shareFromWdl([1000, 0, 0])).toBe(1);
    expect(shareFromWdl([0, 0, 1000])).toBe(0);
  });
});

describe('Ask Ollie: tap or hold (DESIGN.md 7.2)', () => {
  /** run events through the machine and collect what it asked for */
  function run(events: TapHoldEvent[], micReady: boolean): TapHoldOutput[] {
    let phase: TapHoldPhase = { kind: 'idle' };
    const out: TapHoldOutput[] = [];
    for (const e of events) {
      const [next, o] = tapHold(phase, e, { ...TAP_HOLD, micReady });
      phase = next;
      if (o) out.push(o);
    }
    return out;
  }

  it('a short press is a tap', () => {
    expect(run([{ type: 'down', now: 0 }, { type: 'up', now: 120 }], true)).toEqual(['tap']);
  });

  it('a hold of 300 ms with the microphone ready listens until release', () => {
    expect(run([{ type: 'down', now: 0 }, { type: 'time', now: 300 }, { type: 'up', now: 2100 }], true)).toEqual(['hold-start', 'hold-end']);
  });

  it('a hold without a ready microphone is a tap', () => {
    expect(run([{ type: 'down', now: 0 }, { type: 'time', now: 300 }, { type: 'up', now: 1500 }], false)).toEqual(['tap']);
  });

  it('stops listening by itself after 8 s and ignores the late release', () => {
    expect(
      run(
        [
          { type: 'down', now: 0 },
          { type: 'time', now: 300 },
          { type: 'time', now: 8005 },
          { type: 'up', now: 9000 },
        ],
        true,
      ),
    ).toEqual(['hold-start', 'hold-end']);
  });

  it('a cancelled press does nothing, a cancelled hold still ends the listening', () => {
    expect(run([{ type: 'down', now: 0 }, { type: 'cancel', now: 100 }], true)).toEqual([]);
    expect(run([{ type: 'down', now: 0 }, { type: 'time', now: 400 }, { type: 'cancel', now: 600 }], true)).toEqual(['hold-start', 'hold-end']);
  });

  it('an early timer tick does not start a hold', () => {
    expect(run([{ type: 'down', now: 0 }, { type: 'time', now: 200 }, { type: 'up', now: 250 }], true)).toEqual(['tap']);
  });
});

describe('read-along sentences', () => {
  it('splits a coach line into its sentences', () => {
    expect(sentencesOf('Hmm, look closely. Can anything take your knight there?')).toEqual(['Hmm, look closely.', 'Can anything take your knight there?']);
  });

  it('keeps scores and move numbers whole', () => {
    expect(sentencesOf('Best is d4 (+0.4). Line: 12...Bg4 13.Bxf7+.')).toEqual(['Best is d4 (+0.4).', 'Line: 12...Bg4 13.Bxf7+.']);
  });
});

describe('the portrait card body (DESIGN.md 2.2)', () => {
  it('keeps the line and the content when both fit (820 x 1180)', () => {
    expect(portraitBodyPlan(60, 0, 38, 118, 32)).toEqual({ hideLine: false, useCapturedRow: false, showField: false });
  });

  it('lets the Grown-Up field stand in for the line', () => {
    expect(portraitBodyPlan(60, 56, 38, 118, 32)).toEqual({ hideLine: true, useCapturedRow: false, showField: true });
  });

  it('on a short card (820 x 1106) moves the line aside, then borrows the captured row, then drops the field', () => {
    expect(portraitBodyPlan(60, 0, 38, 60, 32)).toEqual({ hideLine: true, useCapturedRow: false, showField: false });
    expect(portraitBodyPlan(88, 0, 0, 60, 32)).toEqual({ hideLine: false, useCapturedRow: true, showField: false });
    expect(portraitBodyPlan(60, 56, 38, 60, 32)).toEqual({ hideLine: true, useCapturedRow: false, showField: false });
  });

  it('leaves the card alone when nothing is in the quiet zone', () => {
    expect(portraitBodyPlan(0, 0, 38, 60, 32)).toEqual({ hideLine: false, useCapturedRow: false, showField: false });
  });
});
