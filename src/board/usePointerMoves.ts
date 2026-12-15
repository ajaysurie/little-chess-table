// DOM adapter for the tap-and-drag machine (DESIGN.md 4.1, 4.2, 9.7 trap 8): pointer events on the
// board, setPointerCapture, one pointer at a time, pointercancel sends the piece home.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Color, PieceSymbol, Square } from '../chess/types';
import { PointerMachine } from './pointerMachine';
import type { PointerAction, PointerKind, PointerSample } from './pointerMachine';
import type { BoardSound, LegalTarget, Point } from './types';

export interface PointerMovesOptions {
  S: number;
  x: number;
  y: number;
  orientation: Color;
  /** false during the opponent's turn, a demo, or anything else that owns the board */
  interactive: boolean;
  selected: Square | null;
  isOwnPiece(sq: Square): boolean;
  legalTargets(from: Square): readonly LegalTarget[];
  /** the kind of piece on a square, for the strike pitch of its sounds */
  pieceAt(sq: Square): PieceSymbol | null;
  onSelect(sq: Square | null): void;
  onMove(from: Square, to: Square): void;
  onSound?(name: BoardSound, piece?: PieceSymbol): void;
  /** motion hooks: the board's piece layer moves the piece in hand */
  onDragStart?(from: Square, pointer: Point, kind: PointerKind): void;
  onDrag?(from: Square, pointer: Point): void;
  onDrop?(from: Square, to: Square): void;
  onReturn?(from: Square, tok: boolean): void;
}

export interface PointerMovesState {
  /** the square a dragged piece would land on (shows the soft disc and the bigger dot) */
  hover: Square | null;
  /** the square of the piece in hand */
  dragging: Square | null;
}

function kindOf(e: PointerEvent): PointerKind {
  return e.pointerType === 'mouse' ? 'mouse' : e.pointerType === 'pen' ? 'pen' : 'touch';
}

/**
 * Wires tap and drag to `boardRef` (the element that receives the events, with touch-action none);
 * coordinates are measured against `fieldRef` (the 8 x 8 area).
 */
export function usePointerMoves(
  boardRef: RefObject<HTMLElement | null>,
  fieldRef: RefObject<HTMLElement | null>,
  options: PointerMovesOptions,
): PointerMovesState {
  const opts = useRef(options);
  opts.current = options;
  const machine = useRef<PointerMachine | null>(null);
  machine.current ??= new PointerMachine();
  // the selection as this hook last set it, ahead of the next render
  const selected = useRef<Square | null>(options.selected);
  selected.current = options.selected;
  const [state, setState] = useState<PointerMovesState>({ hover: null, dragging: null });
  const stateRef = useRef(state);

  const setVisual = (next: PointerMovesState) => {
    const cur = stateRef.current;
    if (cur.hover === next.hover && cur.dragging === next.dragging) return;
    stateRef.current = next;
    setState(next);
  };

  useEffect(() => {
    const board = boardRef.current;
    const field = fieldRef.current;
    if (!board || !field) return;
    let fieldBox: DOMRect | null = null;

    const sample = (e: PointerEvent): PointerSample => {
      fieldBox ??= field.getBoundingClientRect();
      return { id: e.pointerId, kind: kindOf(e), x: e.clientX - fieldBox.left, y: e.clientY - fieldBox.top };
    };
    const context = () => {
      const o = opts.current;
      return {
        S: o.S,
        orientation: o.orientation,
        interactive: o.interactive,
        selected: selected.current,
        isOwnPiece: o.isOwnPiece,
        legalTargets: o.legalTargets,
      };
    };

    const run = (actions: PointerAction[], e: PointerEvent | null) => {
      const o = opts.current;
      for (const a of actions) {
        switch (a.type) {
          case 'capture':
            if (e) {
              try {
                board.setPointerCapture(e.pointerId);
              } catch {
                // the pointer may already be gone; the machine still ends on up or cancel
              }
            }
            break;
          case 'select':
            selected.current = a.square;
            o.onSelect(a.square);
            break;
          case 'pickup':
            o.onSound?.('pickup', o.pieceAt(a.square) ?? undefined);
            break;
          case 'drag-start':
            o.onDragStart?.(a.from, a.pointer, a.kind);
            break;
          case 'drag':
            o.onDrag?.(a.from, a.pointer);
            setVisual({ hover: a.target, dragging: a.from });
            break;
          case 'drop':
            setVisual({ hover: null, dragging: null });
            o.onDrop?.(a.from, a.to);
            selected.current = null;
            o.onMove(a.from, a.to);
            break;
          case 'return':
            setVisual({ hover: null, dragging: null });
            o.onReturn?.(a.from, a.tok);
            break;
          case 'move':
            selected.current = null;
            o.onMove(a.from, a.to);
            break;
        }
      }
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      fieldBox = field.getBoundingClientRect();
      const actions = machine.current!.down(sample(e), context());
      if (actions.length) e.preventDefault();
      run(actions, e);
    };
    const onMove = (e: PointerEvent) => {
      if (!machine.current!.active) return;
      run(machine.current!.move(sample(e), context()), e);
    };
    const onUp = (e: PointerEvent) => {
      if (!machine.current!.active) return;
      run(machine.current!.up(sample(e), context()), e);
      fieldBox = null;
    };
    const onCancel = (e: PointerEvent) => {
      run(machine.current!.cancel(e.pointerId), e);
      fieldBox = null;
    };
    const noMenu = (e: Event) => e.preventDefault();

    board.addEventListener('pointerdown', onDown);
    board.addEventListener('pointermove', onMove);
    board.addEventListener('pointerup', onUp);
    board.addEventListener('pointercancel', onCancel);
    board.addEventListener('lostpointercapture', onCancel);
    board.addEventListener('contextmenu', noMenu);
    board.addEventListener('dragstart', noMenu);
    return () => {
      board.removeEventListener('pointerdown', onDown);
      board.removeEventListener('pointermove', onMove);
      board.removeEventListener('pointerup', onUp);
      board.removeEventListener('pointercancel', onCancel);
      board.removeEventListener('lostpointercapture', onCancel);
      board.removeEventListener('contextmenu', noMenu);
      board.removeEventListener('dragstart', noMenu);
    };
    // the listeners read the latest options through refs
  }, [boardRef, fieldRef]);

  // A resize invalidates both the cached field origin and the drag targets.
  // Cancel before the next pointer event, just as when the board becomes inactive.
  useLayoutEffect(() => {
    if (!machine.current?.active) return;
    const actions = machine.current.cancel();
    for (const a of actions) {
      if (a.type === 'return') {
        stateRef.current = { hover: null, dragging: null };
        setState(stateRef.current);
        opts.current.onReturn?.(a.from, a.tok);
      } else if (a.type === 'select') {
        selected.current = a.square;
        opts.current.onSelect(a.square);
      }
    }
  }, [options.interactive, options.S, options.x, options.y, options.orientation]);

  return state;
}
