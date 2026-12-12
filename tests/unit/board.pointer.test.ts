import { describe, expect, it } from 'vitest';
import { PointerMachine, TOUCH_LIFT_S } from '../../src/board/pointerMachine';
import type { PointerContext, PointerKind } from '../../src/board/pointerMachine';
import { dropTarget, squareCentre } from '../../src/board/geometry';
import type { Square } from '../../src/chess/types';

const S = 100;

/** the start position, white to move: own pieces on ranks 1-2, the e2 pawn may go to e3 and e4 */
function ctx(over: Partial<PointerContext> = {}): PointerContext {
  return {
    S,
    orientation: 'w',
    interactive: true,
    selected: null,
    isOwnPiece: (sq) => sq[1] === '1' || sq[1] === '2',
    legalTargets: (from) =>
      from === 'e2'
        ? [
            { to: 'e3', capture: false },
            { to: 'e4', capture: false },
          ]
        : from === 'g1'
          ? [
              { to: 'f3', capture: false },
              { to: 'h3', capture: false },
            ]
          : [],
    ...over,
  };
}

function at(sq: Square, dx = 0, dy = 0, kind: PointerKind = 'touch', id = 1) {
  const c = squareCentre(sq, S, 'w');
  return { id, kind, x: c.x + dx, y: c.y + dy };
}

describe('tap (DESIGN.md 4.1)', () => {
  it('tapping one of your pieces selects it with the pick-up sound', () => {
    const m = new PointerMachine();
    expect(m.down(at('e2'), ctx())).toEqual([{ type: 'capture' }, { type: 'select', square: 'e2' }, { type: 'pickup', square: 'e2' }]);
    expect(m.up(at('e2'), ctx())).toEqual([]);
    expect(m.active).toBe(false);
  });

  it('tapping a marked square moves the selected piece there', () => {
    const m = new PointerMachine();
    expect(m.down(at('e4'), ctx({ selected: 'e2' }))).toEqual([{ type: 'move', from: 'e2', to: 'e4' }]);
  });

  it('tapping another of your pieces switches the selection', () => {
    const m = new PointerMachine();
    const a = m.down(at('g1'), ctx({ selected: 'e2' }));
    expect(a).toContainEqual({ type: 'select', square: 'g1' });
    expect(a).toContainEqual({ type: 'pickup', square: 'g1' });
  });

  it('tapping anywhere else puts the piece down without a sound', () => {
    const m = new PointerMachine();
    expect(m.down(at('a6'), ctx({ selected: 'e2' }))).toEqual([{ type: 'select', square: null }]);
    expect(m.down(at('a6'), ctx())).toEqual([]);
  });

  it('a second tap on the selected piece puts it down', () => {
    const m = new PointerMachine();
    expect(m.down(at('e2'), ctx({ selected: 'e2' }))).toEqual([{ type: 'capture' }]);
    expect(m.up(at('e2'), ctx({ selected: 'e2' }))).toEqual([{ type: 'select', square: null }]);
  });

  it('ignores every touch while the board is not interactive', () => {
    const m = new PointerMachine();
    expect(m.down(at('e2'), ctx({ interactive: false }))).toEqual([]);
    expect(m.down(at('e4'), ctx({ interactive: false, selected: 'e2' }))).toEqual([]);
  });
});

