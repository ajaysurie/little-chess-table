// Tap and drag as a small state machine (DESIGN.md 4.1, 4.2, 2.3). Pure: field-pixel samples in,
// actions out, so every rule can be tested without a browser. usePointerMoves adapts it to the DOM.
import type { Color, Square } from '../chess/types';
import { dropTarget, squareAt } from './geometry';
import type { LegalTarget, Point } from './types';

export type PointerKind = 'mouse' | 'touch' | 'pen';

/** one pointer event, in field pixels */
export interface PointerSample {
  id: number;
  kind: PointerKind;
  x: number;
  y: number;
}

export interface PointerContext {
  S: number;
  orientation: Color;
  interactive: boolean;
  selected: Square | null;
  isOwnPiece(sq: Square): boolean;
  legalTargets(from: Square): readonly LegalTarget[];
}

export type PointerAction =
  /** select a piece, or put it down (null) */
  | { type: 'select'; square: Square | null }
  /** the pick-up sound for the piece on `square` */
  | { type: 'pickup'; square: Square }
  /** capture the pointer so the drag keeps its events */
  | { type: 'capture' }
  /** the press became a drag: lift the piece */
  | { type: 'drag-start'; from: Square; pointer: Point; kind: PointerKind }
  /** the piece follows the pointer; `target` is where it would land */
  | { type: 'drag'; from: Square; pointer: Point; target: Square | null }
  /** released on a target: spring there and make the move */
  | { type: 'drop'; from: Square; to: Square; pointer: Point }
  /** released anywhere else: spring home (with the tok), or back onto its own square (still selected) */
  | { type: 'return'; from: Square; tok: boolean; keepSelected: boolean }
  /** a tap on a marked square: the selected piece glides there */
  | { type: 'move'; from: Square; to: Square };

/** a press that moves more than this before release becomes a drag */
export const DRAG_THRESHOLD: Record<PointerKind, number> = { touch: 8, mouse: 4, pen: 4 };
/** on touch, the dragged piece floats this many squares above the finger so the finger does not hide it */
export const TOUCH_LIFT_S = 0.55;

/** Where the centre of the dragged piece sits visually; touch drops land where the piece is seen, not under the finger. */
export function dragPoint(pointer: Point, kind: PointerKind, S: number): Point {
  if (kind !== 'touch') return pointer;
  const liftedY = pointer.y - TOUCH_LIFT_S * S;
  // Keep drops on the top rank reachable while the finger is still on the board; dragging above the board still cancels.
  const y = pointer.y >= 0 ? Math.max(0.25 * S, liftedY) : liftedY;
  return { x: pointer.x, y };
}

type State =
  | { kind: 'idle' }
  | { kind: 'pressing'; pointerId: number; pointerKind: PointerKind; square: Square; start: Point; wasSelected: boolean }
  | { kind: 'dragging'; pointerId: number; pointerKind: PointerKind; square: Square; legal: Square[]; target: Square | null };

export class PointerMachine {
  private state: State = { kind: 'idle' };

  /** a pointer is down on a piece (pressing or dragging) */
  get active(): boolean {
    return this.state.kind !== 'idle';
  }

  /** the square of the piece being dragged */
  get dragging(): Square | null {
    return this.state.kind === 'dragging' ? this.state.square : null;
  }

  down(p: PointerSample, ctx: PointerContext): PointerAction[] {
    // one pointer at a time: while a piece is held, other touches do nothing
    if (this.state.kind !== 'idle' || !ctx.interactive) return [];
    const sq = squareAt(p, ctx.S, ctx.orientation);
    const sel = ctx.selected;
    if (sq && sel && sq !== sel && ctx.legalTargets(sel).some((t) => t.to === sq)) {
      return [{ type: 'move', from: sel, to: sq }];
    }
    if (sq && ctx.isOwnPiece(sq)) {
      const wasSelected = sel === sq;
      this.state = { kind: 'pressing', pointerId: p.id, pointerKind: p.kind, square: sq, start: { x: p.x, y: p.y }, wasSelected };
      const actions: PointerAction[] = [{ type: 'capture' }];
      if (!wasSelected) actions.push({ type: 'select', square: sq }, { type: 'pickup', square: sq });
      return actions;
    }
    // anywhere else puts the piece down: no sound, no message
    return sel ? [{ type: 'select', square: null }] : [];
  }

  move(p: PointerSample, ctx: PointerContext): PointerAction[] {
    const s = this.state;
    if (s.kind === 'idle' || p.id !== s.pointerId) return [];
    const pointer = { x: p.x, y: p.y };
    const piecePos = dragPoint(pointer, s.pointerKind, ctx.S);
    if (s.kind === 'pressing') {
      if (Math.hypot(p.x - s.start.x, p.y - s.start.y) <= DRAG_THRESHOLD[s.pointerKind]) return [];
      const legal = ctx.legalTargets(s.square).map((t) => t.to);
      const target = dropTarget(piecePos, legal, ctx.S, ctx.orientation, s.square);
      this.state = { kind: 'dragging', pointerId: s.pointerId, pointerKind: s.pointerKind, square: s.square, legal, target };
      return [
        { type: 'drag-start', from: s.square, pointer, kind: s.pointerKind },
        { type: 'drag', from: s.square, pointer, target },
      ];
    }
    s.target = dropTarget(piecePos, s.legal, ctx.S, ctx.orientation, s.square);
    return [{ type: 'drag', from: s.square, pointer, target: s.target }];
  }

  up(p: PointerSample, ctx: PointerContext): PointerAction[] {
    const s = this.state;
    if (s.kind === 'idle' || p.id !== s.pointerId) return [];
    this.state = { kind: 'idle' };
    if (s.kind === 'pressing') {
      // a tap on the piece: it stays selected; a second tap on the selected piece puts it down
      return s.wasSelected ? [{ type: 'select', square: null }] : [];
    }
    const pointer = { x: p.x, y: p.y };
    const piecePos = dragPoint(pointer, s.pointerKind, ctx.S);
    const target = dropTarget(piecePos, s.legal, ctx.S, ctx.orientation, s.square);
    if (target) return [{ type: 'drop', from: s.square, to: target, pointer }];
    if (squareAt(piecePos, ctx.S, ctx.orientation) === s.square) {
      // released on its own square: it stays selected, as if tapped
      return [{ type: 'return', from: s.square, tok: false, keepSelected: true }];
    }
    // an illegal try: home with the quiet tok. Never red, never a shake, never a word.
    return [
      { type: 'return', from: s.square, tok: true, keepSelected: false },
      { type: 'select', square: null },
    ];
  }

  /** pointercancel, a lost capture, or the board turning non-interactive: the piece goes home */
  cancel(pointerId?: number): PointerAction[] {
    const s = this.state;
    if (s.kind === 'idle' || (pointerId !== undefined && pointerId !== s.pointerId)) return [];
    this.state = { kind: 'idle' };
    if (s.kind === 'dragging') {
      return [
        { type: 'return', from: s.square, tok: true, keepSelected: false },
        { type: 'select', square: null },
      ];
    }
    return [];
  }
}