describe('drag (DESIGN.md 4.2)', () => {
  it('a touch becomes a drag only after moving more than 8px', () => {
    const m = new PointerMachine();
    m.down(at('e2'), ctx());
    expect(m.move(at('e2', 0, -8), ctx())).toEqual([]);
    const a = m.move(at('e2', 0, -9), ctx());
    expect(a[0]).toMatchObject({ type: 'drag-start', from: 'e2', kind: 'touch' });
    expect(m.dragging).toBe('e2');
  });

  it('a mouse becomes a drag after 4px', () => {
    const m = new PointerMachine();
    m.down(at('e2', 0, 0, 'mouse'), ctx());
    expect(m.move(at('e2', 0, -4, 'mouse'), ctx())).toEqual([]);
    expect(m.move(at('e2', 0, -5, 'mouse'), ctx())[0]).toMatchObject({ type: 'drag-start', kind: 'mouse' });
  });

  it('mouse drag targets the square under the cursor, and release there drops the piece', () => {
    const m = new PointerMachine();
    m.down(at('e2', 0, 0, 'mouse'), ctx());
    m.move(at('e2', 0, -20, 'mouse'), ctx());
    const drag = m.move(at('e4', 0, 0, 'mouse'), ctx());
    expect(drag).toEqual([{ type: 'drag', from: 'e2', pointer: { x: 450, y: 450 }, target: 'e4' }]);
    expect(m.up(at('e4', 0, 0, 'mouse'), ctx())).toEqual([{ type: 'drop', from: 'e2', to: 'e4', pointer: { x: 450, y: 450 } }]);
  });

  it('touch drag lands where the lifted piece sits, so sliding pieces capture instead of stopping one square short', () => {
    const m = new PointerMachine();
    const queenCtx = ctx({
      isOwnPiece: (sq) => sq === 'f3',
      legalTargets: (from) =>
        from === 'f3'
          ? [
              { to: 'f4', capture: false },
              { to: 'f5', capture: false },
              { to: 'f6', capture: false },
              { to: 'f7', capture: true },
            ]
          : [],
    });
    m.down(at('f3'), queenCtx);
    m.move(at('f3', 0, -20), queenCtx);
    // Finger sits 0.55 S below f7 (over f6) so the lifted queen visually covers f7.
    const fingerOnVisualF7 = at('f7', 0, TOUCH_LIFT_S * S);
    const drag = m.move(fingerOnVisualF7, queenCtx);
    expect(drag).toEqual([{ type: 'drag', from: 'f3', pointer: { x: fingerOnVisualF7.x, y: fingerOnVisualF7.y }, target: 'f7' }]);
    expect(m.up(fingerOnVisualF7, queenCtx)).toEqual([
      { type: 'drop', from: 'f3', to: 'f7', pointer: { x: fingerOnVisualF7.x, y: fingerOnVisualF7.y } },
    ]);
  });

  it('forgiving release: within 0.62 S of a legal centre still lands there', () => {
    const m = new PointerMachine();
    m.down(at('e2', 0, 0, 'mouse'), ctx());
    m.move(at('e2', 0, -30, 'mouse'), ctx());
    // the cursor is on d4 (not legal), 0.55 S left of the e4 centre
    const a = m.up(at('e4', -55, 0, 'mouse'), ctx());
    expect(a).toEqual([{ type: 'drop', from: 'e2', to: 'e4', pointer: { x: 395, y: 450 } }]);
  });

  it('beyond 0.62 S the piece springs home with the tok and is put down', () => {
    const m = new PointerMachine();
    m.down(at('e2', 0, 0, 'mouse'), ctx());
    m.move(at('e2', 0, -30, 'mouse'), ctx());
    expect(m.up(at('e4', -70, 0, 'mouse'), ctx())).toEqual([
      { type: 'return', from: 'e2', tok: true, keepSelected: false },
      { type: 'select', square: null },
    ]);
  });

  it('an illegal square never becomes a target: e2 to e5 goes home', () => {
    const m = new PointerMachine();
    m.down(at('e2'), ctx());
    m.move(at('e5'), ctx());
    expect(m.up(at('e5'), ctx())[0]).toEqual({ type: 'return', from: 'e2', tok: true, keepSelected: false });
  });

  it('release on its own square keeps it selected, as if tapped', () => {
    const m = new PointerMachine();
    m.down(at('e2', 0, 0, 'mouse'), ctx());
    m.move(at('e2', 20, -20, 'mouse'), ctx());
    expect(m.up(at('e2', 30, 10, 'mouse'), ctx())).toEqual([{ type: 'return', from: 'e2', tok: false, keepSelected: true }]);
  });

  it('a finger still on its own square near the edge does not target the neighbour', () => {
    expect(dropTarget({ x: 450, y: 610 }, ['e3', 'e4'], S, 'w', 'e2')).toBeNull();
    expect(dropTarget({ x: 450, y: 590 }, ['e3', 'e4'], S, 'w', 'e2')).toBe('e3');
  });

  it('one pointer at a time: a second finger does nothing while a piece is held', () => {
    const m = new PointerMachine();
    m.down(at('e2'), ctx());
    expect(m.down(at('g1', 0, 0, 'touch', 2), ctx())).toEqual([]);
    m.move(at('e2', 0, -30), ctx());
    expect(m.move(at('a1', 0, 0, 'touch', 2), ctx())).toEqual([]);
    expect(m.up(at('a1', 0, 0, 'touch', 2), ctx())).toEqual([]);
    expect(m.dragging).toBe('e2');
  });

  it('pointercancel sends a dragged piece home', () => {
    const m = new PointerMachine();
    m.down(at('e2'), ctx());
    m.move(at('e3'), ctx());
    expect(m.cancel(1)).toEqual([
      { type: 'return', from: 'e2', tok: true, keepSelected: false },
      { type: 'select', square: null },
    ]);
    expect(m.active).toBe(false);
  });

  it('works on a flipped board', () => {
    const m = new PointerMachine();
    const flipped = ctx({ orientation: 'b' });
    const e2 = squareCentre('e2', S, 'b');
    const e4 = squareCentre('e4', S, 'b');
    m.down({ id: 1, kind: 'mouse', ...e2 }, flipped);
    m.move({ id: 1, kind: 'mouse', x: e2.x, y: e2.y + 40 }, flipped);
    expect(m.up({ id: 1, kind: 'mouse', ...e4 }, flipped)).toEqual([{ type: 'drop', from: 'e2', to: 'e4', pointer: e4 }]);
  });
});
